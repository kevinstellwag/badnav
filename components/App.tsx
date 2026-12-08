"use client";

import dynamic from "next/dynamic";
import { ChevronRight, Crosshair, Layers, Leaf, Loader2, Moon, Navigation, RotateCw, Share2, Shuffle, Sun } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import BottomSheet, { type SheetSnap } from "./BottomSheet";
import DifficultySelector from "./DifficultySelector";
import KindIcon from "./KindIcon";
import MapStyleSheet from "./MapStyleSheet";
import NavigationView from "./NavigationView";
import OptionsSheet from "./OptionsSheet";
import SearchPill from "./SearchPill";
import type { MapHandle } from "./MapView";
import { useNavigation } from "@/hooks/useNavigation";
import { appleMapsUrl, googleMapsUrl, stopsToWaypoints } from "@/lib/deeplinks";
import { exploredKm, onExploredChange, recordPosition } from "@/lib/explore";
import { highlightsOf, highlightSummary } from "@/lib/highlights";
import { mainHit } from "@/lib/traffic";
import TrafficIcon from "./TrafficIcon";
import { useI18n } from "@/lib/i18n";
import { MAP_THEMES, type MapTheme } from "@/lib/mapstyle";
import { THEME_VEHICLE, VEHICLES, type VehicleId } from "@/lib/vehicles";
import { onBackButton, setStatusBar, shareImage } from "@/lib/native";
import { isNight } from "@/lib/sun";
import { planWorstRoute } from "@/lib/planner";
import { regionConfig, regionFromCoord, regionFromLanguage } from "@/lib/region";
import { DEFAULT_PREFS, DIFFICULTY, type Difficulty, type LngLat, type Place, type Plan, type Prefs, type ThemePref } from "@/lib/types";

const MapView = dynamic(() => import("./MapView"), {
  ssr: false,
  loading: () => <div className="absolute inset-0 bg-ink-100 dark:bg-ink-900" />,
});

type Status = "idle" | "loading" | "done" | "error";
type Theme = "light" | "dark";

function load<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (raw != null) return JSON.parse(raw) as T;
  } catch {}
  return fallback;
}
function save(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {}
}

