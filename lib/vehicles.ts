import type { MapTheme } from "./mapstyle";

/**
 * Voertuigen voor op de kaart, van bovenaf gezien en met de neus naar boven
 * (noorden). MapLibre draait ze mee met je rijrichting.
 */
export type VehicleId = "arrow" | "rover" | "candy" | "lego" | "sedan" | "zombie" | "spaceship";
export const VEHICLES: VehicleId[] = ["arrow", "rover", "sedan", "candy", "lego", "zombie", "spaceship"];

/** Bij elk kaartthema hoort standaard een voertuig. */
export const THEME_VEHICLE: Record<MapTheme, VehicleId> = {
  standard: "arrow",
  satellite: "arrow",
  explore: "rover",
  candy: "candy",
  lego: "lego",
  drive: "sedan",
  clean3d: "sedan",
  zombie: "zombie",
  space: "spaceship",
};

const shadow = `<ellipse cx="32" cy="35" rx="17" ry="26" fill="#000" opacity=".22"/>`;
const wheel = (x: number, y: number, fill = "#1b1b1b") => `<rect x="${x}" y="${y}" width="8" height="13" rx="2.5" fill="${fill}"/>`;

/** Een nop (van bovenaf) voor de blokauto: schaduw, zijkant, bovenvlak en glans. */
const legoStud = (x: number, y: number, top: string, side: string, r: number) =>
  `<circle cx="${x + 0.5}" cy="${y + 0.9}" r="${r}" fill="${side}"/>` +
  `<circle cx="${x}" cy="${y}" r="${r * 0.92}" fill="${top}"/>` +
  `<path d="M${x - r * 0.62} ${y - r * 0.1} A ${r * 0.66} ${r * 0.66} 0 0 1 ${x + r * 0.1} ${y - r * 0.64}" stroke="#fff" stroke-opacity=".6" stroke-width="${r * 0.22}" fill="none" stroke-linecap="round"/>`;
/** Wiel voor de blokauto: zwart met profielstreepjes en een grijze naaf-rand. */
const legoWheel = (x: number, y: number) =>
  `<rect x="${x}" y="${y}" width="10" height="14" rx="2" fill="#1b2a34"/>` +
  `<path d="M${x + 1.5} ${y + 3} H${x + 8.5} M${x + 1.5} ${y + 7} H${x + 8.5} M${x + 1.5} ${y + 11} H${x + 8.5}" stroke="#4f514c" stroke-width="1.2"/>`;

