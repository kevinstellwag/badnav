import type { LngLat, Poi, Prefs, Units } from "./types";

export type RegionId = "benelux" | "uk" | "europe" | "northAmerica" | "other";

export interface RegionConfig {
  id: RegionId;
  units: Units;
  /** Hoe graag we een soort tussenstop kiezen (1 = neutraal, hoger = vaker). */
  weights: Partial<Record<Poi["kind"] | "detour", number>>;
  /** Standaardvoorkeuren voor nieuwe gebruikers in deze regio. */
  defaultPrefs: Prefs;
  /** Volgorde waarin de voorkeuren in het menu staan (prominent eerst). */
  prefOrder: (keyof Prefs)[];
  /** Extra berekende omweg (extra afslagen) bovenop gevonden POI's. */
  extraDetour: boolean;
}

const WEST_EUROPE_ORDER: (keyof Prefs)[] = ["ferries", "roundabouts", "views", "avoidMotorways", "avoidTolls"];

const CONFIG: Record<RegionId, RegionConfig> = {
  benelux: {
    id: "benelux",
    units: "metric",
    weights: { ferry: 1.6, roundabout: 1.4, view: 1.0, street: 1.2, narrow: 1.0, bumps: 1.2, prank: 1, detour: 0.8 },
    defaultPrefs: { avoidMotorways: false, avoidTolls: false, ferries: true, views: true, roundabouts: true },
    prefOrder: WEST_EUROPE_ORDER,
    extraDetour: false,
  },
  uk: {
    id: "uk",
    units: "imperial",
    weights: { ferry: 1.3, roundabout: 1.6, view: 1.2, street: 1.2, narrow: 1.1, bumps: 1.2, prank: 1, detour: 0.8 },
    defaultPrefs: { avoidMotorways: false, avoidTolls: true, ferries: true, views: true, roundabouts: true },
    prefOrder: ["roundabouts", "ferries", "views", "avoidMotorways", "avoidTolls"],
    extraDetour: false,
  },
  europe: {
    id: "europe",
    units: "metric",
    weights: { ferry: 1.3, roundabout: 1.2, view: 1.3, street: 1.0, narrow: 1.0, bumps: 1.0, prank: 1, detour: 0.9 },
    defaultPrefs: { avoidMotorways: false, avoidTolls: true, ferries: true, views: true, roundabouts: true },
    prefOrder: WEST_EUROPE_ORDER,
    extraDetour: false,
  },
  northAmerica: {
    id: "northAmerica",
    units: "imperial",
    weights: { ferry: 0.7, roundabout: 0.7, view: 1.2, street: 1.0, narrow: 0.9, bumps: 1.0, prank: 1, detour: 1.5 },
    defaultPrefs: { avoidMotorways: true, avoidTolls: true, ferries: false, views: true, roundabouts: false },
    prefOrder: ["avoidMotorways", "avoidTolls", "views", "roundabouts", "ferries"],
    extraDetour: true,
  },
  other: {
    id: "other",
    units: "metric",
    weights: { ferry: 1, roundabout: 1, view: 1.2, street: 1, narrow: 1, bumps: 1, prank: 1, detour: 1.1 },
    defaultPrefs: { avoidMotorways: false, avoidTolls: false, ferries: true, views: true, roundabouts: true },
    prefOrder: WEST_EUROPE_ORDER,
    extraDetour: false,
  },
};

const inBox = ([lng, lat]: LngLat, w: number, s: number, e: number, n: number) =>
  lng >= w && lng <= e && lat >= s && lat <= n;

/** Regio op basis van een coördinaat (bijv. het startpunt van de route). */
export function regionFromCoord(c: LngLat): RegionId {
  if (inBox(c, 2.5, 49.4, 7.3, 53.7)) return "benelux";
  if (inBox(c, -10.8, 49.8, 1.9, 61)) return "uk";
  if (inBox(c, -170, 14, -50, 75)) return "northAmerica";
  if (inBox(c, -11, 34, 40, 71.5)) return "europe";
  return "other";
}

/** Regio op basis van de browsertaal (voor standaardinstellingen vóór er een locatie is). */
export function regionFromLanguage(lang: string): RegionId {
  const l = lang.toLowerCase();
  if (/^(nl|fr-be|de-be)/.test(l) || l.endsWith("-nl") || l.endsWith("-be") || l.endsWith("-lu")) return "benelux";
  if (/-(gb|ie)$/.test(l)) return "uk";
  if (/-(us|ca|mx)$/.test(l) || l === "en") return "northAmerica";
  if (/^(de|fr|es|it|pt|da|sv|nb|no|fi|pl|cs|at|ch)/.test(l)) return "europe";
  return "other";
}

export function regionConfig(id: RegionId): RegionConfig {
  return CONFIG[id];
}
