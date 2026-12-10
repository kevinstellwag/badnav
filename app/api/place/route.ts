import { NextResponse } from "next/server";
import { addressLine } from "@/lib/sources";
import type { LngLat, StopDetails } from "@/lib/types";

export const dynamic = "force-dynamic";

/**
 * Details van één plek (openingstijden, adres, website, OSM-object), voor plekken die je op de
 * kaart aantikt. Op OSM-object (?osm=node/123) of op naam + positie (?lat=&lon=&name=).
 */

const MIRRORS = ["https://overpass-api.de/api/interpreter", "https://overpass.private.coffee/api/interpreter", "https://overpass.kumi.systems/api/interpreter"];

interface El {
  type: "node" | "way" | "relation";
  id: number;
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
  tags?: Record<string, string>;
}

const cache = new Map<string, { at: number; v: unknown }>();
const CACHE_MS = 1000 * 60 * 60;

async function overpass(query: string): Promise<El[]> {
  const ctrls: AbortController[] = [];
  const attempt = async (url: string, delay: number) => {
    await new Promise((r) => setTimeout(r, delay));
    const ctrl = new AbortController();
    ctrls.push(ctrl);
    const timer = setTimeout(() => ctrl.abort(), 9000);
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded", "User-Agent": "ViaVia/1.1 (route planner)" },
        body: "data=" + encodeURIComponent(query),
        signal: ctrl.signal,
      });
      if (!res.ok) throw new Error(`Overpass ${res.status}`);
      const j = (await res.json()) as { elements?: El[] };
      return j.elements ?? [];
    } finally {
      clearTimeout(timer);
    }
  };
  try {
    return await Promise.any(MIRRORS.map((u, i) => attempt(u, i * 2500)));
  } finally {
    ctrls.forEach((c) => c.abort());
  }
}

function toDetails(el: El): { details: StopDetails; coord: LngLat | null; name?: string } {
  const t = el.tags ?? {};
  const d: StopDetails = { osm: `${el.type}/${el.id}` };
  const phone = t.phone ?? t["contact:phone"];
  if (phone) d.phone = phone.split(";")[0].trim().slice(0, 30);
  if (t.wheelchair) d.wheelchair = t.wheelchair;
  if (t.cuisine) d.cuisine = t.cuisine.split(";")[0].replace(/_/g, " ");
  if (t.opening_hours) d.openingHours = t.opening_hours.slice(0, 120);
  const web = t.website ?? t["contact:website"];
  if (web && /^https?:\/\//.test(web)) d.website = web.slice(0, 200);
  else if (t.wikipedia) {
    const [lang, title] = t.wikipedia.split(":");
    if (lang && title) d.website = `https://${lang}.wikipedia.org/wiki/${encodeURIComponent(title.replace(/ /g, "_"))}`;
  }
  if (t.outdoor_seating === "yes") d.terrace = true;
  if (t.wikidata || t.wikipedia) d.notable = true;
  const address = addressLine(t);
  if (address) d.address = address;
  const coord: LngLat | null = el.lat != null && el.lon != null ? [el.lon, el.lat] : el.center ? [el.center.lon, el.center.lat] : null;
  return { details: d, coord, name: t.name };
}

export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const osm = q.get("osm");
  const lat = Number(q.get("lat"));
  const lon = Number(q.get("lon"));
  const name = (q.get("name") ?? "").trim().slice(0, 80);

  let query: string;
  let key: string;
  const m = osm?.match(/^(node|way|relation)\/(\d+)$/);
  if (m) {
    key = osm!;
    query = `[out:json][timeout:8];${m[1]}(${m[2]});out tags center 1;`;
  } else if (Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180) {
    key = `${lat.toFixed(5)},${lon.toFixed(5)}|${name.toLowerCase()}`;
    const esc = name.replace(/[\\"]/g, "").replace(/[.*+?^${}()|[\]]/g, "\\\\$&");
    // Met naam: dat object; zonder naam: wat er het dichtst bij ligt met een herkenbaar label.
    query = name
      ? `[out:json][timeout:8];nwr(around:80,${lat},${lon})["name"~"^${esc}$",i];out tags center 5;`
      : `[out:json][timeout:8];nwr(around:25,${lat},${lon})[~"^(amenity|tourism|historic|leisure)$"~"."];out tags center 5;`;
  } else {
    return NextResponse.json({ error: "bad request" }, { status: 400 });
  }

  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return NextResponse.json(hit.v);

  try {
    const els = (await overpass(query)).filter((e) => e.tags);
    if (!els.length) {
      const v = { found: false };
      cache.set(key, { at: Date.now(), v });
      return NextResponse.json(v);
    }
    // Dichtstbijzijnde kiezen.
    const dist = (e: El) => {
      const c = e.lat != null ? [e.lon!, e.lat] : e.center ? [e.center.lon, e.center.lat] : [lon, lat];
      return (c[0] - lon) ** 2 + (c[1] - lat) ** 2;
    };
    const best = m ? els[0] : [...els].sort((a, b) => dist(a) - dist(b))[0];
    const v = { found: true, ...toDetails(best) };
    cache.set(key, { at: Date.now(), v });
    if (cache.size > 2000) cache.delete(cache.keys().next().value as string);
    return NextResponse.json(v, { headers: { "Cache-Control": "public, max-age=3600" } });
  } catch {
    return NextResponse.json({ found: false, error: "unavailable" }, { status: 200 });
  }
}
