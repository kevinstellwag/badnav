import { NextResponse } from "next/server";
import type { LngLat, Poi, RouteContext, StopDetails } from "@/lib/types";

export const dynamic = "force-dynamic";
export const maxDuration = 40;

const MIRRORS = [
  "https://overpass-api.de/api/interpreter",
  "https://overpass.private.coffee/api/interpreter",
  "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
  "https://overpass.kumi.systems/api/interpreter",
];

const CAR_ROAD = "^(primary|secondary|tertiary|unclassified|residential|living_street)$";
const RURAL_ROAD = "^(secondary|tertiary|unclassified)$";
const NOT_PRIVATE = `["access"!~"^(private|no|customers|permit|delivery)$"]["motor_vehicle"!~"^(no|private)$"]["motorcar"!~"^(no|private)$"]`;
/** Wegnamen die bijna altijd langs water of door groen gaan (NL, EN, DE, FR). */
const WATERSIDE = "dijk|kade|oever|waterkant|dyke|embankment|riverside|lakeside|shore|ufer|deich|seestra|quai|digue";
const WOODLAND = "bos|heide|duin|woud|wald|forest|wood|heath|forêt|bois";

type Kind = "view" | "cafe" | "restaurant" | "ferry" | "sight" | "nature" | "scenic" | "narrow";
const STOP_KINDS: Kind[] = ["view", "cafe", "restaurant", "ferry", "sight", "nature"];
const ROAD_KINDS: Kind[] = ["scenic", "narrow"];