const SVG: Record<VehicleId, string> = {
  /* Navigatiepuck: wit met ViaVia-groen. */
  arrow: `
    <circle cx="32" cy="32" r="30" fill="#139168" opacity=".16"/>
    <circle cx="32" cy="32" r="19" fill="#ffffff" stroke="#ffffff" stroke-width="3"/>
    <circle cx="32" cy="32" r="16.5" fill="#139168"/>
    <path d="M32 21 L40 40 L32 35.5 L24 40 Z" fill="#ffffff" stroke="#ffffff" stroke-width="1.6" stroke-linejoin="round"/>`,

  /* Expeditie-jeep voor Explore. */
  rover: `
    ${shadow}
    ${wheel(13, 12)}${wheel(43, 12)}${wheel(13, 41)}${wheel(43, 41)}
    <rect x="17" y="6" width="30" height="52" rx="6" fill="#b49a5a" stroke="#4d3f1d" stroke-width="2"/>
    <rect x="19.5" y="15" width="25" height="9" rx="2.5" fill="#9cc3cf" stroke="#4d3f1d" stroke-width="1.5"/>
    <rect x="20" y="28" width="24" height="16" rx="2" fill="#a08850" stroke="#4d3f1d" stroke-width="1.2"/>
    <path d="M20 32 H44 M20 36 H44 M20 40 H44" stroke="#4d3f1d" stroke-width="1.2"/>
    <circle cx="32" cy="55" r="5.5" fill="#1b1b1b" stroke="#4d3f1d" stroke-width="1.5"/>
    <circle cx="32" cy="55" r="2" fill="#6b6b6b"/>
    <rect x="19" y="7.5" width="5" height="3" rx="1" fill="#fff3b0"/><rect x="40" y="7.5" width="5" height="3" rx="1" fill="#fff3b0"/>`,

  /* Snoepkar met lolly-wielen, glazuur en een kers. */
  candy: `
    ${shadow}
    <g stroke="#e8174b" stroke-width="1.6" fill="#ffffff">
      <circle cx="15" cy="17" r="6.5"/><circle cx="49" cy="17" r="6.5"/><circle cx="15" cy="47" r="6.5"/><circle cx="49" cy="47" r="6.5"/>
    </g>
    <g fill="none" stroke="#ff6fae" stroke-width="1.8">
      <path d="M15 17 m-3.5 0 a3.5 3.5 0 1 1 3.5 3.5 a2 2 0 1 1 -2 -2"/><path d="M49 17 m-3.5 0 a3.5 3.5 0 1 1 3.5 3.5 a2 2 0 1 1 -2 -2"/>
      <path d="M15 47 m-3.5 0 a3.5 3.5 0 1 1 3.5 3.5 a2 2 0 1 1 -2 -2"/><path d="M49 47 m-3.5 0 a3.5 3.5 0 1 1 3.5 3.5 a2 2 0 1 1 -2 -2"/>
    </g>
    <rect x="18" y="8" width="28" height="50" rx="13" fill="#ff8fc4" stroke="#c2185b" stroke-width="2"/>
    <path d="M19 30 q3 -4 6.5 0 t6.5 0 t6.5 0 t6.5 0 V25 q-3 -5 -6.5 -1 t-6.5 0 t-6.5 0 t-6.5 0 Z" fill="#ffffff"/>
    <g stroke-width="2" stroke-linecap="round">
      <path d="M24 40 l2.5 1.5" stroke="#7fd8ff"/><path d="M36 38 l2 2.5" stroke="#ffd84d"/><path d="M29 47 l3 -1" stroke="#8ff0b5"/><path d="M38 48 l1.5 2.5" stroke="#c49bff"/><path d="M25 50 l2.5 -1.5" stroke="#ffffff"/>
    </g>
    <path d="M32 14 q3 -5 6 -6" stroke="#2e7d32" stroke-width="1.6" fill="none"/>
    <circle cx="32" cy="15" r="4.2" fill="#e8174b"/><circle cx="30.6" cy="13.6" r="1.2" fill="#ffffff" opacity=".8"/>`,

  /*
   * Blokauto: van bouwstenen gemaakt, van bovenaf. Rode bodemplaat met een donkere
   * zijkant (dikte), zwarte wielen met profiel, een gladde motorkap met gele lampjes,
   * een blauwe voorruit, stuur en stoel, en achterop noppen. Een wit randje houdt
   * hem zichtbaar op de rode route.
   */
  lego: `
    <rect x="15" y="9" width="38" height="54" rx="3" fill="#000" opacity=".25"/>
    <g fill="#fff">
      <rect x="7.6" y="9.6" width="12.8" height="16.8" rx="3"/><rect x="43.6" y="9.6" width="12.8" height="16.8" rx="3"/>
      <rect x="7.6" y="39.6" width="12.8" height="16.8" rx="3"/><rect x="43.6" y="39.6" width="12.8" height="16.8" rx="3"/>
      <rect x="13.4" y="3.4" width="37.2" height="58.2" rx="3.5"/>
    </g>
    ${legoWheel(9, 11)}${legoWheel(45, 11)}${legoWheel(9, 41)}${legoWheel(45, 41)}
    <rect x="15" y="5" width="34" height="55" rx="2.5" fill="#8f1206"/>
    <rect x="15" y="5" width="32.5" height="53" rx="2.5" fill="#c91a09"/>
    <rect x="15.8" y="5.8" width="31" height="1.2" rx=".6" fill="#f0604f"/>
    <rect x="18" y="8" width="27" height="9" rx="1.5" fill="#d42a17" stroke="#8f1206" stroke-width=".8"/>
    ${legoStud(21, 12.5, "#f2cd37", "#c9a417", 2.6)}${legoStud(42, 12.5, "#f2cd37", "#c9a417", 2.6)}
    <path d="M18 19.5 H45 L43 26 H20 Z" fill="#7cc4f0" stroke="#05438f" stroke-width=".9" stroke-linejoin="round"/>
    <path d="M21 20.6 H29 L28 22.4 H21.5 Z" fill="#ffffff" opacity=".7"/>
    <rect x="18" y="28" width="27" height="13" rx="1.5" fill="#4f514c"/>
    <circle cx="31.5" cy="31.5" r="3.4" fill="none" stroke="#1b2a34" stroke-width="1.6"/>
    <rect x="26" y="35" width="11" height="5" rx="1" fill="#1b2a34"/>
    ${[46, 53].map((y) => [21.5, 31.5, 41.5].map((x) => legoStud(x, y, "#c91a09", "#8f1206", 3.1)).join("")).join("")}`,

  /* Sedan uit de jaren '80 van bovenaf (hoort bij Avondstad; in 3D rijdt hetzelfde model). */
  sedan: `
    ${shadow}
    ${wheel(14, 12, "#151515")}${wheel(42, 12, "#151515")}${wheel(14, 42, "#151515")}${wheel(42, 42, "#151515")}
    <rect x="18" y="4" width="28" height="57" rx="5" fill="#3f5f45" stroke="#1f3024" stroke-width="1.6"/>
    <rect x="20" y="8" width="24" height="12" rx="2" fill="#4a6d50"/>
    <path d="M20.5 21 H43.5 L41.5 27 H22.5 Z" fill="#1d2328"/>
    <rect x="22" y="27" width="20" height="13" rx="1.5" fill="#466a4c"/>
    <path d="M22.5 40 H41.5 L43 45 H21 Z" fill="#1d2328"/>
    <rect x="20" y="46" width="24" height="11" rx="2" fill="#4a6d50"/>
    <rect x="19.5" y="5" width="6" height="2.4" rx="1" fill="#fff3c4"/><rect x="38.5" y="5" width="6" height="2.4" rx="1" fill="#fff3c4"/>
    <rect x="19.5" y="58" width="6" height="2.4" rx="1" fill="#e0281f"/><rect x="38.5" y="58" width="6" height="2.4" rx="1" fill="#e0281f"/>`,

  /* Roestige zombie-auto met gebarsten ruit, slijm en een hand. */
  zombie: `
    ${shadow}
    ${wheel(13, 12, "#2a2a26")}${wheel(43, 13, "#2a2a26")}${wheel(13, 42, "#2a2a26")}${wheel(43, 41, "#2a2a26")}
    <path d="M23 7 H41 Q47 8 47 15 V52 Q47 58 41 58 H23 Q17 58 17 52 V15 Q17 8 23 7 Z" fill="#5d6b3c" stroke="#262b17" stroke-width="2"/>
    <rect x="17" y="27" width="7" height="14" rx="1" fill="#7b5a3a" stroke="#262b17" stroke-width="1.2"/>
    <g fill="#8a4b20" opacity=".9"><circle cx="40" cy="30" r="3"/><circle cx="37" cy="50" r="2.2"/><circle cx="22" cy="12" r="1.8"/></g>
    <rect x="20" y="15" width="24" height="9" rx="2" fill="#aab9a0" stroke="#262b17" stroke-width="1.2"/>
    <path d="M27 15 L30 19 L28 22 M30 19 L35 18 L38 23 M35 18 L37 15" stroke="#ffffff" stroke-width=".9" fill="none" opacity=".9"/>
    <rect x="21" y="45" width="22" height="7" rx="2" fill="#3a4430"/>
    <path d="M26 7 q1 5 3 3 q1 -2 2 4 q1 3 2 -1 q1 -3 3 2" fill="#7cff4f" opacity=".85"/>
    <path d="M47 34 l6 -2 l1 -3 m-1 3 l3 -1 m-3 1 l3 1 m-3 -1 l2 3" stroke="#9bbf7a" stroke-width="2.2" stroke-linecap="round" fill="none"/>`,

  /* Ruimteschip met knipperende uitlaatvlam. */
  spaceship: `
    <path d="M27 50 Q32 64 37 50 Z" fill="#ff8a3d">
      <animate attributeName="opacity" values="1;.55;1" dur=".35s" repeatCount="indefinite"/>
    </path>
    <path d="M29 50 Q32 58 35 50 Z" fill="#fff3b0"/>
    <path d="M32 11 L50 46 L41 50 L32 44 L23 50 L14 46 Z" fill="#c9cde6" stroke="#262b4d" stroke-width="2" stroke-linejoin="round"/>
    <path d="M32 3 C39 15 40 31 37.5 49 L26.5 49 C24 31 25 15 32 3 Z" fill="#f2f4ff" stroke="#262b4d" stroke-width="2"/>
    <ellipse cx="32" cy="21" rx="3.8" ry="7.5" fill="#3de8ff" stroke="#262b4d" stroke-width="1.4"/>
    <ellipse cx="31" cy="18.5" rx="1.2" ry="2.5" fill="#ffffff" opacity=".7"/>
    <circle cx="18" cy="44" r="2.4" fill="#ff4fd8"/><circle cx="46" cy="44" r="2.4" fill="#ff4fd8"/>
    <path d="M32 33 V45" stroke="#262b4d" stroke-width="1.4"/>`,
};

/** Volledige SVG-markup van een voertuig, `size` pixels breed. */
export function vehicleSvg(id: VehicleId, size = 60): string {
  return `<svg width="${size}" height="${size}" viewBox="0 0 64 64" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">${SVG[id]}</svg>`;
}
