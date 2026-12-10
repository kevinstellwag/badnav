import { NextResponse } from "next/server";
import type { LngLat, RouteResult, RouteStep } from "@/lib/types";

export const dynamic = "force-dynamic";

const OSRM = "https://router.project-osrm.org/route/v1/driving";

interface OsrmStep {
  mode: string;
  name?: string;
  ref?: string;
  rotary_name?: string;
  distance: number;
  duration: number;
  maneuver: { type: string; modifier?: string; exit?: number; location: LngLat; bearing_after?: number };
  intersections?: { lanes?: { indications: string[]; valid: boolean }[]; classes?: string[] }[];
}
interface OsrmResponse {
  code: string;
  message?: string;
  routes?: {
    geometry: { type: "LineString"; coordinates: LngLat[] };
    duration: number;
    distance: number;
    legs: { steps: OsrmStep[]; annotation?: { nodes?: number[] } }[];
  }[];
  waypoints?: { location: LngLat }[];
}

/* Kleine cache per serverinstantie: dezelfde route (bijv. bij schudden of herberekenen) niet dubbel opvragen. */
const cache = new Map<string, { at: number; data: RouteResult }>();
const CACHE_MS = 1000 * 60 * 10;
function cacheGet(key: string) {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.data;
  return null;
}
function cacheSet(key: string, data: RouteResult) {
  cache.set(key, { at: Date.now(), data });
  if (cache.size > 300) cache.delete(cache.keys().next().value as string);
}

async function callOsrm(coords: string, exclude: string[], withNodes: boolean, bearing: number | null): Promise<OsrmResponse> {
  const params = new URLSearchParams({
    overview: "full",
    geometries: "geojson",
    steps: "true",
    continue_straight: "true",
  });
  // OSM-node-ID's per punt: daarmee zoekt /api/maxspeed later de maximumsnelheden op.
  // (De publieke OSRM-server kent geen `annotations=maxspeed`.)
  if (withNodes) params.set("annotations", "nodes");
  if (exclude.length) params.set("exclude", exclude.join(","));
  if (bearing != null) {
    // Alleen voor het startpunt: rijrichting ±45°, zodat herberekenen je niet laat omkeren.
    const n = coords.split(";").length;
    params.set("bearings", [`${bearing},45`, ...Array(n - 1).fill("")].join(";"));
  }
  const res = await fetch(`${OSRM}/${coords}?${params}`, {
    headers: { "User-Agent": "ViaVia/1.0" },
    signal: AbortSignal.timeout(12000),
  });
  return (await res.json().catch(() => ({ code: "Error", message: `HTTP ${res.status}` }))) as OsrmResponse;
}

function sq(a: LngLat, b: LngLat) {
  const dx = (a[0] - b[0]) * Math.cos((a[1] * Math.PI) / 180);
  const dy = a[1] - b[1];
  return dx * dx + dy * dy;
}

function summarize(data: OsrmResponse, exclude: string[]): RouteResult {
  const r = data.routes![0];
  const coords = r.geometry.coordinates;

  let roundabouts = 0;
  let ferries = 0;
  let motorway = 0;
  let inFerry = false;
  const steps: RouteStep[] = [];
  let cursor = 0;

  r.legs.forEach((leg, legIdx) => {
    for (const s of leg.steps) {
      const t = s.maneuver.type;
      if (t === "roundabout" || t === "rotary" || t === "roundabout turn") roundabouts++;
      if (s.intersections?.some((x) => x.classes?.includes("motorway"))) motorway += s.distance;
      if (s.mode === "ferry") {
        if (!inFerry) ferries++;
        inFerry = true;
      } else inFerry = false;

      // Zoek de manoeuvre vooruit in de geometrie (stappen liggen op de lijn).
      let best = cursor;
      let bestD = Infinity;
      for (let i = cursor; i < coords.length; i++) {
        const d = sq(coords[i], s.maneuver.location);
        if (d < bestD) {
          bestD = d;
          best = i;
        }
        if (d < 1e-12) break;
        if (i - cursor > 4000) break;
      }
      cursor = best;
      steps.push({
        type: t,
        modifier: s.maneuver.modifier,
        exit: s.maneuver.exit,
        name: s.rotary_name || s.name || "",
        ref: s.ref || undefined,
        mode: s.mode,
        distance: s.distance,
        duration: s.duration,
        location: s.maneuver.location,
        geomIndex: best,
        leg: legIdx,
        lanes: s.intersections?.[0]?.lanes?.length ? s.intersections[0].lanes : undefined,
        bearingAfter: s.maneuver.bearing_after,
      });
    }
  });

  // Node-ID's per coördinaat; legs delen hun begin-/eindpunt, dus dat niet dubbel tellen.
  const nodes: number[] = [];
  r.legs.forEach((leg, i) => {
    const n = leg.annotation?.nodes ?? [];
    nodes.push(...(i > 0 && nodes.length && n[0] === nodes[nodes.length - 1] ? n.slice(1) : n));
  });
  // Kleine verschillen (bij legovergangen) gelijktrekken; grote = niet bruikbaar.
  const aligned = nodes.length > 0 && Math.abs(nodes.length - coords.length) <= r.legs.length;
  if (aligned) {
    while (nodes.length < coords.length) nodes.push(nodes[nodes.length - 1]);
    nodes.length = coords.length;
  }
  // Maximumsnelheden worden pas bij het navigeren ingevuld (via /api/maxspeed).
  const maxspeeds: (number | null)[] = Array(Math.max(0, coords.length - 1)).fill(null);

  return {
    geometry: r.geometry,
    duration: r.duration,
    distance: r.distance,
    roundabouts,
    ferries,
    snapped: (data.waypoints ?? []).map((w) => w.location),
    excluded: exclude,
    steps,
    maxspeeds,
    nodes: aligned ? nodes : undefined,
    motorway: Math.round(motorway),
  };
}

