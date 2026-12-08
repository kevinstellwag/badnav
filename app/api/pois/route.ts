import { NextResponse } from "next/server";
import type { LngLat, Poi, RouteContext } from "@/lib/types";
import { haversine } from "@/lib/geo";

export const dynamic = "force-dynamic";
export const maxDuration = 40;

const MIRRORS = [
  "https://overpass-api.de/api/interpreter",
  "https://overpass.kumi.systems/api/interpreter",
  "https://overpass.private.coffee/api/interpreter",
];

/** Straatnamen waar je even om moet grinniken. Alleen aan het begin van een woord. */
const FUNNY_NL =
  "kont|drol|pis|snot|poep|doolhof|omweg|kronkel|slinger|modder|ellende|ezel|kikker|nergens|niemandsland|uithoek|duivel|spook|heks|kabouter|kaas|worst|pannenkoek|pudding|soep|varken|zwijn|geit|koekoek|knol|prut|blubber|knobbel|kwak|klets|sukkel|dwaal|jammer|luilekker|zeur|krom|bocht|rommel";
const FUNNY_EN =
  "bottom|crook|dead ?man|nowhere|lonely|wrong ?way|pointless|dismal|gloomy|muddy|boring|ugly|useless|puddle|hogback|turkey ?trot|goat|frog|pudding|cabbage|gravy|crumpet|giggle|hag|ogre|bogey|crank|loop|zigzag|wiggle|squiggle|frying ?pan";

const CAR_ROAD = "^(primary|secondary|tertiary|unclassified|residential|living_street)$";
const NOT_PRIVATE = `["access"!~"^(private|no|customers|permit|delivery)$"]["motor_vehicle"!~"^(no|private)$"]["motorcar"!~"^(no|private)$"]`;

type Kind = "ferry" | "view" | "water" | "nature" | "scenic" | "roundabout" | "street" | "narrow" | "bumps" | "prank";

interface Body {
  line: LngLat[];
  radius: number;
  kinds: Kind[];
  /** Ook omgevingsdata ophalen (water, natuur, industrie, woonwijk) om schoonheid te scoren. */
  context?: boolean;
}

interface OsmElement {
  type: "node" | "way" | "relation";
  id: number;
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
  geometry?: { lat: number; lon: number }[];
  tags?: Record<string, string>;
}

const cache = new Map<string, { at: number; pois: Poi[] }>();
const ctxCache = new Map<string, { at: number; context: RouteContext }>();
const CACHE_MS = 1000 * 60 * 30;

