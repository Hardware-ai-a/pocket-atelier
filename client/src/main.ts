import "./style.css";
import {
  assetUrl,
  createRoom,
  defaultApiBase,
  fetchRoom,
  loadCompletedSessions,
  loadName,
  saveApiBase,
  saveCompletedSessions,
  saveName,
  uploadImage,
  wsUrl,
} from "./api";
import { compressArtwork } from "./compress";
import {
  chimeFocusComplete,
  ensureNotificationPermission,
  onAppActive,
  pickArtwork,
  setKeepAwake,
  watchFaceDown,
} from "./native";
import { drawPrompt } from "./prompts";
import { StudioScene } from "./studio";
import type {
  MessagePublic,
  PinPublic,
  PlayerPresence,
  RoomSnapshot,
  TimerMode,
} from "./types";

const root = document.querySelector<HTMLDivElement>("#app");
if (!root) throw new Error("Missing #app");
const app: HTMLDivElement = root;

let apiBase = defaultApiBase();
let name = loadName();
let socket: WebSocket | null = null;
let snapshot: RoomSnapshot | null = null;
let studio: StudioScene | null = null;
let focusMode: TimerMode = "desk";
let graceTimer: number | null = null;
let graceLeft: number | null = null;
let completedSessions = loadCompletedSessions();
let clockOffset = 0;
let remainingTimer: number | null = null;
let stopNative: Array<() => void> = [];

renderLobby();

function renderLobby(error = ""): void {
  teardownStudio();
  app.innerHTML = `
    <section class="lobby">
      <form class="card" id="lobby-form">
        <h1>Pocket Atelier</h1>
        <p>A landscape studio for two. Create a room, share the 6-character code, then settle in for a focus session.</p>
        <label>Your name <input name="name" maxlength="24" value="${escapeHtml(name)}" required /></label>
        <label>Backend URL <input name="api" value="${escapeHtml(apiBase)}" required /></label>
        <label>Room code <input name="code" maxlength="6" placeholder="Leave blank to create" /></label>
        <div class="row">
          <button class="primary" type="submit">Enter studio</button>
        </div>
        <div class="error">${escapeHtml(error)}</div>
      </form>
    </section>
  `;
  const form = document.querySelector<HTMLFormElement>("#lobby-form");
  form?.addEventListener("submit", (event) => {
    event.preventDefault();
    const data = new FormData(form);
    void enterStudio(
      String(data.get("name") || "").trim(),
      String(data.get("api") || "").trim(),
      String(data.get("code") || "").trim().toUpperCase(),
    );
  });
}

async function enterStudio(nextName: string, nextApi: string, code: string): Promise<void> {
  try {
    name = nextName;
    apiBase = nextApi.replace(/\/$/, "");
    saveName(name);
    saveApiBase(apiBase);
    if (!code) {
      const created = await createRoom(apiBase, { durationSec: 25 * 60, timerMode: "desk" });
      snapshot = created;
      connect(created.code);
    } else {
      snapshot = await fetchRoom(apiBase, code);
      connect(code);
    }
    await renderStudio();
  } catch (error) {
    renderLobby(error instanceof Error ? error.message : "Could not enter studio");
  }
}

function connect(code: string): void {
  socket?.close();
  socket = new WebSocket(wsUrl(apiBase, code, name));
  socket.addEventListener("message", (event) => {
    const payload = JSON.parse(String(event.data)) as Record<string, unknown>;
    onSocketMessage(payload);
  });
  socket.addEventListener("close", () => {
    setPill("status", "offline");
  });
}

