import { clamp, cumulative, destination, haversine, nearestOnLine, thin } from "./geo";
import { DWELL_MIN, openStateAt, type OpenStatus } from "./hours";
import { MESSAGES } from "./i18n";
import { describe, explain, fallbackName } from "./describe";
import { makeScorer, makeTileScorer, routeScenery, type Scenery, type Scorer } from "./interest";
import { corridorTiles, pointTiles, TileContext } from "./tileContext";
import { buildStory } from "./story";
import { fetchTraffic, hitsOnRoute, totalDelay, trafficInfo, type TrafficFeed } from "./traffic";
import { regionConfig, regionFromCoord } from "./region";
import type {
  Category,
  Locale,
  LngLat,
  Place,
  Plan,
  Poi,
  PoiKind,
  Prefs,
  RouteContext,
  RouteResult,
  RouteStyle,
  Sight,
  Stop,
  Waypoint,
} from "./types";

/* ------------------------------------------------------------------ Stijlen */

interface StyleConfig {
  /** Hoeveel langer (in tijd) dan de snelste route nog redelijk is. */
  maxRatio: number;
  /** Welke wegen als onzichtbaar stuurpunt mogen dienen. */
  shaping: PoiKind[];
  /** Max. aantal stuurpunten. */
  maxShaping: number;
  /** Automatische stops: per hoeveel km één, en maximaal. */
  kmPerStop: number;
  maxStops: number;
  /** Hoe zwaar snelwegen tellen (hoger = liever niet). */
  motorwayWeight: number;
  /** Bij korte ritten mag het altijd zoveel minuten langer (anders past er nooit iets). */
  minExtraMin: number;
  /** Zoekstraal rond de route, als fractie van de afstand. */
  radiusFactor: number;
}

const STYLES: Record<RouteStyle, StyleConfig> = {
  scenic: { maxRatio: 1.3, shaping: ["scenic"], maxShaping: 2, kmPerStop: Infinity, maxStops: 0, motorwayWeight: 3, radiusFactor: 0.1, minExtraMin: 3 },
  highlights: { maxRatio: 1.45, shaping: ["scenic"], maxShaping: 1, kmPerStop: 28, maxStops: 4, motorwayWeight: 2.5, radiusFactor: 0.12, minExtraMin: 7 },
  adventure: { maxRatio: 1.75, shaping: ["scenic", "narrow"], maxShaping: 3, kmPerStop: 22, maxStops: 5, motorwayWeight: 5, radiusFactor: 0.16, minExtraMin: 10 },
};

/** Welke soorten plekken horen bij een categorie. */
const CATEGORY_KINDS: Record<Category, PoiKind[]> = {
  view: ["view"],
  coffee: ["cafe"],
  food: ["restaurant"],
  ferry: ["ferry"],
  nature: ["nature"],
  sights: ["sight"],
};

/** Hoeveel er van één soort mag (variatie gaat voor). */
const MAX_PER_KIND: Partial<Record<PoiKind, number>> = { cafe: 1, restaurant: 1, ferry: 1, view: 2, sight: 2 };

/** Wegen zijn nooit recht: vermenigvuldiger hemelsbreed → over de weg. */
const ROAD_FACTOR = 1.35;
/** OSRM-verzoeken per planning (de publieke server is gedeeld). */
const MAX_VARIANTS = 6;

export function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* ---------------------------------------------------------------- API-calls */

// Client-cache: identieke routeverzoeken (andere route, herberekenen) gaan niet opnieuw naar OSRM.
const routeCache = new Map<string, Promise<RouteResult>>();

export function excludesFor(prefs: Prefs, extra: string[] = []): string[] {
  const out = [prefs.avoidMotorways && "motorway", prefs.avoidTolls && "toll", ...extra].filter(Boolean) as string[];
  return [...new Set(out)];
}

export async function fetchRoute(
  points: LngLat[],
  exclude: string[],
  signal?: AbortSignal,
  opts: { bearing?: number | null } = {},
): Promise<RouteResult> {
  const coords = points.map((p) => `${p[0].toFixed(5)},${p[1].toFixed(5)}`).join(";");
  const bearing = opts.bearing != null ? Math.round(opts.bearing / 5) * 5 : null;
  const key = `${coords}|${exclude.join(",")}|${bearing ?? ""}`;
  const cached = routeCache.get(key);
  if (cached) return cached.then(clone);

  const qs = new URLSearchParams({ coords });
  if (exclude.length) qs.set("exclude", exclude.join(","));
  if (bearing != null) qs.set("bearing", String(bearing));
  const p = (async () => {
    const res = await fetch(`/api/route?${qs}`, { signal });
    const json = await res.json();
    if (!res.ok) throw new Error(json.error ?? "Route failed");
    return json as RouteResult;
  })();
  routeCache.set(key, p);
  p.catch(() => routeCache.delete(key));
  if (routeCache.size > 80) routeCache.delete(routeCache.keys().next().value as string);
  return p.then(clone);
}

