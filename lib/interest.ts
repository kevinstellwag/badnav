import { cumulative, atDistance, haversine } from "./geo";
import type { TileContext } from "./tileContext";
import type { LngLat, Poi, RouteContext, RouteResult, StopKind } from "./types";

/**
 * Hoe mooi of interessant is iets? Een eenvoudige, uitlegbare score op basis van
 * OpenStreetMap-data: wat het zelf is, plus wat er in de buurt ligt.
 */

/** Basiswaarde per soort plek. */
export const BASE_INTEREST: Record<StopKind, number> = {
  custom: 10,
  ferry: 7,
  view: 6,
  sight: 5,
  scenic: 5,
  water: 4,
  nature: 4,
  cafe: 4,
  restaurant: 4,
  narrow: 3.5,
};

/** Snelle "ligt er iets in de buurt?"-index op een grid van ~1 km. */
class PointIndex {
  private grid = new Map<string, LngLat[]>();
  private static CELL = 0.01;
  constructor(points: LngLat[]) {
    for (const p of points) {
      const k = this.key(p[0], p[1]);
      const list = this.grid.get(k);
      if (list) list.push(p);
      else this.grid.set(k, [p]);
    }
  }
  private key(lng: number, lat: number) {
    return `${Math.floor(lng / PointIndex.CELL)}:${Math.floor(lat / PointIndex.CELL)}`;
  }
  /** Afstand (m) tot het dichtstbijzijnde punt, gezocht binnen ~2 km. */
  nearest(p: LngLat): number {
    const cx = Math.floor(p[0] / PointIndex.CELL);
    const cy = Math.floor(p[1] / PointIndex.CELL);
    let best = Infinity;
    for (let dx = -2; dx <= 2; dx++)
      for (let dy = -2; dy <= 2; dy++) {
        const list = this.grid.get(`${cx + dx}:${cy + dy}`);
        if (!list) continue;
        for (const q of list) {
          const d = haversine(p, q);
          if (d < best) best = d;
        }
      }
    return best;
  }
  count(p: LngLat, maxM: number): number {
    const cx = Math.floor(p[0] / PointIndex.CELL);
    const cy = Math.floor(p[1] / PointIndex.CELL);
    let n = 0;
    for (let dx = -2; dx <= 2; dx++)
      for (let dy = -2; dy <= 2; dy++) for (const q of this.grid.get(`${cx + dx}:${cy + dy}`) ?? []) if (haversine(p, q) <= maxM) n++;
    return n;
  }
}

export interface Scorer {
  /** Score van een kandidaat (hoger = mooier). */
  stop: (p: Poi) => number;
  /** Is dit punt "mooi" (water of groen, geen industrie, geen woonwijk)? */
  scenicAt: (p: LngLat) => boolean;
  /** Ligt dit punt vlak bij water? (voor "terras aan het water") */
  waterNear: (p: LngLat, m?: number) => boolean;
  /** Ligt dit punt in of vlak bij natuur? */
  natureNear: (p: LngLat, m?: number) => boolean;
  /** Naam van water of natuur vlakbij, voor in de verhaalzin. */
  nearName: (p: LngLat, kind?: "water" | "nature", maxM?: number) => string | undefined;
  /** Zelfde, met de soort erbij. */
  nearPlace: (p: LngLat, kind?: "water" | "nature", maxM?: number) => { name: string; kind: "water" | "nature" } | undefined;
  /** Benoemd water/natuur bij een punt (alle namen binnen maxM). */
  namesAt: (p: LngLat, maxM: number) => { name: string; kind: "water" | "nature"; big: boolean }[];
  /** Open platteland (weiland, akkers), buiten de bebouwing: ook mooi, maar minder dan water of bos. */
  ruralAt: (p: LngLat) => boolean;
  /** Bedrijventerrein, industrie, winkelcentrum of spoorterrein (binnen m meter). */
  uglyNear: (p: LngLat, m?: number) => boolean;
  hasContext: boolean;
}

/**
 * Ketens en plekken die bijna nooit de reden zijn voor een mooie rit, ook als ze niet als
 * keten in OpenStreetMap staan (wegrestaurants, warenhuisrestaurants, tankstations, kantines).
 */
