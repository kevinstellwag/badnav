import { angleDiff, atDistance, bearing, cumulative, haversine, nearestOnLine } from "./geo";
import type { Locale, LngLat, RouteResult, RouteStep } from "./types";

/* ------------------------------------------------------------ Instructies */

const ORD: Record<Locale, string[]> = {
  nl: ["eerste", "tweede", "derde", "vierde", "vijfde", "zesde", "zevende", "achtste"],
  en: ["first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth"],
};

function side(mod: string | undefined, locale: Locale) {
  const left = mod?.includes("left");
  if (locale === "nl") return left ? "links" : "rechts";
  return left ? "left" : "right";
}

function turnPhrase(mod: string | undefined, locale: Locale): string {
  const nl = locale === "nl";
  switch (mod) {
    case "uturn":
      return nl ? "Keer om" : "Make a U-turn";
    case "sharp left":
      return nl ? "Scherp linksaf" : "Turn sharp left";
    case "left":
      return nl ? "Sla linksaf" : "Turn left";
    case "slight left":
      return nl ? "Flauw linksaf" : "Bear left";
    case "sharp right":
      return nl ? "Scherp rechtsaf" : "Turn sharp right";
    case "right":
      return nl ? "Sla rechtsaf" : "Turn right";
    case "slight right":
      return nl ? "Flauw rechtsaf" : "Bear right";
    default:
      return nl ? "Ga rechtdoor" : "Continue straight";
  }
}

export function roadName(step: RouteStep): string {
  if (step.name && step.ref && !step.name.includes(step.ref)) return `${step.name} (${step.ref})`;
  return step.name || step.ref || "";
}

export type ManeuverIcon =
  | "straight"
  | "left"
  | "right"
  | "slightLeft"
  | "slightRight"
  | "sharpLeft"
  | "sharpRight"
  | "uturn"
  | "roundabout"
  | "merge"
  | "fork"
  | "ferry"
  | "waypoint"
  | "arrive"
  | "depart";

export function maneuverIcon(step: RouteStep, isFinal: boolean): ManeuverIcon {
  if (step.type === "arrive") return isFinal ? "arrive" : "waypoint";
  if (step.mode === "ferry") return "ferry";
  if (step.type === "depart") return "depart";
  if (step.type === "roundabout" || step.type === "rotary" || step.type === "roundabout turn") return "roundabout";
  if (step.type === "merge" || step.type === "on ramp") return "merge";
  if (step.type === "fork") return "fork";
  switch (step.modifier) {
    case "left":
      return "left";
    case "right":
      return "right";
    case "slight left":
      return "slightLeft";
    case "slight right":
      return "slightRight";
    case "sharp left":
      return "sharpLeft";
    case "sharp right":
      return "sharpRight";
    case "uturn":
      return "uturn";
    default:
      return "straight";
  }
}

/** Instructie als tekst ("Sla linksaf naar Dorpsstraat" / "Turn left onto Main Street"). */
export function instruction(step: RouteStep, locale: Locale, opts: { isFinal: boolean; stopName?: string }): string {
  const nl = locale === "nl";
  const name = roadName(step);
  const onto = (base: string) => (name ? `${base} ${nl ? "naar" : "onto"} ${name}` : base);

  if (step.mode === "ferry" && step.type !== "arrive") return nl ? "Neem de pont" : "Board the ferry";

  switch (step.type) {
    case "depart":
      return name ? (nl ? `Vertrek over ${name}` : `Head out on ${name}`) : nl ? "Vertrek" : "Head out";
    case "arrive":
      if (opts.isFinal) return nl ? "Je bent op je bestemming" : "You have arrived";
      if (opts.stopName) return nl ? `Aankomst bij ${opts.stopName}` : `Arriving at ${opts.stopName}`;
      return nl ? "Aankomst bij je tussenstop" : "Arriving at your stop";
    case "roundabout":
    case "rotary":
    case "roundabout turn": {
      const n = step.exit ?? 1;
      const ord = ORD[locale][n - 1] ?? `${n}${nl ? "e" : "th"}`;
      const base = nl ? `Neem op de rotonde de ${ord} afslag` : `At the roundabout, take the ${ord} exit`;
      return onto(base);
    }
    case "merge":
      return onto(nl ? "Voeg in" : "Merge");
    case "on ramp":
      return onto(nl ? "Neem de oprit" : "Take the ramp");
    case "off ramp":
      return onto(nl ? "Neem de afrit" : "Take the exit");
    case "fork":
      return onto(nl ? `Houd ${side(step.modifier, locale)} aan bij de splitsing` : `Keep ${side(step.modifier, locale)} at the fork`);
    case "end of road":
      return onto(nl ? `Aan het einde van de weg ${side(step.modifier, locale)}af` : `At the end of the road, turn ${side(step.modifier, locale)}`);
    case "new name":
      return name ? (nl ? `Ga verder op ${name}` : `Continue onto ${name}`) : nl ? "Ga verder" : "Continue";
    case "continue":
      if (step.modifier && step.modifier !== "straight" && step.modifier !== "uturn")
        return onto(nl ? `Houd ${side(step.modifier, locale)} aan` : `Keep ${side(step.modifier, locale)}`);
      return onto(turnPhrase(step.modifier, locale));
    default:
      return onto(turnPhrase(step.modifier, locale));
  }
}

