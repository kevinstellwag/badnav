import { gunzipSync } from "node:zlib";
import { NL, parseSituations, type ParseStats } from "@/lib/ndw";
import type { LngLat, TrafficEvent, TrafficKind } from "@/lib/types";

/**
 * Actuele files, ongevallen en afsluitingen in Nederland.
 *
 * Bron: NDW open data, "Actueel beeld" (DATEX II v3). Gratis, zonder sleutel, elke minuut ververst.
 * We halen het bestand hoogstens eens per 90 seconden op en geven per aanvraag alleen terug
 * wat binnen het gevraagde kader valt.
 */

export const runtime = "nodejs";
export const maxDuration = 20;

const SOURCE = "https://opendata.ndw.nu/actueel_beeld.xml.gz";
const TTL_MS = 90_000;

type Cache = { at: number; events: TrafficEvent[]; stats: ParseStats; bytes: number } | null;
const g = globalThis as unknown as { __ndw?: Cache; __ndwLoading?: Promise<TrafficEvent[]> | null };

async function load(): Promise<TrafficEvent[]> {
  const cached = g.__ndw;
  if (cached && Date.now() - cached.at < TTL_MS) return cached.events;
  if (g.__ndwLoading) return g.__ndwLoading;
  g.__ndwLoading = (async () => {
    try {
      const res = await fetch(SOURCE, { cache: "no-store", signal: AbortSignal.timeout(12_000) });
      if (!res.ok) throw new Error(`NDW ${res.status}`);
      const buf = Buffer.from(await res.arrayBuffer());
      // Soms pakt fetch het al uit (Content-Encoding), soms niet: kijk naar de gzip-handtekening.
      const xml = (buf[0] === 0x1f && buf[1] === 0x8b ? gunzipSync(buf) : buf).toString("utf8");
      const stats: ParseStats = { records: 0, byType: {}, inactive: 0, noCoordinates: 0, kept: 0 };
      const events = parseSituations(xml, Date.now(), stats);
      g.__ndw = { at: Date.now(), events, stats, bytes: xml.length };
      return events;
    } catch (e) {
      // Oude gegevens (tot 15 minuten) zijn beter dan niks.
      if (cached && Date.now() - cached.at < 15 * 60_000) return cached.events;
      throw e;
    } finally {
      g.__ndwLoading = null;
    }
  })();
  return g.__ndwLoading;
}

export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;

  // Controle: /api/traffic?stats=1 laat zien wat er uit het NDW-bestand kwam.
  if (q.has("stats")) {
    try {
      const events = await load();
      const c = g.__ndw;
      const perKind: Record<string, number> = {};
      for (const e of events) perKind[e.kind] = (perKind[e.kind] ?? 0) + 1;
      return Response.json({
        ok: true,
        fetchedAt: c ? new Date(c.at).toISOString() : null,
        xmlChars: c?.bytes ?? null,
        parsed: c?.stats ?? null,
        perKind,
        withLine: events.filter((e) => e.line).length,
        example: events.find((e) => e.kind === "jam") ?? events[0] ?? null,
      });
    } catch (e) {
      return Response.json({ ok: false, error: String((e as Error).message ?? e) }, { status: 502 });
    }
  }

  const b = (q.get("bbox") ?? "").split(",").map(Number);
  if (b.length !== 4 || b.some((x) => !Number.isFinite(x))) return Response.json({ error: "bbox" }, { status: 400 });
  const [minLon, minLat, maxLon, maxLat] = b;
  const covered = !(maxLon < NL.minLon || minLon > NL.maxLon || maxLat < NL.minLat || minLat > NL.maxLat);
  if (!covered) return Response.json({ covered: false, events: [] });

  try {
    const events = await load();
    const inBox = (p: LngLat) => p[0] >= minLon && p[0] <= maxLon && p[1] >= minLat && p[1] <= maxLat;
    const hit = events.filter((e) => inBox(e.point) || e.line?.some(inBox));
    // Belangrijkste eerst, en niet eindeloos veel.
    const rank: Record<TrafficKind, number> = { jam: 0, closure: 1, accident: 2, slow: 3, hazard: 4, roadworks: 5 };
    hit.sort((x, y) => rank[x.kind] - rank[y.kind]);
    return Response.json(
      { covered: true, updatedAt: g.__ndw?.at ?? Date.now(), events: hit.slice(0, 400) },
      { headers: { "Cache-Control": "public, s-maxage=60, stale-while-revalidate=60" } },
    );
  } catch {
    return Response.json({ covered: true, events: [], degraded: true }, { status: 200 });
  }
}
