import { along, atDistance, clamp, cumulative, destination, haversine, nearestOnLine, progress, thin } from "./geo";
import { MESSAGES } from "./i18n";
import { makeScorer, routeScenery, type Scorer } from "./interest";
import { buildStory, type StoryItem } from "./story";
import { fetchTraffic, hitsOnRoute, totalDelay, trafficInfo } from "./traffic";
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
  type RouteContext,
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
): Promise<{ pois: Poi[]; degraded: boolean; context: RouteContext | null }> {
  if (!kinds.length) return { pois: [], degraded: false, context: null };
  try {
    const res = await fetch("/api/pois", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ line: thin(line, 25), radius: Math.round(radius / 250) * 250, kinds, context: true }),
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
  stop: Stop;
  t: number;
  /** Geschatte extra afstand in meters t.o.v. de rechtstreekse lijn. */
  extra: number;
  slots: number;
  synthetic: boolean;
  offset?: number;
  /** Interessantheidsscore. */
  score: number;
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
    score: 0,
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
    score: kind === "penalty" ? 0 : 0.5,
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

  // 1. De normale, snelste route: ter vergelijking en als tijdsbudget.
  onStage?.("fastest");
  const fastest = await fetchRoute([start.coord, end.coord], [], signal);
  const line = fastest.geometry.coordinates;
  // Files en afsluitingen (NDW, alleen Nederland): tegelijk met de rest ophalen.
  const trafficP = fetchTraffic(line, signal, Math.min(15000, fastest.distance * 0.25 + 2000));

  if (difficulty === "normal") {
    const route = exclude.length ? await fetchRoute([start.coord, end.coord], exclude, signal) : fastest;
    const feed = await trafficP;
    return {
      start, end, fastest, worst: route, stops: [], waypoints: [], difficulty, notes: [], sights: [], story: "", scenicShare: 0, scenic: [],
      traffic: feed ? trafficInfo(feed, fastest, route) : null,
    };
  }

  // Budget: hoeveel extra afstand een ViaVia redelijkerwijs mag kosten.
  const targetExtra = fastest.distance * (level.target - 1);
  const budget = fastest.distance * (level.max - 1) * 1.1;
  const radius = clamp(targetExtra * 0.45, 1500, 15000);

  // 2. Welke soorten? Het niveau bepaalt het menu, de voorkeuren schrappen.
  const kinds = level.kinds.filter((k) => {
    if (k === "ferry") return prefs.ferries;
    if (k === "view" || k === "water" || k === "nature" || k === "scenic") return prefs.views;
    if (k === "roundabout" || k === "street") return prefs.roundabouts;
    return true;
  });
  const queryKinds: PoiKind[] = [...kinds, ...(level.prank ? (["prank"] as PoiKind[]) : [])];

  onStage?.("pois");
  const [{ pois, degraded, context }, feed] = await Promise.all([fetchPois(line, radius, queryKinds, signal), trafficP]);
  const scorer: Scorer = makeScorer(context, region.weights);

  // 3. Kandidaten met een interessantheidsscore.
  const unnamed = new Set(pois.filter((p) => !p.name).map((p) => p.id));
  const all = pois.map((p) => {
    const c = poiToCandidate(start.coord, end.coord, p, locale, rnd);
    c.score = scorer.stop(p);
    // Bij ponten en uitzichten: welk water of welke natuur ligt erbij? ("de pont over de Lek")
    if (p.kind === "ferry" || p.kind === "view" || p.kind === "scenic") c.stop.near = scorer.nearName(c.stop.coord, p.kind === "ferry" ? "water" : undefined, 1500);
    c.stop.score = Math.round(c.score * 10) / 10;
    return c;
  });
  const candidates = all.filter(
    (c) => c.stop.kind !== "prank" && c.t > 0.04 && c.t < 0.96 && c.extra > 150 && c.extra < budget * (c.stop.kind === "ferry" ? 1.6 : 1.3),
  );

  // Wat telt per niveau extra mee: Easy wil uitzicht en natuur, Hard juist het rare spul.
  const levelBonus = (k: string) => {
    if (difficulty === "easy") return ["view", "water", "nature", "scenic", "ferry"].includes(k) ? 1.5 : -2;
    if (difficulty === "medium") return ["street", "narrow", "nature", "scenic"].includes(k) ? 0.8 : 0;
    return ["narrow", "street", "roundabout", "bumps"].includes(k) ? 1.5 : 0;
  };

  const chosen: Candidate[] = [];
  const value = (c: Candidate) => {
    const same = chosen.filter((x) => x.stop.kind === c.stop.kind).length;
    return (
      c.score +
      levelBonus(c.stop.kind) -
      same * 1.8 - // liever uitzicht + water + pont dan drie keer hetzelfde
      Math.max(0, c.extra / Math.max(budget, 1) - 0.35) * 3 - // dichtbij de route is fijner
      (avoidIds.has(c.stop.id) ? 2.5 : 0) +
      rnd() * 0.8
    );
  };
  // Maximaal twee van een soort, en één pont (Hard en Hardcore: twee).
  const maxOf = (k: string) => (k === "ferry" ? (difficulty === "hard" || difficulty === "hardcore" ? 2 : 1) : 2);
  const fits = (c: Candidate) =>
    usedSlots(chosen) + c.slots <= MAX_WAYPOINTS &&
    chosen.filter((x) => x.stop.kind === c.stop.kind).length < maxOf(c.stop.kind) &&
    chosen.every((o) => Math.abs(o.t - c.t) > 0.08 && haversine(o.stop.coord, c.stop.coord) > 1200);
  // Meerdere stops liggen vaak in dezelfde richting; hun omwegen overlappen deels.
  const extraSoFar = () => chosen.reduce((n, c) => n + c.extra, 0) * 0.7;

  // Een gevraagde pont gaat mee als hij binnen het budget past.
  if (prefs.ferries && kinds.includes("ferry")) {
    const ferry = candidates.filter((c) => c.stop.kind === "ferry").sort((a, b) => value(b) - value(a))[0];
    if (ferry && ferry.extra < budget * 1.4) chosen.push(ferry);
  }

  // Daarna steeds het mooiste dat nog past.
  for (let guard = 0; guard < 20 && chosen.length < level.stops; guard++) {
    const pool = candidates
      .filter((c) => !chosen.includes(c) && fits(c))
      .filter((c) => extraSoFar() + c.extra * 0.7 <= budget || chosen.length === 0)
      .filter((c) => c.score >= (chosen.length === 0 ? 0 : 2))
      .sort((a, b) => value(b) - value(a));
    if (!pool.length) break;
    chosen.push(pool[0]);
  }

  // 4. Echt niets gevonden? Dan (en alleen dan) zelf binnendoorwegen kiezen.
  let synthCount = 0;
  const addSynthetic = (kind: "detour" | "loop", offsetScale = 1) => {
    const ts = [0.3, 0.5, 0.7, 0.4, 0.6, 0.2, 0.8];
    const t = ts.find((x) => chosen.every((c) => Math.abs(c.t - x) > 0.1)) ?? 0.5;
    const remaining = Math.max(targetExtra / level.stops, targetExtra - chosen.reduce((n, c) => n + c.extra, 0));
    const offset = clamp((remaining / 2 / ROAD_FACTOR) * offsetScale, 500, 60000);
    chosen.push(syntheticStop(kind, line, t, offset, rnd() > 0.5 ? 1 : -1, synthCount++, locale, rnd));
  };
  const notes: string[] = [];
  if (degraded) notes.push(notesText.overpassDown);
  else if (queryKinds.length && !candidates.length) notes.push(notesText.nothingFound);
  if (chosen.length === 0) {
    const n = Math.min(level.stops, 3);
    for (let i = 0; i < n; i++) addSynthetic("detour", 1 / (n - i));
  }

  // Hardcore: maximaal één verborgen verrassing, vlak naast de route.
  if (level.prank) {
    const prank = all
      .filter((c) => c.stop.kind === "prank" && c.t > 0.3 && c.t < 0.8 && c.extra < 2500)
      .sort((a, b) => a.extra - b.extra + (rnd() - 0.5) * 300)[0];
    if (prank) chosen.push(prank);
  }

  // 5. Route berekenen en bijsturen. Eerst schrappen we het minst mooie als het te lang
  //    wordt; is het te kort, dan voegen we het volgende mooie toe (nooit zomaar een omweg).
  onStage?.("worst");
  type Attempt = { route: RouteResult; stops: Candidate[]; quality: number; ratio: number; scenery: { share: number; segments: LngLat[][] } };
  let best: Attempt | null = null;
  const onlySynthetic = () => chosen.every((c) => c.synthetic || c.stop.kind === "prank");

  for (let attempt = 0; attempt < 6; attempt++) {
    const ordered = [...chosen].sort((a, b) => a.t - b.t);
    const wps = waypointsFor(ordered.map((c) => c.stop));
    let route: RouteResult;
    try {
      route = await fetchRoute([start.coord, ...wps.map((w) => w.coord), end.coord], exclude, signal);
    } catch (e) {
      if ((e as Error).name === "AbortError") throw e;
      // Bijv. een plek op een eiland zonder wegverbinding: de laatste eruit en opnieuw.
      const drop = [...chosen].reverse().find((c) => c.stop.kind !== "ferry") ?? chosen[chosen.length - 1];
      if (chosen.length > 1 && drop) {
        chosen.splice(chosen.indexOf(drop), 1);
        continue;
      }
      throw e;
    }

    let k = 1;
    for (const c of ordered) {
      c.stop = { ...c.stop, coord: route.snapped[k++] ?? c.stop.coord };
      if (c.stop.ferryEnd) c.stop = { ...c.stop, ferryEnd: route.snapped[k++] ?? c.stop.ferryEnd };
    }

    const ratio = route.duration / Math.max(fastest.duration, 1);
    const scenery = routeScenery(route, scorer);
    // Een ViaVia die zelf in de file staat, is geen ViaVia.
    const jamMinutes = feed ? totalDelay(hitsOnRoute(feed.events, route)) / 60 : 0;
    const quality =
      -jamMinutes * 0.8 +
      ordered.reduce((n, c) => n + c.score, 0) +
      scenery.share * 8 -
      Math.max(0, ratio - level.max) * 12 -
      // Hard en Hardcore beloven avontuur: te kort telt daar zwaar.
      Math.max(0, level.min - ratio) * (difficulty === "hard" || difficulty === "hardcore" ? 30 : 8);
    if (!best || quality > best.quality) best = { route, stops: ordered, quality, ratio, scenery };

    const removable = chosen.filter((c) => c.stop.kind !== "ferry" && c.stop.kind !== "prank");
    if (ratio > level.max * 1.03 && removable.length > (onlySynthetic() ? 0 : 1)) {
      if (onlySynthetic()) {
        // Alleen eigen omwegen: maak ze korter.
        const scale = clamp((level.target - 1) / Math.max(ratio - 1, 0.01), 0.25, 0.85);
        for (const s of chosen.filter((c) => c.synthetic)) {
          chosen[chosen.indexOf(s)] = syntheticStop("detour", line, s.t, Math.max(400, (s.offset ?? 1000) * scale), rnd() > 0.5 ? 1 : -1, synthCount++, locale, rnd);
        }
      } else {
        // Het minst mooie per extra kilometer gaat eruit.
        const worstValue = [...removable].sort((a, b) => a.score / Math.max(a.extra, 300) - b.score / Math.max(b.extra, 300))[0];
        chosen.splice(chosen.indexOf(worstValue), 1);
      }
      continue;
    }
    if (ratio < level.min) {
      if (onlySynthetic()) {
        const scale = clamp((level.target - 1) / Math.max(ratio - 1, 0.05), 1.2, 3);
        for (const s of chosen.filter((c) => c.synthetic)) {
          chosen[chosen.indexOf(s)] = syntheticStop("detour", line, s.t, (s.offset ?? 1000) * scale, rnd() > 0.5 ? 1 : -1, synthCount++, locale, rnd);
        }
        continue;
      }
      // Nog ruimte: het volgende mooie dat past, mag erbij.
      const next = candidates
        .filter((c) => usedSlots(chosen) < MAX_WAYPOINTS && !chosen.includes(c) && fits(c) && c.score >= 2.5)
        .sort((a, b) => value(b) - value(a))[0];
      if (next) {
        chosen.push(next);
        continue;
      }
      // Er zit al een eigen binnendoorweg in: die mag ruimer.
      const own = chosen.find((c) => c.synthetic);
      if (own && (difficulty === "hard" || difficulty === "hardcore")) {
        const scale = clamp(1 + (level.target - ratio) / Math.max(ratio - 1, 0.1), 1.2, 3);
        chosen[chosen.indexOf(own)] = syntheticStop("detour", line, own.t, (own.offset ?? 1000) * scale, rnd() > 0.5 ? 1 : -1, synthCount++, locale, rnd);
        continue;
      }
      // Hard en Hardcore draaien om avontuur: dan mag er nog een binnendoorweg bij.
      if ((difficulty === "hard" || difficulty === "hardcore") && !chosen.some((c) => c.synthetic)) {
        // Geen plek meer? Dan maakt de minst bijzondere stop plaats.
        if (usedSlots(chosen) >= MAX_WAYPOINTS) {
          const weakest = removable.sort((a, b) => a.score - b.score)[0];
          if (!weakest) break;
          chosen.splice(chosen.indexOf(weakest), 1);
        }
        const gap = (level.target - ratio) * fastest.distance;
        const t = [0.5, 0.35, 0.65, 0.25, 0.75].find((x) => chosen.every((c) => Math.abs(c.t - x) > 0.1)) ?? 0.5;
        chosen.push(syntheticStop("detour", line, t, clamp(gap / 2 / ROAD_FACTOR, 500, 40000), rnd() > 0.5 ? 1 : -1, synthCount++, locale, rnd));
        continue;
      }
    }
    break;
  }

  if (!best) throw new Error(locale === "nl" ? "Hier vonden we even geen route." : "Couldn't find a route here.");

  const stops = best.stops.map((c) => c.stop);
  const worst = best.route;
  if (prefs.ferries && kinds.includes("ferry") && !degraded && candidates.length && !stops.some((s) => s.kind === "ferry"))
    notes.push(notesText.noFerry);
  if (exclude.length && worst.excluded.length < exclude.length) notes.push(notesText.excludeIgnored);
  if (best.ratio < level.min - 0.1 && !onlySynthetic()) notes.push(notesText.notWorseEnough);

  // 6. Onderweg: mooie plekken vlak langs de route, de mooiste eerst.
  const used = new Set(stops.map((s) => s.id));
  const worstLine = worst.geometry.coordinates;
  const worstAcc = cumulative(worstLine);
  const sights: Sight[] = [];
  for (const c of [...all].sort((a, b) => b.score - a.score)) {
    if (used.has(c.stop.id) || c.stop.kind === "prank" || c.score < 2) continue;
    const near = nearestOnLine(worstLine, worstAcc, c.stop.coord);
    if (near.distance > 150) continue;
    if (sights.some((s) => haversine(s.coord, c.stop.coord) < 300)) continue;
    sights.push({ id: c.stop.id, kind: c.stop.kind as Sight["kind"], name: c.stop.name, coord: c.stop.coord, along: near.along });
    if (sights.length >= 12) break;
  }
  sights.sort((a, b) => a.along - b.along);

  // 7. Het verhaal van de route, in rijvolgorde.
  const storyItems: (StoryItem & { along: number })[] = [
    ...stops
      .filter((s) => !s.hidden && s.kind !== "penalty")
      .map((s) => ({ kind: s.kind, name: unnamed.has(s.id) ? "" : s.name, near: s.near, along: nearestOnLine(worstLine, worstAcc, s.coord).along })),
    ...sights.filter((s) => s.kind !== "roundabout" && s.kind !== "bumps").slice(0, 4).map((s) => ({ kind: s.kind, name: unnamed.has(s.id) ? "" : s.name, along: s.along })),
  ].sort((a, b) => a.along - b.along);
  const story = buildStory(storyItems, locale);

  return {
    start,
    end,
    fastest,
    worst,
    stops,
    waypoints: waypointsFor(stops),
    difficulty,
    notes,
    sights,
    story,
    traffic: feed ? trafficInfo(feed, fastest, worst) : null,
    scenicShare: best.scenery.share,
    scenic: best.scenery.segments,
  };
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