const NOT_NICE =
  /\b(mc ?donald'?s|burger king|kfc|subway|starbucks|domino'?s|new york pizza|la place|ikea|hema|jumbo|albert heijn|bagels? ?& ?beans|coffee ?company|bakker bart|kiosk|tankstation|shell|esso|texaco|tango|tinq|total(energies)?|bp|ac restaurants?|van der valk|wegrestaurant|kantine|bedrijfsrestaurant|catering|cafetaria|snackbar|friture|frituur|shoarma|kebab|lunchroom bij|food ?court|smullers|febo|wok)\b/i;

/** Wat een plek zelf is, los van de omgeving. */
function baseScore(p: Poi, weights: Partial<Record<string, number>>): number {
  let s = BASE_INTEREST[p.kind] ?? 1;
  const d = p.details;
  // Bekend (Wikipedia/Wikidata) is bijna altijd de moeite waard.
  if (d?.notable) s += 2;
  if (p.sub === "peak") s += 0.5;
  if (p.kind === "sight" && /^(castle|fort|windmill|watermill|lighthouse|ruins|manor)$/.test(p.sub ?? "")) s += 1;
  if (p.kind === "scenic" && p.sub === "scenic") s += 1;
  if ((p.kind === "cafe" || p.kind === "restaurant") && d?.terrace) s += 1;
  // Ketens zijn handig, maar zelden de reden voor een mooie route.
  if (p.chain) s -= 3;
  if ((p.kind === "cafe" || p.kind === "restaurant") && NOT_NICE.test(p.name)) s -= 4;
  // Regio-voorkeur (bijv. ponten in de Benelux).
  s += ((weights[p.kind] ?? 1) - 1) * 2;
  return s;
}

/**
 * Scorer op basis van de kaarttegels (vlakken): weet precies of iets óp een bedrijventerrein,
 * in een woonwijk, in het bos of aan het water ligt.
 */
export function makeTileScorer(tc: TileContext, weights: Partial<Record<string, number>> = {}): Scorer {
  const has = tc.size > 0;
  const named = tc.named;
  const stop = (p: Poi) => {
    let s = baseScore(p, weights);
    const c = p.coord;
    if (!has || !tc.covers(c)) return s;
    const dWater = tc.water(c, 600);
    const dGreen = tc.green(c, 700);
    const dBad = tc.bad(c, 450);
    const inUrban = tc.urban(c, 1) === 0;
    const food = p.kind === "cafe" || p.kind === "restaurant";

    if (dWater < 500) s += dWater < 150 ? 2.5 : 1.2;
    if (dGreen < 600) s += dGreen < 200 ? 2 : 1;
    // Op of naast een bedrijventerrein: nooit mooi, hoe goed het café ook is.
    if (dBad === 0) s -= p.kind === "sight" ? 3 : 8;
    else if (dBad < 150) s -= p.kind === "sight" ? 1.5 : 4;
    else if (dBad < 400) s -= 1.5;
    if (inUrban) s -= p.kind === "narrow" || p.kind === "scenic" ? 2.5 : food ? (dWater < 200 || dGreen < 200 ? 0 : 0.8) : 1;
    if ((p.kind === "narrow" || p.kind === "scenic") && !inUrban && tc.urban(c, 300) === Infinity) s += 1.5;
    // Koffie of eten zonder water, groen, terras of bekendheid: een gewone horecazaak, geen uitje.
    if (food && dWater > 300 && dGreen > 300 && !p.details?.terrace && !p.details?.notable) s -= 1.5;
    // Aan de rand van een dorp, met weilanden eromheen: fijn.
    if (food && !inUrban && tc.open(c, 120) < 120 && dBad === Infinity) s += 0.8;
    if (p.kind === "view" && (dWater < 800 || dGreen < 800)) s += 1;
    return s;
  };
  const scenicAt = (q: LngLat) => has && (tc.water(q, 200) < 200 || tc.green(q, 250) < 250) && tc.bad(q, 300) === Infinity && tc.urban(q, 1) !== 0;
  const ruralAt = (q: LngLat) => has && tc.open(q, 60) < 60 && tc.urban(q, 200) === Infinity && tc.bad(q, 300) === Infinity;
  const namesAt = (q: LngLat, maxM: number) => {
    const out = new Map<string, { name: string; kind: "water" | "nature"; big: boolean }>();
    for (const n of named) {
      if (out.has(n.name)) continue;
      if (Math.abs(n.coord[1] - q[1]) > 0.03 || Math.abs(n.coord[0] - q[0]) > 0.05) continue;
      if (haversine(q, n.coord) <= maxM) out.set(n.name, { name: n.name, kind: n.kind, big: n.big });
    }
    return [...out.values()];
  };
  const nearPlace = (q: LngLat, kind?: "water" | "nature", maxM = 1200) => {
    let best: { name: string; kind: "water" | "nature"; d: number } | null = null;
    for (const n of named) {
      if (kind && n.kind !== kind) continue;
      if (Math.abs(n.coord[1] - q[1]) > 0.05 || Math.abs(n.coord[0] - q[0]) > 0.08) continue;
      const d = haversine(q, n.coord) * (n.big ? 0.7 : 1);
      if (d < maxM && (!best || d < best.d)) best = { name: n.name, kind: n.kind, d };
    }
    return best ? { name: best.name, kind: best.kind } : undefined;
  };
  return {
    stop,
    scenicAt,
    ruralAt,
    uglyNear: (q, m = 120) => tc.bad(q, m) <= m,
    waterNear: (q, m = 200) => tc.water(q, m) <= m,
    natureNear: (q, m = 250) => tc.green(q, m) <= m,
    nearName: (q, kind, maxM) => nearPlace(q, kind, maxM)?.name,
    nearPlace,
    namesAt,
    hasContext: has,
  };
}

