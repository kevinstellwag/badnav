"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { bearing, haversine } from "@/lib/geo";
import { MESSAGES, KMH_PER_MPH, spokenDistance } from "@/lib/i18n";
import { instruction, RouteTracker, type NavProgress } from "@/lib/navigation";
import { excludesFor, fetchRoute, penaltyStop } from "@/lib/planner";
import { DRIVE_REMARKS } from "@/lib/quips";
import { DriveSimulator, type Fix } from "@/lib/simulator";
import { speech } from "@/lib/speech";
import type { Difficulty, Locale, LngLat, Plan, Prefs, RouteResult, Stop, Units, Waypoint } from "@/lib/types";

const OFF_ROUTE_M = 45;
const REROUTE_COOLDOWN_MS = 15000;
const SPEEDING_HOLD_MS = 8000;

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

export interface NavState {
  active: boolean;
  route: RouteResult | null;
  stops: Stop[];
  /** Tussenpunten van de huidige route (leg i eindigt bij waypoints[i]). */
  waypoints: Waypoint[];
  fix: Fix | null;
  heading: number;
  progress: NavProgress | null;
  /** Huidige snelheid in km/u (of null). */
  speedKmh: number | null;
  rerouting: boolean;
  arrived: boolean;
  following: boolean;
  muted: boolean;
  banner: string | null;
  tracker: RouteTracker | null;
}

