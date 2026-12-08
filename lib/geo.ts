import type { LngLat } from "./types";

const R = 6371000;
const toRad = (d: number) => (d * Math.PI) / 180;
const toDeg = (r: number) => (r * 180) / Math.PI;

/** Afstand in meters tussen twee punten. */
export function haversine(a: LngLat, b: LngLat): number {
  const dLat = toRad(b[1] - a[1]);
  const dLng = toRad(b[0] - a[0]);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a[1])) * Math.cos(toRad(b[1])) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

export function bearing(a: LngLat, b: LngLat): number {
  const φ1 = toRad(a[1]);
  const φ2 = toRad(b[1]);
  const Δλ = toRad(b[0] - a[0]);
  const y = Math.sin(Δλ) * Math.cos(φ2);
  const x = Math.cos(φ1) * Math.sin(φ2) - Math.sin(φ1) * Math.cos(φ2) * Math.cos(Δλ);
  return (toDeg(Math.atan2(y, x)) + 360) % 360;
}

/** Punt op `dist` meter vanaf `from` in richting `brng` (graden). */
export function destination(from: LngLat, brng: number, dist: number): LngLat {
  const δ = dist / R;
  const θ = toRad(brng);
  const φ1 = toRad(from[1]);
  const λ1 = toRad(from[0]);
  const φ2 = Math.asin(Math.sin(φ1) * Math.cos(δ) + Math.cos(φ1) * Math.sin(δ) * Math.cos(θ));
  const λ2 =
    λ1 + Math.atan2(Math.sin(θ) * Math.sin(δ) * Math.cos(φ1), Math.cos(δ) - Math.sin(φ1) * Math.sin(φ2));
  return [((toDeg(λ2) + 540) % 360) - 180, toDeg(φ2)];
}

/** Dunt een lijn uit tot maximaal `max` punten (begin en eind blijven). */
export function thin(line: LngLat[], max: number): LngLat[] {
  if (line.length <= max) return line;
  const out: LngLat[] = [];
  const step = (line.length - 1) / (max - 1);
  for (let i = 0; i < max; i++) out.push(line[Math.round(i * step)]);
  return out;
}

/** Cumulatieve afstanden langs een lijn. */
export function cumulative(line: LngLat[]): number[] {
  const acc = [0];
  for (let i = 1; i < line.length; i++) acc.push(acc[i - 1] + haversine(line[i - 1], line[i]));
  return acc;
}

/** Punt op fractie t (0..1) langs een lijn, plus de lokale rijrichting. */
export function along(line: LngLat[], t: number): { point: LngLat; heading: number } {
  const acc = cumulative(line);
  const total = acc[acc.length - 1] || 1;
  const target = Math.max(0, Math.min(1, t)) * total;
  let i = 1;
  while (i < acc.length - 1 && acc[i] < target) i++;
  const a = line[i - 1];
  const b = line[i] ?? a;
  const seg = acc[i] - acc[i - 1] || 1;
  const f = (target - acc[i - 1]) / seg;
  const point: LngLat = [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
  // Richting over een wat langer stuk, zodat kleine kronkels niet meetellen.
  const back = line[Math.max(0, i - 6)];
  const fwd = line[Math.min(line.length - 1, i + 5)];
  return { point, heading: bearing(back, fwd) };
}

/** Grove "hoe ver langs de route" (0..1) op basis van afstand tot start en eind. */
export function progress(start: LngLat, end: LngLat, p: LngLat): number {
  const a = haversine(start, p);
  const b = haversine(p, end);
  return a / (a + b || 1);
}

export function bounds(points: LngLat[]): [LngLat, LngLat] {
  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  for (const [x, y] of points) {
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  }
  return [
    [minX, minY],
    [maxX, maxY],
  ];
}

export function clamp(v: number, lo: number, hi: number) {
  return Math.max(lo, Math.min(hi, v));
}

export function formatDuration(sec: number): string {
  const min = Math.round(sec / 60);
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m === 0 ? `${h} u` : `${h} u ${m} min`;
}

export function formatDistance(m: number): string {
  if (m < 1000) return `${Math.round(m / 10) * 10} m`;
  const km = m / 1000;
  return `${km.toLocaleString("nl-NL", { maximumFractionDigits: km < 100 ? 1 : 0 })} km`;
}