/**
 * GET /api/route?coords=lng,lat;lng,lat;...&exclude=motorway,toll
 * Niet elke combinatie van excludes wordt door de publieke OSRM-server ondersteund,
 * dus we bouwen het stap voor stap af.
 */
export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const raw = searchParams.get("coords") ?? "";
  if (!/^-?\d+(\.\d+)?,-?\d+(\.\d+)?(;-?\d+(\.\d+)?,-?\d+(\.\d+)?)+$/.test(raw)) {
    return NextResponse.json({ error: "Invalid coordinates" }, { status: 400 });
  }
  if (raw.split(";").length > 25) {
    return NextResponse.json({ error: "Too many stops" }, { status: 400 });
  }
  // Afronden op ~1 m zodat bijna-gelijke verzoeken uit de cache komen.
  const coords = raw
    .split(";")
    .map((p) => p.split(",").map((n) => Number(n).toFixed(5)).join(","))
    .join(";");
  const wanted = (searchParams.get("exclude") ?? "")
    .split(",")
    .filter((x) => x === "motorway" || x === "toll");

  const rawBearing = Number(searchParams.get("bearing"));
  let bearing: number | null = Number.isFinite(rawBearing) && searchParams.has("bearing") ? Math.round(((rawBearing % 360) + 360) % 360) : null;
  const key = `${coords}|${wanted.join(",")}|${bearing ?? ""}`;
  const hit = cacheGet(key);
  if (hit) return NextResponse.json(hit, { headers: { "Cache-Control": "public, s-maxage=600", "X-Cache": "hit" } });

  const attempts: string[][] = [wanted];
  if (wanted.length > 1) attempts.push(["motorway"], ["toll"]);
  if (wanted.length) attempts.push([]);

  let lastError = "No route found";
  let withNodes = true;
  for (let a = 0; a < attempts.length; a++) {
    const exclude = attempts[a];
    try {
      const data = await callOsrm(coords, exclude, withNodes, bearing);
      if (data.code === "InvalidQuery" && withNodes) {
        // Server snapt de annotations niet: zonder opnieuw proberen.
        withNodes = false;
        a--;
        continue;
      }
      if (bearing != null && (data.code === "NoSegment" || data.code === "NoRoute")) {
        // Geen weg in die richting gevonden: zonder richting opnieuw.
        bearing = null;
        a--;
        continue;
      }
      if (data.code !== "Ok" || !data.routes?.length) {
        lastError = data.message ?? data.code;
        if (data.code === "NoRoute" && exclude.length === 0) break;
        continue;
      }
      const result = summarize(data, exclude);
      cacheSet(key, result);
      return NextResponse.json(result, { headers: { "Cache-Control": "public, s-maxage=600" } });
    } catch (e) {
      lastError = e instanceof Error ? e.message : "OSRM unreachable";
    }
  }
  return NextResponse.json({ error: lastError }, { status: 502 });
}
