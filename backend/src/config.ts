import { mkdirSync } from "node:fs";
import { resolve } from "node:path";

export const PORT = Number(process.env.PORT ?? 3000);
export const HOST = process.env.HOST ?? "0.0.0.0";
export const DATA_DIR = resolve(process.env.DATA_DIR ?? "./data");
export const UPLOAD_DIR = resolve(DATA_DIR, "uploads");
export const DB_PATH = resolve(DATA_DIR, "pocket-atelier.db");
export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
export const MAX_PLAYERS = 2;
export const MAX_PIN_SLOTS = 12;
export const ROOM_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export const ROOM_CODE_LENGTH = 6;
export const TIMER_TICK_MS = 1000;
export const MAX_CHAT_LENGTH = 1000;
export const MAX_PROMPT_LENGTH = 500;
export const MAX_NAME_LENGTH = 24;
export const MAX_TITLE_LENGTH = 80;

export function ensureDataDirs(): void {
  mkdirSync(UPLOAD_DIR, { recursive: true });
}
