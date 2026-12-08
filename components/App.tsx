"use client";

import dynamic from "next/dynamic";
import { ChevronRight, Crosshair, Moon, RotateCw, Shuffle, Sun, Undo2 } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import BottomSheet, { type SheetSnap } from "./BottomSheet";
import ChaosSelector from "./ChaosSelector";
import OptionsSheet from "./OptionsSheet";
import SearchPill from "./SearchPill";
import type { MapHandle } from "./MapView";
import { appleMapsUrl, googleMapsUrl, stopsToWaypoints } from "@/lib/deeplinks";
import { formatDistance, formatDuration } from "@/lib/geo";
import { planWorstRoute } from "@/lib/planner";
import { KIND_LABEL } from "@/lib/quips";
import { CHAOS_LEVELS, DEFAULT_PREFS, type Chaos, type LngLat, type Place, type Plan, type Prefs } from "@/lib/types";

const MapView = dynamic(() => import("./MapView"), {
  ssr: false,
  loading: () => <div className="absolute inset-0 bg-ink-100 dark:bg-ink-900" />,
});

type Status = "idle" | "loading" | "done" | "error";
type Theme = "light" | "dark";

const STAGE_TEXT = {
  fastest: "Eerst even kijken hoe het wél moet…",
  pois: "Ponten, uitzichten en rare straatnamen zoeken…",
  worst: "De omweg zorgvuldig verslechteren…",
} as const;

function loadPrefs(): Prefs {
  try {
    const raw = localStorage.getItem("dsr-prefs");
    if (raw) return { ...DEFAULT_PREFS, ...JSON.parse(raw) };
  } catch {}
  return DEFAULT_PREFS;
}

