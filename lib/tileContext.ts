import { VectorTile } from "@mapbox/vector-tile";
import Pbf from "pbf";
import type { LngLat } from "./types";

/**
 * Omgeving van de route uit de kaarttegels van OpenFreeMap (OpenMapTiles-schema).
 *
 * Waarom tegels in plaats van Overpass: de tegels liggen op een CDN (snel, altijd bereikbaar) en
 * bevatten echte vlakken. Daarmee weten we of een café óp een bedrijventerrein ligt, niet alleen
 * of het "in de buurt van het midden" van een terrein ligt. Per tegel tekenen we een raster van
 * 128 × 128 cellen met wat er ligt (water, groen, open land, woonwijk, industrie).
 */

const TILEJSON = "https://tiles.openfreemap.org/planet";
const GRID = 128;

const WATER = 1;
const GREEN = 2;
const OPEN = 4; // weiland, akkers: open landschap
const URBAN = 8; // woonwijk
const BAD = 16; // industrie, bedrijven, winkelcentra, spoorterrein

/** Wat "lelijk" is voor een mooie route of stop. */
const BAD_LANDUSE = new Set(["industrial", "commercial", "retail", "garages", "railway", "military", "quarry", "bus_station"]);
const GREEN_LANDCOVER = new Set(["wood", "wetland", "sand"]);
const GREEN_GRASS_SUB = new Set(["heath", "grassland", "nature_reserve", "park", "village_green", "scrub", "fell"]);
const OPEN_LANDCOVER = new Set(["farmland", "grass"]);

export interface Named {
  name: string;
  kind: "water" | "nature";
  coord: LngLat;
  big: boolean;
}

interface Tile {
  z: number;
  x: number;
  y: number;
  grid: Uint8Array;
}

let template: Promise<string | null> | null = null;
async function tileUrl(): Promise<string | null> {
  if (!template) {
    template = fetch(TILEJSON)
      .then((r) => (r.ok ? r.json() : null))
      .then((j: { tiles?: string[] } | null) => j?.tiles?.[0] ?? null)
      .catch(() => null);
    template.then((t) => {
      if (!t) template = null;
    });
  }
  return template;
}

/* ---------------------------------------------------------- Projectie */

const lng2x = (lng: number, z: number) => ((lng + 180) / 360) * 2 ** z;
const lat2y = (lat: number, z: number) => {
  const r = (lat * Math.PI) / 180;
  return ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * 2 ** z;
};
const x2lng = (x: number, z: number) => (x / 2 ** z) * 360 - 180;
const y2lat = (y: number, z: number) => {
  const n = Math.PI - (2 * Math.PI * y) / 2 ** z;
  return (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
};
/** Breedte van één rastercel in meters. */
const cellMeters = (z: number, lat: number) => (40075016 * Math.cos((lat * Math.PI) / 180)) / 2 ** z / GRID;

/* ------------------------------------------------------------- Raster */

type Ring = { x: number; y: number }[];

/** Vlak vullen (even-oneven, dus gaten blijven open) op de middens van de cellen. */
function fillPolygon(grid: Uint8Array, rings: Ring[], extent: number, flag: number) {
  const s = extent / GRID;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const r of rings) for (const p of r) {
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  const r0 = Math.max(0, Math.floor(minY / s));
  const r1 = Math.min(GRID - 1, Math.ceil(maxY / s));
  const xs: number[] = [];
  for (let row = r0; row <= r1; row++) {
    const cy = (row + 0.5) * s;
    xs.length = 0;
    for (const ring of rings) {
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const a = ring[i];
        const b = ring[j];
        if (a.y > cy !== b.y > cy) xs.push(a.x + ((cy - a.y) / (b.y - a.y)) * (b.x - a.x));
      }
    }
    if (xs.length < 2) continue;
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const c0 = Math.max(0, Math.ceil(xs[k] / s - 0.5));
      const c1 = Math.min(GRID - 1, Math.floor(xs[k + 1] / s - 0.5));
      for (let c = c0; c <= c1; c++) grid[row * GRID + c] |= flag;
    }
  }
}

/** Lijn (rivier, kanaal) op het raster: elke cel waar hij doorheen gaat. */
function drawLine(grid: Uint8Array, line: Ring, extent: number, flag: number) {
  const s = extent / GRID;
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1];
    const b = line[i];
    const steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / (s / 2)));
    for (let k = 0; k <= steps; k++) {
      const x = Math.floor((a.x + ((b.x - a.x) * k) / steps) / s);
      const y = Math.floor((a.y + ((b.y - a.y) * k) / steps) / s);
      if (x >= 0 && y >= 0 && x < GRID && y < GRID) grid[y * GRID + x] |= flag;
    }
  }
}