/** Elke aanroeper krijgt een eigen kopie (stappen worden per route gemarkeerd). */
function clone(r: RouteResult): RouteResult {
  return { ...r, steps: r.steps.map((s) => ({ ...s })), maxspeeds: [...r.maxspeeds] };
}

/**
 * Onzichtbare stuurpunten: OSRM ziet ze als tussenstop, maar wij niet. De "aankomst"
 * daar wordt een stille "via"-stap, zodat de navigatie er niets over zegt.
 */
export function markSilent(route: RouteResult, waypoints: Waypoint[]): RouteResult {
  const legs = route.steps.reduce((m, s) => Math.max(m, s.leg + 1), 1);
  for (const s of route.steps) {
    if (s.type === "arrive" && s.leg < legs - 1 && waypoints[s.leg]?.silent) s.type = "via";
  }
  return route;
}

async function fetchPois(
  line: LngLat[],
  radius: number,
  kinds: PoiKind[],
  lang: Locale,
  signal?: AbortSignal,
  context = true,
): Promise<{ pois: Poi[]; degraded: boolean; context: RouteContext | null }> {
  if (!kinds.length) kinds = ["scenic"];
  try {
    const res = await fetch("/api/pois", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ line: thin(line, 30), radius: Math.round(radius / 250) * 250, kinds, context, lang }),
      signal,
    });
    if (!res.ok) return { pois: [], degraded: true, context: null };
    const j = (await res.json()) as { pois: Poi[]; degraded: boolean; context?: RouteContext | null };
    return { pois: j.pois ?? [], degraded: j.degraded, context: j.context ?? null };
  } catch (e) {
    if ((e as Error).name === "AbortError") throw e;
    return { pois: [], degraded: true, context: null };
  }
}

/* ------------------------------------------------------------- Kandidaten */

interface Candidate {
  poi: Poi;
  stop: Stop;
  /** Positie langs de snelste route (0..1). */
  t: number;
  /** Afstand tot de snelste route (m). */
  off: number;
  /** Geschatte extra afstand (m). */
  extra: number;
  score: number;
  /** Open of dicht bij de geschatte aankomst. */
  open?: OpenStatus;
  /** Op of naast een bedrijventerrein, industrie of winkelcentrum. */
  ugly?: boolean;
}

function forwardFerry(from: LngLat, to: LngLat, a: LngLat, b: LngLat): [LngLat, LngLat] {
  return haversine(from, a) + haversine(b, to) <= haversine(from, b) + haversine(a, to) ? [a, b] : [b, a];
}

/** Eén lijst tussenpunten in rijvolgorde (een pont levert er twee op). */
function waypointsOf(items: { stop: Stop; silent?: boolean; via?: LngLat[] }[]): Waypoint[] {
  const out: Waypoint[] = [];
  for (const it of items) {
    if (it.via?.length) for (const v of it.via) out.push({ coord: v, stopId: it.stop.id, silent: true });
    else out.push({ coord: it.stop.coord, stopId: it.stop.id, silent: it.silent || undefined });
    if (it.stop.ferryEnd) out.push({ coord: it.stop.ferryEnd, stopId: it.stop.id, secondary: true });
  }
  return out;
}

/** Voor de navigatie en het delen: tussenpunten van een lijst stops (zonder stuurpunten). */
export function waypointsFor(stops: Stop[]): Waypoint[] {
  return waypointsOf(stops.map((s) => ({ stop: s })));
}

/* ------------------------------------------------------------------ Plannen */

export interface PlanInput {
  start: Place;
  end: Place;
  /** Je eigen tussenstops, in volgorde. */
  via: Place[];
  style: RouteStyle;
  categories: Category[];
  prefs: Prefs;
  locale: Locale;
  seed: number;
  /** Stops van de vorige keer: liever iets anders ("Andere route"). */
  avoidIds?: Set<string>;
  /** Stops die je zelf hebt weggehaald. */
  removedIds?: Set<string>;
  /**
   * Alleen deze automatisch gekozen stops houden en géén nieuwe kiezen
   * (na het weghalen van een stop: de rest blijft staan, er komt niets voor in de plaats).
   */
  keepIds?: Set<string>;
  /** Vertrektijd (ms sinds 1970); standaard nu. Bepaalt welke plekken open zijn. */
  departAt?: number;
  /** Rondrit: start = bestemming, ongeveer zoveel minuten rijden. */
  loop?: { minutes: number };
  signal?: AbortSignal;
  onStage?: (stage: "fastest" | "places" | "route") => void;
}