interface Body {
  line: LngLat[];
  radius: number;
  kinds: Kind[];
  /** Taal voor Wikipedia ("nl" of "en"). */
  lang?: string;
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

const poiCache = new Map<string, { at: number; v: Poi[] }>();
const wikiCache = new Map<string, { at: number; v: Poi[] }>();
const ctxCache = new Map<string, { at: number; v: RouteContext | null }>();
const CACHE_MS = 1000 * 60 * 30;

const polyOf = (line: LngLat[]) => line.map(([lng, lat]) => `${lat.toFixed(4)},${lng.toFixed(4)}`).join(",");

/**
 * Plekken om te stoppen: bewust een lichte query (alleen middelpunten, beperkte straal),
 * zodat hij ook op een drukke Overpass-server binnen een paar seconden klaar is.
 */
function buildStopQuery({ line, radius, kinds }: Body): string {
  const poly = polyOf(line);
  const around = `(around:${Math.round(Math.min(radius, 6000))},${poly})`;
  // Koffie en eten: dicht bij de route, anders wordt de stop een uitje op zich.
  const close = `(around:${Math.round(Math.min(radius, 2000))},${poly})`;
  const u: string[] = [];
  if (kinds.includes("view")) u.push(`node["tourism"="viewpoint"]${around};node["natural"="peak"]["name"]${around};`);
  if (kinds.includes("cafe")) u.push(`nwr["amenity"~"^(cafe|ice_cream)$"]["name"]${close};`);
  if (kinds.includes("restaurant")) u.push(`nwr["amenity"="restaurant"]["name"]${close};`);
  if (kinds.includes("sight"))
    u.push(
      `nwr["historic"~"^(castle|fort|manor|ruins|city_gate|monument|windmill|watermill)$"]["name"]${around};` +
        `nwr["man_made"~"^(windmill|watermill|lighthouse)$"]["name"]${around};` +
        `nwr["tourism"~"^(attraction|museum)$"]["name"]${around};`,
    );
  if (kinds.includes("nature"))
    // Plekken in het groen waar je echt kunt stoppen: picknickplaatsen, strandjes, bezoekerscentra.
    u.push(
      `nwr["tourism"="picnic_site"]${close};nwr["natural"="beach"]["name"]${around};` +
        `nwr["tourism"="information"]["information"="visitor_centre"]["name"]${around};`,
    );
  const q: string[] = ["[out:json][timeout:12];"];
  // Alles behalve ponten als middelpunt; ponten met hun geometrie (begin en eind).
  if (u.length) q.push(`(${u.join("")});out center tags qt 400;`);
  if (kinds.includes("ferry")) q.push(`(way["route"="ferry"]["motorcar"="yes"]${around};way["route"="ferry"]["motor_vehicle"="yes"]${around};);out geom qt 20;`);
  return q.join("\n");
}

/** Mooie wegen om de route overheen te sturen: zwaarder, dus apart en optioneel. */
function buildRoadQuery({ line, radius, kinds }: Body): string {
  const poly = polyOf(line);
  const around = `(around:${Math.round(Math.min(radius, 4000))},${poly})`;
  const q: string[] = ["[out:json][timeout:15];"];
  if (kinds.includes("scenic")) {
    q.push(`way["highway"~"${CAR_ROAD}"]["scenic"="yes"]${NOT_PRIVATE}${around};out geom qt 50;`);
    q.push(`way["highway"~"${RURAL_ROAD}"]["name"~"(${WATERSIDE}|${WOODLAND})",i]${NOT_PRIVATE}["noexit"!="yes"]${around};out geom qt 70;`);
  }
  if (kinds.includes("narrow")) {
    q.push(
      `(way["highway"~"^(unclassified|tertiary)$"]["lanes"="1"]${NOT_PRIVATE}["noexit"!="yes"]${around};` +
        `way["highway"~"^(unclassified|tertiary)$"]["width"~"^([1-3]([.,][0-9]+)?|4)( m)?$"]${NOT_PRIVATE}["noexit"!="yes"]${around};);out geom qt 50;`,
    );
  }
  return q.join("\n");
}

/**
 * Omgevingsdata: waar is water, natuur, industrie en woonwijk? Alleen middelpunten,
 * genoeg om stops en routestukken een schoonheidsscore te geven.
 */
function buildContextQuery({ line, radius }: Body): string {
  const r = Math.round(Math.min(radius + 500, 5000));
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

/**
 * Overpass met reserve: na een paar seconden zonder antwoord vraagt een tweede (en derde)
 * server hetzelfde; het eerste goede antwoord wint.
 *
 * Let op: bij een time-out geeft Overpass vaak gewoon status 200 met een lege lijst en een
 * "remark". Dat telt hier als fout, anders zou "niets gevonden" ten onrechte lijken te kloppen.
 */
async function runOverpass(query: string, totalMs = 20000): Promise<OsmElement[]> {
  const ctrls: AbortController[] = [];
  const attempt = async (url: string, delay: number): Promise<OsmElement[]> => {
    await new Promise((r) => setTimeout(r, delay));
    const ctrl = new AbortController();
    ctrls.push(ctrl);
    const timer = setTimeout(() => ctrl.abort(), Math.max(4000, totalMs - delay));
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded", "User-Agent": "ViaVia/1.1 (route planner)" },
        body: "data=" + encodeURIComponent(query),
        signal: ctrl.signal,
      });
      if (!res.ok) throw new Error(`Overpass ${res.status}`);
      const json = (await res.json()) as { elements?: OsmElement[]; remark?: string };
      if (json.remark && /timed out|runtime error|out of memory|rate_limited|too many/i.test(json.remark)) throw new Error(`Overpass: ${json.remark.slice(0, 80)}`);
      return json.elements ?? [];
    } finally {
      clearTimeout(timer);
    }
  };
  try {
    return await Promise.any(MIRRORS.slice(0, 3).map((url, i) => attempt(url, i * 3500)));
  } catch {
    // Laatste poging op de vierde server.
    return attempt(MIRRORS[3], 0);
  } finally {
    for (const c of ctrls) c.abort();
  }
}

/* ------------------------------------------------------------------ Wikipedia */

interface WikiHit {
  pageid: number;
  title: string;
  lat: number;
  lon: number;
  type?: string | null;
}

/** Wikipedia-titel → soort plek (alleen wat de moeite van een stop waard is). */
function wikiKind(title: string, type?: string | null): { kind: "sight" | "view"; sub: string } | null {
  const t = title.toLowerCase();
  if (/\bstation\b|straat$|\bstreet\b|\broad\b|weg$|laan$|school|ziekenhuis|hospital|gemeente|municipality|^wijk\b|\bdistrict\b|bedrijventerrein|snelweg|motorway|knooppunt|interchange|brug$|bridge$|\bsluis\b|\block\b|begraafplaats|cemetery|kerkhof/.test(t)) return null;
  if (/uitkijk|uitzicht|lookout|viewpoint|belvedère|belvedere/.test(t)) return { kind: "view", sub: "viewpoint" };
  if (type === "mountain" || /\b(berg|heuvel|hill|mount|peak)\b/.test(t)) return { kind: "view", sub: "peak" };
  if (/kasteel|slot |burcht|castle|château|schloss|burg\b/.test(t)) return { kind: "sight", sub: "castle" };
  if (/molen|mill/.test(t)) return { kind: "sight", sub: "windmill" };
  if (/museum/.test(t)) return { kind: "sight", sub: "museum" };
  if (/\bfort\b|vesting|fortress|schans/.test(t)) return { kind: "sight", sub: "fort" };
  if (/ruïne|ruine|ruin|abdij|abbey|klooster|priory/.test(t)) return { kind: "sight", sub: "ruins" };
  if (/vuurtoren|lighthouse/.test(t)) return { kind: "sight", sub: "lighthouse" };
  if (/landgoed|buitenplaats|estate|manor|huis te |hof van/.test(t)) return { kind: "sight", sub: "manor" };
  if (type === "landmark") return { kind: "sight", sub: "attraction" };
  return null;
}