export default function App() {
  const { t, locale, units, dist, dur, speechLang } = useI18n();
  const mapRef = useRef<MapHandle>(null);
  const [themePref, setThemePref] = useState<ThemePref>("auto");
  const [systemDark, setSystemDark] = useState(false);
  const [clockTick, setClockTick] = useState(0);
  const [overviewKey, setOverviewKey] = useState(0);
  const [mapTheme, setMapTheme] = useState<MapTheme>("standard");
  const [vehiclePref, setVehiclePref] = useState<VehicleId | "auto">("auto");
  const [mapStyleOpen, setMapStyleOpen] = useState(false);
  const [exploreEmpty, setExploreEmpty] = useState(false);
  const [start, setStart] = useState<Place | null>(null);
  const [end, setEnd] = useState<Place | null>(null);
  const [difficulty, setDifficulty] = useState<Difficulty>("medium");
  const [prefs, setPrefs] = useState<Prefs>(DEFAULT_PREFS);
  const [simulate, setSimulate] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [plan, setPlan] = useState<Plan | null>(null);
  const [status, setStatus] = useState<Status>("idle");
  const [stage, setStage] = useState<"fastest" | "pois" | "worst">("fastest");
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [snap, setSnap] = useState<SheetSnap>("half");
  const [sheetH, setSheetH] = useState(300);
  const [pillBottom, setPillBottom] = useState(120);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [userLocation, setUserLocation] = useState<LngLat | undefined>();
  const [locating, setLocating] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [navInsets, setNavInsets] = useState({ top: 140, bottom: 110 });
  const abortRef = useRef<AbortController | null>(null);
  const autoRun = useRef(false);
  const [sharing, setSharing] = useState(false);
  const rowRefs = useRef<Record<string, HTMLLIElement | null>>({});

  const flash = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast((cur) => (cur === msg ? null : cur)), 4200);
  }, []);

  const nav = useNavigation({ plan, prefs, difficulty, simulate, locale, units, speechLang, onToast: flash });

  // Thema, voorkeuren (regio-afhankelijke standaard), moeilijkheid en simulatie laden.
  useEffect(() => {
    try {
      const tp = localStorage.getItem("dsr-theme");
      setThemePref(tp === "light" || tp === "dark" ? tp : "auto");
    } catch {}
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    setSystemDark(mq.matches);
    const onMq = (e: MediaQueryListEvent) => setSystemDark(e.matches);
    mq.addEventListener("change", onMq);
    const tick = setInterval(() => setClockTick((n) => n + 1), 5 * 60 * 1000);
    const regional = regionConfig(regionFromLanguage(navigator.language)).defaultPrefs;
    setPrefs({ ...DEFAULT_PREFS, ...regional, ...load<Partial<Prefs>>("dsr-prefs", {}) });
    const d = load<Difficulty>("dsr-difficulty", "medium");
    // "normal" is geen niveau meer; de normale route is nu een knop na het plannen.
    setDifficulty(d in DIFFICULTY && d !== "normal" ? d : "medium");

    // Gedeelde ViaVia geopend? (?from=lat,lng&fl=naam&to=lat,lng&tl=naam&d=niveau)
    const q = new URLSearchParams(window.location.search);
    const parse = (v: string | null): LngLat | null => {
      const m = v?.split(",").map(Number);
      return m && m.length === 2 && m.every(Number.isFinite) ? [m[1], m[0]] : null;
    };
    const from = parse(q.get("from"));
    const to = parse(q.get("to"));
    if (from && to) {
      setStart({ label: q.get("fl") || "Start", coord: from });
      setEnd({ label: q.get("tl") || "?", coord: to });
      const sd = q.get("d") as Difficulty | null;
      if (sd && sd in DIFFICULTY && sd !== "normal") setDifficulty(sd);
      autoRun.current = true;
      window.history.replaceState(null, "", window.location.pathname);
    }
    setSimulate(load("dsr-simulate", false));
    const mt = load<MapTheme>("dsr-maptheme", "standard");
    setMapTheme(MAP_THEMES.includes(mt) ? mt : "standard");
    const vp = load<VehicleId | "auto">("dsr-vehicle", "auto");
    setVehiclePref(vp === "auto" || VEHICLES.includes(vp) ? vp : "auto");
    setLoaded(true);
    return () => {
      mq.removeEventListener("change", onMq);
      clearInterval(tick);
    };
  }, []);
  useEffect(() => void (loaded && save("dsr-prefs", prefs)), [prefs, loaded]);
  useEffect(() => void (loaded && save("dsr-difficulty", difficulty)), [difficulty, loaded]);
  useEffect(() => void (loaded && save("dsr-simulate", simulate)), [simulate, loaded]);
  useEffect(() => void (loaded && save("dsr-maptheme", mapTheme)), [mapTheme, loaded]);
  useEffect(() => void (loaded && save("dsr-vehicle", vehiclePref)), [vehiclePref, loaded]);
  const vehicle: VehicleId = vehiclePref === "auto" ? THEME_VEHICLE[mapTheme] : vehiclePref;

  // Explore: elke rit kleurt de kaart een stukje in.
  const tripId = useRef("");
  useEffect(() => {
    if (!nav.active) return;
    if (!tripId.current) tripId.current = String(Date.now());
    if (nav.fix && nav.gps !== "searching") recordPosition(tripId.current, nav.fix.coord);
  }, [nav.active, nav.fix, nav.gps]);
  useEffect(() => {
    if (!nav.active) tripId.current = "";
  }, [nav.active]);
  useEffect(() => {
    const check = () => setExploreEmpty(exploredKm() < 0.05);
    check();
    return onExploredChange(check);
  }, []);

  const region = useMemo(
    () =>
      regionConfig(
        start ? regionFromCoord(start.coord) : typeof navigator !== "undefined" ? regionFromLanguage(navigator.language) : "benelux",
      ),
    [start],
  );

  // Automatisch thema: donker als de zon onder is op je positie (anders volgt het systeem).
  const sunSpot: LngLat | undefined = nav.fix?.coord ?? userLocation ?? start?.coord;
  const theme: Theme = useMemo(() => {
    if (themePref !== "auto") return themePref;
    if (sunSpot) return isNight(sunSpot[1], sunSpot[0]) ? "dark" : "light";
    return systemDark ? "dark" : "light";
    // Afronden op ~1 km zodat niet elke GPS-fix het thema herberekent.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [themePref, systemDark, clockTick, sunSpot ? Math.round(sunSpot[0] * 100) : 0, sunSpot ? Math.round(sunSpot[1] * 100) : 0]);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", theme === "dark");
    void setStatusBar(theme === "dark");
  }, [theme]);

  const changeThemePref = (tp: ThemePref) => {
    setThemePref(tp);
    try {
      localStorage.setItem("dsr-theme", tp);
    } catch {}
  };
  const toggleTheme = () => changeThemePref(theme === "dark" ? "light" : "dark");

  // Android-terugknop: eerst menu's sluiten, dan pas de app wegzetten.
  const optionsOpenRef = useRef(false);
  optionsOpenRef.current = optionsOpen || mapStyleOpen;
  useEffect(() => {
    let cleanup = () => undefined as void;
    void onBackButton(() => {
      if (optionsOpenRef.current) {
        setOptionsOpen(false);
        setMapStyleOpen(false);
        return true;
      }
      return false;
    }).then((c) => (cleanup = c));
    return () => cleanup();
  }, []);

  const activeFilters = useMemo(() => Object.values(prefs).filter(Boolean).length, [prefs]);

  /* ------------------------------------------------------- Route berekenen */
  const run = useCallback(
    async (opts: { shuffle?: boolean } = {}) => {
      if (!start || !end) return;
      abortRef.current?.abort();
      const ctrl = new AbortController();
      abortRef.current = ctrl;
      setStatus("loading");
      setError(null);
      setSelected(null);
      setSnap((s) => (s === "collapsed" ? "half" : s));
      try {
        const p = await planWorstRoute({
          start,
          end,
          difficulty,
          prefs,
          locale,
          seed: Math.floor(Math.random() * 1e9),
          avoidIds: opts.shuffle && plan ? new Set(plan.stops.map((s) => s.id)) : undefined,
          signal: ctrl.signal,
          onStage: setStage,
        });
        if (ctrl.signal.aborted) return;
        setPlan(p);
        setStatus("done");
      } catch (e) {
        if ((e as Error).name === "AbortError") return;
        setError((e as Error).message || "Error");
        setStatus("error");
      }
    },
    [start, end, difficulty, prefs, locale, plan],
  );

  useEffect(() => {
    abortRef.current?.abort();
    setPlan(null);
    setStatus("idle");
    setSelected(null);
  }, [start, end]);

  // Via een gedeelde link binnengekomen: meteen een ViaVia plannen.
  useEffect(() => {
    if (!autoRun.current || !loaded || !start || !end) return;
    autoRun.current = false;
    void run();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded, start, end]);

  // Instellingen veranderd terwijl er een route staat? Opnieuw rekenen (debounced, zodat
  // snel klikken niet meteen tien verzoeken naar OSRM en Overpass stuurt).
  const settingsKey = `${difficulty}|${locale}|${JSON.stringify(prefs)}`;
  const lastKey = useRef(settingsKey);
  useEffect(() => {
    if (lastKey.current === settingsKey || optionsOpen || nav.active) return;
    const id = setTimeout(() => {
      lastKey.current = settingsKey;
      if (status === "done") run();
    }, 450);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settingsKey, optionsOpen]);

  /* ------------------------------------------------------------- Locatie */
  const locate = () => {
    if (!("geolocation" in navigator)) {
      flash(t.toast.geoUnsupported);
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const c: LngLat = [pos.coords.longitude, pos.coords.latitude];
        setUserLocation(c);
        let sub: string | undefined;
        try {
          const r = await fetch(`/api/geocode?reverse=1&lat=${c[1]}&lon=${c[0]}&lang=${locale}`);
          const j = (await r.json()) as { results: Place[] };
          sub = j.results[0] ? [j.results[0].label, j.results[0].sub].filter(Boolean).join(", ") : undefined;
        } catch {}
        setStart({ label: locale === "nl" ? "Huidige locatie" : "Current location", sub, coord: c });
        setLocating(false);
        if (!end) mapRef.current?.flyTo(c, 13);
      },
      (err) => {
        setLocating(false);
        flash(err.code === err.PERMISSION_DENIED ? t.toast.geoDenied : t.toast.geoFailed);
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 },
    );
  };

  const selectStop = useCallback(
    (id: string) => {
      setSelected(id);
      const s = plan?.stops.find((x) => x.id === id);
      if (s) mapRef.current?.flyTo(s.coord, 14.5);
      setSnap((cur) => (cur === "open" || cur === "collapsed" ? "half" : cur));
      window.setTimeout(() => rowRefs.current[id]?.scrollIntoView({ behavior: "smooth", block: "nearest" }), 420);
    },
    [plan],
  );

  /* ---------------------------------------------------------------- Links */
  const links = useMemo(() => {
    if (!plan) return null;
    const wps = stopsToWaypoints(plan.stops);
    return {
      google: googleMapsUrl(plan.start.coord, plan.end.coord, wps),
      apple: appleMapsUrl(plan.start.coord, plan.end.coord, wps, { motorways: prefs.avoidMotorways, tolls: prefs.avoidTolls }),
      fastest: googleMapsUrl(plan.start.coord, plan.end.coord),
    };
  }, [plan, prefs.avoidMotorways, prefs.avoidTolls]);

  /** Deel de geplande ViaVia: afbeelding met kaart, highlights en vergelijking, plus een link. */
  const shareViaVia = async () => {
    if (!plan) return;
    setSharing(true);
    const all = [...plan.worst.geometry.coordinates, ...plan.fastest.geometry.coordinates];
    const midLat = (all.reduce((n, c) => n + c[1], 0) / all.length) * (Math.PI / 180);
    const xy = (c: LngLat): [number, number] => [c[0] * Math.cos(midLat), -c[1]];
    const pts = all.map(xy);
    const minX = Math.min(...pts.map((p) => p[0]));
    const maxX = Math.max(...pts.map((p) => p[0]));
    const minY = Math.min(...pts.map((p) => p[1]));
    const maxY = Math.max(...pts.map((p) => p[1]));
    // Zelfde verhouding als het kaartvak op de afbeelding (828 × 448).
    const scale = Math.max((maxX - minX) / 828, (maxY - minY) / 448) || 1;
    const offX = (828 - (maxX - minX) / scale) / 2 / 828;
    const offY = (448 - (maxY - minY) / scale) / 2 / 448;
    const norm = (c: LngLat): [number, number] => {
      const [x, y] = xy(c);
      return [+(offX + (x - minX) / scale / 828).toFixed(4), +(offY + (y - minY) / scale / 448).toFixed(4)];
    };
    const thinLine = (line: LngLat[]) => {
      const step = Math.max(1, Math.ceil(line.length / 300));
      return line.filter((_, i) => i % step === 0 || i === line.length - 1).map(norm);
    };
    const hl = highlightsOf(plan);
    const summary = highlightSummary(hl, t.via.count) || t.via.noHighlights;
    const link =
      `${window.location.origin}/?` +
      new URLSearchParams({
        from: `${plan.start.coord[1].toFixed(5)},${plan.start.coord[0].toFixed(5)}`,
        fl: plan.start.label,
        to: `${plan.end.coord[1].toFixed(5)},${plan.end.coord[0].toFixed(5)}`,
        tl: plan.end.label,
        d: plan.difficulty,
      }).toString();
    const body = {
      title: `${plan.start.label} → ${plan.end.label}`,
      via: `ViaVia · ${dur(plan.worst.duration + (plan.traffic?.viaDelay ?? 0))} · ${dist(plan.worst.distance)}`,
      normal: `${t.sheet.fastest} · ${dur(plan.fastest.duration + (plan.traffic?.fastestDelay ?? 0))}`,
      level: t.difficulty[plan.difficulty].label,
      chips: [
        ...hl.slice(0, 4).map((h) => t.via.count(h.kind, h.count)),
        ...(plan.scenicShare >= 0.15 ? [t.via.scenicShare(Math.round(plan.scenicShare * 100))] : []),
      ],
      story: plan.story,
      footer: `${t.via.tryIt} ${window.location.host}`,
      lines: { via: thinLine(plan.worst.geometry.coordinates), fast: thinLine(plan.fastest.geometry.coordinates) },
      pins: plan.stops.filter((s) => !s.hidden).map((s) => norm(s.coord)),
      start: norm(plan.start.coord),
      end: norm(plan.end.coord),
    };
    const text = t.via.shareText(plan.start.label, plan.end.label, plan.story || summary, dur(plan.worst.duration + (plan.traffic?.viaDelay ?? 0)), dur(plan.fastest.duration + (plan.traffic?.fastestDelay ?? 0)), link);
    const res = await shareImage(
      "/api/share",
      text,
      "viavia.png",
      { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) },
      link,
    );
    setSharing(false);
    if (res === "failed") flash(t.search.failed);
  };

  const startNavigation = () => {
    setSelected(null);
    nav.start();
  };

  /* ---------------------------------------------------------- Kaartlabels */
  const mapLabels = useMemo(
    () => ({
      delta: plan
        ? (() => {
            const d = plan.worst.duration + (plan.traffic?.viaDelay ?? 0) - plan.fastest.duration - (plan.traffic?.fastestDelay ?? 0);
            return d < -60 ? `−${dur(-d)}` : `+${dur(Math.max(0, d))}`;
          })()
        : "",
      // Staat er een file-labeltje op de normale route, dan zegt dat genoeg (en voorkomt het overlap).
      fastest:
        plan && !plan.traffic?.fastest.some((h) => h.delay >= 60 || h.kind === "closure" || h.kind === "accident")
          ? `${t.sheet.fastest} · ${dur(plan.fastest.duration)}`
          : "",
      traffic: t.traffic.kinds,
      jams: (() => {
        const tr = plan?.traffic;
        if (!tr) return [];
        const seen = new Set<string>();
        return [...tr.fastest, ...tr.via]
          .filter((h) => (h.kind === "jam" || h.kind === "slow" ? h.delay >= 60 : h.kind === "closure" || h.kind === "accident"))
          .filter((h) => !seen.has(h.id) && seen.add(h.id))
          .sort((a, b) => b.delay - a.delay)
          .slice(0, 3)
          .map((h) => ({ coord: h.point, text: h.delay >= 60 ? `${t.traffic.kinds[h.kind]} +${dur(h.delay)}` : t.traffic.kinds[h.kind] }));
      })(),
      ferry: t.kinds.ferry,
      kinds: t.kinds,
    }),
    [plan, dur, t],
  );

  /* ------------------------------------------------------------ Sheet-inhoud */
  const ready = Boolean(start && end);
  const sectionLabel = "mb-2 text-xs font-medium uppercase tracking-wide text-ink-400";
  let header: React.ReactNode;
  let body: React.ReactNode;

  if (status === "loading") {
    header = (
      <div className="pb-4" aria-live="polite">
        <div className="skeleton mb-2 h-5 w-4/5 rounded-md" />
        <p className="text-sm text-ink-500 dark:text-ink-400">{t.sheet.stages[stage]}</p>
      </div>
    );
    body = (
      <ul className="space-y-3 pt-1">
        {[0, 1, 2].map((i) => (
          <li key={i} className="flex items-center gap-3">
            <span className="skeleton h-8 w-8 shrink-0 rounded-full" />
            <span className="flex-1 space-y-2">
              <span className="skeleton block h-3.5 w-3/5 rounded" />
              <span className="skeleton block h-3 w-2/5 rounded" />
            </span>
          </li>
        ))}
        <li className="skeleton mt-4 h-12 rounded-2xl" />
        <li className="skeleton h-9 rounded-2xl opacity-70" />
      </ul>
    );
  } else if (status === "done" && plan) {
    // Met actuele files meegerekend (alleen Nederland).
    const tr = plan.traffic;
    const viaTotal = plan.worst.duration + (tr?.viaDelay ?? 0);
    const fastTotal = plan.fastest.duration + (tr?.fastestDelay ?? 0);
    const extra = Math.max(0, viaTotal - fastTotal);
    const fasterToday = viaTotal < fastTotal - 60;
    const jamFast = tr ? mainHit(tr.fastest.filter((h) => h.kind !== "roadworks" || h.delay > 0)) : null;
    const jamVia = tr ? mainHit(tr.via.filter((h) => h.kind !== "roadworks" || h.delay > 0)) : null;
    const hitText = (h: NonNullable<typeof jamFast>) => `${t.traffic.what(h.kind, h.road)}${h.delay >= 60 ? ` · +${dur(h.delay)}` : ""}`;
    const hl = highlightsOf(plan);
    header = (
      <div className="pb-4">
        <div className="flex items-baseline justify-between gap-3">
          <p className="tnum text-[20px] font-extrabold leading-tight tracking-tight">{t.via.headline(dur(viaTotal))}</p>
          <span className="shrink-0 rounded-md bg-ink-100 px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide text-ink-600 dark:bg-ink-800 dark:text-ink-300">
            {t.difficulty[plan.difficulty].label}
          </span>
        </div>
        {fasterToday ? (
          <p className="tnum mt-0.5 text-[13px] font-semibold text-emerald-700 dark:text-emerald-400">{t.traffic.faster(dur(fastTotal - viaTotal))}</p>
        ) : (
          <p className="tnum mt-0.5 text-[13px] text-ink-500 dark:text-ink-400">{t.via.vsNormal(dur(extra), dist(plan.worst.distance))}</p>
        )}

        {/* Het verhaal van de route: waarom deze rit de moeite waard is. */}
        {plan.story && <p className="mt-2.5 text-[15px] font-medium leading-snug text-ink-800 dark:text-ink-100">{plan.story}</p>}

        {/* Wat je tegenkomt: de reden om deze route te rijden. */}
        {hl.length > 0 ? (
          <ul className="mt-3 flex flex-wrap gap-1.5" aria-label={t.via.highlights}>
            {hl.map((h) => (
              <li
                key={h.kind}
                className="flex items-center gap-1.5 rounded-full bg-accent-soft py-1 pl-2 pr-2.5 text-[12.5px] font-semibold text-ink-900 dark:bg-accent/15 dark:text-accent"
              >
                <KindIcon kind={h.kind} size={14} />
                {t.via.count(h.kind, h.count)}
              </li>
            ))}
            {plan.scenicShare >= 0.15 && (
              <li className="tnum flex items-center gap-1.5 rounded-full bg-emerald-100 py-1 pl-2 pr-2.5 text-[12.5px] font-semibold text-emerald-900 dark:bg-emerald-400/15 dark:text-emerald-300">
                <Leaf size={14} />
                {t.via.scenicShare(Math.round(plan.scenicShare * 100))}
              </li>
            )}
          </ul>
        ) : (
          <p className="mt-3 text-[13px] text-ink-500 dark:text-ink-400">{t.via.noHighlights}</p>
        )}

        {/* Actuele files: op de normale route en (hopelijk niet) op de ViaVia. */}
        {(jamFast || jamVia) && (
          <div className="mt-3 space-y-1 rounded-2xl bg-danger/[0.07] px-3 py-2.5 text-[13px] leading-snug dark:bg-danger/15">
            {jamFast && (
              <p className="flex items-center gap-2 text-ink-800 dark:text-ink-100">
                <TrafficIcon kind={jamFast.kind} size={15} className="shrink-0 text-danger" />
                <span className="tnum">
                  <span className="text-ink-500 dark:text-ink-400">{t.traffic.onNormal}: </span>
                  <span className="font-semibold">{hitText(jamFast)}</span>
                </span>
              </p>
            )}
            {jamVia ? (
              <p className="flex items-center gap-2 text-ink-800 dark:text-ink-100">
                <TrafficIcon kind={jamVia.kind} size={15} className="shrink-0 text-danger" />
                <span className="tnum">
                  <span className="text-ink-500 dark:text-ink-400">{t.traffic.onVia}: </span>
                  <span className="font-semibold">{hitText(jamVia)}</span>
                </span>
              </p>
            ) : (
              <p className="pl-[23px] font-medium text-emerald-700 dark:text-emerald-400">{t.traffic.clearVia}</p>
            )}
            <p className="pl-[23px] text-[11px] text-ink-400">{t.traffic.source}</p>
          </div>
        )}

        <div className="mt-3 flex gap-2">
          <button
            type="button"
            onClick={startNavigation}
            className="flex h-[52px] flex-1 items-center justify-center gap-2 rounded-2xl bg-accent text-[15px] font-bold text-ink-900 shadow-sm transition active:scale-[0.98]"
          >
            <Navigation size={17} /> {t.sheet.startNav}
          </button>
          <button
            type="button"
            onClick={shareViaVia}
            disabled={sharing}
            aria-label={t.via.share}
            title={t.via.share}
            className="grid h-[52px] w-[52px] shrink-0 place-items-center rounded-2xl bg-ink-900 text-accent transition active:scale-95 disabled:opacity-60 dark:bg-ink-700"
          >
            {sharing ? <Loader2 size={19} className="animate-spin" /> : <Share2 size={19} />}
          </button>
        </div>
        {/* De normale route: altijd zichtbaar als vergelijking, nooit de hoofdzaak. */}
        <button
          type="button"
          onClick={() => {
            setSelected(null);
            nav.start({ fastest: true });
          }}
          className="mt-2 flex h-11 w-full items-center justify-between rounded-2xl px-4 text-[14px] font-semibold text-ink-600 ring-1 ring-ink-200 transition hover:bg-ink-50 active:scale-[0.99] dark:text-ink-300 dark:ring-ink-700 dark:hover:bg-ink-800"
        >
          <span className="tnum">
            {t.via.orNormal(dur(fastTotal))}
            {(tr?.fastestDelay ?? 0) >= 60 && <span className="ml-1.5 text-danger">{t.traffic.jamDelay(dur(tr!.fastestDelay))}</span>}
          </span>
          <ChevronRight size={17} className="text-ink-400" />
        </button>
      </div>
    );
    let visibleNo = 0;
    body = (
      <div className="space-y-5">
        {plan.notes.length > 0 && (
          <p className="rounded-2xl bg-ink-50 px-4 py-3 text-[13px] leading-snug text-ink-600 dark:bg-ink-800 dark:text-ink-300">
            {plan.notes.join(" ")}
          </p>
        )}

        {plan.stops.length > 0 && (
          <div>
            <p className={sectionLabel}>{t.via.stops}</p>
            <ol className="space-y-1">
              {plan.stops.map((s) => {
                const isSel = s.id === selected;
                const label = s.hidden ? "?" : String(++visibleNo);
                return (
                  <li key={s.id} ref={(n) => void (rowRefs.current[s.id] = n)}>
                    <button
                      type="button"
                      onClick={() => selectStop(s.id)}
                      className={`flex w-full items-start gap-3 rounded-2xl px-2.5 py-2.5 text-left transition ${
                        isSel ? "bg-accent-soft dark:bg-accent/15" : "hover:bg-ink-50 dark:hover:bg-ink-800"
                      }`}
                    >
                      <span
                        className={`tnum mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-full text-[13px] font-bold ${
                          isSel || s.hidden ? "bg-ink-900 text-accent dark:bg-ink-700" : "bg-accent text-ink-900"
                        }`}
                      >
                        {label}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-2">
                          <span className="truncate text-[15px] font-semibold">{s.hidden ? t.hiddenStop.name : s.name}</span>
                          <span className="flex shrink-0 items-center gap-1 rounded-full bg-ink-100 px-2 py-0.5 text-[11px] font-semibold text-ink-600 dark:bg-ink-700 dark:text-ink-300">
                            {!s.hidden && <KindIcon kind={s.kind} size={11} />}
                            {s.hidden ? "?" : t.kinds[s.kind]}
                          </span>
                        </span>
                        <span
                          className={`block text-[13px] leading-snug text-ink-600 dark:text-ink-300 ${
                            isSel ? "mt-1" : "mt-0.5 truncate text-ink-500 dark:text-ink-400"
                          }`}
                        >
                          {s.hidden ? t.hiddenStop.reason : s.reason}
                        </span>
                      </span>
                      <ChevronRight size={16} className="mt-1.5 shrink-0 text-ink-300 dark:text-ink-600" />
                    </button>
                  </li>
                );
              })}
            </ol>
          </div>
        )}

        {plan.sights.length > 0 && (
          <div>
            <p className={sectionLabel}>{t.more.sights}</p>
            <p className="mb-2 text-[12px] text-ink-500 dark:text-ink-400">{t.more.sightsSub(plan.sights.length)}</p>
            <ul className="flex flex-wrap gap-1.5">
              {plan.sights.map((s) => (
                <li key={s.id}>
                  <button
                    type="button"
                    onClick={() => mapRef.current?.flyTo(s.coord, 15)}
                    className="flex max-w-[16rem] items-center gap-1.5 rounded-full bg-ink-100 py-1.5 pl-2 pr-3 text-[12px] font-medium text-ink-700 transition active:scale-95 dark:bg-ink-800 dark:text-ink-200"
                  >
                    <KindIcon kind={s.kind} size={12} />
                    <span className="truncate">{s.name}</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}

        <div>
          <p className={sectionLabel}>{t.sheet.difficulty}</p>
          <DifficultySelector value={difficulty} onChange={setDifficulty} />
        </div>

        {links && (
          <div>
            <p className={sectionLabel}>{t.via.openIn}</p>
            <div className="flex flex-wrap gap-2">
              {[
                { href: links.google, label: t.sheet.google },
                { href: links.apple, label: t.sheet.apple },
              ].map((l) => (
                <a
                  key={l.label}
                  href={l.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="rounded-full bg-ink-100 px-3 py-1.5 text-[12px] font-medium text-ink-600 transition active:scale-95 dark:bg-ink-800 dark:text-ink-300"
                >
                  {l.label}
                </a>
              ))}
            </div>
          </div>
        )}
        <Attribution lines={t.attribution} />
      </div>
    );
  } else if (status === "error") {
    header = (
      <div className="pb-4">
        <p className="text-[17px] font-semibold tracking-tight">{t.sheet.errorTitle}</p>
        <p className="mt-1 text-[13px] text-ink-500 dark:text-ink-400">{error}</p>
      </div>
    );
    body = (
      <div className="space-y-4">
        <button
          type="button"
          onClick={() => run()}
          className="flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-accent text-[15px] font-bold text-ink-900 transition active:scale-[0.98]"
        >
          <RotateCw size={16} /> {t.sheet.retry}
        </button>
        <DifficultySelector value={difficulty} onChange={setDifficulty} />
        <Attribution lines={t.attribution} />
      </div>
    );
  } else {
    header = (
      <div className="pb-4">
        <p className="text-[17px] font-semibold tracking-tight">{ready ? `${start!.label} → ${end!.label}` : difficulty === "normal" ? t.mode.fastIdleTitle : t.sheet.idleTitle}</p>
        <p className="mt-0.5 text-[13px] text-ink-500 dark:text-ink-400">{difficulty === "normal" ? t.mode.fastIdleSub : ready ? t.sheet.readySub : t.sheet.idleSub}</p>
        <button
          type="button"
          disabled={!ready}
          onClick={() => run()}
          className="mt-3 flex h-12 w-full items-center justify-center rounded-2xl bg-accent text-[15px] font-bold text-ink-900 transition active:scale-[0.98] disabled:bg-ink-200 disabled:text-ink-400 dark:disabled:bg-ink-700 dark:disabled:text-ink-500"
        >
          {difficulty === "normal" ? t.mode.fastCta : t.sheet.cta}
        </button>
      </div>
    );
    body = (
      <div className="space-y-5">
        <div>
          <p className={sectionLabel}>{t.sheet.difficulty}</p>
          <DifficultySelector value={difficulty} onChange={setDifficulty} />
          {difficulty !== "normal" && (
            <p className="tnum mt-2 text-[12px] text-ink-500 dark:text-ink-400">{t.sheet.stopsUpTo(DIFFICULTY[difficulty].stops)}</p>
          )}
        </div>
        <button
          type="button"
          onClick={() => setOptionsOpen(true)}
          className="flex w-full items-center justify-between rounded-2xl bg-ink-50 px-4 py-3 text-left transition active:scale-[0.99] dark:bg-ink-800"
        >
          <span>
            <span className="block text-[14px] font-medium">{t.sheet.prefs}</span>
            <span className="tnum block text-[12px] text-ink-500 dark:text-ink-400">
              {t.sheet.active(activeFilters)}
              {simulate ? ` · ${t.nav.sim}` : ""}
            </span>
          </span>
          <ChevronRight size={18} className="text-ink-400" />
        </button>
        <Attribution lines={t.attribution} />
      </div>
    );
  }

  const collapsedHeight = status === "idle" ? 196 : status === "done" ? 196 : 132;
  const fabBottom = sheetH + 14;
  const navigating = nav.active;

  return (
    <main className="fixed inset-0 h-dvh w-full overflow-hidden">
      <MapView
        ref={mapRef}
        theme={theme}
        mapTheme={mapTheme}
        vehicle={vehicle}
        plan={plan}
        start={start?.coord}
        end={end?.coord}
        userLocation={userLocation}
        selectedId={selected}
        onSelectStop={selectStop}
        padding={{ top: pillBottom + 36, bottom: sheetH }}
        labels={mapLabels}
        onUserPan={() => nav.setFollowing(false)}
        nav={
          navigating && nav.route
            ? {
                route: nav.route,
                tracker: nav.tracker,
                stops: nav.stops,
                anchor: nav.anchor,
                speedKmh: nav.speedKmh,
                next: nav.progress?.next ?? -1,
                distToNext: nav.progress?.distToNext ?? Infinity,
                following: nav.following,
                traffic: nav.traffic,
                overviewKey,
                insets: navInsets,
              }
            : null
        }
      />

      {navigating ? (
        <NavigationView
          nav={nav}
          simulate={simulate}
          googleUrl={links?.google ?? null}
          onStop={nav.stop}
          onRecenter={() => nav.setFollowing(true)}
          onOverview={() => {
            nav.setFollowing(false);
            setOverviewKey((k) => k + 1);
          }}
          onToast={flash}
          onMapStyle={() => setMapStyleOpen(true)}
          onToggleMute={nav.toggleMute}
          onGiveUp={nav.giveUp}
          onClearBanner={nav.clearBanner}
          onInsets={setNavInsets}
        />
      ) : (
        <>
          <SearchPill
            start={start}
            end={end}
            onChange={(f, p) => (f === "start" ? setStart(p) : setEnd(p))}
            onSwap={() => {
              setStart(end);
              setEnd(start);
            }}
            onLocate={locate}
            locating={locating}
            onOpenOptions={() => setOptionsOpen(true)}
            activeFilters={activeFilters}
            bias={userLocation ?? start?.coord}
            onHeight={setPillBottom}
          />

          <div
            className={`fixed right-3 z-10 flex flex-col gap-2.5 transition-[bottom,opacity] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
              snap === "open" ? "pointer-events-none opacity-0" : "opacity-100"
            }`}
            style={{ bottom: fabBottom }}
          >
            {plan && plan.difficulty !== "normal" && (
              <Fab label={t.fab.shuffle} onClick={() => run({ shuffle: true })} disabled={status === "loading"}>
                <Shuffle size={19} />
              </Fab>
            )}
            <Fab label={t.mapStyle.open} onClick={() => setMapStyleOpen(true)}>
              <Layers size={19} />
            </Fab>
            <Fab label={theme === "dark" ? t.fab.light : t.fab.dark} onClick={toggleTheme}>
              {theme === "dark" ? <Sun size={19} /> : <Moon size={19} />}
            </Fab>
            <Fab
              label={t.fab.center}
              onClick={() => {
                if (plan || start || end || userLocation) mapRef.current?.fitRoute();
                else locate();
              }}
            >
              <Crosshair size={19} />
            </Fab>
          </div>

          <BottomSheet snap={snap} onSnapChange={setSnap} onHeightChange={setSheetH} header={header} collapsedHeight={collapsedHeight}>
            {body}
          </BottomSheet>
        </>
      )}

      {toast && (
        <div
          className="pop-in fixed inset-x-0 z-[60] mx-auto w-fit max-w-[90vw] rounded-2xl bg-ink-900 px-4 py-2.5 text-center text-[13px] font-medium text-white shadow-lg dark:bg-white dark:text-ink-900"
          style={navigating ? { top: navInsets.top + 10 } : { bottom: fabBottom + 4 }}
          role="status"
        >
          {toast}
        </div>
      )}

      {mapTheme === "explore" && exploreEmpty && !navigating && (
        <div
          className="pointer-events-none fixed inset-x-0 z-10 mx-auto w-fit max-w-[86vw] rounded-xl bg-ink-900/90 px-4 py-2.5 text-center text-[13px] font-semibold text-accent shadow-lg"
          style={{ top: pillBottom + 56 }}
        >
          {t.mapStyle.exploreEmpty}
        </div>
      )}

      <MapStyleSheet
        open={mapStyleOpen}
        dark={theme === "dark"}
        mapTheme={mapTheme}
        onMapTheme={setMapTheme}
        vehicle={vehiclePref}
        onVehicle={setVehiclePref}
        onClose={() => setMapStyleOpen(false)}
      />

      <OptionsSheet
        open={optionsOpen}
        prefs={prefs}
        onChange={setPrefs}
        order={region.prefOrder}
        simulate={simulate}
        onSimulate={setSimulate}
        themePref={themePref}
        onThemePref={changeThemePref}
        onClose={() => setOptionsOpen(false)}
      />
    </main>
  );
}

function Fab({
  children,
  label,
  onClick,
  disabled,
}: {
  children: React.ReactNode;
  label: string;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      title={label}
      className="grid h-12 w-12 place-items-center rounded-full bg-white/95 text-ink-700 shadow-[0_4px_16px_-4px_rgba(15,20,30,0.3)] ring-1 ring-black/5 backdrop-blur-xl transition active:scale-95 disabled:opacity-50 dark:bg-ink-850/95 dark:text-ink-200 dark:ring-white/8"
    >
      {children}
    </button>
  );
}

function Attribution({ lines }: { lines: [string, string] }) {
  return (
    <p className="pt-2 text-center text-[11px] leading-relaxed text-ink-400 dark:text-ink-500">
      {lines[0]}
      <br />
      {lines[1]}
    </p>
  );
}
