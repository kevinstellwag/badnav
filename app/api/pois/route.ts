import { NextResponse } from "next/server";
import type { LngLat, Poi, RouteContext, StopDetails } from "@/lib/types";

export const dynamic = "force-dynamic";
export const maxDuration = 40;

const MIRRORS = [
  "https://overpass-api.de/api/interpreter",
  "https://overpass.kumi.systems/api/interpreter",
  "https://overpass.private.coffee/api/interpreter",
];

const CAR_ROAD = "^(primary|secondary|tertiary|unclassified|residential|living_street)$";
const RURAL_ROAD = "^(secondary|tertiary|unclassified)$";
const NOT_PRIVATE = `["access"!~"^(private|no|customers|permit|delivery)$"]["motor_vehicle"!~"^(no|private)$"]["motorcar"!~"^(no|private)$"]`;
/** Wegnamen die bijna altijd langs water of door groen gaan (NL, EN, DE, FR). */
const WATERSIDE = "dijk|kade|oever|waterkant|dyke|embankment|riverside|lakeside|shore|ufer|deich|seestra|quai|digue";
const WOODLAND = "bos|heide|duin|woud|wald|forest|wood|heath|forêt|bois";

type Kind = "view" | "cafe" | "restaurant" | "ferry" | "sight" | "scenic" | "narrow";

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
  // Koffie en eten: dicht bij de route, anders wordt de stop een uitje op zich.
  const close = `(around:${Math.round(Math.min(r, 2500))},${poly})`;
  const q: string[] = ["[out:json][timeout:15];"];

  if (kinds.includes("ferry")) {
    q.push(
      `(way["route"="ferry"]["motorcar"="yes"]${around};way["route"="ferry"]["motor_vehicle"="yes"]${around};);out geom qt 20;`,
    );
  }
  if (kinds.includes("view")) {
    q.push(`(node["tourism"="viewpoint"]${around};node["natural"="peak"]["name"]${around};);out qt 80;`);
  }
  if (kinds.includes("cafe")) {
    q.push(`(nwr["amenity"~"^(cafe|ice_cream)$"]["name"]${close};);out center qt 160;`);
  }
  if (kinds.includes("restaurant")) {
    q.push(`nwr["amenity"="restaurant"]["name"]${close};out center qt 200;`);
  }
  if (kinds.includes("sight")) {
    q.push(
      `(nwr["historic"~"^(castle|fort|manor|ruins|city_gate|monument|windmill|watermill)$"]["name"]${around};` +
        `nwr["man_made"~"^(windmill|watermill|lighthouse)$"]["name"]${around};` +
        `nwr["tourism"~"^(attraction|museum)$"]["name"]${around};);out center qt 160;`,
    );
  }
  if (kinds.includes("scenic")) {
    // Wegen die in OSM als mooi gemarkeerd zijn, en wegen langs water of door bos.
    q.push(`way["highway"~"${CAR_ROAD}"]["scenic"="yes"]${NOT_PRIVATE}${around};out geom qt 60;`);
    q.push(
      `way["highway"~"${RURAL_ROAD}"]["name"~"(${WATERSIDE}|${WOODLAND})",i]${NOT_PRIVATE}["noexit"!="yes"]${around};out geom qt 90;`,
    );
  }
  if (kinds.includes("narrow")) {
    // Smalle, openbare buitenwegen. Geen woonstraten (kans op doodlopend) en nooit fietspaden.
    q.push(
      `(way["highway"~"^(unclassified|tertiary)$"]["lanes"="1"]${NOT_PRIVATE}["noexit"!="yes"]${around};` +
        `way["highway"~"^(unclassified|tertiary)$"]["width"~"^([1-3]([.,][0-9]+)?|4)( m)?$"]${NOT_PRIVATE}["noexit"!="yes"]${around};);out geom qt 60;`,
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
    "[out:json][timeout:22];",
    // Water en bos als lijnen (de oevers en randen), zodat "langs de rivier" ook echt klopt.
    `(way["waterway"~"^(river|canal)$"]${around};way["natural"="water"]${around};);out geom qt 260;`,
    `(way["waterway"="stream"]${around};relation["natural"="water"]${around};);out center qt 200;`,
    `(way["landuse"="forest"]${around};way["natural"~"^(wood|heath|wetland)$"]${around};);out geom qt 220;`,
    `(nwr["leisure"="nature_reserve"]${around};nwr["boundary"="protected_area"]${around};relation["landuse"="forest"]${around};relation["natural"="wood"]${around};);out center qt 200;`,
    `nwr["landuse"~"^(industrial|commercial|retail)$"]${around};out center qt 250;`,
    `way["landuse"="residential"]${around};out center qt 350;`,
  ].join("\n");
}

