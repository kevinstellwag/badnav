import { useSyncExternalStore } from "react";
import { supabase } from "./supabase";
import type { LngLat, Place } from "./types";

/**
 * Eigen plekken: Thuis, Werk en plekken met een eigen naam.
 * Altijd ook op dit toestel bewaard (werkt zonder account). Ben je ingelogd, dan staan ze
 * in Supabase (tabel saved_places) en zijn ze op al je apparaten hetzelfde.
 */

export type PlaceType = "home" | "work" | "custom";

export interface SavedPlace {
  id: string;
  type: PlaceType;
  /** Naam die je zelf gaf (bij home/work leeg: dan tonen we "Thuis"/"Werk"). */
  name: string;
  address: string;
  coord: LngLat;
}

const KEY = "viavia-places";
let cache: SavedPlace[] | null = null;
let userId: string | null = null;
const listeners = new Set<() => void>();

function read(): SavedPlace[] {
  if (cache) return cache;
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "[]") as SavedPlace[];
    cache = Array.isArray(raw) ? raw.filter((p) => p && Array.isArray(p.coord)) : [];
  } catch {
    cache = [];
  }
  return cache;
}

function write(list: SavedPlace[]) {
  cache = sortPlaces(list);
  try {
    localStorage.setItem(KEY, JSON.stringify(cache));
  } catch {}
  listeners.forEach((l) => l());
}

const ORDER: Record<PlaceType, number> = { home: 0, work: 1, custom: 2 };
function sortPlaces(list: SavedPlace[]) {
  return [...list].sort((a, b) => ORDER[a.type] - ORDER[b.type] || a.name.localeCompare(b.name));
}

const localId = () => `local-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

interface Row {
  id: string;
  type: PlaceType;
  name: string;
  address: string | null;
  lng: number;
  lat: number;
}
const fromRow = (r: Row): SavedPlace => ({ id: r.id, type: r.type, name: r.name ?? "", address: r.address ?? "", coord: [r.lng, r.lat] });
const toRow = (p: SavedPlace) => ({ type: p.type, name: p.name.slice(0, 40), address: p.address.slice(0, 200), lng: p.coord[0], lat: p.coord[1] });

/**
 * Bij inloggen: plekken van dit toestel die het account nog niet kent, uploaden;
 * daarna is de lijst van het account leidend. Bij uitloggen blijft de lijst lokaal staan.
 */
export async function syncPlaces(uid: string | null): Promise<void> {
  userId = uid;
  const sb = supabase();
  if (!sb || !uid) return;
  const { data, error } = await sb.from("saved_places").select("id,type,name,address,lng,lat");
  if (error) return;
  const remote = (data as Row[]).map(fromRow);
  const local = read().filter((p) => p.id.startsWith("local-"));
  const near = (a: LngLat, b: LngLat) => Math.abs(a[0] - b[0]) < 1e-4 && Math.abs(a[1] - b[1]) < 1e-4;
  const missing = local.filter(
    (l) =>
      !remote.some((r) => near(r.coord, l.coord) && r.type === l.type) &&
      // Thuis/Werk bestaat al in het account: die van het account wint.
      !(l.type !== "custom" && remote.some((r) => r.type === l.type)),
  );
  if (missing.length) {
    const { data: added } = await sb.from("saved_places").insert(missing.map(toRow)).select("id,type,name,address,lng,lat");
    if (added) remote.push(...(added as Row[]).map(fromRow));
  }
  if (userId === uid) write(remote);
}

export async function upsertPlace(p: Omit<SavedPlace, "id"> & { id?: string }): Promise<SavedPlace> {
  const list = read();
  // Thuis en Werk bestaan maar één keer: een nieuwe vervangt de oude.
  const replaced = p.type !== "custom" ? list.find((x) => x.type === p.type) : p.id ? list.find((x) => x.id === p.id) : undefined;
  const sb = supabase();
  let saved: SavedPlace = { ...p, id: replaced?.id ?? p.id ?? localId() };
  if (sb && userId) {
    if (replaced && !replaced.id.startsWith("local-")) {
      const { data, error } = await sb.from("saved_places").update(toRow(saved)).eq("id", replaced.id).select("id,type,name,address,lng,lat").single();
      if (error) throw error;
      saved = fromRow(data as Row);
    } else {
      const { data, error } = await sb.from("saved_places").insert(toRow(saved)).select("id,type,name,address,lng,lat").single();
      if (error) throw error;
      saved = fromRow(data as Row);
    }
  }
  write([...list.filter((x) => x.id !== replaced?.id && x.id !== saved.id), saved]);
  return saved;
}

export async function removePlace(id: string): Promise<void> {
  const sb = supabase();
  if (sb && userId && !id.startsWith("local-")) {
    const { error } = await sb.from("saved_places").delete().eq("id", id);
    if (error) throw error;
  }
  write(read().filter((x) => x.id !== id));
}

export function placeTitle(p: SavedPlace, labels: { home: string; work: string }): string {
  return p.type === "home" ? labels.home : p.type === "work" ? labels.work : p.name;
}

export function toPlace(p: SavedPlace, labels: { home: string; work: string }): Place {
  return { label: placeTitle(p, labels), sub: p.address || undefined, coord: p.coord };
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
const EMPTY: SavedPlace[] = [];
export function useSavedPlaces(): SavedPlace[] {
  return useSyncExternalStore(subscribe, read, () => EMPTY);
}

/** Na uitloggen: plekken van het account niet op dit toestel laten staan. */
export function forgetAccountPlaces(): void {
  userId = null;
  write(read().filter((p) => p.id.startsWith("local-")));
}
