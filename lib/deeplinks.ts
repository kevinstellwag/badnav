import type { LngLat, Stop } from "./types";

const ll = (c: LngLat) => `${c[1].toFixed(6)},${c[0].toFixed(6)}`;

/** Zet tussenstops om naar waypoints; een pont levert twee punten op (heen en overkant). */
export function stopsToWaypoints(stops: Stop[]): LngLat[] {
  const out: LngLat[] = [];
  for (const s of stops) {
    out.push(s.coord);
    if (s.ferryEnd) out.push(s.ferryEnd);
  }
  return out;
}

export function googleMapsUrl(start: LngLat, end: LngLat, waypoints: LngLat[] = []): string {
  const p = new URLSearchParams({
    api: "1",
    origin: ll(start),
    destination: ll(end),
    travelmode: "driving",
  });
  if (waypoints.length) p.set("waypoints", waypoints.map(ll).join("|"));
  return `https://www.google.com/maps/dir/?${p.toString()}`;
}

/**
 * Apple Maps (nieuw URL-formaat, iOS 18.4+ / macOS 15.4+).
 * Oudere iOS-versies negeren de tussenstops en tonen alleen start → bestemming.
 */
export function appleMapsUrl(
  start: LngLat,
  end: LngLat,
  waypoints: LngLat[] = [],
  avoid: { motorways?: boolean; tolls?: boolean } = {},
): string {
  const p = new URLSearchParams({
    source: ll(start),
    destination: ll(end),
    mode: "driving",
  });
  for (const w of waypoints) p.append("waypoint", ll(w));
  const a = [avoid.tolls && "tolls", avoid.motorways && "highways"].filter(Boolean) as string[];
  if (a.length) p.set("avoid", a.join(","));
  return `https://maps.apple.com/directions?${p.toString()}`;
}