/**
 * Bekende plekken langs de route via Wikipedia (gratis, betrouwbaar, geen sleutel).
 * Een paar zoekpunten langs de lijn, elk met een straal van max. 10 km.
 */
async function wikipediaPlaces(line: LngLat[], radius: number, lang: string): Promise<Poi[]> {
  const r = Math.round(Math.min(10000, Math.max(1000, radius)));
  // Zoekpunten om de ~1,5 straal, hooguit 8.
  const pts: LngLat[] = [];
  let acc = Infinity;
  for (let i = 0; i < line.length; i++) {
    if (i > 0) {
      const [a, b] = [line[i - 1], line[i]];
      acc += Math.hypot((b[0] - a[0]) * Math.cos((b[1] * Math.PI) / 180), b[1] - a[1]) * 111320;
    }
    if (acc >= r * 1.5 || i === line.length - 1) {
      pts.push(line[i]);
      acc = 0;
    }
  }
  const sample = pts.length > 8 ? pts.filter((_, i) => i % Math.ceil(pts.length / 8) === 0) : pts;
  const results = await Promise.allSettled(
    sample.map(async ([lng, lat]) => {
      const qs = new URLSearchParams({
        action: "query",
        list: "geosearch",
        gscoord: `${lat.toFixed(5)}|${lng.toFixed(5)}`,
        gsradius: String(r),
        gslimit: "60",
        gsprop: "type",
        format: "json",
      });
      const res = await fetch(`https://${lang}.wikipedia.org/w/api.php?${qs}`, {
        headers: { "User-Agent": "ViaVia/1.1 (route planner; https://github.com)" },
        signal: AbortSignal.timeout(6000),
      });
      if (!res.ok) throw new Error(`Wikipedia ${res.status}`);
      const j = (await res.json()) as { query?: { geosearch?: WikiHit[] } };
      return j.query?.geosearch ?? [];
    }),
  );
  const seen = new Set<number>();
  const out: Poi[] = [];
  for (const r of results) {
    if (r.status !== "fulfilled") continue;
    for (const h of r.value) {
      if (seen.has(h.pageid)) continue;
      seen.add(h.pageid);
      const k = wikiKind(h.title, h.type);
      if (!k) continue;
      const name = h.title.replace(/\s*\([^)]*\)\s*$/, "");
      out.push({ id: `wiki-${lang}-${h.pageid}`, kind: k.kind, name, coord: [h.lon, h.lat], sub: k.sub, details: { notable: true, sub: k.sub, website: `https://${lang}.wikipedia.org/?curid=${h.pageid}` } });
    }
  }
  return out;
}

