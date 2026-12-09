/**
 * OSM-openingstijden (opening_hours) lezen voor één moment: open, dicht of onbekend.
 * Ondersteunt de gangbare vorm ("Mo-Fr 09:00-17:00; Sa 10:00-16:00; Su off", "24/7",
 * meerdere tijdvakken, tijden over middernacht). Alles wat we niet zeker weten
 * (maanden, feestdagen, zonsondergang, weeknummers) geeft "onbekend": dan sluiten we niets uit.
 */

export type OpenStatus = "open" | "closing" | "closed" | "unknown";

export interface OpenState {
  status: OpenStatus;
  /** Minuten tot sluiten (bij open/closing). */
  closesIn?: number;
  /** Vandaag later nog open vanaf (bij closed), "HH:MM". */
  opensAt?: string;
}

const DAY = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"] as const;
const DAYRE = "(?:Mo|Tu|We|Th|Fr|Sa|Su|PH)";

type Range = [number, number]; // minuten vanaf middernacht; eind mag > 1440 (over middernacht)

interface Rule {
  days: Set<number> | null; // null = alle dagen
  ranges: Range[]; // leeg = dicht
}

function parseDays(sel: string): Set<number> | null | "skip" {
  const out = new Set<number>();
  let onlyPH = true;
  for (const part of sel.split(",")) {
    const p = part.trim();
    if (p === "PH" || p === "SH") continue;
    onlyPH = false;
    const m = p.match(/^(Mo|Tu|We|Th|Fr|Sa|Su)(?:-(Mo|Tu|We|Th|Fr|Sa|Su))?$/);
    if (!m) throw new Error("unsupported");
    const a = DAY.indexOf(m[1] as (typeof DAY)[number]);
    const b = m[2] ? DAY.indexOf(m[2] as (typeof DAY)[number]) : a;
    for (let i = a; ; i = (i + 1) % 7) {
      out.add(i);
      if (i === b) break;
    }
  }
  // Alleen feestdagen: weten we niet, regel overslaan.
  return onlyPH ? "skip" : out;
}

function toMin(h: string): number {
  const [hh, mm] = h.split(":").map(Number);
  if (Number.isNaN(hh) || Number.isNaN(mm) || hh > 48 || mm > 59) throw new Error("unsupported");
  return hh * 60 + mm;
}

function parseTimes(s: string): Range[] {
  const t = s.trim();
  if (!t || /^(off|closed)$/i.test(t)) return [];
  if (t === "24/7" || t === "00:00-24:00") return [[0, 1440]];
  return t.split(",").map((part) => {
    const p = part.trim().replace(/\s*"[^"]*"\s*$/, "");
    const open = p.match(/^(\d{1,2}:\d{2})\+$/);
    if (open) return [toMin(open[1]), 1440] as Range;
    const m = p.match(/^(\d{1,2}:\d{2})-(\d{1,2}:\d{2})\+?$/);
    if (!m) throw new Error("unsupported");
    const a = toMin(m[1]);
    let b = toMin(m[2]);
    if (b <= a) b += 1440; // over middernacht
    return [a, b] as Range;
  });
}

function parse(raw: string): Rule[] | null {
  const src = raw.trim();
  if (!src) return null;
  if (src === "24/7") return [{ days: null, ranges: [[0, 1440]] }];
  try {
    const rules: Rule[] = [];
    // Regels: gescheiden door ";" of door ", " gevolgd door een nieuwe dag.
    for (const chunk of src.split(new RegExp(`;|,\\s+(?=${DAYRE}\\b)`))) {
      const c = chunk.trim();
      if (!c) continue;
      const m = c.match(new RegExp(`^(${DAYRE}(?:-${DAYRE})?(?:,${DAYRE}(?:-${DAYRE})?)*)?\\s*(.*)$`));
      if (!m) return null;
      const daySel = m[1];
      const rest = m[2].replace(/^:\s*/, "");
      const days = daySel ? parseDays(daySel) : null;
      if (days === "skip") continue;
      // Alleen een dag zonder tijd ("Su") betekent de hele dag open.
      const ranges = daySel && !rest ? ([[0, 1440]] as Range[]) : parseTimes(rest);
      rules.push({ days, ranges });
    }
    return rules.length ? rules : null;
  } catch {
    return null;
  }
}

/** Tijdvakken voor een weekdag (0 = maandag): latere regels gaan voor. */
function rangesFor(rules: Rule[], day: number): Range[] {
  let out: Range[] = [];
  let set = false;
  for (const r of rules) {
    if (r.days && !r.days.has(day)) continue;
    // Een regel zonder dagen na regels met dagen voegt toe; anders overschrijft hij.
    out = set && !r.days ? [...out, ...r.ranges] : r.ranges;
    set = true;
  }
  return out;
}

const hhmm = (m: number) => `${String(Math.floor((m % 1440) / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

/** Open, bijna dicht (< 30 min), dicht of onbekend op het gegeven moment. */
export function openStateAt(raw: string | undefined, at: Date): OpenState {
  if (!raw) return { status: "unknown" };
  const rules = parse(raw);
  if (!rules) return { status: "unknown" };
  const day = (at.getDay() + 6) % 7;
  const prev = (day + 6) % 7;
  const now = at.getHours() * 60 + at.getMinutes();
  const today = rangesFor(rules, day);
  // Gisteren tot na middernacht open?
  const spill = rangesFor(rules, prev)
    .filter(([, b]) => b > 1440)
    .map(([, b]) => [0, b - 1440] as Range);
  for (const [a, b] of [...spill, ...today]) {
    if (now >= a && now < b) {
      // Loopt het vak naadloos door in een volgend vak (bv. 24/7 of 00:00 morgen)? Dan geen "bijna dicht".
      const closesIn = b >= 1440 && rangesFor(rules, (day + 1) % 7).some(([x]) => x === 0) ? Infinity : b - now;
      return { status: closesIn <= 30 ? "closing" : "open", closesIn: Number.isFinite(closesIn) ? closesIn : undefined };
    }
  }
  const later = today.filter(([a]) => a > now).sort((x, y) => x[0] - y[0])[0];
  return { status: "closed", opensAt: later ? hhmm(later[0]) : undefined };
}

/** Hoe lang je ongeveer bij een stop blijft (voor de aankomsttijd bij de volgende stops). */
export const DWELL_MIN: Record<string, number> = { cafe: 30, restaurant: 60, view: 10, sight: 20, nature: 20, ferry: 10, custom: 15 };
