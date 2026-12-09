"use client";

import maplibregl, { type GeoJSONSource } from "maplibre-gl";
import { forwardRef, useEffect, useImperativeHandle, useRef } from "react";
import { radarStyle, type RadarVariant } from "@/lib/mapstyle";
import type { LngLat } from "@/lib/types";

export interface RadarHandle {
  /** Positie en rijrichting bijwerken (wordt intern beperkt tot ~15 keer per seconde). */
  update: (pos: LngLat, heading: number) => void;
}

interface Props {
  /** De route als lijn (of null). */
  route: LngLat[] | null;
  /** Volgende afslag, als stip op de radar. */
  turn: LngLat | null;
  size?: number;
  /** Avondstad (game, game-night: paarse route) of Strak (clean, clean-dark: groene route). */
  variant?: RadarVariant;
}

/**
 * Minimap in de rij-weergave: een rond kaartje dat met je rijrichting meedraait,
 * met de route in paars, je volgende afslag als gele stip en jij als pijl in het
 * midden. Een aparte, heel eenvoudige kaart, zodat hij de telefoon weinig kost.
 */
const Radar = forwardRef<RadarHandle, Props>(function Radar({ route, turn, size = 132, variant = "game" }, ref) {
  const clean = variant === "clean" || variant === "clean-dark";
  const cleanDark = variant === "clean-dark";
  const boxRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const northRef = useRef<HTMLDivElement>(null);
  const last = useRef(0);
  const ready = useRef(false);

  useEffect(() => {
    if (!boxRef.current) return;
    const map = new maplibregl.Map({
      container: boxRef.current,
      style: radarStyle(variant),
      center: [5.29, 52.13],
      zoom: 15.4,
      interactive: false,
      attributionControl: false,
      fadeDuration: 0,
      pixelRatio: Math.min(2, window.devicePixelRatio || 1),
    });
    mapRef.current = map;
    map.on("load", () => {
      map.addSource("route", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
      map.addSource("turn", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
      map.addLayer({ id: "route-case", type: "line", source: "route", layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": clean ? "#0b5c44" : "#3a0b45", "line-width": 7 } });
      map.addLayer({ id: "route", type: "line", source: "route", layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": clean ? "#139168" : "#e04cf0", "line-width": 4 } });
      map.addLayer({
        id: "turn",
        type: "circle",
        source: "turn",
        paint: { "circle-radius": 5, "circle-color": "#ffd04a", "circle-stroke-color": "#1b1308", "circle-stroke-width": 2 },
      });
      ready.current = true;
      sync();
    });
    return () => {
      ready.current = false;
      map.remove();
      mapRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const sync = () => {
    const map = mapRef.current;
    if (!map || !ready.current) return;
    (map.getSource("route") as GeoJSONSource | undefined)?.setData(
      route && route.length > 1 ? { type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: route } } : { type: "FeatureCollection", features: [] },
    );
    (map.getSource("turn") as GeoJSONSource | undefined)?.setData(
      turn ? { type: "Feature", properties: {}, geometry: { type: "Point", coordinates: turn } } : { type: "FeatureCollection", features: [] },
    );
  };
  useEffect(sync);

  useImperativeHandle(ref, () => ({
    update: (pos, heading) => {
      const now = performance.now();
      if (now - last.current < 66) return;
      last.current = now;
      mapRef.current?.jumpTo({ center: pos, bearing: heading });
      if (northRef.current) northRef.current.style.transform = `rotate(${-heading}deg)`;
    },
  }));

  return (
    <div
      className="pointer-events-none relative overflow-hidden rounded-full shadow-[0_6px_18px_rgba(0,0,0,0.45)]"
      style={
        clean
          ? { width: size, height: size, border: `4px solid ${cleanDark ? "#2a2e34" : "#ffffff"}`, boxShadow: "0 4px 14px rgba(0,0,0,0.18)" }
          : { width: size, height: size, border: "4px solid #1b1813", outline: "2px solid rgba(255,255,255,0.65)", outlineOffset: -7 }
      }
      aria-hidden
    >
      {/* Vaste maat: MapLibre maakt de container zelf "relative", dus inset-0 werkt niet. */}
      <div ref={boxRef} style={{ width: size - 8, height: size - 8 }} />
      {/* Jij: witte pijl in het midden (de kaart draait mee, dus altijd naar boven). */}
      <svg className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2" width="20" height="22" viewBox="0 0 20 22">
        <path d="M10 1 L18 20 L10 15.5 L2 20 Z" fill={clean ? "#139168" : "#ffffff"} stroke={clean ? "#ffffff" : "#1b1813"} strokeWidth="2" strokeLinejoin="round" />
      </svg>
      {/* Noorden: een "N" op de rand die meedraait. */}
      <div ref={northRef} className="absolute inset-0">
        <span className="absolute left-1/2 top-[3px] -translate-x-1/2 rounded-full bg-[#1b1813] px-1 text-[10px] font-black leading-[14px] text-white">N</span>
      </div>
    </div>
  );
});

export default Radar;
