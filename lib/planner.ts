import { along, clamp, destination, formatDuration, haversine, progress, thin } from "./geo";
import { detourName, reasonFor } from "./quips";
import {
  CHAOS_LEVELS,
  type Chaos,
  type LngLat,
  type Place,
  type Plan,
  type Poi,
  type Prefs,
  type RouteResult,
  type Stop,
} from "./types";

/** Google Maps-links accepteren op mobiel maar een paar tussenstops; een pont telt voor twee. */
const MAX_WAYPOINTS = 3;
/** Wegen zijn nooit recht: vermenigvuldiger hemelsbreed → over de weg. */
const ROAD_FACTOR = 1.3;

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

async function fetchRoute(points: LngLat[], exclude: string[], signal?: AbortSignal): Promise<RouteResult> {
  const coords = points.map((p) => `${p[0].toFixed(6)},${p[1].toFixed(6)}`).join(";");
  const qs = new URLSearchParams({ coords });
  if (exclude.length) qs.set("exclude", exclude.join(","));
  const res = await fetch(`/api/route?${qs}`, { signal });
  const json = await res.json();
  if (!res.ok) throw new Error(json.error ?? "Route berekenen mislukt");
  return json as RouteResult;
}

async function fetchPois(
  line: LngLat[],
  radius: number,
  kinds: ("ferry" | "view" | "roundabout")[],
  signal?: AbortSignal,
): Promise<{ pois: Poi[]; degraded: boolean }> {
  if (!kinds.length) return { pois: [], degraded: false };
  try {
    const res = await fetch("/api/pois", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ line: thin(line, 25), radius, kinds }),
      signal,
    });
    if (!res.ok) return { pois: [], degraded: true };
    return (await res.json()) as { pois: Poi[]; degraded: boolean };
  } catch (e) {
    if ((e as Error).name === "AbortError") throw e;
    return { pois: [], degraded: true };
  }
}

interface Candidate {
  stop: Stop;
  t: number;
  /** Geschatte extra afstand in meters t.o.v. de rechtstreekse lijn. */
  extra: number;
  slots: number;
  synthetic: boolean;
  offset?: number;
}

function estimateExtra(start: LngLat, end: LngLat, p: Poi): number {
  const direct = haversine(start, end);
  if (p.kind === "ferry" && p.ferryEnd) {
    // Kies de logische vaarrichting: de kant die het dichtst bij de start ligt eerst.
    const [a, b] =
      haversine(start, p.coord) + haversine(p.ferryEnd, end) <= haversine(start, p.ferryEnd) + haversine(p.coord, end)
        ? [p.coord, p.ferryEnd]
        : [p.ferryEnd, p.coord];
    return (haversine(start, a) + haversine(a, b) * 0.6 + haversine(b, end) - direct) * ROAD_FACTOR;
  }
  return (haversine(start, p.coord) + haversine(p.coord, end) - direct) * ROAD_FACTOR;
}

function poiToCandidate(start: LngLat, end: LngLat, p: Poi, rnd: () => number): Candidate {
  let coord = p.coord;
  let ferryEnd = p.ferryEnd;
  if (p.kind === "ferry" && ferryEnd) {
    const forward =
      haversine(start, coord) + haversine(ferryEnd, end) <= haversine(start, ferryEnd) + haversine(coord, end);
    if (!forward) [coord, ferryEnd] = [ferryEnd, coord];
  }
  return {
    stop: { id: p.id, kind: p.kind, name: p.name, coord, ferryEnd, reason: reasonFor(p.kind, p.name, rnd) },
    t: progress(start, end, coord),
    extra: estimateExtra(start, end, p),
    slots: ferryEnd ? 2 : 1,
    synthetic: false,
  };
}

function syntheticDetour(line: LngLat[], t: number, offset: number, side: 1 | -1, i: number, rnd: () => number): Candidate {
  const { point, heading } = along(line, t);
  const coord = destination(point, heading + 90 * side, offset);
  const name = detourName(i + Math.floor(rnd() * 6));
  return {
    stop: { id: `detour-${i}-${Math.round(t * 100)}-${side}`, kind: "detour", name, coord, reason: reasonFor("detour", name, rnd) },
    t,
    extra: offset * 2 * ROAD_FACTOR,
    slots: 1,
    synthetic: true,
    offset,
  };
}

function usedSlots(c: Candidate[]) {
  return c.reduce((n, x) => n + x.slots, 0);
}

export interface PlanInput {
  start: Place;
  end: Place;
  chaos: Chaos;
  prefs: Prefs;
  seed: number;
  /** Stops die bij eerder schudden al gebruikt zijn: liever iets nieuws. */
  avoidIds?: Set<string>;
  signal?: AbortSignal;
  onStage?: (stage: "fastest" | "pois" | "worst") => void;
}

