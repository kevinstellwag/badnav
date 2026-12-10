"use client";

import type { ExpressionSpecification, FilterSpecification, Map as MlMap, SymbolLayerSpecification } from "maplibre-gl";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { KIND_ICONS } from "@/components/KindIcon";
import { KIND_COLOR } from "./kinds";
import type { StopKind } from "./types";

/**
 * Plekken op de kaart, ook zonder route (zoals in Google Maps): cafés, restaurants,
 * uitzichtpunten en bezienswaardigheden uit de kaarttegels zelf. Geen extra verzoeken:
 * de gegevens zitten al in de OpenFreeMap-tegels (laag "poi").
 */

export const POI_LAYERS = ["poi-big", "poi-food"] as const;
const KINDS: StopKind[] = ["cafe", "restaurant", "view", "sight", "ferry"];

const FOOD = ["cafe", "restaurant"];
const BIG = ["viewpoint", "castle", "museum", "monument", "ruins", "attraction", "windmill", "lighthouse", "fort", "ferry_terminal", "manor", "palace"];

export const kindExpr: ExpressionSpecification = [
  "match",
  ["get", "subclass"],
  "cafe",
  "cafe",
  "restaurant",
  "restaurant",
  "viewpoint",
  "view",
  "ferry_terminal",
  "ferry",
  "sight",
] as unknown as ExpressionSpecification;

export function kindOfSubclass(sub: string | undefined): StopKind {
  if (sub === "cafe") return "cafe";
  if (sub === "restaurant") return "restaurant";
  if (sub === "viewpoint") return "view";
  if (sub === "ferry_terminal") return "ferry";
  return "sight";
}

/* ------------------------------------------------------------- Pictogrammen */

const images = new Map<string, ImageData>();
let building: Promise<void> | null = null;

function iconSvg(kind: StopKind): string {
  const Icon = KIND_ICONS[kind];
  const div = document.createElement("div");
  const root = createRoot(div);
  flushSync(() => root.render(<Icon size={26} strokeWidth={2.4} color="#ffffff" />));
  const svg = div.innerHTML;
  root.unmount();
  return svg.includes("xmlns") ? svg : svg.replace("<svg", '<svg xmlns="http://www.w3.org/2000/svg"');
}

const iconImages = new Map<string, Promise<HTMLImageElement>>();
/** Wit pictogram van een soort plek, als plaatje (voor tekenen op canvas). */
export function kindIconImage(kind: StopKind): Promise<HTMLImageElement> {
  let p = iconImages.get(kind);
  if (!p) {
    p = (async () => {
      const img = new Image();
      img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(iconSvg(kind))}`;
      await img.decode();
      return img;
    })();
    iconImages.set(kind, p);
  }
  return p;
}

async function draw(kind: StopKind): Promise<ImageData> {
  const S = 60; // 30 px op 2x
  const c = document.createElement("canvas");
  c.width = S;
  c.height = S;
  const ctx = c.getContext("2d")!;
  ctx.shadowColor = "rgba(0,0,0,0.35)";
  ctx.shadowBlur = 5;
  ctx.shadowOffsetY = 1.5;
  ctx.beginPath();
  ctx.arc(S / 2, S / 2, S / 2 - 6, 0, Math.PI * 2);
  ctx.fillStyle = KIND_COLOR[kind];
  ctx.fill();
  ctx.shadowColor = "transparent";
  ctx.lineWidth = 3.5;
  ctx.strokeStyle = "#ffffff";
  ctx.stroke();
  const img = new Image();
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(iconSvg(kind))}`;
  await img.decode();
  ctx.drawImage(img, S / 2 - 13, S / 2 - 13, 26, 26);
  return ctx.getImageData(0, 0, S, S);
}

/** Pictogrammen één keer tekenen en daarna (na elke stijlwissel) direct toevoegen. */
export async function ensurePoiImages(map: MlMap): Promise<void> {
  if (!building) {
    building = (async () => {
      for (const k of KINDS) {
        try {
          images.set(`poi-${k}`, await draw(k));
        } catch {}
      }
    })();
  }
  await building;
  for (const [id, data] of images) if (!map.hasImage(id)) map.addImage(id, data, { pixelRatio: 2 });
}

/* ------------------------------------------------------------------ Lagen */

export function poiLayers(source: string, look: "light" | "dark" | "photo", visible: boolean): SymbolLayerSpecification[] {
  const text =
    look === "photo"
      ? { "text-color": "#ffffff", "text-halo-color": "rgba(0,0,0,0.85)", "text-halo-width": 1.6 }
      : look === "dark"
        ? { "text-color": "#e7e3da", "text-halo-color": "#1b1a17", "text-halo-width": 1.4 }
        : { "text-color": "#3b3833", "text-halo-color": "#ffffff", "text-halo-width": 1.5 };
  const base = (id: (typeof POI_LAYERS)[number], subs: string[], minzoom: number): SymbolLayerSpecification => ({
    id,
    type: "symbol",
    source,
    "source-layer": "poi",
    minzoom,
    filter: ["all", ["has", "name"], ["in", ["get", "subclass"], ["literal", subs]]] as unknown as FilterSpecification,
    layout: {
      visibility: visible ? "visible" : "none",
      "icon-image": ["concat", "poi-", kindExpr] as unknown as ExpressionSpecification,
      "icon-size": ["interpolate", ["linear"], ["zoom"], minzoom, 0.8, 16, 1] as unknown as ExpressionSpecification,
      "icon-allow-overlap": false,
      "icon-padding": 2,
      "symbol-sort-key": ["coalesce", ["get", "rank"], 50] as unknown as ExpressionSpecification,
      "text-field": ["get", "name"] as unknown as ExpressionSpecification,
      "text-font": ["Noto Sans Regular"],
      "text-size": 11.5,
      "text-offset": [0, 1.25],
      "text-anchor": "top",
      "text-max-width": 8,
      "text-optional": true,
    },
    paint: { ...text, "text-opacity": ["interpolate", ["linear"], ["zoom"], minzoom, 0, minzoom + 0.6, 1] as unknown as ExpressionSpecification },
  });
  return [base("poi-big", BIG, 12.5), base("poi-food", FOOD, 14.2)];
}