/**
 * Korte vorm voor een tweede afslag in dezelfde zin:
 * NL "…, en daarna meteen linksaf naar Kerkweg"; EN "…, then immediately turn left onto Main St".
 */
export function chainedInstruction(step: RouteStep, locale: Locale, opts: { isFinal: boolean; stopName?: string }): string {
  if (locale === "en") {
    const full = instruction(step, locale, opts);
    return full.charAt(0).toLowerCase() + full.slice(1);
  }
  const name = roadName(step);
  const naar = (base: string) => (name ? `${base} naar ${name}` : base);
  if (step.type === "roundabout" || step.type === "rotary" || step.type === "roundabout turn") {
    const n = step.exit ?? 1;
    return naar(`op de rotonde de ${ORD.nl[n - 1] ?? `${n}e`} afslag`);
  }
  if (step.type === "arrive") return opts.isFinal ? "ben je er" : opts.stopName ? `ben je bij ${opts.stopName}` : "ben je bij je tussenstop";
  switch (step.modifier) {
    case "uturn":
      return "omkeren";
    case "sharp left":
      return naar("scherp linksaf");
    case "left":
      return naar("linksaf");
    case "slight left":
      return naar("flauw linksaf");
    case "sharp right":
      return naar("scherp rechtsaf");
    case "right":
      return naar("rechtsaf");
    case "slight right":
      return naar("flauw rechtsaf");
    default:
      return naar("rechtdoor");
  }
}

/* ------------------------------------------------------------ Voortgang */

export interface NavProgress {
  /** Meters vanaf het begin van de (huidige) route. */
  along: number;
  /** Afstand tot de route in meters. */
  offRoute: number;
  /** Segmentindex in de geometrie. */
  index: number;
  snapped: LngLat;
  routeHeading: number;
  /** Index van de eerstvolgende manoeuvre in route.steps (of -1). */
  next: number;
  /** De manoeuvre daarna (voor "Daarna …" en gekoppelde aankondigingen), of -1. */
  next2: number;
  distToNext: number;
  /** Afstand tussen de volgende en de daaropvolgende manoeuvre. */
  gapToNext2: number;
  remainingDist: number;
  /** Volgens het OSRM-profiel (de hook corrigeert dit met je echte tempo). */
  remainingTime: number;
  /** Verwachte OSRM-tijd tot dit punt (voor het tempo). */
  timeAtAlong: number;
  /** Aantal tussenliggende waypoints dat al gepasseerd is. */
  passedWaypoints: number;
  /** km/u, null als onbekend. */
  maxspeed: number | null;
}

/** Stappen die je als manoeuvre toont/uitspreekt. */
function actionable(s: RouteStep, idx: number) {
  if (s.type === "depart") return idx === 0;
  // Onzichtbaar stuurpunt: niets over zeggen.
  if (s.type === "via") return false;
  if (s.type === "notification" || s.type === "exit roundabout" || s.type === "exit rotary") return false;
  return true;
}

const toRad = (d: number) => (d * Math.PI) / 180;

export interface MatchHints {
  /** Rijrichting volgens GPS of verplaatsing (graden), null = onbekend. */
  heading: number | null;
  /** m/s */
  speed: number | null;
  /** GPS-nauwkeurigheid in meters. */
  accuracy: number;
}

