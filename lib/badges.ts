import { isNight } from "./sun";
import type { BadgeId, LngLat, TripReport } from "./types";

export const BADGES: BadgeId[] = [
  "firstRide",
  "tenRides",
  "ferry",
  "roundabouts50",
  "hourLost",
  "hardcore",
  "penalty",
  "prank",
  "quitter",
  "nightOwl",
];

interface Totals {
  rides: number;
  roundabouts: number;
  /** seconden extra t.o.v. de snelste route, opgeteld */
  extra: number;
  earned: BadgeId[];
}

const KEY = "dsr-badges";

export function loadTotals(): Totals {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return { rides: 0, roundabouts: 0, extra: 0, earned: [], ...JSON.parse(raw) };
  } catch {}
  return { rides: 0, roundabouts: 0, extra: 0, earned: [] };
}

function saveTotals(t: Totals) {
  try {
    localStorage.setItem(KEY, JSON.stringify(t));
  } catch {}
}

/** Verwerkt een afgeronde rit en geeft de nieuw verdiende badges terug. */
export function recordTrip(r: TripReport, at: LngLat | null): BadgeId[] {
  const t = loadTotals();
  t.rides += 1;
  t.roundabouts += r.roundabouts;
  t.extra += Math.max(0, r.duration - r.fastest);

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
  give("roundabouts50", t.roundabouts >= 50);
  give("hourLost", t.extra >= 3600);
  give("hardcore", r.difficulty === "hardcore" && !r.gaveUp);
  give("penalty", r.penalty);
  give("prank", Boolean(r.prankName) && !r.gaveUp);
  give("quitter", r.gaveUp);
  give("nightOwl", at ? isNight(at[1], at[0], new Date(r.endedAt)) : false);

  t.earned = [...has];
  saveTotals(t);
  return earn;
}
