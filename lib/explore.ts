import { haversine } from "./geo";
import type { LngLat } from "./types";

/**
 * Explore-modus: bewaart waar je gereden hebt, zodat de kaart alleen die
 * stukken laat zien. Alles blijft op je eigen toestel (localStorage).
 */

const KEY = "dsr-explored";
const MAX_POINTS = 30000;
const MIN_STEP_M = 25;

export interface ExploreData {
  tracks: LngLat[][];
}

let cache: ExploreData | null = null;
let currentTrack: string | null = null;
let saveTimer: ReturnType<typeof setTimeout> | null = null;
const listeners = new Set<() => void>();

export function loadExplored(): ExploreData {
  if (cache) return cache;
  try {
    const raw = localStorage.getItem(KEY);
    cache = raw ? (JSON.parse(raw) as ExploreData) : { tracks: [] };
  } catch {
    cache = { tracks: [] };
  }
  return cache;
}

function persist() {
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    try {
      localStorage.setItem(KEY, JSON.stringify(cache));
    } catch {}
  }, 3000);
}

/** Voeg een positie toe aan het spoor van deze rit (`tripId`). */
export function recordPosition(tripId: string, c: LngLat) {
  const data = loadExplored();
  const p: LngLat = [Math.round(c[0] * 1e5) / 1e5, Math.round(c[1] * 1e5) / 1e5];
  if (currentTrack !== tripId || !data.tracks.length) {
    data.tracks.push([p]);
    currentTrack = tripId;
  } else {
    const t = data.tracks[data.tracks.length - 1];
    const last = t[t.length - 1];
    const d = haversine(last, p);
    if (d < MIN_STEP_M) return;
    // Grote sprong (bijv. GPS-uitval): nieuw spoor, geen streep dwars door het land.
    if (d > 2000) data.tracks.push([p]);
    else t.push(p);
  }
  // Te veel punten: oudste sporen inkorten.
  let total = data.tracks.reduce((n, t) => n + t.length, 0);
  while (total > MAX_POINTS && data.tracks.length > 1) {
    total -= data.tracks.shift()!.length;
  }
  persist();
  listeners.forEach((l) => l());
}

export function clearExplored() {
  cache = { tracks: [] };
  currentTrack = null;
  try {
    localStorage.removeItem(KEY);
  } catch {}
  listeners.forEach((l) => l());
}

export function onExploredChange(fn: () => void) {
  listeners.add(fn);
  return () => void listeners.delete(fn);
}

/** Gereden kilometers in de verkenningskaart. */
export function exploredKm(): number {
  const data = loadExplored();
  let m = 0;
  for (const t of data.tracks) for (let i = 1; i < t.length; i++) m += haversine(t[i - 1], t[i]);
  return m / 1000;
}
