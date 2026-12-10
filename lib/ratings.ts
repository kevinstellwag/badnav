import { useEffect, useState, useSyncExternalStore } from "react";
import { supabase, supabaseEnabled } from "./supabase";
import type { LngLat, StopKind } from "./types";

/**
 * Sterren (1–5) en korte reacties op plekken, in Supabase.
 * Lezen kan iedereen; schrijven, wijzigen en melden alleen met een account (RLS).
 */

export interface RatingSummary {
  avg: number;
  count: number;
}

export interface PublicRating {
  id: string;
  stars: number;
  comment: string | null;
  status: "visible" | "reported" | "hidden";
  author: string | null;
  mine: boolean;
  created_at: string;
  updated_at: string;
}

/** Vaste sleutel voor een plek: het OSM-object als we dat kennen, anders naam + afgeronde coördinaat. */
export function ratingKey(p: { name: string; coord: LngLat; details?: { osm?: string } }): string {
  if (p.details?.osm) return `osm:${p.details.osm}`;
  return `geo:${p.name.trim().toLowerCase().slice(0, 60)}@${p.coord[1].toFixed(4)},${p.coord[0].toFixed(4)}`;
}

/* --------------------------------------------------------- Taalfilter */

// Basisfilter (NL + EN). Bewust kort en streng op de ergste woorden; de rest vangt melden op.
// Geen woorden die ook gewoon iets betekenen (eikel, Dick, …).
const BAD = [
  "kanker", "kankerlijer", "tering", "teringlijer", "tyfus", "tyfuslijer", "klootzak", "kutwijf", "hoer", "hoeren",
  "hoerenjong", "flikker", "mongool", "godverdomme", "neuk", "neuken", "kut", "lul", "kech",
  "fuck", "fucking", "fucked", "shitty", "motherfucker", "shit", "bitch", "cunt", "asshole", "bastard", "whore", "slut",
  "retard", "faggot", "fag", "nigger", "nigga", "neger", "wanker", "twat", "bollocks",
];
const LEET: Record<string, string> = { "0": "o", "1": "i", "3": "e", "4": "a", "5": "s", "7": "t", "@": "a", $: "s", "!": "i" };

function normalize(s: string) {
  return s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[013457@$!]/g, (c) => LEET[c] ?? c)
    .replace(/(.)\1+/g, "$1");
}
// Dubbele letters tellen als één ("fuuuck", "klootzak" → "klotzak").
const BAD_N = BAD.map((b) => b.replace(/(.)\1+/g, "$1"));

/** true als de tekst een woord bevat dat we niet toestaan. */
export function hasProfanity(text: string): boolean {
  const words = normalize(text).split(/[^a-z]+/).filter(Boolean);
  const hit = (w: string) => BAD_N.includes(w) || BAD_N.some((b) => b.length >= 5 && w.length > b.length && w.startsWith(b));
  if (words.some(hit)) return true;
  // Uit elkaar geschreven: "f u c k".
  let run = "";
  for (const w of [...words, "--"]) {
    if (w.length === 1) run += w;
    else {
      if (run.length >= 3 && (hit(run) || BAD_N.some((b) => b.length >= 4 && run.includes(b)))) return true;
      run = "";
    }
  }
  return false;
}

/* -------------------------------------------- Gemiddelden (gedeeld, gecachet) */