function onSocketMessage(payload: Record<string, unknown>): void {
  const type = payload.type;
  if (type === "snapshot") {
    snapshot = {
      room: payload.room as RoomSnapshot["room"],
      messages: payload.messages as MessagePublic[],
      pins: payload.pins as PinPublic[],
      players: payload.players as PlayerPresence[],
      serverNow: Number(payload.serverNow),
    };
    clockOffset = snapshot.serverNow - Date.now();
    syncStudio();
    renderDrawer();
    return;
  }
  if (!snapshot) return;
  if (type === "presence") {
    snapshot.players = payload.players as PlayerPresence[];
    studio?.setPlayers(orderPlayers(snapshot.players));
  } else if (type === "timer_start" || type === "timer_tick" || type === "timer_cancel" || type === "timer_complete") {
    if (payload.room) snapshot.room = payload.room as RoomSnapshot["room"];
    if (typeof payload.serverNow === "number") clockOffset = payload.serverNow - Date.now();
    if (type === "timer_complete") void onTimerComplete();
    syncStudio();
  } else if (type === "prompt_update") {
    snapshot.room.prompt = String(payload.prompt ?? "");
    renderDrawer();
  } else if (type === "chat_message") {
    snapshot.messages.push(payload.message as MessagePublic);
    renderDrawer();
  } else if (type === "pin_artwork") {
    snapshot.pins.push(payload.pin as PinPublic);
    void studio?.setPins(snapshot.pins);
  } else if (type === "unpin_artwork") {
    snapshot.pins = snapshot.pins.filter((pin) => pin.id !== payload.pinId);
    void studio?.setPins(snapshot.pins);
  } else if (type === "error") {
    setBanner(String(payload.message ?? "Something went wrong"));
  }
}

async function renderStudio(): Promise<void> {
  if (!snapshot) return;
  app.innerHTML = `
    <section class="studio">
      <div id="stage"></div>
      <div class="hud">
        <div class="pill" id="room-pill">Room ${snapshot.room.code}</div>
        <div class="pill" id="timer-pill">Ready</div>
        <div class="pill" id="status">live</div>
      </div>
      <div class="banner hidden" id="banner"></div>
      <button class="primary drawer-toggle" id="drawer-toggle">Studio</button>
      <aside class="drawer" id="drawer">
        <div class="tabs">
          <button class="ghost active" data-tab="prompt">Prompt</button>
          <button class="ghost" data-tab="chat">Chat</button>
          <button class="ghost" data-tab="pin">Pin</button>
          <button class="ghost" id="drawer-close">Close</button>
        </div>
        <div class="panel active" data-panel="prompt"></div>
        <div class="panel" data-panel="chat"></div>
        <div class="panel" data-panel="pin"></div>
      </aside>
      <div class="lightbox" id="lightbox"><img alt="Pinned artwork" /></div>
    </section>
  `;

  const stage = document.querySelector<HTMLElement>("#stage");
  if (!stage) return;
  studio = new StudioScene({
    host: stage,
    apiBase,
    onPinTap: (pin) => openLightbox(pin),
  });
  studio.setYou(name);
  studio.setCompletedSessions(completedSessions);
  await studio.mount();
  syncStudio();
  renderDrawer();
  bindStudioUi();
  startClocks();
  bindFocusWatchers();
}

function bindStudioUi(): void {
  const studioRoot = document.querySelector(".studio");
  const drawer = document.querySelector("#drawer");
  const setDrawerOpen = (open: boolean) => {
    drawer?.classList.toggle("open", open);
    studioRoot?.classList.toggle("drawer-open", open);
  };
  document.querySelector("#drawer-toggle")?.addEventListener("click", () => setDrawerOpen(true));
  document.querySelector("#drawer-close")?.addEventListener("click", () => setDrawerOpen(false));
  document.querySelectorAll<HTMLButtonElement>("[data-tab]").forEach((button) => {
    button.addEventListener("click", () => {
      const tab = button.dataset.tab;
      document.querySelectorAll("[data-tab]").forEach((item) => item.classList.remove("active"));
      button.classList.add("active");
      document.querySelectorAll(".panel").forEach((panel) => panel.classList.remove("active"));
      document.querySelector(`[data-panel="${tab}"]`)?.classList.add("active");
    });
  });
  document.querySelector("#lightbox")?.addEventListener("click", () => {
    document.querySelector("#lightbox")?.classList.remove("open");
  });
}

