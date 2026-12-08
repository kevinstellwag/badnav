/** [lng, lat] — dezelfde volgorde als GeoJSON, MapLibre en OSRM. */
export type LngLat = [number, number];

export interface Place {
  label: string;
  sub?: string;
  coord: LngLat;
}

export type Chaos = "licht" | "flink" | "spijt";

export interface Prefs {
  avoidMotorways: boolean;
  avoidTolls: boolean;
  ferries: boolean;
  views: boolean;
  roundabouts: boolean;
}

export type StopKind = "ferry" | "view" | "roundabout" | "street" | "detour";

export interface Stop {
  id: string;
  kind: StopKind;
  name: string;
  reason: string;
  coord: LngLat;
  /** Alleen bij veerponten: de overkant. */
  ferryEnd?: LngLat;
}

export interface LineString {
  type: "LineString";
  coordinates: LngLat[];
}

export interface RouteResult {
  geometry: LineString;
  /** seconden */
  duration: number;
  /** meters */
  distance: number;
  roundabouts: number;
  ferries: number;
  /** Door OSRM op de weg gesnapte waypoints (incl. start en eind). */
  snapped: LngLat[];
  /** Welke excludes OSRM daadwerkelijk heeft toegepast. */
  excluded: string[];
}

export interface Poi {
  id: string;
  kind: Exclude<StopKind, "detour">;
  name: string;
  coord: LngLat;
  ferryEnd?: LngLat;
  /** Voor rotondes: hoeveel rotondes er in de buurt liggen. */
  density?: number;
}

export interface Plan {
  start: Place;
  end: Place;
  fastest: RouteResult;
  worst: RouteResult;
  stops: Stop[];
  headline: string;
  note?: string;
}

export const DEFAULT_PREFS: Prefs = {
  avoidMotorways: false,
  avoidTolls: false,
  ferries: true,
  views: true,
  roundabouts: true,
};

export const CHAOS_LEVELS: Record<
  Chaos,
  { label: string; sub: string; min: number; max: number; target: number; stops: number }
> = {
  licht: { label: "Licht irritant", sub: "+15–25% reistijd", min: 1.15, max: 1.25, target: 1.2, stops: 1 },
  flink: { label: "Flinke omweg", sub: "+40–60% reistijd", min: 1.4, max: 1.6, target: 1.5, stops: 2 },
  spijt: { label: "Volledige spijt", sub: "+80% of meer", min: 1.8, max: 3.2, target: 2.0, stops: 3 },
};