/** Punten om de ~200 m langs een lijn (oever, bosrand). */
function sampleLine(geom: { lat: number; lon: number }[], every = 200): LngLat[] {
  const out: LngLat[] = [];
  let acc = every;
  for (let i = 0; i < geom.length; i++) {
    const c: LngLat = [geom[i].lon, geom[i].lat];
    if (i > 0) {
      const p = geom[i - 1];
      const dx = (c[0] - p.lon) * Math.cos((c[1] * Math.PI) / 180) * 111320;
      const dy = (c[1] - p.lat) * 111320;
      acc += Math.hypot(dx, dy);
    }
    if (acc >= every || i === geom.length - 1) {
      out.push(c);
      acc = 0;
    }
  }
  return out;
}

function normalizeContext(elements: OsmElement[]): RouteContext {
  const ctx: RouteContext = { water: [], nature: [], industrial: [], residential: [], named: [] };
  const perName = new Map<string, number>();
  const r5 = (c: LngLat): LngLat => [Math.round(c[0] * 1e5) / 1e5, Math.round(c[1] * 1e5) / 1e5];
  for (const el of elements) {
    const t = el.tags ?? {};
    const center: LngLat | null = el.lat != null && el.lon != null ? [el.lon, el.lat] : el.center ? [el.center.lon, el.center.lat] : null;
    const pts: LngLat[] = el.geometry?.length ? sampleLine(el.geometry) : center ? [center] : [];
    if (!pts.length) continue;
    let kind: "water" | "nature" | null = null;
    let target: LngLat[] | null = null;
    if (t.waterway || t.natural === "water") {
      kind = "water";
      target = ctx.water;
    } else if (
      t.leisure === "nature_reserve" || t.boundary === "protected_area" || t.landuse === "forest" ||
      t.natural === "wood" || t.natural === "heath" || t.natural === "wetland"
    ) {
      kind = "nature";
      target = ctx.nature;
    } else if (t.landuse === "industrial" || t.landuse === "commercial" || t.landuse === "retail") {
      target = ctx.industrial;
    } else if (t.landuse === "residential") {
      target = ctx.residential;
    }
    if (!target) continue;
    for (const p of pts) target.push(r5(p));
    // Namen voor het verhaal ("langs de Lek"): een paar punten per naam.
    if (kind && t.name && !/^(sloot|vijver|pond|ditch|drain)$/i.test(t.name)) {
      const have = perName.get(t.name) ?? 0;
      const take = pts.filter((_, i) => i % Math.max(1, Math.ceil(pts.length / 12)) === 0).slice(0, Math.max(0, 40 - have));
      for (const p of take) ctx.named.push({ name: t.name, kind, coord: r5(p), big: kind === "water" ? t.waterway === "river" || t.water === "lake" || t.water === "river" : t.leisure === "nature_reserve" || t.boundary === "protected_area" });
      perName.set(t.name, have + take.length);
    }
  }
  // Begrenzen: genoeg om te scoren, klein genoeg om te versturen.
  const cap = (a: LngLat[], n: number) => (a.length > n ? a.filter((_, i) => i % Math.ceil(a.length / n) === 0) : a);
  ctx.water = cap(ctx.water, 6000);
  ctx.nature = cap(ctx.nature, 6000);
  ctx.named = ctx.named.slice(0, 2500);
  return ctx;
}

