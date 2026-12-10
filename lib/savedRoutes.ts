import { supabase } from "./supabase";
import type { Category, LngLat, Place, Plan, RouteStyle, StopKind } from "./types";

/**
 * Opgeslagen routes (Supabase, tabel saved_routes). We bewaren wat je koos, niet de hele
 * berekende route: bij openen plant ViaVia opnieuw met dezelfde punten en dezelfde stops,
 * zodat verkeer, openingstijden en de weg zelf actueel zijn.
 */

export interface SavedRouteData {
  v: 1;
  start: Place;
  end: Place;
  via: Place[];
  loop: number | null;
  style: RouteStyle;
  categories: Category[];
  /** Door ViaVia gekozen stops die je weer wilt zien. */
  keep: { id: string; name: string; kind: StopKind; coord: LngLat }[];
  /**
   * Alle tussenstops in rijvolgorde (je eigen en die van ViaVia), met soort en gegevens.
   * Bij openen worden dit vaste tussenstops: de route komt precies zo terug.
   */
  stops?: Place[];
  /** Toevalsgetal van de planner: zelfde keuzes onderweg bij opnieuw openen. */
  seed?: number;
}

export interface SavedRoute {
  id: string;
  name: string;
  created_at: string;
  start_label: string;
  end_label: string;
  style: RouteStyle;
  distance_m: number;
  duration_s: number;
  stop_count: number;
  data: SavedRouteData;
}

const COLS = "id,name,created_at,start_label,end_label,style,distance_m,duration_s,stop_count,data";

export function routeDataFromPlan(plan: Plan): SavedRouteData {
  const strip = (p: Place): Place => ({ label: p.label, sub: p.sub, coord: [+p.coord[0].toFixed(6), +p.coord[1].toFixed(6)] });
  return {
    v: 1,
    start: strip(plan.start),
    end: strip(plan.end),
    via: plan.via.map(strip),
    loop: plan.loop ?? null,
    style: plan.style,
    categories: plan.categories,
    keep: plan.stops.filter((s) => !s.custom).map((s) => ({ id: s.id, name: s.name, kind: s.kind, coord: s.coord })),
    stops: plan.stops.map((s) => {
      const d = s.details ?? {};
      const details = Object.fromEntries(
        Object.entries({ osm: d.osm, address: d.address, openingHours: d.openingHours, website: d.website, phone: d.phone, cuisine: d.cuisine, terrace: d.terrace }).filter(([, v]) => v != null),
      );
      return {
        label: s.name,
        sub: s.custom && s.kind === "custom" ? s.reason || undefined : d.address,
        coord: [+s.coord[0].toFixed(6), +s.coord[1].toFixed(6)] as LngLat,
        kind: s.kind,
        ...(Object.keys(details).length ? { details } : {}),
      };
    }),
  };
}

export async function listRoutes(): Promise<SavedRoute[]> {
  const sb = supabase();
  if (!sb) return [];
  const { data, error } = await sb.from("saved_routes").select(COLS).order("created_at", { ascending: false }).limit(200);
  if (error) throw error;
  return (data ?? []) as SavedRoute[];
}

export async function saveRoute(name: string, plan: Plan, seed?: number): Promise<SavedRoute> {
  const sb = supabase();
  if (!sb) throw new Error("disabled");
  const row = {
    name: name.trim().slice(0, 80) || `${plan.start.label} → ${plan.end.label}`,
    start_label: plan.start.label.slice(0, 120),
    end_label: (plan.loop ? plan.start.label : plan.end.label).slice(0, 120),
    style: plan.style,
    distance_m: Math.round(plan.route.distance),
    duration_s: Math.round(plan.route.duration),
    stop_count: plan.stops.length,
    data: { ...routeDataFromPlan(plan), ...(seed != null ? { seed } : {}) },
  };
  const { data, error } = await sb.from("saved_routes").insert(row).select(COLS).single();
  if (error) throw error;
  notify();
  return data as SavedRoute;
}

export async function deleteRoute(id: string): Promise<void> {
  const sb = supabase();
  if (!sb) return;
  const { error } = await sb.from("saved_routes").delete().eq("id", id);
  if (error) throw error;
  notify();
}

/* Kleine melding zodat lijsten zichzelf verversen na opslaan of verwijderen. */
const listeners = new Set<() => void>();
function notify() {
  listeners.forEach((l) => l());
}
export function onRoutesChange(l: () => void): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}
