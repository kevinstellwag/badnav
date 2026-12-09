import type { LngLat, Poi, StopDetails } from "./types";

/**
 * Extra bronnen voor plekken onderweg, naast Overpass (alleen op de server gebruikt).
 *
 * - Nominatim: gratis, geen sleutel, met adres, openingstijden en website. Max. 1 verzoek per
 *   seconde, dus een handvol gerichte zoekopdrachten ("[cafe]" in een kader rond de route).
 * - Geoapify: optioneel, met een gratis sleutel (GEOAPIFY_KEY). Snel, compleet, met adres.
 */

type Kind = "view" | "cafe" | "restaurant" | "sight" | "nature";

const UA = `ViaVia/1.2 (route planner; ${process.env.CONTACT_INFO ?? "no contact set"})`;

/* ------------------------------------------------------------------ helpers */

/** Punt op een lijn op fractie t (0..1), hemelsbreed gemeten. */
function pointAt(line: LngLat[], t: number): LngLat {
  const seg: number[] = [];
  let total = 0;
  for (let i = 1; i < line.length; i++) {
    const d = Math.hypot((line[i][0] - line[i - 1][0]) * Math.cos((line[i][1] * Math.PI) / 180), line[i][1] - line[i - 1][1]);
    seg.push(d);
    total += d;
  }
  let want = total * t;
  for (let i = 0; i < seg.length; i++) {
    if (want <= seg[i] || i === seg.length - 1) {
      const f = seg[i] ? Math.min(1, want / seg[i]) : 0;
      return [line[i][0] + (line[i + 1][0] - line[i][0]) * f, line[i][1] + (line[i + 1][1] - line[i][1]) * f];
    }
    want -= seg[i];
  }
  return line[line.length - 1];
}

function lengthKm(line: LngLat[]) {
  let d = 0;
  for (let i = 1; i < line.length; i++)
    d += Math.hypot((line[i][0] - line[i - 1][0]) * Math.cos((line[i][1] * Math.PI) / 180), line[i][1] - line[i - 1][1]) * 111.32;
  return d;
}

/** Adres in één regel: "Dijkweg 12, Schoonhoven". */
export function addressLine(a: Record<string, string | undefined>): string | undefined {
  const street = a.road ?? a.street ?? a["addr:street"] ?? a.pedestrian ?? a.footway;
  const no = a.house_number ?? a.housenumber ?? a["addr:housenumber"];
  const town = a.city ?? a.town ?? a.village ?? a.hamlet ?? a["addr:city"] ?? a.municipality;
  const first = street ? `${street}${no ? ` ${no}` : ""}` : undefined;
  const parts = [first, town].filter(Boolean);
  return parts.length ? parts.join(", ") : undefined;
}

