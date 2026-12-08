"use client";

import maplibregl, { type Map as MLMap, type Marker, type GeoJSONSource, type LngLatBoundsLike } from "maplibre-gl";
import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef } from "react";
import { along, angleDiff, atDistance, bearing, bounds, haversine } from "@/lib/geo";
import { maneuverArrow, type RouteTracker } from "@/lib/navigation";
import type { NavAnchor } from "@/hooks/useNavigation";
import type { LngLat, Plan, RouteResult, Stop } from "@/lib/types";

type Theme = "light" | "dark";

/** Per thema: eerst OpenFreeMap, bij haperen automatisch CARTO. */
const STYLES: Record<Theme, string[]> = {
  light: [
    "https://tiles.openfreemap.org/styles/liberty",
    "https://basemaps.cartocdn.com/gl/positron-gl-style/style.json",
  ],
  dark: [
    "https://tiles.openfreemap.org/styles/dark",
    "https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json",
  ],
};

const ACCENT = "#f2542d";
const TRAVELED = "#a3abb6";
const EMPTY: GeoJSON.FeatureCollection = { type: "FeatureCollection", features: [] };
const SOLID_GRADIENT = ["interpolate", ["linear"], ["line-progress"], 0, ACCENT, 1, ACCENT] as maplibregl.ExpressionSpecification;

export interface MapHandle {
  fitRoute: () => void;
  flyTo: (c: LngLat, zoom?: number) => void;
}

export interface NavView {
  route: RouteResult;
  tracker: RouteTracker | null;
  stops: Stop[];
  anchor: NavAnchor | null;
  /** Echte snelheid in km/u (voor de zoom). */
  speedKmh: number | null;
  /** Index van de volgende manoeuvre (-1 = geen). */
  next: number;
  distToNext: number;
  following: boolean;
  /** Ophogen = toon het hele resterende stuk route. */
  overviewKey: number;
  /** Ruimte voor de navigatiekaart (boven) en balk (onder). */
  insets: { top: number; bottom: number };
}

interface Props {
  theme: Theme;
  plan: Plan | null;
  start?: LngLat;
  end?: LngLat;
  userLocation?: LngLat;
  selectedId: string | null;
  onSelectStop: (id: string) => void;
  /** Ruimte die de zoekpil (boven) en bottom sheet (onder) innemen. */
  padding: { top: number; bottom: number };
  labels: { delta: string; fastest: string; ferry: string };
  nav: NavView | null;
  onUserPan: () => void;
}

/**
 * MapLibre positioneert markers met `transform` op het buitenste element.
 * Daarom zit alle styling (en animatie) op een binnenste element.
 */
function el(className: string, html = ""): HTMLDivElement {
  const outer = document.createElement("div");
  const inner = document.createElement("div");
  inner.className = className;
  inner.innerHTML = html;
  outer.appendChild(inner);
  return outer;
}

const ARROW_SVG = `<svg width="50" height="50" viewBox="0 0 50 50" aria-hidden="true">
  <circle cx="25" cy="25" r="23" fill="rgba(242,84,45,0.16)"/>
  <path d="M25 8 L38 39 L25 32 L12 39 Z" fill="${ACCENT}" stroke="#ffffff" stroke-width="3" stroke-linejoin="round"/>
</svg>`;

const HEAD_SVG = `<svg width="30" height="30" viewBox="0 0 30 30" aria-hidden="true">
  <path d="M15 3 L27 25 L15 19 L3 25 Z" fill="#ffffff" stroke="#1c2129" stroke-width="2.5" stroke-linejoin="round"/>
</svg>`;

