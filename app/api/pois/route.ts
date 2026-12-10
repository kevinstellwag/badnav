import { NextResponse } from "next/server";
import type { LngLat, Poi, RouteContext, StopDetails } from "@/lib/types";
import { addressLine, geoapifyEnabled, geoapifyPlaces, mergePlaces, nominatimPlaces } from "@/lib/sources";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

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
const nomCache = new Map<string, { at: number; v: Poi[] }>();
const geoCache = new Map<string, { at: number; v: Poi[] }>();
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
    // Na 1,8 s zonder antwoord ook de volgende server vragen; het eerste goede antwoord wint.
    const urls = MIRRORS.filter((_, i) => i * 1800 < totalMs - 3000);
    return await Promise.any(urls.map((url, i) => attempt(url, i * 1800)));
  } catch (e) {
    // Alle servers faalden: geef de eerste echte reden door (bijv. "Overpass 429").
    const first = e instanceof AggregateError ? e.errors[0] : e;
    throw first instanceof Error ? first : new Error(String(first));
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

/** Middelste punt van een weg, en de weg zelf (uitgedund), om er precies overheen te sturen. */
function wayMiddle(geom: { lat: number; lon: number }[]): { coord: LngLat; path: LngLat[] } {
  const pts = geom.map((g) => [g.lon, g.lat] as LngLat);
  const step = Math.max(1, Math.ceil(pts.length / 16));
  const path = pts.filter((_, i) => i % step === 0 || i === pts.length - 1);
  return { coord: pts[Math.floor(pts.length / 2)], path };
}

function details(t: Record<string, string>, el?: { type: string; id: number }): StopDetails {
  const d: StopDetails = {};
  if (el) d.osm = `${el.type}/${el.id}`;
  const phone = t.phone ?? t["contact:phone"];
  if (phone) d.phone = phone.split(";")[0].trim().slice(0, 30);
  if (t.wheelchair) d.wheelchair = t.wheelchair;
  if (t.cuisine) d.cuisine = t.cuisine.split(";")[0].replace(/_/g, " ");
  if (t.opening_hours) d.openingHours = t.opening_hours.slice(0, 120);
  const web = t.website ?? t["contact:website"];
  if (web && /^https?:\/\//.test(web)) d.website = web.slice(0, 200);
  if (t.outdoor_seating === "yes") d.terrace = true;
  if (t.wikidata || t.wikipedia) d.notable = true;
  const address = addressLine(t);
  if (address) d.address = address;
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
        details: details(t, el),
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
        details: details(t, el),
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
        details: details(t, el),
      });
    } else if (t.tourism === "picnic_site" || t.natural === "beach" || (t.tourism === "information" && t.information === "visitor_centre")) {
      const sub = t.tourism === "picnic_site" ? "picnic" : t.natural === "beach" ? "beach" : "visitor_centre";
      const key = `nature:${(t.name ?? sub).toLowerCase()}:${c[0].toFixed(3)},${c[1].toFixed(3)}`;
      if (!once(key)) continue;
      pois.push({ id: `nature-${el.type}-${el.id}`, kind: "nature", name: t.name ?? "", fallback: t.name ? undefined : "nature", coord: c, sub, details: { ...details(t, el), sub } });
    } else if (t.historic || t.man_made || t.tourism === "attraction" || t.tourism === "museum") {
      if (!t.name || !once(`sight:${t.name.toLowerCase()}`)) continue;
      const sub = t.historic ?? t.man_made ?? t.tourism;
      pois.push({
        id: `sight-${el.type}-${el.id}`,
        kind: "sight",
        name: t.name,
        coord: c,
        sub,
        details: { ...details(t, el), sub },
      });
    }
  }
  return pois;
}

