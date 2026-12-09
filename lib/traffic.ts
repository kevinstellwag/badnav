import { angleDiff, atDistance, bearing, bounds, cumulative, nearestOnLine } from "./geo";
import type { LngLat, RouteResult, TrafficEvent, TrafficHit, TrafficInfo } from "./types";

/**
 * Actuele files en afsluitingen (NDW, alleen Nederland) en welke daarvan op een route liggen.
 */

export interface TrafficFeed {
  events: TrafficEvent[];
  updatedAt: number;
}

/** Haalt meldingen op rond een lijn. Faalt stil: geen verkeersinfo is geen ramp. */
export async function fetchTraffic(points: LngLat[], signal?: AbortSignal, marginM = 3000): Promise<TrafficFeed | null> {
  if (points.length < 2) return null;
  const [[minX, minY], [maxX, maxY]] = bounds(points);
  const dLat = marginM / 111_320;
  const dLon = dLat / Math.cos((((minY + maxY) / 2) * Math.PI) / 180);
  const bbox = [minX - dLon, minY - dLat, maxX + dLon, maxY + dLat].map((v) => v.toFixed(4)).join(",");
  try {
    const timeout = AbortSignal.timeout(7000);
    const both = signal && typeof AbortSignal.any === "function" ? AbortSignal.any([signal, timeout]) : timeout;
    const res = await fetch(`/api/traffic?bbox=${bbox}`, { signal: both });
    if (!res.ok) return null;
    const j = (await res.json()) as { covered?: boolean; events?: TrafficEvent[]; updatedAt?: number };
    if (!j.covered) return null;
    return { events: j.events ?? [], updatedAt: j.updatedAt ?? Date.now() };
  } catch (e) {
    if ((e as Error).name === "AbortError" && signal?.aborted) throw e;
    return null;
  }
}

/** Snelheid in een file (m/s): stilstaand/schuivend en langzaam rijdend. */
const JAM_SPEED = { jam: 12 / 3.6, slow: 35 / 3.6 } as const;

/**
 * Welke meldingen liggen op deze route, in dezelfde rijrichting?
 * Files hebben een traject: dat moet grotendeels over de route lopen en dezelfde kant op gaan,
 * anders is het de file aan de overkant van de vangrail.
 */
export function hitsOnRoute(events: TrafficEvent[], route: RouteResult): TrafficHit[] {
  const line = route.geometry.coordinates;
  if (line.length < 2 || !events.length) return [];
  const acc = cumulative(line);
  const total = acc[acc.length - 1] || 1;
  const avgSpeed = route.distance / Math.max(route.duration, 1);
  const [[minX, minY], [maxX, maxY]] = bounds(line);
  const pad = 0.01;
  const near = (p: LngLat) => p[0] > minX - pad && p[0] < maxX + pad && p[1] > minY - pad && p[1] < maxY + pad;

  const hits: TrafficHit[] = [];
  for (const e of events) {
    if (!near(e.point) && !e.line?.some(near)) continue;

    if (e.line && e.line.length >= 2) {
      // Het traject van de melding in stapjes van ~100 m, elk stapje met zijn eigen richting.
      const samples = densify(e.line, 100, 80);
      let matched = 0;
      let sameDir = 0;
      let a0 = Infinity;
      let a1 = -Infinity;
      for (const sm of samples) {
        const n = nearestOnLine(line, acc, sm.p);
        if (n.distance > 40) continue;
        matched++;
        const rb = bearing(line[n.index], line[Math.min(line.length - 1, n.index + 1)]);
        if (Math.abs(angleDiff(sm.heading, rb)) < 60) {
          sameDir++;
          a0 = Math.min(a0, n.along);
          a1 = Math.max(a1, n.along);
        }
      }
      // Grotendeels op de route, en in dezelfde rijrichting (niet de file aan de overkant).
      if (matched < Math.max(2, samples.length * 0.5) || sameDir < matched * 0.6) continue;
      const length = Math.max(a1 - a0, 50);
      hits.push({ id: e.id, kind: e.kind, road: e.road, along: a0, length, delay: delayFor(e, length, avgSpeed), point: atDistance(line, acc, a0).point });
    } else {
      // Losse melding (ongeval, afsluiting): moet echt op de weg liggen.
      const n = nearestOnLine(line, acc, e.point);
      if (n.distance > 30) continue;
      const length = Math.min(e.length ?? 0, total - n.along);
      hits.push({ id: e.id, kind: e.kind, road: e.road, along: n.along, length, delay: delayFor(e, length, avgSpeed), point: atDistance(line, acc, n.along).point });
    }
  }
  return hits.sort((a, b) => a.along - b.along);
}