function renderDrawer(): void {
  if (!snapshot) return;
  const promptPanel = document.querySelector('[data-panel="prompt"]');
  const chatPanel = document.querySelector('[data-panel="chat"]');
  const pinPanel = document.querySelector('[data-panel="pin"]');
  if (!promptPanel || !chatPanel || !pinPanel) return;

  promptPanel.innerHTML = `
    <label>Shared prompt
      <textarea id="prompt-input" rows="3">${escapeHtml(snapshot.room.prompt ?? "")}</textarea>
    </label>
    <div class="row">
      <button class="primary" id="save-prompt">Save prompt</button>
      <button class="ghost" id="draw-prompt">Draw from deck</button>
    </div>
    <p>Focus mode</p>
    <div class="mode-row">
      <button class="${focusMode === "desk" ? "primary" : "ghost"}" id="mode-desk">Desk Companion</button>
      <button class="${focusMode === "facedown" ? "primary" : "ghost"}" id="mode-face">Face-Down</button>
    </div>
    <label>Minutes <input id="duration" type="number" min="1" max="180" value="${Math.round((snapshot.room.durationSec ?? 1500) / 60)}" /></label>
    <div class="row">
      <button class="primary" id="start-timer">Start focus</button>
      <button class="ghost" id="cancel-timer">Cancel</button>
    </div>
    <p>Share code <strong>${snapshot.room.code}</strong> with your partner.</p>
  `;

  chatPanel.innerHTML = `
    <div class="chat-log" id="chat-log">
      ${snapshot.messages
        .map((message) => `<div><strong>${escapeHtml(message.sender)}</strong> ${escapeHtml(message.body)}</div>`)
        .join("")}
    </div>
    <label>Message <input id="chat-input" maxlength="1000" /></label>
    <button class="primary" id="send-chat">Send</button>
  `;

  pinPanel.innerHTML = `
    <p>Upload a photo of your sketch. It is compressed on-device, then pinned to the studio wall.</p>
    <label>Title <input id="pin-title" maxlength="80" placeholder="Lantern study" /></label>
    <button class="primary" id="upload-pin">Choose artwork</button>
    <div class="chat-log">
      ${snapshot.pins
        .map((pin) => `<div>${escapeHtml(pin.title || "Untitled")} · ${escapeHtml(pin.sender)}</div>`)
        .join("")}
    </div>
  `;

  document.querySelector("#save-prompt")?.addEventListener("click", () => {
    const prompt = document.querySelector<HTMLTextAreaElement>("#prompt-input")?.value ?? "";
    send({ type: "prompt_update", prompt });
  });
  document.querySelector("#draw-prompt")?.addEventListener("click", () => {
    send({ type: "prompt_update", prompt: drawPrompt() });
  });
  document.querySelector("#mode-desk")?.addEventListener("click", () => {
    focusMode = "desk";
    renderDrawer();
  });
  document.querySelector("#mode-face")?.addEventListener("click", () => {
    focusMode = "facedown";
    renderDrawer();
  });
  document.querySelector("#start-timer")?.addEventListener("click", () => {
    const minutes = Number(document.querySelector<HTMLInputElement>("#duration")?.value || "25");
    void startFocus(Math.max(1, minutes) * 60);
  });
  document.querySelector("#cancel-timer")?.addEventListener("click", () => {
    send({ type: "timer_cancel" });
    void setKeepAwake(false);
  });
  document.querySelector("#send-chat")?.addEventListener("click", () => {
    const input = document.querySelector<HTMLInputElement>("#chat-input");
    const body = input?.value.trim() ?? "";
    if (!body) return;
    send({ type: "chat_message", body });
    if (input) input.value = "";
  });
  document.querySelector("#upload-pin")?.addEventListener("click", () => {
    void uploadAndPin();
  });
}

async function startFocus(durationSec: number): Promise<void> {
  await ensureNotificationPermission();
  send({ type: "timer_start", durationSec, timerMode: focusMode });
  send({
    type: "presence",
    state: focusMode === "desk" ? "focusing_desk" : "focusing_facedown",
  });
  if (focusMode === "desk") await setKeepAwake(true);
  else await setKeepAwake(false);
}

async function uploadAndPin(): Promise<void> {
  if (!snapshot) return;
  try {
    const picked = await pickArtwork();
    if (!picked) return;
    const compressed = await compressArtwork(picked);
    const uploaded = await uploadImage(apiBase, snapshot.room.code, compressed);
    const title = document.querySelector<HTMLInputElement>("#pin-title")?.value.trim() || "Studio piece";
    send({ type: "pin_artwork", title, imageUrl: uploaded.url });
  } catch (error) {
    setBanner(error instanceof Error ? error.message : "Upload failed");
  }
}