function buildQuery({ line, radius, kinds }: Body): string {
  const r = Math.round(radius);
  const poly = line.map(([lng, lat]) => `${lat.toFixed(4)},${lng.toFixed(4)}`).join(",");
  const around = `(around:${r},${poly})`;
  const near = `(around:${Math.round(Math.min(r, 6000))},${poly})`;
  const close = `(around:${Math.round(Math.min(r, 2500))},${poly})`;
  const q: string[] = ["[out:json][timeout:14];"];

  if (kinds.includes("ferry")) {
    q.push(
      `(way["route"="ferry"]["motorcar"="yes"]${around};way["route"="ferry"]["motor_vehicle"="yes"]${around};);out geom qt 20;`,
    );
  }
  if (kinds.includes("view")) {
    q.push(`(node["tourism"="viewpoint"]${around};node["natural"="peak"]["name"]${around};);out qt 60;`);
  }
  if (kinds.includes("water")) {
    // Benoemde meren en rivieren: "langs de Reeuwijkse Plassen".
    q.push(`nwr["natural"="water"]["water"~"^(lake|reservoir|pond|river|oxbow)$"]["name"]${around};out center qt 40;`);
    q.push(`way["waterway"~"^(river|canal)$"]["name"]${around};out center qt 60;`);
  }
  if (kinds.includes("nature")) {
    q.push(
      `(nwr["leisure"="nature_reserve"]["name"]${around};nwr["boundary"="protected_area"]["name"]${around};` +
        `nwr["landuse"="forest"]["name"]${around};nwr["natural"="wood"]["name"]${around};nwr["natural"="heath"]["name"]${around};);out center qt 80;`,
    );
  }
  if (kinds.includes("scenic")) {
    // Wegen die in OSM als mooi gemarkeerd zijn.
    q.push(`way["highway"~"${CAR_ROAD}"]["scenic"="yes"]${NOT_PRIVATE}${around};out center qt 60;`);
  }
  if (kinds.includes("roundabout")) {
    q.push(`way["junction"~"^(roundabout|circular)$"]["highway"]${near};out center qt 150;`);
  }
  if (kinds.includes("street")) {
    q.push(
      `way["highway"~"${CAR_ROAD}"]["name"~"(^|[ -])(${FUNNY_NL}|${FUNNY_EN})",i]${NOT_PRIVATE}["noexit"!="yes"]${around};out center qt 60;`,
    );
  }
  if (kinds.includes("narrow")) {
    // Smalle, openbare buitenwegen. Geen woonstraten (kans op doodlopend) en nooit fietspaden.
    q.push(
      `(way["highway"~"^(unclassified|tertiary)$"]["lanes"="1"]${NOT_PRIVATE}["noexit"!="yes"]${around};` +
        `way["highway"~"^(unclassified|tertiary)$"]["width"~"^([1-3]([.,][0-9]+)?|4)( m)?$"]${NOT_PRIVATE}["noexit"!="yes"]${around};);out center qt 50;`,
    );
  }
  if (kinds.includes("bumps")) {
    q.push(`node["traffic_calming"~"^(bump|hump|table)$"]${near};out qt 250;`);
  }
  if (kinds.includes("prank")) {
    // Bovengrondse, openbare parkeerplaats dicht bij de route: rij erin, rij eruit.
    q.push(
      `nwr["amenity"="parking"]["access"!~"^(private|no|customers|permit)$"]["parking"!~"^(underground|multi-storey|rooftop|garage_boxes|carports)$"]["fee"!="yes"]${close};out center qt 30;`,
    );
  }
  return q.join("\n");
}

/**
 * Omgevingsdata: waar is water, natuur, industrie en woonwijk? Alleen middelpunten,
 * genoeg om stops en routestukken een schoonheidsscore te geven.
 */
function buildContextQuery({ line, radius }: Body): string {
  const r = Math.round(Math.min(radius + 500, 9000));
  const poly = line.map(([lng, lat]) => `${lat.toFixed(4)},${lng.toFixed(4)}`).join(",");
  const around = `(around:${r},${poly})`;
  return [
    "[out:json][timeout:20];",
    `(way["waterway"~"^(river|canal|stream)$"]${around};nwr["natural"="water"]${around};);out center qt 450;`,
    `(nwr["leisure"="nature_reserve"]${around};nwr["boundary"="protected_area"]${around};way["landuse"="forest"]${around};way["natural"~"^(wood|heath|wetland)$"]${around};);out center qt 450;`,
    `nwr["landuse"~"^(industrial|commercial|retail)$"]${around};out center qt 250;`,
    `way["landuse"="residential"]${around};out center qt 350;`,
  ].join("\n");
}

function normalizeContext(elements: OsmElement[]): RouteContext {
  const ctx: RouteContext = { water: [], nature: [], industrial: [], residential: [], named: [] };
  const seen = new Set<string>();
  for (const el of elements) {
    const t = el.tags ?? {};
    const c: LngLat | null = el.lat != null && el.lon != null ? [el.lon, el.lat] : el.center ? [el.center.lon, el.center.lat] : null;
    if (!c) continue;
    const p: LngLat = [Math.round(c[0] * 1e5) / 1e5, Math.round(c[1] * 1e5) / 1e5];
    let kind: "water" | "nature" | null = null;
    if (t.waterway || t.natural === "water") {
      ctx.water.push(p);
      kind = "water";
    } else if (
      t.leisure === "nature_reserve" || t.boundary === "protected_area" || t.landuse === "forest" ||
      t.natural === "wood" || t.natural === "heath" || t.natural === "wetland"
    ) {
      ctx.nature.push(p);
      kind = "nature";
    } else if (t.landuse === "industrial" || t.landuse === "commercial" || t.landuse === "retail") {
      ctx.industrial.push(p);
    } else if (t.landuse === "residential") {
      ctx.residential.push(p);
    }
    if (kind && t.name && !seen.has(t.name)) {
      seen.add(t.name);
      ctx.named.push({ name: t.name, kind, coord: p });
    }
  }
  ctx.named = ctx.named.slice(0, 200);
  return ctx;
}

