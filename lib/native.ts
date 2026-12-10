"use client";

/**
 * Eén plek voor alles wat in de native app (Capacitor) anders werkt dan in de browser.
 * In de browser vallen we terug op web-API's; in de app gebruiken we native plugins
 * voor GPS op de achtergrond, spraak, scherm-wakker-houden, trillen en delen.
 *
 * Plugins worden pas geladen als ze nodig zijn (dynamic import), zodat de
 * webversie er niets van merkt.
 */

import type { BackgroundGeolocationPlugin } from "@capacitor-community/background-geolocation";

export interface RawFix {
  lng: number;
  lat: number;
  accuracy: number;
  heading: number | null;
  speed: number | null;
  timestamp: number;
}

type CapacitorGlobal = { isNativePlatform?: () => boolean; getPlatform?: () => string };

function cap(): CapacitorGlobal | undefined {
  if (typeof window === "undefined") return undefined;
  return (window as unknown as { Capacitor?: CapacitorGlobal }).Capacitor;
}

export function isNative(): boolean {
  return Boolean(cap()?.isNativePlatform?.());
}

export function platform(): "ios" | "android" | "web" {
  const p = cap()?.getPlatform?.();
  return p === "ios" || p === "android" ? p : "web";
}

/* ------------------------------------------------------------------ GPS */

let bgPlugin: BackgroundGeolocationPlugin | null = null;
async function backgroundGeo(): Promise<BackgroundGeolocationPlugin> {
  if (!bgPlugin) {
    const { registerPlugin } = await import("@capacitor/core");
    bgPlugin = registerPlugin<BackgroundGeolocationPlugin>("BackgroundGeolocation");
  }
  return bgPlugin;
}

/**
 * Volgt de locatie. Native: ook als het scherm uit is of de app op de achtergrond staat.
 * Geeft een functie terug om te stoppen.
 */
export async function watchLocation(
  onFix: (f: RawFix) => void,
  onError: (kind: "denied" | "unavailable") => void,
  texts: { title: string; message: string },
): Promise<() => void> {
  if (isNative()) {
    try {
      if (platform() === "android") {
        // Android 13+: zonder notificatie-toestemming geen zichtbare melding voor GPS op de achtergrond.
        const { LocalNotifications } = await import("@capacitor/local-notifications");
        await LocalNotifications.requestPermissions().catch(() => undefined);
      }
      const geo = await backgroundGeo();
      const id = await geo.addWatcher(
        {
          backgroundTitle: texts.title,
          backgroundMessage: texts.message,
          requestPermissions: true,
          stale: false,
          distanceFilter: 0,
        },
        (loc, err) => {
          if (err) {
            onError(err.code === "NOT_AUTHORIZED" ? "denied" : "unavailable");
            return;
          }
          if (!loc) return;
          onFix({
            lng: loc.longitude,
            lat: loc.latitude,
            accuracy: loc.accuracy,
            heading: loc.bearing,
            speed: loc.speed,
            timestamp: loc.time ?? Date.now(),
          });
        },
      );
      return () => void geo.removeWatcher({ id }).catch(() => undefined);
    } catch {
      onError("unavailable");
      return () => undefined;
    }
  }

  if (typeof navigator === "undefined" || !("geolocation" in navigator)) {
    onError("unavailable");
    return () => undefined;
  }
  const id = navigator.geolocation.watchPosition(
    (pos) =>
      onFix({
        lng: pos.coords.longitude,
        lat: pos.coords.latitude,
        accuracy: pos.coords.accuracy,
        heading: pos.coords.heading,
        speed: pos.coords.speed,
        timestamp: pos.timestamp || Date.now(),
      }),
    (err) => onError(err.code === err.PERMISSION_DENIED ? "denied" : "unavailable"),
    { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 },
  );
  return () => navigator.geolocation.clearWatch(id);
}

export async function openAppSettings() {
  if (isNative()) (await backgroundGeo()).openSettings().catch(() => undefined);
}

/* ---------------------------------------------------------------- Spraak */

export async function nativeSpeak(text: string, lang: string, interrupt: boolean): Promise<boolean> {
  if (!isNative()) return false;
  try {
    const { TextToSpeech, QueueStrategy } = await import("@capacitor-community/text-to-speech");
    // "playback": blijft hoorbaar met scherm uit en zet muziek even zachter.
    await TextToSpeech.speak({
      text,
      lang,
      rate: 1.0,
      pitch: 1.0,
      volume: 1.0,
      category: "playback",
      queueStrategy: interrupt ? QueueStrategy.Flush : QueueStrategy.Add,
    });
    return true;
  } catch {
    return false;
  }
}

export async function nativeStopSpeaking() {
  if (!isNative()) return;
  try {
    const { TextToSpeech } = await import("@capacitor-community/text-to-speech");
    await TextToSpeech.stop();
  } catch {}
}

/* ------------------------------------------------------- Scherm wakker */

let wakeLock: WakeLockSentinel | null = null;

