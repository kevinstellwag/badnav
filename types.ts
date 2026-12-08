/** [lng, lat] — dezelfde volgorde als GeoJSON, MapLibre en OSRM. */
export type LngLat = [number, number];

export type Locale = "nl" | "en";
export type Units = "metric" | "imperial";

export interface Place {
  label: string;
  sub?: string;
  coord: LngLat;
}

/** "normal" = gewoon de snelste route, zonder omwegen of grappen. */
export type Difficulty = "normal" | "easy" | "medium" | "hard" | "hardcore";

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
  | "water"
  | "nature"
  | "scenic"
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
  /** Naam van water of natuur vlakbij (voor "de pont over de Lek"). */
  near?: string;
  /** Interessantheidsscore (hoger = mooier). */
  score?: number;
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
  fallback?: "view" | "peak" | "ferry" | "narrow" | "bumps" | "roundabout" | "roundaboutOne" | "parking" | "scenic" | "water" | "nature";
  /** Extra hint vanuit OSM, bijv. "peak" bij een heuveltop of "river" bij water. */
  sub?: string;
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
  /** Leuke dingen waar je onderweg langs rijdt (zonder te stoppen). */
  sights: Sight[];
  /** "Via uitzichtpunt X, de pont over de Y en door Z." */
  story: string;
  /** Actuele files en afsluitingen (alleen Nederland, anders null). */
  traffic?: TrafficInfo | null;
  /** Aandeel van de route langs water of groen (0..1). */
  scenicShare: number;
  /** Stukken route langs water of groen, voor de kaart. */
  scenic: LngLat[][];
}

/** Omgevingsdata rond de route, om schoonheid te scoren. */
export interface RouteContext {
  water: LngLat[];
  nature: LngLat[];
  industrial: LngLat[];
  residential: LngLat[];
  named: { name: string; kind: "water" | "nature"; coord: LngLat }[];
}

export interface Sight {
  id: string;
  kind: Poi["kind"];
  name: string;
  coord: LngLat;
  /** Meters vanaf de start langs de route. */
  along: number;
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
  normal: { min: 0, max: 99, target: 1, stops: 0, kinds: [], prank: false },
  easy: { min: 1.1, max: 1.3, target: 1.2, stops: 2, kinds: ["view", "ferry", "water", "nature", "scenic"], prank: false },
  medium: {
    min: 1.25,
    max: 1.55,
    target: 1.4,
    stops: 3,
    kinds: ["view", "ferry", "water", "nature", "scenic", "street", "narrow"],
    prank: false,
  },
  hard: {
    min: 1.6,
    max: 1.85,
    target: 1.72,
    stops: 4,
    kinds: ["view", "ferry", "water", "nature", "scenic", "street", "narrow", "roundabout", "bumps"],
    prank: false,
  },
  hardcore: {
    min: 1.85,
    max: 3.2,
    target: 2.05,
    stops: 5,
    kinds: ["view", "ferry", "water", "nature", "scenic", "street", "narrow", "roundabout", "bumps"],
    prank: true,
  },
};

/** De "verkeerde" niveaus, in de volgorde van de kiezer. */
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
  /** Wat je onderweg echt tegenkwam (stops en plekken waar je langsreed). */
  seen: { kind: StopKind; name: string; near?: string }[];
}

/* ------------------------------------------------------------------ Verkeer */

export type TrafficKind = "jam" | "slow" | "accident" | "closure" | "roadworks" | "hazard";

/** Een melding uit NDW (alleen Nederland). */
export interface TrafficEvent {
  id: string;
  kind: TrafficKind;
  /** Eerste punt van de melding. */
  point: LngLat;
  /** Het traject, bij files meestal aanwezig. */
  line?: LngLat[];
  /** Wegnummer of -naam, bijv. "A12". */
  road?: string;
  /** meters */
  length?: number;
  /** seconden vertraging volgens de bron */
  delay?: number;
}

/** Een melding die op een route ligt. */
export interface TrafficHit {
  id: string;
  kind: TrafficKind;
  road?: string;
  /** meters vanaf het begin van de route */
  along: number;
  /** meters route die erdoor geraakt worden */
  length: number;
  /** geschatte vertraging in seconden */
  delay: number;
  point: LngLat;
}

export interface TrafficInfo {
  events: TrafficEvent[];
  fastest: TrafficHit[];
  via: TrafficHit[];
  /** seconden */
  fastestDelay: number;
  viaDelay: number;
  updatedAt: number;
}
