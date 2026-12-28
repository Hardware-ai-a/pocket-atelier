# Pocket Atelier — Technical & Design Specification (v0.1)

## 1. Core Experience & Loop
Pocket Atelier combines a distraction-free focus timer with a cozy 2-player small-map art hangout:
1. **Enter Studio**: Player A creates a 2-player room and shares a 6-character Room Code with Player B.
2. **Set Prompt**: Either player writes a custom art/focus prompt or draws one from a built-in prompt deck.
3. **Focus Session (Dual Mode)**:
   - **Desk Companion Mode (Screen-On)**: Keeps the screen awake via WakeLock. Both avatars sit at their desks and sketch as sunlight/sky transitions across the studio window proportionally to remaining time. Switching to another app triggers a 10-second grace timer before marking focus as broken.
   - **Face-Down / Screen-Off Mode**: Player flips the phone face-down (accelerometer `z < -7.5 m/s^2`) or locks the screen. Because the backend server is the authoritative clock (`startedAt`, `durationSec`), locking the screen never breaks the session; when time expires, a local notification/chime invites both players back.
4. **Reveal & Pin**: Both players upload a photo/drawing (auto-resized and compressed client-side to WebP/JPEG <= 1.5 MB), pin it directly onto the studio's isometric wall board, and chat.

## 2. Visual Direction (Landscape 2.5D Isometric Diorama)
- **Orientation**: Strictly locked to **Landscape** (`sensorLandscape`) on Android.
- **Perspective**: 2.5D Isometric / 3/4 Diorama showing floor + two back walls floating cleanly in the viewport.
  - **Left Wall**: Studio window with dynamic time-of-day sky gradient and light shafts cast across the floor as the focus timer progresses.
  - **Right Wall**: Shared **Art Pinboard** displaying thumbnails of pinned artwork from both players (tapping opens a full-screen lightbox viewer).
  - **Center Floor**: Two personal drawing desks with two distinct character avatars (idle / sketching / away / completed states) and small unlockable desk props earned from completed focus sessions.
- **UI Layout**: Non-blocking HUD. Top-left compact room/timer pill; right-side collapsible drawer for **Chat**, **Prompt**, and **Upload/Pin** so the studio diorama stays clean and unobstructed.

## 3. Backend Specification (`backend/`)
Target host: XVer Cloud VPS (`xver-yaimc2`, Ubuntu 24.04 LTS, 1 vCPU, 2 GB RAM, 2 GB Swap, Docker).
- **Stack**: Node.js 22 + TypeScript + Fastify + `@fastify/websocket` + `better-sqlite3` + `@fastify/multipart`.
- **Database Schema (SQLite)**:
  - `rooms(code TEXT PRIMARY KEY, prompt TEXT, timer_mode TEXT, duration_sec INTEGER, started_at INTEGER, status TEXT, created_at INTEGER)`
  - `messages(id INTEGER PRIMARY KEY AUTOINCREMENT, room_code TEXT, sender TEXT, body TEXT, image_url TEXT, created_at INTEGER)`
  - `pins(id INTEGER PRIMARY KEY AUTOINCREMENT, room_code TEXT, sender TEXT, title TEXT, image_url TEXT, slot_index INTEGER, created_at INTEGER)`
- **Endpoints**:
  - `GET /health` — Health check (`{ ok: true, uptime }`)
  - `POST /api/rooms` — Create 2-player room (returns 6-char code)
  - `GET /api/rooms/:code` — Fetch room state, recent messages, and pinned artworks
  - `POST /api/rooms/:code/upload` — Upload image (max 5 MB, saved to `/data/uploads`, returns `/uploads/<id>.webp`)
  - `GET /uploads/:filename` — Serve uploaded artwork with cache headers
  - `WS /ws/:code?name=<player>` — Real-time sync for:
    - `presence` (max 2 active players, avatar state: `idle | focusing_desk | focusing_facedown | away | done`)
    - `timer_start` / `timer_cancel` / `timer_complete` (server timestamp authoritative)
    - `prompt_update`
    - `chat_message`
    - `pin_artwork` / `unpin_artwork`
- **Containerization**: Single `Dockerfile` + `docker-compose.yml` mounting `./data:/data` for SQLite DB and uploads.

## 4. Android Client & Release CI (`client/`)
- **Stack**: Vite + TypeScript + PixiJS v8 (2.5D Isometric renderer) + **Capacitor 6/7 Android**.
- **Android Plugins**:
  - `@capacitor/app` (detect backgrounding in Desk Companion Mode)
  - `@capacitor/local-notifications` (chime when focus timer finishes in Face-Down/Screen-Off Mode)
  - `@capacitor/camera` (pick from gallery or take photo of traditional sketchbook art)
  - `@capacitor-community/keep-awake` (keep screen on in Desk Companion Mode)
  - Accelerometer / `DeviceMotionEvent` for face-down orientation detection.
- **GitHub Releases CI (`.github/workflows/android-release.yml`)**:
  - Triggered on version tags (`v*.*.*`) or manual `workflow_dispatch`.
  - Builds release/debug APK via Gradle and attaches `pocket-atelier-<tag>.apk` directly to **GitHub Releases** (no `.zip` packaging).

## 5. Milestones
- **Milestone 1 (Backend + VPS Deploy)**: Build `backend/`, Dockerize, deploy to XVer VPS (`xver-yaimc2`), verify `/health`, WebSocket room sync, and image upload.
- **Milestone 2 (Android Isometric Client + Dual Focus Timer + Releases APK)**: Build `client/` with 2.5D Isometric studio, Desk Companion + Face-Down modes, chat/pinboard, and GitHub Releases APK workflow (`v0.1.0`).