async function runOverpass(query: string): Promise<OsmElement[]> {
  let lastErr: unknown;
  const budgets = [10000, 6000, 5000];
  for (let i = 0; i < MIRRORS.length; i++) {
    try {
      const res = await fetch(MIRRORS[i], {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded", "User-Agent": "ViaVia/1.0" },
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

/** Middelste punt van een weg, en de weg zelf (uitgedund), om er precies overheen te sturen. */
function wayMiddle(geom: { lat: number; lon: number }[]): { coord: LngLat; path: LngLat[] } {
  const pts = geom.map((g) => [g.lon, g.lat] as LngLat);
  const step = Math.max(1, Math.ceil(pts.length / 16));
  const path = pts.filter((_, i) => i % step === 0 || i === pts.length - 1);
  return { coord: pts[Math.floor(pts.length / 2)], path };
}

function details(t: Record<string, string>): StopDetails {
  const d: StopDetails = {};
  if (t.cuisine) d.cuisine = t.cuisine.split(";")[0].replace(/_/g, " ");
  if (t.opening_hours) d.openingHours = t.opening_hours.slice(0, 120);
  const web = t.website ?? t["contact:website"];
  if (web && /^https?:\/\//.test(web)) d.website = web.slice(0, 200);
  if (t.outdoor_seating === "yes") d.terrace = true;
  if (t.wikidata || t.wikipedia) d.notable = true;
  return d;
}

function normalize(elements: OsmElement[]): Poi[] {
  const pois: Poi[] = [];
  const seen = new Set<string>();
  const pos = (el: OsmElement): LngLat | null =>
    el.lat != null && el.lon != null ? [el.lon, el.lat] : el.center ? [el.center.lon, el.center.lat] : null;
  const once = (key: string) => {
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  };

  for (const el of elements) {
    const t = el.tags ?? {};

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
      continue;
    }

    // Wegen (mooi, langs water, smal): we hebben de geometrie.
    if (t.highway && el.geometry && el.geometry.length >= 2) {
      const { coord, path } = wayMiddle(el.geometry);
      const name = t.name ?? t.ref ?? "";
      if (name && !once(`road:${name.toLowerCase()}`)) continue;
      const waterside = new RegExp(WATERSIDE, "i").test(name);
      const woodland = new RegExp(WOODLAND, "i").test(name);
      const narrow = t.lanes === "1" || Boolean(t.width);
      const kind: Poi["kind"] = t.scenic === "yes" || waterside || woodland || !narrow ? "scenic" : "narrow";
      pois.push({
        id: `${kind}-${el.id}`,
        kind,
        name,
        fallback: name ? undefined : kind,
        coord,
        path,
        sub: t.scenic === "yes" ? "scenic" : waterside ? "waterside" : woodland ? "woodland" : "narrow",
      });
      continue;
    }

    const c = pos(el);
    if (!c) continue;

    if (t.tourism === "viewpoint" || t.natural === "peak") {
      pois.push({
        id: `view-${el.id}`,
        kind: "view",
        name: t.name ?? "",
        fallback: t.name ? undefined : t.natural === "peak" ? "peak" : "view",
        coord: c,
        sub: t.natural === "peak" ? "peak" : "viewpoint",
        details: details(t),
      });
    } else if (t.amenity === "cafe" || t.amenity === "ice_cream") {
      if (!t.name || !once(`cafe:${t.name.toLowerCase()}:${c[0].toFixed(2)}`)) continue;
      pois.push({
        id: `cafe-${el.type}-${el.id}`,
        kind: "cafe",
        name: t.name,
        coord: c,
        sub: t.amenity === "ice_cream" ? "ice_cream" : "cafe",
        chain: Boolean(t.brand || t["brand:wikidata"]),
        details: details(t),
      });
    } else if (t.amenity === "restaurant") {
      if (!t.name || !once(`food:${t.name.toLowerCase()}:${c[0].toFixed(2)}`)) continue;
      pois.push({
        id: `food-${el.type}-${el.id}`,
        kind: "restaurant",
        name: t.name,
        coord: c,
        sub: "restaurant",
        chain: Boolean(t.brand || t["brand:wikidata"]),
        details: details(t),
      });
    } else if (t.historic || t.man_made || t.tourism === "attraction" || t.tourism === "museum") {
      if (!t.name || !once(`sight:${t.name.toLowerCase()}`)) continue;
      const sub = t.historic ?? t.man_made ?? t.tourism;
      pois.push({
        id: `sight-${el.type}-${el.id}`,
        kind: "sight",
        name: t.name,
        coord: c,
        sub,
        details: { ...details(t), sub },
      });
    }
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
  const allowed: Kind[] = ["view", "cafe", "restaurant", "ferry", "sight", "scenic", "narrow"];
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
    // De client plant dan alleen op basis van de omgeving (of de snelste route).
    return NextResponse.json({ pois: [], degraded: true, context });
  }
  return NextResponse.json({ pois: poiRes.value, degraded: false, context });
}