interface Variant {
  route: RouteResult;
  items: { cand: Candidate | null; stop: Stop; silent: boolean; t: number }[];
  waypoints: Waypoint[];
  scenery: Scenery;
  ratio: number;
  motorwayShare: number;
  jam: number;
  quality: number;
  label: string;
}

export async function planRoute(input: PlanInput): Promise<Plan> {
  const { start, end, via, style, prefs, locale, seed, avoidIds = new Set(), removedIds = new Set(), keepIds, signal, onStage } = input;
  const cfg = STYLES[style];
  const rnd = mulberry32(seed);
  const region = regionConfig(regionFromCoord(start.coord));
  const notesText = MESSAGES[locale].notes;
  const baseExclude = excludesFor(prefs);
  const categories = input.categories.filter((c) => !(c === "ferry" && prefs.avoidFerries));

  // 1. De snelste route, via je eigen stops. Dat is de maatstaf.
  onStage?.("fastest");
  const departAt = input.departAt ?? Date.now();
  const loopMin = input.loop?.minutes;
  const userPoints = [start.coord, ...via.map((v) => v.coord), end.coord];
  // Rondrit zonder eigen stops: zelf een lus maken. Met eigen stops is dat de lus.
  // (Stops kosten ook tijd, dus bij highlights mikken we iets korter.)
  let loopPts: LngLat[] = [];
  let loopOff = false;
  let fastest: RouteResult;
  if (loopMin && !via.length) {
    const lp = await planLoop(start.coord, loopMin * 60 * (style === "scenic" ? 1 : 0.85), baseExclude, rnd, signal);
    fastest = lp.route;
    loopPts = lp.points;
    loopOff = lp.off;
  } else {
    fastest = await fetchRoute(userPoints, baseExclude, signal);
  }
  const line = fastest.geometry.coordinates;
  const acc = cumulative(line);
  const total = acc[acc.length - 1] || 1;
  const trafficP = fetchTraffic(line, signal, Math.min(15000, fastest.distance * 0.25 + 2000));

  // Waar liggen je eigen stops langs die route? (aankomststappen per leg)
  const legEnds = fastest.steps.filter((s) => s.type === "arrive").map((s) => acc[Math.min(s.geomIndex, acc.length - 1)] / total);
  const userStops: { stop: Stop; t: number }[] = via.map((v, i) => ({
    stop: {
      id: `custom-${i}-${v.coord[0].toFixed(4)},${v.coord[1].toFixed(4)}`,
      kind: v.kind ?? "custom",
      name: v.label,
      reason: v.kind && v.kind !== "custom" ? "" : (v.sub ?? ""),
      coord: v.coord,
      custom: true,
      score: 10,
      ...(v.details ? { details: v.details } : {}),
    },
    t: legEnds[i] ?? (i + 1) / (via.length + 1),
  }));
  // De punten van de lus: onzichtbare stuurpunten die in elke variant blijven.
  const loopItems = loopPts.map((c, i) => ({
    cand: null,
    stop: { id: `loop-${i}`, kind: "scenic", name: "", reason: "", coord: c } as Stop,
    silent: true,
    t: legEnds[i] ?? (i + 1) / (loopPts.length + 1),
  }));

  // 2. Welke plekken zoeken we?
  const stopKinds = style === "scenic" ? [] : [...new Set(categories.flatMap((c) => CATEGORY_KINDS[c]))];
  const kinds: PoiKind[] = [...new Set([...cfg.shaping, ...stopKinds])];
  const radius = clamp(fastest.distance * cfg.radiusFactor, 1500, style === "adventure" ? 12000 : 9000);

  onStage?.("places");
  // Omgeving (water, groen, bebouwing, bedrijventerreinen) uit de kaarttegels: snel via het CDN
  // en met echte vlakken. Tegelijk met de plekken ophalen.
  const tiles = new TileContext();
  const tilesP = tiles.load(corridorTiles(line, fastest.distance, Math.min(radius, 2500)), signal).catch((e) => {
    if ((e as Error).name === "AbortError") throw e;
  });
  const [{ pois, degraded, context }, feed] = await Promise.all([fetchPois(line, radius, kinds, locale, signal, false), trafficP, tilesP]);
  // Fijne tegels rond de stops die in aanmerking komen: precies zien of een café aan het water
  // ligt of op een bedrijventerrein.
  if (tiles.size) {
    const stopLike = pois
      .filter((p) => p.kind !== "scenic" && p.kind !== "narrow")
      .map((p) => ({ p, d: nearestOnLine(line, acc, p.coord).distance }))
      .sort((a, b) => a.d - b.d)
      .slice(0, 60)
      .map((x) => x.p.coord);
    await tiles.load(pointTiles(stopLike, 40), signal).catch((e) => {
      if ((e as Error).name === "AbortError") throw e;
    });
  }
  const scorer: Scorer = tiles.size ? makeTileScorer(tiles, region.weights) : makeScorer(context, region.weights);
  const natureBoost = categories.includes("nature") ? 1.5 : 1;

  // 3. Kandidaten: positie langs de route, omweg en score.
  // Grens: een vast percentage langer, maar bij korte ritten minstens een paar minuten.
  const maxRatio = Math.max(cfg.maxRatio, 1 + (cfg.minExtraMin * 60) / Math.max(fastest.duration, 60));
  const avgSpeed = fastest.distance / Math.max(fastest.duration, 1);
  const budget = Math.max(fastest.distance * (cfg.maxRatio - 1), cfg.minExtraMin * 60 * Math.min(avgSpeed, 14));
  const all: Candidate[] = [];
  for (const p of pois) {
    if (removedIds.has(p.id)) continue;
    const n = nearestOnLine(line, acc, p.coord);
    const t = n.along / total;
    let coord = p.coord;
    let ferryEnd = p.ferryEnd;
    let extra = n.distance * 2 * ROAD_FACTOR;
    if (p.kind === "ferry" && ferryEnd) {
      [coord, ferryEnd] = forwardFerry(start.coord, end.coord, coord, ferryEnd);
      const n2 = nearestOnLine(line, acc, ferryEnd);
      extra = (n.distance + n2.distance + haversine(coord, ferryEnd) * 0.5) * ROAD_FACTOR;
    }
    const nearWater = scorer.waterNear(coord, 150);
    const nearNature = scorer.natureNear(coord, 200);
    const nearP = p.kind === "ferry" ? scorer.nearPlace(coord, "water", 1500) : p.kind === "view" ? scorer.nearPlace(coord, undefined, 1500) : undefined;
    const near = nearP?.name;
    const nearKind = nearP?.kind;
    const name = p.name || fallbackName(p, locale, near, nearKind);
    let score = scorer.stop(p);
    if (p.kind === "scenic" || p.kind === "narrow") score *= natureBoost > 1 && (nearWater || nearNature) ? 1.3 : 1;
    all.push({
      poi: p,
      stop: {
        id: p.id,
        kind: p.kind,
        name,
        coord,
        ferryEnd,
        near,
        nearKind,
        reason: describe(p, { water: nearWater, nature: nearNature, near, nearKind, offRoute: n.distance }, locale),
        ...explain(p, { water: nearWater, nature: nearNature, near, nearKind, offRoute: n.distance, t }, locale),
        score: Math.round(score * 10) / 10,
        details: p.details,
      },
      t,
      off: n.distance,
      extra,
      score,
      // Bezienswaardigheden (industrieel erfgoed) mogen; koffie, eten en uitzicht daar niet.
      ugly: p.kind !== "sight" && p.kind !== "ferry" && scorer.uglyNear(coord, p.kind === "scenic" || p.kind === "narrow" ? 60 : 120),
    });
  }
  // Open bij aankomst? Ruwe schatting: positie langs de route plus de helft van de omweg.
  let closedNice = 0;
  for (const c of all) {
    const hours = c.poi.details?.openingHours;
    if (!hours) continue;
    const eta = departAt + (c.t * fastest.duration + c.extra / Math.max(avgSpeed, 5) / 2) * 1000;
    c.open = openStateAt(hours, new Date(eta)).status;
    if (c.open === "closed" && c.score >= 3 && stopKinds.includes(c.poi.kind)) closedNice++;
  }
  const usable = (c: Candidate, maxExtra: number) => c.t > 0.03 && c.t < 0.97 && c.extra < maxExtra && c.open !== "closed" && !c.ugly;

  // 4. Highlights kiezen (niet bij "Mooie route"): de mooiste, verspreid en gevarieerd.
  const highlights: Candidate[] = [];
  // Hoeveel stops: naar verhouding van de rit, maar met gekozen categorieën altijd minstens één
  // (bij Avontuurlijk op langere ritten twee). Eigen stops tellen half mee.
  const minStops = style === "adventure" && fastest.distance > 25000 ? 2 : 1;
  const wantStops =
    style === "scenic" || !stopKinds.length
      ? 0
      : Math.max(
          minStops,
          // Liefst één per gekozen soort (uitzicht + koffie = twee stops), anders naar afstand.
          Math.min(cfg.maxStops, Math.max(Math.round(fastest.distance / 1000 / cfg.kmPerStop), stopKinds.length)) - Math.floor(via.length / 2),
        );
  // Eerst binnen het budget; is daar niets, dan iets ruimer (liever een stop iets verder weg dan geen).
  let stopPool = all.filter((c) => stopKinds.includes(c.poi.kind) && usable(c, budget * (c.poi.kind === "ferry" ? 1.3 : 1)));
  if (wantStops && !stopPool.some((c) => c.score >= 2)) {
    stopPool = all.filter((c) => stopKinds.includes(c.poi.kind) && usable(c, budget * 1.8));
  }
  const value = (c: Candidate, chosen: Candidate[]) => {
    const same = chosen.filter((x) => x.poi.kind === c.poi.kind).length;
    // Elke gekozen categorie eerst één keer, daarna pas dubbel.
    const newCategory = same === 0 ? 1.5 : 0;
    // Koffie halverwege, eten iets later: dan past het in de rit.
    const timing =
      c.poi.kind === "cafe" ? -Math.abs(c.t - 0.45) * 3 : c.poi.kind === "restaurant" ? -Math.abs(c.t - 0.6) * 3 : 0;
    return (
      c.score +
      newCategory +
      timing -
      same * 2 -
      (c.extra / Math.max(budget, 1)) * 4 -
      (avoidIds.has(c.stop.id) ? 3 : 0) -
      (c.open === "closing" ? 1.5 : 0) +
      rnd() * 0.6
    );
  };
  // Stops niet op een kluitje: afstand naar verhouding van de rit (max. 1,5 km).
  const minGap = Math.min(1500, fastest.distance * 0.1);
  const spaced = (c: Candidate, chosen: { t: number; stop: Stop }[]) =>
    chosen.every((o) =>
      o.stop.custom
        ? haversine(o.stop.coord, c.stop.coord) > minGap * 0.5 // koffie vlak na je eigen stop mag
        : Math.abs(o.t - c.t) > 0.08 && haversine(o.stop.coord, c.stop.coord) > minGap,
    );
  if (keepIds) {
    // Vastgezette stops: precies de stops die er nog stonden, in volgorde langs de route.
    for (const c of all) if (keepIds.has(c.stop.id) && !removedIds.has(c.stop.id)) highlights.push(c);
  }
  for (let guard = 0; !keepIds && guard < 12 && highlights.length < wantStops; guard++) {
    const pool = stopPool
      .filter((c) => !highlights.includes(c))
      .filter((c) => (highlights.filter((x) => x.poi.kind === c.poi.kind).length < (MAX_PER_KIND[c.poi.kind] ?? 2)))
      .filter((c) => spaced(c, [...highlights, ...userStops]))
      .filter((c) => highlights.length === 0 || highlights.reduce((n, x) => n + x.extra, 0) * 0.7 + c.extra * 0.7 <= budget)
      .sort((a, b) => value(b, highlights) - value(a, highlights));
    // Liefst iets moois (score ≥ 3); de eerste stop mag iets eenvoudiger. Maar nooit zomaar
    // iets: liever geen stop dan een koffiezaak zonder enige charme (dat meldt de app dan eerlijk).
    const pick = pool.find((c) => c.score >= 3) ?? (highlights.length === 0 ? pool.find((c) => c.score >= 2.5) : undefined);
    if (!pick) break;
    highlights.push(pick);
  }

  // 5. Stuurpunten: mooie wegen waar de route overheen kan.
  const shapingPool = all
    .filter((c) => cfg.shaping.includes(c.poi.kind) && usable(c, budget * 0.8) && c.score >= 5)
    .filter((c) => spaced(c, [...highlights, ...userStops]))
    .map((c) => ({ c, v: c.score - (c.extra / Math.max(budget, 1)) * 3 - (avoidIds.has(c.stop.id) ? 2 : 0) + rnd() * 0.8 }))
    .sort((a, b) => b.v - a.v)
    .map((x) => x.c);
  const shapingSets: Candidate[][] = [[]];
  const s1 = shapingPool[0];
  const s2 = shapingPool.find((c) => s1 && Math.abs(c.t - s1.t) > 0.2);
  const s3 = shapingPool.find((c) => c !== s1 && c !== s2 && (!s2 || Math.abs(c.t - s2.t) > 0.15));
  if (s1) shapingSets.push([s1]);
  if (s1 && s2 && cfg.maxShaping >= 2) shapingSets.push([s1, s2]);
  if (s1 && s2 && s3 && cfg.maxShaping >= 3) shapingSets.push([s1, s2, s3]);
  else if (s2) shapingSets.push([s2]);

  // 6. Varianten doorrekenen: met en zonder snelweg, met en zonder stuurpunten.
  onStage?.("route");
  const motorwayShareOf = (r: RouteResult) => (r.motorway ?? 0) / Math.max(r.distance, 1);
  const canSkipMotorway = !prefs.avoidMotorways && motorwayShareOf(fastest) > 0.05;
  const combos: { shaping: Candidate[]; noMotorway: boolean }[] = [];
  for (const sh of shapingSets) {
    if (canSkipMotorway) combos.push({ shaping: sh, noMotorway: true });
    combos.push({ shaping: sh, noMotorway: false });
  }
  // Volgorde: de kansrijkste eerst; begrensd aantal.
  combos.sort((a, b) => b.shaping.length * 2 + (b.noMotorway ? 1 : 0) - (a.shaping.length * 2 + (a.noMotorway ? 1 : 0)));
  const queue = combos.slice(0, MAX_VARIANTS);

  const buildItems = (hl: Candidate[], shaping: Candidate[]) =>
    [
      ...userStops.map((u) => ({ cand: null, stop: u.stop, silent: false, t: u.t })),
      ...loopItems,
      ...hl.map((c) => ({ cand: c, stop: c.stop, silent: false, t: c.t })),
      ...shaping.map((c) => ({ cand: c, stop: c.stop, silent: true, t: c.t })),
    ].sort((a, b) => a.t - b.t);

  const evaluate = async (hl: Candidate[], shaping: Candidate[], noMotorway: boolean): Promise<Variant | null> => {
    const items = buildItems(hl, shaping);
    const wps = waypointsOf(items.map((it) => ({ stop: it.stop, silent: it.silent, via: it.silent && it.cand ? viaPoints(it.cand, line, acc) : undefined })));
    let route: RouteResult;
    try {
      route = markSilent(
        await fetchRoute([start.coord, ...wps.map((w) => w.coord), end.coord], excludesFor(prefs, noMotorway ? ["motorway"] : []), signal),
        wps,
      );
    } catch (e) {
      if ((e as Error).name === "AbortError") throw e;
      return null;
    }
    // Komt de route echt langs de stuurpunten zonder heen-en-weer? Anders telt hij niet.
    if (shaping.length && hasBacktrack(route)) return null;
    const scenery = routeScenery(route, scorer);
    const ratio = route.duration / Math.max(fastest.duration, 1);
    const mw = motorwayShareOf(route);
    const jam = feed ? totalDelay(hitsOnRoute(feed.events, route)) : 0;
    const timeCost = Math.max(0, ratio - 1) / (maxRatio - 1);
    const quality =
      scenery.share * 10 * natureBoost +
      scenery.rural * 4 -
      scenery.ugly * 14 -
      mw * cfg.motorwayWeight * 2 +
      shaping.reduce((n, c) => n + c.score, 0) * 0.25 +
      (scorer.hasContext ? 0 : -mw * 1.5) -
      timeCost * 2.5 -
      Math.max(0, ratio - maxRatio) * 40 -
      (jam / 60) * 0.6;
    return {
      route,
      items,
      waypoints: wps,
      scenery,
      ratio,
      motorwayShare: mw,
      jam,
      quality,
      label: `${shaping.length}${noMotorway ? "-nomw" : ""}`,
    };
  };

  let hl = [...highlights];
  let variants: Variant[] = [];
  // Twee rondes: lukt het niet binnen het budget, dan de minst bijzondere highlight eruit.
  for (let round = 0; round < 3; round++) {
    const batch = round === 0 ? queue : queue.slice(0, 3);
    const results: (Variant | null)[] = [];
    for (let i = 0; i < batch.length; i += 3) {
      results.push(...(await Promise.all(batch.slice(i, i + 3).map((v) => evaluate(hl, v.shaping, v.noMotorway)))));
    }
    variants = results.filter((v): v is Variant => v != null);
    const fits = variants.some((v) => v.ratio <= maxRatio * 1.05);
    // Vastgezette stops nooit wegstrepen of inruilen.
    if (fits || !hl.length || keepIds) break;
    if (hl.length === 1) {
      // Nooit alle stops wegstrepen: ruil de laatste hooguit in voor de dichtstbijzijnde passende plek.
      const nearest = stopPool.filter((c) => c !== hl[0] && c.score >= 2.5 && c.extra < hl[0].extra * 0.7).sort((a, b) => a.extra - b.extra)[0];
      if (!nearest) break;
      hl = [nearest];
      continue;
    }
    const weakest = [...hl].sort((a, b) => a.score / Math.max(a.extra, 500) - b.score / Math.max(b.extra, 500))[0];
    hl = hl.filter((c) => c !== weakest);
  }

  // Lukt geen enkele variant (bijv. een plek zonder bereikbare weg)? Dan de stops één voor één proberen.
  if (!variants.length && hl.length && !keepIds) {
    for (const c of [...hl].sort((a, b) => b.score - a.score)) {
      const v = await evaluate([c], [], false).catch(() => null);
      if (v) {
        variants.push(v);
        break;
      }
    }
  }
  // Altijd een terugvaloptie: de snelste route (met je eigen stops).
  if (!variants.length) {
    const fallback = await evaluate(hl, [], false).catch(() => null);
    if (fallback) variants.push(fallback);
  }
  if (!variants.length) {
    const scenery = routeScenery(fastest, scorer);
    const baseItems = [...userStops.map((u) => ({ cand: null, stop: u.stop, silent: false, t: u.t })), ...loopItems].sort((a, b) => a.t - b.t);
    variants.push({
      route: fastest,
      items: baseItems,
      waypoints: waypointsOf(baseItems),
      scenery,
      ratio: 1,
      motorwayShare: motorwayShareOf(fastest),
      jam: 0,
      quality: 0,
      label: "fastest",
    });
  }
  const best = variants.sort((a, b) => b.quality - a.quality)[0];
  const route = best.route;

  // 7. Stops op de weg zetten (OSRM-snappunten), stuurpunten weglaten.
  const snappedAt = new Map<string, LngLat>();
  best.waypoints.forEach((w, i) => {
    if (!w.silent && !w.secondary && route.snapped[i + 1]) snappedAt.set(w.stopId, route.snapped[i + 1]);
  });
  const stops: Stop[] = best.items
    .filter((it) => !it.silent)
    .map((it) => ({ ...it.stop, coord: it.stop.custom ? it.stop.coord : (snappedAt.get(it.stop.id) ?? it.stop.coord) }));

  // Aankomsttijd per stop (met wat tijd bij de stops ervoor) en open of dicht op dat moment.
  {
    const fLine = route.geometry.coordinates;
    const fAcc = cumulative(fLine);
    const fTotal = fAcc[fAcc.length - 1] || 1;
    let dwell = 0;
    for (const st of stops) {
      const along = nearestOnLine(fLine, fAcc, st.coord).along;
      st.arrival = Math.round(departAt + ((along / fTotal) * route.duration + dwell) * 1000);
      const hours = st.details?.openingHours;
      if (hours) {
        const o = openStateAt(hours, new Date(st.arrival));
        if (o.status !== "unknown") st.open = o;
      }
      dwell += (DWELL_MIN[st.kind] ?? 10) * 60;
    }
  }

  // 8. Notities: eerlijk zeggen wat er wel en niet lukte.
  const notes: string[] = [];
  if (degraded) notes.push(notesText.placesDown);
  else if (!keepIds && wantStops > 0 && !stops.some((s) => !s.custom)) notes.push(notesText.nothingFound);
  if (!keepIds && categories.includes("ferry") && style !== "scenic" && !degraded && !stops.some((s) => s.kind === "ferry") && route.ferries === 0 && stopPool.length)
    notes.push(notesText.noFerry);
  if (baseExclude.length && route.excluded.length < baseExclude.length) notes.push(notesText.excludeIgnored);
  if (closedNice > 0 && !keepIds && !degraded) notes.push(notesText.closedSkipped);
  if (loopOff) notes.push(notesText.loopShort);
  if (!keepIds && !loopMin && best.ratio < 1.02 && best.items.every((i) => !i.silent) && !stops.some((s) => !s.custom) && scorer.hasContext && !notes.includes(notesText.nothingFound))
    notes.push(notesText.alreadyBest);

  // 9. Onderweg: mooie plekken vlak langs de route, de mooiste eerst.
  const used = new Set(best.items.map((i) => i.stop.id));
  const rLine = route.geometry.coordinates;
  const rAcc = cumulative(rLine);
  const sights: Sight[] = [];
  for (const c of [...all].sort((a, b) => b.score - a.score)) {
    if (used.has(c.stop.id) || c.score < 4.5 || c.ugly) continue;
    if (c.poi.kind === "narrow" || (c.poi.kind === "scenic" && !c.poi.name)) continue;
    const n = nearestOnLine(rLine, rAcc, c.stop.coord);
    if (n.distance > (c.poi.kind === "view" || c.poi.kind === "sight" ? 250 : 120)) continue;
    if (sights.some((s) => haversine(s.coord, c.stop.coord) < 400)) continue;
    sights.push({ id: c.stop.id, kind: c.poi.kind, name: c.stop.name, coord: c.stop.coord, along: n.along, details: c.stop.details, why: c.stop.why, facts: c.stop.facts });
    if (sights.length >= 10) break;
  }
  sights.sort((a, b) => a.along - b.along);

  // 10. Het verhaal van de route.
  const poiById = new Map(pois.map((p) => [p.id, p]));
  const story = buildStory(
    {
      stops: stops.map((s) => {
        const p = poiById.get(s.id);
        return { kind: s.kind, name: s.name, near: s.near, nearKind: s.nearKind, sub: p?.sub, unnamed: !s.custom && !p?.name };
      }),
      passed: best.scenery.passed,
      sights: sights.map((s) => ({ kind: s.kind, name: s.name })),
      scenicShare: best.scenery.share,
      motorwayShare: best.motorwayShare,
      ratio: best.ratio,
      style,
    },
    locale,
  );

  return {
    start,
    end,
    via,
    style,
    categories,
    fastest,
    route,
    stops,
    waypoints: best.waypoints,
    notes,
    sights,
    story,
    traffic: feed ? trafficInfo(feed, fastest, route) : null,
    scenicShare: best.scenery.share,
    motorwayShare: best.motorwayShare,
    scenic: best.scenery.segments,
    departAt,
    loop: loopMin,
  };
}

