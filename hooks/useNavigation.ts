"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { recordTrip } from "@/lib/badges";
import { bearing, haversine } from "@/lib/geo";
import { MESSAGES, KMH_PER_MPH, spokenDistance } from "@/lib/i18n";
import { allowSleep, haptic, keepAwake, reacquireWakeLock, watchLocation, type RawFix } from "@/lib/native";
import { chainedInstruction, instruction, roadName, RouteTracker, type NavProgress } from "@/lib/navigation";
import { excludesFor, fetchRoute, penaltyStop } from "@/lib/planner";
import { DRIVE_REMARKS } from "@/lib/quips";
import { DriveSimulator, SIM_SPEEDUP, type Fix } from "@/lib/simulator";
import { speech } from "@/lib/speech";
import { fetchTraffic, hitsOnRoute } from "@/lib/traffic";
import type { BadgeId, Difficulty, Locale, LngLat, Plan, Prefs, RouteResult, Sight, Stop, TrafficEvent, TrafficHit, TrafficKind, TripReport, Units, Waypoint } from "@/lib/types";

const BASE_OFF_ROUTE_M = 45;
const REROUTE_COOLDOWN_MS = 15000;
const SPEEDING_HOLD_MS = 8000;
const GPS_WEAK_MS = 5000;
const WARMUP_MAX_MS = 8000;

interface Options {
  plan: Plan | null;
  prefs: Prefs;
  difficulty: Difficulty;
  simulate: boolean;
  locale: Locale;
  units: Units;
  speechLang: string;
  onToast: (msg: string) => void;
}

/** Laatste betrouwbare positie, waaruit de kaart vloeiend vooruit rekent. */
export interface NavAnchor {
  along: number;
  offRoute: number;
  coord: LngLat;
  heading: number;
  /** m/s in "kaarttijd" (bij simulatie versneld) */
  speed: number;
  /** performance.now() bij ontvangst */
  at: number;
  /** Hoe lang (ms) de kaart maximaal mag doorrekenen zonder nieuwe fix. */
  maxExtrapolate: number;
}

export type GpsStatus = "searching" | "ok" | "weak";

export interface NavState {
  active: boolean;
  route: RouteResult | null;
  stops: Stop[];
  /** Tussenpunten van de huidige route (leg i eindigt bij waypoints[i]). */
  waypoints: Waypoint[];
  fix: Fix | null;
  heading: number;
  progress: NavProgress | null;
  anchor: NavAnchor | null;
  /** Resterende tijd, gecorrigeerd met je echte tempo (s). */
  eta: number | null;
  /** Huidige snelheid in km/u (of null). */
  speedKmh: number | null;
  gps: GpsStatus;
  rerouting: boolean;
  arrived: boolean;
  following: boolean;
  muted: boolean;
  banner: string | null;
  tracker: RouteTracker | null;
  report: TripReport | null;
  newBadges: BadgeId[];
  /** Navigeren op de normale/snelste route (geen stops, geen grappen). */
  plain: boolean;
  /** Actuele verkeersmeldingen (NDW), ververst tijdens het rijden. */
  traffic: TrafficEvent[] | null;
  /** Eerstvolgende file of afsluiting op je route. */
  trafficAhead: { kind: TrafficKind; dist: number; delay: number; road?: string } | null;
}

const INITIAL: NavState = {
  active: false,
  route: null,
  stops: [],
  waypoints: [],
  fix: null,
  heading: 0,
  progress: null,
  anchor: null,
  eta: null,
  speedKmh: null,
  gps: "searching",
  rerouting: false,
  arrived: false,
  following: true,
  muted: false,
  banner: null,
  tracker: null,
  report: null,
  newBadges: [],
  plain: false,
  traffic: null,
  trafficAhead: null,
};

/** Om de hoeveel tijd we tijdens het rijden het verkeer opnieuw ophalen. */
const TRAFFIC_REFRESH_MS = 3 * 60_000;
/** Vanaf deze afstand waarschuwen we voor een file. */
const TRAFFIC_WARN_M = 3000;

