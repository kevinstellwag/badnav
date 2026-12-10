/**
 * Is het donker op deze plek? Eenvoudige zonnestand (NOAA-benadering, ±1 min),
 * genoeg om de kaart automatisch op nachtmodus te zetten.
 */
export function sunElevation(lat: number, lng: number, date: Date): number {
  const rad = Math.PI / 180;
  const jd = date.getTime() / 86400000 + 2440587.5;
  const n = jd - 2451545.0;
  const L = (280.46 + 0.9856474 * n) % 360;
  const g = ((357.528 + 0.9856003 * n) % 360) * rad;
  const lambda = (L + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * rad;
  const eps = (23.439 - 0.0000004 * n) * rad;
  const dec = Math.asin(Math.sin(eps) * Math.sin(lambda));
  const ra = Math.atan2(Math.cos(eps) * Math.sin(lambda), Math.cos(lambda));
  const gmst = (18.697374558 + 24.06570982441908 * n) % 24;
  const lst = (gmst * 15 + lng) * rad;
  const ha = lst - ra;
  const elev = Math.asin(
    Math.sin(lat * rad) * Math.sin(dec) + Math.cos(lat * rad) * Math.cos(dec) * Math.cos(ha),
  );
  return elev / rad;
}

/** Donker = zon meer dan 3° onder de horizon (burgerlijke schemering telt als licht). */
export function isNight(lat: number, lng: number, date = new Date()): boolean {
  return sunElevation(lat, lng, date) < -3;
}
