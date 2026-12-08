"use client";

import maplibregl, { type Map as MLMap, type Marker, type GeoJSONSource, type LngLatBoundsLike } from "maplibre-gl";
import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef } from "react";
import { along, angleDiff, atDistance, bearing, bounds, haversine } from "@/lib/geo";
import { maneuverArrow, type RouteTracker } from "@/lib/navigation";
import type { NavAnchor } from "@/hooks/useNavigation";
import { loadExplored, onExploredChange } from "@/lib/explore";
import { buildStyle, FALLBACK_STYLES, routeColors, type MapTheme } from "@/lib/mapstyle";
import { hasPattern, renderPattern } from "@/lib/patterns";
import type { LngLat, Plan, RouteResult, Stop, TrafficEvent, TrafficKind } from "@/lib/types";
import { vehicleSvg, type VehicleId } from "@/lib/vehicles";

type Theme = "light" | "dark";

const EMPTY: GeoJSON.FeatureCollection = { type: "FeatureCollection", features: [] };
const solid = (c: string) => ["interpolate", ["linear"], ["line-progress"], 0, c, 1, c] as maplibregl.ExpressionSpecification;

/** Eerst onze eigen stijl op OpenFreeMap; hapert die, dan de gewone CARTO-kaart (zonder thema). */
function styleFor(mapTheme: MapTheme, theme: Theme, idx: number) {
  return idx === 0 ? buildStyle(mapTheme, theme === "dark") : FALLBACK_STYLES[theme];
}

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
  /** Ververste verkeersmeldingen tijdens het rijden. */
  traffic?: TrafficEvent[] | null;
  /** Ophogen = toon het hele resterende stuk route. */
  overviewKey: number;
  /** Ruimte voor de navigatiekaart (boven) en balk (onder). */
  insets: { top: number; bottom: number };
}

