import { useSyncExternalStore } from "react";
import { supabase } from "./supabase";
import type { LngLat, StopKind } from "./types";

/**
 * Plekken van de gemeenschap: alle beoordeelde plekken (gemiddelde, aantal, nieuwste reactie),
 * de nieuwste reacties, en je eigen bewaarde plekken.
 */

export interface CommunityPlace {
  place_key: string;
  place_name: string;
  place_kind: StopKind;
  lng: number;
  lat: number;
  avg_stars: number;
  rating_count: number;
  last_rated_at: string;
  last_comment: string | null;
}

export interface FeedItem {
  id: string;
  place_key: string;
  place_name: string;
  place_kind: StopKind;
  lng: number;
  lat: number;
  stars: number;
  comment: string | null;
  author: string | null;
  updated_at: string;
}

export type PlaceSort = "best" | "most" | "recent" | "near";

/** Plekken met beoordelingen. "best": hoogste gemiddelde (bij gelijk: meeste stemmen). */
export async function listPlaces(opts: { sort: PlaceSort; kind?: StopKind | null; near?: LngLat | null; limit?: number }): Promise<CommunityPlace[]> {
  const sb = supabase();
  if (!sb) return [];
  let q = sb.from("places_public").select("place_key,place_name,place_kind,lng,lat,avg_stars,rating_count,last_rated_at,last_comment");
  if (opts.kind) q = q.eq("place_kind", opts.kind);
  if (opts.sort === "near" && opts.near) {
    // Ruwe box van ±40 km; daarna op echte afstand sorteren.
    const [lng, lat] = opts.near;
    const dLat = 0.36;
    const dLng = 0.36 / Math.max(0.2, Math.cos((lat * Math.PI) / 180));
    q = q.gte("lat", lat - dLat).lte("lat", lat + dLat).gte("lng", lng - dLng).lte("lng", lng + dLng);
  }
  if (opts.sort === "best") q = q.order("avg_stars", { ascending: false }).order("rating_count", { ascending: false });
  else if (opts.sort === "most") q = q.order("rating_count", { ascending: false }).order("avg_stars", { ascending: false });
  else q = q.order("last_rated_at", { ascending: false });
  const { data, error } = await q.limit(opts.limit ?? 60);
  if (error) throw error;
  const rows = ((data ?? []) as CommunityPlace[]).map((r) => ({ ...r, avg_stars: Number(r.avg_stars), lng: Number(r.lng), lat: Number(r.lat) }));
  if (opts.sort === "near" && opts.near) {
    const [lng, lat] = opts.near;
    const k = Math.cos((lat * Math.PI) / 180);
    rows.sort((a, b) => ((a.lng - lng) * k) ** 2 + (a.lat - lat) ** 2 - (((b.lng - lng) * k) ** 2 + (b.lat - lat) ** 2));
  }
  return rows;
}

/** De nieuwste reacties (met tekst), van iedereen. */
export async function recentReviews(kind?: StopKind | null, limit = 40): Promise<FeedItem[]> {
  const sb = supabase();
  if (!sb) return [];
  let q = sb
    .from("ratings_public")
    .select("id,place_key,place_name,place_kind,lng,lat,stars,comment,author,updated_at")
    .eq("status", "visible")
    .not("comment", "is", null);
  if (kind) q = q.eq("place_kind", kind);
  const { data, error } = await q.order("updated_at", { ascending: false }).limit(limit);
  if (error) throw error;
  return (data ?? []) as FeedItem[];
}

/* ------------------------------------------------------ Bewaarde plekken */

export interface Favorite {
  id: string;
  place_key: string;
  name: string;
  kind: StopKind;
  address: string;
  lng: number;
  lat: number;
  created_at: string;
}

let favs: Favorite[] = [];
let favUser: string | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export async function loadFavorites(uid: string | null): Promise<void> {
  favUser = uid;
  const sb = supabase();
  if (!sb || !uid) {
    favs = [];
    emit();
    return;
  }
  const { data } = await sb.from("favorite_places").select("id,place_key,name,kind,address,lng,lat,created_at").order("created_at", { ascending: false });
  if (favUser !== uid) return;
  favs = (data ?? []) as Favorite[];
  emit();
}

export async function addFavorite(p: { key: string; name: string; kind: StopKind; coord: LngLat; address?: string }): Promise<void> {
  const sb = supabase();
  if (!sb) throw new Error("disabled");
  const { data, error } = await sb
    .from("favorite_places")
    .insert({ place_key: p.key, name: p.name.slice(0, 120), kind: p.kind, address: (p.address ?? "").slice(0, 200), lng: p.coord[0], lat: p.coord[1] })
    .select("id,place_key,name,kind,address,lng,lat,created_at")
    .single();
  if (error && (error as { code?: string }).code !== "23505") throw error;
  if (data) favs = [data as Favorite, ...favs.filter((f) => f.place_key !== p.key)];
  emit();
}

export async function removeFavorite(key: string): Promise<void> {
  const sb = supabase();
  if (!sb) return;
  const { error } = await sb.from("favorite_places").delete().eq("place_key", key);
  if (error) throw error;
  favs = favs.filter((f) => f.place_key !== key);
  emit();
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
const EMPTY: Favorite[] = [];
export function useFavorites(): Favorite[] {
  return useSyncExternalStore(subscribe, () => favs, () => EMPTY);
}
