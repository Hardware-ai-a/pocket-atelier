import { Capacitor } from "@capacitor/core";
import { App } from "@capacitor/app";
import { Camera, CameraResultType, CameraSource } from "@capacitor/camera";
import { LocalNotifications } from "@capacitor/local-notifications";
import { KeepAwake } from "@capacitor-community/keep-awake";

export function isNative(): boolean {
  return Capacitor.isNativePlatform();
}

export async function setKeepAwake(enabled: boolean): Promise<void> {
  try {
    if (enabled) await KeepAwake.keepAwake();
    else await KeepAwake.allowSleep();
  } catch {
    // Browser preview has no WakeLock plugin host.
  }
}

export async function pickArtwork(): Promise<Blob | null> {
  if (isNative()) {
    const photo = await Camera.getPhoto({
      quality: 85,
      resultType: CameraResultType.Uri,
      source: CameraSource.Prompt,
      promptLabelHeader: "Artwork",
      promptLabelPhoto: "Take photo",
      promptLabelPicture: "Choose from gallery",
    });
    if (!photo.webPath) return null;
    const res = await fetch(photo.webPath);
    return await res.blob();
  }

  return await new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "image/*";
    input.onchange = () => resolve(input.files?.[0] ?? null);
    input.click();
  });
}

export async function ensureNotificationPermission(): Promise<void> {
  try {
    await LocalNotifications.requestPermissions();
  } catch {
    if ("Notification" in window && Notification.permission === "default") {
      await Notification.requestPermission();
    }
  }
}

export async function chimeFocusComplete(code: string): Promise<void> {
  const title = "Focus session complete";
  const body = `Room ${code}: time to return to the studio and pin your artwork.`;
  try {
    await LocalNotifications.schedule({
      notifications: [
        {
          id: Date.now() % 100000,
          title,
          body,
          schedule: { at: new Date(Date.now() + 250) },
        },
      ],
    });
    return;
  } catch {
    // Fall through to Web Notification / audio.
  }
  if ("Notification" in window && Notification.permission === "granted") {
    new Notification(title, { body });
  }
  try {
    const ctx = new AudioContext();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.frequency.value = 660;
    gain.gain.value = 0.04;
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.35);
  } catch {
    // Audio is optional.
  }
}

export function onAppActive(handler: (active: boolean) => void): () => void {
  const vis = () => handler(document.visibilityState === "visible");
  document.addEventListener("visibilitychange", vis);
  let removeNative: (() => void) | undefined;
  void App.addListener("appStateChange", ({ isActive }) => handler(isActive)).then((handle) => {
    removeNative = () => {
      void handle.remove();
    };
  });
  return () => {
    document.removeEventListener("visibilitychange", vis);
    removeNative?.();
  };
}

export function watchFaceDown(handler: (faceDown: boolean) => void): () => void {
  const onMotion = (event: DeviceMotionEvent) => {
    const z = event.accelerationIncludingGravity?.z;
    if (typeof z !== "number") return;
    handler(z < -7.5);
  };
  window.addEventListener("devicemotion", onMotion);
  return () => window.removeEventListener("devicemotion", onMotion);
}