/** Houdt het scherm aan. Geeft false terug als dat niet lukt. */
export async function keepAwake(): Promise<boolean> {
  if (isNative()) {
    try {
      const { KeepAwake } = await import("@capacitor-community/keep-awake");
      await KeepAwake.keepAwake();
      return true;
    } catch {
      return false;
    }
  }
  try {
    if (!("wakeLock" in navigator)) return false;
    wakeLock = await navigator.wakeLock.request("screen");
    return true;
  } catch {
    return false;
  }
}

export async function allowSleep() {
  if (isNative()) {
    try {
      const { KeepAwake } = await import("@capacitor-community/keep-awake");
      await KeepAwake.allowSleep();
    } catch {}
    return;
  }
  await wakeLock?.release().catch(() => undefined);
  wakeLock = null;
}

/** Na terugkeren naar de app (web): wake lock is dan vervallen en moet opnieuw. */
export async function reacquireWakeLock() {
  if (isNative() || !wakeLock || !wakeLock.released) return;
  try {
    wakeLock = await navigator.wakeLock.request("screen");
  } catch {}
}

/* --------------------------------------------------------------- Trillen */

export async function haptic(kind: "light" | "turn" | "alert" = "turn") {
  if (isNative()) {
    try {
      const { Haptics, ImpactStyle, NotificationType } = await import("@capacitor/haptics");
      if (kind === "alert") await Haptics.notification({ type: NotificationType.Warning });
      else await Haptics.impact({ style: kind === "light" ? ImpactStyle.Light : ImpactStyle.Medium });
    } catch {}
    return;
  }
  try {
    navigator.vibrate?.(kind === "alert" ? [80, 60, 80] : kind === "light" ? 20 : 60);
  } catch {}
}

/* ----------------------------------------------------------------- Delen */

async function blobToBase64(blob: Blob): Promise<string> {
  const buf = new Uint8Array(await blob.arrayBuffer());
  let bin = "";
  for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return btoa(bin);
}

/**
 * Deelt een afbeelding (bijv. het ritrapport) met tekst.
 * Native: via het deelmenu van het toestel. Web: Web Share met bestand, anders link, anders download.
 */
/** Een al gemaakt plaatje delen (deelmenu), of downloaden als delen niet kan. */
export async function shareBlob(blob: Blob, text: string, fileName: string, link?: string): Promise<"shared" | "downloaded" | "failed"> {
  try {
    if (isNative()) {
      const { Filesystem, Directory } = await import("@capacitor/filesystem");
      const { Share } = await import("@capacitor/share");
      const written = await Filesystem.writeFile({ path: fileName, data: await blobToBase64(blob), directory: Directory.Cache });
      await Share.share({ text, files: [written.uri], url: link });
      return "shared";
    }
    const file = new File([blob], fileName, { type: blob.type || "image/png" });
    if (navigator.canShare?.({ files: [file] })) {
      await navigator.share({ files: [file], text });
      return "shared";
    }
    if (navigator.share && link) {
      await navigator.share({ text, url: link });
      return "shared";
    }
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = fileName;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    try {
      if (link) await navigator.clipboard?.writeText(link);
    } catch {}
    return "downloaded";
  } catch (e) {
    if ((e as Error).name === "AbortError") return "shared";
    return "failed";
  }
}

export async function shareImage(
  imageUrl: string,
  text: string,
  fileName = "viavia.png",
  init?: RequestInit,
  link?: string,
): Promise<"shared" | "downloaded" | "failed"> {
  try {
    const res = await fetch(imageUrl, init);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const blob = await res.blob();

    if (isNative()) {
      const { Filesystem, Directory } = await import("@capacitor/filesystem");
      const { Share } = await import("@capacitor/share");
      const written = await Filesystem.writeFile({
        path: fileName,
        data: await blobToBase64(blob),
        directory: Directory.Cache,
      });
      await Share.share({ text, files: [written.uri], url: link });
      return "shared";
    }

    const file = new File([blob], fileName, { type: "image/png" });
    if (navigator.canShare?.({ files: [file] })) {
      await navigator.share({ files: [file], text });
      return "shared";
    }
    if (navigator.share) {
      await navigator.share({ text, url: link ?? new URL(imageUrl, location.href).toString() });
      return "shared";
    }
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = fileName;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    return "downloaded";
  } catch (e) {
    if ((e as Error).name === "AbortError") return "shared";
    return "failed";
  }
}

/* ------------------------------------------------------- App-integratie */

/** Statusbalk afstemmen op het thema (alleen native). */
export async function setStatusBar(dark: boolean) {
  if (!isNative()) return;
  try {
    const { StatusBar, Style } = await import("@capacitor/status-bar");
    await StatusBar.setStyle({ style: dark ? Style.Dark : Style.Light });
    if (platform() === "android") await StatusBar.setOverlaysWebView({ overlay: true });
  } catch {}
}

/** Android-terugknop. Geeft een opruimfunctie terug. */
export async function onBackButton(handler: () => boolean): Promise<() => void> {
  if (platform() !== "android") return () => undefined;
  try {
    const { App } = await import("@capacitor/app");
    const sub = await App.addListener("backButton", () => {
      if (!handler()) void App.minimizeApp();
    });
    return () => void sub.remove();
  } catch {
    return () => undefined;
  }
}
