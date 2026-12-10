"use client";

import maplibregl, { type LngLatBoundsLike } from "maplibre-gl";
import { KIND_COLOR } from "./kinds";
import { buildStyle, isDriveTheme, routeColors, type MapTheme } from "./mapstyle";
import { kindIconImage } from "./poiLayer";
import type { LngLat, Plan, StopKind } from "./types";

/**
 * Deelafbeelding van een route (1080 × 1350): de echte kaart met de route erop, daaronder de
 * samenvatting en onderaan een QR-code met "Open in ViaVia". Alles wordt in de browser getekend.
 */

export interface CardText {
  title: string;
  time: string;
  distance: string;
  style: string;
  compare: string;
  story: string;
  chips: string[];
  open: string;
  openSub: string;
  link: string;
}

const W = 1080;
const H = 1350;
const MAP_H = 820;
const FONT = `"Inter Variable", Inter, system-ui, -apple-system, "Segoe UI", sans-serif`;
const C = {
  ink: "#141614",
  muted: "#6b706a",
  line: "#e4e7e3",
  green: "#12795b",
  greenDark: "#0b5c44",
  greenSoft: "#e3f1ea",
  red: "#d93025",
};

/* ------------------------------------------------------------ Kaartbeeld */

/** Een onzichtbare kaart, passend gemaakt op de route, als plaatje. */
async function mapImage(plan: Plan, theme: MapTheme, dark: boolean): Promise<{ canvas: HTMLCanvasElement; project: (c: LngLat) => [number, number] }> {
  const t: MapTheme = isDriveTheme(theme) || theme === "explore" ? "standard" : theme;
  const host = document.createElement("div");
  // Buiten beeld, maar wel echt in de pagina (anders tekent WebGL niet).
  host.style.cssText = `position:fixed;left:-10000px;top:0;width:${W / 2}px;height:${MAP_H / 2}px;pointer-events:none;`;
  document.body.appendChild(host);
  const map = new maplibregl.Map({
    container: host,
    style: buildStyle(t, dark),
    interactive: false,
    attributionControl: false,
    fadeDuration: 0,
    pixelRatio: 2,
    canvasContextAttributes: { antialias: true, preserveDrawingBuffer: true },
  });
  try {
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("map timeout")), 9000);
      map.once("load", () => {
        clearTimeout(timer);
        resolve();
      });
      map.once("error", () => undefined);
    });
    const rc = routeColors(t, dark);
    map.addSource("fast", { type: "geojson", data: { type: "Feature", properties: {}, geometry: plan.fastest.geometry } });
    map.addSource("route", { type: "geojson", data: { type: "Feature", properties: {}, geometry: plan.route.geometry } });
    const showFast = !plan.loop && plan.route !== plan.fastest;
    if (showFast) {
      map.addLayer({ id: "fast-case", type: "line", source: "fast", layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": rc.fastestCase, "line-width": 7, "line-opacity": 0.5 } });
      map.addLayer({ id: "fast", type: "line", source: "fast", layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": rc.fastest, "line-width": 4.5 } });
    }
    map.addLayer({ id: "route-case", type: "line", source: "route", layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": rc.casing, "line-width": 10 } });
    map.addLayer({ id: "route", type: "line", source: "route", layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": rc.line, "line-width": 6.5 } });

    const all = [...plan.route.geometry.coordinates, ...(showFast ? plan.fastest.geometry.coordinates : [])];
    const lngs = all.map((c) => c[0]);
    const lats = all.map((c) => c[1]);
    const bounds: LngLatBoundsLike = [
      [Math.min(...lngs), Math.min(...lats)],
      [Math.max(...lngs), Math.max(...lats)],
    ];
    // Ruimte boven voor het logo, onder voor de kaart die over de kaart heen valt.
    map.fitBounds(bounds, { padding: { top: 70, bottom: 70, left: 40, right: 40 }, duration: 0, maxZoom: 15.5 });
    await new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, 8000);
      map.once("idle", () => {
        clearTimeout(timer);
        resolve();
      });
    });
    const out = document.createElement("canvas");
    out.width = W;
    out.height = MAP_H;
    out.getContext("2d")!.drawImage(map.getCanvas(), 0, 0, W, MAP_H);
    const project = (c: LngLat): [number, number] => {
      const p = map.project(c as [number, number]);
      return [p.x * 2, p.y * 2];
    };
    // Projecteren werkt nog zolang de kaart bestaat: punten nu al uitrekenen.
    const cache = new Map<string, [number, number]>();
    for (const c of [plan.start.coord, plan.end.coord, ...plan.stops.map((s) => s.coord)]) cache.set(c.join(","), project(c));
    return { canvas: out, project: (c) => cache.get(c.join(",")) ?? project(c) };
  } finally {
    setTimeout(() => {
      map.remove();
      host.remove();
    }, 0);
  }
}

/* ------------------------------------------------------------- Tekenen */

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number | number[]) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

/** Tekst afbreken over maximaal `lines` regels, met … als het niet past. */
function wrap(ctx: CanvasRenderingContext2D, text: string, maxW: number, lines: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const out: string[] = [];
  let cur = "";
  for (const w of words) {
    const next = cur ? `${cur} ${w}` : w;
    if (ctx.measureText(next).width <= maxW) cur = next;
    else {
      if (cur) out.push(cur);
      cur = w;
      if (out.length === lines) break;
    }
  }
  if (cur && out.length < lines) out.push(cur);
  if (out.length === lines && words.join(" ") !== out.join(" ")) {
    let last = out[lines - 1];
    while (last.length && ctx.measureText(`${last}…`).width > maxW) last = last.slice(0, -1);
    out[lines - 1] = `${last.trimEnd()}…`;
  }
  return out.slice(0, lines);
}

function ellipsis(ctx: CanvasRenderingContext2D, text: string, maxW: number) {
  if (ctx.measureText(text).width <= maxW) return text;
  let t = text;
  while (t.length && ctx.measureText(`${t}…`).width > maxW) t = t.slice(0, -1);
  return `${t.trimEnd()}…`;
}

async function pin(ctx: CanvasRenderingContext2D, x: number, y: number, kind: StopKind) {
  ctx.save();
  ctx.shadowColor = "rgba(0,0,0,0.35)";
  ctx.shadowBlur = 10;
  ctx.shadowOffsetY = 3;
  ctx.beginPath();
  ctx.arc(x, y, 27, 0, Math.PI * 2);
  ctx.fillStyle = KIND_COLOR[kind];
  ctx.fill();
  ctx.restore();
  ctx.lineWidth = 5;
  ctx.strokeStyle = "#ffffff";
  ctx.stroke();
  try {
    const img = await kindIconImage(kind);
    ctx.drawImage(img, x - 15, y - 15, 30, 30);
  } catch {}
}

function logo(ctx: CanvasRenderingContext2D, x: number, y: number) {
  ctx.save();
  ctx.shadowColor = "rgba(0,0,0,0.25)";
  ctx.shadowBlur = 18;
  ctx.shadowOffsetY = 4;
  roundRect(ctx, x, y, 236, 76, 38);
  ctx.fillStyle = "#ffffff";
  ctx.fill();
  ctx.restore();
  roundRect(ctx, x + 12, y + 12, 52, 52, 16);
  ctx.fillStyle = C.green;
  ctx.fill();
  ctx.strokeStyle = "#ffffff";
  ctx.lineWidth = 5;
  ctx.lineCap = "round";
  ctx.beginPath();
  // Hetzelfde slingerlijntje als het app-icoon.
  const ox = x + 12 + 52 / 2 - 12 * 1.5;
  const oy = y + 12 + 52 / 2 - 12 * 1.5;
  const s = 1.5;
  ctx.moveTo(ox + 4 * s, oy + 19 * s);
  ctx.bezierCurveTo(ox + 8 * s, oy + 18 * s, ox + 9 * s, oy + 14 * s, ox + 12 * s, oy + 12 * s);
  ctx.bezierCurveTo(ox + 15 * s, oy + 10 * s, ox + 18 * s, oy + 10 * s, ox + 20 * s, oy + 5 * s);
  ctx.stroke();
  ctx.fillStyle = "#ffffff";
  for (const [cx, cy] of [
    [4, 19],
    [20, 5],
  ]) {
    ctx.beginPath();
    ctx.arc(ox + cx * s, oy + cy * s, 3, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = C.ink;
  ctx.font = `700 36px ${FONT}`;
  ctx.textBaseline = "middle";
  ctx.fillText("ViaVia", x + 80, y + 39);
}

export async function renderShareCard(plan: Plan, theme: MapTheme, dark: boolean, text: CardText): Promise<Blob> {
  try {
    await Promise.all([document.fonts.load(`700 52px ${FONT}`), document.fonts.load(`500 30px ${FONT}`)]);
  } catch {}
  const { canvas: mapCanvas, project } = await mapImage(plan, theme, dark);

  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#f3f4f1";
  ctx.fillRect(0, 0, W, H);
  ctx.drawImage(mapCanvas, 0, 0);

  // Zachte schaduw bovenin voor het logo.
  const g = ctx.createLinearGradient(0, 0, 0, 180);
  g.addColorStop(0, "rgba(0,0,0,0.18)");
  g.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, 180);

  // Start, stops en bestemming.
  const [sx, sy] = project(plan.start.coord);
  for (const st of plan.stops) {
    const [x, y] = project(st.coord);
    if (x > -40 && y > -40 && x < W + 40 && y < MAP_H + 40) await pin(ctx, x, y, st.kind);
  }
  ctx.beginPath();
  ctx.arc(sx, sy, 17, 0, Math.PI * 2);
  ctx.fillStyle = "#ffffff";
  ctx.fill();
  ctx.lineWidth = 9;
  ctx.strokeStyle = C.ink;
  ctx.stroke();
  if (!plan.loop) {
    const [ex, ey] = project(plan.end.coord);
    ctx.save();
    ctx.shadowColor = "rgba(0,0,0,0.35)";
    ctx.shadowBlur = 10;
    ctx.shadowOffsetY = 3;
    ctx.beginPath();
    ctx.arc(ex, ey - 30, 24, Math.PI * 0.85, Math.PI * 0.15);
    ctx.lineTo(ex, ey);
    ctx.closePath();
    ctx.fillStyle = C.red;
    ctx.fill();
    ctx.restore();
    ctx.lineWidth = 4;
    ctx.strokeStyle = "#ffffff";
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(ex, ey - 31, 8.5, 0, Math.PI * 2);
    ctx.fillStyle = "#ffffff";
    ctx.fill();
  }

  logo(ctx, 40, 40);
  // Stijl rechtsboven.
  ctx.font = `600 28px ${FONT}`;
  const sw = ctx.measureText(text.style).width + 48;
  ctx.save();
  ctx.shadowColor = "rgba(0,0,0,0.2)";
  ctx.shadowBlur = 14;
  roundRect(ctx, W - 40 - sw, 52, sw, 54, 27);
  ctx.fillStyle = C.greenSoft;
  ctx.fill();
  ctx.restore();
  ctx.fillStyle = C.greenDark;
  ctx.textBaseline = "middle";
  ctx.fillText(text.style, W - 40 - sw + 24, 80);

  // Kaart onderaan, die over de kaart heen valt.
  const top = MAP_H - 44;
  ctx.save();
  ctx.shadowColor = "rgba(0,0,0,0.18)";
  ctx.shadowBlur = 30;
  ctx.shadowOffsetY = -6;
  roundRect(ctx, 0, top, W, H - top, [44, 44, 0, 0]);
  ctx.fillStyle = "#ffffff";
  ctx.fill();
  ctx.restore();

  const P = 60;
  let y = top + 52;
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = C.ink;
  ctx.font = `700 50px ${FONT}`;
  y += 40;
  ctx.fillText(ellipsis(ctx, text.title, W - 2 * P), P, y);

  y += 62;
  ctx.font = `700 46px ${FONT}`;
  ctx.fillStyle = C.green;
  ctx.fillText(text.time, P, y);
  let x = P + ctx.measureText(text.time).width + 20;
  ctx.font = `500 32px ${FONT}`;
  ctx.fillStyle = C.muted;
  ctx.fillText(text.distance, x, y);
  x += ctx.measureText(text.distance).width + 14;
  if (text.compare) ctx.fillText(ellipsis(ctx, `· ${text.compare}`, W - P - x), x, y);

  if (text.story) {
    ctx.font = `400 30px ${FONT}`;
    ctx.fillStyle = "#2b2f2b";
    y += 10;
    for (const line of wrap(ctx, text.story, W - 2 * P, 2)) {
      y += 44;
      ctx.fillText(line, P, y);
    }
  }

  // Kenmerken als pillen (zoveel als er passen op één regel).
  if (text.chips.length) {
    y += 30;
    ctx.font = `600 25px ${FONT}`;
    let cx = P;
    text.chips.slice(0, 4).forEach((chip, i) => {
      const w = ctx.measureText(chip).width + 40;
      if (cx + w > W - P) return;
      roundRect(ctx, cx, y, w, 48, 24);
      ctx.fillStyle = i === 0 ? C.greenSoft : "#f1f2ef";
      ctx.fill();
      ctx.fillStyle = i === 0 ? C.greenDark : C.ink;
      ctx.textBaseline = "middle";
      ctx.fillText(chip, cx + 20, y + 25);
      ctx.textBaseline = "alphabetic";
      cx += w + 12;
    });
  }

  // Onderbalk: QR-code + "Open in ViaVia".
  const barY = H - 210;
  ctx.fillStyle = C.line;
  ctx.fillRect(P, barY, W - 2 * P, 2);
  const qrSize = 150;
  try {
    const QR = await import("qrcode");
    const qr = document.createElement("canvas");
    await QR.toCanvas(qr, text.link, { margin: 0, width: qrSize, color: { dark: C.ink, light: "#ffffff" }, errorCorrectionLevel: "M" });
    ctx.drawImage(qr, P, barY + 30, qrSize, qrSize);
  } catch {}
  const tx = P + qrSize + 36;
  ctx.fillStyle = C.ink;
  ctx.font = `700 40px ${FONT}`;
  ctx.fillText(text.open, tx, barY + 92);
  ctx.font = `500 26px ${FONT}`;
  ctx.fillStyle = C.muted;
  ctx.fillText(ellipsis(ctx, text.openSub, W - P - tx), tx, barY + 134);
  ctx.fillStyle = C.green;
  ctx.font = `600 26px ${FONT}`;
  ctx.fillText(ellipsis(ctx, text.link.replace(/^https?:\/\//, ""), W - P - tx), tx, barY + 172);

  return new Promise((resolve, reject) => c.toBlob((b) => (b ? resolve(b) : reject(new Error("toBlob failed"))), "image/png"));
}
