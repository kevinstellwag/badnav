import { NextResponse } from "next/server";
import type { Place } from "@/lib/types";

export const dynamic = "force-dynamic";

const NOMINATIM = "https://nominatim.openstreetmap.org";
const USER_AGENT = `DeSlechtsteRoute/0.1 (hobbyproject; ${process.env.CONTACT_INFO ?? "geen contact opgegeven"})`;

// Kleine cache + throttle per serverinstantie: Nominatim staat max. 1 request/seconde toe.
const cache = new Map<string, { at: number; data: Place[] }>();
const CACHE_MS = 1000 * 60 * 30;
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

interface NominatimItem {
  lat: string;
  lon: string;
  name?: string;
  display_name: string;
  address?: Record<string, string>;
}

function toPlace(item: NominatimItem): Place {
  const a = item.address ?? {};
  const road = a.road ? `${a.road}${a.house_number ? " " + a.house_number : ""}` : undefined;
  const town = a.city ?? a.town ?? a.village ?? a.hamlet ?? a.municipality;
  const label = item.name || road || town || item.display_name.split(",")[0];
  const subParts = [label === road ? undefined : road, town, a.country_code === "nl" ? undefined : a.country]
    .filter((x) => x && x !== label);
  const sub = subParts.length ? subParts.join(", ") : item.display_name.split(",").slice(1, 3).join(",").trim();
  return { label, sub, coord: [parseFloat(item.lon), parseFloat(item.lat)] };
}

async function callNominatim(url: URL, lang = "nl,en"): Promise<unknown> {
  await throttle();
  const res = await fetch(url, {
    headers: { "User-Agent": USER_AGENT, "Accept-Language": lang },
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw new Error(`Nominatim ${res.status}`);
  return res.json();
}

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const q = searchParams.get("q")?.trim();
  const lat = parseFloat(searchParams.get("lat") ?? "");
  const lon = parseFloat(searchParams.get("lon") ?? "");
  const reverse = searchParams.get("reverse") === "1";
  const lang = searchParams.get("lang") === "en" ? "en,nl" : "nl,en";

  try {
    if (reverse) {
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
        return NextResponse.json({ error: "lat/lon ontbreekt" }, { status: 400 });
      }
      const key = `r:${lang}:${lat.toFixed(4)},${lon.toFixed(4)}`;
      const hit = cache.get(key);
      if (hit && Date.now() - hit.at < CACHE_MS) return NextResponse.json({ results: hit.data });

      const url = new URL(`${NOMINATIM}/reverse`);
      url.search = new URLSearchParams({
        format: "jsonv2",
        lat: String(lat),
        lon: String(lon),
        zoom: "17",
        addressdetails: "1",
      }).toString();
      const item = (await callNominatim(url, lang)) as NominatimItem & { error?: string };
      const data: Place[] = item && !item.error ? [toPlace(item)] : [];
      cache.set(key, { at: Date.now(), data });
      return NextResponse.json({ results: data });
    }

    if (!q || q.length < 3) return NextResponse.json({ results: [] });
    const key = `s:${lang}:${q.toLowerCase()}:${Number.isFinite(lat) ? lat.toFixed(1) + "," + lon.toFixed(1) : ""}`;
    const hit = cache.get(key);
    if (hit && Date.now() - hit.at < CACHE_MS) return NextResponse.json({ results: hit.data });

    const params = new URLSearchParams({
      format: "jsonv2",
      q,
      limit: "6",
      addressdetails: "1",
      dedupe: "1",
    });
    if (Number.isFinite(lat) && Number.isFinite(lon)) {
      // Resultaten in de buurt voorrang geven, zonder ze uit te sluiten.
      const d = 1.5;
      params.set("viewbox", `${lon - d},${lat + d},${lon + d},${lat - d}`);
      params.set("bounded", "0");
    }
    const url = new URL(`${NOMINATIM}/search`);
    url.search = params.toString();
    const items = (await callNominatim(url, lang)) as NominatimItem[];
    const data = items.map(toPlace);
    cache.set(key, { at: Date.now(), data });
    if (cache.size > 500) cache.delete(cache.keys().next().value as string);
    return NextResponse.json({ results: data });
  } catch (e) {
    return NextResponse.json(
      { results: [], error: e instanceof Error ? e.message : "Zoeken mislukt" },
      { status: 502 },
    );
  }
}
