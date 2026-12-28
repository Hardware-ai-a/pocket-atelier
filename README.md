# Pocket Atelier

A 2-player small-map focus timer and collaborative art studio built for Android (Landscape APK) with a lightweight self-hosted backend on XVer Cloud.

## Concept
Two friends enter a shared **2.5D Isometric Diorama** studio, pick or write an art prompt, and start a focus timer using either:
- **Desk Companion Mode** — place the phone upright beside your desk with the screen awake while both avatars sketch and daylight shifts through the studio window.
- **Face-Down / Screen-Off Mode** — flip the phone face-down or lock the screen completely out of sight while the server tracks the session and chimes when time is up.

When the timer finishes, both players return to the studio to upload their artwork, pin it onto the shared studio wall, and chat in real time.

## Architecture
- `backend/` — Node.js + TypeScript + Fastify + WebSocket + SQLite + compressed image upload storage, deployed via Docker Compose on XVer Cloud VPS (`xver-yaimc2`).
- `client/` — Landscape-locked Android app (Capacitor + TypeScript + 2.5D Isometric Canvas/PixiJS renderer).
- `.github/workflows/` — Automated Android APK build & direct **GitHub Releases** publishing (no `.zip` wrapper).

See [`docs/SPEC.md`](docs/SPEC.md) for the complete architecture, protocol, and milestone specification.

## Backend (Milestone 1)

```bash
cd backend
npm install
DATA_DIR=../data npm run dev
```

Smoke test:

```bash
cd backend
npm run smoke
```

Docker (from the repo root):

```bash
docker compose up -d --build
curl http://127.0.0.1:3000/health
```

SQLite and uploads persist in `./data`. See [`backend/README.md`](backend/README.md) for the HTTP and WebSocket protocol.

## Android client (Milestone 2)

```bash
cd client
npm install
npm run dev
```

See [`client/README.md`](client/README.md) for the debug APK build and GitHub Releases signing notes.
