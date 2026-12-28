# Pocket Atelier client

Landscape Android studio built with Vite, TypeScript, PixiJS v8, and Capacitor 7.

## Browser preview

```bash
cd client
npm install
npm run dev
```

Set the backend URL on the lobby screen (default `http://127.0.0.1:3000`). You can also bake a default with `VITE_API_BASE`.

## Android debug APK

Requires JDK 21 and an Android SDK (`ANDROID_HOME`).

```bash
cd client
npm install
npm run build
npx cap add android   # first time only
npx cap sync android
cd android
./gradlew assembleDebug
```

The debug APK is written to `android/app/build/outputs/apk/debug/app-debug.apk`.

The app is locked to `sensorLandscape`, keeps the screen awake in Desk Companion Mode, watches accelerometer `z < -7.5` for Face-Down Mode, and schedules a local notification when the server-authoritative timer completes.

## Release signing

`.github/workflows/android-release.yml` builds on `v*.*.*` tags or manual dispatch and attaches `pocket-atelier-<tag>.apk` to the GitHub Release.

If these repository secrets exist, the workflow produces a release-signed APK:

- `ANDROID_KEYSTORE_BASE64` — base64 of the upload keystore
- `ANDROID_KEYSTORE_PASSWORD`
- `ANDROID_KEY_ALIAS`
- `ANDROID_KEY_PASSWORD`

If they are missing, the workflow falls back to the debug keystore so a sideloadable APK is still published.