interface Props {
  theme: Theme;
  mapTheme: MapTheme;
  vehicle: VehicleId;
  plan: Plan | null;
  start?: LngLat;
  end?: LngLat;
  userLocation?: LngLat;
  selectedId: string | null;
  onSelectStop: (id: string) => void;
  /** Ruimte die de zoekpil (boven) en bottom sheet (onder) innemen. */
  padding: { top: number; bottom: number };
  labels: {
    delta: string;
    fastest: string;
    ferry: string;
    kinds: Record<Stop["kind"], string>;
    traffic: Record<TrafficKind, string>;
    /** Labeltjes bij de belangrijkste files ("File +12 min"). */
    jams: { coord: LngLat; text: string }[];
  };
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


const HEAD_SVG = `<svg width="30" height="30" viewBox="0 0 30 30" aria-hidden="true">
  <path d="M15 3 L27 25 L15 19 L3 25 Z" fill="#ffffff" stroke="#181714" stroke-width="2.5" stroke-linejoin="round"/>
</svg>`;

const MapView = forwardRef<MapHandle, Props>(function MapView(
  { theme, mapTheme, vehicle, plan, start, end, userLocation, selectedId, onSelectStop, padding, labels, nav, onUserPan },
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
  const mapThemeRef = useRef(mapTheme);
  const vehicleRef = useRef(vehicle);
  mapThemeRef.current = mapTheme;
  vehicleRef.current = vehicle;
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

  /** Verkeersmeldingen: tijdens het rijden de verse, anders die van het plan. */
  const syncTraffic = useCallback(() => {
    const map = mapRef.current;
    const src = map?.getSource("traffic") as GeoJSONSource | undefined;
    if (!src) return;
    const events = navRef.current?.traffic ?? planRef.current?.traffic?.events ?? [];
    src.setData({
      type: "FeatureCollection",
      features: events.map((e) => ({
        type: "Feature" as const,
        properties: { kind: e.kind },
        geometry: e.line && e.line.length >= 2 ? { type: "LineString" as const, coordinates: e.line } : { type: "Point" as const, coordinates: e.point },
      })),
    });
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
      (map.getSource("scenic") as GeoJSONSource | undefined)?.setData(EMPTY);
      worst?.setData({ type: "Feature", properties: {}, geometry: n.route.geometry });
      syncTraffic();
      if (map.getLayer("dsr-buildings")) map.setLayoutProperty("dsr-buildings", "visibility", "visible");
      return;
    }
    const rc = routeColors(mapThemeRef.current, themeRef.current === "dark");
    fastest?.setData(p && p.difficulty !== "normal" ? { type: "Feature", properties: {}, geometry: p.fastest.geometry } : EMPTY);
    worst?.setData(p ? { type: "Feature", properties: {}, geometry: p.worst.geometry } : EMPTY);
    syncTraffic();
    // Mooie stukken (langs water en groen) krijgen een groene gloed onder de route.
    (map.getSource("scenic") as GeoJSONSource | undefined)?.setData(
      p && p.scenic?.length ? { type: "Feature", properties: {}, geometry: { type: "MultiLineString", coordinates: p.scenic } } : EMPTY,
    );
    (map.getSource("maneuver") as GeoJSONSource | undefined)?.setData(EMPTY);
    if (map.getLayer("worst-line")) map.setPaintProperty("worst-line", "line-gradient", solid(rc.line));
    // 3D-gebouwen: altijd in Legoland (blokjes!), anders alleen tijdens navigeren.
    if (map.getLayer("dsr-buildings")) {
      map.setLayoutProperty("dsr-buildings", "visibility", mapThemeRef.current === "lego" ? "visible" : "none");
    }
  }, []);

  const addLayers = useCallback(() => {
    const map = mapRef.current;
    if (!map) return;
    const dark = themeRef.current === "dark";
    const rc = routeColors(mapThemeRef.current, dark);
    const style = map.getStyle();
    const beforeId = style.layers?.find((l) => l.type === "symbol")?.id;

    if (!map.getSource("fastest")) map.addSource("fastest", { type: "geojson", data: EMPTY });
    // lineMetrics: nodig voor het grijze "al gereden" stuk via line-gradient.
    if (!map.getSource("worst")) map.addSource("worst", { type: "geojson", data: EMPTY, lineMetrics: true });
    if (!map.getSource("maneuver")) map.addSource("maneuver", { type: "geojson", data: EMPTY });
    if (!map.getSource("scenic")) map.addSource("scenic", { type: "geojson", data: EMPTY });
    if (!map.getSource("traffic")) map.addSource("traffic", { type: "geojson", data: EMPTY });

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
            "fill-extrusion-color": dark ? "#2b2924" : "#e3dccd",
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
        paint: { "line-color": rc.fastestCase, "line-width": w(5, 11), "line-opacity": 0.9 },
      },
      beforeId,
    );
    map.addLayer(
      {
        id: "fastest-line",
        type: "line",
        source: "fastest",
        layout: round,
        paint: { "line-color": rc.fastest, "line-width": w(3, 7) },
      },
      beforeId,
    );
    if (rc.glow) {
      // Gloed onder de route (Zombie, Space).
      map.addLayer(
        {
          id: "worst-glow",
          type: "line",
          source: "worst",
          layout: round,
          paint: { "line-color": rc.glow, "line-width": w(16, 34), "line-blur": w(8, 18), "line-opacity": 0.55 },
        },
        beforeId,
      );
    }
    map.addLayer(
      {
        id: "scenic-glow",
        type: "line",
        source: "scenic",
        layout: round,
        paint: { "line-color": dark ? "#4fd08a" : "#2fa866", "line-width": w(14, 28), "line-blur": w(3, 6), "line-opacity": 0.45 },
      },
      beforeId,
    );
    map.addLayer(
      {
        id: "worst-casing",
        type: "line",
        source: "worst",
        layout: round,
        paint: { "line-color": rc.casing, "line-width": w(8, 17) },
      },
      beforeId,
    );
    map.addLayer(
      {
        id: "worst-line",
        type: "line",
        source: "worst",
        layout: round,
        paint: { "line-gradient": solid(rc.line), "line-width": w(4.5, 9.5) },
      },
      beforeId,
    );
    if (rc.stripe) {
      // Zuurstokstrepen in Snoepland.
      map.addLayer(
        {
          id: "worst-stripe",
          type: "line",
          source: "worst",
          layout: { "line-join": "round" },
          paint: { "line-color": rc.stripe, "line-width": w(4.5, 9.5), "line-dasharray": [1, 1.4] },
        },
        beforeId,
      );
    }
    // Actuele files en afsluitingen (NDW), boven de routes.
    const trafficColor = [
      "match",
      ["get", "kind"],
      "jam", "#d4261c",
      "accident", "#d4261c",
      "closure", "#7d0f0a",
      "slow", "#f08a24",
      "#e8a33a",
    ] as never;
    map.addLayer(
      {
        id: "traffic-casing",
        type: "line",
        source: "traffic",
        filter: ["==", ["geometry-type"], "LineString"],
        layout: round,
        paint: { "line-color": dark ? "#181714" : "#ffffff", "line-width": w(4, 9), "line-opacity": 0.9 },
      },
      beforeId,
    );
    map.addLayer(
      {
        id: "traffic-line",
        type: "line",
        source: "traffic",
        filter: ["==", ["geometry-type"], "LineString"],
        layout: round,
        paint: { "line-color": trafficColor, "line-width": w(2.2, 5.5) },
      },
      beforeId,
    );
    map.addLayer(
      {
        id: "traffic-point",
        type: "circle",
        source: "traffic",
        filter: ["==", ["geometry-type"], "Point"],
        paint: {
          "circle-color": trafficColor,
          "circle-radius": ["interpolate", ["linear"], ["zoom"], 8, 3.5, 15, 7] as never,
          "circle-stroke-color": "#ffffff",
          "circle-stroke-width": 2,
        },
      },
      beforeId,
    );
    // Afslagpijl: witte lijn met donkere rand, boven de route.
    map.addLayer({
      id: "maneuver-casing",
      type: "line",
      source: "maneuver",
      layout: round,
      paint: { "line-color": "#181714", "line-width": ["interpolate", ["linear"], ["zoom"], 14, 8, 18, 18] },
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

  // Ververste verkeersmeldingen tijdens het rijden.
  const navTraffic = nav?.traffic;
  useEffect(() => {
    if (styleLoaded.current) syncTraffic();
  }, [navTraffic, syncTraffic]);

  const applyStyle = useCallback((t: Theme, idx: number) => {
    const map = mapRef.current;
    if (!map) return;
    styleIdx.current = idx;
    styleLoaded.current = false;
    tileErrors.current = [];
    map.setStyle(styleFor(mapThemeRef.current, t, idx), { diff: false });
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
      style: styleFor(mapThemeRef.current, themeRef.current, 0),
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

    // Patronen (noppen, hagelslag, sterren) pas tekenen als de stijl erom vraagt.
    map.on("styleimagemissing", (e: { id: string }) => {
      if (!hasPattern(e.id) || map.hasImage(e.id)) return;
      const img = renderPattern(e.id);
      if (img) map.addImage(e.id, img, { pixelRatio: 2 });
    });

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
  }, [theme, mapTheme, applyStyle]);

  // Ander voertuig: de animatielus maakt de marker opnieuw aan.
  useEffect(() => {
    arrowRef.current?.remove();
    arrowRef.current = null;
  }, [vehicle]);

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
          element: el("drop-shadow-[0_3px_6px_rgba(0,0,0,0.35)]", vehicleSvg(vehicleRef.current, 60)),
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
          const rc = routeColors(mapThemeRef.current, themeRef.current === "dark");
          map.setPaintProperty(
            "worst-line",
            "line-gradient",
            ["step", ["line-progress"], rc.traveled, frac, rc.line] as maplibregl.ExpressionSpecification,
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

    // Je eigen voertuig op je locatie (buiten de navigatie, noorden boven).
    if (userLocation && !inNav) {
      add(el("drop-shadow-[0_2px_4px_rgba(0,0,0,0.3)]", vehicleSvg(vehicle, 44)), userLocation);
    }

    if (plan && !inNav) {
      // Onderweg: kleine stipjes langs de route.
      for (const sight of plan.sights) {
        // Mooie plekken (uitzicht, water, natuur) iets groter en in kleur.
        const pretty = ["view", "water", "nature", "scenic", "ferry"].includes(sight.kind);
        const dot = el(
          pretty
            ? `h-4 w-4 rounded-full ring-[2.5px] ring-ink-900 shadow ${sight.kind === "water" || sight.kind === "ferry" ? "bg-sky-400" : sight.kind === "view" ? "bg-accent" : "bg-emerald-400"}`
            : "h-3 w-3 rounded-full bg-white ring-[2.5px] ring-ink-900 shadow dark:bg-ink-200",
        );
        dot.title = sight.name;
        add(dot, sight.coord);
      }
    }

    if (plan && !inNav) {
      // Labeltjes bij de grootste files.
      for (const j of labels.jams) {
        add(
          el("pointer-events-none whitespace-nowrap rounded-md bg-danger px-1.5 py-0.5 text-[11px] font-bold text-white shadow-md tnum", j.text),
          j.coord,
          { anchor: "bottom", offset: [0, -6] },
        );
      }
    }

    if (plan && !inNav && plan.difficulty !== "normal") {
      // Badge met de vertraging, zo ver mogelijk van de pins.
      const avoid = [...plan.stops.map((s) => s.coord), plan.start.coord, plan.end.coord, ...labels.jams.map((j) => j.coord)];
      const mid = [0.5, 0.4, 0.6, 0.3, 0.7]
        .map((t) => along(plan.worst.geometry.coordinates, t).point)
        .map((pt) => ({ pt, d: Math.min(...avoid.map((a) => haversine(a, pt))) }))
        .sort((a, b) => b.d - a.d)[0].pt;
      add(
        el(
          "pop-in pointer-events-none whitespace-nowrap rounded-md bg-ink-900 px-2 py-1 text-xs font-bold text-accent shadow-lg tnum",
          labels.delta,
        ),
        mid,
        { anchor: "bottom", offset: [0, -10] },
      );
      if (labels.fastest) {
        add(
          el(
            "pointer-events-none whitespace-nowrap rounded-md bg-ink-50/95 px-2 py-0.5 text-[11px] font-semibold text-ink-600 shadow ring-1 ring-ink-300 tnum dark:bg-ink-800/95 dark:text-ink-300 dark:ring-ink-600",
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
    }

    // Tussenstops als ruitvormig verkeersbordje: geel met zwarte rand.
    let visibleNo = 0;
    stops.forEach((s, i) => {
      const no = s.hidden ? 0 : ++visibleNo;
      const selected = s.id === selectedId && !inNav;
      if (s.ferryEnd) add(el("h-3 w-3 rounded-full bg-accent ring-2 ring-ink-900 shadow"), s.ferryEnd);
      const sign = s.hidden
        ? "bg-ink-900 ring-accent text-accent"
        : selected
          ? "bg-ink-900 ring-accent text-accent"
          : "bg-accent ring-ink-900 text-ink-900";
      const pin = el(
        `pop-in cursor-pointer ${selected ? "scale-125" : ""} transition-transform`,
        `<div class="grid h-7 w-7 rotate-45 place-items-center rounded-[7px] ring-[2.5px] shadow-[0_3px_8px_rgba(0,0,0,0.35)] ${sign}">` +
          `<span class="-rotate-45 text-[13px] font-extrabold leading-none tnum">${s.hidden ? "?" : no}</span></div>`,
      );
      (pin.firstElementChild as HTMLElement).style.animationDelay = `${120 + i * 90}ms`;
      pin.setAttribute("role", "button");
      pin.setAttribute("aria-label", s.hidden ? "?" : `${no}: ${s.name}`);
      pin.addEventListener("click", (e) => {
        e.stopPropagation();
        if (!inNav) onSelectStop(s.id);
      });
      add(pin, s.coord);
      // Labeltje onder elke stop: meteen zien wat je daar tegenkomt.
      if (!inNav && !s.hidden) {
        add(
          el(
            "pointer-events-none whitespace-nowrap rounded-md bg-ink-900/90 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-accent shadow-md",
            labels.kinds[s.kind],
          ),
          s.coord,
          { anchor: "top", offset: [0, 20] },
        );
      }
    });

    if (start && !inNav) {
      add(el("h-4 w-4 rounded-full bg-white ring-4 ring-ink-900 shadow-md"), start);
    }
    if (end) {
      // Finishvlag: zwart-wit geblokt.
      add(
        el(
          "h-7 w-7 overflow-hidden rounded-md shadow-lg ring-[3px] ring-ink-900",
          '<span style="display:block;width:100%;height:100%;background:repeating-conic-gradient(#181714 0 25%,#ffffff 0 50%) 0 0/9px 9px"></span>',
        ),
        end,
      );
    }
  }, [plan, start, end, userLocation, selectedId, onSelectStop, navStops, vehicle, labels]);

  /* ------------------------------------------------- Explore: de mist */
  useEffect(() => {
    const map = mapRef.current;
    if (!map || mapTheme !== "explore") return;
    const canvas = document.createElement("canvas");
    canvas.style.cssText = "position:absolute;left:0;top:0;pointer-events:none";
    const host = map.getCanvasContainer();
    host.insertBefore(canvas, map.getCanvas().nextSibling);
    const ctx = canvas.getContext("2d")!;
    const dark = theme === "dark";
    const fog = dark ? "rgba(24,23,20,0.97)" : "rgba(233,227,214,0.97)";
    const hatch = dark ? "rgba(255,255,255,0.035)" : "rgba(60,50,30,0.06)";
    let last = 0;
    let pending = 0;

    const draw = () => {
      const now = performance.now();
      // Maximaal ~20× per seconde; tijdens bewegen is dat ruim genoeg.
      if (now - last < 50) {
        if (!pending) pending = window.setTimeout(() => ((pending = 0), draw()), 55);
        return;
      }
      last = now;
      const dpr = window.devicePixelRatio || 1;
      // De canvas-container zelf heeft geen hoogte; de kaart wel.
      const w = map.getContainer().clientWidth;
      const h = map.getContainer().clientHeight;
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
        canvas.style.width = `${w}px`;
        canvas.style.height = `${h}px`;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.globalCompositeOperation = "source-over";
      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = fog;
      ctx.fillRect(0, 0, w, h);
      // Lichte arcering: "hier ben je nog nooit geweest".
      ctx.strokeStyle = hatch;
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let x = -h; x < w; x += 14) {
        ctx.moveTo(x, 0);
        ctx.lineTo(x + h, h);
      }
      ctx.stroke();

      // Gereden stukken wegpoetsen, met een zachte rand.
      const center = map.getCenter();
      const mpp = (40075016.686 * Math.cos((center.lat * Math.PI) / 180)) / (512 * 2 ** map.getZoom());
      const r = Math.max(9, Math.min(420, 220 / mpp));
      const b = map.getBounds();
      const pad = (b.getNorth() - b.getSouth()) * 0.5;
      const tracks = [...loadExplored().tracks];
      const live = navRef.current?.anchor?.coord;
      if (live) tracks.push([live]);
      ctx.globalCompositeOperation = "destination-out";
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      for (const [mult, alpha] of [
        [2.8, 0.25],
        [2.4, 0.55],
        [2, 1],
      ] as const) {
        ctx.strokeStyle = `rgba(0,0,0,${alpha})`;
        ctx.fillStyle = `rgba(0,0,0,${alpha})`;
        ctx.lineWidth = r * mult;
        for (const t of tracks) {
          // Snel overslaan wat buiten beeld ligt.
          if (!t.some(([lng, lat]) => lat > b.getSouth() - pad && lat < b.getNorth() + pad && lng > b.getWest() - pad * 2 && lng < b.getEast() + pad * 2)) continue;
          if (t.length === 1) {
            const q = map.project(t[0]);
            ctx.beginPath();
            ctx.arc(q.x, q.y, (r * mult) / 2, 0, Math.PI * 2);
            ctx.fill();
            continue;
          }
          ctx.beginPath();
          let lx = Infinity;
          let ly = Infinity;
          t.forEach((c, i) => {
            const q = map.project(c);
            if (i > 0 && Math.abs(q.x - lx) + Math.abs(q.y - ly) < 3 && i < t.length - 1) return;
            if (i === 0) ctx.moveTo(q.x, q.y);
            else ctx.lineTo(q.x, q.y);
            lx = q.x;
            ly = q.y;
          });
          ctx.stroke();
        }
      }

      // De geplande route blijft zichtbaar als stippellijn door de mist.
      ctx.globalCompositeOperation = "source-over";
      const route = navRef.current?.route ?? planRef.current?.worst;
      if (route) {
        const line = route.geometry.coordinates;
        const step = Math.max(1, Math.floor(line.length / 800));
        ctx.setLineDash([2, 9]);
        ctx.lineWidth = 4;
        ctx.strokeStyle = dark ? "rgba(255,200,0,0.85)" : "rgba(24,23,20,0.75)";
        ctx.beginPath();
        for (let i = 0; i < line.length; i += step) {
          const q = map.project(line[i]);
          if (i === 0) ctx.moveTo(q.x, q.y);
          else ctx.lineTo(q.x, q.y);
        }
        ctx.stroke();
        ctx.setLineDash([]);
      }
    };

    map.on("render", draw);
    map.on("resize", draw);
    const off = onExploredChange(draw);
    draw();
    return () => {
      map.off("render", draw);
      map.off("resize", draw);
      off();
      if (pending) clearTimeout(pending);
      canvas.remove();
    };
  }, [mapTheme, theme]);

  return (
    <div className="absolute inset-0 h-full w-full">
      <div ref={containerRef} className="absolute inset-0 h-full w-full" aria-label="Map" />
      {/* Sfeerlagen per thema; klikken gaan er dwars doorheen. */}
      {mapTheme === "zombie" && (
        <div
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              "radial-gradient(ellipse at 50% 55%, transparent 45%, rgba(18,30,10,0.55) 100%), linear-gradient(rgba(80,120,40,0.08), rgba(80,120,40,0.08))",
          }}
        />
      )}
      {mapTheme === "space" && (
        <div
          className="pointer-events-none absolute inset-0"
          style={{ background: "radial-gradient(ellipse at 50% 50%, transparent 55%, rgba(4,6,20,0.6) 100%)" }}
        />
      )}
    </div>
  );
});

export default MapView;
