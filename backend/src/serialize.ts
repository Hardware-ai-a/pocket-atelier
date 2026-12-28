import type {
  MessagePublic,
  MessageRow,
  PinPublic,
  PinRow,
  RoomPublic,
  RoomRow,
  RoomStatus,
  TimerMode,
} from "./types.js";
import { isRoomStatus, isTimerMode } from "./types.js";

export function remainingSeconds(room: RoomRow, now = Date.now()): number | null {
  if (room.status !== "focusing" || room.started_at == null || room.duration_sec == null) {
    if (room.status === "completed") return 0;
    return room.duration_sec;
  }
  const elapsed = Math.floor((now - room.started_at) / 1000);
  return Math.max(0, room.duration_sec - elapsed);
}

export function toRoomPublic(room: RoomRow, now = Date.now()): RoomPublic {
  const status: RoomStatus = isRoomStatus(room.status) ? room.status : "waiting";
  const timerMode: TimerMode | null = isTimerMode(room.timer_mode) ? room.timer_mode : null;
  return {
    code: room.code,
    prompt: room.prompt,
    timerMode,
    durationSec: room.duration_sec,
    startedAt: room.started_at,
    status,
    createdAt: room.created_at,
    remainingSec: remainingSeconds(room, now),
    serverNow: now,
  };
}

export function toMessagePublic(row: MessageRow): MessagePublic {
  return {
    id: row.id,
    roomCode: row.room_code,
    sender: row.sender,
    body: row.body,
    imageUrl: row.image_url,
    createdAt: row.created_at,
  };
}

export function toPinPublic(row: PinRow): PinPublic {
  return {
    id: row.id,
    roomCode: row.room_code,
    sender: row.sender,
    title: row.title,
    imageUrl: row.image_url,
    slotIndex: row.slot_index,
    createdAt: row.created_at,
  };
}
