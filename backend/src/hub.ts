import type { WebSocket } from "ws";
import {
  MAX_CHAT_LENGTH,
  MAX_PIN_SLOTS,
  MAX_PLAYERS,
  MAX_PROMPT_LENGTH,
  MAX_TITLE_LENGTH,
  TIMER_TICK_MS,
} from "./config.js";
import {
  cancelRoomTimer,
  completeRoomTimer,
  deletePin,
  getPin,
  getRoom,
  insertMessage,
  insertPin,
  listFocusingRooms,
  listMessages,
  listPins,
  occupiedSlots,
  startRoomTimer,
  updateRoomPrompt,
  type SqliteDb,
} from "./db.js";
import { remainingSeconds, toMessagePublic, toPinPublic, toRoomPublic } from "./serialize.js";
import type { PlayerPresence, PresenceState, RoomRow } from "./types.js";
import { isPresenceState, isTimerMode } from "./types.js";

interface Client {
  socket: WebSocket;
  name: string;
  state: PresenceState;
}

interface RoomHub {
  clients: Map<WebSocket, Client>;
}

export class RoomService {
  private readonly hubs = new Map<string, RoomHub>();
  private tickTimer: NodeJS.Timeout | null = null;

  constructor(private readonly db: SqliteDb) {}

  startTicker(): void {
    if (this.tickTimer) return;
    this.tickTimer = setInterval(() => this.tickFocusingRooms(), TIMER_TICK_MS);
    this.tickTimer.unref();
  }

  stopTicker(): void {
    if (this.tickTimer) {
      clearInterval(this.tickTimer);
      this.tickTimer = null;
    }
  }

  snapshot(code: string) {
    const room = getRoom(this.db, code);
    if (!room) return null;
    const now = Date.now();
    return {
      room: toRoomPublic(room, now),
      messages: listMessages(this.db, code).map(toMessagePublic),
      pins: listPins(this.db, code).map(toPinPublic),
      players: this.listPlayers(code),
      serverNow: now,
    };
  }

  listPlayers(code: string): PlayerPresence[] {
    const hub = this.hubs.get(code);
    if (!hub) return [];
    const byName = new Map<string, PlayerPresence>();
    for (const client of hub.clients.values()) {
      byName.set(client.name, {
        name: client.name,
        state: client.state,
        connected: client.socket.readyState === 1,
      });
    }
    return [...byName.values()];
  }

  join(code: string, name: string, socket: WebSocket): { ok: true } | { ok: false; reason: string; closeCode: number } {
    const room = getRoom(this.db, code);
    if (!room) {
      return { ok: false, reason: "Room not found", closeCode: 4004 };
    }

    let hub = this.hubs.get(code);
    if (!hub) {
      hub = { clients: new Map() };
      this.hubs.set(code, hub);
    }

    const existingNames = new Set([...hub.clients.values()].map((client) => client.name));
    const reconnect = [...hub.clients.values()].find((client) => client.name === name);
    if (reconnect) {
      try {
        reconnect.socket.close(4000, "Replaced by reconnect");
      } catch {
        // ignore
      }
      hub.clients.delete(reconnect.socket);
    } else if (existingNames.size >= MAX_PLAYERS) {
      return { ok: false, reason: "Room is full (2 players)", closeCode: 4003 };
    }

    const client: Client = { socket, name, state: "idle" };
    hub.clients.set(socket, client);

    const snap = this.snapshot(code);
    this.send(socket, { type: "snapshot", you: name, ...snap });
    this.broadcast(code, { type: "presence", players: this.listPlayers(code) }, socket);
    this.broadcast(code, {
      type: "system",
      body: `${name} entered the studio`,
      serverNow: Date.now(),
    });
    return { ok: true };
  }

  leave(code: string, socket: WebSocket): void {
    const hub = this.hubs.get(code);
    if (!hub) return;
    const client = hub.clients.get(socket);
    hub.clients.delete(socket);
    if (!client) return;
    if (hub.clients.size === 0) {
      this.hubs.delete(code);
    }
    this.broadcast(code, { type: "presence", players: this.listPlayers(code) });
    this.broadcast(code, {
      type: "system",
      body: `${client.name} left the studio`,
      serverNow: Date.now(),
    });
  }