const INITIAL: NavState = {
  active: false,
  route: null,
  stops: [],
  waypoints: [],
  fix: null,
  heading: 0,
  progress: null,
  speedKmh: null,
  rerouting: false,
  arrived: false,
  following: true,
  muted: false,
  banner: null,
  tracker: null,
};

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
    heading: 0,
    offCount: 0,
    lastReroute: -Infinity,
    rerouting: false,
    announced: new Set<string>(),
    passed: 0,
    overSince: null as number | null,
    penalty: "none" as "none" | "scheduled" | "done",
    penaltyAt: 0,
    lastSpoke: 0,
    arrived: false,
    watchId: null as number | null,
    sim: null as DriveSimulator | null,
    wakeLock: null as WakeLockSentinel | null,
    seed: 1,
  });

  const t = () => MESSAGES[optsRef.current.locale];
  const say = useCallback((text: string, interrupt = false) => {
    speech.speak(text, optsRef.current.speechLang, { interrupt });
    r.current.lastSpoke = r.current.lastFix?.timestamp ?? Date.now();
  }, []);

  /* ------------------------------------------------------------ Wake lock */
  const requestWakeLock = useCallback(async () => {
    try {
      if (!("wakeLock" in navigator)) throw new Error("unsupported");
      r.current.wakeLock = await navigator.wakeLock.request("screen");
    } catch {
      optsRef.current.onToast(t().toast.wakeLock);
    }
  }, []);

  useEffect(() => {
    const onVis = () => {
      if (document.visibilityState === "visible" && r.current.active && !r.current.arrived) {
        navigator.wakeLock?.request("screen").then((l) => (r.current.wakeLock = l)).catch(() => {});
      }
    };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, []);

  /* ----------------------------------------------------------- Herberekenen */
  /**
   * Maximumsnelheden ophalen voor de huidige route (één keer per route).
   * OSRM levert de node-ID's, /api/maxspeed zoekt de limieten op in OSM.
   */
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

  const setRoute = useCallback(
    (route: RouteResult, waypoints: Waypoint[]) => {
      const tracker = new RouteTracker(route);
      r.current.tracker = tracker;
      r.current.waypoints = waypoints;
      r.current.passed = 0;
      r.current.announced = new Set();
      setState((s) => ({ ...s, route, tracker, waypoints }));
      void loadMaxspeeds(route);
    },
    [loadMaxspeeds],
  );

  const reroute = useCallback(
    async (from: LngLat, waypoints: Waypoint[], reason: "offroute" | "penalty" | "giveup") => {
      const cur = r.current;
      if (cur.rerouting || !cur.end) return;
      cur.rerouting = true;
      cur.lastReroute = cur.lastFix?.timestamp ?? Date.now();
      setState((s) => ({ ...s, rerouting: true }));
      try {
        const route = await fetchRoute([from, ...waypoints.map((w) => w.coord), cur.end], excludesFor(optsRef.current.prefs));
        if (!cur.active) return;
        setRoute(route, waypoints);
        if (reason === "offroute") say(t().speech.reroute);
      } catch {
        // Oude route houden; cooldown voorkomt dat we de server bestoken.
      } finally {
        cur.rerouting = false;
        cur.offCount = 0;
        setState((s) => ({ ...s, rerouting: false }));
      }
    },
    [say, setRoute],
  );

  /* ------------------------------------------------------- Positie verwerken */
  const onFix = useCallback(
    (fix: Fix) => {
      const cur = r.current;
      if (!cur.active || !cur.tracker || cur.arrived) return;
      const o = optsRef.current;
      const msg = MESSAGES[o.locale];
      const ts = fix.timestamp;
      const prev = cur.lastFix;

      // Koers: GPS-heading, anders koers tussen twee punten, anders de routerichting.
      const moved = prev ? haversine(prev.coord, fix.coord) : 0;
      let heading = cur.heading;
      if (fix.heading != null && !Number.isNaN(fix.heading) && (fix.speed ?? 0) > 1) heading = fix.heading;
      else if (prev && moved > 4) heading = bearing(prev.coord, fix.coord);

      // Snelheid: van GPS, of afgeleid uit de verplaatsing.
      let speedKmh: number | null = fix.speed != null && !Number.isNaN(fix.speed) ? fix.speed * 3.6 : null;
      if (speedKmh == null && prev && ts > prev.timestamp) speedKmh = (moved / ((ts - prev.timestamp) / 1000)) * 3.6;

      const tracker = cur.tracker;
      const p = tracker.update(fix.coord);
      if (!prev && heading === 0) heading = p.routeHeading;
      cur.heading = heading;
      cur.lastFix = fix;

      // 1. Afwijken van de route (twee fixes op rij, met cooldown).
      if (p.offRoute > OFF_ROUTE_M && fix.accuracy < 60) cur.offCount++;
      else cur.offCount = 0;
      if (cur.offCount >= 2 && ts - cur.lastReroute >= REROUTE_COOLDOWN_MS && !cur.rerouting) {
        void reroute(fix.coord, cur.waypoints.slice(cur.passed), "offroute");
      }

      // 2. Tussenstops gepasseerd.
      if (p.passedWaypoints > cur.passed) {
        for (let i = cur.passed; i < p.passedWaypoints; i++) {
          const w = cur.waypoints[i];
          if (!w || w.secondary) continue;
          const stop = cur.stops.find((s) => s.id === w.stopId);
          if (stop && !stop.hidden) say(msg.speech.stopReached(stop.name));
        }
        cur.passed = p.passedWaypoints;
      }

      // 3. Aankomst.
      if (p.remainingDist < 25 && tracker.total > 0) {
        cur.arrived = true;
        const prank = cur.stops.find((s) => s.hidden);
        say(msg.speech.arrive, true);
        if (prank) say(msg.speech.prankArrive(prank.name));
        stopSources();
        cur.wakeLock?.release().catch(() => {});
        cur.wakeLock = null;
        setState((s) => ({ ...s, arrived: true, progress: p, fix, heading, speedKmh: 0 }));
        return;
      }

      // 4. Afslagen aankondigen.
      if (p.next >= 0 && p.offRoute <= OFF_ROUTE_M) {
        const step = tracker.route.steps[p.next];
        const mps = Math.max(5, (speedKmh ?? 50) / 3.6);
        const near = Math.max(45, mps * 6);
        const far = mps > 22 ? 1500 : mps > 14 ? 800 : 400;
        const isFinal = tracker.isFinal(p.next);
        const stop =
          step.type === "arrive" && !isFinal ? cur.stops.find((s) => s.id === cur.waypoints[step.leg]?.stopId) : undefined;
        const text = instruction(step, o.locale, { isFinal, stopName: stop ? (stop.hidden ? msg.hiddenStop.name : stop.name) : undefined });
        const key = `${tracker.route.duration}:${p.next}`;
        if (p.distToNext <= near && !cur.announced.has(key + ":near")) {
          cur.announced.add(key + ":near");
          cur.announced.add(key + ":far");
          if (step.type !== "arrive") say(text, true);
        } else if (!isFinal && p.distToNext <= far && p.distToNext > near * 2.5 && !cur.announced.has(key + ":far")) {
          cur.announced.add(key + ":far");
          say(msg.speech.inDistance(spokenDistance(p.distToNext, o.locale, o.units), text));
        }
      }

      // 5. Hardcore: te hard rijden → één uitgestelde strafomweg.
      if (o.difficulty === "hardcore" && cur.penalty === "none") {
        const limit = p.maxspeed;
        const margin = o.units === "imperial" ? 8 * KMH_PER_MPH : 12;
        if (limit != null && speedKmh != null && speedKmh >= limit + margin) {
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
        setState((s) => ({ ...s, stops: cur.stops, banner: msg.speech.penaltyBanner }));
        void reroute(fix.coord, remaining, "penalty");
      }

      // 6. Af en toe een droge opmerking, als het verder stil is.
      if (ts - cur.lastSpoke > 6 * 60 * 1000 && p.distToNext > 1500) {
        const list = DRIVE_REMARKS[o.locale];
        say(list[Math.floor(Math.random() * list.length)]);
      }

      setState((s) => ({ ...s, fix, heading, progress: p, speedKmh }));
    },
    // stopSources wordt hieronder gedefinieerd en is stabiel via de ref.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [reroute, say],
  );

  /* ---------------------------------------------------------- Bronnen */
  const stopSources = () => {
    const cur = r.current;
    if (cur.watchId != null) navigator.geolocation.clearWatch(cur.watchId);
    cur.watchId = null;
    cur.sim?.stop();
    cur.sim = null;
  };

  const start = useCallback(() => {
    const o = optsRef.current;
    const plan = o.plan;
    if (!plan) return;
    const cur = r.current;
    const msg = MESSAGES[o.locale];

    // Binnen de klik: spraak ontgrendelen en scherm wakker houden.
    speech.unlock(o.speechLang);
    void requestWakeLock();

    Object.assign(cur, {
      active: true,
      end: plan.end.coord,
      stops: plan.stops,
      lastFix: null,
      heading: 0,
      offCount: 0,
      lastReroute: -Infinity,
      rerouting: false,
      overSince: null,
      penalty: "none",
      penaltyAt: 0,
      arrived: false,
      lastSpoke: Date.now(),
      seed: Math.floor(Math.random() * 1e9),
    });
    const tracker = new RouteTracker(plan.worst);
    cur.tracker = tracker;
    cur.waypoints = plan.waypoints;
    cur.passed = 0;
    cur.announced = new Set();

    setState({
      ...INITIAL,
      active: true,
      route: plan.worst,
      tracker,
      stops: plan.stops,
      waypoints: plan.waypoints,
      muted: speech.isMuted(),
    });

    const visible = plan.stops.filter((s) => !s.hidden).length;
    say(msg.speech.start(visible), true);

    void loadMaxspeeds(plan.worst);

    if (o.simulate) {
      cur.sim = new DriveSimulator({ getRoute: () => cur.tracker!.route, onFix: (f) => onFix(f) });
      cur.sim.start();
    } else if ("geolocation" in navigator) {
      cur.watchId = navigator.geolocation.watchPosition(
        (pos) =>
          onFix({
            coord: [pos.coords.longitude, pos.coords.latitude],
            heading: pos.coords.heading,
            speed: pos.coords.speed,
            accuracy: pos.coords.accuracy,
            timestamp: pos.timestamp || Date.now(),
          }),
        (err) => {
          if (err.code === err.PERMISSION_DENIED) o.onToast(msg.toast.geoDenied);
        },
        { enableHighAccuracy: true, maximumAge: 1000, timeout: 20000 },
      );
    } else {
      o.onToast(msg.toast.geoUnsupported);
    }
  }, [onFix, requestWakeLock, say, loadMaxspeeds]);

  const stop = useCallback(() => {
    const cur = r.current;
    cur.active = false;
    stopSources();
    speech.cancel();
    cur.wakeLock?.release().catch(() => {});
    cur.wakeLock = null;
    setState(INITIAL);
  }, []);

  const giveUp = useCallback(() => {
    const cur = r.current;
    const from = cur.lastFix?.coord ?? optsRef.current.plan?.start.coord;
    if (!from) return;
    cur.stops = [];
    cur.penalty = "done";
    setState((s) => ({ ...s, stops: [] }));
    say(MESSAGES[optsRef.current.locale].speech.giveUp, true);
    void reroute(from, [], "giveup");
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
      r.current.wakeLock?.release().catch(() => {});
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  return { ...state, start, stop, giveUp, toggleMute, setFollowing, clearBanner };
}
