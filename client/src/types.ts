export type PresenceState =
  | "idle"
  | "focusing_desk"
  | "focusing_facedown"
  | "away"
  | "done";

export type TimerMode = "desk" | "facedown";
export type RoomStatus = "waiting" | "focusing" | "completed";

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

export interface PlayerPresence {
  name: string;
  state: PresenceState;
  connected: boolean;
}

export interface RoomSnapshot {
  room: RoomPublic;
  messages: MessagePublic[];
  pins: PinPublic[];
  players: PlayerPresence[];
  serverNow: number;
}

export interface SessionState {
  apiBase: string;
  name: string;
  code: string;
  snapshot: RoomSnapshot | null;
  you: string;
  connected: boolean;
  focusMode: TimerMode;
  focusBroken: boolean;
  graceRemaining: number | null;
  faceDown: boolean;
  completedSessions: number;
}
