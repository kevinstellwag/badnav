/** [lng, lat] — dezelfde volgorde als GeoJSON, MapLibre en OSRM. */
export type LngLat = [number, number];

export type Locale = "nl" | "en";
export type Units = "metric" | "imperial";

export interface Place {
  label: string;
  sub?: string;
  coord: LngLat;
}

export type Difficulty = "easy" | "medium" | "hard" | "hardcore";

export interface Prefs {
  avoidMotorways: boolean;
  avoidTolls: boolean;
  ferries: boolean;
  views: boolean;
  roundabouts: boolean;
}

export type StopKind =
  | "ferry"
  | "view"
  | "roundabout"
  | "street"
  | "narrow"
  | "bumps"
  | "detour"
  | "loop"
  | "prank"
  | "penalty";

export interface Stop {
  id: string;
  kind: StopKind;
  name: string;
  reason: string;
  coord: LngLat;
  /** Alleen bij veerponten: de overkant. */
  ferryEnd?: LngLat;
  /** "Eigen schuld": naam en reden pas onthullen bij aankomst. */
  hidden?: boolean;
}

export interface LineString {
  type: "LineString";
  coordinates: LngLat[];
}

/** Vereenvoudigde OSRM-stap, genoeg voor turn-by-turn. */
export interface RouteStep {
  type: string;
  modifier?: string;
  exit?: number;
  name: string;
  ref?: string;
  mode: string;
  /** meters */
  distance: number;
  /** seconden */
  duration: number;
  location: LngLat;
  /** Index in route.geometry.coordinates waar de manoeuvre plaatsvindt. */
  geomIndex: number;
  /** Bij welke leg (tussen twee waypoints) deze stap hoort. */
  leg: number;
  /** Rijstroken bij de manoeuvre (van links naar rechts), als OSRM ze kent. */
  lanes?: { indications: string[]; valid: boolean }[];
  /** Rijrichting direct na de manoeuvre (graden). */
  bearingAfter?: number;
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
  steps: RouteStep[];
  /** Maximumsnelheid in km/u per segment (lengte = coördinaten − 1); null = onbekend. */
  maxspeeds: (number | null)[];
  /** OSM-node-ID per coördinaat (uit OSRM), om maximumsnelheden op te zoeken. */
  nodes?: number[];
}

export interface Poi {
  id: string;
  kind: Exclude<StopKind, "detour" | "loop" | "penalty">;
  name: string;
  coord: LngLat;
  ferryEnd?: LngLat;
  /** Voor clusters (rotondes, drempels): hoeveel er in de buurt liggen. */
  density?: number;
  /** Geen OSM-naam? Dan vult de client een vertaalde naam in op basis van deze sleutel. */
  fallback?: "view" | "peak" | "ferry" | "narrow" | "bumps" | "roundabout" | "roundaboutOne" | "parking";
}

/** Een tussenpunt zoals OSRM het krijgt; een pont levert er twee op. */
export interface Waypoint {
  coord: LngLat;
  stopId: string;
  /** true voor de overkant van een pont. */
  secondary?: boolean;
}

export interface Plan {
  start: Place;
  end: Place;
  fastest: RouteResult;
  worst: RouteResult;
  stops: Stop[];
  waypoints: Waypoint[];
  difficulty: Difficulty;
  notes: string[];
}

export const DEFAULT_PREFS: Prefs = {
  avoidMotorways: false,
  avoidTolls: false,
  ferries: true,
  views: true,
  roundabouts: true,
};

export interface DifficultyLevel {
  min: number;
  max: number;
  target: number;
  stops: number;
  /** Welke POI-soorten op dit niveau meedoen. */
  kinds: Poi["kind"][];
  prank: boolean;
}

export const DIFFICULTY: Record<Difficulty, DifficultyLevel> = {
  easy: { min: 1.15, max: 1.25, target: 1.2, stops: 1, kinds: ["view", "ferry"], prank: false },
  medium: { min: 1.35, max: 1.55, target: 1.45, stops: 2, kinds: ["view", "ferry", "street", "narrow"], prank: false },
  hard: {
    min: 1.6,
    max: 1.85,
    target: 1.72,
    stops: 3,
    kinds: ["view", "ferry", "street", "narrow", "roundabout", "bumps"],
    prank: false,
  },
  hardcore: {
    min: 1.85,
    max: 3.2,
    target: 2.05,
    stops: 3,
    kinds: ["view", "ferry", "street", "narrow", "roundabout", "bumps"],
    prank: true,
  },
};

export const DIFFICULTY_ORDER: Difficulty[] = ["easy", "medium", "hard", "hardcore"];

export type BadgeId =
  | "firstRide"
  | "tenRides"
  | "ferry"
  | "roundabouts50"
  | "hourLost"
  | "hardcore"
  | "penalty"
  | "prank"
  | "quitter"
  | "nightOwl";

export type ThemePref = "auto" | "light" | "dark";

/** Statistieken van één rit, voor het ritrapport en de badges. */
export interface TripReport {
  difficulty: Difficulty;
  /** seconden */
  duration: number;
  /** seconden, de snelste route volgens OSRM bij het plannen */
  fastest: number;
  /** meters gereden */
  distance: number;
  roundabouts: number;
  ferries: number;
  reroutes: number;
  penalty: boolean;
  gaveUp: boolean;
  prankName: string | null;
  endedAt: number;
}
