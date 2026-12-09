import { useCallback, useSyncExternalStore } from "react";
import type { LngLat } from "./types";

/**
 * Duimpjes voor plekken: alleen op dit toestel bewaard (localStorage), zonder account of server.
 * Een plek wordt herkend aan naam + afgeronde coördinaat, zodat hij bij een volgende route weer klopt.
 */

const KEY = "viavia-likes";
const listeners = new Set<() => void>();
let cache: Set<string> | null = null;

export function placeKey(name: string, coord: LngLat): string {
  return `${name.trim().toLowerCase()}@${coord[1].toFixed(4)},${coord[0].toFixed(4)}`;
}

function read(): Set<string> {
  if (cache) return cache;
  try {
    cache = new Set(JSON.parse(localStorage.getItem(KEY) ?? "[]") as string[]);
  } catch {
    cache = new Set();
  }
  return cache;
}

export function isLiked(key: string): boolean {
  return read().has(key);
}

export function toggleLike(key: string): boolean {
  const next = new Set(read());
  const liked = !next.has(key);
  if (liked) next.add(key);
  else next.delete(key);
  cache = next;
  try {
    localStorage.setItem(KEY, JSON.stringify([...next].slice(-2000)));
  } catch {}
  listeners.forEach((l) => l());
  return liked;
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

/** De set met duimpjes; ververst vanzelf als je ergens een duimpje geeft of weghaalt. */
export function useLikes(): { liked: (key: string) => boolean; toggle: (key: string) => boolean } {
  const set = useSyncExternalStore(subscribe, read, () => EMPTY);
  const liked = useCallback((k: string) => set.has(k), [set]);
  return { liked, toggle: toggleLike };
}
const EMPTY = new Set<string>();