/** Een bron mag nooit de hele aanvraag laten hangen: na `ms` geven we op met een lege uitkomst. */
function within<T>(p: Promise<T>, ms: number, fallback: T): Promise<{ ok: boolean; v: T; error?: string }> {
  return Promise.race([
    p.then((v) => ({ ok: true, v })).catch((e: unknown) => ({ ok: false, v: fallback, error: String((e as Error)?.message ?? e).slice(0, 80) })),
    new Promise<{ ok: boolean; v: T; error?: string }>((r) => setTimeout(() => r({ ok: false, v: fallback, error: "timeout" }), ms)),
  ]);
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
  const placeKinds = stopKinds.filter((k): k is "view" | "cafe" | "restaurant" | "sight" | "nature" => k !== "ferry");

  const cached = async <T,>(map: Map<string, { at: number; v: T }>, key: string, make: () => Promise<T>) => {
    const hit = map.get(key);
    if (hit && Date.now() - hit.at < CACHE_MS) return hit.v;
    const v = await make();
    map.set(key, { at: Date.now(), v });
    if (map.size > 100) map.delete(map.keys().next().value as string);
    return v;
  };

  // Alle bronnen tegelijk, elk met een eigen tijdslimiet. Samen blijft het ruim onder de
  // limiet van de server, dus de app krijgt altijd antwoord (desnoods met minder plekken).
  const stopQ = stopKinds.length ? buildStopQuery({ ...body, kinds: stopKinds }) : null;
  const roadQ = roadKinds.length ? buildRoadQuery({ ...body, kinds: roadKinds }) : null;
  const ctxQ = body.context ? buildContextQuery(body) : null;
  const lineKey = `${lang}|${body.radius}|${polyOf(body.line)}`;
  const empty: Poi[] = [];

  // Alles tegelijk starten. Overpass (de hoofdbron) bepaalt het tempo: is die binnen met genoeg
  // plekken, dan krijgen de andere bronnen nog maar heel even. Nominatim (1 verzoek per seconde)
  // hield vroeger de hele planning tot ~12 s op; nu vult hij alleen aan als hij snel genoeg is.
  // Wat te laat is, rekent op de achtergrond door en staat de volgende keer in de cache.
  const t0 = Date.now();
  const done = <T,>(v: T) => Promise.resolve({ ok: true, v });
  const osmP = stopQ ? within(cached(poiCache, stopQ, async () => normalize(await runOverpass(stopQ, 15000))), 16000, empty) : done(empty);
  const roadsP = roadQ ? within(cached(poiCache, roadQ, async () => normalize(await runOverpass(roadQ, 12000))), 13000, empty) : done(empty);
  const ctxP = ctxQ ? within(cached(ctxCache, ctxQ, async () => normalizeContext(await runOverpass(ctxQ, 14000))), 15000, null) : done(null);
  const wikiP = stopKinds.length ? within(cached(wikiCache, lineKey, () => wikipediaPlaces(body.line, body.radius, lang)), 8000, empty) : done(empty);
  const nomP = placeKinds.length ? within(cached(nomCache, `${placeKinds.join(",")}|${lineKey}`, () => nominatimPlaces(body.line, placeKinds, lang, 12000)), 14000, empty) : done(empty);
  const geoP =
    placeKinds.length && geoapifyEnabled()
      ? within(cached(geoCache, `${placeKinds.join(",")}|${lineKey}`, () => geoapifyPlaces(body.line, placeKinds, body.radius, lang)), 9000, empty)
      : done(empty);

  const osm = await osmP;
  const enough = !stopQ || (osm.ok && osm.v.length >= 4);
  const by = <T,>(p: Promise<{ ok: boolean; v: T; error?: string }>, until: number, fallback: T) =>
    Promise.race([p, new Promise<{ ok: boolean; v: T; error?: string }>((r) => setTimeout(() => r({ ok: false, v: fallback, error: "late" }), Math.max(0, until - Date.now())))]);
  const now = Date.now();
  // Genoeg uit Overpass: nog ~1,2 s voor de aanvullers (wegen en Wikipedia iets langer: die maken de route mooier).
  const soft = enough ? now + 1200 : t0 + 16000;
  const softRoads = enough ? Math.max(now + 2500, t0 + 6000) : t0 + 16000;
  const [roads, ctx, wiki, nom, geo] = await Promise.all([by(roadsP, softRoads, empty), by(ctxP, softRoads, null), by(wikiP, softRoads, empty), by(nomP, soft, empty), by(geoP, soft, empty)]);

  const wikiStops = wiki.v.filter((w) => stopKinds.includes(w.kind as Kind) || w.kind === "sight");
  const pois = mergePlaces(geo.v, osm.v, nom.v, wikiStops);
  const status = (r: { ok: boolean; v: unknown; error?: string }, used: boolean) =>
    !used ? "skipped" : r.ok ? `ok (${Array.isArray(r.v) ? r.v.length : r.v ? "data" : 0})` : `failed: ${r.error}`;

  return NextResponse.json({
    pois: [...pois, ...roads.v],
    // Alleen "haperend" als geen enkele bron plekken opleverde terwijl er wel om gevraagd werd.
    degraded: stopKinds.length > 0 && !pois.length && !osm.ok && !nom.ok && !geo.ok,
    context: ctx.v,
    sources: {
      geoapify: geoapifyEnabled() ? status(geo, placeKinds.length > 0) : "no key",
      overpass: status(osm, Boolean(stopQ)),
      nominatim: status(nom, placeKinds.length > 0),
      wikipedia: status(wiki, stopKinds.length > 0),
      roads: status(roads, Boolean(roadQ)),
      context: status(ctx, Boolean(ctxQ)),
    },
  });
}

/** Controle zonder route: GET /api/pois?check=1 test elke bron met een kleine vraag rond Gouda. */
export async function GET(req: Request) {
  if (!new URL(req.url).searchParams.has("check")) return NextResponse.json({ error: "use POST" }, { status: 405 });
  const line: LngLat[] = [[4.70, 52.01], [4.76, 52.03]];
  const t0 = Date.now();
  const [osm, nom, wiki, geo] = await Promise.all([
    within(runOverpass('[out:json][timeout:8];node["amenity"="cafe"](around:1500,52.0115,4.7105);out qt 5;', 9000), 10000, [] as OsmElement[]),
    within(nominatimPlaces(line, ["cafe"], "nl", 6000), 8000, empty0()),
    within(wikipediaPlaces(line, 3000, "nl"), 8000, empty0()),
    geoapifyEnabled() ? within(geoapifyPlaces(line, ["cafe"], 2000, "nl"), 8000, empty0()) : Promise.resolve({ ok: false, v: empty0(), error: "no key" }),
  ]);
  const show = (r: { ok: boolean; v: unknown[]; error?: string }) => (r.ok ? `ok: ${r.v.length} gevonden` : `mislukt: ${r.error}`);
  return NextResponse.json({
    overpass: show(osm),
    nominatim: show(nom),
    wikipedia: show(wiki),
    geoapify: show(geo),
    voorbeeld: nom.v.slice(0, 3).map((p) => `${p.name} · ${p.details?.address ?? "?"}`),
    ms: Date.now() - t0,
  });
}
const empty0 = (): Poi[] => [];
