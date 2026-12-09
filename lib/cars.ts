/**
 * Auto's voor de rij-weergave (Avondstad). Alleen gegevens: de 3D-bouwer in
 * lib/drive3d.ts maakt er modellen van, en het keuzemenu tekent er een
 * zijaanzicht van. Alle maten in meters; profielen als [vooruit, omhoog], van
 * de achterbumper naar de voorbumper.
 *
 * Eigen, generieke ontwerpen in de stijl van klassieke Amerikaanse auto's.
 */

export type CarId = "sedan" | "taxi" | "sport" | "pickup" | "lowrider" | "van";
export const CARS: CarId[] = ["sedan", "taxi", "sport", "pickup", "lowrider", "van"];

export interface CarSpec {
  /** Zijprofiel van de carrosserie (gesloten vorm). */
  body: [number, number][];
  /** Ramen: profiel van het glas (iets groter dan de cabine, onder de daklijn). */
  glass: [number, number][];
  width: number;
  wheelR: number;
  wheelW: number;
  /** Positie van achter- en vooras (vooruit, m). */
  axles: [number, number];
  paint: string;
  /** Tweede kleur voor een sierstreep. */
  stripe?: { color: string; z: number; h: number };
  rims: "steel" | "chrome" | "gold" | "black";
  /** Vering: eigenfrequentie (Hz) en demping (0–1). Lager = zachter en meer deinen. */
  springHz: number;
  damping: number;
  /** Hoeveel de carrosserie helt en duikt (1 = normaal). */
  softness: number;
  /** Hoogte van achter- en koplampen. */
  lightZ: number;
  extras?: ("taxi-sign" | "bed" | "spoiler" | "hop")[];
}

export const CAR_SPECS: Record<CarId, CarSpec> = {
  /* Ruime sedan uit de jaren '80. */
  sedan: {
    body: [[-2.45, 0.32], [-2.45, 0.78], [-2.3, 0.94], [-1.3, 0.97], [-0.78, 1.4], [0.42, 1.42], [1.02, 0.99], [2.3, 0.9], [2.45, 0.74], [2.45, 0.32]],
    glass: [[-1.42, 0.95], [-0.86, 1.34], [0.5, 1.36], [1.16, 0.95]],
    width: 1.84,
    wheelR: 0.33,
    wheelW: 0.24,
    axles: [-1.5, 1.45],
    paint: "#46694c",
    rims: "steel",
    springHz: 1.25,
    damping: 0.32,
    softness: 1,
    lightZ: 0.68,
  },
  /* Gele taxi met daklicht en zwarte streep. */
  taxi: {
    body: [[-2.45, 0.32], [-2.45, 0.78], [-2.3, 0.94], [-1.3, 0.97], [-0.78, 1.4], [0.42, 1.42], [1.02, 0.99], [2.3, 0.9], [2.45, 0.74], [2.45, 0.32]],
    glass: [[-1.42, 0.95], [-0.86, 1.34], [0.5, 1.36], [1.16, 0.95]],
    width: 1.84,
    wheelR: 0.33,
    wheelW: 0.24,
    axles: [-1.5, 1.45],
    paint: "#f1c232",
    stripe: { color: "#1c1c1c", z: 0.62, h: 0.1 },
    rims: "steel",
    springHz: 1.3,
    damping: 0.34,
    softness: 1,
    lightZ: 0.68,
    extras: ["taxi-sign"],
  },
  /* Lage sportwagen met lange motorkap, fastback en spoiler. Stug geveerd. */
  sport: {
    body: [[-2.25, 0.28], [-2.25, 0.7], [-2.1, 0.82], [-1.55, 0.86], [-0.5, 1.16], [0.25, 1.18], [0.92, 0.84], [2.12, 0.64], [2.25, 0.5], [2.25, 0.28]],
    glass: [[-1.62, 0.85], [-0.52, 1.11], [0.24, 1.13], [0.98, 0.83]],
    width: 1.92,
    wheelR: 0.34,
    wheelW: 0.3,
    axles: [-1.4, 1.36],
    paint: "#c41e1e",
    stripe: { color: "#f4f4f4", z: 0.5, h: 0.06 },
    rims: "black",
    springHz: 1.9,
    damping: 0.5,
    softness: 0.55,
    lightZ: 0.66,
    extras: ["spoiler"],
  },
  /* Pick-up: hoge cabine, open laadbak, grote wielen. Veert zacht na. */
  pickup: {
    body: [[-2.6, 0.48], [-2.6, 1.02], [-0.58, 1.02], [-0.58, 1.62], [0.38, 1.66], [0.96, 1.16], [2.35, 1.06], [2.5, 0.88], [2.5, 0.48]],
    glass: [[-0.64, 1.12], [-0.64, 1.56], [0.36, 1.6], [1.04, 1.12]],
    width: 1.96,
    wheelR: 0.41,
    wheelW: 0.3,
    axles: [-1.75, 1.6],
    paint: "#2f5f9e",
    stripe: { color: "#efeae0", z: 0.78, h: 0.12 },
    rims: "chrome",
    springHz: 1.05,
    damping: 0.26,
    softness: 1.3,
    lightZ: 0.86,
    extras: ["bed"],
  },
  /* Lange, lage lowrider met gouden velgen. Stuitert als je stilstaat. */
  lowrider: {
    body: [[-2.75, 0.22], [-2.75, 0.68], [-2.6, 0.82], [-1.55, 0.86], [-1.0, 1.28], [0.45, 1.3], [1.1, 0.88], [2.6, 0.78], [2.75, 0.6], [2.75, 0.22]],
    glass: [[-1.64, 0.84], [-1.06, 1.23], [0.52, 1.25], [1.22, 0.85]],
    width: 1.9,
    wheelR: 0.3,
    wheelW: 0.2,
    axles: [-1.7, 1.65],
    paint: "#5b2a86",
    stripe: { color: "#d8b04a", z: 0.6, h: 0.05 },
    rims: "gold",
    springHz: 0.95,
    damping: 0.2,
    softness: 1.4,
    lightZ: 0.6,
    extras: ["hop"],
  },
  /* Busje: hoog en hoekig, deint in bochten. */
  van: {
    body: [[-2.4, 0.4], [-2.4, 2.0], [-2.3, 2.1], [1.2, 2.1], [1.72, 1.4], [2.3, 1.06], [2.4, 0.86], [2.4, 0.4]],
    glass: [[-2.0, 1.34], [-2.0, 1.86], [1.17, 1.86], [1.66, 1.38]],
    width: 1.96,
    wheelR: 0.35,
    wheelW: 0.25,
    axles: [-1.6, 1.55],
    paint: "#e9e6dc",
    stripe: { color: "#c0392b", z: 1.02, h: 0.14 },
    rims: "steel",
    springHz: 1.1,
    damping: 0.3,
    softness: 1.5,
    lightZ: 0.9,
  },
};

