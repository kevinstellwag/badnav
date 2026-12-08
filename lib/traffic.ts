import { angleDiff, bearing, bounds, cumulative, nearestOnLine } from "./geo";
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
      // Tot 12 punten langs het traject controleren.
      const step = Math.max(1, Math.floor(e.line.length / 12));
      const samples = e.line.filter((_, i) => i % step === 0 || i === e.line!.length - 1);
      const matched = samples
        .map((p) => nearestOnLine(line, acc, p))
        .filter((n) => n.distance < 45);
      if (matched.length < Math.max(2, samples.length * 0.5)) continue;
      // Richting: traject van de melding tegenover de route op die plek.
      const evBearing = bearing(e.line[0], e.line[e.line.length - 1]);
      const a0 = Math.min(...matched.map((m) => m.along));
      const a1 = Math.max(...matched.map((m) => m.along));
      if (a1 - a0 > 30) {
        const rFrom = line[matched.find((m) => m.along === a0)!.index];
        const rTo = line[Math.min(line.length - 1, matched.find((m) => m.along === a1)!.index + 1)];
        if (Math.abs(angleDiff(evBearing, bearing(rFrom, rTo))) > 70) continue;
      }
      const length = Math.max(a1 - a0, Math.min(e.length ?? 0, total - a0));
      hits.push({ id: e.id, kind: e.kind, road: e.road, along: a0, length, delay: delayFor(e, length, avgSpeed), point: e.line[0] });
    } else {
      // Losse melding (ongeval, afsluiting): moet echt op de weg liggen.
      const n = nearestOnLine(line, acc, e.point);
      if (n.distance > 30) continue;
      const length = e.length ?? 0;
      hits.push({ id: e.id, kind: e.kind, road: e.road, along: n.along, length, delay: delayFor(e, length, avgSpeed), point: e.point });
    }
  }
  return hits.sort((a, b) => a.along - b.along);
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
