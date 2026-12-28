export const PRESENCE_STATES = [
  "idle",
  "focusing_desk",
  "focusing_facedown",
  "away",
  "done",
] as const;

export type PresenceState = (typeof PRESENCE_STATES)[number];

export const TIMER_MODES = ["desk", "facedown"] as const;
export type TimerMode = (typeof TIMER_MODES)[number];

export const ROOM_STATUSES = ["waiting", "focusing", "completed"] as const;
export type RoomStatus = (typeof ROOM_STATUSES)[number];

export interface RoomRow {
  code: string;
  prompt: string | null;
  timer_mode: string | null;
  duration_sec: number | null;
  started_at: number | null;
  status: string;
  created_at: number;
}

export interface MessageRow {
  id: number;
  room_code: string;
  sender: string;
  body: string;
  image_url: string | null;
  created_at: number;
}

export interface PinRow {
  id: number;
  room_code: string;
  sender: string;
  title: string | null;
  image_url: string;
  slot_index: number;
  created_at: number;
}

export interface PlayerPresence {
  name: string;
  state: PresenceState;
  connected: boolean;
}

export interface RoomPublic {
  code: string;
  prompt: string | null;
  timerMode: TimerMode | null;
  durationSec: number | null;
  startedAt: number | null;
  status: RoomStatus;
  createdAt: number;
  remainingSec: number | null;
  serverNow: number;
}

export interface MessagePublic {
  id: number;
  roomCode: string;
  sender: string;
  body: string;
  imageUrl: string | null;
  createdAt: number;
}

export interface PinPublic {
  id: number;
  roomCode: string;
  sender: string;
  title: string | null;
  imageUrl: string;
  slotIndex: number;
  createdAt: number;
}

export function isPresenceState(value: unknown): value is PresenceState {
  return typeof value === "string" && (PRESENCE_STATES as readonly string[]).includes(value);
}

export function isTimerMode(value: unknown): value is TimerMode {
  return typeof value === "string" && (TIMER_MODES as readonly string[]).includes(value);
}

export function isRoomStatus(value: unknown): value is RoomStatus {
  return typeof value === "string" && (ROOM_STATUSES as readonly string[]).includes(value);
}
