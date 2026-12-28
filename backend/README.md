# Pocket Atelier backend

Node.js 22 + TypeScript + Fastify + WebSocket + SQLite. Designed to stay under 150 MB RAM on a 2 GB Ubuntu VPS.

## Local

```bash
cd backend
npm install
DATA_DIR=../data npm run dev
# or
npm run build && DATA_DIR=../data npm start
```

Health check: `curl http://127.0.0.1:3000/health`

Smoke test (boots a temporary server):

```bash
cd backend
npm run smoke
```

## Docker

From the repository root:

```bash
docker compose up -d --build
curl http://127.0.0.1:3000/health
```

SQLite and uploads persist in `./data` (`/data` in the container).

## HTTP

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/health` | `{ ok: true, uptime }` |
| `POST` | `/api/rooms` | Create a 2-player room, returns a 6-character code |
| `GET` | `/api/rooms/:code` | Room state, recent messages, pins, connected players |
| `POST` | `/api/rooms/:code/upload` | Multipart image (`file`), max 5 MB, stored as WebP |
| `GET` | `/uploads/:filename` | Serve uploaded artwork with cache headers |

`POST /api/rooms` accepts optional JSON: `{ prompt, durationSec, timerMode }` where `timerMode` is `desk` or `facedown`.

## WebSocket

`WS /ws/:code?name=<player>`

The server owns timer state (`startedAt`, `durationSec`). Clients render remaining time from those fields plus `serverNow`.

Client → server:

- `presence` `{ state }` — `idle | focusing_desk | focusing_facedown | away | done`
- `timer_start` `{ durationSec, timerMode }`
- `timer_cancel`
- `prompt_update` `{ prompt }`
- `chat_message` `{ body, imageUrl? }`
- `pin_artwork` `{ imageUrl, title?, slotIndex? }`
- `unpin_artwork` `{ pinId }`
- `ping`

Server → client:

- `snapshot` on join
- `presence`, `timer_start`, `timer_tick`, `timer_cancel`, `timer_complete`
- `prompt_update`, `chat_message`, `pin_artwork`, `unpin_artwork`
- `system`, `error`, `pong`

A third concurrent player is rejected. Reconnecting with the same name replaces the previous socket.
