/** [lng, lat] — dezelfde volgorde als GeoJSON, MapLibre en OSRM. */
export type LngLat = [number, number];

export type Locale = "nl" | "en";
export type Units = "metric" | "imperial";

export interface Place {
  label: string;
  sub?: string;
  coord: LngLat;
  /** Een echte plek (café, uitzichtpunt …) als tussenstop: soort en gegevens blijven bewaard. */
  kind?: StopKind;
  details?: StopDetails;
}

/**
 * Route-stijl:
 * - scenic: alleen de mooiste weg, zonder automatische stops;
 * - highlights: mooie weg plus een paar goed gekozen plekken onderweg;
 * - adventure: meer binnendoor, smalle wegen en bijzondere plekken.
 */
export type RouteStyle = "scenic" | "highlights" | "adventure";
export const ROUTE_STYLES: RouteStyle[] = ["scenic", "highlights", "adventure"];

/** Wat je onderweg wilt tegenkomen (meerdere tegelijk mogelijk). */
export type Category = "view" | "coffee" | "food" | "ferry" | "nature" | "sights";
export const CATEGORIES: Category[] = ["view", "coffee", "food", "ferry", "nature", "sights"];

export interface Prefs {
  avoidMotorways: boolean;
  avoidTolls: boolean;
  avoidFerries: boolean;
}

/** Soorten plekken. "custom" = door jou gekozen tussenstop. */
export type StopKind =
  | "custom"
  | "view"
  | "cafe"
  | "restaurant"
  | "ferry"
  | "water"
  | "nature"
  | "sight"
  | "scenic"
  | "narrow";

export interface Stop {
  id: string;
  kind: StopKind;
  name: string;
  /** Korte, feitelijke toelichting ("Terras aan het water"). */
  reason: string;
  coord: LngLat;
  /** Alleen bij veerponten: de overkant. */
  ferryEnd?: LngLat;
  /** Naam van water of natuur vlakbij (voor "de pont over de Lek"). */
  near?: string;
  nearKind?: "water" | "nature";
  /** Interessantheidsscore (hoger = mooier). */
  score?: number;
  /** Door de gebruiker gekozen. */
  custom?: boolean;
  /** Waarom deze stop? Eén zin. */
  why?: string;
  /** Feitjes als labels: "Terras", "Aan het water", "Bekende plek", "Op de route". */
  facts?: string[];
  /** Extra details uit OpenStreetMap. */
  details?: StopDetails;
  /** Geschatte aankomsttijd (ms sinds 1970), incl. tijd bij eerdere stops. */
  arrival?: number;
  /** Open of dicht bij aankomst (alleen als de openingstijden bekend zijn). */
  open?: { status: "open" | "closing" | "closed" | "unknown"; closesIn?: number; opensAt?: string };
}

export interface StopDetails {
  /** "Dijkweg 12, Schoonhoven" */
  address?: string;
  /** OpenStreetMap-object, bijv. "node/123456" (voor de link naar osm.org). */
  osm?: string;
  phone?: string;
  /** "yes" | "limited" | "no" */
  wheelchair?: string;
  /** "Italiaans", "Pannenkoeken" … (OSM cuisine, ruw) */
  cuisine?: string;
  openingHours?: string;
  website?: string;
  terrace?: boolean;
  /** Bekend genoeg voor Wikipedia/Wikidata. */
  notable?: boolean;
  /** "castle", "windmill", "museum", "peak" … */
  sub?: string;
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
  /** Bij welke leg (tussen twee waypoints) deze stap hoort.
   *  Type "via" = een onzichtbaar stuurpunt gepasseerd (niet aankondigen). */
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
  /** Meters over snelwegen (OSRM-klasse "motorway"). */
  motorway?: number;
}

export type PoiKind = Exclude<StopKind, "custom">;

