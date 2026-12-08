"use client";

import maplibregl, { type Map as MLMap, type Marker, type GeoJSONSource, type LngLatBoundsLike } from "maplibre-gl";
import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef } from "react";
import { along, bounds, haversine } from "@/lib/geo";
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

const EMPTY: GeoJSON.FeatureCollection = { type: "FeatureCollection", features: [] };

export interface MapHandle {
  fitRoute: () => void;
  flyTo: (c: LngLat, zoom?: number) => void;
}

export interface NavView {
  route: RouteResult;
  stops: Stop[];
  position: LngLat | null;
  heading: number;
  speedKmh: number | null;
  following: boolean;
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

const ARROW_SVG = `<svg width="46" height="46" viewBox="0 0 46 46" aria-hidden="true">
  <circle cx="23" cy="23" r="21" fill="rgba(242,84,45,0.16)"/>
  <path d="M23 7 L35 36 L23 29.5 L11 36 Z" fill="#f2542d" stroke="#ffffff" stroke-width="3" stroke-linejoin="round"/>
</svg>`;

const MapView = forwardRef<MapHandle, Props>(function MapView(
  { theme, plan, start, end, userLocation, selectedId, onSelectStop, padding, labels, nav, onUserPan },
  ref,
) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MLMap | null>(null);
  const markersRef = useRef<Marker[]>([]);
  const arrowRef = useRef<Marker | null>(null);
  const styleIdx = useRef(0);
  const styleLoaded = useRef(false);
  const tileErrors = useRef<number[]>([]);
  const styleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastCam = useRef(0);

  // Laatste waarden in refs, zodat style.load (na thema-wissel of fallback) alles opnieuw kan tekenen.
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

  const navRouteKey = nav?.route ?? null;

  const safePadding = useCallback(() => {
    const map = mapRef.current;
    const h = map?.getContainer().clientHeight ?? 800;
    const w = map?.getContainer().clientWidth ?? 400;
    let top = paddingRef.current.top + 24;
    let bottom = paddingRef.current.bottom + 24;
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
      return;
    }
    fastest?.setData(p ? { type: "Feature", properties: {}, geometry: p.fastest.geometry } : EMPTY);
    worst?.setData(p ? { type: "Feature", properties: {}, geometry: p.worst.geometry } : EMPTY);
  }, []);

  const addLayers = useCallback(() => {
    const map = mapRef.current;
    if (!map) return;
    const dark = themeRef.current === "dark";
    const beforeId = map.getStyle().layers?.find((l) => l.type === "symbol")?.id;

    if (!map.getSource("fastest")) map.addSource("fastest", { type: "geojson", data: EMPTY });
    if (!map.getSource("worst")) map.addSource("worst", { type: "geojson", data: EMPTY });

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
        paint: { "line-color": "#f2542d", "line-width": w(4.5, 9.5) },
      },
      beforeId,
    );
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
    const p = planRef.current;
    const pts: LngLat[] = p
      ? [...p.worst.geometry.coordinates, ...p.fastest.geometry.coordinates]
      : ([start, end].filter(Boolean) as LngLat[]);
    if (!pts.length) {
      if (userLocation) map.flyTo({ center: userLocation, zoom: 13, offset: centerOffset(), duration: dur(800) });
      return;
    }
    if (pts.length === 1) {
      map.flyTo({ center: pts[0], zoom: 13, offset: centerOffset(), duration: dur(800) });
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

  // Navigatieroute (verandert bij herberekenen).
  const wasNav = useRef(false);
  useEffect(() => {
    syncData();
    if (!navRouteKey && wasNav.current) {
      // Terug naar overzicht: plat en noord-boven.
      wasNav.current = false;
      fitRoute();
    }
    if (navRouteKey) wasNav.current = true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [navRouteKey]);

  // Start/eind zonder plan: alvast inzoomen.
  useEffect(() => {
    if (!plan && (start || end)) fitRoute();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [start?.[0], start?.[1], end?.[0], end?.[1]]);

  /* --------------------------------------------- Navigatie: pijl + camera */
  const navPos = nav?.position;
  const navHeading = nav?.heading ?? 0;
  const following = nav?.following ?? false;
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (!nav || !navPos) {
      arrowRef.current?.remove();
      arrowRef.current = null;
      return;
    }
    if (!arrowRef.current) {
      arrowRef.current = new maplibregl.Marker({
        element: el("drop-shadow-[0_3px_6px_rgba(0,0,0,0.35)]", ARROW_SVG),
        rotationAlignment: "map",
        pitchAlignment: "map",
      })
        .setLngLat(navPos)
        .addTo(map);
    }
    arrowRef.current.setLngLat(navPos).setRotation(navHeading);

    if (following) {
      const now = performance.now();
      const gap = Math.min(1000, Math.max(150, now - lastCam.current));
      lastCam.current = now;
      const kmh = nav.speedKmh ?? 40;
      const zoom = kmh > 90 ? 15.2 : kmh > 60 ? 15.9 : kmh > 30 ? 16.6 : 17.2;
      const h = map.getContainer().clientHeight;
      // Pijl iets onder het midden, tussen navigatiekaart en balk.
      const visibleMid = (nav.insets.top + (h - nav.insets.bottom)) / 2;
      const offsetY = visibleMid - h / 2 + (h - nav.insets.top - nav.insets.bottom) * 0.22;
      map.easeTo({
        center: navPos,
        bearing: navHeading,
        pitch: 50,
        zoom,
        offset: [0, offsetY],
        duration: dur(gap),
        easing: (t) => t,
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [navPos?.[0], navPos?.[1], navHeading, following, !!nav]);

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
      add(pin, s.coord, inNav ? { pitchAlignment: "viewport", rotationAlignment: "viewport" } : {});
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
