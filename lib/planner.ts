import { along, atDistance, clamp, cumulative, destination, haversine, nearestOnLine, progress, thin } from "./geo";
import { MESSAGES } from "./i18n";
import { detourName, fallbackName, loopName, penaltyName, reasonFor } from "./quips";
import { regionConfig, regionFromCoord, type RegionConfig } from "./region";
import {
  DIFFICULTY,
  type Difficulty,
  type Locale,
  type LngLat,
  type Place,
  type Plan,
  type Poi,
  type Prefs,
  type RouteResult,
  type Sight,
  type Stop,
  type Waypoint,
} from "./types";

/** Maximaal aantal tussenpunten voor gewone stops (een pont telt voor twee). */
const MAX_WAYPOINTS = 6;
/** Wegen zijn nooit recht: vermenigvuldiger hemelsbreed → over de weg. */
const ROAD_FACTOR = 1.3;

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

// Client-cache: identieke routeverzoeken (schudden, herberekenen) gaan niet opnieuw naar OSRM.
const routeCache = new Map<string, Promise<RouteResult>>();

export function excludesFor(prefs: Prefs): string[] {
  return [prefs.avoidMotorways && "motorway", prefs.avoidTolls && "toll"].filter(Boolean) as string[];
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
  if (cached) return cached;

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
  if (routeCache.size > 60) routeCache.delete(routeCache.keys().next().value as string);
  return p;
}

type PoiKind = Poi["kind"];

async function fetchPois(
  line: LngLat[],
  radius: number,
  kinds: PoiKind[],
  signal?: AbortSignal,
): Promise<{ pois: Poi[]; degraded: boolean }> {
  if (!kinds.length) return { pois: [], degraded: false };
  try {
    const res = await fetch("/api/pois", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ line: thin(line, 25), radius: Math.round(radius / 250) * 250, kinds }),
      signal,
    });
    if (!res.ok) return { pois: [], degraded: true };
    return (await res.json()) as { pois: Poi[]; degraded: boolean };
  } catch (e) {
    if ((e as Error).name === "AbortError") throw e;
    return { pois: [], degraded: true };
  }
}

/* ------------------------------------------------------------- Kandidaten */

interface Candidate {
  stop: Stop;
  t: number;
  /** Geschatte extra afstand in meters t.o.v. de rechtstreekse lijn. */
  extra: number;
  slots: number;
  synthetic: boolean;
  offset?: number;
}

function forwardFerry(start: LngLat, end: LngLat, a: LngLat, b: LngLat): [LngLat, LngLat] {
  return haversine(start, a) + haversine(b, end) <= haversine(start, b) + haversine(a, end) ? [a, b] : [b, a];
}

function poiToCandidate(start: LngLat, end: LngLat, p: Poi, locale: Locale, rnd: () => number): Candidate {
  const direct = haversine(start, end);
  let coord = p.coord;
  let ferryEnd = p.ferryEnd;
  let extra: number;
  if (p.kind === "ferry" && ferryEnd) {
    [coord, ferryEnd] = forwardFerry(start, end, coord, ferryEnd);
    extra = (haversine(start, coord) + haversine(coord, ferryEnd) * 0.6 + haversine(ferryEnd, end) - direct) * ROAD_FACTOR;
  } else {
    extra = (haversine(start, coord) + haversine(coord, end) - direct) * ROAD_FACTOR;
  }
  const name = p.name || (p.fallback ? fallbackName(locale, p.fallback, p.density) : "?");
  return {
    stop: {
      id: p.id,
      kind: p.kind,
      name,
      coord,
      ferryEnd,
      reason: reasonFor(p.kind, name, locale, rnd),
      hidden: p.kind === "prank" ? true : undefined,
    },
    t: progress(start, end, coord),
    extra,
    slots: ferryEnd ? 2 : 1,
    synthetic: false,
  };
}

function syntheticStop(
  kind: "detour" | "loop" | "penalty",
  line: LngLat[],
  t: number,
  offset: number,
  side: 1 | -1,
  i: number,
  locale: Locale,
  rnd: () => number,
): Candidate {
  const { point, heading } = along(line, t);
  const coord = destination(point, heading + 90 * side, offset);
  const name =
    kind === "loop"
      ? loopName(locale, i + Math.floor(rnd() * 3))
      : kind === "penalty"
        ? penaltyName(locale, Math.floor(rnd() * 2))
        : detourName(locale, i + Math.floor(rnd() * 6));
  return {
    stop: { id: `${kind}-${i}-${Math.round(t * 100)}-${side}`, kind, name, coord, reason: reasonFor(kind, name, locale, rnd) },
    t,
    extra: offset * 2 * ROAD_FACTOR,
    slots: 1,
    synthetic: true,
    offset,
  };
}

