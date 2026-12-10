"use client";

import maplibregl, { type Map as MLMap, type Marker, type GeoJSONSource, type LngLatBoundsLike } from "maplibre-gl";
import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { KIND_ICONS } from "./KindIcon";
import { KIND_COLOR } from "@/lib/kinds";
import { along, angleDiff, atDistance, bearing, bounds, haversine } from "@/lib/geo";
import { maneuverArrow, type RouteTracker } from "@/lib/navigation";
import type { NavAnchor } from "@/hooks/useNavigation";
import { loadExplored, onExploredChange } from "@/lib/explore";
import { ALWAYS_3D, buildStyle, FALLBACK_STYLES, isDriveTheme, metres, routeColors, type MapTheme } from "@/lib/mapstyle";
import { LANE_OFFSET, offsetPoint } from "@/lib/lane";
import type { Messages } from "@/lib/i18n";
import Radar, { type RadarHandle } from "./Radar";
import type { CarId } from "@/lib/cars";
import { hasPattern, patternsInStyle, renderPattern } from "@/lib/patterns";
import { ensurePoiImages, kindOfSubclass, POI_LAYERS, poiLayers } from "@/lib/poiLayer";
import type { LngLat, Plan, RouteResult, RouteStep, Stop, TrafficEvent, TrafficHit, TrafficKind } from "@/lib/types";
import { hitSegments } from "@/lib/traffic";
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
  /** Meldingen die precies op de huidige route liggen. */
  trafficHits?: TrafficHit[];
  /** Ophogen = toon het hele resterende stuk route. */
  overviewKey: number;
  /** Ruimte voor de navigatiekaart (boven) en balk (onder). */
  insets: { top: number; bottom: number; left?: number };
}