function decode(buf: ArrayBuffer, z: number, x: number, y: number, named: Named[]): Tile {
  const vt = new VectorTile(new Pbf(new Uint8Array(buf)));
  const grid = new Uint8Array(GRID * GRID);
  const toLngLat = (p: { x: number; y: number }, extent: number): LngLat => [x2lng(x + p.x / extent, z), y2lat(y + p.y / extent, z)];
  const each = (layer: string, fn: (props: Record<string, unknown>, geom: Ring[], type: number, extent: number) => void) => {
    const l = vt.layers[layer];
    if (!l) return;
    for (let i = 0; i < l.length; i++) {
      const f = l.feature(i);
      fn(f.properties, f.loadGeometry() as Ring[], f.type, l.extent);
    }
  };

  // Volgorde: eerst grote, zachte lagen; "lelijk" en water winnen niet, ze tellen allemaal mee.
  each("landcover", (p, g, type, ext) => {
    if (type !== 3) return;
    const cls = String(p.class ?? "");
    const sub = String(p.subclass ?? "");
    if (GREEN_LANDCOVER.has(cls) || (cls === "grass" && GREEN_GRASS_SUB.has(sub))) fillPolygon(grid, g, ext, GREEN);
    else if (OPEN_LANDCOVER.has(cls)) fillPolygon(grid, g, ext, OPEN);
  });
  each("park", (p, g, type, ext) => {
    if (type === 3) fillPolygon(grid, g, ext, GREEN);
    const name = p.name ? String(p.name) : "";
    if (name && type === 3) {
      const ring = g[0];
      const step = Math.max(1, Math.floor(ring.length / 8));
      const cls = String(p.class ?? "");
      for (let i = 0; i < ring.length; i += step) named.push({ name, kind: "nature", coord: toLngLat(ring[i], ext), big: /national_park|nature_reserve|protected_area/.test(cls) });
    }
  });
  each("landuse", (p, g, type, ext) => {
    if (type !== 3) return;
    const cls = String(p.class ?? "");
    if (BAD_LANDUSE.has(cls)) fillPolygon(grid, g, ext, BAD);
    else if (cls === "residential") fillPolygon(grid, g, ext, URBAN);
    else if (cls === "cemetery") fillPolygon(grid, g, ext, GREEN);
  });
  each("water", (_p, g, type, ext) => {
    if (type === 3) fillPolygon(grid, g, ext, WATER);
  });
  each("waterway", (p, g, type, ext) => {
    const cls = String(p.class ?? "");
    if (type !== 2 || !/^(river|canal)$/.test(cls)) return;
    for (const line of g) drawLine(grid, line, ext, WATER);
    const name = p.name ? String(p.name) : "";
    if (name) for (const line of g) {
      const step = Math.max(1, Math.floor(line.length / 6));
      for (let i = 0; i < line.length; i += step) named.push({ name, kind: "water", coord: toLngLat(line[i], ext), big: cls === "river" });
    }
  });
  each("water_name", (p, g, _type, ext) => {
    const name = p.name ? String(p.name) : "";
    if (!name) return;
    for (const part of g) if (part[0]) named.push({ name, kind: "water", coord: toLngLat(part[0], ext), big: /lake|sea|ocean|bay/.test(String(p.class ?? "")) });
  });
  return { z, x, y, grid };
}

/* ------------------------------------------------------------ Context */

export class TileContext {
  private tiles = new Map<string, Tile>();
  readonly named: Named[] = [];
  private zooms: number[] = [];

  get size() {
    return this.tiles.size;
  }

  /** Tegels laden (die we nog niet hebben). Faalt nooit: wat niet lukt, ontbreekt gewoon. */
  async load(keys: { z: number; x: number; y: number }[], signal?: AbortSignal): Promise<void> {
    const url = await tileUrl();
    if (!url) return;
    const todo = keys.filter((k) => !this.tiles.has(`${k.z}/${k.x}/${k.y}`));
    await Promise.all(
      todo.map(async ({ z, x, y }) => {
        try {
          const res = await fetch(url.replace("{z}", String(z)).replace("{x}", String(x)).replace("{y}", String(y)), { signal });
          if (!res.ok) return;
          const tile = decode(await res.arrayBuffer(), z, x, y, this.named);
          this.tiles.set(`${z}/${x}/${y}`, tile);
          if (!this.zooms.includes(z)) this.zooms = [...this.zooms, z].sort((a, b) => b - a);
        } catch (e) {
          if ((e as Error).name === "AbortError") throw e;
        }
      }),
    );
  }