/** Wikipedia en OSM noemen vaak dezelfde plek: dubbele eruit (OSM wint, met "bekend" erbij). */
function mergeWiki(osm: Poi[], wiki: Poi[]): Poi[] {
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9à-ÿ]/g, "");
  const out = [...osm];
  for (const w of wiki) {
    const twin = out.find(
      (o) => (o.kind === w.kind || o.kind === "sight" || o.kind === "view") &&
        Math.abs(o.coord[0] - w.coord[0]) < 0.01 && Math.abs(o.coord[1] - w.coord[1]) < 0.007 &&
        (norm(o.name).includes(norm(w.name)) || norm(w.name).includes(norm(o.name))),
    );
    if (twin) twin.details = { ...twin.details, notable: true, website: twin.details?.website ?? w.details?.website };
    else out.push(w);
  }
  return out;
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

    if (t.route === "ferry" && !el.geometry) continue; // alleen de versie met geometrie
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
    } else if (t.tourism === "picnic_site" || t.natural === "beach" || (t.tourism === "information" && t.information === "visitor_centre")) {
      const sub = t.tourism === "picnic_site" ? "picnic" : t.natural === "beach" ? "beach" : "visitor_centre";
      const key = `nature:${(t.name ?? sub).toLowerCase()}:${c[0].toFixed(3)},${c[1].toFixed(3)}`;
      if (!once(key)) continue;
      pois.push({ id: `nature-${el.type}-${el.id}`, kind: "nature", name: t.name ?? "", fallback: t.name ? undefined : "nature", coord: c, sub, details: { ...details(t), sub } });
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
  const allowed: Kind[] = [...STOP_KINDS, ...ROAD_KINDS];
  body.kinds = (body.kinds ?? []).filter((k) => allowed.includes(k));
  if (!Array.isArray(body.line) || body.line.length < 2 || body.line.length > 40) {
    return NextResponse.json({ pois: [], degraded: false, context: null });
  }
  body.radius = Math.max(500, Math.min(20000, Number(body.radius) || 3000));
  const lang = body.lang === "en" ? "en" : "nl";

  const stopKinds = body.kinds.filter((k) => STOP_KINDS.includes(k));
  const roadKinds = body.kinds.filter((k) => ROAD_KINDS.includes(k));

  const cached = async <T,>(map: Map<string, { at: number; v: T }>, key: string, make: () => Promise<T>) => {
    const hit = map.get(key);
    if (hit && Date.now() - hit.at < CACHE_MS) return hit.v;
    const v = await make();
    map.set(key, { at: Date.now(), v });
    if (map.size > 100) map.delete(map.keys().next().value as string);
    return v;
  };

  // Drie losse verzoeken tegelijk: als het zware deel (wegen, omgeving) hapert,
  // komen de stops toch gewoon binnen.
  const stopQ = stopKinds.length ? buildStopQuery({ ...body, kinds: stopKinds }) : null;
  const roadQ = roadKinds.length ? buildRoadQuery({ ...body, kinds: roadKinds }) : null;
  const ctxQ = body.context ? buildContextQuery(body) : null;
  const wikiWanted = stopKinds.includes("sight") || stopKinds.includes("view");

  const [stopRes, roadRes, ctxRes, wikiRes] = await Promise.allSettled([
    stopQ ? cached(poiCache, stopQ, async () => normalize(await runOverpass(stopQ, 22000))) : Promise.resolve([] as Poi[]),
    roadQ ? cached(poiCache, roadQ, async () => normalize(await runOverpass(roadQ, 18000))) : Promise.resolve([] as Poi[]),
    ctxQ ? cached(ctxCache, ctxQ, async () => normalizeContext(await runOverpass(ctxQ, 18000))) : Promise.resolve(null),
    wikiWanted ? cached(wikiCache, `${lang}|${body.radius}|${polyOf(body.line)}`, () => wikipediaPlaces(body.line, body.radius, lang)) : Promise.resolve([] as Poi[]),
  ]);

  const osmStops = stopRes.status === "fulfilled" ? stopRes.value : [];
  const wiki = wikiRes.status === "fulfilled" ? wikiRes.value.filter((w) => stopKinds.includes(w.kind as Kind)) : [];
  const roads = roadRes.status === "fulfilled" ? roadRes.value : [];
  const context = ctxRes.status === "fulfilled" ? ctxRes.value : null;
  const stopsFailed = Boolean(stopQ) && stopRes.status === "rejected";

  return NextResponse.json({
    pois: [...mergeWiki(osmStops, wiki), ...roads],
    // "Haperend" alleen als de stops zelf niet lukten én Wikipedia ook niets gaf.
    degraded: stopsFailed && !wiki.length,
    context,
    sources: {
      overpass: stopQ ? (stopRes.status === "fulfilled" ? `ok (${osmStops.length})` : `failed: ${String((stopRes as PromiseRejectedResult).reason?.message ?? stopRes.reason).slice(0, 80)}`) : "skipped",
      roads: roadQ ? (roadRes.status === "fulfilled" ? `ok (${roads.length})` : "failed") : "skipped",
      context: ctxQ ? (context ? "ok" : "failed") : "skipped",
      wikipedia: wikiWanted ? (wikiRes.status === "fulfilled" ? `ok (${wiki.length})` : "failed") : "skipped",
    },
  });
}
