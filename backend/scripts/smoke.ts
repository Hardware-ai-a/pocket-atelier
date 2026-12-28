import { spawn, type ChildProcess } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const PORT = Number(process.env.SMOKE_PORT ?? 3456);
const BASE = `http://127.0.0.1:${PORT}`;
const WS_BASE = `ws://127.0.0.1:${PORT}`;

// 1x1 PNG
const TINY_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
);

interface JsonMap {
  [key: string]: unknown;
}

class WsClient {
  readonly messages: JsonMap[] = [];
  private socket: WebSocket;
  private listeners = new Set<() => void>();

  constructor(url: string) {
    this.socket = new WebSocket(url);
    this.socket.addEventListener("message", (event) => {
      const parsed = JSON.parse(String(event.data)) as JsonMap;
      this.messages.push(parsed);
      for (const listener of this.listeners) listener();
    });
  }

  async open(): Promise<void> {
    if (this.socket.readyState === WebSocket.OPEN) return;
    await new Promise<void>((resolve, reject) => {
      this.socket.addEventListener("open", () => resolve(), { once: true });
      this.socket.addEventListener("error", () => reject(new Error("WebSocket failed to open")), {
        once: true,
      });
    });
  }

  send(payload: unknown): void {
    this.socket.send(JSON.stringify(payload));
  }

  async waitFor(predicate: (msg: JsonMap) => boolean, timeoutMs = 4000): Promise<JsonMap> {
    const found = this.messages.find(predicate);
    if (found) return found;
    return await new Promise<JsonMap>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.listeners.delete(onChange);
        reject(new Error("Timed out waiting for WebSocket message"));
      }, timeoutMs);
      const onChange = () => {
        const match = this.messages.find(predicate);
        if (!match) return;
        clearTimeout(timer);
        this.listeners.delete(onChange);
        resolve(match);
      };
      this.listeners.add(onChange);
    });
  }

  close(): void {
    this.socket.close();
  }
}

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

