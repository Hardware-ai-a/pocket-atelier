import type { RoomSnapshot } from "./types";

const API_KEY = "pocket-atelier.apiBase";
const NAME_KEY = "pocket-atelier.name";
const SESSIONS_KEY = "pocket-atelier.completedSessions";

export function defaultApiBase(): string {
  return (
    localStorage.getItem(API_KEY) ||
    import.meta.env.VITE_API_BASE ||
    "http://127.0.0.1:3000"
  );
}

export function saveApiBase(value: string): void {
  localStorage.setItem(API_KEY, value.replace(/\/$/, ""));
}

export function loadName(): string {
  return localStorage.getItem(NAME_KEY) || "";
}

export function saveName(name: string): void {
  localStorage.setItem(NAME_KEY, name);
}

export function loadCompletedSessions(): number {
  return Number(localStorage.getItem(SESSIONS_KEY) || "0") || 0;
}

export function saveCompletedSessions(count: number): void {
  localStorage.setItem(SESSIONS_KEY, String(count));
}

export function wsUrl(apiBase: string, code: string, name: string): string {
  const url = new URL(apiBase);
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  url.pathname = `/ws/${code}`;
  url.search = `name=${encodeURIComponent(name)}`;
  return url.toString();
}

export function assetUrl(apiBase: string, path: string): string {
  if (path.startsWith("http://") || path.startsWith("https://") || path.startsWith("blob:")) {
    return path;
  }
  return `${apiBase.replace(/\/$/, "")}${path}`;
}

async function parseJson<T>(res: Response): Promise<T> {
  const body = (await res.json()) as T & { error?: string };
  if (!res.ok) {
    throw new Error(body.error || `Request failed (${res.status})`);
  }
  return body;
}

export async function createRoom(
  apiBase: string,
  payload: { prompt?: string; durationSec?: number; timerMode?: string },
): Promise<RoomSnapshot & { code: string }> {
  const res = await fetch(`${apiBase}/api/rooms`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
  });
  return parseJson(res);
}

export async function fetchRoom(apiBase: string, code: string): Promise<RoomSnapshot> {
  const res = await fetch(`${apiBase}/api/rooms/${encodeURIComponent(code)}`);
  return parseJson(res);
}

export async function uploadImage(apiBase: string, code: string, blob: Blob): Promise<{ url: string }> {
  const form = new FormData();
  form.append("file", blob, blob.type === "image/webp" ? "artwork.webp" : "artwork.jpg");
  const res = await fetch(`${apiBase}/api/rooms/${encodeURIComponent(code)}/upload`, {
    method: "POST",
    body: form,
  });
  return parseJson(res);
}