export default function App() {
  const mapRef = useRef<MapHandle>(null);
  const [theme, setTheme] = useState<Theme>("light");
  const [start, setStart] = useState<Place | null>(null);
  const [end, setEnd] = useState<Place | null>(null);
  const [chaos, setChaos] = useState<Chaos>("flink");
  const [prefs, setPrefs] = useState<Prefs>(DEFAULT_PREFS);
  const [plan, setPlan] = useState<Plan | null>(null);
  const [status, setStatus] = useState<Status>("idle");
  const [stage, setStage] = useState<keyof typeof STAGE_TEXT>("fastest");
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [snap, setSnap] = useState<SheetSnap>("half");
  const [sheetH, setSheetH] = useState(300);
  const [pillBottom, setPillBottom] = useState(120);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [userLocation, setUserLocation] = useState<LngLat | undefined>();
  const [locating, setLocating] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const rowRefs = useRef<Record<string, HTMLLIElement | null>>({});

  // Thema en voorkeuren uit de browser halen (na hydratie).
  useEffect(() => {
    setTheme(document.documentElement.classList.contains("dark") ? "dark" : "light");
    setPrefs(loadPrefs());
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem("dsr-prefs", JSON.stringify(prefs));
    } catch {}
  }, [prefs]);

  const toggleTheme = () => {
    const next: Theme = theme === "dark" ? "light" : "dark";
    setTheme(next);
    document.documentElement.classList.toggle("dark", next === "dark");
    try {
      localStorage.setItem("dsr-theme", next);
    } catch {}
  };

  const flash = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast((t) => (t === msg ? null : t)), 3800);
  }, []);

  const activeFilters = useMemo(() => Object.values(prefs).filter(Boolean).length, [prefs]);

  // --- Route berekenen -------------------------------------------------------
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
          chaos,
          prefs,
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
        setError((e as Error).message || "Er ging iets mis");
        setStatus("error");
      }
    },
    [start, end, chaos, prefs, plan],
  );

  // Andere start/bestemming = oude plan weg.
  useEffect(() => {
    abortRef.current?.abort();
    setPlan(null);
    setStatus("idle");
    setSelected(null);
  }, [start, end]);

  // Chaos of voorkeuren aangepast terwijl er al een route staat? Opnieuw rekenen.
  const settingsKey = `${chaos}|${JSON.stringify(prefs)}`;
  const lastKey = useRef(settingsKey);
  useEffect(() => {
    if (lastKey.current === settingsKey) return;
    lastKey.current = settingsKey;
    if (status === "done" && !optionsOpen) run();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settingsKey, optionsOpen]);

  // --- Locatie ---------------------------------------------------------------
  const locate = () => {
    if (!("geolocation" in navigator)) {
      flash("Je browser weet niet waar je bent. Wij ook niet.");
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const c: LngLat = [pos.coords.longitude, pos.coords.latitude];
        setUserLocation(c);
        let sub: string | undefined;
        try {
          const r = await fetch(`/api/geocode?reverse=1&lat=${c[1]}&lon=${c[0]}`);
          const j = (await r.json()) as { results: Place[] };
          sub = j.results[0] ? [j.results[0].label, j.results[0].sub].filter(Boolean).join(", ") : undefined;
        } catch {}
        setStart({ label: "Huidige locatie", sub, coord: c });
        setLocating(false);
        if (!end) mapRef.current?.flyTo(c, 13);
      },
      (err) => {
        setLocating(false);
        flash(
          err.code === err.PERMISSION_DENIED
            ? "Geen toegang tot je locatie. Begrijpelijk, eigenlijk."
            : "Locatie bepalen mislukte. Typ je startpunt maar.",
        );
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 },
    );
  };

  // --- Selectie van tussenstops ---------------------------------------------
  const selectStop = useCallback(
    (id: string) => {
      setSelected(id);
      const s = plan?.stops.find((x) => x.id === id);
      if (s) mapRef.current?.flyTo(s.coord, 14.5);
      setSnap((cur) => (cur === "open" ? "half" : cur === "collapsed" ? "half" : cur));
      window.setTimeout(() => rowRefs.current[id]?.scrollIntoView({ behavior: "smooth", block: "nearest" }), 420);
    },
    [plan],
  );

  // --- Links ----------------------------------------------------------------
  const links = useMemo(() => {
    if (!plan) return null;
    const wps = stopsToWaypoints(plan.stops);
    const avoid = { motorways: prefs.avoidMotorways, tolls: prefs.avoidTolls };
    return {
      google: googleMapsUrl(plan.start.coord, plan.end.coord, wps),
      apple: appleMapsUrl(plan.start.coord, plan.end.coord, wps, avoid),
      regret: googleMapsUrl(plan.start.coord, plan.end.coord),
    };
  }, [plan, prefs.avoidMotorways, prefs.avoidTolls]);

  // --- Sheet-inhoud ---------------------------------------------------------
  const ready = Boolean(start && end);
  let header: React.ReactNode;
  let body: React.ReactNode;

  if (status === "loading") {
    header = (
      <div className="pb-4" aria-live="polite">
        <div className="skeleton mb-2 h-5 w-4/5 rounded-md" />
        <p className="text-sm text-ink-500 dark:text-ink-400">{STAGE_TEXT[stage]}</p>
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
        <li className="skeleton h-11 rounded-2xl opacity-70" />
      </ul>
    );
  } else if (status === "done" && plan) {
    const extra = plan.worst.duration - plan.fastest.duration;
    const pct = Math.round((plan.worst.duration / Math.max(1, plan.fastest.duration) - 1) * 100);
    header = (
      <div className="pb-4">
        <p className="tnum text-[17px] font-semibold leading-snug tracking-tight">{plan.headline}</p>
        <p className="tnum mt-1 text-[13px] text-ink-500 dark:text-ink-400">
          +{formatDuration(Math.max(0, extra))} ({pct > 0 ? `+${pct}` : pct}%) ·{" "}
          {formatDistance(plan.worst.distance)} in plaats van {formatDistance(plan.fastest.distance)}
        </p>
      </div>
    );
    body = (
      <div className="space-y-5">
        {plan.note && (
          <p className="rounded-2xl bg-ink-50 px-4 py-3 text-[13px] leading-snug text-ink-600 dark:bg-ink-800 dark:text-ink-300">
            {plan.note}
          </p>
        )}

        <ol className="space-y-1">
          {plan.stops.map((s, i) => {
            const isSel = s.id === selected;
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
                      isSel ? "bg-ink-900 text-white dark:bg-white dark:text-ink-900" : "bg-accent text-white"
                    }`}
                  >
                    {i + 1}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-2">
                      <span className="truncate text-[15px] font-medium">{s.name}</span>
                      <span className="shrink-0 rounded-full bg-ink-100 px-2 py-0.5 text-[11px] font-medium text-ink-600 dark:bg-ink-700 dark:text-ink-300">
                        {KIND_LABEL[s.kind]}
                      </span>
                    </span>
                    <span
                      className={`block text-[13px] leading-snug text-ink-600 dark:text-ink-300 ${
                        isSel ? "mt-1" : "mt-0.5 truncate text-ink-500 dark:text-ink-400"
                      }`}
                    >
                      {s.reason}
                    </span>
                  </span>
                  <ChevronRight size={16} className="mt-1.5 shrink-0 text-ink-300 dark:text-ink-600" />
                </button>
              </li>
            );
          })}
        </ol>

        {links && (
          <div className="space-y-2">
            <a
              href={links.google}
              target="_blank"
              rel="noopener noreferrer"
              className="flex h-[52px] w-full items-center justify-center rounded-2xl bg-ink-900 text-[15px] font-semibold text-white shadow-sm transition active:scale-[0.98] dark:bg-white dark:text-ink-900"
            >
              Open in Google Maps
            </a>
            <a
              href={links.apple}
              target="_blank"
              rel="noopener noreferrer"
              className="flex h-11 w-full items-center justify-center rounded-2xl bg-ink-100 text-[14px] font-medium text-ink-800 transition active:scale-[0.98] dark:bg-ink-800 dark:text-ink-100"
            >
              Open in Apple Maps
            </a>
            <a
              href={links.regret}
              target="_blank"
              rel="noopener noreferrer"
              className="flex h-11 w-full items-center justify-center gap-2 rounded-2xl text-[14px] font-medium text-ink-500 transition hover:text-ink-800 active:scale-[0.98] dark:text-ink-400 dark:hover:text-ink-100"
            >
              <Undo2 size={15} /> Ik heb spijt (snelste route)
            </a>
          </div>
        )}

        <div>
          <p className="mb-2 text-xs font-medium uppercase tracking-wide text-ink-400">Chaos-niveau</p>
          <ChaosSelector value={chaos} onChange={setChaos} />
        </div>
        <Attribution />
      </div>
    );
  } else if (status === "error") {
    header = (
      <div className="pb-4">
        <p className="text-[17px] font-semibold tracking-tight">Dat ging zelfs voor ons te ver.</p>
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
          <RotateCw size={16} /> Nog een keer proberen
        </button>
        <ChaosSelector value={chaos} onChange={setChaos} />
        <Attribution />
      </div>
    );
  } else {
    header = (
      <div className="pb-4">
        <p className="text-[17px] font-semibold tracking-tight">
          {ready ? `${start!.label} → ${end!.label}` : "Waar wil je níet snel heen?"}
        </p>
        <p className="mt-0.5 text-[13px] text-ink-500 dark:text-ink-400">
          {ready ? "Kies hoe erg het mag worden." : "Vul een startpunt en bestemming in. Wij doen de rest, verkeerd."}
        </p>
        <button
          type="button"
          disabled={!ready}
          onClick={() => run()}
          className="mt-3 flex h-12 w-full items-center justify-center rounded-2xl bg-ink-900 text-[15px] font-semibold text-white transition active:scale-[0.98] disabled:bg-ink-200 disabled:text-ink-400 dark:bg-white dark:text-ink-900 dark:disabled:bg-ink-700 dark:disabled:text-ink-500"
        >
          Verpest mijn route
        </button>
      </div>
    );
    body = (
      <div className="space-y-5">
        <div>
          <p className="mb-2 text-xs font-medium uppercase tracking-wide text-ink-400">Chaos-niveau</p>
          <ChaosSelector value={chaos} onChange={setChaos} />
          <p className="tnum mt-2 text-[12px] text-ink-500 dark:text-ink-400">
            {CHAOS_LEVELS[chaos].label}: tot {CHAOS_LEVELS[chaos].stops} absurde{" "}
            {CHAOS_LEVELS[chaos].stops === 1 ? "tussenstop" : "tussenstops"}, altijd met de auto bereikbaar.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setOptionsOpen(true)}
          className="flex w-full items-center justify-between rounded-2xl bg-ink-50 px-4 py-3 text-left transition active:scale-[0.99] dark:bg-ink-800"
        >
          <span>
            <span className="block text-[14px] font-medium">Voorkeuren</span>
            <span className="tnum block text-[12px] text-ink-500 dark:text-ink-400">{activeFilters} actief</span>
          </span>
          <ChevronRight size={18} className="text-ink-400" />
        </button>
        <Attribution />
      </div>
    );
  }

  const collapsedHeight = status === "idle" ? 196 : 132;
  const fabBottom = sheetH + 14;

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
      />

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

      {/* Zwevende actieknoppen, altijd ruim boven de sheet */}
      <div
        className={`fixed right-3 z-10 flex flex-col gap-2.5 transition-[bottom,opacity] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
          snap === "open" ? "pointer-events-none opacity-0" : "opacity-100"
        }`}
        style={{ bottom: fabBottom }}
      >
        {plan && (
          <Fab label="Route opnieuw schudden" onClick={() => run({ shuffle: true })} disabled={status === "loading"}>
            <Shuffle size={19} />
          </Fab>
        )}
        <Fab label={theme === "dark" ? "Lichte modus" : "Donkere modus"} onClick={toggleTheme}>
          {theme === "dark" ? <Sun size={19} /> : <Moon size={19} />}
        </Fab>
        <Fab
          label="Centreren"
          onClick={() => {
            if (plan || start || end || userLocation) mapRef.current?.fitRoute();
            else locate();
          }}
        >
          <Crosshair size={19} />
        </Fab>
      </div>

      {toast && (
        <div
          className="pop-in fixed inset-x-0 z-40 mx-auto w-fit max-w-[90vw] rounded-full bg-ink-900 px-4 py-2.5 text-[13px] font-medium text-white shadow-lg dark:bg-white dark:text-ink-900"
          style={{ bottom: fabBottom + 4 }}
          role="status"
        >
          {toast}
        </div>
      )}

      <BottomSheet
        snap={snap}
        onSnapChange={setSnap}
        onHeightChange={setSheetH}
        header={header}
        collapsedHeight={collapsedHeight}
      >
        {body}
      </BottomSheet>

      <OptionsSheet open={optionsOpen} prefs={prefs} onChange={setPrefs} onClose={() => setOptionsOpen(false)} />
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

function Attribution() {
  return (
    <p className="pt-2 text-center text-[11px] leading-relaxed text-ink-400 dark:text-ink-500">
      Kaart © OpenFreeMap · CARTO · Data © OpenStreetMap-bijdragers · Routes via OSRM
      <br />
      Parodie. Rijd veilig, ook als het nergens op slaat.
    </p>
  );
}
