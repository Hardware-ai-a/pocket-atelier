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
