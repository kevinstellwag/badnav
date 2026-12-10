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
  return atDistance(line, acc, Math.max(0, Math.min(1, t)) * total);
}

/** Punt op `d` meter langs een lijn (met voorberekende cumulatieve afstanden). */
export function atDistance(line: LngLat[], acc: number[], d: number): { point: LngLat; heading: number; index: number } {
  if (line.length < 2) return { point: line[0], heading: 0, index: 0 };
  const target = Math.max(0, Math.min(acc[acc.length - 1], d));
  let lo = 1;
  let hi = acc.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (acc[mid] < target) lo = mid + 1;
    else hi = mid;
  }
  const i = lo;
  const a = line[i - 1];
  const b = line[i];
  const seg = acc[i] - acc[i - 1] || 1;
  const f = (target - acc[i - 1]) / seg;
  const point: LngLat = [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
  const back = line[Math.max(0, i - 3)];
  const fwd = line[Math.min(line.length - 1, i + 2)];
  return { point, heading: bearing(back, fwd), index: i - 1 };
}

/**
 * Dichtstbijzijnde punt op een lijn. Zoekt eerst rond `hint` (snel tijdens
 * navigatie), en valt terug op de hele lijn als dat niets goeds oplevert.
 */
export function nearestOnLine(
  line: LngLat[],
  acc: number[],
  p: LngLat,
  hint = -1,
): { index: number; along: number; distance: number; point: LngLat } {
  const scan = (from: number, to: number) => {
    let best = { index: 0, along: 0, distance: Infinity, point: line[0] };
    const cos = Math.cos(toRad(p[1]));
    for (let i = Math.max(0, from); i < Math.min(line.length - 1, to); i++) {
      const a = line[i];
      const b = line[i + 1];
      // Lokale vlakke benadering in meters.
      const ax = (a[0] - p[0]) * cos;
      const ay = a[1] - p[1];
      const bx = (b[0] - p[0]) * cos;
      const by = b[1] - p[1];
      const dx = bx - ax;
      const dy = by - ay;
      const len2 = dx * dx + dy * dy || 1e-18;
      const t = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len2));
      const q: LngLat = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
      const d = haversine(q, p);
      if (d < best.distance) best = { index: i, along: acc[i] + (acc[i + 1] - acc[i]) * t, distance: d, point: q };
    }
    return best;
  };
  if (hint >= 0) {
    const local = scan(hint - 30, hint + 400);
    if (local.distance < 60) return local;
  }
  return scan(0, line.length);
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

/** Verschil tussen twee koersen, -180..180. */
export function angleDiff(a: number, b: number) {
  return ((b - a + 540) % 360) - 180;
}

/** Progress (0..1) van p tussen start en eind, grof op basis van afstanden. */
export function progress(start: LngLat, end: LngLat, p: LngLat): number {
  const a = haversine(start, p);
  const b = haversine(p, end);
  return a / (a + b || 1);
}
