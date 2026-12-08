import { atDistance, cumulative, nearestOnLine } from "./geo";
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
      if (opts.stopName) return nl ? `Tussenstop: ${opts.stopName}` : `Stop: ${opts.stopName}`;
      return nl ? "Tussenstop bereikt" : "Stop reached";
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
  distToNext: number;
  remainingDist: number;
  remainingTime: number;
  /** Aantal tussenliggende waypoints dat al gepasseerd is. */
  passedWaypoints: number;
  /** km/u, null als onbekend. */
  maxspeed: number | null;
}

/** Stappen die je als manoeuvre toont/uitspreekt. */
function actionable(s: RouteStep, idx: number) {
  if (s.type === "depart") return idx === 0;
  if (s.type === "notification" || s.type === "exit roundabout" || s.type === "exit rotary") return false;
  return true;
}

export class RouteTracker {
  readonly route: RouteResult;
  readonly acc: number[];
  readonly total: number;
  readonly stepAlong: number[];
  private stepTime: number[];
  private lastIndex = 0;
  readonly legs: number;

  constructor(route: RouteResult) {
    this.route = route;
    this.acc = cumulative(route.geometry.coordinates);
    this.total = this.acc[this.acc.length - 1] || 0;
    this.stepAlong = route.steps.map((s) => this.acc[Math.min(s.geomIndex, this.acc.length - 1)] ?? 0);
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
  private timeAt(d: number) {
    const steps = this.route.steps;
    if (!steps.length) return (d / Math.max(1, this.total)) * this.route.duration;
    let k = 0;
    while (k < steps.length - 1 && this.stepAlong[k + 1] <= d) k++;
    const span = (this.stepAlong[k + 1] ?? this.total) - this.stepAlong[k];
    const f = span > 0 ? Math.min(1, Math.max(0, (d - this.stepAlong[k]) / span)) : 0;
    return this.stepTime[k] + steps[k].duration * f;
  }

  update(p: LngLat): NavProgress {
    const line = this.route.geometry.coordinates;
    const near = nearestOnLine(line, this.acc, p, this.lastIndex);
    // Niet achteruit springen door GPS-ruis, behalve bij een echte verplaatsing.
    if (near.index >= this.lastIndex - 5 || near.distance < 15) this.lastIndex = near.index;
    const along = near.along;

    let next = -1;
    for (let i = 0; i < this.route.steps.length; i++) {
      if (!actionable(this.route.steps[i], i)) continue;
      if (this.stepAlong[i] > along + 3) {
        next = i;
        break;
      }
    }
    let passed = 0;
    this.route.steps.forEach((s, i) => {
      if (s.type === "arrive" && s.leg < this.legs - 1 && this.stepAlong[i] <= along + 20) passed++;
    });

    const remainingTime = Math.max(0, this.route.duration - this.timeAt(along));
    return {
      along,
      offRoute: near.distance,
      index: near.index,
      snapped: near.point,
      routeHeading: atDistance(line, this.acc, along).heading,
      next,
      distToNext: next >= 0 ? Math.max(0, this.stepAlong[next] - along) : Math.max(0, this.total - along),
      remainingDist: Math.max(0, this.total - along),
      remainingTime,
      passedWaypoints: passed,
      maxspeed: this.route.maxspeeds[near.index] ?? null,
    };
  }
}