function detailsFromTags(t: Record<string, string> = {}): StopDetails {
  const d: StopDetails = {};
  const phone = t.phone ?? t["contact:phone"];
  if (phone) d.phone = phone.split(";")[0].trim().slice(0, 30);
  if (t.wheelchair) d.wheelchair = t.wheelchair;
  if (t.cuisine) d.cuisine = t.cuisine.split(";")[0].replace(/_/g, " ");
  if (t.opening_hours) d.openingHours = t.opening_hours.slice(0, 120);
  const web = t.website ?? t["contact:website"] ?? t.url;
  if (web && /^https?:\/\//.test(web)) d.website = web.slice(0, 200);
  if (t.outdoor_seating === "yes") d.terrace = true;
  if (t.wikidata || t.wikipedia) d.notable = true;
  return d;
}

/* ------------------------------------------------------------------ Nominatim */

// Gedeelde wachtrij: Nominatim staat 1 verzoek per seconde toe.
let lastCall = 0;
let queue: Promise<void> = Promise.resolve();
function throttle(): Promise<void> {
  queue = queue.then(async () => {
    const wait = Math.max(0, lastCall + 1100 - Date.now());
    if (wait) await new Promise((r) => setTimeout(r, wait));
    lastCall = Date.now();
  });
  return queue;
}

interface NominatimHit {
  osm_type: string;
  osm_id: number;
  lat: string;
  lon: string;
  name?: string;
  category?: string;
  type?: string;
  address?: Record<string, string>;
  extratags?: Record<string, string> | null;
}

/** Welke soort plek bij een Nominatim-resultaat hoort. */
function nominatimKind(h: NominatimHit): { kind: Kind; sub: string } | null {
  const c = h.category ?? "";
  const t = h.type ?? "";
  if (c === "amenity" && (t === "cafe" || t === "ice_cream")) return { kind: "cafe", sub: t };
  if (c === "amenity" && t === "restaurant") return { kind: "restaurant", sub: "restaurant" };
  if (c === "tourism" && t === "viewpoint") return { kind: "view", sub: "viewpoint" };
  if (c === "tourism" && t === "picnic_site") return { kind: "nature", sub: "picnic" };
  if (c === "tourism" && (t === "museum" || t === "attraction")) return { kind: "sight", sub: t };
  if (c === "historic" && /^(castle|fort|manor|ruins|windmill|watermill|city_gate|monument)$/.test(t)) return { kind: "sight", sub: t };
  if (c === "man_made" && /^(windmill|watermill|lighthouse)$/.test(t)) return { kind: "sight", sub: t };
  if (c === "natural" && t === "beach") return { kind: "nature", sub: "beach" };
  return null;
}

/** Zoekopdrachten per soort, met waar op de route we zoeken (fractie). */
const NOMINATIM_PLAN: Record<Kind, { q: string; at: number[] }[]> = {
  cafe: [{ q: "[cafe]", at: [0.45, 0.25, 0.7] }],
  restaurant: [{ q: "[restaurant]", at: [0.6, 0.35] }],
  view: [{ q: "[viewpoint]", at: [0.3, 0.7, 0.5] }],
  sight: [
    { q: "[castle]", at: [0.5] },
    { q: "[windmill]", at: [0.4] },
    { q: "[museum]", at: [0.65] },
  ],
  nature: [{ q: "[picnic site]", at: [0.5, 0.3] }],
};

export async function nominatimPlaces(line: LngLat[], kinds: Kind[], lang: string, budgetMs = 11000): Promise<Poi[]> {
  const km = lengthKm(line);
  // Hoe langer de rit, hoe meer zoekpunten (maar nooit meer dan ~9 verzoeken: 1 per seconde).
  const perKind = km > 60 ? 3 : km > 20 ? 2 : 1;
  const jobs: { q: string; at: number }[] = [];
  for (const k of kinds) for (const p of NOMINATIM_PLAN[k] ?? []) for (const at of p.at.slice(0, perKind)) jobs.push({ q: p.q, at });
  // Afwisselen tussen soorten, zodat elke soort aan de beurt komt binnen het tijdsbudget.
  jobs.sort((a, b) => NOMINATIM_PLAN_ORDER(a) - NOMINATIM_PLAN_ORDER(b));
  const half = Math.min(0.06, Math.max(0.025, km / 111 / 6)); // kader: ~3 tot ~7 km breed
  const deadline = Date.now() + budgetMs;
  const out: Poi[] = [];
  const seen = new Set<string>();

  for (const job of jobs.slice(0, 9)) {
    if (Date.now() > deadline - 1500) break;
    const [lng, lat] = pointAt(line, job.at);
    const dLon = half / Math.cos((lat * Math.PI) / 180);
    const url = new URL("https://nominatim.openstreetmap.org/search");
    url.search = new URLSearchParams({
      q: job.q,
      format: "jsonv2",
      viewbox: `${(lng - dLon).toFixed(4)},${(lat + half).toFixed(4)},${(lng + dLon).toFixed(4)},${(lat - half).toFixed(4)}`,
      bounded: "1",
      limit: "40",
      addressdetails: "1",
      extratags: "1",
      "accept-language": lang,
    }).toString();
    try {
      await throttle();
      const res = await fetch(url, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(Math.max(2000, deadline - Date.now())) });
      if (!res.ok) continue;
      const hits = (await res.json()) as NominatimHit[];
      for (const h of hits) {
        const k = nominatimKind(h);
        if (!k) continue;
        const id = `nom-${h.osm_type}-${h.osm_id}`;
        if (seen.has(id)) continue;
        seen.add(id);
        const tags = h.extratags ?? {};
        out.push({
          id,
          kind: k.kind,
          name: h.name ?? "",
          fallback: h.name ? undefined : k.kind === "view" ? "view" : k.kind === "nature" ? "nature" : undefined,
          coord: [Number(h.lon), Number(h.lat)],
          sub: k.sub,
          chain: Boolean(tags.brand || tags["brand:wikidata"]),
          details: {
            ...detailsFromTags(tags),
            address: addressLine(h.address ?? {}),
            osm: `${h.osm_type}/${h.osm_id}`,
            sub: k.kind === "sight" ? k.sub : undefined,
          },
        });
      }
    } catch {
      // Eén mislukte zoekopdracht is geen ramp; de rest gaat door.
    }
  }
  // Zonder naam is een café of restaurant geen goede stop.
  return out.filter((p) => p.name || p.kind === "view" || p.kind === "nature");
}