  /** De fijnste geladen tegel waar dit punt in valt. */
  private tileAt(p: LngLat): { t: Tile; cx: number; cy: number } | null {
    for (const z of this.zooms) {
      const fx = lng2x(p[0], z);
      const fy = lat2y(p[1], z);
      const t = this.tiles.get(`${z}/${Math.floor(fx)}/${Math.floor(fy)}`);
      if (t) return { t, cx: Math.floor((fx - t.x) * GRID), cy: Math.floor((fy - t.y) * GRID) };
    }
    return null;
  }

  /** Afstand (m) tot iets van deze soort: 0 = erin, Infinity = niet binnen maxM (of onbekend). */
  distance(p: LngLat, flag: number, maxM: number): number {
    const hit = this.tileAt(p);
    if (!hit) return Infinity;
    const { t, cx, cy } = hit;
    const cm = cellMeters(t.z, p[1]);
    const R = Math.min(24, Math.ceil(maxM / cm));
    let best = Infinity;
    for (let r = 0; r <= R; r++) {
      // Ring van cellen op afstand r; stoppen zodra er niets dichterbij meer kan komen.
      if (r * cm - cm > best) break;
      for (let dy = -r; dy <= r; dy++)
        for (let dx = -r; dx <= r; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
          const x = cx + dx;
          const y = cy + dy;
          if (x < 0 || y < 0 || x >= GRID || y >= GRID) continue;
          if (t.grid[y * GRID + x] & flag) {
            const d = r === 0 ? 0 : Math.max(0, Math.hypot(dx, dy) * cm - cm / 2);
            if (d < best) best = d;
          }
        }
    }
    return best <= maxM ? best : Infinity;
  }

  /** Weten we iets over dit punt (ligt er een tegel)? */
  covers(p: LngLat): boolean {
    return this.tileAt(p) != null;
  }

  water(p: LngLat, m: number) {
    return this.distance(p, WATER, m);
  }
  green(p: LngLat, m: number) {
    return this.distance(p, GREEN, m);
  }
  open(p: LngLat, m: number) {
    return this.distance(p, OPEN, m);
  }
  urban(p: LngLat, m: number) {
    return this.distance(p, URBAN, m);
  }
  bad(p: LngLat, m: number) {
    return this.distance(p, BAD, m);
  }
}

/* --------------------------------------------------------- Welke tegels */

/** Tegels langs een lijn (met wat marge), op een zoomniveau dat past bij de lengte. */
export function corridorTiles(line: LngLat[], lengthM: number, marginM: number): { z: number; x: number; y: number }[] {
  const z = lengthM < 45000 ? 12 : lengthM < 160000 ? 11 : 10;
  const out = new Map<string, { z: number; x: number; y: number }>();
  const lat0 = line[0]?.[1] ?? 52;
  const tileM = (40075016 * Math.cos((lat0 * Math.PI) / 180)) / 2 ** z;
  const reach = marginM / tileM; // marge in tegels
  let lastX = NaN;
  let lastY = NaN;
  for (const [lng, lat] of line) {
    const fx = lng2x(lng, z);
    const fy = lat2y(lat, z);
    if (Math.abs(fx - lastX) < 0.25 && Math.abs(fy - lastY) < 0.25) continue;
    lastX = fx;
    lastY = fy;
    for (let x = Math.floor(fx - reach); x <= Math.floor(fx + reach); x++)
      for (let y = Math.floor(fy - reach); y <= Math.floor(fy + reach); y++) out.set(`${x}/${y}`, { z, x, y });
  }
  return [...out.values()].slice(0, 90);
}

/** Fijne tegels (z14) rond losse punten: om precies te zien waar een stop ligt. */
export function pointTiles(points: LngLat[], max = 36): { z: number; x: number; y: number }[] {
  const z = 14;
  const out = new Map<string, { z: number; x: number; y: number }>();
  for (const [lng, lat] of points) {
    const x = Math.floor(lng2x(lng, z));
    const y = Math.floor(lat2y(lat, z));
    out.set(`${x}/${y}`, { z, x, y });
    if (out.size >= max) break;
  }
  return [...out.values()];
}