export class RouteTracker {
  readonly route: RouteResult;
  readonly acc: number[];
  readonly total: number;
  readonly stepAlong: number[];
  private segBearing: number[];
  private stepTime: number[];
  private lastIndex = 0;
  private lastAlong = 0;
  readonly legs: number;

  constructor(route: RouteResult) {
    this.route = route;
    const line = route.geometry.coordinates;
    this.acc = cumulative(line);
    this.total = this.acc[this.acc.length - 1] || 0;
    this.stepAlong = route.steps.map((s) => this.acc[Math.min(s.geomIndex, this.acc.length - 1)] ?? 0);
    this.segBearing = [];
    for (let i = 0; i < line.length - 1; i++) this.segBearing.push(bearing(line[i], line[i + 1]));
    this.stepTime = [];
    let t = 0;
    for (const s of route.steps) {
      this.stepTime.push(t);
      t += s.duration;
    }
    this.legs = route.steps.reduce((m, s) => Math.max(m, s.leg + 1), 1);
  }

  isFinal(stepIdx: number) {
    const s = this.route.steps[stepIdx];
    return s?.type === "arrive" && s.leg === this.legs - 1;
  }

  /** Tijd (s) die het OSRM-profiel tot dit punt verwacht. */
  timeAt(d: number) {
    const steps = this.route.steps;
    if (!steps.length) return (d / Math.max(1, this.total)) * this.route.duration;
    let k = 0;
    while (k < steps.length - 1 && this.stepAlong[k + 1] <= d) k++;
    const span = (this.stepAlong[k + 1] ?? this.total) - this.stepAlong[k];
    const f = span > 0 ? Math.min(1, Math.max(0, (d - this.stepAlong[k]) / span)) : 0;
    return this.stepTime[k] + steps[k].duration * f;
  }

  /**
   * Map-matching: kies het routesegment dat het best past. Niet alleen de kortste
   * afstand telt, maar ook of de rijrichting klopt (geen sprong naar de
   * parallelweg of de andere rijbaan) en of het logisch volgt op de vorige positie.
   */
  private match(p: LngLat, hints: MatchHints) {
    const line = this.route.geometry.coordinates;
    const cos = Math.cos(toRad(p[1]));
    const useHeading = hints.heading != null && (hints.speed ?? 0) > 2.5;
    const maxJump = 250 + (hints.speed ?? 15) * 8;

    const scan = (from: number, to: number) => {
      let best = { index: 0, along: 0, distance: Infinity, point: line[0], score: Infinity };
      for (let i = Math.max(0, from); i < Math.min(line.length - 1, to); i++) {
        const a = line[i];
        const b = line[i + 1];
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
        if (d > 400) continue;
        const along = this.acc[i] + (this.acc[i + 1] - this.acc[i]) * t;
        let score = d;
        if (useHeading) {
          const diff = Math.abs(angleDiff(this.segBearing[i], hints.heading!));
          if (diff > 100) score += 45;
          else if (diff > 55) score += 15;
        }
        // Achteruit of ver vooruit springen is onwaarschijnlijk.
        if (along < this.lastAlong - 30) score += 25;
        if (along > this.lastAlong + maxJump) score += 30;
        if (score < best.score) best = { index: i, along, distance: d, point: q, score };
      }
      return best;
    };

    let best = scan(this.lastIndex - 40, this.lastIndex + 600);
    if (!Number.isFinite(best.score) || best.distance > 60) {
      const global = scan(0, line.length);
      if (global.score < best.score) best = global;
    }
    if (!Number.isFinite(best.score)) {
      const n = nearestOnLine(line, this.acc, p);
      best = { ...n, score: n.distance };
    }
    return best;
  }