/** Zijaanzicht als SVG (voor het keuzemenu), uit hetzelfde profiel als het 3D-model. */
export function carSideSvg(id: CarId, width = 120): string {
  const c = CAR_SPECS[id];
  const sx = (y: number) => (y + 2.9) * 20;
  const sy = (z: number) => (2.3 - z) * 20;
  const path = (pts: [number, number][]) => `M${pts.map(([y, z]) => `${sx(y).toFixed(1)} ${sy(z).toFixed(1)}`).join(" L")} Z`;
  const wheel = (y: number) =>
    `<circle cx="${sx(y)}" cy="${sy(c.wheelR)}" r="${c.wheelR * 20}" fill="#1b1b1b"/><circle cx="${sx(y)}" cy="${sy(c.wheelR)}" r="${c.wheelR * 9}" fill="${
      c.rims === "gold" ? "#d8b04a" : c.rims === "chrome" ? "#d9dde0" : c.rims === "black" ? "#3a3a3a" : "#a9afb5"
    }"/>`;
  const stripe = c.stripe
    ? `<rect x="${sx(c.body[0][0])}" y="${sy(c.stripe.z + c.stripe.h / 2)}" width="${(c.body[c.body.length - 1][0] - c.body[0][0]) * 20}" height="${c.stripe.h * 20}" fill="${c.stripe.color}"/>`
    : "";
  const sign = c.extras?.includes("taxi-sign") ? `<rect x="${sx(-0.35)}" y="${sy(1.62)}" width="14" height="5" rx="1.5" fill="#fff3a8" stroke="#1c1c1c" stroke-width="1"/>` : "";
  const spoiler = c.extras?.includes("spoiler") ? `<path d="M${sx(-2.3)} ${sy(0.98)} L${sx(-1.75)} ${sy(0.98)} L${sx(-1.85)} ${sy(0.86)}" stroke="#1b1b1b" stroke-width="3" fill="none"/>` : "";
  return `<svg width="${width}" height="${Math.round(width * 0.42)}" viewBox="0 0 116 48" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
    <ellipse cx="58" cy="${sy(0) + 1}" rx="54" ry="2.5" fill="#000" opacity=".18"/>
    <path d="${path(c.body)}" fill="${c.paint}" stroke="rgba(0,0,0,.35)" stroke-width="1"/>
    ${stripe}
    <path d="${path(c.glass)}" fill="#26303a"/>
    ${sign}${spoiler}
    ${wheel(c.axles[0])}${wheel(c.axles[1])}
  </svg>`;
}