/** Punten om de `step` meter langs een lijn, met de rijrichting op dat punt. */
function densify(line: LngLat[], step: number, max: number): { p: LngLat; heading: number }[] {
  const acc = cumulative(line);
  const total = acc[acc.length - 1] || 0;
  const s = Math.max(step, total / max);
  const out: { p: LngLat; heading: number }[] = [];
  for (let d = 0; d <= total; d += s) {
    const at = atDistance(line, acc, d);
    out.push({ p: at.point, heading: at.heading });
  }
  return out.length ? out : [{ p: line[0], heading: bearing(line[0], line[1]) }];
}

/**
 * Het precieze stuk route waar een melding op ligt, om op de routelijn te kleuren.
 * Korte meldingen krijgen minstens ~150 m, zodat je ze op de kaart ziet.
 */
export function hitSegments(route: RouteResult, hits: TrafficHit[]): { id: string; kind: TrafficHit["kind"]; coords: LngLat[] }[] {
  const line = route.geometry.coordinates;
  if (line.length < 2) return [];
  const acc = cumulative(line);
  const total = acc[acc.length - 1] || 0;
  return hits
    .filter((h) => h.kind !== "roadworks" || h.length > 0)
    .map((h) => {
      const from = Math.max(0, Math.min(total, h.along - (h.length < 150 ? 75 : 0)));
      const to = Math.min(total, h.along + Math.max(h.length, 150) - (h.length < 150 ? 75 : 0));
      const coords: LngLat[] = [atDistance(line, acc, from).point];
      for (let i = 0; i < line.length; i++) if (acc[i] > from && acc[i] < to) coords.push(line[i]);
      coords.push(atDistance(line, acc, to).point);
      return { id: h.id, kind: h.kind, coords };
    })
    .filter((x) => x.coords.length >= 2);
}

/** Vertraging: wat de bron zegt, anders een schatting uit de lengte van de file. */
function delayFor(e: TrafficEvent, length: number, normalSpeed: number) {
  if (e.delay) return e.delay;
  if (e.kind === "jam" || e.kind === "slow") {
    const v = Math.max(normalSpeed, 15);
    return Math.max(0, Math.round(length / JAM_SPEED[e.kind] - length / v));
  }
  if (e.kind === "accident") return 120;
  return 0;
}

export const totalDelay = (hits: TrafficHit[], fromAlong = -Infinity) =>
  hits.filter((h) => h.along + h.length >= fromAlong).reduce((n, h) => n + h.delay, 0);

export function trafficInfo(feed: TrafficFeed, fastest: RouteResult, via: RouteResult): TrafficInfo {
  const f = hitsOnRoute(feed.events, fastest);
  const v = via === fastest ? f : hitsOnRoute(feed.events, via);
  return {
    // Op de kaart: wat relevant is, geen honderden wegwerkzaamheden.
    events: feed.events.filter((e) => e.kind !== "roadworks" || f.some((h) => h.id === e.id) || v.some((h) => h.id === e.id)),
    fastest: f,
    via: v,
    fastestDelay: totalDelay(f),
    viaDelay: totalDelay(v),
    updatedAt: feed.updatedAt,
  };
}

/** Belangrijkste melding van een lijst: de grootste file, anders een afsluiting of ongeval. */
export function mainHit(hits: TrafficHit[]): TrafficHit | null {
  const rank = { jam: 0, closure: 1, accident: 2, slow: 3, hazard: 4, roadworks: 5 } as const;
  return [...hits].sort((a, b) => b.delay - a.delay || rank[a.kind] - rank[b.kind])[0] ?? null;
}
