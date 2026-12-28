import { createReadStream, existsSync } from "node:fs";
import { join } from "node:path";
import Fastify from "fastify";
import cors from "@fastify/cors";
import multipart from "@fastify/multipart";
import websocket from "@fastify/websocket";
import {
  DATA_DIR,
  HOST,
  MAX_UPLOAD_BYTES,
  PORT,
  UPLOAD_DIR,
  ensureDataDirs,
} from "./config.js";
import { generateRoomCode, isValidRoomCode, normalizeRoomCode, sanitizePlayerName } from "./codes.js";
import { getRoom, insertRoom, openDatabase } from "./db.js";
import { RoomService } from "./hub.js";
import { isTimerMode } from "./types.js";
import { compressAndStore, isSafeUploadFilename } from "./upload.js";

ensureDataDirs();
const db = openDatabase();
const rooms = new RoomService(db);
rooms.startTicker();

const app = Fastify({
  logger: {
    level: process.env.LOG_LEVEL ?? "info",
  },
  bodyLimit: MAX_UPLOAD_BYTES + 64 * 1024,
});

await app.register(cors, {
  origin: true,
});
await app.register(multipart, {
  limits: {
    fileSize: MAX_UPLOAD_BYTES,
    files: 1,
  },
});
await app.register(websocket);

app.get("/health", async () => {
  return { ok: true, uptime: Math.round(process.uptime()) };
});

app.post("/api/rooms", async (request, reply) => {
  const body = (request.body ?? {}) as {
    prompt?: unknown;
    durationSec?: unknown;
    timerMode?: unknown;
  };

  let prompt: string | null = null;
  if (typeof body.prompt === "string") {
    prompt = body.prompt.trim().slice(0, 500) || null;
  }

  let durationSec: number | null = 25 * 60;
  if (body.durationSec !== undefined) {
    const value = Number(body.durationSec);
    if (!Number.isInteger(value) || value < 5 || value > 4 * 60 * 60) {
      return reply.code(400).send({ error: "durationSec must be an integer between 5 and 14400" });
    }
    durationSec = value;
  }

  let timerMode: string | null = "desk";
  if (body.timerMode !== undefined) {
    if (!isTimerMode(body.timerMode)) {
      return reply.code(400).send({ error: "timerMode must be desk or facedown" });
    }
    timerMode = body.timerMode;
  }

  let code = generateRoomCode();
  for (let attempt = 0; attempt < 8 && getRoom(db, code); attempt += 1) {
    code = generateRoomCode();
  }
  if (getRoom(db, code)) {
    return reply.code(500).send({ error: "Could not allocate a room code" });
  }

  const createdAt = Date.now();
  insertRoom(db, {
    code,
    prompt,
    timerMode,
    durationSec,
    startedAt: null,
    status: "waiting",
    createdAt,
  });

  const snapshot = rooms.snapshot(code);
  return reply.code(201).send({ code, ...snapshot });
});

app.get("/api/rooms/:code", async (request, reply) => {
  const code = normalizeRoomCode((request.params as { code: string }).code);
  if (!isValidRoomCode(code)) {
    return reply.code(400).send({ error: "Room code must be 6 characters" });
  }
  const snapshot = rooms.snapshot(code);
  if (!snapshot) {
    return reply.code(404).send({ error: "Room not found" });
  }
  return snapshot;
});

app.post("/api/rooms/:code/upload", async (request, reply) => {
  const code = normalizeRoomCode((request.params as { code: string }).code);
  if (!isValidRoomCode(code) || !getRoom(db, code)) {
    return reply.code(404).send({ error: "Room not found" });
  }

  const file = await request.file();
  if (!file) {
    return reply.code(400).send({ error: "Expected multipart file field" });
  }

  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of file.file) {
    total += chunk.length;
    if (total > MAX_UPLOAD_BYTES) {
      return reply.code(413).send({ error: "Image exceeds 5 MB limit" });
    }
    chunks.push(chunk);
  }
  if (file.file.truncated) {
    return reply.code(413).send({ error: "Image exceeds 5 MB limit" });
  }

  try {
    const stored = await compressAndStore(Buffer.concat(chunks), file.mimetype);
    return reply.code(201).send(stored);
  } catch (error) {
    const statusCode =
      typeof error === "object" && error && "statusCode" in error
        ? Number((error as { statusCode: number }).statusCode)
        : 400;
    const message = error instanceof Error ? error.message : "Upload failed";
    return reply.code(statusCode || 400).send({ error: message });
  }
});

app.get("/uploads/:filename", async (request, reply) => {
  const filename = (request.params as { filename: string }).filename;
  if (!isSafeUploadFilename(filename)) {
    return reply.code(400).send({ error: "Invalid filename" });
  }
  const path = join(UPLOAD_DIR, filename);
  if (!existsSync(path)) {
    return reply.code(404).send({ error: "Not found" });
  }
  reply.header("Cache-Control", "public, max-age=31536000, immutable");
  reply.header("Content-Type", "image/webp");
  reply.header("X-Content-Type-Options", "nosniff");
  return reply.send(createReadStream(path));
});

app.get("/ws/:code", { websocket: true }, (socket, request) => {
  const code = normalizeRoomCode((request.params as { code: string }).code);
  const query = request.query as { name?: string };
  const name = sanitizePlayerName(query.name ?? "");

  if (!isValidRoomCode(code)) {
    socket.close(4000, "Invalid room code");
    return;
  }
  if (!name) {
    socket.close(4001, "Query ?name= is required");
    return;
  }

  const joined = rooms.join(code, name, socket);
  if (!joined.ok) {
    socket.send(JSON.stringify({ type: "error", message: joined.reason }));
    socket.close(joined.closeCode, joined.reason);
    return;
  }

  socket.on("message", (raw) => {
    rooms.handleMessage(code, socket, raw.toString());
  });
  socket.on("close", () => {
    rooms.leave(code, socket);
  });
  socket.on("error", () => {
    rooms.leave(code, socket);
  });
});

const shutdown = async () => {
  rooms.stopTicker();
  await app.close();
  db.close();
  process.exit(0);
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

await app.listen({ port: PORT, host: HOST });
app.log.info(`Pocket Atelier backend listening on ${HOST}:${PORT} (data: ${DATA_DIR})`);