const ORDER = ["[cafe]", "[viewpoint]", "[restaurant]", "[castle]", "[picnic site]", "[windmill]", "[museum]"];
function NOMINATIM_PLAN_ORDER(j: { q: string; at: number }) {
  // Eerst per soort het beste zoekpunt, daarna de extra punten.
  const rank = Math.abs(j.at - 0.5) < 0.16 ? 0 : 1;
  return rank * 100 + ORDER.indexOf(j.q);
}

/* ------------------------------------------------------------------ Geoapify */

const GEO_CATS: Record<Kind, string[]> = {
  cafe: ["catering.cafe", "catering.ice_cream"],
  restaurant: ["catering.restaurant"],
  view: ["tourism.attraction.viewpoint"],
  sight: ["tourism.sights.castle", "tourism.sights.fort", "tourism.sights.ruines", "man_made.windmill", "man_made.watermill", "tourism.sights.lighthouse", "entertainment.museum"],
  nature: ["leisure.picnic.picnic_site", "beach"],
};

interface GeoFeature {
  properties: {
    place_id?: string;
    name?: string;
    lat: number;
    lon: number;
    categories?: string[];
    address_line1?: string;
    address_line2?: string;
    formatted?: string;
    street?: string;
    housenumber?: string;
    city?: string;
    website?: string;
    opening_hours?: string;
    datasource?: { raw?: Record<string, string | number> };
  };
}

function geoKind(cats: string[]): { kind: Kind; sub: string } | null {
  const has = (p: string) => cats.some((c) => c === p || c.startsWith(`${p}.`));
  if (has("catering.cafe") || has("catering.ice_cream")) return { kind: "cafe", sub: has("catering.ice_cream") ? "ice_cream" : "cafe" };
  if (has("catering.restaurant")) return { kind: "restaurant", sub: "restaurant" };
  if (has("tourism.attraction.viewpoint")) return { kind: "view", sub: "viewpoint" };
  if (has("tourism.sights.castle")) return { kind: "sight", sub: "castle" };
  if (has("tourism.sights.fort")) return { kind: "sight", sub: "fort" };
  if (has("tourism.sights.ruines")) return { kind: "sight", sub: "ruins" };
  if (has("man_made.windmill")) return { kind: "sight", sub: "windmill" };
  if (has("man_made.watermill")) return { kind: "sight", sub: "watermill" };
  if (has("tourism.sights.lighthouse")) return { kind: "sight", sub: "lighthouse" };
  if (has("entertainment.museum")) return { kind: "sight", sub: "museum" };
  if (has("leisure.picnic")) return { kind: "nature", sub: "picnic" };
  if (has("beach")) return { kind: "nature", sub: "beach" };
  return null;
}

export const geoapifyEnabled = () => Boolean(process.env.GEOAPIFY_KEY);

