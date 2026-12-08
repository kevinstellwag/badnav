import { NextResponse } from "next/server";
import type { LngLat, RouteResult } from "@/lib/types";

export const dynamic = "force-dynamic";

const OSRM = "https://router.project-osrm.org/route/v1/driving";

interface OsrmStep {
  mode: string;
  maneuver: { type: string };
}
interface OsrmResponse {
  code: string;
  message?: string;
  routes?: {
    geometry: { type: "LineString"; coordinates: LngLat[] };
    duration: number;
    distance: number;
    legs: { steps: OsrmStep[] }[];
  }[];
  waypoints?: { location: LngLat }[];
}

async function callOsrm(coords: string, exclude: string[]): Promise<OsrmResponse> {
  const params = new URLSearchParams({
    overview: "full",
    geometries: "geojson",
    steps: "true",
    continue_straight: "true",
  });
  if (exclude.length) params.set("exclude", exclude.join(","));
  const res = await fetch(`${OSRM}/${coords}?${params}`, {
    headers: { "User-Agent": "DeSlechtsteRoute/0.1" },
    signal: AbortSignal.timeout(12000),
  });
  const json = (await res.json().catch(() => ({ code: "Error", message: `HTTP ${res.status}` }))) as OsrmResponse;
  return json;
}

/**
 * GET /api/route?coords=lng,lat;lng,lat;...&exclude=motorway,toll
 * Niet elke combinatie van excludes wordt door de publieke OSRM-server ondersteund,
 * dus we proberen het netjes stap voor stap af te bouwen.
 */
export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const coords = searchParams.get("coords") ?? "";
  if (!/^-?\d+(\.\d+)?,-?\d+(\.\d+)?(;-?\d+(\.\d+)?,-?\d+(\.\d+)?)+$/.test(coords)) {
    return NextResponse.json({ error: "Ongeldige coördinaten" }, { status: 400 });
  }
  if (coords.split(";").length > 12) {
    return NextResponse.json({ error: "Te veel tussenstops, zelfs voor ons" }, { status: 400 });
  }
  const wanted = (searchParams.get("exclude") ?? "")
    .split(",")
    .filter((x) => x === "motorway" || x === "toll");

  const attempts: string[][] = [wanted];
  if (wanted.length > 1) attempts.push(["motorway"], ["toll"]);
  if (wanted.length) attempts.push([]);

  let lastError = "Geen route gevonden";
  for (const exclude of attempts) {
    try {
      const data = await callOsrm(coords, exclude);
      if (data.code !== "Ok" || !data.routes?.length) {
        lastError = data.message ?? data.code;
        // Geen route = geen zin om zonder excludes opnieuw te proberen, behalve bij exclude-fouten.
        if (data.code === "NoRoute" && exclude.length === 0) break;
        continue;
      }
      const r = data.routes[0];
      let roundabouts = 0;
      let ferries = 0;
      let inFerry = false;
      for (const leg of r.legs) {
        for (const s of leg.steps) {
          const t = s.maneuver.type;
          if (t === "roundabout" || t === "rotary" || t === "roundabout turn") roundabouts++;
          if (s.mode === "ferry") {
            if (!inFerry) ferries++;
            inFerry = true;
          } else inFerry = false;
        }
      }
      const result: RouteResult = {
        geometry: r.geometry,
        duration: r.duration,
        distance: r.distance,
        roundabouts,
        ferries,
        snapped: (data.waypoints ?? []).map((w) => w.location),
        excluded: exclude,
      };
      return NextResponse.json(result, {
        headers: { "Cache-Control": "public, s-maxage=600" },
      });
    } catch (e) {
      lastError = e instanceof Error ? e.message : "OSRM onbereikbaar";
    }
  }
  return NextResponse.json({ error: lastError }, { status: 502 });
}