/**
 * Een rondrit maken: een cirkel van punten rond een middelpunt naast de start, zo groot dat
 * de rit ongeveer de gewenste tijd duurt. Drie richtingen proberen, de beste (juiste duur,
 * weinig snelweg, niet heen-en-weer) twee keer bijstellen.
 */
async function planLoop(
  start: LngLat,
  targetSec: number,
  exclude: string[],
  rnd: () => number,
  signal?: AbortSignal,
): Promise<{ route: RouteResult; points: LngLat[]; off: boolean }> {
  type Try = { route: RouteResult; points: LngLat[]; brng: number; r: number };
  const attempt = async (brng: number, r: number): Promise<Try | null> => {
    const center = destination(start, brng, r);
    const back = (brng + 180) % 360;
    // Start ligt op de cirkel; drie punten verder rond (rechtsom).
    const points = [90, 180, 270].map((a) => destination(center, (back + a) % 360, r));
    try {
      const route = await fetchRoute([start, ...points, start], exclude, signal);
      return { route, points, brng, r };
    } catch (e) {
      if ((e as Error).name === "AbortError") throw e;
      return null;
    }
  };
  // Eerste gok: ~15 m/s gemiddeld, wegen 1,3× langer dan de cirkel.
  const r0 = clamp((targetSec * 15) / (2 * Math.PI * 1.3), 1500, 60000);
  const base = rnd() * 360;
  const cost = (x: Try) =>
    Math.abs(Math.log(x.route.duration / targetSec)) + ((x.route.motorway ?? 0) / Math.max(x.route.distance, 1)) * 1.5 + (hasBacktrack(x.route) ? 0.8 : 0);
  const first = (await Promise.all([0, 120, 240].map((d) => attempt((base + d) % 360, r0)))).filter((x): x is Try => x != null);
  if (!first.length) throw new Error("No round trip possible here");
  let best = first.sort((a, b) => cost(a) - cost(b))[0];
  for (let i = 0; i < 2; i++) {
    const f = targetSec / Math.max(best.route.duration, 60);
    if (Math.abs(f - 1) < 0.12) break;
    const next = await attempt(best.brng, clamp(best.r * f, 1000, 80000));
    if (next && cost(next) < cost(best)) best = next;
    else break;
  }
  return { route: best.route, points: best.points, off: Math.abs(best.route.duration / targetSec - 1) > 0.35 };
}