/**
 * Maakt een scorer. Zonder omgevingsdata (Overpass hapert) valt hij terug op
 * alleen wat de plek zelf is, zodat de planner gewoon blijft werken.
 */
export function makeScorer(ctx: RouteContext | null, weights: Partial<Record<string, number>> = {}): Scorer {
  const water = new PointIndex(ctx?.water ?? []);
  const nature = new PointIndex(ctx?.nature ?? []);
  const industrial = new PointIndex(ctx?.industrial ?? []);
  const residential = new PointIndex(ctx?.residential ?? []);
  const named = ctx?.named ?? [];
  const namedIdx = new PointIndex(named.map((n) => n.coord));
  const has = Boolean(ctx && (ctx.water.length || ctx.nature.length || ctx.industrial.length || ctx.residential.length));

  const stop = (p: Poi) => {
    let s = baseScore(p, weights);
    if (!has) return s;

    const dWater = water.nearest(p.coord);
    const dNature = nature.nearest(p.coord);
    const dInd = industrial.nearest(p.coord);
    const nRes = residential.count(p.coord, 400);

    // Water en groen in de buurt maken bijna alles mooier.
    if (dWater < 500) s += dWater < 150 ? 2.5 : 1.2;
    if (dNature < 600) s += dNature < 200 ? 2 : 1;
    // Saai: industrie, bedrijventerreinen, middenin een woonwijk.
    if (dInd < 500) s -= dInd < 200 ? 4 : 2;
    if (nRes >= 3) s -= p.kind === "narrow" || p.kind === "scenic" ? 2.5 : p.kind === "cafe" || p.kind === "restaurant" ? 0.5 : 1;
    // Smalle wegen zijn juist mooi buiten de bebouwde kom.
    if ((p.kind === "narrow" || p.kind === "scenic") && nRes === 0) s += 1.5;
    // Uitzicht op water of natuur: extra.
    if (p.kind === "view" && (dWater < 800 || dNature < 800)) s += 1;
    return s;
  };

  const scenicAt = (q: LngLat) => {
    if (!has) return false;
    const nearGreen = water.nearest(q) < 220 || nature.nearest(q) < 260;
    return nearGreen && industrial.nearest(q) > 300 && residential.count(q, 300) < 2;
  };

  const namesAt = (q: LngLat, maxM: number) => {
    const out = new Map<string, { name: string; kind: "water" | "nature"; big: boolean }>();
    if (!named.length || namedIdx.nearest(q) > maxM) return [];
    for (const n of named) {
      if (out.has(n.name)) continue;
      if (Math.abs(n.coord[1] - q[1]) > 0.03 || Math.abs(n.coord[0] - q[0]) > 0.05) continue;
      if (haversine(q, n.coord) <= maxM) out.set(n.name, { name: n.name, kind: n.kind, big: Boolean(n.big) });
    }
    return [...out.values()];
  };

  const nearPlace = (q: LngLat, kind?: "water" | "nature", maxM = 1200) => {
    let best: { name: string; kind: "water" | "nature"; d: number } | null = null;
    for (const n of named) {
      if (kind && n.kind !== kind) continue;
      const d = haversine(q, n.coord) * (n.big ? 0.7 : 1);
      if (d < maxM && (!best || d < best.d)) best = { name: n.name, kind: n.kind, d };
    }
    return best ? { name: best.name, kind: best.kind } : undefined;
  };
  const nearName = (q: LngLat, kind?: "water" | "nature", maxM = 1200) => nearPlace(q, kind, maxM)?.name;

  return {
    stop,
    scenicAt,
    waterNear: (q, m = 200) => water.nearest(q) < m,
    natureNear: (q, m = 250) => nature.nearest(q) < m,
    nearName,
    nearPlace,
    namesAt,
    ruralAt: () => false,
    uglyNear: (q, m = 150) => industrial.nearest(q) < m,
    hasContext: has,
  };
}

