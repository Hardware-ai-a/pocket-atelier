import Database from "better-sqlite3";
import { DB_PATH } from "./config.js";
import type { MessageRow, PinRow, RoomRow } from "./types.js";

export type SqliteDb = Database.Database;

export function openDatabase(path = DB_PATH): SqliteDb {
  const db = new Database(path);
  db.pragma("journal_mode = WAL");
  db.pragma("synchronous = NORMAL");
  db.pragma("foreign_keys = ON");
  db.pragma("busy_timeout = 3000");
  migrate(db);
  return db;
}

function migrate(db: SqliteDb): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS rooms (
      code TEXT PRIMARY KEY,
      prompt TEXT,
      timer_mode TEXT,
      duration_sec INTEGER,
      started_at INTEGER,
      status TEXT,
      created_at INTEGER
    );

    CREATE TABLE IF NOT EXISTS messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      room_code TEXT,
      sender TEXT,
      body TEXT,
      image_url TEXT,
      created_at INTEGER
    );

    CREATE TABLE IF NOT EXISTS pins (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      room_code TEXT,
      sender TEXT,
      title TEXT,
      image_url TEXT,
      slot_index INTEGER,
      created_at INTEGER
    );

    CREATE INDEX IF NOT EXISTS idx_messages_room ON messages(room_code, id);
    CREATE INDEX IF NOT EXISTS idx_pins_room ON pins(room_code, slot_index);
  `);
}

export function insertRoom(
  db: SqliteDb,
  room: {
    code: string;
    prompt: string | null;
    timerMode: string | null;
    durationSec: number | null;
    startedAt: number | null;
    status: string;
    createdAt: number;
  },
): void {
  db.prepare(
    `INSERT INTO rooms (code, prompt, timer_mode, duration_sec, started_at, status, created_at)
     VALUES (@code, @prompt, @timerMode, @durationSec, @startedAt, @status, @createdAt)`,
  ).run(room);
}

export function getRoom(db: SqliteDb, code: string): RoomRow | undefined {
  return db.prepare(`SELECT * FROM rooms WHERE code = ?`).get(code) as RoomRow | undefined;
}

export function updateRoomPrompt(db: SqliteDb, code: string, prompt: string): void {
  db.prepare(`UPDATE rooms SET prompt = ? WHERE code = ?`).run(prompt, code);
}

export function startRoomTimer(
  db: SqliteDb,
  code: string,
  durationSec: number,
  timerMode: string,
  startedAt: number,
): void {
  db.prepare(
    `UPDATE rooms
     SET duration_sec = ?, timer_mode = ?, started_at = ?, status = 'focusing'
     WHERE code = ?`,
  ).run(durationSec, timerMode, startedAt, code);
}

export function cancelRoomTimer(db: SqliteDb, code: string): void {
  db.prepare(
    `UPDATE rooms
     SET started_at = NULL, status = 'waiting'
     WHERE code = ?`,
  ).run(code);
}

export function completeRoomTimer(db: SqliteDb, code: string): void {
  db.prepare(`UPDATE rooms SET status = 'completed' WHERE code = ?`).run(code);
}

export function listFocusingRooms(db: SqliteDb): RoomRow[] {
  return db.prepare(`SELECT * FROM rooms WHERE status = 'focusing'`).all() as RoomRow[];
}

export function insertMessage(
  db: SqliteDb,
  message: {
    roomCode: string;
    sender: string;
    body: string;
    imageUrl: string | null;
    createdAt: number;
  },
): MessageRow {
  const result = db
    .prepare(
      `INSERT INTO messages (room_code, sender, body, image_url, created_at)
       VALUES (@roomCode, @sender, @body, @imageUrl, @createdAt)`,
    )
    .run(message);
  return db.prepare(`SELECT * FROM messages WHERE id = ?`).get(result.lastInsertRowid) as MessageRow;
}

export function listMessages(db: SqliteDb, roomCode: string, limit = 100): MessageRow[] {
  return db
    .prepare(
      `SELECT * FROM (
         SELECT * FROM messages WHERE room_code = ? ORDER BY id DESC LIMIT ?
       ) ORDER BY id ASC`,
    )
    .all(roomCode, limit) as MessageRow[];
}

export function insertPin(
  db: SqliteDb,
  pin: {
    roomCode: string;
    sender: string;
    title: string | null;
    imageUrl: string;
    slotIndex: number;
    createdAt: number;
  },
): PinRow {
  const result = db
    .prepare(
      `INSERT INTO pins (room_code, sender, title, image_url, slot_index, created_at)
       VALUES (@roomCode, @sender, @title, @imageUrl, @slotIndex, @createdAt)`,
    )
    .run(pin);
  return db.prepare(`SELECT * FROM pins WHERE id = ?`).get(result.lastInsertRowid) as PinRow;
}

export function listPins(db: SqliteDb, roomCode: string): PinRow[] {
  return db
    .prepare(`SELECT * FROM pins WHERE room_code = ? ORDER BY slot_index ASC, id ASC`)
    .all(roomCode) as PinRow[];
}

export function getPin(db: SqliteDb, id: number): PinRow | undefined {
  return db.prepare(`SELECT * FROM pins WHERE id = ?`).get(id) as PinRow | undefined;
}

export function deletePin(db: SqliteDb, id: number): void {
  db.prepare(`DELETE FROM pins WHERE id = ?`).run(id);
}

export function occupiedSlots(db: SqliteDb, roomCode: string): Set<number> {
  const rows = db
    .prepare(`SELECT slot_index FROM pins WHERE room_code = ?`)
    .all(roomCode) as Array<{ slot_index: number }>;
  return new Set(rows.map((row) => row.slot_index));
}
