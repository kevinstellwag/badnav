import type { LngLat, Poi, Prefs, Units } from "./types";

export type RegionId = "benelux" | "uk" | "europe" | "northAmerica" | "other";

export interface RegionConfig {
  id: RegionId;
  units: Units;
  /** Hoe graag we een soort plek kiezen (1 = neutraal, hoger = vaker). */
  weights: Partial<Record<Poi["kind"], number>>;
  /** Standaardvoorkeuren voor nieuwe gebruikers in deze regio. */
  defaultPrefs: Prefs;
  /** Volgorde waarin de voorkeuren in het menu staan. */
  prefOrder: (keyof Prefs)[];
}

const ORDER: (keyof Prefs)[] = ["avoidMotorways", "avoidTolls", "avoidFerries"];

const CONFIG: Record<RegionId, RegionConfig> = {
  benelux: {
    id: "benelux",
    units: "metric",
    // Ponten en water zijn hier een echte troef.
    weights: { ferry: 1.4, view: 1.1, scenic: 1.1 },
    defaultPrefs: { avoidMotorways: false, avoidTolls: false, avoidFerries: false },
    prefOrder: ORDER,
  },
  uk: {
    id: "uk",
    units: "imperial",
    weights: { ferry: 1.1, view: 1.2, sight: 1.1 },
    defaultPrefs: { avoidMotorways: false, avoidTolls: true, avoidFerries: false },
    prefOrder: ORDER,
  },
  europe: {
    id: "europe",
    units: "metric",
    weights: { ferry: 1.2, view: 1.3, sight: 1.1 },
    defaultPrefs: { avoidMotorways: false, avoidTolls: true, avoidFerries: false },
    prefOrder: ORDER,
  },
  northAmerica: {
    id: "northAmerica",
    units: "imperial",
    weights: { ferry: 0.8, view: 1.3, scenic: 1.2 },
    defaultPrefs: { avoidMotorways: false, avoidTolls: true, avoidFerries: false },
    prefOrder: ORDER,
  },
  other: {
    id: "other",
    units: "metric",
    weights: { view: 1.2 },
    defaultPrefs: { avoidMotorways: false, avoidTolls: false, avoidFerries: false },
    prefOrder: ORDER,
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