const usedSlots = (c: Candidate[]) => c.reduce((n, x) => n + (x.stop.kind === "prank" ? 0 : x.slots), 0);

export function waypointsFor(stops: Stop[]): Waypoint[] {
  const out: Waypoint[] = [];
  for (const s of stops) {
    out.push({ coord: s.coord, stopId: s.id });
    if (s.ferryEnd) out.push({ coord: s.ferryEnd, stopId: s.id, secondary: true });
  }
  return out;
}

/* ------------------------------------------------------------------ Plannen */

export interface PlanInput {
  start: Place;
  end: Place;
  difficulty: Difficulty;
  prefs: Prefs;
  locale: Locale;
  seed: number;
  /** Stops die bij eerder schudden al gebruikt zijn: liever iets nieuws. */
  avoidIds?: Set<string>;
  signal?: AbortSignal;
  onStage?: (stage: "fastest" | "pois" | "worst") => void;
}

export async function planWorstRoute(input: PlanInput): Promise<Plan> {
  const { start, end, difficulty, prefs, locale, seed, avoidIds = new Set(), signal, onStage } = input;
  const rnd = mulberry32(seed);
  const level = DIFFICULTY[difficulty];
  const region: RegionConfig = regionConfig(regionFromCoord(start.coord));
  const exclude = excludesFor(prefs);
  const notesText = MESSAGES[locale].notes;

  // 1. De normale, snelste route ter vergelijking.
  onStage?.("fastest");
  const fastest = await fetchRoute([start.coord, end.coord], [], signal);
  const line = fastest.geometry.coordinates;

  // "Gewoon snel": geen omwegen, wel je voorkeuren (snelwegen/tol vermijden).
  if (difficulty === "normal") {
    const route = exclude.length ? await fetchRoute([start.coord, end.coord], exclude, signal) : fastest;
    return { start, end, fastest, worst: route, stops: [], waypoints: [], difficulty, notes: [], sights: [] };
  }

  const targetExtra = fastest.distance * (level.target - 1);
  const radius = clamp(targetExtra * 0.45, 1500, 15000);

  // 2. Welke soorten POI's? Moeilijkheid bepaalt het menu, voorkeuren schrappen.
  const kinds = level.kinds.filter((k) => {
    if (k === "ferry") return prefs.ferries;
    if (k === "view") return prefs.views;
    if (k === "roundabout" || k === "street") return prefs.roundabouts;
    return true; // smalle wegen en drempels horen bij het niveau zelf
  });
  // Easy: alleen rustige dingen. Zonder uitzichten of ponten blijft er een rustige omweg over.
  const queryKinds: PoiKind[] = [...kinds, ...(level.prank ? (["prank"] as PoiKind[]) : [])];

  onStage?.("pois");
  const { pois, degraded } = await fetchPois(line, radius, queryKinds, signal);

  const all = pois.map((p) => poiToCandidate(start.coord, end.coord, p, locale, rnd));
  const candidates = all.filter((c) => c.stop.kind !== "prank" && c.t > 0.06 && c.t < 0.94 && c.extra > 200);

  // 3. Tussenstops kiezen.
  const wantStops = level.stops;
  const perStop = targetExtra / wantStops;
  const chosen: Candidate[] = [];

  const score = (c: Candidate) => {
    const fit = Math.abs(c.extra - perStop) / Math.max(perStop, 1500);
    const repeat = avoidIds.has(c.stop.id) ? 1.5 : 0;
    const weight = region.weights[c.stop.kind as PoiKind] ?? 1;
    const density = c.stop.kind === "bumps" || c.stop.kind === "roundabout" ? -0.05 * Math.min(6, Number(/\d+/.exec(c.stop.name)?.[0] ?? 1)) : 0;
    return fit - (weight - 1) * 0.5 + repeat + density + rnd() * 0.6;
  };

  const fits = (c: Candidate) =>
    usedSlots(chosen) + c.slots <= MAX_WAYPOINTS &&
    chosen.every((o) => Math.abs(o.t - c.t) > 0.1 && haversine(o.stop.coord, c.stop.coord) > 1500);

  // Pont is verplicht als die gevraagd is en er eentje binnen bereik ligt.
  if (prefs.ferries && kinds.includes("ferry")) {
    const ferry = candidates
      .filter((c) => c.stop.kind === "ferry" && c.extra < targetExtra * 1.8)
      .sort((a, b) => score(a) - score(b))[0];
    if (ferry) chosen.push(ferry);
  }

  // Hard/Hardcore: liefst minstens één drempelcluster of smalle weg.
  if (difficulty === "hard" || difficulty === "hardcore") {
    const rough = candidates
      .filter((c) => (c.stop.kind === "bumps" || c.stop.kind === "narrow") && fits(c))
      .sort((a, b) => score(a) - score(b))[0];
    if (rough) chosen.push(rough);
  }

  let guard = 0;
  while (chosen.length < wantStops && usedSlots(chosen) < MAX_WAYPOINTS && guard++ < 12) {
    const kindsSoFar = new Set(chosen.map((c) => c.stop.kind));
    const pool = candidates
      .filter((c) => !chosen.includes(c) && fits(c))
      .sort((a, b) => score(a) + (kindsSoFar.has(a.stop.kind) ? 0.5 : 0) - (score(b) + (kindsSoFar.has(b.stop.kind) ? 0.5 : 0)));
    if (!pool.length) break;
    chosen.push(pool[0]);
  }

  // 4. Aanvullen met berekende omwegen of lussen.
  let synthCount = 0;
  const addSynthetic = (kind: "detour" | "loop", offsetScale = 1) => {
    const ts = [0.3, 0.5, 0.7, 0.4, 0.6, 0.2, 0.8];
    const t = ts.find((x) => chosen.every((c) => Math.abs(c.t - x) > 0.1)) ?? 0.5;
    const remaining = Math.max(perStop, targetExtra - chosen.reduce((n, c) => n + c.extra, 0));
    const base = kind === "loop" ? Math.min(remaining / 2 / ROAD_FACTOR, 2500) : remaining / 2 / ROAD_FACTOR;
    const offset = clamp(base * offsetScale, 500, 60000);
    chosen.push(syntheticStop(kind, line, t, offset, rnd() > 0.5 ? 1 : -1, synthCount++, locale, rnd));
  };

  const notes: string[] = [];
  if (degraded) notes.push(notesText.overpassDown);
  else if (queryKinds.length && !candidates.length) notes.push(notesText.nothingFound);

  if (chosen.length === 0) {
    // Niets gevonden: liever een paar kleinere omwegen dan één grote.
    const n = Math.min(wantStops, 3);
    for (let i = 0; i < n; i++) addSynthetic("detour", 1 / (n - i));
  }

  const wantedRough = (difficulty === "hard" || difficulty === "hardcore") && !degraded;
  if (wantedRough && !chosen.some((c) => c.stop.kind === "bumps" || c.stop.kind === "narrow") && usedSlots(chosen) < MAX_WAYPOINTS) {
    addSynthetic("loop");
    notes.push(notesText.tagsMissing);
  }
  if (region.extraDetour && difficulty !== "easy" && usedSlots(chosen) < MAX_WAYPOINTS && chosen.every((c) => !c.synthetic)) {
    addSynthetic("detour", 0.6);
  }
  if (chosen.reduce((n, c) => n + c.extra, 0) < targetExtra * 0.6 && usedSlots(chosen) < MAX_WAYPOINTS) {
    addSynthetic("detour");
  }

  // Hardcore: maximaal één flauwe streek. Een openbare parkeerplaats vlak naast de route.
  if (level.prank) {
    const prank = all
      .filter((c) => c.stop.kind === "prank" && c.t > 0.3 && c.t < 0.8 && c.extra < 2500)
      .sort((a, b) => a.extra - b.extra + (rnd() - 0.5) * 300)[0];
    if (prank) chosen.push(prank);
  }

  // 5. Route berekenen en bijsturen tot de moeilijkheid ongeveer klopt.
  onStage?.("worst");
  let best: { route: RouteResult; stops: Candidate[]; diff: number } | null = null;

  for (let attempt = 0; attempt < 5; attempt++) {
    const ordered = [...chosen].sort((a, b) => a.t - b.t);
    const wps = waypointsFor(ordered.map((c) => c.stop));
    const pts: LngLat[] = [start.coord, ...wps.map((w) => w.coord), end.coord];

    let route: RouteResult;
    try {
      route = await fetchRoute(pts, exclude, signal);
    } catch (e) {
      if ((e as Error).name === "AbortError") throw e;
      // Een POI ligt bijv. op een eiland zonder wegverbinding: laatste weg en opnieuw.
      const drop = [...chosen].reverse().find((c) => c.stop.kind !== "ferry") ?? chosen[chosen.length - 1];
      if (chosen.length > 1 && drop) {
        chosen.splice(chosen.indexOf(drop), 1);
        continue;
      }
      throw e;
    }

    // Gesnapte coördinaten overnemen, zodat pins op de weg staan.
    let k = 1;
    for (const c of ordered) {
      c.stop = { ...c.stop, coord: route.snapped[k++] ?? c.stop.coord };
      if (c.stop.ferryEnd) c.stop = { ...c.stop, ferryEnd: route.snapped[k++] ?? c.stop.ferryEnd };
    }

    const ratio = route.duration / Math.max(fastest.duration, 1);
    const inRange = ratio >= level.min && ratio <= level.max;
    const diff = inRange ? 0 : Math.abs(ratio - level.target);
    if (!best || diff < best.diff) best = { route, stops: ordered, diff };
    if (inRange) break;

    const synth = chosen.filter((c) => c.synthetic && c.stop.kind === "detour");
    const adjustable = chosen.filter((c) => c.stop.kind !== "ferry" && c.stop.kind !== "prank");
    if (ratio < level.min) {
      const scale = clamp((level.target - 1) / Math.max(ratio - 1, 0.05), 1.2, 3);
      if (synth.length) {
        for (const s of synth) {
          chosen[chosen.indexOf(s)] = syntheticStop("detour", line, s.t, (s.offset ?? 1000) * scale, rnd() > 0.5 ? 1 : -1, synthCount++, locale, rnd);
        }
      } else if (usedSlots(chosen) < MAX_WAYPOINTS) {
        addSynthetic("detour", scale * 0.6);
      } else {
        const smallest = [...adjustable].sort((a, b) => a.extra - b.extra)[0];
        if (!smallest) break;
        chosen.splice(chosen.indexOf(smallest), 1);
        addSynthetic("detour", scale);
      }
    } else {
      const scale = clamp((level.target - 1) / Math.max(ratio - 1, 0.01), 0.25, 0.85);
      if (synth.length) {
        for (const s of synth) {
          chosen[chosen.indexOf(s)] = syntheticStop("detour", line, s.t, Math.max(400, (s.offset ?? 1000) * scale), rnd() > 0.5 ? 1 : -1, synthCount++, locale, rnd);
        }
      } else if (adjustable.length > 1) {
        const biggest = [...adjustable].sort((a, b) => b.extra - a.extra)[0];
        chosen.splice(chosen.indexOf(biggest), 1);
      } else if (adjustable.length === 1) {
        const cur = adjustable[0];
        const alt = candidates
          .filter((c) => c !== cur && !chosen.includes(c) && c.extra < cur.extra * scale * 1.2)
          .sort((a, b) => b.extra - a.extra)[0];
        if (!alt) break;
        chosen[chosen.indexOf(cur)] = alt;
      } else break;
    }
  }

  if (!best) throw new Error(locale === "nl" ? "Zelfs de slechtste route bleek onvindbaar." : "Even the worst route couldn't be found.");

  const stops = best.stops.map((c) => c.stop);
  const worst = best.route;
  if (prefs.ferries && kinds.includes("ferry") && !degraded && candidates.length && !stops.some((s) => s.kind === "ferry"))
    notes.push(notesText.noFerry);
  if (exclude.length && worst.excluded.length < exclude.length) notes.push(notesText.excludeIgnored);
  const ratio = worst.duration / Math.max(fastest.duration, 1);
  if (ratio < level.min - 0.05) notes.push(notesText.notWorseEnough);

  // Onderweg: gevonden plekken die niet als stop gekozen zijn, maar wel vlak langs de route liggen.
  const used = new Set(stops.map((s) => s.id));
  const worstLine = worst.geometry.coordinates;
  const worstAcc = cumulative(worstLine);
  const sights: Sight[] = [];
  for (const c of all) {
    if (used.has(c.stop.id) || c.stop.kind === "prank") continue;
    const near = nearestOnLine(worstLine, worstAcc, c.stop.coord);
    if (near.distance > 150) continue;
    if (sights.some((s) => haversine(s.coord, c.stop.coord) < 300)) continue;
    sights.push({ id: c.stop.id, kind: c.stop.kind as Sight["kind"], name: c.stop.name, coord: c.stop.coord, along: near.along });
  }
  sights.sort((a, b) => a.along - b.along);

  return { start, end, fastest, worst, stops, waypoints: waypointsFor(stops), difficulty, notes, sights: sights.slice(0, 12) };
}

/* --------------------------------------------- Hulpfuncties voor navigatie */

/**
 * Strafomweg: een veilige extra stop vóór de bestemming. We leggen hem haaks
 * op het resterende deel van de route, ruim vóór het einde.
 */
export function penaltyStop(route: RouteResult, alongNow: number, locale: Locale, seed: number): Stop {
  const rnd = mulberry32(seed);
  const line = route.geometry.coordinates;
  const acc = cumulative(line);
  const total = acc[acc.length - 1];
  const remaining = Math.max(0, total - alongNow);
  const at = alongNow + remaining * 0.65;
  const { point, heading } = atDistance(line, acc, at);
  const offset = clamp(remaining * 0.08, 600, 2500);
  const coord = destination(point, heading + (rnd() > 0.5 ? 90 : -90), offset);
  const name = penaltyName(locale, Math.floor(rnd() * 2));
  return { id: `penalty-${seed}`, kind: "penalty", name, coord, reason: reasonFor("penalty", name, locale, rnd) };
}