export function useNavigation(opts: Options) {
  const [state, setState] = useState<NavState>(INITIAL);
  const optsRef = useRef(opts);
  optsRef.current = opts;

  // Veranderlijke navigatiedata in refs: GPS-callbacks moeten altijd de laatste stand zien.
  const r = useRef({
    active: false,
    tracker: null as RouteTracker | null,
    end: null as LngLat | null,
    waypoints: [] as Waypoint[],
    stops: [] as Stop[],
    lastFix: null as Fix | null,
    lastFixReal: 0,
    heading: 0,
    speedMps: 0,
    warm: false,
    warmStart: 0,
    offSince: null as number | null,
    offCount: 0,
    lastReroute: -Infinity,
    rerouting: false,
    announced: new Set<string>(),
    passed: 0,
    lastNext: -1,
    overSince: null as number | null,
    penalty: "none" as "none" | "scheduled" | "done",
    penaltyAt: 0,
    lastSpoke: 0,
    arrived: false,
    stopWatch: null as null | (() => void),
    sim: null as DriveSimulator | null,
    seed: 1,
    // Tempo: echte tijd vs. OSRM-verwachting over het afgelegde stuk.
    paceReal: 0,
    paceExpected: 0,
    lastAlong: 0,
    lastTimeAt: 0,
    // Ritstatistieken.
    startedAt: 0,
    distance: 0,
    roundabouts: 0,
    ferries: 0,
    reroutes: 0,
    gaveUp: false,
    plain: false,
    sights: [] as Sight[],
    seen: [] as { kind: Stop["kind"]; name: string; near?: string }[],
    seenIds: new Set<string>(),
    weakTimer: null as ReturnType<typeof setInterval> | null,
    trafficTimer: null as ReturnType<typeof setInterval> | null,
    trafficEvents: [] as TrafficEvent[],
    trafficHits: [] as TrafficHit[],
    trafficSaid: new Set<string>(),
  });

  const msgs = () => MESSAGES[optsRef.current.locale];
  const say = useCallback((text: string, interrupt = false) => {
    speech.speak(text, optsRef.current.speechLang, { interrupt });
    r.current.lastSpoke = r.current.lastFix?.timestamp ?? Date.now();
  }, []);

  /* ---------------------------------------------------- Scherm wakker */
  useEffect(() => {
    const onVis = () => {
      if (document.visibilityState === "visible" && r.current.active && !r.current.arrived) void reacquireWakeLock();
    };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, []);

  /* ------------------------------------------------- Maximumsnelheden */
  const loadMaxspeeds = useCallback(async (route: RouteResult) => {
    const o = optsRef.current;
    let known = route.maxspeeds.some((m) => m != null);
    if (!known && route.nodes?.length) {
      try {
        const res = await fetch("/api/maxspeed", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ nodes: route.nodes }),
        });
        const j = (await res.json()) as { maxspeeds?: (number | null)[] };
        if (j.maxspeeds?.length) {
          // In-place: de tracker en simulator lezen dezelfde array.
          const n = Math.min(j.maxspeeds.length, route.maxspeeds.length);
          for (let i = 0; i < n; i++) route.maxspeeds[i] = j.maxspeeds[i];
          known = j.maxspeeds.some((m) => m != null);
        }
      } catch {
        // Geen limieten = geen snelheidsbord en geen straf.
      }
    }
    if (!known && o.simulate && o.difficulty === "hardcore" && r.current.active) o.onToast(MESSAGES[o.locale].toast.noSpeedData);
  }, []);

  /* ----------------------------------------------------------- Herberekenen */
  const setRoute = useCallback(
    (route: RouteResult, waypoints: Waypoint[]) => {
      const tracker = new RouteTracker(route);
      const cur = r.current;
      cur.tracker = tracker;
      cur.waypoints = waypoints;
      cur.passed = 0;
      cur.lastNext = -1;
      cur.lastAlong = 0;
      cur.lastTimeAt = 0;
      cur.announced = new Set();
      cur.trafficHits = hitsOnRoute(cur.trafficEvents, route);
      setState((s) => ({ ...s, route, tracker, waypoints }));
      void loadMaxspeeds(route);
    },
    [loadMaxspeeds],
  );

  const reroute = useCallback(
    async (from: LngLat, waypoints: Waypoint[], reason: "offroute" | "penalty" | "giveup" | "start") => {
      const cur = r.current;
      if (cur.rerouting || !cur.end) return;
      cur.rerouting = true;
      cur.lastReroute = cur.lastFix?.timestamp ?? Date.now();
      if (reason === "offroute") cur.reroutes++;
      setState((s) => ({ ...s, rerouting: true }));
      try {
        // Rijrichting meegeven: OSRM laat je dan niet omkeren als dat niet hoeft.
        const moving = cur.speedMps > 3;
        const route = await fetchRoute(
          [from, ...waypoints.map((w) => w.coord), cur.end],
          excludesFor(optsRef.current.prefs),
          undefined,
          { bearing: moving ? cur.heading : null },
        );
        if (!cur.active) return;
        setRoute(route, waypoints);
        if (reason === "offroute") say(cur.plain ? msgs().mode.reroute : msgs().speech.reroute);
      } catch {
        // Oude route houden; de cooldown voorkomt dat we de server bestoken.
      } finally {
        cur.rerouting = false;
        cur.offCount = 0;
        cur.offSince = null;
        setState((s) => ({ ...s, rerouting: false }));
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [say, setRoute],
  );

  /* --------------------------------------------------------------- Bronnen */
  const stopSources = useCallback(() => {
    const cur = r.current;
    cur.stopWatch?.();
    cur.stopWatch = null;
    cur.sim?.stop();
    cur.sim = null;
    if (cur.weakTimer) clearInterval(cur.weakTimer);
    cur.weakTimer = null;
    if (cur.trafficTimer) clearInterval(cur.trafficTimer);
    cur.trafficTimer = null;
  }, []);

  /* ------------------------------------------------------- Aankomst */
  const finish = useCallback(
    (fix: Fix, p: NavProgress) => {
      const cur = r.current;
      const o = optsRef.current;
      cur.arrived = true;
      const msg = MESSAGES[o.locale];
      const prank = cur.stops.find((s) => s.hidden);
      say(cur.plain ? msg.mode.arrive : msg.speech.arrive, true);
      if (prank) say(msg.speech.prankArrive(prank.name));
      stopSources();
      void allowSleep();
      void haptic("alert");

      const report: TripReport = {
        difficulty: cur.plain && !cur.gaveUp ? "normal" : o.difficulty,
        duration: Math.max(0, (fix.timestamp - cur.startedAt) / 1000),
        fastest: o.plan?.fastest.duration ?? 0,
        distance: cur.distance,
        roundabouts: cur.roundabouts,
        ferries: cur.ferries,
        reroutes: cur.reroutes,
        penalty: cur.penalty === "done" && !cur.gaveUp,
        gaveUp: cur.gaveUp,
        prankName: prank && !cur.gaveUp ? prank.name : null,
        endedAt: Date.now(),
        seen: cur.seen,
      };
      // Badges zijn voor de verkeerde routes; een gewone rit telt niet mee.
      const newBadges = report.difficulty === "normal" ? [] : recordTrip(report, fix.coord);
      setState((s) => ({ ...s, arrived: true, progress: p, fix, speedKmh: 0, report, newBadges }));
    },
    [say, stopSources],
  );

  /* -------------------------------------------------- Positie verwerken */
  const onFix = useCallback(
    (fix: Fix) => {
      const cur = r.current;
      if (!cur.active || !cur.tracker || cur.arrived) return;
      const o = optsRef.current;
      const msg = MESSAGES[o.locale];
      const ts = fix.timestamp;
      const prev = cur.lastFix;
      cur.lastFixReal = performance.now();

      // 0. Opwarmen: wacht op een nauwkeurige eerste positie (max. 8 s).
      if (!cur.warm) {
        if (!cur.warmStart) cur.warmStart = performance.now();
        if (fix.accuracy > 50 && performance.now() - cur.warmStart < WARMUP_MAX_MS) {
          setState((s) => ({ ...s, gps: "searching", fix }));
          return;
        }
        cur.warm = true;
        cur.startedAt = ts;
        cur.lastReroute = -Infinity;
        // Ver van de route bij de start? Dan meteen vanaf hier rekenen.
        const first = cur.tracker.update(fix.coord, { heading: null, speed: null, accuracy: fix.accuracy });
        if (first.offRoute > 150 && !o.simulate) {
          cur.lastFix = fix;
          void reroute(fix.coord, cur.waypoints, "start");
        }
      }

      // Koers: GPS-heading bij snelheid, anders koers tussen punten, anders de routerichting.
      const moved = prev ? haversine(prev.coord, fix.coord) : 0;
      let heading = cur.heading;
      if (fix.heading != null && !Number.isNaN(fix.heading) && (fix.speed ?? 0) > 1.5) heading = fix.heading;
      else if (prev && moved > Math.max(4, fix.accuracy * 0.5)) heading = bearing(prev.coord, fix.coord);

      // Snelheid: van GPS, of afgeleid; licht afgevlakt.
      let mps: number | null = fix.speed != null && !Number.isNaN(fix.speed) && fix.speed >= 0 ? fix.speed : null;
      if (mps == null && prev && ts > prev.timestamp) mps = moved / ((ts - prev.timestamp) / 1000);
      if (mps != null) cur.speedMps = cur.speedMps ? cur.speedMps * 0.4 + mps * 0.6 : mps;
      const speedKmh = mps != null ? cur.speedMps * 3.6 : null;

      const tracker = cur.tracker;
      const p = tracker.update(fix.coord, { heading: (fix.speed ?? cur.speedMps) > 2.5 ? heading : null, speed: cur.speedMps, accuracy: fix.accuracy });
      if (!prev) heading = p.routeHeading;
      // Op de route met snelheid: routerichting is stabieler dan GPS-heading.
      if (p.offRoute < 20 && cur.speedMps > 3 && Math.abs(((heading - p.routeHeading + 540) % 360) - 180) < 45) heading = p.routeHeading;
      cur.heading = heading;

      // Afgelegde afstand (zonder GPS-sprongen).
      if (prev && moved < 300) cur.distance += moved;
      cur.lastFix = fix;

      // Tempo bijhouden voor een eerlijkere aankomsttijd.
      if (p.along > cur.lastAlong && prev && p.offRoute < 40) {
        cur.paceReal += Math.max(0, (ts - prev.timestamp) / 1000);
        cur.paceExpected += Math.max(0, p.timeAtAlong - cur.lastTimeAt);
      }
      cur.lastAlong = p.along;
      cur.lastTimeAt = p.timeAtAlong;
      const paceFactor = cur.paceExpected > 120 ? Math.min(1.5, Math.max(0.75, cur.paceReal / cur.paceExpected)) : 1;
      let eta = p.remainingTime * (0.5 + 0.5 * paceFactor);

      // Files vóór je: vertraging bij de aankomsttijd, en op tijd waarschuwen.
      let trafficAhead: NavState["trafficAhead"] = null;
      for (const h of cur.trafficHits) {
        const end = h.along + h.length;
        if (end < p.along || h.kind === "roadworks") continue;
        // Sta je er al in? Dan telt alleen het stuk dat nog komt.
        const left = h.length > 0 ? Math.min(1, (end - p.along) / h.length) : 1;
        eta += h.delay * left;
        const dist = Math.max(0, h.along - p.along);
        const matters = h.delay >= 60 || h.kind === "closure" || h.kind === "accident";
        if (!matters) continue;
        trafficAhead ??= { kind: h.kind, dist, delay: Math.round(h.delay * left), road: h.road };
        if (dist < TRAFFIC_WARN_M && dist > 150 && !cur.trafficSaid.has(h.id)) {
          cur.trafficSaid.add(h.id);
          say(msg.traffic.ahead(h.kind, h.road, spokenDistance(dist, o.locale, o.units), Math.round(h.delay / 60)));
          void haptic("alert");
        }
      }

      // Rotondes en ponten tellen zodra je ze passeert.
      if (cur.lastNext >= 0 && p.next !== cur.lastNext) {
        for (let i = cur.lastNext; i < (p.next < 0 ? tracker.route.steps.length : p.next); i++) {
          const st = tracker.route.steps[i];
          if (st.type === "roundabout" || st.type === "rotary" || st.type === "roundabout turn") cur.roundabouts++;
          if (st.mode === "ferry" && tracker.route.steps[i - 1]?.mode !== "ferry") cur.ferries++;
        }
      }
      cur.lastNext = p.next;

      // 1. Afwijken van de route. Drempel schaalt mee met de GPS-nauwkeurigheid;
      //    pas na ≥3 fixes en ≥4 s (of meteen bij een grote afwijking).
      const threshold = Math.max(BASE_OFF_ROUTE_M, Math.min(120, fix.accuracy * 1.5 + 15));
      const wrongWay = cur.speedMps > 3 && Math.abs(((heading - p.routeHeading + 540) % 360) - 180) > 60;
      if (p.offRoute > threshold) {
        cur.offCount++;
        cur.offSince ??= ts;
      } else {
        cur.offCount = 0;
        cur.offSince = null;
      }
      const clearlyOff =
        (cur.offCount >= 3 && ts - (cur.offSince ?? ts) >= 4000) ||
        (cur.offCount >= 2 && (p.offRoute > threshold * 2 || wrongWay));
      if (clearlyOff && ts - cur.lastReroute >= REROUTE_COOLDOWN_MS && !cur.rerouting) {
        void reroute(fix.coord, cur.waypoints.slice(cur.passed), "offroute");
      }

      // 2. Tussenstops gepasseerd.
      if (p.passedWaypoints > cur.passed) {
        for (let i = cur.passed; i < p.passedWaypoints; i++) {
          const w = cur.waypoints[i];
          if (!w || w.secondary) continue;
          const stop = cur.stops.find((s) => s.id === w.stopId);
          if (stop && !stop.hidden) say(msg.speech.stopReached(stop.name));
          if (stop && !stop.hidden && stop.kind !== "penalty" && !cur.seenIds.has(stop.id)) {
            cur.seenIds.add(stop.id);
            cur.seen.push({ kind: stop.kind, name: stop.name, near: stop.near });
          }
        }
        cur.passed = p.passedWaypoints;
      }

      // 2b. Plekken waar je langs rijdt (zonder te stoppen).
      for (const sight of cur.sights) {
        if (cur.seenIds.has(sight.id)) continue;
        if (haversine(sight.coord, fix.coord) < 120) {
          cur.seenIds.add(sight.id);
          cur.seen.push({ kind: sight.kind, name: sight.name });
        }
      }

      // 3. Aankomst.
      if (p.remainingDist < 25 && tracker.total > 0 && p.offRoute < 60) {
        finish(fix, p);
        return;
      }

      // 4. Afslagen aankondigen, op basis van tijd tot de afslag.
      if (p.next >= 0 && p.offRoute <= threshold) {
        const step = tracker.route.steps[p.next];
        const v = Math.max(4, cur.speedMps || 10);
        const tTo = p.distToNext / v;
        const isFinal = tracker.isFinal(p.next);
        const stopFor = (st: typeof step) =>
          st.type === "arrive" && !tracker.isFinal(tracker.route.steps.indexOf(st))
            ? cur.stops.find((s) => s.id === cur.waypoints[st.leg]?.stopId)
            : undefined;
        const stopName = (st: typeof step) => {
          const s = stopFor(st);
          return s ? (s.hidden ? msg.hiddenStop.name : s.name) : undefined;
        };
        const text = instruction(step, o.locale, { isFinal, stopName: stopName(step) });
        const key = `${tracker.route.duration}:${p.next}`;

        // Twee afslagen kort na elkaar: in één zin.
        let chained = "";
        const key2 = `${tracker.route.duration}:${p.next2}`;
        if (p.next2 >= 0 && p.gapToNext2 < Math.max(120, v * 8) && step.type !== "arrive") {
          const s2 = tracker.route.steps[p.next2];
          chained = msg.more.then(chainedInstruction(s2, o.locale, { isFinal: tracker.isFinal(p.next2), stopName: stopName(s2) }));
        }

        if ((tTo <= 7 || p.distToNext <= 35) && !cur.announced.has(key + ":near")) {
          cur.announced.add(key + ":near").add(key + ":far").add(key + ":early");
          if (step.type !== "arrive") {
            say(text + chained, true);
            void haptic("turn");
          }
          // De tweede afslag is dan al genoemd; alleen nog kort "nu" bij aankomst daar.
          if (chained) cur.announced.add(key2 + ":far").add(key2 + ":early");
        } else if (!isFinal && tTo <= 25 && p.distToNext > 120 && !cur.announced.has(key + ":far")) {
          cur.announced.add(key + ":far").add(key + ":early");
          say(msg.speech.inDistance(spokenDistance(p.distToNext, o.locale, o.units), text) + chained);
        } else if (!isFinal && tTo <= 70 && p.distToNext > 1200 && v > 18 && !cur.announced.has(key + ":early")) {
          // Op de snelweg: ruim van tevoren een eerste waarschuwing.
          cur.announced.add(key + ":early");
          say(msg.speech.inDistance(spokenDistance(p.distToNext, o.locale, o.units), text));
        } else if (!cur.announced.has("follow:" + tracker.route.duration) && p.distToNext > 2000 && !cur.rerouting) {
          // Lang rechtdoor na de start of een herberekening: zeg dat ook even.
          cur.announced.add("follow:" + tracker.route.duration);
          const road = roadName(tracker.route.steps[Math.max(0, p.next - 1)] ?? step);
          say(msg.more.follow(road, spokenDistance(p.distToNext, o.locale, o.units)));
        }
      }

      // 5. Hardcore: te hard rijden → één uitgestelde strafomweg.
      if (o.difficulty === "hardcore" && !cur.plain && cur.penalty === "none" && !cur.gaveUp) {
        const limit = p.maxspeed;
        const margin = o.units === "imperial" ? 8 * KMH_PER_MPH : 12;
        if (limit != null && speedKmh != null && speedKmh >= limit + margin && p.offRoute < 40) {
          cur.overSince ??= ts;
          if (ts - cur.overSince >= SPEEDING_HOLD_MS) {
            cur.penalty = "scheduled";
            cur.penaltyAt = ts + (120 + Math.random() * 120) * 1000;
          }
        } else cur.overSince = null;
      }
      if (cur.penalty === "scheduled" && ts >= cur.penaltyAt && !cur.rerouting) {
        cur.penalty = "done";
        const stop = penaltyStop(tracker.route, p.along, o.locale, cur.seed++);
        cur.stops = [...cur.stops, stop];
        const remaining = [...cur.waypoints.slice(cur.passed), { coord: stop.coord, stopId: stop.id }];
        say(msg.speech.penalty, true);
        void haptic("alert");
        setState((s) => ({ ...s, stops: cur.stops, banner: msg.speech.penaltyBanner }));
        void reroute(fix.coord, remaining, "penalty");
      }

      // 6. Af en toe een droge opmerking, als het verder stil is.
      if (!cur.plain && ts - cur.lastSpoke > 6 * 60 * 1000 && p.distToNext > 1500) {
        const list = DRIVE_REMARKS[o.locale];
        say(list[Math.floor(Math.random() * list.length)]);
      }

      const anchor: NavAnchor = {
        along: p.along,
        offRoute: p.offRoute,
        coord: fix.coord,
        heading,
        speed: cur.speedMps * (o.simulate ? SIM_SPEEDUP : 1),
        at: performance.now(),
        maxExtrapolate: 3000,
      };
      setState((s) => ({ ...s, fix, heading, progress: p, anchor, eta, speedKmh, gps: "ok", trafficAhead }));
    },
    [reroute, say, finish],
  );

  /* ------------------------------------------------------------ Starten */
  const start = useCallback((startOpts: { fastest?: boolean } = {}) => {
    const o = optsRef.current;
    const plan = o.plan;
    if (!plan) return;
    // De normale route volgen: zelfde navigatie, zonder stops, grappen of straf.
    const fastest = Boolean(startOpts.fastest) || plan.difficulty === "normal";
    const route = fastest ? plan.fastest : plan.worst;
    const stops = fastest ? [] : plan.stops;
    const waypoints = fastest ? [] : plan.waypoints;
    const cur = r.current;
    const msg = MESSAGES[o.locale];

    // Binnen de klik: spraak ontgrendelen en scherm wakker houden.
    speech.unlock(o.speechLang);
    void keepAwake().then((ok) => {
      if (!ok) o.onToast(msg.toast.wakeLock);
    });

    Object.assign(cur, {
      active: true,
      end: plan.end.coord,
      stops,
      plain: fastest,
      sights: fastest ? [] : plan.sights,
      seen: [],
      seenIds: new Set<string>(),
      lastFix: null,
      lastFixReal: performance.now(),
      heading: 0,
      speedMps: 0,
      warm: false,
      warmStart: 0,
      offSince: null,
      offCount: 0,
      lastReroute: -Infinity,
      rerouting: false,
      overSince: null,
      penalty: "none",
      penaltyAt: 0,
      arrived: false,
      lastSpoke: Date.now(),
      seed: Math.floor(Math.random() * 1e9),
      paceReal: 0,
      paceExpected: 0,
      startedAt: Date.now(),
      distance: 0,
      roundabouts: 0,
      ferries: 0,
      reroutes: 0,
      gaveUp: false,
    });
    const tracker = new RouteTracker(route);
    cur.tracker = tracker;
    cur.trafficEvents = plan.traffic?.events ?? [];
    cur.trafficHits = hitsOnRoute(cur.trafficEvents, route);
    cur.trafficSaid = new Set();
    cur.waypoints = waypoints;
    cur.passed = 0;
    cur.lastNext = -1;
    cur.lastAlong = 0;
    cur.lastTimeAt = 0;
    cur.announced = new Set();

    setState({
      ...INITIAL,
      active: true,
      route,
      tracker,
      stops,
      waypoints,
      plain: fastest,
      muted: speech.isMuted(),
      gps: o.simulate ? "ok" : "searching",
      traffic: plan.traffic?.events ?? null,
    });

    // Verkeer verversen zolang je rijdt (alleen als er verkeersinfo is: Nederland).
    if (plan.traffic) {
      cur.trafficTimer = setInterval(async () => {
        if (!cur.active || cur.arrived || !cur.tracker) return;
        const line = cur.tracker.route.geometry.coordinates;
        const fromIdx = Math.max(0, line.findIndex((_, i) => cur.tracker!.acc[i] >= cur.lastAlong) - 1);
        const feed = await fetchTraffic(line.slice(fromIdx), undefined, 2000);
        if (!feed || !cur.active) return;
        cur.trafficEvents = feed.events;
        cur.trafficHits = hitsOnRoute(feed.events, cur.tracker.route);
        setState((s) => ({ ...s, traffic: feed.events }));
      }, TRAFFIC_REFRESH_MS);
    }

    void loadMaxspeeds(route);
    const visible = stops.filter((s) => !s.hidden).length;
    say(msg.speech.start(visible), true);

    if (o.simulate) {
      cur.sim = new DriveSimulator({ getRoute: () => cur.tracker!.route, onFix: (f) => onFix(f) });
      cur.sim.start();
    } else {
      void watchLocation(
        (f: RawFix) =>
          onFix({ coord: [f.lng, f.lat], heading: f.heading, speed: f.speed, accuracy: f.accuracy, timestamp: f.timestamp }),
        (kind) => o.onToast(kind === "denied" ? msg.toast.geoDenied : msg.toast.geoFailed),
        { title: msg.more.bgTitle, message: msg.more.bgMessage },
      ).then((stopFn) => {
        if (cur.active) cur.stopWatch = stopFn;
        else stopFn();
      });
      // Geen fix meer ontvangen (tunnel, slecht bereik)? Kaart laat de pijl doorrijden.
      cur.weakTimer = setInterval(() => {
        if (!cur.active || cur.arrived || !cur.warm) return;
        const silent = performance.now() - cur.lastFixReal;
        setState((s) => {
          const weak = silent > GPS_WEAK_MS;
          if ((s.gps === "weak") === weak) return s;
          return {
            ...s,
            gps: weak ? "weak" : "ok",
            anchor: s.anchor ? { ...s.anchor, maxExtrapolate: weak ? 30000 : 3000 } : s.anchor,
          };
        });
      }, 1000);
    }
  }, [onFix, say, loadMaxspeeds]);

  const stop = useCallback(() => {
    const cur = r.current;
    cur.active = false;
    stopSources();
    speech.cancel();
    void allowSleep();
    setState(INITIAL);
  }, [stopSources]);

  const giveUp = useCallback(() => {
    const cur = r.current;
    const from = cur.lastFix?.coord ?? optsRef.current.plan?.start.coord;
    if (!from) return;
    cur.stops = [];
    cur.gaveUp = true;
    cur.plain = true;
    cur.penalty = "done";
    setState((s) => ({ ...s, stops: [], plain: true }));
    say(msgs().speech.giveUp, true);
    void reroute(from, [], "giveup");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reroute, say]);

  const toggleMute = useCallback(() => {
    const m = !speech.isMuted();
    speech.setMuted(m);
    setState((s) => ({ ...s, muted: m }));
  }, []);

  const setFollowing = useCallback((f: boolean) => setState((s) => ({ ...s, following: f })), []);
  const clearBanner = useCallback(() => setState((s) => ({ ...s, banner: null })), []);

  // Opruimen bij unmount.
  useEffect(
    () => () => {
      r.current.active = false;
      stopSources();
      void allowSleep();
    },
    [stopSources],
  );

  return { ...state, start, stop, giveUp, toggleMute, setFollowing, clearBanner };
}
