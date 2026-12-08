"use client";

import dynamic from "next/dynamic";
import { ChevronRight, Crosshair, Moon, Navigation, RotateCw, Shuffle, Sun } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import BottomSheet, { type SheetSnap } from "./BottomSheet";
import DifficultySelector from "./DifficultySelector";
import NavigationView from "./NavigationView";
import OptionsSheet from "./OptionsSheet";
import SearchPill from "./SearchPill";
import type { MapHandle } from "./MapView";
import { useNavigation } from "@/hooks/useNavigation";
import { appleMapsUrl, googleMapsUrl, stopsToWaypoints } from "@/lib/deeplinks";
import { useI18n } from "@/lib/i18n";
import { onBackButton, setStatusBar } from "@/lib/native";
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
    setDifficulty(d in DIFFICULTY ? d : "medium");
    setSimulate(load("dsr-simulate", false));
    setLoaded(true);
    return () => {
      mq.removeEventListener("change", onMq);
      clearInterval(tick);
    };
  }, []);
  useEffect(() => void (loaded && save("dsr-prefs", prefs)), [prefs, loaded]);
  useEffect(() => void (loaded && save("dsr-difficulty", difficulty)), [difficulty, loaded]);
  useEffect(() => void (loaded && save("dsr-simulate", simulate)), [simulate, loaded]);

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
  optionsOpenRef.current = optionsOpen;
  useEffect(() => {
    let cleanup = () => undefined as void;
    void onBackButton(() => {
      if (optionsOpenRef.current) {
        setOptionsOpen(false);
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

  const startNavigation = () => {
    setSelected(null);
    nav.start();
  };

  /* ---------------------------------------------------------- Kaartlabels */
  const mapLabels = useMemo(
    () => ({
      delta: plan ? `+${dur(Math.max(0, plan.worst.duration - plan.fastest.duration))}` : "",
      fastest: plan ? `${t.sheet.fastest} · ${dur(plan.fastest.duration)}` : "",
      ferry: t.kinds.ferry,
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
    const extra = plan.worst.duration - plan.fastest.duration;
    const pct = Math.round((plan.worst.duration / Math.max(1, plan.fastest.duration) - 1) * 100);
    header = (
      <div className="pb-4">
        <p className="tnum text-[17px] font-semibold leading-snug tracking-tight">
          {t.sheet.headline(dur(plan.fastest.duration), dur(plan.worst.duration), plan.worst.ferries, plan.worst.roundabouts)}
        </p>
        <p className="tnum mt-1 text-[13px] text-ink-500 dark:text-ink-400">
          {t.sheet.subline(dur(Math.max(0, extra)), Math.max(0, pct), dist(plan.worst.distance), dist(plan.fastest.distance))}
        </p>
        <button
          type="button"
          onClick={startNavigation}
          className="mt-3 flex h-[52px] w-full items-center justify-center gap-2 rounded-2xl bg-ink-900 text-[15px] font-semibold text-white shadow-sm transition active:scale-[0.98] dark:bg-white dark:text-ink-900"
        >
          <Navigation size={17} /> {t.sheet.startNav}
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
                    className={`tnum mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-full text-[13px] font-semibold ${
                      isSel
                        ? "bg-ink-900 text-white dark:bg-white dark:text-ink-900"
                        : s.hidden
                          ? "bg-ink-700 text-white dark:bg-ink-200 dark:text-ink-900"
                          : "bg-accent text-white"
                    }`}
                  >
                    {label}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-2">
                      <span className="truncate text-[15px] font-medium">{s.hidden ? t.hiddenStop.name : s.name}</span>
                      <span className="shrink-0 rounded-full bg-ink-100 px-2 py-0.5 text-[11px] font-medium text-ink-600 dark:bg-ink-700 dark:text-ink-300">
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

        <div>
          <p className={sectionLabel}>{t.sheet.difficulty}</p>
          <DifficultySelector value={difficulty} onChange={setDifficulty} />
        </div>

        {links && (
          <div>
            <p className={sectionLabel}>{t.sheet.emergency}</p>
            <div className="flex flex-wrap gap-2">
              {[
                { href: links.google, label: t.sheet.google },
                { href: links.apple, label: t.sheet.apple },
                { href: links.fastest, label: t.sheet.fastest },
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
          className="flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-ink-900 text-[15px] font-semibold text-white transition active:scale-[0.98] dark:bg-white dark:text-ink-900"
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
        <p className="text-[17px] font-semibold tracking-tight">{ready ? `${start!.label} → ${end!.label}` : t.sheet.idleTitle}</p>
        <p className="mt-0.5 text-[13px] text-ink-500 dark:text-ink-400">{ready ? t.sheet.readySub : t.sheet.idleSub}</p>
        <button
          type="button"
          disabled={!ready}
          onClick={() => run()}
          className="mt-3 flex h-12 w-full items-center justify-center rounded-2xl bg-ink-900 text-[15px] font-semibold text-white transition active:scale-[0.98] disabled:bg-ink-200 disabled:text-ink-400 dark:bg-white dark:text-ink-900 dark:disabled:bg-ink-700 dark:disabled:text-ink-500"
        >
          {t.sheet.cta}
        </button>
      </div>
    );
    body = (
      <div className="space-y-5">
        <div>
          <p className={sectionLabel}>{t.sheet.difficulty}</p>
          <DifficultySelector value={difficulty} onChange={setDifficulty} />
          <p className="tnum mt-2 text-[12px] text-ink-500 dark:text-ink-400">{t.sheet.stopsUpTo(DIFFICULTY[difficulty].stops)}</p>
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
            {plan && (
              <Fab label={t.fab.shuffle} onClick={() => run({ shuffle: true })} disabled={status === "loading"}>
                <Shuffle size={19} />
              </Fab>
            )}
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
