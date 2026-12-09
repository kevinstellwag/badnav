import { cumulative, atDistance, haversine } from "./geo";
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
  hasContext: boolean;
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
    // Regio-voorkeur (bijv. ponten in de Benelux).
    s += ((weights[p.kind] ?? 1) - 1) * 2;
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
    hasContext: has,
  };
}

export interface Scenery {
  /** Aandeel langs water of groen (0..1). */
  share: number;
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
  if (!scorer.hasContext) return { share: 0, segments: [], passed: [] };
  const line = route.geometry.coordinates;
  const acc = cumulative(line);
  const total = acc[acc.length - 1] || 0;
  const step = Math.max(100, total / 400);
  let scenic = 0;
  let samples = 0;
  const segments: LngLat[][] = [];
  let current: LngLat[] | null = null;
  const passed = new Map<string, { name: string; kind: "water" | "nature"; along: number; length: number; big: boolean }>();
  for (let d = 0; d <= total; d += step) {
    const p = atDistance(line, acc, d).point;
    samples++;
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
    segments,
    passed: [...passed.values()].filter((x) => x.length >= 600 || x.big).sort((a, b) => b.length + (b.big ? 3000 : 0) - (a.length + (a.big ? 3000 : 0))),
  };
}
