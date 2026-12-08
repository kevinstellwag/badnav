import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";
export const maxDuration = 25;

/**
 * POST /api/maxspeed  { nodes: number[] }  →  { maxspeeds: (number | null)[] }
 *
 * De publieke OSRM-server levert geen maximumsnelheden. Wel de OSM-node-ID's
 * langs de route. Hier zoeken we via Overpass de wegen op die precies die
 * nodes bevatten en lezen hun `maxspeed`-tag. Resultaat: km/u per segment
 * (tussen node i en i+1), of null als het onbekend is.
 */

const MIRRORS = [
  "https://overpass-api.de/api/interpreter",
  "https://overpass.kumi.systems/api/interpreter",
  "https://overpass.private.coffee/api/interpreter",
];
const MAX_NODES = 8000;
const KMH_PER_MPH = 1.609344;

/** Impliciete limieten (`NL:rural`, `GB:nsl_single`, …) in km/u. */
const IMPLICIT: Record<string, number> = {
  urban: 50,
  "NL:rural": 80,
  "NL:motorway": 100,
  "NL:trunk": 100,
  "BE:rural": 90,
  "BE-VLG:rural": 70,
  "BE-WAL:rural": 90,
  "BE:motorway": 120,
  "DE:rural": 100,
  "AT:rural": 100,
  "AT:motorway": 130,
  "FR:rural": 80,
  "FR:motorway": 130,
  "CH:rural": 80,
  "CH:motorway": 120,
  "LU:rural": 90,
  "LU:motorway": 130,
  "IT:rural": 90,
  "IT:motorway": 130,
  "ES:rural": 90,
  "ES:motorway": 120,
  "DK:rural": 80,
  "DK:motorway": 130,
  "GB:nsl_single": Math.round(60 * KMH_PER_MPH),
  "GB:nsl_dual": Math.round(70 * KMH_PER_MPH),
  "GB:motorway": Math.round(70 * KMH_PER_MPH),
  "GB:urban": Math.round(30 * KMH_PER_MPH),
  "IE:rural": 80,
  "IE:motorway": 120,
};

/** `maxspeed`-tag → km/u, of null als het geen vaste limiet is (none, signals, walk, variabel). */
function parseMaxspeed(raw: string | undefined): number | null {
  if (!raw) return null;
  const v = raw.trim();
  const mph = /^(\d+(?:\.\d+)?)\s*mph$/i.exec(v);
  if (mph) return Math.round(parseFloat(mph[1]) * KMH_PER_MPH);
  const num = /^(\d+(?:\.\d+)?)(\s*km\/h)?$/i.exec(v);
  if (num) return Math.round(parseFloat(num[1]));
  const zone = /^[A-Z]{2}(?:-[A-Z]+)?:zone:?(\d+)$/i.exec(v);
  if (zone) return parseInt(zone[1], 10);
  if (IMPLICIT[v] != null) return IMPLICIT[v];
  if (/^[A-Z]{2}(?:-[A-Z]+)?:urban$/i.test(v)) return v.startsWith("GB") ? IMPLICIT["GB:urban"] : IMPLICIT.urban;
  if (/:living_street$/i.test(v)) return 15;
  return null;
}

const cache = new Map<string, { at: number; data: (number | null)[] }>();
const CACHE_MS = 1000 * 60 * 30;

function hash(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return (h >>> 0).toString(36) + ":" + s.length;
}

async function runOverpass(query: string): Promise<{ type: string; nodes?: number[]; tags?: Record<string, string> }[]> {
  let lastErr: unknown;
  const budgets = [10000, 6000, 5000];
  for (let i = 0; i < MIRRORS.length; i++) {
    try {
      const res = await fetch(MIRRORS[i], {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded", "User-Agent": "DeSlechtsteRoute/0.2" },
        body: "data=" + encodeURIComponent(query),
        signal: AbortSignal.timeout(budgets[i]),
      });
      if (!res.ok) throw new Error(`Overpass ${res.status}`);
      const json = (await res.json()) as { elements?: { type: string; nodes?: number[]; tags?: Record<string, string> }[] };
      return json.elements ?? [];
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error("Overpass unreachable");
}

export async function POST(req: Request) {
  let nodes: number[];
  try {
    const body = (await req.json()) as { nodes?: unknown };
    nodes = Array.isArray(body.nodes) ? body.nodes.map(Number).filter((n) => Number.isFinite(n)) : [];
  } catch {
    return NextResponse.json({ error: "Invalid body" }, { status: 400 });
  }
  const segs = Math.max(0, nodes.length - 1);
  const empty = Array(segs).fill(null);
  if (nodes.length < 2) return NextResponse.json({ maxspeeds: empty, known: 0 });

  const key = hash(nodes.join(","));
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return NextResponse.json({ maxspeeds: hit.data, known: hit.data.filter((x) => x != null).length });

  // Unieke, echte OSM-node-ID's (OSRM gebruikt soms 0 of negatieve ID's voor tussenpunten).
  const unique = [...new Set(nodes.filter((n) => n > 0))].slice(0, MAX_NODES);
  if (!unique.length) return NextResponse.json({ maxspeeds: empty, known: 0 });

  const query = `[out:json][timeout:20];node(id:${unique.join(",")});way(bn)["highway"]["maxspeed"];out body qt;`;

  try {
    const ways = await runOverpass(query);
    // Elk opeenvolgend nodepaar van een weg krijgt de limiet van die weg (beide richtingen).
    const pair = new Map<string, number>();
    for (const w of ways) {
      const limit = parseMaxspeed(w.tags?.maxspeed);
      if (limit == null || !w.nodes) continue;
      for (let i = 0; i < w.nodes.length - 1; i++) {
        pair.set(`${w.nodes[i]}-${w.nodes[i + 1]}`, limit);
        pair.set(`${w.nodes[i + 1]}-${w.nodes[i]}`, limit);
      }
    }
    const maxspeeds: (number | null)[] = [];
    for (let i = 0; i < segs; i++) {
      const a = nodes[i];
      const b = nodes[i + 1];
      // Zelfde node (bij legovergang): neem de vorige waarde over.
      maxspeeds.push(a === b ? (maxspeeds[i - 1] ?? null) : (pair.get(`${a}-${b}`) ?? null));
    }
    cache.set(key, { at: Date.now(), data: maxspeeds });
    if (cache.size > 100) cache.delete(cache.keys().next().value as string);
    return NextResponse.json({ maxspeeds, known: maxspeeds.filter((x) => x != null).length });
  } catch {
    // Geen data = geen straf. Precies zoals bedoeld.
    return NextResponse.json({ maxspeeds: empty, known: 0, degraded: true });
  }
}