export interface Poi {
  id: string;
  kind: PoiKind;
  name: string;
  coord: LngLat;
  ferryEnd?: LngLat;
  /** Geen OSM-naam? Dan vult de client een vertaalde naam in. */
  fallback?: "view" | "peak" | "ferry" | "scenic" | "narrow" | "nature";
  /** Extra hint vanuit OSM, bijv. "peak", "castle", "river". */
  sub?: string;
  details?: StopDetails;
  /** Bij wegen: punten van de weg zelf, om er precies overheen te sturen. */
  path?: LngLat[];
  /** Onderdeel van een keten (merk): minder bijzonder. */
  chain?: boolean;
}

/** Een tussenpunt zoals OSRM het krijgt; een pont levert er twee op. */
export interface Waypoint {
  coord: LngLat;
  stopId: string;
  /** true voor de overkant van een pont. */
  secondary?: boolean;
  /** Onzichtbaar stuurpunt: de route gaat erlangs, maar het is geen stop. */
  silent?: boolean;
}

export interface Plan {
  start: Place;
  end: Place;
  /** Door de gebruiker gekozen tussenstops, in volgorde. */
  via: Place[];
  style: RouteStyle;
  categories: Category[];
  /** De snelste route (via je eigen stops), ter vergelijking. */
  fastest: RouteResult;
  /** De ViaVia-route. */
  route: RouteResult;
  /** Alle stops in rijvolgorde: je eigen stops en gekozen highlights. */
  stops: Stop[];
  /** Alle tussenpunten voor de router (incl. onzichtbare stuurpunten). */
  waypoints: Waypoint[];
  notes: string[];
  /** Mooie plekken waar je langs rijdt (zonder te stoppen). */
  sights: Sight[];
  /** Eén of twee zinnen over de route. */
  story: string;
  /** Actuele files en afsluitingen (alleen Nederland, anders null). */
  traffic?: TrafficInfo | null;
  /** Aandeel van de route langs water of groen (0..1). */
  scenicShare: number;
  /** Aandeel van de route over snelwegen (0..1). */
  motorwayShare: number;
  /** Stukken route langs water of groen, voor de kaart. */
  scenic: LngLat[][];
  /** Geplande vertrektijd (ms sinds 1970). */
  departAt: number;
  /** Rondrit: gewenste duur in minuten (start = bestemming). */
  loop?: number;
}

/** Omgevingsdata rond de route, om schoonheid te scoren. */
export interface RouteContext {
  water: LngLat[];
  nature: LngLat[];
  industrial: LngLat[];
  residential: LngLat[];
  /** Benoemd water en benoemde natuur, een paar punten per naam. big = rivier, meer, natuurgebied. */
  named: { name: string; kind: "water" | "nature"; coord: LngLat; big?: boolean }[];
}

export interface Sight {
  id: string;
  kind: PoiKind;
  name: string;
  coord: LngLat;
  details?: StopDetails;
  why?: string;
  facts?: string[];
  /** Meters vanaf de start langs de route. */
  along: number;
}

export const DEFAULT_PREFS: Prefs = {
  avoidMotorways: false,
  avoidTolls: false,
  avoidFerries: false,
};

export const DEFAULT_CATEGORIES: Category[] = ["view", "coffee", "nature"];

export type BadgeId =
  | "firstRide"
  | "tenRides"
  | "ferry"
  | "scenic"
  | "explorer"
  | "coffee"
  | "longRide"
  | "nightOwl";

export type ThemePref = "auto" | "light" | "dark";

/** Statistieken van één rit, voor het ritrapport en de badges. */
export interface TripReport {
  style: RouteStyle | "fastest";
  /** seconden */
  duration: number;
  /** seconden, de snelste route volgens OSRM bij het plannen */
  fastest: number;
  /** meters gereden */
  distance: number;
  ferries: number;
  reroutes: number;
  /** Aandeel van de geplande route langs water en groen. */
  scenicShare: number;
  endedAt: number;
  /** Wat je onderweg tegenkwam (stops en plekken waar je langsreed). */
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
