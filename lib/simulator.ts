import { atDistance, cumulative, nearestOnLine } from "./geo";
import type { LngLat, RouteResult } from "./types";

export interface Fix {
  coord: LngLat;
  /** graden, null als onbekend */
  heading: number | null;
  /** m/s, null als onbekend */
  speed: number | null;
  accuracy: number;
  /** ms; bij simulatie een versnelde klok */
  timestamp: number;
}

interface Options {
  getRoute: () => RouteResult;
  onFix: (f: Fix) => void;
  /** Hoeveel keer sneller dan echt. */
  speedup?: number;
  /** Eén korte te-hard-piek (alleen waar een maxspeed bekend is). */
  spike?: boolean;
}

const TICK_MS = 200;
/** Hoeveel keer sneller dan echt de simulatie rijdt. */
export const SIM_SPEEDUP = 8;

/**
 * Rijdt over de OSRM-lijn met realistische snelheden (de maximumsnelheid of het
 * routegemiddelde), maar versneld. De klok in de fixes loopt ook versneld,
 * zodat de 8 seconden te hard en de 2–4 minuten wachttijd kloppen.
 */
export class DriveSimulator {
  private opts: Required<Options>;
  private timer: ReturnType<typeof setInterval> | null = null;
  private route: RouteResult | null = null;
  private acc: number[] = [];
  private along = 0;
  private clock = Date.now();
  private spikeStart: number | null = null;
  private spikeDone = false;
  private pos: LngLat | null = null;

  constructor(opts: Options) {
    this.opts = { speedup: SIM_SPEEDUP, spike: true, ...opts };
  }

  /** Is er op deze route ergens een snelheidslimiet bekend? */
  static hasSpeedData(route: RouteResult) {
    return route.maxspeeds.some((m) => m != null);
  }

  /** Versnelling live aanpassen (schuifbalk tijdens de simulatie). */
  setSpeedup(x: number) {
    this.opts.speedup = Math.max(0.5, Math.min(16, x));
  }

  start() {
    this.syncRoute();
    this.timer = setInterval(() => this.tick(), TICK_MS);
    this.tick();
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /** Na herberekenen: verder rijden vanaf het dichtstbijzijnde punt op de nieuwe lijn. */
  private syncRoute() {
    const r = this.opts.getRoute();
    if (r === this.route) return;
    this.route = r;
    this.acc = cumulative(r.geometry.coordinates);
    this.along = this.pos ? nearestOnLine(r.geometry.coordinates, this.acc, this.pos).along : 0;
  }

  private tick() {
    this.syncRoute();
    const r = this.route!;
    const line = r.geometry.coordinates;
    const total = this.acc[this.acc.length - 1] || 0;
    const dt = (TICK_MS / 1000) * this.opts.speedup; // gesimuleerde seconden
    this.clock += dt * 1000;

    const here = atDistance(line, this.acc, this.along);
    const limit = r.maxspeeds[here.index] ?? null;
    const avg = r.duration > 0 ? (r.distance / r.duration) * 3.6 : 50;
    let kmh = limit != null ? limit * 0.93 : Math.max(25, Math.min(90, avg));

    // Op een ferry vaart de boot zelf, rustig.
    const step = r.steps.find((s, i) => s.mode === "ferry" && this.acc[s.geomIndex] <= this.along && (this.acc[r.steps[i + 1]?.geomIndex] ?? total) > this.along);
    if (step) kmh = 12;

    // Te-hard-piek: vroeg in de rit (na max. 3 km), ~12 s lang 20 km/u boven de limiet.
    if (this.opts.spike && !this.spikeDone && limit != null && !step && this.along > Math.min(total * 0.15, 3000)) {
      if (this.spikeStart == null) this.spikeStart = this.clock;
      if (this.clock - this.spikeStart < 12000) kmh = limit + 20;
      else this.spikeDone = true;
    }

    this.along = Math.min(total, this.along + (kmh / 3.6) * dt);
    const p = atDistance(line, this.acc, this.along);
    this.pos = p.point;
    this.opts.onFix({
      coord: p.point,
      heading: p.heading,
      speed: this.along >= total ? 0 : kmh / 3.6,
      accuracy: 5,
      timestamp: this.clock,
    });
  }
}