  update(p: LngLat, hints: MatchHints = { heading: null, speed: null, accuracy: 10 }): NavProgress {
    const m = this.match(p, hints);
    let along = m.along;
    // GPS-ruis: niet een paar meter terugspringen als je op de route rijdt.
    if (m.distance < Math.max(25, hints.accuracy) && along < this.lastAlong && along > this.lastAlong - 12) along = this.lastAlong;
    if (m.distance < 80) {
      this.lastIndex = m.index;
      this.lastAlong = along;
    }

    const steps = this.route.steps;
    let next = -1;
    let next2 = -1;
    for (let i = 0; i < steps.length; i++) {
      if (!actionable(steps[i], i)) continue;
      if (this.stepAlong[i] > along + 3) {
        if (next < 0) next = i;
        else {
          next2 = i;
          break;
        }
      }
    }
    let passed = 0;
    steps.forEach((s, i) => {
      if ((s.type === "arrive" || s.type === "via") && s.leg < this.legs - 1 && this.stepAlong[i] <= along + 20) passed++;
    });

    const line = this.route.geometry.coordinates;
    const timeAtAlong = this.timeAt(along);
    return {
      along,
      offRoute: m.distance,
      index: m.index,
      snapped: atDistance(line, this.acc, along).point,
      routeHeading: atDistance(line, this.acc, along).heading,
      next,
      next2,
      distToNext: next >= 0 ? Math.max(0, this.stepAlong[next] - along) : Math.max(0, this.total - along),
      gapToNext2: next >= 0 && next2 >= 0 ? this.stepAlong[next2] - this.stepAlong[next] : Infinity,
      remainingDist: Math.max(0, this.total - along),
      remainingTime: Math.max(0, this.route.duration - timeAtAlong),
      timeAtAlong,
      passedWaypoints: passed,
      maxspeed: this.route.maxspeeds[m.index] ?? null,
    };
  }
}

/** Lijnstuk rond een manoeuvre (voor de afslagpijl op de kaart). */
export function maneuverArrow(tracker: RouteTracker, stepIdx: number, before = 35, after = 30): LngLat[] | null {
  const at = tracker.stepAlong[stepIdx];
  if (at == null) return null;
  const line = tracker.route.geometry.coordinates;
  const pts: LngLat[] = [];
  const from = Math.max(0, at - before);
  const to = Math.min(tracker.total, at + after);
  for (let d = from; d <= to; d += 4) pts.push(atDistance(line, tracker.acc, d).point);
  pts.push(atDistance(line, tracker.acc, to).point);
  return pts.length >= 2 ? pts : null;
}

/* ------------------------------------------------------- Rotonde-afslag */

const MOD_ANGLE: Record<string, number> = {
  straight: 0,
  "slight right": 45,
  right: 90,
  "sharp right": 135,
  uturn: -180,
  "sharp left": -135,
  left: -90,
  "slight left": -45,
};

/**
 * Hoe de afslag van een rotonde ligt t.o.v. de rijrichting bij binnenkomst, in graden
 * (0 = rechtdoor, +90 = rechts, −90 = links, −180 = keren). Gemeten op de routelijn zelf:
 * we tellen alle bochten op tot de weg na de rotonde weer rechtuit loopt. Lukt dat niet,
 * dan valt hij terug op de richting die OSRM opgeeft.
 */
export function roundaboutAngle(step: RouteStep, line: LngLat[]): number {
  const fallback = MOD_ANGLE[step.modifier ?? "straight"] ?? 0;
  const i0 = step.geomIndex;
  if (!line || i0 < 1 || i0 >= line.length - 2) return fallback;
  const signed = (a: number, b: number) => ((b - a + 540) % 360) - 180;

  // Richting bij binnenkomst: over ~20 m vóór de rotonde.
  let j = i0 - 1;
  while (j > 0 && haversine(line[j], line[i0]) < 20) j--;
  let prev = bearing(line[j], line[i0]);

  // Langs de lijn: bochten optellen; stoppen zodra de laatste ~35 m vrijwel recht zijn.
  let total = 0;
  let travelled = 0;
  const window: { d: number; turn: number; total: number }[] = [];
  for (let k = i0; k < line.length - 1 && travelled < 450; k++) {
    const seg = haversine(line[k], line[k + 1]);
    if (seg < 0.5) continue;
    const h = bearing(line[k], line[k + 1]);
    const turn = signed(prev, h);
    total += turn;
    travelled += seg;
    prev = h;
    window.push({ d: travelled, turn, total });
    while (window.length && travelled - window[0].d > 35) window.shift();
    if (travelled > 25 && window.length >= 2) {
      const bend = window.slice(1).reduce((n, w) => n + Math.abs(w.turn), 0);
      if (bend < 12 && travelled - window[0].d >= 25) return clampAngle(window[0].total, fallback);
    }
  }
  return clampAngle(total, fallback);
}

function clampAngle(a: number, fallback: number) {
  if (!Number.isFinite(a)) return fallback;
  // Meer dan een hele ronde kan niet; alles voorbij −200° is meten op een rare lijn.
  if (a > 200 || a < -260) return fallback;
  return Math.max(-180, Math.min(180, a));
}