const MapView = forwardRef<MapHandle, Props>(function MapView(
  { theme, plan, start, end, userLocation, selectedId, onSelectStop, padding, labels, nav, onUserPan },
  ref,
) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MLMap | null>(null);
  const markersRef = useRef<Marker[]>([]);
  const arrowRef = useRef<Marker | null>(null);
  const headRef = useRef<Marker | null>(null);
  const styleIdx = useRef(0);
  const styleLoaded = useRef(false);
  const tileErrors = useRef<number[]>([]);
  const styleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Laatste waarden in refs: style.load en de animatielus lezen altijd de actuele stand.
  const themeRef = useRef(theme);
  const planRef = useRef(plan);
  const paddingRef = useRef(padding);
  const navRef = useRef(nav);
  const onUserPanRef = useRef(onUserPan);
  themeRef.current = theme;
  planRef.current = plan;
  paddingRef.current = padding;
  navRef.current = nav;
  onUserPanRef.current = onUserPan;

  const navActive = !!nav;
  const navRoute = nav?.route ?? null;

  const safePadding = useCallback(() => {
    const map = mapRef.current;
    const h = map?.getContainer().clientHeight ?? 800;
    const w = map?.getContainer().clientWidth ?? 400;
    const n = navRef.current;
    let top = (n ? n.insets.top : paddingRef.current.top) + 24;
    let bottom = (n ? n.insets.bottom : paddingRef.current.bottom) + 24;
    const room = h - 120;
    if (top + bottom > room) {
      const f = room / (top + bottom);
      top *= f;
      bottom *= f;
    }
    const side = Math.min(48, w * 0.1);
    return { top, bottom, left: side, right: side + 52 };
  }, []);

  const syncData = useCallback(() => {
    const map = mapRef.current;
    if (!map || !styleLoaded.current) return;
    const p = planRef.current;
    const n = navRef.current;
    const fastest = map.getSource("fastest") as GeoJSONSource | undefined;
    const worst = map.getSource("worst") as GeoJSONSource | undefined;
    if (n) {
      fastest?.setData(EMPTY);
      worst?.setData({ type: "Feature", properties: {}, geometry: n.route.geometry });
      if (map.getLayer("dsr-buildings")) map.setLayoutProperty("dsr-buildings", "visibility", "visible");
      return;
    }
    fastest?.setData(p ? { type: "Feature", properties: {}, geometry: p.fastest.geometry } : EMPTY);
    worst?.setData(p ? { type: "Feature", properties: {}, geometry: p.worst.geometry } : EMPTY);
    (map.getSource("maneuver") as GeoJSONSource | undefined)?.setData(EMPTY);
    if (map.getLayer("worst-line")) map.setPaintProperty("worst-line", "line-gradient", SOLID_GRADIENT);
    if (map.getLayer("dsr-buildings")) map.setLayoutProperty("dsr-buildings", "visibility", "none");
  }, []);

  const addLayers = useCallback(() => {
    const map = mapRef.current;
    if (!map) return;
    const dark = themeRef.current === "dark";
    const style = map.getStyle();
    const beforeId = style.layers?.find((l) => l.type === "symbol")?.id;

    if (!map.getSource("fastest")) map.addSource("fastest", { type: "geojson", data: EMPTY });
    // lineMetrics: nodig voor het grijze "al gereden" stuk via line-gradient.
    if (!map.getSource("worst")) map.addSource("worst", { type: "geojson", data: EMPTY, lineMetrics: true });
    if (!map.getSource("maneuver")) map.addSource("maneuver", { type: "geojson", data: EMPTY });

    // 3D-gebouwen voor de navigatiestand, als de stijl ze nog niet heeft.
    const hasExtrusion = style.layers?.some((l) => l.type === "fill-extrusion");
    const vector = Object.entries(style.sources ?? {}).find(([, s]) => (s as { type: string }).type === "vector")?.[0];
    if (!hasExtrusion && vector && !map.getLayer("dsr-buildings")) {
      map.addLayer(
        {
          id: "dsr-buildings",
          type: "fill-extrusion",
          source: vector,
          "source-layer": "building",
          minzoom: 14.5,
          layout: { visibility: navRef.current ? "visible" : "none" },
          paint: {
            "fill-extrusion-color": dark ? "#2a313c" : "#dfe3e8",
            "fill-extrusion-height": ["coalesce", ["get", "render_height"], ["get", "height"], 8],
            "fill-extrusion-base": ["coalesce", ["get", "render_min_height"], ["get", "min_height"], 0],
            "fill-extrusion-opacity": 0.75,
          },
        },
        beforeId,
      );
    }

    const round = { "line-join": "round", "line-cap": "round" } as const;
    const w = (a: number, b: number) => ["interpolate", ["linear"], ["zoom"], 5, a, 15, b, 19, b * 1.8] as never;

    map.addLayer(
      {
        id: "fastest-casing",
        type: "line",
        source: "fastest",
        layout: round,
        paint: { "line-color": dark ? "#0e1116" : "#4b5360", "line-width": w(5, 11), "line-opacity": 0.9 },
      },
      beforeId,
    );
    map.addLayer(
      {
        id: "fastest-line",
        type: "line",
        source: "fastest",
        layout: round,
        paint: { "line-color": dark ? "#5b6573" : "#b9c1cb", "line-width": w(3, 7) },
      },
      beforeId,
    );
    map.addLayer(
      {
        id: "worst-casing",
        type: "line",
        source: "worst",
        layout: round,
        paint: { "line-color": dark ? "#0e1116" : "#ffffff", "line-width": w(8, 17) },
      },
      beforeId,
    );
    map.addLayer(
      {
        id: "worst-line",
        type: "line",
        source: "worst",
        layout: round,
        paint: { "line-gradient": SOLID_GRADIENT, "line-width": w(4.5, 9.5) },
      },
      beforeId,
    );
    // Afslagpijl: witte lijn met donkere rand, boven de route.
    map.addLayer({
      id: "maneuver-casing",
      type: "line",
      source: "maneuver",
      layout: round,
      paint: { "line-color": "#1c2129", "line-width": ["interpolate", ["linear"], ["zoom"], 14, 8, 18, 18] },
    });
    map.addLayer({
      id: "maneuver-line",
      type: "line",
      source: "maneuver",
      layout: round,
      paint: { "line-color": "#ffffff", "line-width": ["interpolate", ["linear"], ["zoom"], 14, 4.5, 18, 11] },
    });
    syncData();
  }, [syncData]);

  const applyStyle = useCallback((t: Theme, idx: number) => {
    const map = mapRef.current;
    if (!map) return;
    styleIdx.current = idx;
    styleLoaded.current = false;
    tileErrors.current = [];
    map.setStyle(STYLES[t][idx], { diff: false });
    if (styleTimer.current) clearTimeout(styleTimer.current);
    styleTimer.current = setTimeout(() => {
      if (!styleLoaded.current && styleIdx.current === 0) applyStyle(themeRef.current, 1);
    }, 7000);
  }, []);

  // Kaart één keer aanmaken.
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const map = new maplibregl.Map({
      container: containerRef.current,
      style: STYLES[themeRef.current][0],
      center: [5.29, 52.13],
      zoom: 6.6,
      attributionControl: false,
      pitchWithRotate: false,
      dragRotate: false,
      fadeDuration: 150,
      maxPitch: 60,
    });
    map.touchZoomRotate.disableRotation();
    mapRef.current = map;

    styleTimer.current = setTimeout(() => {
      if (!styleLoaded.current && styleIdx.current === 0) applyStyle(themeRef.current, 1);
    }, 7000);

    map.on("style.load", () => {
      styleLoaded.current = true;
      if (styleTimer.current) clearTimeout(styleTimer.current);
      addLayers();
    });

    map.on("error", () => {
      if (styleIdx.current !== 0) return;
      if (!styleLoaded.current) {
        applyStyle(themeRef.current, 1);
        return;
      }
      const now = Date.now();
      tileErrors.current = [...tileErrors.current.filter((t) => now - t < 10000), now];
      if (tileErrors.current.length > 6) applyStyle(themeRef.current, 1);
    });

    // Gebruiker schuift of zoomt zelf tijdens navigatie → volgen pauzeren.
    const userMove = (e: { originalEvent?: unknown }) => {
      if (e.originalEvent && navRef.current?.following) onUserPanRef.current();
    };
    map.on("dragstart", userMove);
    map.on("zoomstart", userMove);

    return () => {
      if (styleTimer.current) clearTimeout(styleTimer.current);
      map.remove();
      mapRef.current = null;
    };
  }, [addLayers, applyStyle]);

  // Thema wisselen = nieuwe stijl (eerst weer de primaire bron proberen).
  const firstTheme = useRef(true);
  useEffect(() => {
    if (firstTheme.current) {
      firstTheme.current = false;
      return;
    }
    applyStyle(theme, 0);
  }, [theme, applyStyle]);

  /**
   * Voor flyTo gebruiken we `offset` i.p.v. `padding`: MapLibre onthoudt padding
   * en telt die bij de volgende fitBounds op, waardoor de route niet meer past.
   */
  const centerOffset = useCallback((): [number, number] => {
    const p = safePadding();
    return [(p.left - p.right) / 2, (p.top - p.bottom) / 2];
  }, [safePadding]);

  /** Zonder geladen stijl lopen animaties niet; dan direct springen. */
  const dur = (ms: number) => (mapRef.current?.isStyleLoaded() ? ms : 0);

  const fitRoute = useCallback(() => {
    const map = mapRef.current;
    if (!map) return;
    map.setPadding({ top: 0, bottom: 0, left: 0, right: 0 });
    const p = planRef.current;
    const pts: LngLat[] = p
      ? [...p.worst.geometry.coordinates, ...p.fastest.geometry.coordinates]
      : ([start, end].filter(Boolean) as LngLat[]);
    if (!pts.length) {
      if (userLocation) map.flyTo({ center: userLocation, zoom: 13, offset: centerOffset(), duration: dur(800) });
      return;
    }
    if (pts.length === 1) {
      map.flyTo({ center: pts[0], zoom: 13, offset: centerOffset(), duration: dur(800), pitch: 0, bearing: 0 });
      return;
    }
    map.fitBounds(bounds(pts) as LngLatBoundsLike, {
      padding: safePadding(),
      duration: dur(800),
      maxZoom: 15,
      bearing: 0,
      pitch: 0,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [start, end, userLocation, safePadding, centerOffset]);

  useImperativeHandle(
    ref,
    () => ({
      fitRoute,
      flyTo: (c, zoom = 14.5) =>
        mapRef.current?.flyTo({ center: c, zoom, offset: centerOffset(), duration: dur(900), essential: true }),
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }),
    [fitRoute, centerOffset],
  );

  // Routes tekenen + passend in beeld brengen.
  useEffect(() => {
    syncData();
    if (plan && !navRef.current) fitRoute();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plan]);

  // Navigatieroute (verandert bij herberekenen) en terug naar overzicht.
  const wasNav = useRef(false);
  useEffect(() => {
    syncData();
    if (!navRoute && wasNav.current) {
      wasNav.current = false;
      fitRoute();
    }
    if (navRoute) wasNav.current = true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [navRoute]);

  // Start/eind zonder plan: alvast inzoomen.
  useEffect(() => {
    if (!plan && (start || end)) fitRoute();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [start?.[0], start?.[1], end?.[0], end?.[1]]);

  /* ----------------------------------- Navigatie: vloeiende pijl + camera */
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !navActive) {
      arrowRef.current?.remove();
      arrowRef.current = null;
      headRef.current?.remove();
      headRef.current = null;
      return;
    }

    let raf = 0;
    let last = performance.now();
    let dispAlong: number | null = null;
    let dispCoord: LngLat | null = null;
    let dispHeading: number | null = null;
    let camZoom = map.getZoom();
    let camPitch = map.getPitch();
    let lastGradient = 0;
    let lastFrac = -1;
    let padKey = "";
    let routeRef: RouteResult | null = null;
    let line: LngLat[] = [];
    let acc: number[] = [];
    let total = 0;

    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      const n = navRef.current;
      const a = n?.anchor;
      if (!n || !a || !n.tracker) return;

      if (n.route !== routeRef) {
        routeRef = n.route;
        line = n.route.geometry.coordinates;
        acc = n.tracker.acc;
        total = n.tracker.total;
        dispAlong = null;
      }

      // 1. Positie: tussen fixes vooruit rekenen langs de route, zacht bijsturen.
      const onRoute = a.offRoute < 30;
      let pos: LngLat;
      let targetHeading: number;
      if (onRoute) {
        const elapsed = Math.min(now - a.at, a.maxExtrapolate);
        const predicted = Math.min(total, a.along + (a.speed * elapsed) / 1000);
        if (dispAlong == null || Math.abs(predicted - dispAlong) > 150) dispAlong = predicted;
        else dispAlong += (predicted - dispAlong) * (1 - Math.exp(-dt * 5));
        pos = atDistance(line, acc, dispAlong).point;
        const ahead = atDistance(line, acc, Math.min(total, dispAlong + 25)).point;
        targetHeading = haversine(pos, ahead) > 2 ? bearing(pos, ahead) : a.heading;
        dispCoord = pos;
      } else {
        if (!dispCoord) dispCoord = a.coord;
        const k = 1 - Math.exp(-dt * 6);
        dispCoord = [dispCoord[0] + (a.coord[0] - dispCoord[0]) * k, dispCoord[1] + (a.coord[1] - dispCoord[1]) * k];
        pos = dispCoord;
        targetHeading = a.heading;
        dispAlong = null;
      }
      dispHeading = dispHeading == null ? targetHeading : dispHeading + angleDiff(dispHeading, targetHeading) * (1 - Math.exp(-dt * 4));

      if (!arrowRef.current) {
        arrowRef.current = new maplibregl.Marker({
          element: el("drop-shadow-[0_3px_6px_rgba(0,0,0,0.35)]", ARROW_SVG),
          rotationAlignment: "map",
          pitchAlignment: "map",
        })
          .setLngLat(pos)
          .addTo(map);
      }
      arrowRef.current.setLngLat(pos).setRotation(dispHeading);

      // 2. "Al gereden" stuk grijs (niet elke frame: de gradient is relatief duur).
      if (dispAlong != null && total > 0 && now - lastGradient > 150 && styleLoaded.current && map.getLayer("worst-line")) {
        const frac = Math.min(0.999, Math.max(0, dispAlong / total));
        if (Math.abs(frac - lastFrac) > 0.0005) {
          map.setPaintProperty(
            "worst-line",
            "line-gradient",
            ["step", ["line-progress"], TRAVELED, frac, ACCENT] as maplibregl.ExpressionSpecification,
          );
          lastFrac = frac;
        }
        lastGradient = now;
      }

      // 3. Camera: volgen, meedraaien, kantelen; zoom op snelheid en afstand tot de afslag.
      if (n.following) {
        const h = map.getContainer().clientHeight;
        const visible = Math.max(200, h - n.insets.top - n.insets.bottom);
        const pad = {
          top: Math.round(n.insets.top + visible * 0.42),
          bottom: Math.round(n.insets.bottom + 10),
          left: 0,
          right: 0,
        };
        const key = `${pad.top}:${pad.bottom}`;
        if (key !== padKey) {
          map.setPadding(pad);
          padKey = key;
        }
        const kmh = n.speedKmh ?? 30;
        let z = kmh > 95 ? 15.3 : kmh > 65 ? 15.9 : kmh > 35 ? 16.5 : 17;
        if (n.next >= 0 && n.distToNext < 220) z = Math.min(17.6, z + 0.6);
        camZoom += (z - camZoom) * (1 - Math.exp(-dt * 1.2));
        camPitch += (52 - camPitch) * (1 - Math.exp(-dt * 2));
        map.jumpTo({ center: pos, bearing: dispHeading, zoom: camZoom, pitch: camPitch });
      } else {
        padKey = "";
        camZoom = map.getZoom();
        camPitch = map.getPitch();
      }
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      map.setPadding({ top: 0, bottom: 0, left: 0, right: 0 });
    };
  }, [navActive]);

  // Afslagpijl op de kaart bij de volgende manoeuvre.
  const navNext = nav?.next ?? -1;
  const navTracker = nav?.tracker ?? null;
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const src = map.getSource("maneuver") as GeoJSONSource | undefined;
    headRef.current?.remove();
    headRef.current = null;
    if (!navTracker || navNext < 0) {
      src?.setData(EMPTY);
      return;
    }
    const step = navTracker.route.steps[navNext];
    if (!step || step.type === "arrive" || step.type === "depart") {
      src?.setData(EMPTY);
      return;
    }
    const pts = maneuverArrow(navTracker, navNext);
    if (!pts) return;
    src?.setData({ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: pts } });
    const endPt = pts[pts.length - 1];
    const prevPt = pts[Math.max(0, pts.length - 3)];
    headRef.current = new maplibregl.Marker({
      element: el("", HEAD_SVG),
      rotationAlignment: "map",
      pitchAlignment: "map",
    })
      .setLngLat(endPt)
      .setRotation(bearing(prevPt, endPt))
      .addTo(map);
  }, [navNext, navTracker]);

  // Overzicht tijdens navigeren: hele resterende route in beeld.
  const overviewKey = nav?.overviewKey ?? 0;
  useEffect(() => {
    const map = mapRef.current;
    const n = navRef.current;
    if (!map || !n || !overviewKey || !n.tracker) return;
    const fromAlong = n.anchor?.along ?? 0;
    const line = n.route.geometry.coordinates;
    const pts = line.filter((_, i) => n.tracker!.acc[i] >= fromAlong);
    if (n.anchor) pts.unshift(n.anchor.coord);
    if (pts.length < 2) return;
    map.setPadding({ top: 0, bottom: 0, left: 0, right: 0 });
    map.fitBounds(bounds(pts) as LngLatBoundsLike, { padding: safePadding(), duration: dur(700), bearing: 0, pitch: 0, maxZoom: 16 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [overviewKey]);

  /* ---------------------------------------------------------------- Markers */
  const navStops = nav?.stops;
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    markersRef.current.forEach((m) => m.remove());
    markersRef.current = [];
    const add = (node: HTMLElement, at: LngLat, opts: maplibregl.MarkerOptions = {}) => {
      const m = new maplibregl.Marker({ element: node, ...opts }).setLngLat(at).addTo(map);
      markersRef.current.push(m);
      return m;
    };

    const inNav = !!navStops;
    const stops = navStops ?? plan?.stops ?? [];

    if (userLocation && !inNav) {
      add(
        el(
          "relative h-4 w-4 rounded-full bg-sky-500 ring-[3px] ring-white shadow-md dark:ring-ink-900",
          '<span class="absolute -inset-3 rounded-full bg-sky-500/15"></span>',
        ),
        userLocation,
      );
    }

    if (plan && !inNav) {
      // Badge met de vertraging, zo ver mogelijk van de pins.
      const avoid = [...plan.stops.map((s) => s.coord), plan.start.coord, plan.end.coord];
      const mid = [0.5, 0.4, 0.6, 0.3, 0.7]
        .map((t) => along(plan.worst.geometry.coordinates, t).point)
        .map((pt) => ({ pt, d: Math.min(...avoid.map((a) => haversine(a, pt))) }))
        .sort((a, b) => b.d - a.d)[0].pt;
      add(
        el(
          "pop-in pointer-events-none whitespace-nowrap rounded-full bg-ink-900 px-2.5 py-1 text-xs font-semibold text-white shadow-lg tnum dark:bg-white dark:text-ink-900",
          labels.delta,
        ),
        mid,
        { anchor: "bottom", offset: [0, -10] },
      );
      add(
        el(
          "pointer-events-none whitespace-nowrap rounded-full bg-white/90 px-2 py-0.5 text-[11px] font-medium text-ink-600 shadow tnum backdrop-blur dark:bg-ink-800/90 dark:text-ink-300",
          labels.fastest,
        ),
        // Weg van de vertragingsbadge en de pins, zodat niets overlapt.
        [0.5, 0.35, 0.65, 0.25, 0.75]
          .map((t) => along(plan.fastest.geometry.coordinates, t).point)
          .map((pt) => ({ pt, d: Math.min(...[...avoid, mid].map((a) => haversine(a, pt))) }))
          .sort((a, b) => b.d - a.d)[0].pt,
        { anchor: "top", offset: [0, 8] },
      );
    }

    let visibleNo = 0;
    stops.forEach((s, i) => {
      const no = s.hidden ? 0 : ++visibleNo;
      const selected = s.id === selectedId && !inNav;
      if (s.ferryEnd) add(el("h-3 w-3 rounded-full bg-accent ring-2 ring-white shadow dark:ring-ink-900"), s.ferryEnd);
      const base = "pop-in grid h-8 w-8 cursor-pointer place-items-center rounded-full text-sm font-semibold tnum shadow-lg transition-transform";
      const look = selected
        ? "scale-115 bg-ink-900 text-white ring-[3px] ring-accent dark:bg-white dark:text-ink-900"
        : s.hidden
          ? "bg-ink-700 text-white ring-[3px] ring-white dark:bg-ink-200 dark:text-ink-900 dark:ring-ink-900"
          : "bg-accent text-white ring-[3px] ring-white dark:ring-ink-900";
      const pin = el(`${base} ${look}`, s.hidden ? "?" : String(no));
      (pin.firstElementChild as HTMLElement).style.animationDelay = `${120 + i * 90}ms`;
      pin.setAttribute("role", "button");
      pin.setAttribute("aria-label", s.hidden ? "?" : `${no}: ${s.name}`);
      pin.addEventListener("click", (e) => {
        e.stopPropagation();
        if (!inNav) onSelectStop(s.id);
      });
      add(pin, s.coord);
      if (s.kind === "ferry" && !inNav) {
        add(
          el(
            "pointer-events-none rounded-full bg-white px-2 py-0.5 text-[11px] font-semibold text-ink-800 shadow-md dark:bg-ink-800 dark:text-ink-100",
            labels.ferry,
          ),
          s.coord,
          { anchor: "bottom", offset: [0, -22] },
        );
      }
    });

    if (start && !inNav) {
      add(el("h-4 w-4 rounded-full bg-white ring-4 ring-ink-800 shadow-md dark:ring-ink-200 dark:bg-ink-900"), start);
    }
    if (end) {
      add(
        el(
          "grid h-7 w-7 place-items-center rounded-lg bg-ink-900 shadow-lg ring-[3px] ring-white dark:bg-white dark:ring-ink-900",
          '<span class="h-2 w-2 rounded-sm bg-white dark:bg-ink-900"></span>',
        ),
        end,
      );
    }
  }, [plan, start, end, userLocation, selectedId, onSelectStop, navStops, labels.delta, labels.fastest, labels.ferry]);

  return <div ref={containerRef} className="absolute inset-0 h-full w-full" aria-label="Map" />;
});

export default MapView;