function bindFocusWatchers(): void {
  stopNative.forEach((stop) => stop());
  stopNative = [
    onAppActive((active) => {
      if (!snapshot || snapshot.room.status !== "focusing") return;
      if (focusMode !== "desk") return;
      if (!active) startGrace();
      else clearGrace(true);
    }),
    watchFaceDown((faceDown) => {
      if (focusMode !== "facedown" || !snapshot || snapshot.room.status !== "focusing") return;
      if (faceDown) send({ type: "presence", state: "focusing_facedown" });
    }),
  ];
}

function startGrace(): void {
  if (graceTimer != null) return;
  graceLeft = 10;
  setBanner("Come back to the studio — focus breaks in 10s");
  graceTimer = window.setInterval(() => {
    graceLeft = (graceLeft ?? 1) - 1;
    if ((graceLeft ?? 0) <= 0) {
      clearGrace(false);
      send({ type: "presence", state: "away" });
      setBanner("Focus marked as broken. The shared timer is still running.");
      return;
    }
    setBanner(`Come back to the studio — focus breaks in ${graceLeft}s`);
  }, 1000);
}

function clearGrace(restore: boolean): void {
  if (graceTimer != null) {
    clearInterval(graceTimer);
    graceTimer = null;
  }
  graceLeft = null;
  if (restore && snapshot?.room.status === "focusing" && focusMode === "desk") {
    send({ type: "presence", state: "focusing_desk" });
    setBanner("");
  }
}

async function onTimerComplete(): Promise<void> {
  await setKeepAwake(false);
  send({ type: "presence", state: "done" });
  completedSessions += 1;
  saveCompletedSessions(completedSessions);
  studio?.setCompletedSessions(completedSessions);
  if (snapshot) await chimeFocusComplete(snapshot.room.code);
  setBanner("Time is up. Upload your artwork and pin it to the wall.");
}

function startClocks(): void {
  if (remainingTimer != null) clearInterval(remainingTimer);
  remainingTimer = window.setInterval(() => {
    if (!snapshot) return;
    const now = Date.now() + clockOffset;
    studio?.setRoom(snapshot.room, now);
    setPill("timer-pill", formatTimer(snapshot, now));
  }, 250);
}

function syncStudio(): void {
  if (!snapshot || !studio) return;
  const now = Date.now() + clockOffset;
  studio.setRoom(snapshot.room, now);
  studio.setPlayers(orderPlayers(snapshot.players));
  void studio.setPins(snapshot.pins);
  setPill("room-pill", `Room ${snapshot.room.code}`);
  setPill("timer-pill", formatTimer(snapshot, now));
}

function orderPlayers(players: PlayerPresence[]): PlayerPresence[] {
  const you = players.find((player) => player.name === name);
  const other = players.find((player) => player.name !== name);
  return [you, other].filter((player): player is PlayerPresence => Boolean(player));
}

function formatTimer(current: RoomSnapshot, now: number): string {
  const room = current.room;
  if (room.status === "focusing" && room.startedAt && room.durationSec) {
    const remaining = Math.max(0, room.durationSec - Math.floor((now - room.startedAt) / 1000));
    const m = Math.floor(remaining / 60);
    const s = remaining % 60;
    return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  }
  if (room.status === "completed") return "Reveal";
  return "Ready";
}

function send(payload: unknown): void {
  if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(payload));
}

function setPill(id: string, text: string): void {
  const node = document.getElementById(id);
  if (node) node.textContent = text;
}

function setBanner(text: string): void {
  const node = document.getElementById("banner");
  if (!node) return;
  node.textContent = text;
  node.classList.toggle("hidden", !text);
}

function openLightbox(pin: PinPublic): void {
  const box = document.querySelector<HTMLDivElement>("#lightbox");
  const img = box?.querySelector("img");
  if (!box || !img) return;
  img.src = assetUrl(apiBase, pin.imageUrl);
  box.classList.add("open");
}

function teardownStudio(): void {
  socket?.close();
  socket = null;
  studio?.destroy();
  studio = null;
  stopNative.forEach((stop) => stop());
  stopNative = [];
  if (remainingTimer != null) clearInterval(remainingTimer);
  remainingTimer = null;
  void setKeepAwake(false);
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}