async function runOverpass(query: string): Promise<OsmElement[]> {
  let lastErr: unknown;
  const budgets = [10000, 6000, 5000];
  for (let i = 0; i < MIRRORS.length; i++) {
    try {
      const res = await fetch(MIRRORS[i], {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded", "User-Agent": "ViaVia/0.3" },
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
  throw lastErr instanceof Error ? lastErr : new Error("Overpass unreachable");
}

/** Clusters vinden: plekken waar veel van iets dicht bij elkaar ligt. */
function clusters(points: LngLat[], radius: number, spacing: number, max: number) {
  const scored = points.map((c) => ({ c, n: points.filter((o) => haversine(c, o) < radius).length }));
  scored.sort((a, b) => b.n - a.n);
  const picked: { c: LngLat; n: number }[] = [];
  for (const s of scored) {
    if (picked.every((p) => haversine(p.c, s.c) > spacing)) picked.push(s);
    if (picked.length >= max) break;
  }
  return picked;
}

function normalize(elements: OsmElement[]): Poi[] {
  const pois: Poi[] = [];
  const roundabouts: LngLat[] = [];
  const bumps: LngLat[] = [];
  const seenStreet = new Set<string>();
  const pos = (el: OsmElement): LngLat | null =>
    el.lat != null && el.lon != null ? [el.lon, el.lat] : el.center ? [el.center.lon, el.center.lat] : null;

  for (const el of elements) {
    const t = el.tags ?? {};
    const c = pos(el);

    if (t.route === "ferry" && el.geometry && el.geometry.length >= 2) {
      const a = el.geometry[0];
      const b = el.geometry[el.geometry.length - 1];
      pois.push({
        id: `ferry-${el.id}`,
        kind: "ferry",
        name: t.name ?? "",
        fallback: t.name ? undefined : "ferry",
        coord: [a.lon, a.lat],
        ferryEnd: [b.lon, b.lat],
      });
    } else if (!c) {
      continue;
    } else if (t.highway && t.scenic === "yes") {
      pois.push({ id: `scenic-${el.id}`, kind: "scenic", name: t.name ?? t.ref ?? "", fallback: t.name || t.ref ? undefined : "scenic", coord: c, sub: "scenic" });
    } else if ((t.waterway === "river" || t.waterway === "canal" || t.natural === "water") && t.name) {
      const key = `w:${t.name.toLowerCase()}`;
      if (seenStreet.has(key)) continue;
      seenStreet.add(key);
      pois.push({ id: `water-${el.type}-${el.id}`, kind: "water", name: t.name, coord: c, sub: t.waterway ?? t.water ?? "water" });
    } else if (
      t.name &&
      (t.leisure === "nature_reserve" || t.boundary === "protected_area" || t.landuse === "forest" || t.natural === "wood" || t.natural === "heath")
    ) {
      const key = `n:${t.name.toLowerCase()}`;
      if (seenStreet.has(key)) continue;
      seenStreet.add(key);
      pois.push({ id: `nature-${el.type}-${el.id}`, kind: "nature", name: t.name, coord: c, sub: t.leisure ?? t.landuse ?? t.natural ?? "nature" });
    } else if (t.tourism === "viewpoint" || t.natural === "peak") {
      pois.push({
        id: `view-${el.id}`,
        kind: "view",
        name: t.name ?? "",
        fallback: t.name ? undefined : t.natural === "peak" ? "peak" : "view",
        coord: c,
        sub: t.natural === "peak" ? "peak" : "viewpoint",
      });
    } else if (t.junction === "roundabout" || t.junction === "circular") {
      roundabouts.push(c);
    } else if (t.traffic_calming) {
      bumps.push(c);
    } else if (t.amenity === "parking") {
      pois.push({
        id: `park-${el.type}-${el.id}`,
        kind: "prank",
        name: t.name ?? "",
        fallback: t.name ? undefined : "parking",
        coord: c,
      });
    } else if (t.highway && (t.lanes === "1" || t.width)) {
      pois.push({
        id: `narrow-${el.id}`,
        kind: "narrow",
        name: t.name ?? "",
        fallback: t.name ? undefined : "narrow",
        coord: c,
      });
    } else if (t.highway && t.name) {
      const key = t.name.toLowerCase();
      if (seenStreet.has(key)) continue;
      seenStreet.add(key);
      pois.push({ id: `street-${el.id}`, kind: "street", name: t.name, coord: c });
    }
  }

  for (const [i, p] of clusters(roundabouts, 2500, 4000, 12).entries()) {
    pois.push({
      id: `rb-${p.c[0].toFixed(4)}-${p.c[1].toFixed(4)}-${i}`,
      kind: "roundabout",
      name: "",
      fallback: p.n > 1 ? "roundabout" : "roundaboutOne",
      coord: p.c,
      density: p.n,
    });
  }
  for (const [i, p] of clusters(bumps, 600, 2500, 12).entries()) {
    if (p.n < 2) continue; // Eén drempel is geen bestemming.
    pois.push({
      id: `bump-${p.c[0].toFixed(4)}-${p.c[1].toFixed(4)}-${i}`,
      kind: "bumps",
      name: "",
      fallback: "bumps",
      coord: p.c,
      density: p.n,
    });
  }
  return pois;
}

export async function POST(req: Request) {
  let body: Body;
  try {
    body = (await req.json()) as Body;
  } catch {
    return NextResponse.json({ error: "Invalid body" }, { status: 400 });
  }
  const allowed: Kind[] = ["ferry", "view", "water", "nature", "scenic", "roundabout", "street", "narrow", "bumps", "prank"];
  body.kinds = (body.kinds ?? []).filter((k) => allowed.includes(k));
  if (!Array.isArray(body.line) || body.line.length < 2 || body.line.length > 40 || !body.kinds.length) {
    return NextResponse.json({ pois: [], degraded: false });
  }
  body.radius = Math.max(500, Math.min(20000, Number(body.radius) || 3000));

  const query = buildQuery(body);
  const ctxQuery = body.context ? buildContextQuery(body) : null;

  // POI's en omgeving tegelijk ophalen; als de omgeving faalt, gaan we gewoon zonder.
  const poiTask = (async () => {
    const hit = cache.get(query);
    if (hit && Date.now() - hit.at < CACHE_MS) return hit.pois;
    const pois = normalize(await runOverpass(query));
    cache.set(query, { at: Date.now(), pois });
    if (cache.size > 100) cache.delete(cache.keys().next().value as string);
    return pois;
  })();
  const ctxTask = (async () => {
    if (!ctxQuery) return null;
    const hit = ctxCache.get(ctxQuery);
    if (hit && Date.now() - hit.at < CACHE_MS) return hit.context;
    const context = normalizeContext(await runOverpass(ctxQuery));
    ctxCache.set(ctxQuery, { at: Date.now(), context });
    if (ctxCache.size > 60) ctxCache.delete(ctxCache.keys().next().value as string);
    return context;
  })();

  const [poiRes, ctxRes] = await Promise.allSettled([poiTask, ctxTask]);
  const context = ctxRes.status === "fulfilled" ? ctxRes.value : null;
  if (poiRes.status === "rejected") {
    // Geen paniek: de client kiest dan zelf een binnendoorweg.
    return NextResponse.json({ pois: [], degraded: true, context });
  }
  return NextResponse.json({ pois: poiRes.value, degraded: false, context });
}
