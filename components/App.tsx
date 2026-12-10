"use client";

import dynamic from "next/dynamic";
import {
  Star,
  ChevronUp,
  Bookmark,
  BookmarkCheck,
  Clock,
  Repeat,
  ChevronRight,
  Crosshair,
  ExternalLink,
  Info,
  Layers,
  Leaf,
  Loader2,
  MapPin,
  Moon,
  Navigation,
  RefreshCw,
  RotateCw,
  Share2,
  Sun,
  TriangleAlert,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import AccountSheet from "./AccountSheet";
import BottomSheet, { type SheetSnap } from "./BottomSheet";
import PlacesSheet, { type PlacesIntent } from "./PlacesSheet";
import SaveRouteSheet from "./SaveRouteSheet";
import { RatingBadge } from "./Stars";
import KindIcon, { KindBadge } from "./KindIcon";
import MapStyleSheet from "./MapStyleSheet";
import NavigationView from "./NavigationView";
import OptionsSheet from "./OptionsSheet";
import PlaceSheet, { type PlaceInfo } from "./PlaceSheet";
import { CategoryChips, StyleSelector } from "./RouteOptions";
import SearchPanel, { MAX_VIA, newSlot, type Slot } from "./SearchPanel";
import TrafficIcon from "./TrafficIcon";
import type { MapHandle } from "./MapView";
import { useNavigation } from "@/hooks/useNavigation";
import { appleMapsUrl, googleMapsUrl, stopsToWaypoints } from "@/lib/deeplinks";
import { exploredKm, onExploredChange, recordPosition } from "@/lib/explore";
import { atDistance, cumulative, haversine, nearestOnLine } from "@/lib/geo";
import { highlightsOf } from "@/lib/highlights";
import { DWELL_MIN } from "@/lib/hours";
import { useI18n } from "@/lib/i18n";
import { KIND_COLOR } from "@/lib/kinds";
import { isDriveTheme, MAP_THEMES, type MapTheme } from "@/lib/mapstyle";
import { onBackButton, setStatusBar, shareBlob, shareImage } from "@/lib/native";
import { shortLink } from "@/lib/shareLink";
import { newSeed, planRoute } from "@/lib/planner";
import { useAccountText } from "@/lib/accountText";
import { useAuth } from "@/lib/auth";
import { ratingKey, useRatingSummaries } from "@/lib/ratings";
import { forgetAccountPlaces, syncPlaces } from "@/lib/savedPlaces";
import { loadFavorites } from "@/lib/community";
import CommunitySheet, { type OpenPlace } from "./CommunitySheet";
import type { SavedRoute } from "@/lib/savedRoutes";
import { regionConfig, regionFromCoord, regionFromLanguage } from "@/lib/region";
import { isNight } from "@/lib/sun";
import { mainHit } from "@/lib/traffic";
import {
  CATEGORIES,
  DEFAULT_CATEGORIES,
  DEFAULT_PREFS,
  ROUTE_STYLES,
  type Category,
  type LngLat,
  type Place,
  type Plan,
  type Prefs,
  type RouteStyle,
  type StopKind,
  type ThemePref,
} from "@/lib/types";
import { THEME_VEHICLE, VEHICLES, type VehicleId } from "@/lib/vehicles";
import { CARS, type CarId } from "@/lib/cars";
import { landscapeColumnRight, useLandscape } from "@/lib/useLandscape";

const MapView = dynamic(() => import("./MapView"), {
  ssr: false,
  loading: () => <div className="absolute inset-0 bg-ink-100 dark:bg-ink-900" />,
});

type Status = "idle" | "loading" | "done" | "error";
const STOP_KINDS: StopKind[] = ["custom", "view", "cafe", "restaurant", "ferry", "water", "nature", "sight", "scenic", "narrow"];
/** Hoeveel tussenstops een opgeslagen route maximaal terugzet. */
const MAX_STOPS_OPEN = 10;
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

const parseLatLng = (v: string | null | undefined): LngLat | null => {
  const m = v?.split(",").map(Number);
  return m && m.length === 2 && m.every(Number.isFinite) ? [m[1], m[0]] : null;
};
const fmtLatLng = (c: LngLat) => `${c[1].toFixed(5)},${c[0].toFixed(5)}`;

export default function App() {
  const { t, locale, units, dist, dur, speechLang } = useI18n();
  const mapRef = useRef<MapHandle>(null);
  const [themePref, setThemePref] = useState<ThemePref>("auto");
  const [systemDark, setSystemDark] = useState(false);
  const [clockTick, setClockTick] = useState(0);
  const [overviewKey, setOverviewKey] = useState(0);
  const [mapTheme, setMapTheme] = useState<MapTheme>("standard");
  const [vehiclePref, setVehiclePref] = useState<VehicleId | "auto">("auto");
  const [car, setCar] = useState<CarId>("sedan");
  const [mapStyleOpen, setMapStyleOpen] = useState(false);
  const [exploreEmpty, setExploreEmpty] = useState(false);
  const [slots, setSlots] = useState<Slot[]>(() => [newSlot(), newSlot()]);
  const [style, setStyle] = useState<RouteStyle>("highlights");
  /** Rondrit: duur in minuten (null = gewoon naar een bestemming). */
  const [loop, setLoop] = useState<number | null>(null);
  /** Vertrektijd "HH:MM" (null = nu). */
  const [departTime, setDepartTime] = useState<string | null>(null);
  const [categories, setCategories] = useState<Category[]>(DEFAULT_CATEGORIES);
  const [prefs, setPrefs] = useState<Prefs>(DEFAULT_PREFS);
  const [simulate, setSimulate] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [plan, setPlan] = useState<Plan | null>(null);
  const [status, setStatus] = useState<Status>("idle");
  const [stage, setStage] = useState<"fastest" | "places" | "route">("fastest");
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [place, setPlace] = useState<PlaceInfo | null>(null);
  const closePlace = useCallback(() => setPlace(null), []);
  const [removed, setRemoved] = useState<Set<string>>(new Set());
  const [snap, setSnap] = useState<SheetSnap>("half");
  const [sheetH, setSheetH] = useState(300);
  const [panelBottom, setPanelBottom] = useState(140);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [userLocation, setUserLocation] = useState<LngLat | undefined>();
  const [locating, setLocating] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [navInsets, setNavInsets] = useState({ top: 140, bottom: 110 });
  const [sharing, setSharing] = useState(false);
  // Overzicht: zoekpaneel inklappen zodra er een route staat.
  const [searchCollapsed, setSearchCollapsed] = useState(false);
  const [placesIntent, setPlacesIntent] = useState<PlacesIntent | null>(null);
  const [saveOpen, setSaveOpen] = useState(false);
  const [communityOpen, setCommunityOpen] = useState(false);
  const [savedPlans, setSavedPlans] = useState<Set<string>>(new Set());
  const auth = useAuth();
  const at = useAccountText();
  const abortRef = useRef<AbortController | null>(null);
  /** Was dit een nieuwe route (geen route ervoor)? Dan na het plannen de kaart vrijmaken. */
  const freshPlan = useRef(false);
  const autoRun = useRef(false);
  /** Geopend via een deellink met alle stops: die precies zo houden. */
  const sharedExact = useRef(false);
  const rowRefs = useRef<Record<string, HTMLLIElement | null>>({});

  const start = slots[0].place;
  // Bij een rondrit is de bestemming je vertrekpunt.
  const end = loop != null ? start : slots[slots.length - 1].place;
  // Jouw eigen tussenstops (de stops die ViaVia zelf koos, staan er wel tussen maar tellen hier niet).
  const via = useMemo(
    () => slots.slice(1, -1).filter((s) => !s.auto).map((s) => s.place).filter((p): p is Place => Boolean(p)),
    [slots],
  );
  const ready = Boolean(start && end);

  /** Vertrektijd als moment: vandaag om die tijd, of morgen als die tijd al voorbij is. */
  const departAtFor = (hhmm: string | null) => {
    if (!hhmm) return Date.now();
    const [h, m] = hhmm.split(":").map(Number);
    const d = new Date();
    d.setHours(h, m, 0, 0);
    if (d.getTime() < Date.now() - 5 * 60 * 1000) d.setDate(d.getDate() + 1);
    return d.getTime();
  };

  const flash = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast((cur) => (cur === msg ? null : cur)), 4200);
  }, []);

  const [voice, setVoice] = useState(true);
  // Liggend: panelen in een kolom links; de kaart houdt rekening met die kolom.
  const landscape = useLandscape();
  const [colRight, setColRight] = useState(0);
  useEffect(() => {
    const on = () => setColRight(landscapeColumnRight());
    on();
    window.addEventListener("resize", on);
    return () => window.removeEventListener("resize", on);
  }, [landscape]);
  const nav = useNavigation({ plan, prefs, simulate, locale, units, speechLang, voice, onToast: flash });

  // Thema, voorkeuren (regio-afhankelijke standaard), stijl en simulatie laden.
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
    setPrefs({ ...DEFAULT_PREFS, ...regional, ...load<Partial<Prefs>>("viavia-prefs", {}) });
    const st = load<RouteStyle>("viavia-style", "highlights");
    setStyle(ROUTE_STYLES.includes(st) ? st : "highlights");
    const cats = load<Category[]>("viavia-categories", DEFAULT_CATEGORIES).filter((c) => CATEGORIES.includes(c));
    setCategories(cats);

    // Gedeelde route geopend? (?from=lat,lng&fl=naam&to=lat,lng&tl=naam&v=lat,lng~naam|…&s=stijl&c=cat,cat)
    const q = new URLSearchParams(window.location.search);
    const from = parseLatLng(q.get("from"));
    const loopQ = Number(q.get("loop"));
    const to = parseLatLng(q.get("to")) ?? (loopQ > 0 ? from : null);
    if (from && to) {
      if (loopQ > 0) setLoop(Math.min(240, Math.max(20, Math.round(loopQ))));
      const vias = (q.get("v") ?? "")
        .split("|")
        .filter(Boolean)
        .map((x) => {
          const parts = x.split("~");
          const c = parseLatLng(parts[0]);
          // Nieuwe links: "lat,lng~naam~soort"; oude: "lat,lng~naam".
          const kind = parts.length >= 3 && STOP_KINDS.includes(parts[parts.length - 1] as StopKind) ? (parts.pop() as StopKind) : undefined;
          const label = parts.slice(1).join("~") || "•";
          return c ? newSlot({ label, coord: c, ...(kind && kind !== "custom" ? { kind } : {}) }) : null;
        })
        .filter((x): x is Slot => Boolean(x))
        .slice(0, 10);
      // Gedeelde route met zaadje: precies deze stops, geen nieuwe erbij.
      const seedQ = Number(q.get("seed"));
      if (Number.isFinite(seedQ) && seedQ > 0) {
        seedRef.current = seedQ;
        sharedExact.current = true;
      }
      // Rondrit: de bestemming blijft leeg (je komt terug bij je vertrekpunt).
      setSlots([newSlot({ label: q.get("fl") || "Start", coord: from }), ...vias, loopQ > 0 && !q.get("to") ? newSlot() : newSlot({ label: q.get("tl") || "?", coord: to })]);
      const ss = q.get("s") as RouteStyle | null;
      if (ss && ROUTE_STYLES.includes(ss)) setStyle(ss);
      const sc = q.get("c");
      if (sc != null) setCategories(sc.split(",").filter((c): c is Category => CATEGORIES.includes(c as Category)));
      autoRun.current = true;
      window.history.replaceState(null, "", window.location.pathname);
    }
    setSimulate(load("dsr-simulate", false));
    setVoice(load("dsr-voice", true));
    const mt = load<MapTheme>("dsr-maptheme", "standard");
    setMapTheme(MAP_THEMES.includes(mt) ? mt : "standard");
    const vp = load<VehicleId | "auto">("dsr-vehicle", "auto");
    const cr = load<CarId>("dsr-car", "sedan");
    setCar(CARS.includes(cr) ? cr : "sedan");
    setVehiclePref(vp === "auto" || VEHICLES.includes(vp) ? vp : "auto");
    setLoaded(true);
    return () => {
      mq.removeEventListener("change", onMq);
      clearInterval(tick);
    };
  }, []);
  useEffect(() => void (loaded && save("viavia-prefs", prefs)), [prefs, loaded]);
  useEffect(() => void (loaded && save("viavia-style", style)), [style, loaded]);
  useEffect(() => void (loaded && save("viavia-categories", categories)), [categories, loaded]);
  useEffect(() => void (loaded && save("dsr-simulate", simulate)), [simulate, loaded]);
  useEffect(() => void (loaded && save("dsr-voice", voice)), [voice, loaded]);
  useEffect(() => void (loaded && save("dsr-maptheme", mapTheme)), [mapTheme, loaded]);
  useEffect(() => void (loaded && save("dsr-vehicle", vehiclePref)), [vehiclePref, loaded]);
  useEffect(() => void (loaded && save("dsr-car", car)), [car, loaded]);
  const vehicle: VehicleId = vehiclePref === "auto" ? THEME_VEHICLE[mapTheme] : vehiclePref;

  // Ontdekken: elke rit kleurt de kaart een stukje in.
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
  const overlayOpenRef = useRef(false);
  overlayOpenRef.current = optionsOpen || mapStyleOpen || auth.sheet.open || placesIntent != null || saveOpen || communityOpen;
  const closeOverlaysRef = useRef(() => undefined as void);
  closeOverlaysRef.current = () => {
    // Bovenste paneel eerst.
    if (placesIntent) return setPlacesIntent(null);
    if (saveOpen) return setSaveOpen(false);
    if (auth.sheet.open) return auth.closeAccount();
    if (communityOpen) return setCommunityOpen(false);
    setOptionsOpen(false);
    setMapStyleOpen(false);
  };
  useEffect(() => {
    let cleanup = () => undefined as void;
    void onBackButton(() => {
      if (overlayOpenRef.current) {
        closeOverlaysRef.current();
        return true;
      }
      return false;
    }).then((c) => (cleanup = c));
    return () => cleanup();
  }, []);

  const activeFilters = useMemo(() => Object.values(prefs).filter(Boolean).length, [prefs]);

  /* ------------------------------------------------------- Route berekenen */
  const seedRef = useRef(newSeed());
  /** De automatisch gekozen stops die nu in de route staan (om vast te zetten). */
  const autoIds = (p: Plan | null, without?: string) => new Set((p?.stops ?? []).filter((s) => !s.custom && s.id !== without).map((s) => s.id));

  const run = useCallback(
    async (opts: { another?: boolean; removed?: Set<string>; keep?: Set<string> } = {}) => {
      if (!start || !end) return;
      abortRef.current?.abort();
      const ctrl = new AbortController();
      abortRef.current = ctrl;
      setStatus("loading");
      setStage("fastest");
      setError(null);
      setSelected(null);
      freshPlan.current = !plan;
      try {
        const p = await planRoute({
          start,
          end,
          via,
          style,
          categories,
          prefs,
          locale,
          // Stops vastgezet: zelfde seed, zodat de rest van de route zo veel mogelijk gelijk blijft.
          seed: opts.keep ? seedRef.current : (seedRef.current = newSeed()),
          avoidIds: opts.another && plan ? new Set(plan.stops.map((s) => s.id)) : undefined,
          removedIds: opts.removed ?? removed,
          keepIds: opts.keep,
          departAt: departAtFor(departTime),
          loop: loop != null ? { minutes: loop } : undefined,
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
    [start, end, via, style, categories, prefs, locale, plan, removed, loop, departTime],
  );

  // Andere punten gekozen: was er al een route, dan meteen opnieuw; anders terug naar begin.
  const pointsKey =
    (loop != null ? slots.slice(0, -1) : slots)
      .filter((s) => !s.auto)
      .map((s) => (s.place ? fmtLatLng(s.place.coord) : "-"))
      .join(";") + (loop != null ? `|loop${loop}` : "");
  const endsKey = `${start ? fmtLatLng(start.coord) : "-"}>${end ? fmtLatLng(end.coord) : "-"}`;
  const lastPoints = useRef(pointsKey);
  const lastEnds = useRef(endsKey);
  useEffect(() => {
    if (lastPoints.current === pointsKey) return;
    lastPoints.current = pointsKey;
    // Andere vertrek- of bestemming: weggehaalde stops mogen weer meedoen.
    const lastEndsSame = lastEnds.current === endsKey;
    const removedNow = lastEndsSame ? removed : new Set<string>();
    lastEnds.current = endsKey;
    setRemoved(removedNow);
    const hadPlan = status === "done" || status === "loading";
    abortRef.current?.abort();
    if (hadPlan && ready) {
      // Zelfde vertrek en bestemming (je haalde een eigen stop weg of voegde er een toe):
      // de gekozen stops blijven staan, er komen er geen nieuwe bij.
      const stillAuto = new Set(slots.filter((x) => x.auto).map((x) => x.auto!.stopId));
      const keep = lastEndsSame && plan ? new Set([...autoIds(plan)].filter((sid) => stillAuto.has(sid))) : undefined;
      const id = setTimeout(() => void run({ removed: removedNow, keep }), 250);
      return () => clearTimeout(id);
    }
    setPlan(null);
    setStatus("idle");
    setSelected(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pointsKey]);

  // Via een gedeelde link binnengekomen: meteen plannen.
  useEffect(() => {
    if (!autoRun.current || !loaded || !ready) return;
    autoRun.current = false;
    void run(sharedExact.current ? { keep: new Set() } : {});
    sharedExact.current = false;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded, ready]);

  /* ------------------------------------------------ Opgeslagen route openen */
  /** Plannen zodra vertrek en bestemming bekend zijn (opgeslagen route openen, "Route hierheen"). */
  const pendingOpen = useRef<{ keep: Set<string> | null } | null>(null);
  const [openTick, setOpenTick] = useState(0);
  const openSavedRoute = (r: SavedRoute) => {
    const d = r.data;
    auth.closeAccount();
    abortRef.current?.abort();
    setPlan(null);
    setStatus("idle");
    setSelected(null);
    setRemoved(new Set());
    setDepartTime(null);
    setStyle(ROUTE_STYLES.includes(d.style) ? d.style : "highlights");
    setCategories((d.categories ?? []).filter((c) => CATEGORIES.includes(c)));
    setLoop(d.loop ?? null);
    // Nieuwe opslag: alle tussenstops staan erin en worden vaste stops (precies dezelfde route).
    // Oudere opslag: je eigen stops + ViaVia's keuzes opnieuw laten vinden.
    const mids = d.stops?.length ? d.stops : d.via;
    setSlots([
      newSlot({ ...d.start }),
      ...mids.slice(0, MAX_STOPS_OPEN).map((v) => newSlot({ ...v })),
      d.loop != null ? newSlot() : newSlot({ ...d.end }),
    ]);
    pendingOpen.current = { keep: d.stops?.length ? new Set() : new Set(d.keep.map((k) => k.id)) };
    if (d.seed != null) seedRef.current = d.seed;
    setOpenTick((n) => n + 1);
    flash(at.route.opening);
  };
  useEffect(() => {
    if (!openTick || !pendingOpen.current || !ready) return;
    const { keep } = pendingOpen.current;
    pendingOpen.current = null;
    // Instellingen zijn al goedgezet: niet nog eens opnieuw laten rekenen.
    lastKey.current = settingsKey;
    // Altijd een (eventueel lege) vaste set: dan voegt ViaVia geen nieuwe stops toe.
    void run({ removed: new Set(), keep: keep ?? undefined });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openTick, ready]);

  // Instellingen veranderd terwijl er een route staat? Opnieuw rekenen (met een korte pauze,
  // zodat een paar snelle klikken niet elk een eigen verzoek worden).
  const settingsKey = `${style}|${categories.join(",")}|${locale}|${JSON.stringify(prefs)}|${departTime ?? "now"}`;
  const lastKey = useRef(settingsKey);
  useEffect(() => {
    if (lastKey.current === settingsKey || optionsOpen || nav.active) return;
    const id = setTimeout(() => {
      lastKey.current = settingsKey;
      if (status === "done") void run();
    }, 500);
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
        setSlots((cur) => [{ ...cur[0], place: { label: t.search.currentLocation, sub, coord: c } }, ...cur.slice(1)]);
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
      if (!s) return;
      mapRef.current?.flyTo(s.coord, 14.5);
      setPlace({ id: s.id, kind: s.kind, name: s.name, coord: s.coord, details: s.details, why: s.why, facts: s.facts, role: "stop", custom: s.custom, arrival: s.arrival, open: s.open });
    },
    [plan],
  );

  /** Een plek onderweg (nog geen stop) openen. */
  const selectSight = useCallback(
    (id: string) => {
      const s = plan?.sights.find((x) => x.id === id);
      if (!s) return;
      mapRef.current?.flyTo(s.coord, 15);
      setPlace({ id: s.id, kind: s.kind, name: s.name, coord: s.coord, details: s.details, why: s.why, facts: s.facts, role: "sight" });
    },
    [plan],
  );

  /** Een plek onderweg als eigen tussenstop toevoegen, op de goede plek in de volgorde. */
  const addSight = (p: PlaceInfo) => {
    setPlace(null);
    if (!plan) return;
    if (slots.slice(1, -1).filter((x) => !x.auto && x.place).length >= MAX_VIA) return flash(t.toast.tooMany);
    const line = plan.route.geometry.coordinates;
    const acc = cumulative(line);
    const at = (c: LngLat) => nearestOnLine(line, acc, c).along;
    const mine = at(p.coord);
    setSlots((cur) => {
      const clean = cur.filter((x, k) => k === 0 || k === cur.length - 1 || x.place);
      let i = clean.length - 1;
      for (let k = 1; k < clean.length - 1; k++) {
        if (clean[k].place && at(clean[k].place!.coord) > mine) {
          i = k;
          break;
        }
      }
      const slot = newSlot();
      // Soort en gegevens meenemen: dan blijft het een echte plek (icoon, sterren, openingstijden).
      slot.place = { label: p.name, sub: p.details?.address, coord: p.coord, ...(p.kind !== "custom" ? { kind: p.kind, details: p.details } : {}) };
      return [...clean.slice(0, i), slot, ...clean.slice(i)];
    });
  };

  /* ------------------------------------------- Plekken van de kaart en uit Plekken */
  /** Gegevens van een plek ophalen (adres, openingstijden, OSM-object) en in het venster zetten. */
  const fillDetails = (id: string, q: URLSearchParams) => {
    fetch(`/api/place?${q}`)
      .then((r) => r.json())
      .then((j: { found?: boolean; details?: PlaceInfo["details"] }) =>
        setPlace((cur) => (cur && cur.id === id ? { ...cur, loading: false, details: j.found && j.details ? { ...cur.details, ...j.details } : cur.details } : cur)),
      )
      .catch(() => setPlace((cur) => (cur && cur.id === id ? { ...cur, loading: false } : cur)));
  };
  const openPoi = useCallback(
    (p: { name: string; kind: PlaceInfo["kind"]; coord: LngLat }) => {
      const id = `poi-${p.name}-${p.coord[0].toFixed(5)},${p.coord[1].toFixed(5)}`;
      setPlace({ id, kind: p.kind, name: p.name, coord: p.coord, role: "poi", loading: true });
      fillDetails(id, new URLSearchParams({ lat: String(p.coord[1]), lon: String(p.coord[0]), name: p.name }));
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  const openCommunityPlace = (p: OpenPlace) => {
    const id = `c-${p.key}`;
    mapRef.current?.flyTo(p.coord, 15);
    const osm = p.key.startsWith("osm:") ? p.key.slice(4) : null;
    // Vaste sleutel: zo horen alle beoordelingen bij deze plek, ook als de details iets anders opleveren.
    setPlace({ id, kind: p.kind, name: p.name, coord: p.coord, role: "poi", placeKey: p.key, loading: true, details: { ...(p.address ? { address: p.address } : {}), ...(osm ? { osm } : {}) } });
    fillDetails(id, osm ? new URLSearchParams({ osm }) : new URLSearchParams({ lat: String(p.coord[1]), lon: String(p.coord[0]), name: p.name }));
  };
  /** "Route hierheen": deze plek wordt de bestemming; vertrek blijft (of je locatie). */
  const routeTo = (p: PlaceInfo) => {
    setPlace(null);
    setCommunityOpen(false);
    abortRef.current?.abort();
    setPlan(null);
    setStatus("idle");
    setSelected(null);
    setRemoved(new Set());
    setLoop(null);
    const dest = newSlot({ label: p.name, sub: p.details?.address, coord: p.coord });
    setSlots((cur) => [cur[0], dest]);
    pendingOpen.current = { keep: null };
    setOpenTick((n) => n + 1);
    if (!start) locate();
    flash(at.place.planning(p.name));
  };

  /** Een automatisch gekozen stop overslaan: opnieuw plannen zonder die plek. */
  const skipStop = (id: string) => {
    const next = new Set(removed).add(id);
    setRemoved(next);
    setSlots((cur) => cur.filter((s) => s.auto?.stopId !== id));
    void run({ removed: next, keep: autoIds(plan, id) });
  };

  /** Een stop uit de route halen: je eigen stop verdwijnt uit het zoekpaneel, een gekozen stop wordt overgeslagen. */
  const removeStop = (s: Plan["stops"][number]) => {
    if (!s.custom) return skipStop(s.id);
    setSlots((cur) => {
      const i = cur.findIndex((x, k) => k > 0 && k < cur.length - 1 && !x.auto && x.place && Math.abs(x.place.coord[0] - s.coord[0]) < 1e-5 && Math.abs(x.place.coord[1] - s.coord[1]) < 1e-5);
      return i > 0 ? cur.filter((_, k) => k !== i) : cur;
    });
  };

  // Na het plannen: de stops die ViaVia koos, als regels in het zoekpaneel op de juiste plek.
  useEffect(() => {
    if (!plan) {
      setSlots((cur) => (cur.some((s) => s.auto) ? cur.filter((s) => !s.auto) : cur));
      return;
    }
    setSlots((cur) => {
      const users = cur.slice(1, -1).filter((s) => !s.auto);
      const remaining = users.filter((s) => s.place);
      const empty = users.filter((s) => !s.place);
      const prevAuto = new Map(cur.filter((s) => s.auto).map((s) => [s.auto!.stopId, s.id]));
      const mid: Slot[] = [];
      for (const st of plan.stops) {
        if (st.custom) {
          const i = remaining.findIndex((u) => Math.abs(u.place!.coord[0] - st.coord[0]) < 1e-5 && Math.abs(u.place!.coord[1] - st.coord[1]) < 1e-5);
          if (i >= 0) mid.push(remaining.splice(i, 1)[0]);
        } else {
          mid.push({
            id: prevAuto.get(st.id) ?? `auto-${st.id}`,
            place: { label: st.name, sub: t.kinds[st.kind], coord: st.coord },
            auto: { stopId: st.id, kind: st.kind },
          });
        }
      }
      return [cur[0], ...mid, ...remaining, ...empty, cur[cur.length - 1]];
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plan]);

  // Nieuwe route klaar: zoekpaneel inklappen en het blad laag, zodat je de route op de kaart ziet.
  const prevStatus = useRef(status);
  useEffect(() => {
    const was = prevStatus.current;
    prevStatus.current = status;
    if (status === "done" && was === "loading" && freshPlan.current) {
      freshPlan.current = false;
      const typing = document.activeElement instanceof HTMLInputElement;
      if (!typing) {
        setSearchCollapsed(true);
        setSnap("collapsed");
      }
    }
    if (status === "idle") setSearchCollapsed(false);
  }, [status]);

  // Ingelogd: eigen plekken met het account gelijktrekken; uitgelogd: accountplekken weg van dit toestel.
  const uid = auth.user?.id ?? null;
  const hadUser = useRef(false);
  useEffect(() => {
    if (uid) {
      hadUser.current = true;
      void syncPlaces(uid);
      void loadFavorites(uid);
    } else if (hadUser.current) {
      hadUser.current = false;
      forgetAccountPlaces();
      void loadFavorites(null);
    }
  }, [uid]);

  /* ---------------------------------------------------------------- Links */
  const links = useMemo(() => {
    if (!plan) return null;
    // Rondrit: ook de punten van de lus meesturen, anders rekent Google/Apple een rit van 0 km.
    const wps = plan.loop
      ? plan.waypoints.filter((w) => !w.secondary && (w.stopId.startsWith("loop-") || plan.stops.some((st) => st.id === w.stopId))).map((w) => w.coord)
      : stopsToWaypoints(plan.stops);
    return {
      google: googleMapsUrl(plan.start.coord, plan.end.coord, wps),
      apple: appleMapsUrl(plan.start.coord, plan.end.coord, wps, { motorways: prefs.avoidMotorways, tolls: prefs.avoidTolls }),
    };
  }, [plan, prefs.avoidMotorways, prefs.avoidTolls]);

  /** Alles wat nodig is om precies deze route terug te krijgen (ook ViaVia's stops en het zaadje). */
  const shareParams = useCallback((p: Plan) => {
    const clean = (x: string) => x.replace(/[~|]/g, " ").trim().slice(0, 60);
    const q = new URLSearchParams({
      from: fmtLatLng(p.start.coord),
      fl: clean(p.start.label),
      to: fmtLatLng(p.end.coord),
      tl: clean(p.end.label),
      s: p.style,
      c: p.categories.join(","),
      seed: String(seedRef.current),
    });
    // Alle stops (ook die ViaVia koos), met hun soort: dan krijgt de ontvanger dezelfde route.
    if (p.stops.length) q.set("v", p.stops.slice(0, 10).map((st) => `${fmtLatLng(st.coord)}~${clean(st.name)}~${st.kind}`).join("|"));
    if (p.loop) {
      q.delete("to");
      q.delete("tl");
      q.set("loop", String(p.loop));
    }
    return q.toString();
  }, []);
  const shareLink = useCallback((p: Plan) => `${window.location.origin}/?${shareParams(p)}`, [shareParams]);

  /** Deel de geplande route: afbeelding met kaart, verhaal en vergelijking, plus een link. */
  const shareRoute = async () => {
    if (!plan) return;
    setSharing(true);
    const all = [...plan.route.geometry.coordinates, ...plan.fastest.geometry.coordinates];
    const midLat = (all.reduce((n, c) => n + c[1], 0) / all.length) * (Math.PI / 180);
    const xy = (c: LngLat): [number, number] => [c[0] * Math.cos(midLat), -c[1]];
    const pts = all.map(xy);
    const minX = Math.min(...pts.map((p) => p[0]));
    const maxX = Math.max(...pts.map((p) => p[0]));
    const minY = Math.min(...pts.map((p) => p[1]));
    const maxY = Math.max(...pts.map((p) => p[1]));
    // Zelfde verhouding als het kaartvak op de afbeelding (968 × 520).
    const W = 968;
    const H = 520;
    const scale = Math.max((maxX - minX) / W, (maxY - minY) / H) || 1;
    const offX = (W - (maxX - minX) / scale) / 2 / W;
    const offY = (H - (maxY - minY) / scale) / 2 / H;
    const norm = (c: LngLat): [number, number] => {
      const [x, y] = xy(c);
      return [+(offX + (x - minX) / scale / W).toFixed(4), +(offY + (y - minY) / scale / H).toFixed(4)];
    };
    const thinLine = (line: LngLat[]) => {
      const step = Math.max(1, Math.ceil(line.length / 300));
      return line.filter((_, i) => i % step === 0 || i === line.length - 1).map(norm);
    };
    const link = shareLink(plan);
    const time = dur(plan.route.duration + (plan.traffic?.viaDelay ?? 0));
    const body = {
      locale,
      title: `${plan.start.label} → ${plan.end.label}`,
      time,
      distance: dist(plan.route.distance),
      style: t.plan.styles[plan.style].label,
      compare: compareText(plan),
      story: plan.story,
      chips: chipTexts(plan).slice(0, 4),
      footer: window.location.host,
      lines: { via: thinLine(plan.route.geometry.coordinates), fast: thinLine(plan.fastest.geometry.coordinates) },
      pins: plan.stops.map((s) => ({ at: norm(s.coord), color: KIND_COLOR[s.kind] })),
      start: norm(plan.start.coord),
      end: norm(plan.end.coord),
    };
    // Korte link (met voorvertoning) als dat kan, anders de lange link met alle punten.
    const title = plan.loop ? at.share.loopTitle(plan.start.label) : body.title;
    const small = (line: LngLat[]) => {
      const step = Math.max(1, Math.ceil(line.length / 150));
      return line.filter((_, i) => i % step === 0 || i === line.length - 1).map(norm);
    };
    const card = { ...body, title, lines: { via: small(plan.route.geometry.coordinates), fast: plan.loop ? [] : small(plan.fastest.geometry.coordinates) } };
    delete (card as { locale?: string }).locale;
    delete (card as { footer?: string }).footer;
    const params = shareParams(plan);
    const short = await shortLink(params, { title, summary: `${time} · ${body.distance}. ${plan.story}`, card }).catch(() => null);
    const finalLink = short ?? link;
    const text = at.share.text(title, time, body.distance, plan.story, finalLink);
    // De echte kaart met de route, gemaakt in de browser. Lukt dat niet: het eenvoudige kaartje van de server.
    let blob: Blob | null = null;
    try {
      const { renderShareCard } = await import("@/lib/shareCard");
      blob = await renderShareCard(plan, mapTheme, theme === "dark", {
        title,
        time,
        distance: body.distance,
        style: body.style,
        compare: body.compare,
        story: plan.story,
        chips: body.chips,
        open: at.share.open,
        openSub: at.share.openSub,
        link: finalLink,
      });
    } catch {}
    const res = blob
      ? await shareBlob(blob, text, "viavia-route.png", finalLink)
      : await shareImage(
          "/api/share",
          text,
          "viavia-route.png",
          { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...body, title, footer: finalLink.replace(/^https?:\/\//, "") }) },
          finalLink,
        );
    if (res === "downloaded") flash(at.share.downloaded);
    setSharing(false);
    if (res === "failed") flash(t.search.failed);
  };

  const startNavigation = () => {
    setSelected(null);
    nav.start();
  };

  /* ---------------------------------------------------- Teksten per plan */
  const totals = (p: Plan) => {
    const viaT = p.route.duration + (p.traffic?.viaDelay ?? 0);
    const fastT = p.fastest.duration + (p.traffic?.fastestDelay ?? 0);
    return { viaT, fastT, extra: viaT - fastT };
  };
  const clock = (ms: number) => new Date(ms).toLocaleTimeString(locale === "nl" ? "nl-NL" : "en-GB", { hour: "2-digit", minute: "2-digit" });
  function compareText(p: Plan) {
    const { extra, viaT } = totals(p);
    if (p.loop) {
      // Terug rond: vertrek + rijtijd + tijd bij de stops.
      const dwell = p.stops.reduce((n, st) => n + (DWELL_MIN[st.kind] ?? 10), 0) * 60;
      return t.plan.loopBack(clock(p.departAt + (viaT + dwell) * 1000));
    }
    if (extra < -60) return t.plan.faster(dur(-extra));
    if (extra < 60) return t.plan.same;
    return t.plan.slower(dur(extra));
  }
  function chipTexts(p: Plan) {
    const out: string[] = [];
    if (p.scenicShare >= 0.12) out.push(t.plan.scenicShare(Math.round(p.scenicShare * 100)));
    if (p.motorwayShare < 0.08 && p.route.distance > 8000) out.push(t.plan.quiet);
    for (const h of highlightsOf(p)) out.push(t.plan.count(h.kind, h.count));
    return out;
  }

  // Stops zonder adres: na het plannen alsnog opzoeken (rustig, één voor één).
  const planId = plan ? `${plan.route.distance}|${plan.stops.map((s) => s.id).join(",")}` : "";
  const planSaved = savedPlans.has(planId);
  /** Route bewaren: eerst inloggen als dat nog niet is gebeurd, daarna de naam kiezen. */
  const saveCurrent = () => {
    const go = () => setSaveOpen(true);
    if (auth.requireAccount("saveRoute", go)) go();
  };
  useEffect(() => {
    if (!plan) return;
    const missing = plan.stops.filter((s) => !s.custom && !s.details?.address).slice(0, 5);
    if (!missing.length) return;
    let cancelled = false;
    (async () => {
      for (const s of missing) {
        try {
          const r = await fetch(`/api/geocode?reverse=1&lat=${s.coord[1]}&lon=${s.coord[0]}&lang=${locale}`);
          const j = (await r.json()) as { results?: Place[] };
          const hit = j.results?.[0];
          if (cancelled || !hit) continue;
          const address = [hit.label !== s.name ? hit.label : undefined, hit.sub].filter(Boolean).join(", ");
          if (!address) continue;
          setPlan((cur) =>
            cur && cur.route === plan.route
              ? { ...cur, stops: cur.stops.map((x) => (x.id === s.id ? { ...x, details: { ...x.details, address } } : x)) }
              : cur,
          );
        } catch {}
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [planId]);

  // Sterren bij de stops (gemiddelde van alle gebruikers).
  const stopKeys = useMemo(() => (plan?.stops ?? []).filter((s) => s.kind !== "custom").map((s) => ratingKey(s)), [plan]);
  const summaryOf = useRatingSummaries(stopKeys);

  // Afstand vanaf de start voor elke stop ("na 23 km").
  const stopAlong = useMemo(() => {
    const out = new Map<string, number>();
    if (!plan) return out;
    const line = plan.route.geometry.coordinates;
    const acc = cumulative(line);
    for (const s of plan.stops) out.set(s.id, nearestOnLine(line, acc, s.coord).along);
    return out;
  }, [plan]);

  /* ---------------------------------------------------------- Kaartlabels */
  const mapLabels = useMemo(() => {
    const tr = plan?.traffic;
    const jamOnFastest = Boolean(tr?.fastest.some((h) => h.delay >= 60 || h.kind === "closure" || h.kind === "accident"));
    const seen = new Set<string>();
    return {
      routeTime: plan ? dur(plan.route.duration + (tr?.viaDelay ?? 0)) : "",
      // Alleen tonen als de snelste route echt een andere weg is.
      fastest:
        plan && !plan.loop && !jamOnFastest && (Math.abs(plan.route.distance - plan.fastest.distance) > 150 || Math.abs(plan.route.duration - plan.fastest.duration) > 45)
          ? dur(plan.fastest.duration)
          : "",
      kinds: t.kinds,
      traffic: t.traffic.kinds,
      sign: t.sign,
      dist,
      // Label midden op het stuk file, op de route waar hij ligt.
      jams: tr && plan
        ? [...tr.via.map((h) => ({ h, r: plan.route })), ...tr.fastest.map((h) => ({ h, r: plan.fastest }))]
            .filter(({ h }) => (h.kind === "jam" || h.kind === "slow" ? h.delay >= 60 : h.kind === "closure" || h.kind === "accident"))
            .filter(({ h }) => !seen.has(h.id) && seen.add(h.id))
            .sort((a, b) => b.h.delay - a.h.delay)
            .slice(0, 3)
            .map(({ h, r }) => {
              const line = r.geometry.coordinates;
              const coord = atDistance(line, cumulative(line), h.along + h.length / 2).point;
              return { coord, text: h.delay >= 60 ? `${t.traffic.kinds[h.kind]} +${dur(h.delay)}` : t.traffic.kinds[h.kind] };
            })
        : [],
    };
  }, [plan, dur, t, dist]);

  /* ------------------------------------------------------------ Sheet-inhoud */
  const sectionLabel = "mb-2.5 text-[12px] font-semibold uppercase tracking-[0.06em] text-ink-400 dark:text-ink-500";
  const primaryBtn =
    "flex h-[50px] items-center justify-center gap-2 rounded-2xl bg-accent text-[15px] font-semibold text-white shadow-[0_6px_16px_-8px_rgba(18,121,91,0.8)] transition hover:bg-accent-strong active:scale-[0.98] disabled:bg-ink-200 disabled:text-ink-400 disabled:shadow-none dark:disabled:bg-ink-800 dark:disabled:text-ink-500";

  const planSettings = (
    <div className="space-y-6">
      <section>
        <p className={sectionLabel}>{t.plan.style}</p>
        <StyleSelector value={style} onChange={setStyle} />
      </section>
      <section>
        <p className={sectionLabel}>{t.plan.categories}</p>
        <CategoryChips value={categories} onChange={setCategories} disabled={style === "scenic"} />
      </section>
      <section>
        <p className={sectionLabel}>{t.plan.depart}</p>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setDepartTime(null)}
            aria-pressed={departTime == null}
            className={`h-10 rounded-full px-4 text-[14px] font-semibold transition active:scale-[0.97] ${
              departTime == null ? "bg-ink-900 text-white dark:bg-white dark:text-ink-900" : "bg-ink-100 text-ink-700 dark:bg-ink-800 dark:text-ink-200"
            }`}
          >
            {t.plan.departNow}
          </button>
          <input
            type="time"
            value={departTime ?? ""}
            onChange={(e) => setDepartTime(e.target.value || null)}
            aria-label={t.plan.depart}
            className={`tnum h-10 rounded-full px-4 text-[14px] font-semibold outline-none ring-1 ring-inset transition focus:ring-2 focus:ring-accent ${
              departTime != null
                ? "bg-ink-900 text-white ring-transparent dark:bg-white dark:text-ink-900"
                : "bg-ink-50 text-ink-700 ring-ink-200 dark:bg-ink-800 dark:text-ink-200 dark:ring-ink-700"
            }`}
          />
        </div>
        <p className="mt-1.5 text-[12px] text-ink-500 dark:text-ink-400">{t.plan.departHint}</p>
      </section>
      <button
        type="button"
        onClick={() => setOptionsOpen(true)}
        className="flex w-full items-center justify-between rounded-2xl bg-ink-50 px-4 py-3 text-left ring-1 ring-inset ring-ink-100 transition hover:bg-ink-100 active:scale-[0.99] dark:bg-ink-800 dark:ring-ink-700"
      >
        <span>
          <span className="block text-[14px] font-medium">{t.plan.prefs}</span>
          <span className="tnum block text-[12.5px] text-ink-500 dark:text-ink-400">
            {t.plan.prefsSummary(activeFilters)}
            {simulate ? ` · ${t.nav.sim}` : ""}
          </span>
        </span>
        <ChevronRight size={18} className="text-ink-400" />
      </button>
    </div>
  );

  let header: React.ReactNode;
  let body: React.ReactNode;

  if (status === "loading") {
    const order = ["fastest", "places", "route"] as const;
    const at = order.indexOf(stage);
    header = (
      <div className="pb-4" aria-live="polite">
        <div className="flex items-center gap-2.5">
          <Loader2 size={18} className="animate-spin text-accent dark:text-accent-bright" />
          <p className="text-[15px] font-semibold">{t.plan.stages[stage]}</p>
        </div>
        <div className="mt-3 grid grid-cols-3 gap-1.5" aria-hidden>
          {order.map((s, i) => (
            <span key={s} className={`h-1 rounded-full transition-colors duration-500 ${i <= at ? "bg-accent" : "bg-ink-200 dark:bg-ink-700"}`} />
          ))}
        </div>
      </div>
    );
    body = (
      <ul className="space-y-4 pt-1">
        {[0, 1, 2].map((i) => (
          <li key={i} className="flex items-center gap-3">
            <span className="skeleton h-9 w-9 shrink-0 rounded-full" />
            <span className="flex-1 space-y-2">
              <span className="skeleton block h-3.5 w-3/5 rounded" />
              <span className="skeleton block h-3 w-2/5 rounded" />
            </span>
          </li>
        ))}
      </ul>
    );
  } else if (status === "done" && plan) {
    const tr = plan.traffic;
    const { viaT, extra } = totals(plan);
    const jamFast = tr && !plan.loop ? mainHit(tr.fastest.filter((h) => h.kind !== "roadworks" || h.delay > 0)) : null;
    const jamVia = tr ? mainHit(tr.via.filter((h) => h.kind !== "roadworks" || h.delay > 0)) : null;
    const hitText = (h: NonNullable<typeof jamFast>) => `${t.traffic.what(h.kind, h.road)}${h.delay >= 60 ? ` · +${dur(h.delay)}` : ""}`;
    const chips = chipTexts(plan);
    header = (
      <div className="fade-up pb-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="tnum text-[26px] font-bold leading-none tracking-tight">
              {dur(viaT)}
              <span className="ml-2 text-[15px] font-medium tracking-normal text-ink-500 dark:text-ink-400">{dist(plan.route.distance)}</span>
            </p>
            <p className={`tnum mt-1.5 text-[13px] ${extra < -60 ? "font-semibold text-accent dark:text-accent-bright" : "text-ink-500 dark:text-ink-400"}`}>
              {compareText(plan)}
            </p>
          </div>
          <span className="mt-0.5 shrink-0 rounded-full bg-accent-soft px-2.5 py-1 text-[12px] font-semibold text-accent-strong dark:bg-accent/20 dark:text-accent-bright">
            {t.plan.styles[plan.style].label}
          </span>
        </div>

        {jamVia && (
          <p className="tnum mt-1.5 flex items-center gap-1.5 text-[12.5px] font-medium text-danger">
            <TrafficIcon kind={jamVia.kind} size={13} className="shrink-0" />
            <span className="truncate">{hitText(jamVia)}</span>
          </p>
        )}

        <div className="mt-3.5 flex gap-2">
          <button type="button" onClick={startNavigation} className={`${primaryBtn} min-w-0 flex-1`}>
            <Navigation size={17} /> <span className="truncate">{t.plan.start}</span>
          </button>
          {auth.enabled && (
            <button
              type="button"
              onClick={() => (planSaved ? auth.openAccount("account") : saveCurrent())}
              aria-label={planSaved ? at.route.saved : at.route.save}
              className={`flex h-[50px] shrink-0 items-center gap-1.5 rounded-2xl px-3.5 text-[14px] font-semibold transition active:scale-95 ${
                planSaved
                  ? "bg-accent-soft text-accent-strong dark:bg-accent/20 dark:text-accent-bright"
                  : "bg-ink-100 text-ink-800 hover:bg-ink-200 dark:bg-ink-800 dark:text-ink-100 dark:hover:bg-ink-700"
              }`}
            >
              {planSaved ? <BookmarkCheck size={18} /> : <Bookmark size={18} />}
              {planSaved ? at.route.saved : at.route.save}
            </button>
          )}
          <button
            type="button"
            onClick={shareRoute}
            disabled={sharing}
            aria-label={t.plan.share}
            title={t.plan.share}
            className="grid h-[50px] w-[50px] shrink-0 place-items-center rounded-2xl bg-ink-100 text-ink-700 transition hover:bg-ink-200 active:scale-95 disabled:opacity-60 dark:bg-ink-800 dark:text-ink-200 dark:hover:bg-ink-700"
          >
            {sharing ? <Loader2 size={19} className="animate-spin" /> : <Share2 size={19} />}
          </button>
        </div>
        {snap === "collapsed" && !landscape && (
          <button
            type="button"
            onClick={() => setSnap("half")}
            className="mt-2 flex h-8 w-full items-center justify-center gap-1 text-[13px] font-semibold text-ink-500 transition hover:text-ink-800 dark:text-ink-400 dark:hover:text-ink-100"
          >
            <ChevronUp size={15} />
            {plan.stops.length ? at.overview.stops(plan.stops.length) : at.overview.showDetails}
          </button>
        )}
      </div>
    );

    body = (
      <div className="space-y-7">
        <div>
        {/* Het verhaal van de route: waarom deze rit de moeite waard is. */}
        <p className="text-[15px] leading-[1.45] text-ink-800 dark:text-ink-100">{plan.story}</p>

        {chips.length > 0 && (
          <ul className="no-scrollbar -mx-5 mt-3 flex gap-1.5 overflow-x-auto px-5">
            {chips.map((c, i) => (
              <li
                key={c}
                className={`tnum flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-[12.5px] font-medium ${
                  i === 0 && plan.scenicShare >= 0.12
                    ? "bg-accent-soft text-accent-strong dark:bg-accent/20 dark:text-accent-bright"
                    : "bg-ink-100 text-ink-700 dark:bg-ink-800 dark:text-ink-200"
                }`}
              >
                {i === 0 && plan.scenicShare >= 0.12 && <Leaf size={13} />}
                {c}
              </li>
            ))}
          </ul>
        )}

        {/* Actuele files: waar precies op de route, en hoeveel het kost. */}
        {(jamFast || jamVia) && (
          <div className="mt-3 rounded-2xl bg-danger/[0.05] px-3.5 py-3 text-[13px] leading-snug ring-1 ring-inset ring-danger/15 dark:bg-danger/15">
            {jamVia && tr && <RouteStrip route={plan.route} hits={tr.via} stops={plan.stops} />}
            <ul className="space-y-1.5">
              {[...(jamVia ? [{ h: jamVia, label: t.traffic.onVia }] : []), ...(jamFast && jamFast.id !== jamVia?.id ? [{ h: jamFast, label: t.traffic.onNormal }] : [])].map(({ h, label }) => (
                <li key={`${label}-${h.id}`} className="flex items-start gap-2">
                  <TrafficIcon kind={h.kind} size={15} className="mt-0.5 shrink-0 text-danger" />
                  <span className="tnum min-w-0">
                    <span className="text-ink-500 dark:text-ink-400">{label}: </span>
                    <span className="font-semibold">{hitText(h)}</span>
                    <span className="block text-[12px] text-ink-500 dark:text-ink-400">
                      {t.traffic.where(dist(h.along), h.length >= 300 ? dist(h.length) : null)}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
            {!jamVia && <p className="mt-1.5 pl-[23px] font-medium text-accent dark:text-accent-bright">{t.traffic.clearVia}</p>}
            <p className="mt-1.5 pl-[23px] text-[11px] text-ink-400">{t.traffic.source}</p>
          </div>
        )}

        {/* De snelste route: altijd beschikbaar als vergelijking en om te volgen (niet bij een rondrit). */}
        {!plan.loop && (
        <button
          type="button"
          onClick={() => {
            setSelected(null);
            nav.start({ fastest: true });
          }}
          className="mt-2 flex h-11 w-full items-center justify-between rounded-2xl px-4 text-[14px] font-medium text-ink-600 ring-1 ring-inset ring-ink-200 transition hover:bg-ink-50 active:scale-[0.99] dark:text-ink-300 dark:ring-ink-700 dark:hover:bg-ink-800"
        >
          <span className="tnum">
            {t.plan.followFastest} · {dur(plan.fastest.duration + (tr?.fastestDelay ?? 0))}
            {(tr?.fastestDelay ?? 0) >= 60 && <span className="ml-1.5 text-danger">{t.traffic.jamDelay(dur(tr!.fastestDelay))}</span>}
          </span>
          <ChevronRight size={17} className="text-ink-400" />
        </button>
        )}
        </div>
        {plan.notes.length > 0 && (
          <p className="flex gap-2.5 rounded-2xl bg-ink-50 px-4 py-3 text-[13px] leading-snug text-ink-600 ring-1 ring-inset ring-ink-100 dark:bg-ink-800 dark:text-ink-300 dark:ring-ink-700">
            <Info size={16} className="mt-px shrink-0 text-ink-400" />
            <span>{plan.notes.join(" ")}</span>
          </p>
        )}

        {/* De route als tijdlijn: vertrek, stops, bestemming. */}
        <section>
          <p className={sectionLabel}>{t.plan.yourRoute}</p>
          <ol className="relative">
            <span className="absolute bottom-6 left-[17px] top-6 w-0.5 rounded bg-ink-200 dark:bg-ink-700" aria-hidden />
            <TimelineEnd icon={<span className="h-3 w-3 rounded-full border-[2.5px] border-ink-500 bg-white dark:border-ink-300 dark:bg-ink-850" />} title={plan.start.label} sub={t.plan.startPoint} />
            {plan.stops.map((s) => {
              const isSel = s.id === selected;
              const along = stopAlong.get(s.id) ?? 0;
              return (
                <li key={s.id} ref={(n) => void (rowRefs.current[s.id] = n)} className="relative">
                  <div
                    role="button"
                    tabIndex={0}
                    onClick={() => selectStop(s.id)}
                    onKeyDown={(e) => e.key === "Enter" && selectStop(s.id)}
                    className={`flex w-full cursor-pointer items-start gap-3 rounded-2xl py-2.5 pr-2 text-left transition ${
                      isSel ? "bg-ink-50 dark:bg-ink-800" : "hover:bg-ink-50/70 dark:hover:bg-ink-800/60"
                    }`}
                  >
                    <span className="relative z-[1] pl-[1px]">
                      <KindBadge kind={s.kind} size={34} />
                    </span>
                    <span className="min-w-0 flex-1 pt-0.5">
                      <span className="flex items-center justify-between gap-2">
                        <span className="flex min-w-0 items-center gap-1.5">
                          <span className="truncate text-[15px] font-semibold">{s.name}</span>
                          {s.kind !== "custom" && (() => {
                            const sum = summaryOf(ratingKey(s));
                            return sum ? <RatingBadge avg={sum.avg} count={sum.count} locale={locale} size={11} /> : null;
                          })()}
                        </span>
                        <span className="flex shrink-0 items-center gap-1">
                          <span className="tnum text-right text-[12px] leading-tight text-ink-400">
                            {s.arrival ? <span className="block font-semibold text-ink-600 dark:text-ink-300">{t.plan.arrive(clock(s.arrival))}</span> : null}
                            {t.plan.at(dist(along))}
                          </span>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              removeStop(s);
                            }}
                            aria-label={t.plan.removeStop}
                            title={t.plan.removeStop}
                            className="-mr-1 grid h-8 w-8 place-items-center rounded-full text-ink-400 transition hover:bg-ink-100 hover:text-ink-700 dark:hover:bg-ink-700 dark:hover:text-ink-200"
                          >
                            <X size={16} />
                          </button>
                        </span>
                      </span>
                      <span className="block truncate text-[13px] leading-snug text-ink-500 dark:text-ink-400">
                        {s.custom && s.kind !== "custom"
                          ? `${t.kinds[s.kind]} · ${t.plan.yourStop}`
                          : s.custom ? [t.plan.yourStop, s.reason].filter(Boolean).join(" · ") : `${t.kinds[s.kind]}${s.reason ? ` · ${s.reason.split(" · ")[0]}` : ""}`}
                      </span>
                      {!s.custom && s.details?.address && (
                        <span className="mt-0.5 flex items-center gap-1 text-[12.5px] text-ink-600 dark:text-ink-300">
                          <MapPin size={12} className="shrink-0 text-ink-400" />
                          <span className="truncate">{s.details.address}</span>
                        </span>
                      )}
                      {s.open && s.open.status !== "unknown" && <OpenBadge open={s.open} />}
                      {/* Waarom deze stop? Altijd zichtbaar bij automatisch gekozen plekken. */}
                      {!s.custom && s.why && (
                        <span className="mt-2 block rounded-xl bg-ink-50 px-3 py-2.5 ring-1 ring-inset ring-ink-100 dark:bg-ink-800/70 dark:ring-ink-700">
                          <span className="block text-[11px] font-semibold uppercase tracking-[0.06em]" style={{ color: KIND_COLOR[s.kind] }}>
                            {t.plan.why}
                          </span>
                          <span className="mt-0.5 block text-[13.5px] leading-snug text-ink-700 dark:text-ink-200">{s.why}</span>
                          {s.facts && s.facts.length > 0 && (
                            <span className="mt-2 flex flex-wrap gap-1">
                              {s.facts.map((f) => (
                                <span key={f} className="rounded-full bg-white px-2 py-0.5 text-[11.5px] font-medium text-ink-600 ring-1 ring-inset ring-ink-200 dark:bg-ink-850 dark:text-ink-300 dark:ring-ink-700">
                                  {f}
                                </span>
                              ))}
                            </span>
                          )}
                        </span>
                      )}
                      <span className="mt-1.5 flex items-center gap-1 text-[12.5px] font-medium text-accent dark:text-accent-bright">
                        {t.place.more} <ChevronRight size={13} />
                      </span>
                    </span>
                  </div>
                </li>
              );
            })}
            {plan.loop ? (
              <TimelineEnd icon={<Repeat size={17} strokeWidth={2.4} className="text-accent dark:text-accent-bright" />} title={t.plan.loopEnd} sub={plan.start.label} />
            ) : (
              <TimelineEnd icon={<MapPin size={18} strokeWidth={2.4} className="text-danger" />} title={plan.end.label} sub={t.plan.destination} />
            )}
          </ol>
        </section>

        {plan.sights.length > 0 && (
          <section>
            <p className={sectionLabel}>{t.plan.sights}</p>
            <p className="-mt-1 mb-2.5 text-[12.5px] text-ink-500 dark:text-ink-400">{t.plan.sightsSub}</p>
            <ul className="flex flex-wrap gap-1.5">
              {plan.sights.map((s) => (
                <li key={s.id}>
                  <button
                    type="button"
                    onClick={() => selectSight(s.id)}
                    className="flex max-w-[16rem] items-center gap-1.5 rounded-full bg-white py-1.5 pl-2 pr-3 text-[12.5px] font-medium text-ink-700 ring-1 ring-inset ring-ink-200 transition hover:bg-ink-50 active:scale-[0.97] dark:bg-ink-850 dark:text-ink-200 dark:ring-ink-700"
                  >
                    <span style={{ color: KIND_COLOR[s.kind] }}>
                      <KindIcon kind={s.kind} size={14} />
                    </span>
                    <span className="truncate">{s.name}</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}

        <section>
          <p className={sectionLabel}>{t.plan.tweak}</p>
          {planSettings}
        </section>

        {links && (
          <section>
            <p className={sectionLabel}>{t.plan.openIn}</p>
            <div className="flex flex-wrap gap-2">
              {[
                { href: links.google, label: t.plan.google },
                { href: links.apple, label: t.plan.apple },
              ].map((l) => (
                <a
                  key={l.label}
                  href={l.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center gap-1.5 rounded-full bg-ink-100 px-3 py-1.5 text-[12.5px] font-medium text-ink-600 transition hover:bg-ink-200 active:scale-95 dark:bg-ink-800 dark:text-ink-300"
                >
                  {l.label} <ExternalLink size={12} />
                </a>
              ))}
            </div>
          </section>
        )}
        <Attribution lines={t.attribution} />
      </div>
    );
  } else if (status === "error") {
    header = (
      <div className="fade-up pb-4">
        <div className="flex items-start gap-3">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-danger/10 text-danger">
            <TriangleAlert size={18} />
          </span>
          <div className="min-w-0">
            <p className="text-[16px] font-semibold tracking-tight">{t.plan.errorTitle}</p>
            <p className="mt-0.5 text-[13px] text-ink-500 dark:text-ink-400">{t.plan.errorSub}</p>
          </div>
        </div>
        <button type="button" onClick={() => run()} className={`${primaryBtn} mt-4 w-full`}>
          <RotateCw size={16} /> {t.plan.retry}
        </button>
        {error && <p className="mt-2 text-center text-[11px] text-ink-400">{error}</p>}
      </div>
    );
    body = (
      <div className="space-y-6">
        {planSettings}
        <Attribution lines={t.attribution} />
      </div>
    );
  } else {
    header = (
      <div className="pb-4">
        <p className="text-[19px] font-semibold tracking-tight">{ready ? (loop != null ? t.plan.loopTitle(start!.label) : t.plan.readyTitle(end!.label)) : t.plan.idleTitle}</p>
        <p className="mt-1 text-[13.5px] leading-snug text-ink-500 dark:text-ink-400">
          {ready ? `${t.plan.styles[style].label} · ${start!.label}${via.length ? ` · ${t.plan.count("custom", via.length)}` : ""}` : t.plan.idleSub}
        </p>
        <button type="button" disabled={!ready} onClick={() => run()} className={`${primaryBtn} mt-4 w-full`}>
          {t.plan.cta}
        </button>
      </div>
    );
    body = (
      <div className="space-y-6">
        {planSettings}
        <Attribution lines={t.attribution} />
      </div>
    );
  }

  const collapsedHeight = status === "done" ? (plan?.traffic && plan.traffic.via.some((h) => h.delay >= 60 || h.kind === "closure" || h.kind === "accident") ? 196 : 174) : status === "loading" ? 120 : 180;
  const fabBottom = sheetH + 14;
  const navigating = nav.active;

  return (
    <main className="fixed inset-0 h-dvh w-full overflow-hidden">
      <MapView
        ref={mapRef}
        theme={theme}
        mapTheme={mapTheme}
        vehicle={vehicle}
        car={car}
        plan={plan}
        points={slots.map((s) => s.place?.coord).filter((c): c is LngLat => Boolean(c))}
        start={start?.coord}
        end={loop != null ? undefined : end?.coord}
        userLocation={userLocation}
        selectedId={selected}
        onSelectStop={selectStop}
        onSelectSight={selectSight}
        onSelectPoi={openPoi}
        padding={landscape ? { top: 28, bottom: 20, left: colRight } : { top: panelBottom + 28, bottom: sheetH }}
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
                trafficHits: nav.trafficHits,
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
          onSkipStop={nav.skipStop}
          onDirect={nav.goDirect}
          onClearBanner={nav.clearBanner}
          onInsets={setNavInsets}
          leftLift={isDriveTheme(mapTheme) ? 146 : 0}
          simSpeed={nav.simSpeed}
          onSimSpeed={nav.setSimSpeed}
        />
      ) : (
        <>
          <SearchPanel
            slots={slots}
            onChange={setSlots}
            onLocate={locate}
            locating={locating}
            onOpenOptions={() => setOptionsOpen(true)}
            activeFilters={activeFilters}
            bias={userLocation ?? start?.coord}
            onHeight={setPanelBottom}
            onToast={flash}
            onRemoveAuto={skipStop}
            loop={loop}
            onLoop={setLoop}
            collapsed={searchCollapsed && Boolean(plan)}
            onExpand={() => {
              setSearchCollapsed(false);
              setSnap("collapsed");
            }}
            onCollapse={plan && status === "done" ? () => setSearchCollapsed(true) : undefined}
            account={auth.enabled ? { name: auth.user?.name ?? null } : null}
            onAccount={() => auth.openAccount("account")}
            onManagePlaces={(intent) => setPlacesIntent(intent)}
          />

          <div
            className={`fixed right-3 z-10 flex flex-col gap-2.5 transition-[bottom,opacity] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
              snap === "open" ? "pointer-events-none opacity-0" : "opacity-100"
            }`}
            style={{ bottom: fabBottom }}
          >
            {plan && plan.style !== "scenic" && (
              <Fab label={t.fab.another} onClick={() => run({ another: true })} disabled={status === "loading"}>
                <RefreshCw size={18} />
              </Fab>
            )}
            <Fab label={t.mapStyle.open} onClick={() => setMapStyleOpen(true)}>
              <Layers size={18} />
            </Fab>
            <Fab label={theme === "dark" ? t.fab.light : t.fab.dark} onClick={toggleTheme}>
              {theme === "dark" ? <Sun size={18} /> : <Moon size={18} />}
            </Fab>
            <Fab
              label={t.fab.center}
              onClick={() => {
                if (plan || start || end || userLocation) mapRef.current?.fitRoute();
                else locate();
              }}
            >
              <Crosshair size={18} />
            </Fab>
          </div>

          <BottomSheet snap={snap} onSnapChange={setSnap} onHeightChange={setSheetH} header={header} collapsedHeight={collapsedHeight} topInset={panelBottom}>
            {body}
          </BottomSheet>
        </>
      )}

      {toast && (
        <div
          className="fade-up pointer-events-none fixed inset-x-0 z-[60] mx-auto w-fit max-w-[90vw] rounded-2xl bg-ink-900 px-4 py-2.5 text-center text-[13px] font-medium text-white shadow-lg dark:bg-white dark:text-ink-900"
          style={
            navigating
              ? { top: navInsets.top + 10 }
              : auth.sheet.open || saveOpen || placesIntent != null || place != null || communityOpen
                ? // Een paneel staat open (van onderen): melding bovenin.
                  { top: "calc(var(--sat) + 14px)" }
              : // Nooit over het zoekpaneel heen (als het blad helemaal open staat: onderaan).
                { bottom: typeof window !== "undefined" && fabBottom + 4 > window.innerHeight - panelBottom - 64 ? "calc(var(--sab) + 24px)" : fabBottom + 4 }
          }
          role="status"
        >
          {toast}
        </div>
      )}

      {/* Bronvermelding van de luchtfoto's (verplicht zichtbaar op de kaart). */}
      {mapTheme === "satellite" && (
        <p
          className="pointer-events-none fixed left-3 z-10 rounded-md bg-black/45 px-1.5 py-0.5 text-[10px] font-medium text-white/90 ls:left-[calc(var(--sal)+var(--col)+24px)]"
          style={navigating ? { top: navInsets.top + 6 } : { bottom: landscape ? 12 : fabBottom + (auth.enabled ? 52 : 0) }}
        >
          © Esri, Maxar, Earthstar Geographics
        </p>
      )}

      {/* Plekken: best beoordeeld, nieuwste reacties en je bewaarde plekken. */}
      {auth.enabled && !navigating && (
        <button
          type="button"
          onClick={() => setCommunityOpen(true)}
          className={`fixed left-3 z-10 flex h-11 items-center gap-2 rounded-full bg-white pl-3.5 pr-4 text-[14px] font-semibold text-ink-800 shadow-[0_6px_20px_-8px_rgba(16,24,20,0.45)] ring-1 ring-black/5 transition-[bottom,opacity] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-95 dark:bg-ink-850 dark:text-ink-100 dark:ring-white/10 ls:left-[calc(var(--sal)+var(--col)+24px)] ${
            snap === "open" && !landscape ? "pointer-events-none opacity-0" : "opacity-100"
          }`}
          style={{ bottom: landscape ? "calc(var(--sab) + 14px)" : fabBottom }}
        >
          <Star size={17} className="fill-[#e5a100] text-[#e5a100]" /> {at.community.button}
        </button>
      )}

      {mapTheme === "explore" && exploreEmpty && !navigating && (
        <div
          className="pointer-events-none fixed inset-x-0 z-10 mx-auto w-fit max-w-[86vw] rounded-xl bg-ink-900/90 px-4 py-2.5 text-center text-[13px] font-medium text-white shadow-lg"
          style={{ top: panelBottom + 12 }}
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
        car={car}
        onCar={setCar}
        onClose={() => setMapStyleOpen(false)}
      />

      <PlaceSheet
        place={navigating ? null : place}
        onClose={closePlace}
        onToast={flash}
        // Staat de plek al in je route, dan geen "Als stop toevoegen".
        onAdd={plan && !(place && place.role !== "stop" && plan.stops.some((s) => haversine(s.coord, place.coord) < 80)) ? addSight : undefined}
        onRouteTo={routeTo}
        onRemove={(p) => {
          setPlace(null);
          const st = plan?.stops.find((x) => x.id === p.id);
          if (st) removeStop(st);
        }}
      />
      <AccountSheet
        onOpenRoute={openSavedRoute}
        onManagePlaces={() => setPlacesIntent({})}
        onToast={flash}
      />
      <PlacesSheet
        open={placesIntent != null}
        intent={placesIntent}
        onClose={() => setPlacesIntent(null)}
        onToast={flash}
        bias={userLocation ?? start?.coord}
      />
      <CommunitySheet open={communityOpen} onClose={() => setCommunityOpen(false)} onOpen={openCommunityPlace} origin={userLocation ?? start?.coord} />
      <SaveRouteSheet
        plan={plan}
        seed={seedRef.current}
        open={saveOpen}
        onClose={() => setSaveOpen(false)}
        onSaved={() => {
          setSaveOpen(false);
          setSavedPlans((cur) => new Set(cur).add(planId));
          flash(at.route.toast);
        }}
      />
      <OptionsSheet
        open={optionsOpen}
        prefs={prefs}
        onChange={setPrefs}
        order={region.prefOrder}
        simulate={simulate}
        onSimulate={setSimulate}
        voice={voice}
        onVoice={setVoice}
        themePref={themePref}
        onThemePref={changeThemePref}
        onClose={() => setOptionsOpen(false)}
      />
    </main>
  );
}

/** De route als balk: waar de file zit en waar je stops liggen. */
function RouteStrip({ route, hits, stops }: { route: Plan["route"]; hits: NonNullable<Plan["traffic"]>["via"]; stops: Plan["stops"] }) {
  const line = route.geometry.coordinates;
  const acc = cumulative(line);
  const total = acc[acc.length - 1] || 1;
  const pct = (m: number) => `${Math.max(0, Math.min(100, (m / total) * 100))}%`;
  const color = (k: string) => (k === "slow" ? "#f08a24" : k === "closure" ? "#7d0f0a" : "#d93025");
  return (
    <div className="relative mb-3 mt-1 h-3" aria-hidden>
      <div className="absolute inset-x-0 top-1 h-1 rounded-full bg-accent/70" />
      {hits
        .filter((h) => h.kind !== "roadworks")
        .map((h) => (
          <div
            key={h.id}
            className="absolute top-0.5 h-2 rounded-full"
            style={{ left: pct(h.along), width: `max(6px, ${pct(Math.max(h.length, 1))})`, background: color(h.kind) }}
          />
        ))}
      {stops.map((s) => (
        <div
          key={s.id}
          className="absolute top-0 h-3 w-3 -translate-x-1/2 rounded-full ring-2 ring-white dark:ring-ink-850"
          style={{ left: pct(nearestOnLine(line, acc, s.coord).along), background: KIND_COLOR[s.kind] }}
        />
      ))}
      <div className="absolute left-0 top-0 h-3 w-3 -translate-x-1/2 rounded-full border-[2.5px] border-ink-600 bg-white dark:bg-ink-850" />
      <div className="absolute right-0 top-0 h-3 w-3 translate-x-1/2 rounded-full bg-danger ring-2 ring-white dark:ring-ink-850" />
    </div>
  );
}

/** Open of dicht bij aankomst, als klein label. */
function OpenBadge({ open }: { open: NonNullable<Plan["stops"][number]["open"]> }) {
  const { t } = useI18n();
  const style =
    open.status === "open"
      ? "bg-accent-soft text-accent-strong dark:bg-accent/20 dark:text-accent-bright"
      : open.status === "closing"
        ? "bg-[#fff4d6] text-[#8a5a00] dark:bg-[#4a3a10] dark:text-[#ffd57a]"
        : "bg-danger/10 text-danger";
  const text =
    open.status === "open" ? t.plan.openAtArrival : open.status === "closing" ? t.plan.closingAtArrival(open.closesIn ?? 30) : t.plan.closedAtArrival(open.opensAt);
  return (
    <span className={`mt-1.5 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11.5px] font-semibold ${style}`}>
      <Clock size={11} strokeWidth={2.6} /> {text}
    </span>
  );
}

function TimelineEnd({ icon, title, sub }: { icon: React.ReactNode; title: string; sub: string }) {
  return (
    <li className="relative flex items-center gap-3 py-2">
      <span className="relative z-[1] grid h-[34px] w-[36px] place-items-center bg-white dark:bg-ink-850">{icon}</span>
      <span className="min-w-0">
        <span className="block truncate text-[14.5px] font-medium">{title}</span>
        <span className="block text-[12px] text-ink-400">{sub}</span>
      </span>
    </li>
  );
}

function Fab({ children, label, onClick, disabled }: { children: React.ReactNode; label: string; onClick: () => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      title={label}
      className="surface grid h-11 w-11 place-items-center rounded-full text-ink-700 transition active:scale-95 disabled:opacity-50 dark:text-ink-200"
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