interface Props {
  theme: Theme;
  mapTheme: MapTheme;
  vehicle: VehicleId;
  /** Auto in de rij-weergave (Avondstad). */
  car: CarId;
  plan: Plan | null;
  /** Alle gekozen punten (ook tussenstops) voordat er een route is. */
  points: LngLat[];
  start?: LngLat;
  end?: LngLat;
  userLocation?: LngLat;
  selectedId: string | null;
  onSelectStop: (id: string) => void;
  /** Klik op een plek onderweg (stip op de kaart). */
  onSelectSight?: (id: string) => void;
  /** Klik op een plek uit de kaart zelf (café, uitzichtpunt …), ook zonder route. */
  onSelectPoi?: (p: { name: string; kind: Stop["kind"]; coord: LngLat; subclass?: string }) => void;
  /** Ruimte die de zoekpil (boven) en bottom sheet (onder) innemen. */
  padding: { top: number; bottom: number; left?: number };
  labels: {
    /** Reistijd van de route, als label op de lijn. */
    routeTime: string;
    /** Reistijd van de snelste route (leeg = niet tonen). */
    fastest: string;
    kinds: Record<Stop["kind"], string>;
    traffic: Record<TrafficKind, string>;
    /** Labeltjes bij de belangrijkste files ("File +12 min"). */
    jams: { coord: LngLat; text: string }[];
    /** Teksten en afstandsnotatie voor het afslagbord in de rij-weergave. */
    sign: Messages["sign"];
    dist: (m: number) => string;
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
  <path d="M15 3 L27 25 L15 19 L3 25 Z" fill="#ffffff" stroke="#141614" stroke-width="2.5" stroke-linejoin="round"/>
</svg>`;

/** Icoon per soort als SVG-tekst (voor de markers, die geen React zijn). */
const iconCache = new Map<string, string>();
function kindSvg(kind: Stop["kind"], size: number) {
  const key = `${kind}:${size}`;
  let svg = iconCache.get(key);
  if (!svg) {
    const Icon = KIND_ICONS[kind];
    svg = renderToStaticMarkup(<Icon size={size} strokeWidth={2.3} color="#ffffff" aria-hidden />);
    iconCache.set(key, svg);
  }
  return svg;
}

/** Bestemmingspin: rode druppel met witte stip. */
/**
 * Rij-weergave: de 3D-laag tekent bruggen met hoogte. De platte brugstukken op de
 * kaart dan verbergen (anders zie je een tweede weg op het water eronder).
 */
const flatBridgeFilters = new WeakMap<MLMap, Map<string, unknown>>();
function hideFlatBridges(map: MLMap, hide: boolean) {
  const style = map.getStyle();
  if (!style?.layers) return;
  let saved = flatBridgeFilters.get(map);
  if (hide) {
    saved = new Map();
    flatBridgeFilters.set(map, saved);
    for (const l of style.layers) {
      if (l.type !== "line" || !l.id.startsWith("road-")) continue;
      const f = map.getFilter(l.id);
      saved.set(l.id, f);
      map.setFilter(l.id, ["all", f ?? true, ["!=", ["get", "brunnel"], "bridge"]] as maplibregl.FilterSpecification);
    }
  } else if (saved) {
    for (const [id, f] of saved) if (map.getLayer(id)) map.setFilter(id, (f ?? null) as maplibregl.FilterSpecification | null);
    flatBridgeFilters.delete(map);
  }
}

/** Korte tekst voor het zwevende afslagbord ("Links af", "Rotonde: afslag 2"). */
function signLabel(step: RouteStep | null, L: Messages["sign"]): string {
  if (!step) return "";
  if (step.type === "arrive") return L.arrive;
  if (step.type === "roundabout" || step.type === "rotary" || step.type === "roundabout turn") return L.roundabout(step.exit);
  const m = step.modifier ?? "straight";
  if (m === "uturn") return L.uturn;
  if (m.includes("slight")) return m.includes("left") ? L.slightLeft : L.slightRight;
  if (m.includes("left")) return L.left;
  if (m.includes("right")) return L.right;
  return L.straight;
}

/**
 * Blokjes-thema: een marker als 1×1-bouwsteen van bovenaf. Vierkant met afgeronde
 * hoekjes, een donkere onderrand (dikte), en een nop in het midden waar het icoon op staat.
 */
function brickPin(color: string, size: number, inner: string, round = false) {
  const r = round ? "50%" : `${Math.round(size * 0.16)}px`;
  return `<div style="width:${size}px;height:${size}px;border-radius:${r};background:${color};display:grid;place-items:center;
    border:1.5px solid rgba(0,0,0,.45);
    box-shadow:inset 0 -${Math.max(2, Math.round(size * 0.1))}px 0 rgba(0,0,0,.28),inset 0 1.5px 0 rgba(255,255,255,.45),0 3px 0 rgba(0,0,0,.35),0 5px 10px rgba(0,0,0,.25)">
    <div style="width:68%;height:68%;border-radius:50%;display:grid;place-items:center;
      background:radial-gradient(circle at 32% 28%,rgba(255,255,255,.55),rgba(255,255,255,0) 58%),${color};
      box-shadow:0 1.5px 0 rgba(0,0,0,.35),inset 0 -1px 0 rgba(0,0,0,.18)">${inner}</div></div>`;
}

const END_PIN = `<svg width="30" height="38" viewBox="0 0 30 38" aria-hidden="true">
  <path d="M15 37c0 0 13-13.6 13-22.5C28 7 22.2 1.5 15 1.5S2 7 2 14.5C2 23.4 15 37 15 37z" fill="#d93025" stroke="#ffffff" stroke-width="2.5"/>
  <circle cx="15" cy="14.5" r="5" fill="#ffffff"/>
</svg>`;

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

const MapView = forwardRef<MapHandle, Props>(function MapView(
  { theme, mapTheme, vehicle, car, plan, points, start, end, userLocation, selectedId, onSelectStop, onSelectSight, onSelectPoi, padding, labels, nav, onUserPan },
  ref,
) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MLMap | null>(null);
  const markersRef = useRef<Marker[]>([]);
  const arrowRef = useRef<Marker | null>(null);
  const headRef = useRef<Marker | null>(null);
  /** Rij-weergave (Avondstad): de three.js-laag, alleen tijdens navigeren. */
  const driveRef = useRef<ReturnType<typeof import("@/lib/drive3d").createDriveLayer> | null>(null);
  const radarRef = useRef<RadarHandle | null>(null);
  const carRef = useRef(car);
  carRef.current = car;
  // Andere auto gekozen tijdens het rijden: meteen wisselen.
  useEffect(() => driveRef.current?.setCar(car), [car]);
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
  const pointsRef = useRef(points);
  pointsRef.current = points;
  const paddingRef = useRef(padding);
  const navRef = useRef(nav);
  const labelsRef = useRef(labels);
  labelsRef.current = labels;
  const onUserPanRef = useRef(onUserPan);
  const onSelectPoiRef = useRef(onSelectPoi);
  onSelectPoiRef.current = onSelectPoi;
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
    // Liggend: links zit de kolom met panelen.
    const colLeft = n ? (n.insets.left ?? 0) : (paddingRef.current.left ?? 0);
    return { top, bottom, left: side + colLeft, right: side + 52 };
  }, []);

  /** Verkeersmeldingen: tijdens het rijden de verse, anders die van het plan. */
  const syncTraffic = useCallback(() => {
    const map = mapRef.current;
    const src = map?.getSource("traffic") as GeoJSONSource | undefined;
    if (!src) return;
    const n = navRef.current;
    const p = planRef.current;
    // Precies op de route: het stuk route zelf inkleuren.
    const onRoute = n
      ? hitSegments(n.route, n.trafficHits ?? [])
      : p?.traffic
        ? [...hitSegments(p.route, p.traffic.via).map((x) => ({ ...x, main: true })), ...(p.loop ? [] : hitSegments(p.fastest, p.traffic.fastest).map((x) => ({ ...x, main: false })))]
        : [];
    (map!.getSource("traffic-route") as GeoJSONSource | undefined)?.setData({
      type: "FeatureCollection",
      features: onRoute.map((x) => ({
        type: "Feature" as const,
        properties: { kind: x.kind, main: "main" in x ? x.main : true },
        geometry: { type: "LineString" as const, coordinates: x.coords },
      })),
    });
    // De rest van de meldingen (niet op een route) licht, ter oriëntatie.
    const onIds = new Set(onRoute.map((x) => x.id));
    const events = (n?.traffic ?? p?.traffic?.events ?? []).filter((e) => !onIds.has(e.id));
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
      // Op luchtfoto's geen grijze blokken: daar zie je de echte daken al.
      if (map.getLayer("dsr-buildings")) map.setLayoutProperty("dsr-buildings", "visibility", mapThemeRef.current === "satellite" ? "none" : "visible");
      for (const id of POI_LAYERS) if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", "none");
      return;
    }
    for (const id of POI_LAYERS) {
      if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", isDriveTheme(mapThemeRef.current) ? "none" : "visible");
    }
    const rc = routeColors(mapThemeRef.current, themeRef.current === "dark");
    fastest?.setData(p && !p.loop && p.route !== p.fastest ? { type: "Feature", properties: {}, geometry: p.fastest.geometry } : EMPTY);
    worst?.setData(p ? { type: "Feature", properties: {}, geometry: p.route.geometry } : EMPTY);
    syncTraffic();
    // Mooie stukken (langs water en groen) krijgen een groene gloed onder de route.
    (map.getSource("scenic") as GeoJSONSource | undefined)?.setData(
      p && p.scenic?.length ? { type: "Feature", properties: {}, geometry: { type: "MultiLineString", coordinates: p.scenic } } : EMPTY,
    );
    (map.getSource("maneuver") as GeoJSONSource | undefined)?.setData(EMPTY);
    if (map.getLayer("worst-line")) map.setPaintProperty("worst-line", "line-gradient", solid(rc.line));
    // 3D-gebouwen: altijd in Legoland (blokjes!), anders alleen tijdens navigeren.
    if (map.getLayer("dsr-buildings")) {
      map.setLayoutProperty("dsr-buildings", "visibility", ALWAYS_3D.includes(mapThemeRef.current) ? "visible" : "none");
    }
  }, []);

  const addLayers = useCallback(() => {
    const map = mapRef.current;
    if (!map) return;
    const dark = themeRef.current === "dark";
    const rc = routeColors(mapThemeRef.current, dark);
    const style = map.getStyle();
    // Avondstad: de route ligt óp de weg, dus onder de gebouwen (die schermen hem af).
    const drive = isDriveTheme(mapThemeRef.current);
    const beforeId = drive && map.getLayer("dsr-buildings") ? "dsr-buildings" : style.layers?.find((l) => l.type === "symbol")?.id;

    if (!map.getSource("fastest")) map.addSource("fastest", { type: "geojson", data: EMPTY });
    // lineMetrics: nodig voor het grijze "al gereden" stuk via line-gradient.
    if (!map.getSource("worst")) map.addSource("worst", { type: "geojson", data: EMPTY, lineMetrics: true });
    if (!map.getSource("maneuver")) map.addSource("maneuver", { type: "geojson", data: EMPTY });
    if (!map.getSource("scenic")) map.addSource("scenic", { type: "geojson", data: EMPTY });
    if (!map.getSource("traffic")) map.addSource("traffic", { type: "geojson", data: EMPTY });
    if (!map.getSource("traffic-route")) map.addSource("traffic-route", { type: "geojson", data: EMPTY });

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
        paint: { "line-color": dark ? "#3cc995" : "#5cc48f", "line-width": w(13, 26), "line-blur": w(4, 8), "line-opacity": dark ? 0.35 : 0.4 },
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
        paint: { "line-color": dark ? "#181714" : "#ffffff", "line-width": w(3, 7), "line-opacity": 0.6 },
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
        paint: { "line-color": trafficColor, "line-width": w(1.6, 4), "line-opacity": 0.6 },
      },
      beforeId,
    );
    // Files precies op de routelijn: het stuk route zelf rood/oranje, net zo breed als de route.
    map.addLayer(
      {
        id: "traffic-route-line",
        type: "line",
        source: "traffic-route",
        layout: round,
        paint: {
          "line-color": trafficColor,
          // Zoom moet bovenaan staan; per zoomstap kiezen we de breedte van de route of de snelste route.
          "line-width": [
            "interpolate", ["linear"], ["zoom"],
            5, ["case", ["get", "main"], 4.5, 3],
            15, ["case", ["get", "main"], 9.5, 7],
            19, ["case", ["get", "main"], 17.1, 12.6],
          ] as never,
        },
      },
      beforeId,
    );
    // Afsluitingen: witte streepjes erover.
    map.addLayer(
      {
        id: "traffic-route-closure",
        type: "line",
        source: "traffic-route",
        filter: ["==", ["get", "kind"], "closure"],
        paint: { "line-color": "#ffffff", "line-width": w(1.5, 3), "line-dasharray": [1.2, 1.2] },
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
    map.addLayer(
      {
        id: "maneuver-casing",
        type: "line",
        source: "maneuver",
        layout: round,
        paint: { "line-color": "#181714", "line-width": ["interpolate", ["linear"], ["zoom"], 14, 8, 18, 18] },
      },
      drive ? beforeId : undefined,
    );
    map.addLayer(
      {
        id: "maneuver-line",
        type: "line",
        source: "maneuver",
        layout: round,
        paint: { "line-color": "#ffffff", "line-width": ["interpolate", ["linear"], ["zoom"], 14, 4.5, 18, 11] },
      },
      drive ? beforeId : undefined,
    );
    if (drive) {
      // Gidslijn en afslagpijl in echte meters, op de rechter rijstrook (zoals in een game).
      const set = (id: string, width: maplibregl.ExpressionSpecification, blur?: maplibregl.ExpressionSpecification) => {
        if (!map.getLayer(id)) return;
        map.setPaintProperty(id, "line-width", width);
        map.setPaintProperty(id, "line-offset", metres(LANE_OFFSET, 0));
        if (blur) map.setPaintProperty(id, "line-blur", blur);
      };
      set("worst-glow", metres(4.5, 14), metres(2, 6));
      set("worst-casing", metres(2.1, 7));
      set("worst-line", metres(1.4, 4.5));
      set("maneuver-casing", metres(1.5, 8));
      set("maneuver-line", metres(0.85, 4.5));
      // Richtingspijltjes in de gidslijn: wit, om de paar meter, op de rijstrook.
      if (!map.hasImage("nav-chevron")) {
        const img = renderPattern("nav-chevron");
        if (img) map.addImage("nav-chevron", img, { pixelRatio: 2 });
      }
      // Pijltje = 1,1 m breed (32 px); de verschuiving naar de rijstrook in dezelfde eenheid.
      const iconSize = (zz: number) => (1.1 * 2 ** zz) / 96378 / 32;
      map.addLayer(
        {
          id: "route-chevrons",
          type: "symbol",
          source: "worst",
          minzoom: 15,
          layout: {
            "symbol-placement": "line",
            "symbol-spacing": 70,
            "icon-image": "nav-chevron",
            "icon-size": ["interpolate", ["exponential", 2], ["zoom"], 15, iconSize(15), 24, iconSize(24)],
            "icon-offset": [0, (LANE_OFFSET / 1.1) * 32],
            "icon-rotation-alignment": "map",
            "icon-pitch-alignment": "map",
            "icon-allow-overlap": true,
            "icon-ignore-placement": true,
          },
          paint: { "icon-opacity": 0.9 },
        },
        beforeId,
      );
    }
    // Plekken uit de kaart zelf (cafés, uitzichtpunten …), aantikbaar. Bovenop, onder de markers.
    if (vector && !map.getLayer("poi-big")) {
      const look = mapThemeRef.current === "satellite" ? "photo" : dark || ["zombie", "space"].includes(mapThemeRef.current) ? "dark" : "light";
      for (const l of poiLayers(vector, look, !navRef.current && !drive)) map.addLayer(l);
      void ensurePoiImages(map);
    }
    // De 3D-laag (auto, bomen, palen) terugzetten na een stijlwissel.
    if (driveRef.current && !map.getLayer("drive-3d")) {
      map.addLayer(driveRef.current.layer);
      hideFlatBridges(map, true);
    }
    syncData();
  }, [syncData]);

  // Ververste verkeersmeldingen tijdens het rijden.
  const navTraffic = nav?.traffic;
  const navHits = nav?.trafficHits;
  useEffect(() => {
    if (styleLoaded.current) syncTraffic();
  }, [navTraffic, navHits, syncTraffic]);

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
      // Vloeiende randen (anti-aliasing): vooral bij 3D-gebouwen en de rij-weergave een groot verschil.
      canvasContextAttributes: { antialias: true },
      // Tot 80° kantelen voor de rij-weergave (camera laag achter de auto).
      maxPitch: 80,
      maxZoom: 23.5,
    });
    map.touchZoomRotate.disableRotation();
    mapRef.current = map;
    // Alleen voor testen: kaart bereikbaar maken met localStorage "dsr-debug" = "1".
    try {
      if (localStorage.getItem("dsr-debug") === "1") (window as unknown as { __map: maplibregl.Map }).__map = map;
    } catch {}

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
      // Patronen die de stijl gebruikt meteen toevoegen. Een achtergrondpatroon vraagt
      // MapLibre niet op via "styleimagemissing"; zonder dit bleef de ondergrond leeg.
      for (const id of patternsInStyle(map.getStyle().layers ?? [])) {
        if (map.hasImage(id)) continue;
        const img = renderPattern(id);
        if (img) map.addImage(id, img, { pixelRatio: 2 });
      }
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

    // Plek op de kaart aangetikt: info tonen.
    for (const id of POI_LAYERS) {
      map.on("click", id, (e) => {
        const f = e.features?.[0];
        if (!f || f.geometry.type !== "Point") return;
        const props = f.properties as { name?: string; subclass?: string };
        if (!props.name) return;
        const [lng, lat] = f.geometry.coordinates as [number, number];
        onSelectPoiRef.current?.({ name: props.name, kind: kindOfSubclass(props.subclass), coord: [lng, lat], subclass: props.subclass });
      });
      map.on("mouseenter", id, () => (map.getCanvas().style.cursor = "pointer"));
      map.on("mouseleave", id, () => (map.getCanvas().style.cursor = ""));
    }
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
      ? [...p.route.geometry.coordinates, ...p.fastest.geometry.coordinates]
      : pointsRef.current;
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
  }, [userLocation, safePadding, centerOffset]);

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

  // Punten zonder plan: alvast inzoomen.
  const pointsKey = points.map((c) => c.join(",")).join(";");
  useEffect(() => {
    if (!plan && points.length) fitRoute();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pointsKey]);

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
      // Strak: koers zachter bijsturen (geen schokjes in de camera).
      const headRate = mapThemeRef.current === "clean3d" ? 2.6 : 4;
      dispHeading = dispHeading == null ? targetHeading : dispHeading + angleDiff(dispHeading, targetHeading) * (1 - Math.exp(-dt * headRate));

      // Rij-weergave: de auto is 3D (three.js) en rijdt op de rechter rijstrook.
      const drive = isDriveTheme(mapThemeRef.current) && !!driveRef.current;
      const clean = mapThemeRef.current === "clean3d";
      // De auto volgt de weg zelf (raaklijn op 3 m achter tot 4 m vóór hem); alleen de camera stuurt zacht bij.
      let carHeading = dispHeading;
      if (drive && dispAlong != null) {
        const b = atDistance(line, acc, Math.max(0, dispAlong - 3)).point;
        const f = atDistance(line, acc, Math.min(total, dispAlong + 4)).point;
        if (haversine(b, f) > 1) carHeading = bearing(b, f);
      }
      const lanePos = drive ? offsetPoint(pos, carHeading, LANE_OFFSET) : pos;
      if (drive) {
        arrowRef.current?.remove();
        arrowRef.current = null;
        const step = n.next >= 0 ? n.route.steps[n.next] : null;
        driveRef.current!.update({
          pos: lanePos,
          heading: carHeading,
          along: dispAlong,
          route: n.route,
          next: step ? { step, index: n.next } : null,
          distToNext: n.distToNext,
          label: signLabel(step, labelsRef.current.sign),
          stops: n.stops.map((st) => ({ coord: st.coord, color: KIND_COLOR[st.kind] })),
          destination: n.route.geometry.coordinates[n.route.geometry.coordinates.length - 1],
          distLabel: labelsRef.current.dist(Math.max(10, Math.round(n.distToNext / 10) * 10)),
        });
        radarRef.current?.update(pos, dispHeading);
      } else {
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
      }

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
      if (n.following && drive) {
        // Derde persoon: laag achter de auto, die in het onderste deel van het beeld rijdt.
        const h = map.getContainer().clientHeight;
        const pad = { top: Math.round(h * 0.42), bottom: 0, left: Math.round(n.insets.left ?? 0), right: 0 };
        const key = `drive:${pad.top}:${pad.left}`;
        if (key !== padKey) {
          map.setPadding(pad);
          padKey = key;
        }
        const kmh = n.speedKmh ?? 30;
        // Strak: iets hoger en verder vooruit kijken, en alles trager bijsturen (rustiger beeld).
        const z = clean ? (kmh > 80 ? 20.2 : kmh > 50 ? 20.5 : 20.8) : kmh > 80 ? 20.7 : kmh > 50 ? 21.0 : 21.3;
        camZoom += (z - camZoom) * (1 - Math.exp(-dt * (clean ? 0.8 : 1.2)));
        camPitch += ((clean ? 70 : 76) - camPitch) * (1 - Math.exp(-dt * (clean ? 1.4 : 2)));
        // Op een brug kijkt de camera mee omhoog (anders schiet de auto omhoog uit beeld).
        map.jumpTo({ center: lanePos, bearing: dispHeading, zoom: camZoom, pitch: camPitch, elevation: driveRef.current!.carElevation() });
      } else if (n.following) {
        const h = map.getContainer().clientHeight;
        const visible = Math.max(200, h - n.insets.top - n.insets.bottom);
        const pad = {
          top: Math.round(n.insets.top + visible * 0.42),
          bottom: Math.round(n.insets.bottom + 10),
          left: Math.round(n.insets.left ?? 0),
          right: 0,
        };
        const key = `${pad.top}:${pad.bottom}:${pad.left}`;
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

  /* ------------------------------ Rij-weergave (Avondstad): 3D-laag aan/uit */
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !navActive || !isDriveTheme(mapTheme)) return;
    let cancelled = false;
    // three.js pas laden als het nodig is (scheelt ~150 kB voor iedereen die het niet gebruikt).
    void import("@/lib/drive3d").then((mod) => {
      if (cancelled) return;
      // Wereld volgt de lichte/donkere modus.
      const nightMode = theme === "dark";
      const worldId = mapTheme === "clean3d" ? (nightMode ? "clean-dark" : "clean") : nightMode ? "night" : "sunset";
      const d = mod.createDriveLayer(map, carRef.current, worldId);
      driveRef.current = d;
      if (styleLoaded.current && !map.getLayer("drive-3d")) {
        map.addLayer(d.layer);
        hideFlatBridges(map, true);
      }
      // Camera-middelpunt mag boven de grond (bruggen).
      map.setCenterClampedToGround(false);
      // Breder beeldveld: meer "game", en de auto blijft goed zichtbaar.
      map.setVerticalFieldOfView(mapTheme === "clean3d" ? 52 : 58);
    });
    return () => {
      cancelled = true;
      const d = driveRef.current;
      driveRef.current = null;
      if (d) {
        if (map.getLayer("drive-3d")) map.removeLayer("drive-3d");
        hideFlatBridges(map, false);
        d.dispose();
      }
      map.setVerticalFieldOfView(36.87);
      map.setCenterClampedToGround(true);
      map.setCenterElevation(0);
    };
  }, [navActive, mapTheme, theme]);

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
    // Blokjes-thema: markers als bouwsteentjes.
    const bricky = mapTheme === "lego";
    const stops = navStops ?? plan?.stops ?? [];

    // Je eigen voertuig op je locatie (buiten de navigatie, noorden boven).
    if (userLocation && !inNav) {
      add(el("drop-shadow-[0_2px_4px_rgba(0,0,0,0.3)]", vehicleSvg(vehicle, 44)), userLocation);
    }

    if (plan && !inNav) {
      // Onderweg: kleine gekleurde stippen langs de route.
      for (const sight of plan.sights) {
        // Een ruimer klikvlak om de stip, zodat hij op de telefoon goed te raken is.
        const dot = el(
          "grid h-7 w-7 cursor-pointer place-items-center",
          bricky
            ? brickPin(KIND_COLOR[sight.kind], 17, "", true)
            : `<span class="block h-3.5 w-3.5 rounded-full ring-[2.5px] ring-white shadow-[0_1px_3px_rgba(0,0,0,0.35)]" style="background:${KIND_COLOR[sight.kind]}"></span>`,
        );
        dot.title = sight.name;
        dot.setAttribute("role", "button");
        dot.setAttribute("aria-label", sight.name);
        dot.addEventListener("click", (e) => {
          e.stopPropagation();
          onSelectSight?.(sight.id);
        });
        add(dot, sight.coord);
      }
      // Labeltjes bij de grootste files.
      for (const j of labels.jams) {
        add(
          el("pointer-events-none whitespace-nowrap rounded-md bg-danger px-1.5 py-0.5 text-[11px] font-semibold text-white shadow-md tnum", escapeHtml(j.text)),
          j.coord,
          { anchor: "bottom", offset: [0, -6] },
        );
      }

      // Reistijd als label op de route, zo ver mogelijk van de pins.
      const avoid = [...plan.stops.map((s) => s.coord), plan.start.coord, plan.end.coord, ...labels.jams.map((j) => j.coord)];
      const pick = (line: LngLat[], extra: LngLat[] = []) =>
        [0.5, 0.4, 0.6, 0.3, 0.7]
          .map((t) => along(line, t).point)
          .map((pt) => ({ pt, d: Math.min(...[...avoid, ...extra].map((a) => haversine(a, pt))) }))
          .sort((a, b) => b.d - a.d)[0].pt;
      const mid = pick(plan.route.geometry.coordinates);
      add(
        el(
          "fade-up pointer-events-none flex items-center gap-1 whitespace-nowrap rounded-lg bg-accent px-2 py-1 text-[12px] font-semibold text-white shadow-[0_4px_12px_-4px_rgba(0,0,0,0.4)] tnum",
          escapeHtml(labels.routeTime),
        ),
        mid,
        { anchor: "bottom", offset: [0, -8] },
      );
      if (labels.fastest) {
        add(
          el(
            "pointer-events-none whitespace-nowrap rounded-lg bg-white px-2 py-0.5 text-[11.5px] font-medium text-ink-600 shadow ring-1 ring-black/10 tnum dark:bg-ink-800 dark:text-ink-300 dark:ring-white/10",
            escapeHtml(labels.fastest),
          ),
          pick(plan.fastest.geometry.coordinates, [mid]),
          { anchor: "top", offset: [0, 8] },
        );
      }
    }

    // Stops: rond, in de kleur van de soort, met icoon. Je eigen stops donker.
    // 3D rijden: stops en bestemming zijn lichtbakens in de 3D-laag, geen platte pins.
    const driveNav = inNav && isDriveTheme(mapTheme);
    (driveNav ? [] : stops).forEach((s, i) => {
      const selected = s.id === selectedId && !inNav;
      const color = KIND_COLOR[s.kind];
      if (s.ferryEnd) {
        const fe = el("h-3 w-3 rounded-full ring-2 ring-white shadow");
        (fe.firstElementChild as HTMLElement).style.background = color;
        add(fe, s.ferryEnd);
      }
      const size = selected ? 38 : 32;
      const pin = el(
        "pop-in cursor-pointer transition-transform",
        bricky
          ? brickPin(color, size + 2, kindSvg(s.kind, selected ? 16 : 14))
          : `<div class="grid place-items-center rounded-full ring-[2.5px] ring-white shadow-[0_3px_10px_rgba(0,0,0,0.35)]" style="width:${size}px;height:${size}px;background:${color}">${kindSvg(s.kind, selected ? 19 : 16)}</div>`,
      );
      (pin.firstElementChild as HTMLElement).style.animationDelay = `${100 + i * 70}ms`;
      pin.setAttribute("role", "button");
      pin.setAttribute("aria-label", s.name);
      pin.addEventListener("click", (e) => {
        e.stopPropagation();
        if (!inNav) onSelectStop(s.id);
      });
      add(pin, s.coord);
      // Naam onder de stop.
      if (!inNav) {
        add(
          el(
            "pointer-events-none max-w-[150px] truncate whitespace-nowrap rounded-md bg-white/95 px-1.5 py-0.5 text-[11px] font-semibold text-ink-800 shadow-sm ring-1 ring-black/5 dark:bg-ink-850/95 dark:text-ink-100 dark:ring-white/10",
            escapeHtml(s.name),
          ),
          s.coord,
          { anchor: "top", offset: [0, size / 2 + 4] },
        );
      }
    });

    // Nog geen route: je gekozen tussenpunten alvast tonen.
    if (!plan && !inNav) {
      for (const c of points.slice(1, -1)) add(el("h-3.5 w-3.5 rounded-full bg-ink-700 ring-[3px] ring-white shadow"), c);
    }

    if (start && !inNav) {
      add(el("h-4 w-4 rounded-full bg-white ring-[3.5px] ring-ink-800 shadow-md"), start);
    }
    if (end && !driveNav) {
      add(el("drop-shadow-[0_3px_4px_rgba(0,0,0,0.3)]", END_PIN), end, { anchor: "bottom" });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plan, start, end, pointsKey, userLocation, selectedId, onSelectStop, onSelectSight, navStops, vehicle, labels, mapTheme]);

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
      const route = navRef.current?.route ?? planRef.current?.route;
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
      {mapTheme === "drive" && theme === "dark" && (
        <>
          {/* Nacht: koele blauwe tint en een donkere rand. */}
          <div
            className="pointer-events-none absolute inset-0"
            style={{ background: "linear-gradient(180deg, rgba(60,70,160,0.22) 0%, rgba(40,30,90,0.06) 45%, rgba(5,8,25,0.35) 100%)", mixBlendMode: "soft-light" }}
          />
          <div className="pointer-events-none absolute inset-0" style={{ background: "radial-gradient(ellipse at 50% 55%, transparent 55%, rgba(4,6,20,0.5) 100%)" }} />
        </>
      )}
      {mapTheme === "drive" && theme !== "dark" && (
        <>
          {/* Warme kleurtint van de avondzon en een donkere rand (vignet), zoals in een game. */}
          <div
            className="pointer-events-none absolute inset-0"
            style={{
              background: "linear-gradient(180deg, rgba(255,150,60,0.30) 0%, rgba(255,170,90,0.08) 45%, rgba(90,40,5,0.30) 100%)",
              mixBlendMode: "soft-light",
            }}
          />
          <div className="pointer-events-none absolute inset-0" style={{ background: "radial-gradient(ellipse at 50% 55%, transparent 58%, rgba(45,18,0,0.42) 100%)" }} />
        </>
      )}
      {isDriveTheme(mapTheme) && nav && (
        <div className="pointer-events-none fixed z-30" style={{ bottom: "var(--navb)", left: "var(--navl)" }}>
          <Radar
            ref={radarRef}
            // Opnieuw opbouwen bij wisselen tussen licht en donker (andere kaartstijl).
            key={`${mapTheme}-${theme}`}
            variant={mapTheme === "clean3d" ? (theme === "dark" ? "clean-dark" : "clean") : theme === "dark" ? "game-night" : "game"}
            route={nav.route.geometry.coordinates}
            turn={nav.next >= 0 ? (nav.route.steps[nav.next]?.location ?? null) : null}
          />
        </div>
      )}
    </div>
  );
});

export default MapView;