const summaries = new Map<string, RatingSummary | null>();
let version = 0;
const listeners = new Set<() => void>();
const emit = () => {
  version++;
  listeners.forEach((l) => l());
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

const inflight = new Set<string>();
/** Haalt gemiddelden op voor plekken die we nog niet kennen (in één verzoek). */
export async function loadSummaries(keys: string[], force = false): Promise<void> {
  const sb = supabase();
  if (!sb) return;
  const todo = [...new Set(keys)].filter((k) => (force || !summaries.has(k)) && !inflight.has(k));
  if (!todo.length) return;
  todo.forEach((k) => inflight.add(k));
  try {
    for (let i = 0; i < todo.length; i += 80) {
      const part = todo.slice(i, i + 80);
      const { data, error } = await sb.from("place_rating_summary").select("place_key,avg_stars,rating_count").in("place_key", part);
      if (error) throw error;
      const got = new Map((data ?? []).map((r: { place_key: string; avg_stars: number; rating_count: number }) => [r.place_key, r]));
      for (const k of part) {
        const r = got.get(k);
        summaries.set(k, r && r.rating_count > 0 ? { avg: Number(r.avg_stars), count: r.rating_count } : null);
      }
    }
    emit();
  } catch {
    // Geen verbinding: gewoon geen sterren tonen.
  } finally {
    todo.forEach((k) => inflight.delete(k));
  }
}

/** Gemiddelden voor een lijst plekken; laadt vanzelf wat ontbreekt. */
export function useRatingSummaries(keys: string[]): (key: string) => RatingSummary | null {
  useSyncExternalStore(subscribe, () => version, () => 0);
  const joined = keys.join("|");
  useEffect(() => {
    if (supabaseEnabled && joined) void loadSummaries(joined.split("|"));
  }, [joined]);
  return (k: string) => summaries.get(k) ?? null;
}

/* -------------------------------------------------------- Lezen en schrijven */

export async function fetchRatings(key: string): Promise<PublicRating[]> {
  const sb = supabase();
  if (!sb) return [];
  const { data, error } = await sb
    .from("ratings_public")
    .select("id,stars,comment,status,author,mine,created_at,updated_at")
    .eq("place_key", key)
    .order("updated_at", { ascending: false })
    .limit(100);
  if (error) throw error;
  return (data ?? []) as PublicRating[];
}

export async function saveRating(
  place: { key: string; name: string; kind: StopKind; coord: LngLat },
  stars: number,
  comment: string,
  existingId?: string,
): Promise<void> {
  const sb = supabase();
  if (!sb) throw new Error("disabled");
  const text = comment.trim().replace(/\s+/g, " ").slice(0, 280) || null;
  if (existingId) {
    const { error } = await sb.from("ratings").update({ stars, comment: text }).eq("id", existingId);
    if (error) throw error;
  } else {
    const { error } = await sb.from("ratings").insert({
      place_key: place.key,
      place_name: place.name.slice(0, 120),
      place_kind: place.kind,
      lng: place.coord[0],
      lat: place.coord[1],
      stars,
      comment: text,
    });
    if (error) throw error;
  }
  await loadSummaries([place.key], true);
}

export async function deleteRating(id: string, key: string): Promise<void> {
  const sb = supabase();
  if (!sb) return;
  const { error } = await sb.from("ratings").delete().eq("id", id);
  if (error) throw error;
  await loadSummaries([key], true);
}

/** Melden. Geeft "already" terug als je deze reactie al eerder meldde. */
export async function reportRating(id: string, reason = "inappropriate"): Promise<"ok" | "already"> {
  const sb = supabase();
  if (!sb) throw new Error("disabled");
  const { error } = await sb.from("rating_reports").insert({ rating_id: id, reason });
  if (error) {
    if ((error as { code?: string }).code === "23505") return "already";
    throw error;
  }
  return "ok";
}

/** Kleine hook: ratings van één plek, met herladen. */
export function usePlaceRatings(key: string | null) {
  const [state, setState] = useState<{ loading: boolean; error: boolean; list: PublicRating[] }>({ loading: Boolean(key), error: false, list: [] });
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!key || !supabaseEnabled) return;
    let alive = true;
    setState((s) => ({ ...s, loading: true, error: false }));
    fetchRatings(key)
      .then((list) => alive && setState({ loading: false, error: false, list }))
      .catch(() => alive && setState({ loading: false, error: true, list: [] }));
    return () => {
      alive = false;
    };
  }, [key, tick]);
  return { ...state, reload: () => setTick((n) => n + 1) };
}
