import { NextResponse } from "next/server";
import type { LngLat, Poi } from "@/lib/types";
import { haversine } from "@/lib/geo";

export const dynamic = "force-dynamic";
export const maxDuration = 25;

const MIRRORS = [
  "https://overpass-api.de/api/interpreter",
  "https://overpass.kumi.systems/api/interpreter",
  "https://overpass.private.coffee/api/interpreter",
];

// Woorden waar je als straatnaam even om moet grinniken.
const FUNNY =
  "kont|drol|pis|snot|poep|doolhof|omweg|kronkel|slinger|modder|ellende|ezel|kikker|nergens|niemandsland|uithoek|hemelrijk|duivel|spook|heks|kabouter|kaas|worst|pannenkoek|pudding|soep|varken|zwijn|geit|koekoek|knol|prut|blubber|puist|knobbel|kwak|klets|smul|sukkel|lollig|dwaal|jammer|luilekker|zeur|gezellig|krom|bocht|heksen|muizen|mollen|rommel";

const DRIVABLE = "^(primary|secondary|tertiary|unclassified|residential|living_street)$";

interface Body {
  line: LngLat[];
  radius: number;
  kinds: ("ferry" | "view" | "roundabout")[];
}

interface OsmElement {
  type: "node" | "way";
  id: number;
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
  geometry?: { lat: number; lon: number }[];
  tags?: Record<string, string>;
}

function buildQuery({ line, radius, kinds }: Body): string {
  const r = Math.round(radius);
  const poly = line.map(([lng, lat]) => `${lat.toFixed(5)},${lng.toFixed(5)}`).join(",");
  const around = `(around:${r},${poly})`;
  const parts: string[] = ["[out:json][timeout:12];"];
  if (kinds.includes("ferry")) {
    parts.push(
      `(way["route"="ferry"]["motorcar"="yes"]${around};way["route"="ferry"]["motor_vehicle"="yes"]${around};);out geom qt 20;`,
    );
  }
  if (kinds.includes("view")) {
    parts.push(`(node["tourism"="viewpoint"]${around};node["natural"="peak"]["name"]${around};);out qt 60;`);
  }
  if (kinds.includes("roundabout")) {
    // Kleinere straal: rotondes zijn er zat.
    const rr = Math.round(Math.min(r, 6000));
    const aroundSmall = `(around:${rr},${poly})`;
    parts.push(`way["junction"="roundabout"]["highway"]${aroundSmall};out center qt 150;`);
    parts.push(`way["highway"~"${DRIVABLE}"]["name"~"(^|[ -])(${FUNNY})",i]${around};out center qt 60;`);
  }
  return parts.join("\n");
}

async function runOverpass(query: string): Promise<OsmElement[]> {
  let lastErr: unknown;
  // Eerste mirror krijgt wat langer, daarna snel door.
  const budgets = [9000, 6000, 5000];
  for (let i = 0; i < MIRRORS.length; i++) {
    try {
      const res = await fetch(MIRRORS[i], {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          "User-Agent": "DeSlechtsteRoute/0.1",
        },
        body: "data=" + encodeURIComponent(query),
        signal: AbortSignal.timeout(budgets[i]),
      });
      if (!res.ok) throw new Error(`Overpass ${res.status}`);
      const json = (await res.json()) as { elements?: OsmElement[] };
      return json.elements ?? [];
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error("Overpass onbereikbaar");
}

function normalize(elements: OsmElement[]): Poi[] {
  const pois: Poi[] = [];
  const roundabouts: LngLat[] = [];
  const seenStreet = new Set<string>();

  for (const el of elements) {
    const t = el.tags ?? {};
    if (t.route === "ferry" && el.geometry && el.geometry.length >= 2) {
      const a = el.geometry[0];
      const b = el.geometry[el.geometry.length - 1];
      pois.push({
        id: `ferry-${el.id}`,
        kind: "ferry",
        name: t.name ?? "Naamloos pontje",
        coord: [a.lon, a.lat],
        ferryEnd: [b.lon, b.lat],
      });
    } else if (t.tourism === "viewpoint" || t.natural === "peak") {
      if (el.lat == null || el.lon == null) continue;
      pois.push({
        id: `view-${el.id}`,
        kind: "view",
        name: t.name ?? (t.natural === "peak" ? "Een heuvel (echt waar)" : "Naamloos uitzichtpunt"),
        coord: [el.lon, el.lat],
      });
    } else if (t.junction === "roundabout" && el.center) {
      roundabouts.push([el.center.lon, el.center.lat]);
    } else if (t.highway && t.name && el.center) {
      const key = t.name.toLowerCase();
      if (seenStreet.has(key)) continue;
      seenStreet.add(key);
      pois.push({ id: `street-${el.id}`, kind: "street", name: t.name, coord: [el.center.lon, el.center.lat] });
    }
  }

  // Rotondes: kies de plekken waar ze het dichtst op elkaar zitten.
  if (roundabouts.length) {
    const scored = roundabouts.map((c) => ({
      c,
      n: roundabouts.filter((o) => haversine(c, o) < 2500).length,
    }));
    scored.sort((a, b) => b.n - a.n);
    const picked: { c: LngLat; n: number }[] = [];
    for (const s of scored) {
      if (picked.every((p) => haversine(p.c, s.c) > 4000)) picked.push(s);
      if (picked.length >= 12) break;
    }
    picked.forEach((p, i) =>
      pois.push({
        id: `rb-${p.c[0].toFixed(4)}-${p.c[1].toFixed(4)}-${i}`,
        kind: "roundabout",
        name: p.n > 1 ? `Rotondecluster (${p.n} stuks)` : "Eenzame rotonde",
        coord: p.c,
        density: p.n,
      }),
    );
  }
  return pois;
}

export async function POST(req: Request) {
  let body: Body;
  try {
    body = (await req.json()) as Body;
  } catch {
    return NextResponse.json({ error: "Ongeldige body" }, { status: 400 });
  }
  if (!Array.isArray(body.line) || body.line.length < 2 || body.line.length > 40 || !body.kinds?.length) {
    return NextResponse.json({ pois: [], degraded: false });
  }
  body.radius = Math.max(500, Math.min(20000, Number(body.radius) || 3000));

  try {
    const elements = await runOverpass(buildQuery(body));
    return NextResponse.json({ pois: normalize(elements), degraded: false });
  } catch {
    // Geen paniek: de client verzint dan zelf een omweg.
    return NextResponse.json({ pois: [], degraded: true });
  }
}
