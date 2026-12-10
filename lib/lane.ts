import type { LngLat } from "./types";

/**
 * Rijstrook in de rij-weergave: we rijden rechts, dus de auto (en de gidslijn)
 * staan 1,6 m rechts van het midden van de weg. Los van lib/drive3d.ts, zodat
 * three.js alleen geladen wordt als de rij-weergave echt aan staat.
 */
export const LANE_OFFSET = 1.6;

/** Punt naast de route: `side` meter naar rechts van de rijrichting (negatief = links). */
export function offsetPoint(p: LngLat, heading: number, side: number): LngLat {
  const h = (heading * Math.PI) / 180;
  const east = Math.cos(h) * side;
  const north = -Math.sin(h) * side;
  const lat = p[1] + north / 111320;
  const lng = p[0] + east / (111320 * Math.cos((p[1] * Math.PI) / 180));
  return [lng, lat];
}
