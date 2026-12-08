import { cumulative, atDistance, haversine } from "./geo";
import type { LngLat, Poi, RouteContext, RouteResult, StopKind } from "./types";

/**
 * Hoe mooi of interessant is iets? Een eenvoudige, uitlegbare score op basis van
 * OpenStreetMap-data: wat het zelf is, plus wat er in de buurt ligt.
 */

/** Basiswaarde per soort stop. */
export const BASE_INTEREST: Record<StopKind, number> = {
  ferry: 7,
  view: 6,
  scenic: 6,
  nature: 5,
  water: 4.5,
  street: 3,
  narrow: 3,
  bumps: 1,
  roundabout: 1,
  detour: 0.5,
  loop: 0,
  prank: 0,
  penalty: 0,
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
  /** Score van een kandidaat-stop (hoger = mooier). */
  stop: (p: Poi) => number;
  /** Is dit punt "mooi" (water of groen, geen industrie)? */
  scenicAt: (p: LngLat) => boolean;
  /** Naam van water of natuur vlakbij, voor in de verhaalzin. */
  nearName: (p: LngLat, kind?: "water" | "nature", maxM?: number) => string | undefined;
  hasContext: boolean;
}

/**
 * Maakt een scorer. Zonder omgevingsdata (Overpass hapert) valt hij terug op
 * alleen de basiswaarde per soort, zodat de planner gewoon blijft werken.
 */
export function makeScorer(ctx: RouteContext | null, weights: Partial<Record<string, number>> = {}): Scorer {
  const water = new PointIndex(ctx?.water ?? []);
  const nature = new PointIndex(ctx?.nature ?? []);
  const industrial = new PointIndex(ctx?.industrial ?? []);
  const residential = new PointIndex(ctx?.residential ?? []);
  const has = Boolean(ctx && (ctx.water.length || ctx.nature.length || ctx.industrial.length || ctx.residential.length));

  const stop = (p: Poi) => {
    let s = BASE_INTEREST[p.kind] ?? 1;
    if (p.kind === "view" && p.sub === "peak") s += 0.5;
    // Regio-voorkeur (bijv. ponten en rotondes in de Benelux).
    s += ((weights[p.kind] ?? 1) - 1) * 2;
    if (!has) return s;

    const dWater = water.nearest(p.coord);
    const dNature = nature.nearest(p.coord);
    const dInd = industrial.nearest(p.coord);
    const dRes = residential.nearest(p.coord);

    // Water en groen in de buurt maken bijna alles mooier.
    if (p.kind !== "water" && dWater < 600) s += dWater < 250 ? 2.5 : 1.5;
    if (p.kind !== "nature" && dNature < 800) s += dNature < 300 ? 2.5 : 1.5;
    // Saai: industrie, bedrijventerreinen, middenin een woonwijk.
    if (dInd < 500) s -= dInd < 200 ? 4 : 2.5;
    if (dRes < 350) s -= p.kind === "narrow" || p.kind === "street" ? 2 : 1;
    // Smalle wegen zijn juist leuk buiten de bebouwde kom.
    if (p.kind === "narrow" && dRes > 800) s += 1.5;
    // Uitzichtpunten die samen met water of natuur liggen: extra.
    if (p.kind === "view" && (dWater < 800 || dNature < 800)) s += 1;
    return s;
  };

  const scenicAt = (q: LngLat) => {
    if (!has) return false;
    const nearGreen = water.nearest(q) < 250 || nature.nearest(q) < 350;
    return nearGreen && industrial.nearest(q) > 300 && residential.count(q, 300) < 2;
  };

  const nearName = (q: LngLat, kind?: "water" | "nature", maxM = 1200) => {
    let best: { name: string; d: number } | null = null;
    for (const n of ctx?.named ?? []) {
      if (kind && n.kind !== kind) continue;
      const d = haversine(q, n.coord);
      if (d < maxM && (!best || d < best.d)) best = { name: n.name, d };
    }
    return best?.name;
  };

  return { stop, scenicAt, nearName, hasContext: has };
}

/**
 * Schoonheid van de route zelf: welk deel loopt langs water of groen?
 * Geeft ook de mooie stukken terug om op de kaart te laten oplichten.
 */
export function routeScenery(route: RouteResult, scorer: Scorer): { share: number; segments: LngLat[][] } {
  if (!scorer.hasContext) return { share: 0, segments: [] };
  const line = route.geometry.coordinates;
  const acc = cumulative(line);
  const total = acc[acc.length - 1] || 0;
  const step = Math.max(100, total / 400);
  let scenic = 0;
  let samples = 0;
  const segments: LngLat[][] = [];
  let current: LngLat[] | null = null;
  for (let d = 0; d <= total; d += step) {
    const p = atDistance(line, acc, d).point;
    samples++;
    if (scorer.scenicAt(p)) {
      scenic++;
      if (!current) {
        current = [p];
        segments.push(current);
      } else current.push(p);
    } else if (current) {
      if (current.length < 2) segments.pop();
      current = null;
    }
  }
  if (current && current.length < 2) segments.pop();
  return { share: samples ? scenic / samples : 0, segments };
}
