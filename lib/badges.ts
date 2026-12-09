import { isNight } from "./sun";
import type { BadgeId, LngLat, TripReport } from "./types";

/** Mijlpalen: klein, positief en gebaseerd op wat je echt reed. */
export const BADGES: BadgeId[] = ["firstRide", "tenRides", "ferry", "scenic", "explorer", "coffee", "longRide", "nightOwl"];

interface Totals {
  rides: number;
  /** Plekken die je onderweg tegenkwam, opgeteld. */
  discoveries: number;
  earned: BadgeId[];
}

const KEY = "viavia-badges";

export function loadTotals(): Totals {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return { rides: 0, discoveries: 0, earned: [], ...JSON.parse(raw) };
  } catch {}
  return { rides: 0, discoveries: 0, earned: [] };
}

function saveTotals(t: Totals) {
  try {
    localStorage.setItem(KEY, JSON.stringify(t));
  } catch {}
}

/** Verwerkt een afgeronde rit en geeft de nieuw verdiende mijlpalen terug. */
export function recordTrip(r: TripReport, at: LngLat | null): BadgeId[] {
  const t = loadTotals();
  t.rides += 1;
  t.discoveries += r.seen.length;

  const has = new Set(t.earned);
  const earn: BadgeId[] = [];
  const give = (id: BadgeId, cond: boolean) => {
    if (cond && !has.has(id)) {
      has.add(id);
      earn.push(id);
    }
  };

  give("firstRide", t.rides >= 1);
  give("tenRides", t.rides >= 10);
  give("ferry", r.ferries > 0);
  give("scenic", r.scenicShare >= 0.5);
  give("explorer", t.discoveries >= 25);
  give("coffee", r.seen.some((s) => s.kind === "cafe"));
  give("longRide", r.distance >= 150_000);
  give("nightOwl", at ? isNight(at[1], at[0], new Date(r.endedAt)) : false);

  t.earned = [...has];
  saveTotals(t);
  return earn;
}