export async function geoapifyPlaces(line: LngLat[], kinds: Kind[], radius: number, lang: string): Promise<Poi[]> {
  const key = process.env.GEOAPIFY_KEY;
  if (!key || !kinds.length) return [];
  const km = lengthKm(line);
  const r = Math.round(Math.min(5000, Math.max(1500, radius)));
  // Cirkels langs de route, zodat de hele rit gedekt is (max. 6 verzoeken).
  const n = Math.min(6, Math.max(1, Math.ceil(km / ((r / 1000) * 1.8))));
  const cats = [...new Set(kinds.flatMap((k) => GEO_CATS[k]))].join(",");
  const results = await Promise.allSettled(
    Array.from({ length: n }, (_, i) => {
      const [lng, lat] = pointAt(line, n === 1 ? 0.5 : (i + 0.5) / n);
      const qs = new URLSearchParams({
        categories: cats,
        filter: `circle:${lng.toFixed(5)},${lat.toFixed(5)},${r}`,
        bias: `proximity:${lng.toFixed(5)},${lat.toFixed(5)}`,
        limit: "80",
        lang,
        apiKey: key,
      });
      return fetch(`https://api.geoapify.com/v2/places?${qs}`, { signal: AbortSignal.timeout(7000) }).then(async (res) => {
        if (!res.ok) throw new Error(`Geoapify ${res.status}`);
        return ((await res.json()) as { features?: GeoFeature[] }).features ?? [];
      });
    }),
  );
  const out: Poi[] = [];
  const seen = new Set<string>();
  for (const res of results) {
    if (res.status !== "fulfilled") continue;
    for (const f of res.value) {
      const p = f.properties;
      const k = geoKind(p.categories ?? []);
      if (!k) continue;
      const id = `geo-${p.place_id ?? `${p.lon},${p.lat}`}`;
      if (seen.has(id)) continue;
      seen.add(id);
      const raw = Object.fromEntries(Object.entries(p.datasource?.raw ?? {}).map(([a, b]) => [a, String(b)]));
      const osmType = { n: "node", w: "way", r: "relation" }[String(raw.osm_type ?? "")] ?? undefined;
      const tags: Record<string, string> = { ...raw, ...(p.website ? { website: p.website } : {}), ...(p.opening_hours ? { opening_hours: p.opening_hours } : {}) };
      const address =
        p.street ? addressLine({ road: p.street, house_number: p.housenumber, city: p.city }) : p.address_line2 ?? p.formatted;
      if (!p.name && (k.kind === "cafe" || k.kind === "restaurant")) continue;
      out.push({
        id,
        kind: k.kind,
        name: p.name ?? "",
        fallback: p.name ? undefined : k.kind === "view" ? "view" : k.kind === "nature" ? "nature" : undefined,
        coord: [p.lon, p.lat],
        sub: k.sub,
        chain: Boolean(tags.brand || tags["brand:wikidata"]),
        details: { ...detailsFromTags(tags), address, osm: osmType && raw.osm_id ? `${osmType}/${raw.osm_id}` : undefined, sub: k.kind === "sight" ? k.sub : undefined },
      });
    }
  }
  return out;
}

/**
 * Dezelfde plek uit meerdere bronnen samenvoegen. De eerste bron wint; de rest vult aan
 * (adres, website, openingstijden, "bekend").
 */
export function mergePlaces(...lists: Poi[][]): Poi[] {
  const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[^a-z0-9]/g, "");
  const out: Poi[] = [];
  for (const list of lists) {
    for (const p of list) {
      const twin = out.find(
        (o) =>
          (o.kind === p.kind || (o.kind === "sight" && p.kind === "view") || (o.kind === "view" && p.kind === "sight")) &&
          Math.abs(o.coord[0] - p.coord[0]) < 0.006 &&
          Math.abs(o.coord[1] - p.coord[1]) < 0.004 &&
          (!o.name || !p.name || norm(o.name).includes(norm(p.name)) || norm(p.name).includes(norm(o.name))),
      );
      if (!twin) {
        out.push({ ...p, details: { ...p.details } });
        continue;
      }
      if (!twin.name && p.name) twin.name = p.name;
      twin.details = {
        ...p.details,
        ...Object.fromEntries(Object.entries(twin.details ?? {}).filter(([, v]) => v != null && v !== "")),
        notable: Boolean(twin.details?.notable || p.details?.notable) || undefined,
      };
    }
  }
  return out;
}