/** Voor een weg-stuurpunt: twee punten op de weg zelf, zodat de route er echt overheen gaat. */
function viaPoints(c: Candidate, line: LngLat[], acc: number[]): LngLat[] {
  const path = c.poi.path;
  if (!path || path.length < 4) return [c.poi.coord];
  const a = path[Math.floor(path.length * 0.3)];
  const b = path[Math.floor(path.length * 0.7)];
  if (haversine(a, b) < 250) return [c.poi.coord];
  // In rijrichting: eerst het punt dat het vroegst langs de snelste route ligt.
  return nearestOnLine(line, acc, a).along <= nearestOnLine(line, acc, b).along ? [a, b] : [b, a];
}

/**
 * Heen-en-weer rijden (stuk weg dat twee keer gereden wordt) verraadt een stuurpunt dat
 * niet lekker ligt. Zo'n variant nemen we niet.
 */
function hasBacktrack(route: RouteResult): boolean {
  const line = route.geometry.coordinates;
  if (line.length < 10) return false;
  const seen = new Map<string, number>();
  const acc = cumulative(line);
  let doubled = 0;
  for (let i = 0; i < line.length; i++) {
    const k = `${line[i][0].toFixed(4)},${line[i][1].toFixed(4)}`;
    const prev = seen.get(k);
    if (prev != null && acc[i] - acc[prev] > 150) doubled++;
    seen.set(k, i);
  }
  // Een paar gedeelde punten (kruising twee keer over) is prima; een heel stuk niet.
  return doubled > Math.max(6, line.length * 0.03);
}

/** Het "Andere route"-zaadje. */
export const newSeed = () => Math.floor(Math.random() * 1e9);

export type { TrafficFeed };
