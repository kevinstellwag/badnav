import type { LngLat, TrafficEvent, TrafficKind } from "./types";

/**
 * Parser voor NDW "Actueel beeld" (DATEX II v3): files, ongevallen, afsluitingen.
 * Alleen op de server gebruikt.
 */

/** Ruim om Nederland heen (NDW dekt alleen Nederland). */
export const NL = { minLon: 3.2, minLat: 50.7, maxLon: 7.3, maxLat: 53.7 };

/* ------------------------------------------------------------- XML-hulpjes */
// Het bestand is groot en simpel genoeg voor reguliere expressies op de lokale tagnaam
// (zonder namespace-voorvoegsel). Dat is sneller en kleiner dan een volledige XML-parser.

const tagRe = (name: string) => new RegExp(`<(?:[\\w-]+:)?${name}\\b[^>]*>([^<]*)</(?:[\\w-]+:)?${name}>`, "g");
const first = (xml: string, name: string) => {
  const m = tagRe(name).exec(xml);
  return m ? decode(m[1].trim()) : undefined;
};
const all = (xml: string, name: string) => [...xml.matchAll(tagRe(name))].map((m) => decode(m[1].trim()));
const decode = (s: string) =>
  s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");

export const inNL = (lon: number, lat: number) => lon > NL.minLon && lon < NL.maxLon && lat > NL.minLat && lat < NL.maxLat;

/** GML posList: "lat lon lat lon …" (soms lon lat). We herkennen de volgorde aan Nederland. */
function parsePosList(s: string, dim = 2): LngLat[] {
  const n = s.split(/[\s,]+/).map(Number).filter((x) => Number.isFinite(x));
  if (n.length < 2 * dim) return [];
  const latFirst = n[0] > 49 && n[0] < 55;
  const out: LngLat[] = [];
  for (let i = 0; i + 1 < n.length; i += dim) {
    const [lon, lat] = latFirst ? [n[i + 1], n[i]] : [n[i], n[i + 1]];
    if (inNL(lon, lat)) out.push([+lon.toFixed(5), +lat.toFixed(5)]);
  }
  return out;
}

function lengthOf(line: LngLat[]) {
  let d = 0;
  for (let i = 1; i < line.length; i++) {
    const [a, b] = [line[i - 1], line[i]];
    const x = (b[0] - a[0]) * Math.cos(((a[1] + b[1]) / 2) * (Math.PI / 180));
    const y = b[1] - a[1];
    d += Math.hypot(x, y) * 111_320;
  }
  return d;
}

/** Hooguit n punten, begin en eind altijd mee. */
function thin(line: LngLat[], n: number) {
  if (line.length <= n) return line;
  const step = (line.length - 1) / (n - 1);
  return Array.from({ length: n }, (_, i) => line[Math.round(i * step)]);
}

function kindOf(type: string, rec: string): TrafficKind | null {
  switch (type) {
    case "AbnormalTraffic": {
      const t = first(rec, "abnormalTrafficType") ?? "";
      return t === "slowTraffic" ? "slow" : "jam";
    }
    case "Accident":
    case "VehicleObstruction":
      return "accident";
    case "RoadOrCarriagewayOrLaneManagement": {
      const t = first(rec, "roadOrCarriagewayOrLaneManagementType") ?? "";
      return /roadClosed|carriagewayClosures|closedPermanentlyForTheWinter/.test(t) ? "closure" : null;
    }
    case "MaintenanceWorks":
    case "ConstructionWorks":
    case "Roadworks":
      return "roadworks";
    case "GeneralObstruction":
    case "AnimalPresenceObstruction":
    case "EnvironmentalObstruction":
    case "InfrastructureDamageObstruction":
    case "PoorEnvironmentConditions":
      return "hazard";
    default:
      return null;
  }
}

function isActive(rec: string, now: number) {
  const status = first(rec, "validityStatus");
  if (status === "suspended") return false;
  if (status === "active") return true;
  const start = Date.parse(first(rec, "overallStartTime") ?? "");
  const end = Date.parse(first(rec, "overallEndTime") ?? "");
  if (Number.isFinite(start) && start > now) return false;
  if (Number.isFinite(end) && end < now) return false;
  return true;
}

/** Wat er in het bestand zat: om te controleren of de echte data goed binnenkomt. */
export interface ParseStats {
  records: number;
  byType: Record<string, number>;
  inactive: number;
  noCoordinates: number;
  kept: number;
}

/** Alle posLists met hun srsDimension (2 of 3 getallen per punt). */
function posLists(rec: string): LngLat[][] {
  const re = /<(?:[\w-]+:)?posList\b([^>]*)>([^<]*)<\/(?:[\w-]+:)?posList>/g;
  return [...rec.matchAll(re)].map((m) => {
    const dim = Number(/srsDimension="(\d)"/.exec(m[1])?.[1] ?? /srsDimension="(\d)"/.exec(rec)?.[1] ?? 2);
    return parsePosList(m[2], dim === 3 ? 3 : 2);
  });
}

export function parseSituations(xml: string, now = Date.now(), stats?: ParseStats): TrafficEvent[] {
  const out: TrafficEvent[] = [];
  const recRe = /<(?:[\w-]+:)?situationRecord\b([^>]*)>([\s\S]*?)<\/(?:[\w-]+:)?situationRecord>/g;
  for (const m of xml.matchAll(recRe)) {
    const attrs = m[1];
    const rec = m[2];
    const type = /xsi:type="(?:[\w-]+:)?(\w+)"/.exec(attrs)?.[1] ?? "";
    if (stats) {
      stats.records++;
      stats.byType[type || "?"] = (stats.byType[type || "?"] ?? 0) + 1;
    }
    const kind = kindOf(type, rec);
    if (!kind) continue;
    if (!isActive(rec, now)) {
      if (stats) stats.inactive++;
      continue;
    }
    const id = /\bid="([^"]+)"/.exec(attrs)?.[1] ?? `${type}-${out.length}`;

    // Locatie: lijnstukken (posList) en/of losse punten (latitude/longitude).
    const lines = posLists(rec).filter((l) => l.length >= 2);
    const line = lines.sort((a, b) => lengthOf(b) - lengthOf(a))[0];
    const lats = all(rec, "latitude").map(Number);
    const lons = all(rec, "longitude").map(Number);
    let point: LngLat | undefined = line ? line[0] : undefined;
    if (!point && lats.length && lons.length && inNL(lons[0], lats[0])) point = [+lons[0].toFixed(5), +lats[0].toFixed(5)];
    if (!point) {
      // Alleen een VILD/ALERT-C-code: zonder die tabel niet op de kaart te zetten.
      if (stats) stats.noCoordinates++;
      continue;
    }
    if (stats) stats.kept++;

    const queue = Number(first(rec, "queueLength"));
    const delay = Number(first(rec, "delayTimeValue"));
    const road = first(rec, "roadNumber") ?? first(rec, "roadName");
    out.push({
      id,
      kind,
      point,
      line: line ? thin(line, 80) : undefined,
      road: road?.slice(0, 30) || undefined,
      length: Number.isFinite(queue) && queue > 0 ? queue : line ? Math.round(lengthOf(line)) : undefined,
      delay: Number.isFinite(delay) && delay > 0 ? Math.round(delay) : undefined,
    });
  }
  return out;
}