  handleMessage(code: string, socket: WebSocket, raw: string): void {
    const hub = this.hubs.get(code);
    const client = hub?.clients.get(socket);
    if (!client) {
      this.send(socket, { type: "error", message: "Not joined" });
      return;
    }

    let payload: Record<string, unknown>;
    try {
      payload = JSON.parse(raw) as Record<string, unknown>;
    } catch {
      this.send(socket, { type: "error", message: "Invalid JSON" });
      return;
    }

    const type = payload.type;
    try {
      switch (type) {
        case "presence":
          this.onPresence(code, client, payload);
          break;
        case "timer_start":
          this.onTimerStart(code, payload);
          break;
        case "timer_cancel":
          this.onTimerCancel(code);
          break;
        case "prompt_update":
          this.onPromptUpdate(code, payload);
          break;
        case "chat_message":
          this.onChat(code, client, payload);
          break;
        case "pin_artwork":
          this.onPin(code, client, payload);
          break;
        case "unpin_artwork":
          this.onUnpin(code, payload);
          break;
        case "ping":
          this.send(socket, { type: "pong", serverNow: Date.now() });
          break;
        default:
          this.send(socket, { type: "error", message: `Unknown type: ${String(type)}` });
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : "Request failed";
      this.send(socket, { type: "error", message });
    }
  }

  private onPresence(code: string, client: Client, payload: Record<string, unknown>): void {
    if (!isPresenceState(payload.state)) {
      throw new Error("Invalid presence state");
    }
    client.state = payload.state;
    this.broadcast(code, { type: "presence", players: this.listPlayers(code) });
  }

  private onTimerStart(code: string, payload: Record<string, unknown>): void {
    const room = this.requireRoom(code);
    if (room.status === "focusing") {
      throw new Error("A focus session is already running");
    }
    const durationSec = Number(payload.durationSec ?? room.duration_sec ?? 25 * 60);
    if (!Number.isInteger(durationSec) || durationSec < 5 || durationSec > 4 * 60 * 60) {
      throw new Error("durationSec must be an integer between 5 and 14400");
    }
    const timerMode = payload.timerMode ?? room.timer_mode ?? "desk";
    if (!isTimerMode(timerMode)) {
      throw new Error("timerMode must be desk or facedown");
    }
    const startedAt = Date.now();
    startRoomTimer(this.db, code, durationSec, timerMode, startedAt);
    const updated = this.requireRoom(code);
    this.broadcast(code, {
      type: "timer_start",
      startedAt,
      durationSec,
      timerMode,
      status: "focusing",
      remainingSec: durationSec,
      serverNow: startedAt,
      room: toRoomPublic(updated, startedAt),
    });
  }

  private onTimerCancel(code: string): void {
    const room = this.requireRoom(code);
    if (room.status !== "focusing") {
      throw new Error("No focus session to cancel");
    }
    cancelRoomTimer(this.db, code);
    const updated = this.requireRoom(code);
    const now = Date.now();
    this.broadcast(code, {
      type: "timer_cancel",
      status: "waiting",
      serverNow: now,
      room: toRoomPublic(updated, now),
    });
  }

  private onPromptUpdate(code: string, payload: Record<string, unknown>): void {
    this.requireRoom(code);
    if (typeof payload.prompt !== "string") {
      throw new Error("prompt must be a string");
    }
    const prompt = payload.prompt.trim();
    if (prompt.length > MAX_PROMPT_LENGTH) {
      throw new Error(`prompt must be <= ${MAX_PROMPT_LENGTH} characters`);
    }
    updateRoomPrompt(this.db, code, prompt);
    this.broadcast(code, { type: "prompt_update", prompt, serverNow: Date.now() });
  }

  private onChat(code: string, client: Client, payload: Record<string, unknown>): void {
    this.requireRoom(code);
    const body = typeof payload.body === "string" ? payload.body.trim() : "";
    const imageUrl = typeof payload.imageUrl === "string" ? payload.imageUrl.trim() : null;
    if (!body && !imageUrl) {
      throw new Error("chat_message needs body or imageUrl");
    }
    if (body.length > MAX_CHAT_LENGTH) {
      throw new Error(`chat body must be <= ${MAX_CHAT_LENGTH} characters`);
    }
    if (imageUrl && !imageUrl.startsWith("/uploads/")) {
      throw new Error("imageUrl must be a local /uploads/ path");
    }
    const row = insertMessage(this.db, {
      roomCode: code,
      sender: client.name,
      body,
      imageUrl,
      createdAt: Date.now(),
    });
    this.broadcast(code, { type: "chat_message", message: toMessagePublic(row) });
  }

  private onPin(code: string, client: Client, payload: Record<string, unknown>): void {
    this.requireRoom(code);
    if (typeof payload.imageUrl !== "string" || !payload.imageUrl.startsWith("/uploads/")) {
      throw new Error("pin_artwork requires imageUrl from /uploads/");
    }
    const title =
      typeof payload.title === "string" ? payload.title.trim().slice(0, MAX_TITLE_LENGTH) : null;
    const taken = occupiedSlots(this.db, code);
    let slotIndex =
      typeof payload.slotIndex === "number" && Number.isInteger(payload.slotIndex)
        ? payload.slotIndex
        : -1;
    if (slotIndex < 0) {
      slotIndex = [...Array(MAX_PIN_SLOTS).keys()].find((slot) => !taken.has(slot)) ?? -1;
    }
    if (slotIndex < 0 || slotIndex >= MAX_PIN_SLOTS) {
      throw new Error("No free pin slots");
    }
    if (taken.has(slotIndex)) {
      throw new Error(`Slot ${slotIndex} is already occupied`);
    }
    const row = insertPin(this.db, {
      roomCode: code,
      sender: client.name,
      title,
      imageUrl: payload.imageUrl,
      slotIndex,
      createdAt: Date.now(),
    });
    this.broadcast(code, { type: "pin_artwork", pin: toPinPublic(row) });
  }

  private onUnpin(code: string, payload: Record<string, unknown>): void {
    this.requireRoom(code);
    const pinId = Number(payload.pinId);
    if (!Number.isInteger(pinId)) {
      throw new Error("unpin_artwork requires pinId");
    }
    const pin = getPin(this.db, pinId);
    if (!pin || pin.room_code !== code) {
      throw new Error("Pin not found");
    }
    deletePin(this.db, pinId);
    this.broadcast(code, { type: "unpin_artwork", pinId, slotIndex: pin.slot_index });
  }

  private tickFocusingRooms(): void {
    const now = Date.now();
    for (const room of listFocusingRooms(this.db)) {
      const remaining = remainingSeconds(room, now) ?? 0;
      if (remaining <= 0) {
        completeRoomTimer(this.db, room.code);
        const updated = getRoom(this.db, room.code);
        if (!updated) continue;
        this.broadcast(room.code, {
          type: "timer_complete",
          status: "completed",
          remainingSec: 0,
          serverNow: now,
          room: toRoomPublic(updated, now),
        });
        continue;
      }
      if (this.hubs.has(room.code)) {
        this.broadcast(room.code, {
          type: "timer_tick",
          remainingSec: remaining,
          startedAt: room.started_at,
          durationSec: room.duration_sec,
          serverNow: now,
        });
      }
    }
  }

  private requireRoom(code: string): RoomRow {
    const room = getRoom(this.db, code);
    if (!room) throw new Error("Room not found");
    return room;
  }

  private broadcast(code: string, payload: unknown, except?: WebSocket): void {
    const hub = this.hubs.get(code);
    if (!hub) return;
    const data = JSON.stringify(payload);
    for (const client of hub.clients.values()) {
      if (except && client.socket === except) continue;
      this.sendRaw(client.socket, data);
    }
  }

  private send(socket: WebSocket, payload: unknown): void {
    this.sendRaw(socket, JSON.stringify(payload));
  }

  private sendRaw(socket: WebSocket, data: string): void {
    if (socket.readyState === 1) {
      socket.send(data);
    }
  }
}