export async function planWorstRoute(input: PlanInput): Promise<Plan> {
  const { start, end, chaos, prefs, seed, avoidIds = new Set(), signal, onStage } = input;
  const rnd = mulberry32(seed);
  const level = CHAOS_LEVELS[chaos];
  const exclude = [prefs.avoidMotorways && "motorway", prefs.avoidTolls && "toll"].filter(Boolean) as string[];

  // 1. De normale, snelste route ter vergelijking.
  onStage?.("fastest");
  const fastest = await fetchRoute([start.coord, end.coord], [], signal);
  const line = fastest.geometry.coordinates;

  // Doel: zoveel extra reistijd. Ruwe aanname: extra tijd schaalt met extra afstand.
  const targetExtra = fastest.distance * (level.target - 1);
  const radius = clamp(targetExtra * 0.45, 1500, 15000);

  // 2. Echte POI's langs de route zoeken.
  onStage?.("pois");
  const kinds = [
    prefs.ferries && "ferry",
    prefs.views && "view",
    prefs.roundabouts && "roundabout",
  ].filter(Boolean) as ("ferry" | "view" | "roundabout")[];
  const { pois, degraded } = await fetchPois(line, radius, kinds, signal);

  const candidates = pois
    .map((p) => poiToCandidate(start.coord, end.coord, p, rnd))
    .filter((c) => c.t > 0.06 && c.t < 0.94 && c.extra > 200);

  // 3. Tussenstops kiezen.
  const wantStops = level.stops;
  const perStop = targetExtra / wantStops;
  const chosen: Candidate[] = [];

  const score = (c: Candidate) => {
    const fit = Math.abs(c.extra - perStop) / Math.max(perStop, 1500);
    const repeat = avoidIds.has(c.stop.id) ? 1.5 : 0;
    return fit + repeat + rnd() * 0.6;
  };

  const fits = (c: Candidate) =>
    usedSlots(chosen) + c.slots <= MAX_WAYPOINTS &&
    chosen.every((o) => Math.abs(o.t - c.t) > 0.12 && haversine(o.stop.coord, c.stop.coord) > 1500);

  // Pont is verplicht als die gevraagd is en er eentje in de buurt ligt.
  if (prefs.ferries) {
    const ferry = candidates
      .filter((c) => c.stop.kind === "ferry" && c.extra < targetExtra * 1.8)
      .sort((a, b) => score(a) - score(b))[0];
    if (ferry) chosen.push(ferry);
  }

  // Daarna afwisselen tussen soorten, zodat het niet vijf rotondes op rij worden.
  const order = ["view", "street", "roundabout", "ferry"] as const;
  let guard = 0;
  while (chosen.length < wantStops && usedSlots(chosen) < MAX_WAYPOINTS && guard++ < 10) {
    const kindsSoFar = new Set(chosen.map((c) => c.stop.kind));
    const pool = candidates
      .filter((c) => !chosen.includes(c) && fits(c))
      .sort((a, b) => {
        const na = kindsSoFar.has(a.stop.kind) ? 0.5 : 0;
        const nb = kindsSoFar.has(b.stop.kind) ? 0.5 : 0;
        return score(a) + na - (score(b) + nb) + (order.indexOf(a.stop.kind as never) - order.indexOf(b.stop.kind as never)) * 0.02;
      });
    if (!pool.length) break;
    chosen.push(pool[0]);
  }

  // 4. Niks (of te weinig) gevonden? Dan zelf een omweg verzinnen via binnenwegen.
  let syntheticCount = 0;
  const addSynthetic = (offsetScale = 1) => {
    const ts = [0.3, 0.5, 0.7, 0.4, 0.6];
    const t = ts.find((x) => chosen.every((c) => Math.abs(c.t - x) > 0.12)) ?? 0.5;
    const remaining = Math.max(perStop, targetExtra - chosen.reduce((n, c) => n + c.extra, 0));
    const offset = clamp((remaining / 2 / ROAD_FACTOR) * offsetScale, 600, 60000);
    chosen.push(syntheticDetour(line, t, offset, rnd() > 0.5 ? 1 : -1, syntheticCount++, rnd));
  };
  if (chosen.length === 0) addSynthetic();
  // Te weinig omweg verzameld voor dit chaos-niveau? Vul aan.
  if (chosen.reduce((n, c) => n + c.extra, 0) < targetExtra * 0.6 && usedSlots(chosen) < MAX_WAYPOINTS) {
    addSynthetic();
  }

  // 5. Route berekenen en bijsturen tot het chaos-niveau ongeveer klopt.
  onStage?.("worst");
  let best: { route: RouteResult; stops: Candidate[]; diff: number } | null = null;
  const target = level.target;

  for (let attempt = 0; attempt < 4; attempt++) {
    const ordered = [...chosen].sort((a, b) => a.t - b.t);
    const pts: LngLat[] = [start.coord];
    for (const c of ordered) {
      pts.push(c.stop.coord);
      if (c.stop.ferryEnd) pts.push(c.stop.ferryEnd);
    }
    pts.push(end.coord);

    let route: RouteResult;
    try {
      route = await fetchRoute(pts, exclude, signal);
    } catch (e) {
      if ((e as Error).name === "AbortError") throw e;
      // Een POI ligt bijvoorbeeld op een eiland zonder wegverbinding: gooi de laatste weg.
      if (chosen.length > 1) {
        chosen.pop();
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
    const diff = inRange ? 0 : Math.abs(ratio - target);
    if (!best || diff < best.diff) best = { route, stops: ordered, diff };
    if (inRange) break;

    const synth = chosen.filter((c) => c.synthetic);
    if (ratio < level.min) {
      // Nog niet erg genoeg.
      const scale = clamp((target - 1) / Math.max(ratio - 1, 0.05), 1.2, 3);
      if (synth.length) {
        for (const s of synth) {
          const idx = chosen.indexOf(s);
          chosen[idx] = syntheticDetour(line, s.t, (s.offset ?? 1000) * scale, rnd() > 0.5 ? 1 : -1, syntheticCount++, rnd);
        }
      } else if (usedSlots(chosen) < MAX_WAYPOINTS) {
        addSynthetic(scale * 0.6);
      } else {
        // Vervang de stop met de kleinste omweg door een berekende, grotere omweg.
        const smallest = [...chosen].filter((c) => c.stop.kind !== "ferry").sort((a, b) => a.extra - b.extra)[0];
        if (!smallest) break;
        chosen.splice(chosen.indexOf(smallest), 1);
        addSynthetic(scale);
      }
    } else {
      // Te erg (ja, dat kan).
      const scale = clamp((target - 1) / Math.max(ratio - 1, 0.01), 0.25, 0.85);
      if (synth.length) {
        for (const s of synth) {
          const idx = chosen.indexOf(s);
          chosen[idx] = syntheticDetour(line, s.t, Math.max(400, (s.offset ?? 1000) * scale), rnd() > 0.5 ? 1 : -1, syntheticCount++, rnd);
        }
      } else if (chosen.length > 1) {
        const biggest = [...chosen].filter((c) => c.stop.kind !== "ferry").sort((a, b) => b.extra - a.extra)[0];
        if (!biggest) break;
        chosen.splice(chosen.indexOf(biggest), 1);
      } else {
        const alt = candidates
          .filter((c) => c !== chosen[0] && c.extra < chosen[0].extra * scale * 1.2)
          .sort((a, b) => b.extra - a.extra)[0];
        if (!alt) break;
        chosen[0] = alt;
      }
    }
  }

  if (!best) throw new Error("Zelfs de slechtste route bleek onvindbaar.");

  const stops = best.stops.map((c) => c.stop);
  const worst = best.route;
  const notes: string[] = [];
  if (degraded) notes.push("Overpass gaf niet thuis, dus we hebben zelf een omweg via binnenwegen verzonnen. Met liefde.");
  else if (kinds.length && !candidates.length)
    notes.push("Geen pont, uitzicht of rare straat te bekennen. We rijden gewoon even de verkeerde kant op.");
  else if (prefs.ferries && !stops.some((s) => s.kind === "ferry") && kinds.includes("ferry"))
    notes.push("Geen autopont binnen redelijke omrijafstand. Je zult het met droog land moeten doen.");
  if (exclude.length && worst.excluded.length < exclude.length)
    notes.push("De routeserver weigerde sommige wegen te vermijden. Hij is ook maar een server.");

  const ratio = worst.duration / Math.max(fastest.duration, 1);
  if (ratio < level.min - 0.05) notes.push("Erger kregen we het niet. Nederland is helaas goed ontsloten.");

  return {
    start,
    end,
    fastest,
    worst,
    stops,
    headline: buildHeadline(fastest, worst),
    note: notes.join(" ") || undefined,
  };
}

export function buildHeadline(fastest: RouteResult, worst: RouteResult): string {
  const extras: string[] = [];
  if (worst.ferries) extras.push(`${worst.ferries} ${worst.ferries === 1 ? "pont" : "ponten"}`);
  extras.push(`${worst.roundabouts} ${worst.roundabouts === 1 ? "rotonde" : "rotondes"}`);
  return `Normaal ${formatDuration(fastest.duration)} · Nu ${formatDuration(worst.duration)} · ${extras.join(", ")}`;
}