async function waitForHealth(timeoutMs = 10000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${BASE}/health`);
      if (res.ok) return;
    } catch {
      // retry
    }
    await delay(100);
  }
  throw new Error("Server did not become healthy");
}

async function jsonFetch(path: string, init?: RequestInit): Promise<{ status: number; body: JsonMap }> {
  const res = await fetch(`${BASE}${path}`, init);
  const body = (await res.json()) as JsonMap;
  return { status: res.status, body };
}

async function startServer(dataDir: string): Promise<ChildProcess> {
  const child = spawn(process.execPath, ["--import", "tsx", join(ROOT, "src/index.ts")], {
    cwd: ROOT,
    env: {
      ...process.env,
      PORT: String(PORT),
      HOST: "127.0.0.1",
      DATA_DIR: dataDir,
      LOG_LEVEL: "error",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  child.stdout?.on("data", (chunk) => process.stdout.write(chunk));
  child.stderr?.on("data", (chunk) => process.stderr.write(chunk));
  await waitForHealth();
  return child;
}

async function stopServer(child: ChildProcess): Promise<void> {
  if (child.exitCode != null) return;
  child.kill("SIGTERM");
  await Promise.race([
    new Promise<void>((resolve) => child.once("exit", () => resolve())),
    delay(3000).then(() => {
      child.kill("SIGKILL");
    }),
  ]);
}

async function main(): Promise<void> {
  const dataDir = mkdtempSync(join(tmpdir(), "pocket-atelier-smoke-"));
  let server = await startServer(dataDir);
  const results: string[] = [];

  try {
    const health = await jsonFetch("/health");
    assert(health.status === 200 && health.body.ok === true, "GET /health failed");
    assert(typeof health.body.uptime === "number", "health.uptime missing");
    results.push("health ok");

    const created = await jsonFetch("/api/rooms", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ prompt: "Draw a lantern", durationSec: 8, timerMode: "desk" }),
    });
    assert(created.status === 201, `POST /api/rooms failed: ${created.status}`);
    const code = String(created.body.code);
    assert(code.length === 6, `unexpected room code ${code}`);
    results.push(`created room ${code}`);

    const lookup = await jsonFetch(`/api/rooms/${code}`);
    assert(lookup.status === 200, "GET /api/rooms/:code failed");
    results.push("room lookup ok");

    const alice = new WsClient(`${WS_BASE}/ws/${code}?name=Alice`);
    const bob = new WsClient(`${WS_BASE}/ws/${code}?name=Bob`);
    await alice.open();
    await bob.open();
    const aliceSnap = await alice.waitFor((msg) => msg.type === "snapshot");
    const bobSnap = await bob.waitFor((msg) => msg.type === "snapshot");
    assert(aliceSnap.you === "Alice" && bobSnap.you === "Bob", "snapshot identity mismatch");
    results.push("two websocket clients joined");

    alice.send({ type: "presence", state: "focusing_desk" });
    await bob.waitFor(
      (msg) =>
        msg.type === "presence" &&
        Array.isArray(msg.players) &&
        (msg.players as Array<{ name: string; state: string }>).some(
          (player) => player.name === "Alice" && player.state === "focusing_desk",
        ),
    );
    results.push("presence sync ok");

    alice.send({ type: "timer_start", durationSec: 8, timerMode: "desk" });
    const aliceTimer = await alice.waitFor((msg) => msg.type === "timer_start");
    const bobTimer = await bob.waitFor((msg) => msg.type === "timer_start");
    assert(aliceTimer.startedAt === bobTimer.startedAt, "timer startedAt mismatch");
    assert(aliceTimer.durationSec === 8 && bobTimer.durationSec === 8, "timer duration mismatch");
    const aliceTick = await alice.waitFor((msg) => msg.type === "timer_tick");
    const bobTick = await bob.waitFor((msg) => msg.type === "timer_tick");
    assert(aliceTick.remainingSec === bobTick.remainingSec, "timer tick remainingSec mismatch");
    results.push(
      `timer sync ok (startedAt=${String(aliceTimer.startedAt)}, remaining=${String(aliceTick.remainingSec)})`,
    );

    alice.send({ type: "chat_message", body: "hello from Alice" });
    await bob.waitFor(
      (msg) =>
        msg.type === "chat_message" &&
        typeof msg.message === "object" &&
        msg.message !== null &&
        (msg.message as { body?: string }).body === "hello from Alice",
    );
    bob.send({ type: "chat_message", body: "hello from Bob" });
    await alice.waitFor(
      (msg) =>
        msg.type === "chat_message" &&
        typeof msg.message === "object" &&
        msg.message !== null &&
        (msg.message as { body?: string }).body === "hello from Bob",
    );
    results.push("chat relay ok");

    const form = new FormData();
    form.append("file", new Blob([TINY_PNG], { type: "image/png" }), "sketch.png");
    const uploadRes = await fetch(`${BASE}/api/rooms/${code}/upload`, { method: "POST", body: form });
    const uploadBody = (await uploadRes.json()) as JsonMap;
    assert(uploadRes.status === 201, `upload failed: ${uploadRes.status} ${JSON.stringify(uploadBody)}`);
    const imageUrl = String(uploadBody.url);
    assert(imageUrl.startsWith("/uploads/") && imageUrl.endsWith(".webp"), "upload did not return webp url");
    const served = await fetch(`${BASE}${imageUrl}`);
    assert(served.ok, "GET /uploads/:filename failed");
    assert(served.headers.get("content-type")?.includes("image/webp"), "upload content-type");
    assert(served.headers.get("cache-control")?.includes("max-age"), "missing cache headers");
    results.push(`upload ok (${imageUrl})`);

    alice.send({ type: "pin_artwork", title: "Lantern study", imageUrl, slotIndex: 0 });
    const bobPin = await bob.waitFor((msg) => msg.type === "pin_artwork");
    const pin = bobPin.pin as { imageUrl?: string; slotIndex?: number; title?: string };
    assert(pin.imageUrl === imageUrl && pin.slotIndex === 0, "pin payload mismatch");
    results.push("pin artwork ok");

    const after = await jsonFetch(`/api/rooms/${code}`);
    const pins = after.body.pins as Array<{ imageUrl: string }>;
    const messages = after.body.messages as Array<{ body: string }>;
    assert(pins.some((item) => item.imageUrl === imageUrl), "pin not persisted in room lookup");
    assert(messages.some((item) => item.body === "hello from Alice"), "chat not persisted");
    results.push("room snapshot includes chat + pin");

    const carol = new WsClient(`${WS_BASE}/ws/${code}?name=Carol`);
    await carol.open();
    const full = await carol.waitFor((msg) => msg.type === "error");
    assert(String(full.message).includes("full"), "third player was not rejected");
    carol.close();
    results.push("2-player cap ok");

    alice.close();
    bob.close();
    await stopServer(server);

    server = await startServer(dataDir);
    const restored = await jsonFetch(`/api/rooms/${code}`);
    assert(restored.status === 200, "room missing after restart");
    const restoredPins = restored.body.pins as Array<{ imageUrl: string }>;
    const restoredMessages = restored.body.messages as Array<{ body: string }>;
    assert(restoredPins.some((item) => item.imageUrl === imageUrl), "pins lost after restart");
    assert(restoredMessages.some((item) => item.body === "hello from Bob"), "messages lost after restart");
    const restoredImage = await fetch(`${BASE}${imageUrl}`);
    assert(restoredImage.ok, "uploaded image lost after restart");
    results.push("persistence across restart ok");

    console.log("SMOKE TEST PASSED");
    for (const line of results) console.log(` - ${line}`);
  } finally {
    await stopServer(server);
    rmSync(dataDir, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error("SMOKE TEST FAILED");
  console.error(error);
  process.exit(1);
});