export interface Scenery {
  /** Aandeel langs water of groen (0..1). */
  share: number;
  /** Aandeel door open platteland (weiland, akkers), buiten de bebouwing. */
  rural: number;
  /** Aandeel langs bedrijventerreinen en industrie. */
  ugly: number;
  /** Mooie stukken, voor op de kaart. */
  segments: LngLat[][];
  /** Benoemd water en natuur waar de route langs gaat, belangrijkste eerst. */
  passed: { name: string; kind: "water" | "nature"; along: number; length: number; big: boolean }[];
}

/**
 * Schoonheid van de route zelf: welk deel loopt langs water of groen, en langs welk
 * water en welke natuur precies? Geeft ook de mooie stukken voor op de kaart.
 */
export function routeScenery(route: RouteResult, scorer: Scorer): Scenery {
  if (!scorer.hasContext) return { share: 0, rural: 0, ugly: 0, segments: [], passed: [] };
  const line = route.geometry.coordinates;
  const acc = cumulative(line);
  const total = acc[acc.length - 1] || 0;
  const step = Math.max(100, total / 400);
  let scenic = 0;
  let rural = 0;
  let ugly = 0;
  let samples = 0;
  const segments: LngLat[][] = [];
  let current: LngLat[] | null = null;
  const passed = new Map<string, { name: string; kind: "water" | "nature"; along: number; length: number; big: boolean }>();
  for (let d = 0; d <= total; d += step) {
    const p = atDistance(line, acc, d).point;
    samples++;
    if (scorer.uglyNear(p, 80)) ugly++;
    else if (!scorer.scenicAt(p) && scorer.ruralAt(p)) rural++;
    if (scorer.scenicAt(p)) {
      scenic++;
      if (!current) {
        current = [p];
        segments.push(current);
      } else current.push(p);
      // Naam erbij: alleen op de mooie stukken, en alleen als het echt dichtbij is.
      for (const n of scorer.namesAt(p, 350)) {
        const cur = passed.get(n.name);
        if (cur) cur.length += step;
        else passed.set(n.name, { ...n, along: d, length: step });
      }
    } else if (current) {
      if (current.length < 2) segments.pop();
      current = null;
    }
  }
  if (current && current.length < 2) segments.pop();
  return {
    share: samples ? scenic / samples : 0,
    rural: samples ? rural / samples : 0,
    ugly: samples ? ugly / samples : 0,
    segments,
    passed: [...passed.values()].filter((x) => x.length >= 600 || x.big).sort((a, b) => b.length + (b.big ? 3000 : 0) - (a.length + (a.big ? 3000 : 0))),
  };
}
