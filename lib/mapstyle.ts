/**
 * Eigen kaartstijlen op de vector-tiles van OpenFreeMap (OpenMapTiles-schema).
 * Eén generator, zes thema's: Standaard (licht/donker), Snoepland, Legoland,
 * Zombieland, Space en Explore (Standaard + mist, zie MapView).
 *
 * Patronen (noppen, hagelslag, sterren, viezigheid) worden in de browser
 * getekend, zie lib/patterns.ts.
 */
import type { StyleSpecification, LayerSpecification, ExpressionSpecification, FilterSpecification } from "maplibre-gl";

export type MapTheme = "standard" | "satellite" | "candy" | "lego" | "zombie" | "space" | "explore" | "drive" | "clean3d";
export const MAP_THEMES: MapTheme[] = ["standard", "satellite", "explore", "candy", "lego", "zombie", "space", "drive", "clean3d"];

/**
 * Luchtfoto's: Esri World Imagery (wereldwijd, met bronvermelding). Gebruik volgens de
 * voorwaarden van Esri; zie README. Andere bron? Vervang alleen deze URL en de vermelding.
 */
const SATELLITE_TILES = "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}";
const SATELLITE_ATTRIBUTION = "Luchtfoto's © Esri, Maxar, Earthstar Geographics";

/** 3D rijden: navigeren in de derde persoon, achter je eigen auto. */
export const DRIVE_THEMES: MapTheme[] = ["clean3d", "drive"];
export const isDriveTheme = (t: MapTheme) => DRIVE_THEMES.includes(t);

/** Thema's waarin de gebouwen altijd 3D zijn (niet alleen tijdens navigeren). */
export const ALWAYS_3D: MapTheme[] = ["lego", "drive", "clean3d"];

/**
 * Breedte in echte meters (op Nederlandse breedtegraad), als lijndikte-expressie.
 * Ver uitgezoomd houden we een minimum in pixels, zodat wegen zichtbaar blijven.
 * Nodig voor de rij-weergave, waar de camera vlak achter de auto hangt.
 */
const MPP0 = 96378; // meter per pixel op zoom 0, × cos(52°)
export function metres(m: number, minPx = 0.5): ExpressionSpecification {
  const px = (zz: number) => (m * 2 ** zz) / MPP0;
  return [
    "interpolate",
    ["exponential", 2],
    ["zoom"],
    6, Math.max(minPx * 0.4, px(6)),
    13, Math.max(minPx, px(13)),
    16, Math.max(minPx, px(16)),
    24, px(24),
  ] as unknown as ExpressionSpecification;
}

const OFM_SOURCE = "https://tiles.openfreemap.org/planet";
const OFM_GLYPHS = "https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf";

/** Reserve als OpenFreeMap hapert: kant-en-klare CARTO-stijlen (zonder thema). */
export const FALLBACK_STYLES = {
  light: "https://basemaps.cartocdn.com/gl/positron-gl-style/style.json",
  dark: "https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json",
};

interface Palette {
  background: string;
  backgroundPattern?: string;
  residential: string;
  park: string;
  wood: string;
  grass: string;
  farmland: string;
  sand: string;
  ice: string;
  wetland: string;
  water: string;
  waterPattern?: string;
  waterway: string;
  building: string;
  buildingLine: string;
  /** Kleuren voor 3D-gebouwen; meerdere = afwisselend (Lego). */
  extrusion: string[];
  extrusionOpacity: number;
  motorway: string;
  motorwayCase: string;
  major: string;
  majorCase: string;
  minor: string;
  minorCase: string;
  service: string;
  rail: string;
  boundary: string;
  /** Witte middenstreep (Lego). */
  centerLine?: string;
  /** Gloed rond grote wegen (Space). */
  roadGlow?: string;
  /**
   * Blokjes-thema: patronen per vlak (noppenplaten), bakstenen op de gebouwen,
   * wegen als gladde tegels met naden, en gebouwhoogtes in hele stenen.
   */
  patterns?: Partial<Record<"residential" | "park" | "grass" | "wood" | "farmland" | "sand" | "ice", string>>;
  extrusionPatterns?: string[];
  /** Daken als aparte laag bovenop de muren (Blokjes): noppen in een dakkleur. */
  roofPatterns?: string[];
  /** Daken als effen kleur (Strak). */
  roofColors?: string[];
  /** Winkelpuien op de begane grond (Avondstad). */
  shopPatterns?: string[];
  /** Lucht en licht (3D rijden). */
  sky?: Record<string, string | number>;
  light?: { color: string; intensity: number; position: [number, number, number] };
  /** Wegen in de 3D-rijthema's: stoeprand, stoep, wegdek en belijning. */
  driveRoad?: { curb: string; walk: string; walkPattern?: string; road: string; roadPattern?: string; center: string; centerDash?: boolean; edge: string };
  blockyHeights?: boolean;
  roadTiles?: boolean;
  /** Wegen breder tekenen (Blokjes: wegplaten zijn breed). */
  roadScale?: number;
  /** Donkere naad langs de buitenkant van de stoep (Blokjes). */
  roadEdge?: string;
  /** Halo-kleur voor waternamen (als die anders wegvalt). */
  waterLabelHalo?: string;
  label: string;
  labelMajor: string;
  labelHalo: string;
  waterLabel: string;
  uppercasePlaces?: boolean;
}

/** Kleuren van de route-lijn per thema. */
export interface RouteColors {
  line: string;
  casing: string;
  traveled: string;
  glow?: string;
  /** Streepjes bovenop de lijn (zuurstok in Snoepland). */
  stripe?: string;
  fastest: string;
  fastestCase: string;
}

const STANDARD_LIGHT: Palette = {
  background: "#f3f4f1",
  residential: "#eceeea",
  park: "#d4e9cf",
  wood: "#c6e1be",
  grass: "#dcecd5",
  farmland: "#f1f2ea",
  sand: "#f3ecd6",
  ice: "#f7f9f9",
  wetland: "#d3e8dc",
  water: "#a9d3ea",
  waterway: "#9ccbe4",
  building: "#e3e4df",
  buildingLine: "#d4d6d0",
  extrusion: ["#e4e5e0"],
  extrusionOpacity: 0.8,
  motorway: "#f8d98f",
  motorwayCase: "#d8b25c",
  major: "#ffffff",
  majorCase: "#cfd2cb",
  minor: "#ffffff",
  minorCase: "#dfe1dc",
  service: "#fafbf9",
  rail: "#b7bab4",
  boundary: "#a3a79f",
  label: "#4b514b",
  labelMajor: "#23272a",
  labelHalo: "#ffffff",
  waterLabel: "#3a6f8f",
};

const STANDARD_DARK: Palette = {
  background: "#171a19",
  residential: "#1c201f",
  park: "#18291f",
  wood: "#17271d",
  grass: "#1a2a20",
  farmland: "#1b1e1c",
  sand: "#26251f",
  ice: "#222727",
  wetland: "#18271f",
  water: "#102a3a",
  waterway: "#143547",
  building: "#23272a",
  buildingLine: "#2b3033",
  extrusion: ["#282d2f"],
  extrusionOpacity: 0.85,
  motorway: "#5d5234",
  motorwayCase: "#121413",
  major: "#3a3f3e",
  majorCase: "#121413",
  minor: "#2f3433",
  minorCase: "#141716",
  service: "#272b2b",
  rail: "#454a49",
  boundary: "#5a605d",
  label: "#a3aaa6",
  labelMajor: "#dde2df",
  labelHalo: "#171a19",
  waterLabel: "#6d9cb8",
};

const CANDY: Palette = {
  background: "#ffe4ef",
  backgroundPattern: "candy-sprinkles",
  residential: "#ffd9e8",
  park: "#c6f6d6",
  wood: "#a5eac0",
  grass: "#cff7dc",
  farmland: "#fff1c2",
  sand: "#ffe9b3",
  ice: "#ffffff",
  wetland: "#c7f0e6",
  water: "#87d9ff",
  waterway: "#87d9ff",
  building: "#ffc1da",
  buildingLine: "#ff9cc6",
  extrusion: ["#ffb3d1", "#cdb6ff", "#b3ecff", "#fff0a8", "#b6ffd8"],
  extrusionOpacity: 0.9,
  motorway: "#ff6fae",
  motorwayCase: "#c2185b",
  major: "#ffd1e6",
  majorCase: "#ff6fae",
  minor: "#ffffff",
  minorCase: "#ff9cc6",
  service: "#fff5fa",
  rail: "#8a4b2e",
  boundary: "#d16aa3",
  label: "#8f1552",
  labelMajor: "#6d0f3e",
  labelHalo: "#ffffff",
  waterLabel: "#0b6f9e",
};

/**
 * Blokjes: een bouwsteen-diorama van bovenaf. Groene grondplaat met noppen,
 * grijze wegplaten met stoepen en witte streepjes, water met zandranden,
 * huisjes met witte of grijze muren met raampjes en een gekleurd noppendak,
 * en boompjes langs parken en straten. Patronen: lib/patterns.ts.
 */
const LEGO: Palette = {
  background: "#4a9c45",
  backgroundPattern: "brick-plate-green",
  residential: "#a0a5a9",
  park: "#62b34f",
  wood: "#237841",
  grass: "#62b34f",
  farmland: "#a5c832",
  sand: "#e4cd9e",
  ice: "#f2f3f2",
  wetland: "#3e9c8c",
  water: "#1e6fd1",
  waterPattern: "brick-plate-blue",
  waterway: "#1e6fd1",
  patterns: {
    // Bebouwing alleen uitgezoomd als grijze plaat (zodat je dorpen ziet); ingezoomd groen, zoals de foto.
    residential: "brick-plate-grey",
    park: "brick-plate-lightgreen",
    grass: "brick-plate-lightgreen",
    wood: "brick-trees",
    farmland: "brick-plate-lime",
    sand: "brick-plate-tan",
    ice: "brick-plate-white",
  },
  building: "#585a55",
  buildingLine: "#2f312e",
  extrusion: ["#f2f3f2", "#a0a5a9", "#e4cd9e", "#f2cd37"],
  extrusionPatterns: ["brick-wall-white", "brick-wall-grey", "brick-wall-tan", "brick-wall-white", "brick-wall-yellow"],
  roofPatterns: ["brick-roof-red", "brick-roof-blue", "brick-roof-yellow", "brick-roof-red", "brick-roof-white", "brick-roof-blue", "brick-roof-orange"],
  extrusionOpacity: 1,
  blockyHeights: true,
  // Wegen: grijze wegplaten met lichte stoep, donkere naad en witte streepjes.
  motorway: "#858a8e",
  motorwayCase: "#c3c7ca",
  major: "#979c9f",
  majorCase: "#c3c7ca",
  minor: "#979c9f",
  minorCase: "#c3c7ca",
  service: "#a9adb0",
  rail: "#6c6e68",
  boundary: "#ffffff",
  centerLine: "#ffffff",
  roadTiles: true,
  // Wegplaten breed, zoals in een diorama (echte wegen zouden op deze schaal te smal ogen).
  roadScale: 2,
  roadEdge: "#6c6e68",
  label: "#1b2a34",
  labelMajor: "#000000",
  labelHalo: "#ffffff",
  waterLabel: "#ffffff",
  waterLabelHalo: "#155aad",
  uppercasePlaces: true,
};

/**
 * Avondstad: een stad bij zonsondergang zoals in een klassieke 3D-stadsgame.
 * Zanderige grond, olijfgroen gras, donker asfalt met een gele dubbele middenstreep
 * en witte kantstrepen, betonnen stoepen, gevels van stucwerk met (deels verlichte)
 * ramen en platte daken. Licht en lucht: laag, warm oranje zonlicht en nevel.
 */
const DRIVE: Palette = {
  background: "#a58d62",
  backgroundPattern: "sa-ground",
  residential: "#a58d62",
  park: "#6f7a3d",
  wood: "#55622f",
  grass: "#6f7a3d",
  farmland: "#9a8f57",
  sand: "#c4a874",
  ice: "#e8e2d4",
  wetland: "#5f7347",
  water: "#3c6a74",
  waterPattern: "sa-water",
  waterway: "#3c6a74",
  // Woonwijken: grasveldjes (half doorschijnend over het zand), zoals de buitenwijken in de game.
  patterns: { residential: "sa-grass", park: "sa-grass", grass: "sa-grass", wood: "sa-wood", farmland: "sa-dirt", sand: "sa-dirt" },
  building: "#4a4038",
  buildingLine: "#3a322b",
  extrusion: ["#d3bf98", "#c9a183", "#9eab92", "#d7b98a", "#a9a397"],
  extrusionPatterns: ["sa-wall-beige", "sa-wall-peach", "sa-wall-sage", "sa-wall-sand", "sa-wall-grey"],
  roofPatterns: ["sa-roof-tar", "sa-roof-grey", "sa-roof-tar"],
  extrusionOpacity: 1,
  motorway: "#4f4c48",
  motorwayCase: "#b8ad94",
  major: "#4f4c48",
  majorCase: "#b8ad94",
  minor: "#4f4c48",
  minorCase: "#b8ad94",
  service: "#5a5650",
  rail: "#5a4a3c",
  boundary: "#7a6a4a",
  label: "#2b241c",
  labelMajor: "#1a140e",
  labelHalo: "#f2dcb0",
  waterLabel: "#e8f2f0",
  waterLabelHalo: "#2c4f57",
  driveRoad: { curb: "#6e6455", walk: "#b8ad94", walkPattern: "sa-concrete", road: "#4f4c48", roadPattern: "sa-asphalt", center: "#d8ae3a", edge: "#e9e4d6" },
  shopPatterns: ["sa-shop-red", "sa-shop-green", "sa-shop-blue"],
  // Laag, warm zonlicht van links achter; oranje lucht en dikke warme nevel aan de horizon.
  light: { color: "#ffcf8f", intensity: 0.5, position: [1.15, 250, 62] },
  sky: { "sky-color": "#d7894a", "horizon-color": "#f6c07a", "fog-color": "#e9a866", "sky-horizon-blend": 0.75, "horizon-fog-blend": 0.85, "fog-ground-blend": 0.35, "atmosphere-blend": 0 },
};

/** Avondstad bij nacht: dezelfde stad, donkerblauw, met verlichte ramen en een paarse gloed aan de horizon. */
const night = (id?: string) => (id ? `${id}-night` : undefined);
const DRIVE_NIGHT: Palette = {
  ...DRIVE,
  background: "#262a3a",
  backgroundPattern: night(DRIVE.backgroundPattern),
  waterPattern: night(DRIVE.waterPattern),
  patterns: Object.fromEntries(Object.entries(DRIVE.patterns!).map(([k, v]) => [k, night(v)])),
  extrusionPatterns: DRIVE.extrusionPatterns!.map((x) => night(x)!),
  roofPatterns: DRIVE.roofPatterns!.map((x) => night(x)!),
  shopPatterns: DRIVE.shopPatterns!.map((x) => night(x)!),
  building: "#1c1e28",
  buildingLine: "#141620",
  driveRoad: { curb: "#2a2b33", walk: "#4a4a50", walkPattern: "sa-concrete-night", road: "#22232a", roadPattern: "sa-asphalt-night", center: "#a08435", edge: "#8d8f99" },
  label: "#c9cde0",
  labelMajor: "#eef0f8",
  labelHalo: "#1b1e2c",
  waterLabel: "#9fc0d8",
  waterLabelHalo: "#121a2a",
  light: { color: "#8fa6ff", intensity: 0.28, position: [1.15, 230, 50] },
  sky: { "sky-color": "#0a1030", "horizon-color": "#4b2f62", "fog-color": "#221d3a", "sky-horizon-blend": 0.7, "horizon-fog-blend": 0.8, "fog-ground-blend": 0.4, "atmosphere-blend": 0 },
};

/**
 * Strak: 3D rijden zoals Avondstad, maar rustig en professioneel. Heldere dag,
 * lichte effen vlakken zonder textuur, witte gebouwen met een iets donkerder dak,
 * lichtgrijze wegen met witte belijning. Alle aandacht gaat naar de route.
 */
const CLEAN: Palette = {
  background: "#e9e7e2",
  residential: "#e5e3dd",
  park: "#d2e5c7",
  wood: "#c2dcb4",
  grass: "#d6e8cc",
  farmland: "#edece4",
  sand: "#f0e7d1",
  ice: "#fafafa",
  wetland: "#d0e3d7",
  water: "#a9d0e8",
  waterway: "#a9d0e8",
  building: "#d6d5d1",
  buildingLine: "#c9c8c3",
  extrusion: ["#f7f7f5", "#f2f2ef", "#f9f8f6"],
  roofColors: ["#e3e3df", "#dedfdb"],
  extrusionOpacity: 1,
  motorway: "#c4c8cd",
  motorwayCase: "#f6f5f2",
  major: "#c9ccd1",
  majorCase: "#f6f5f2",
  minor: "#cdd0d4",
  minorCase: "#f6f5f2",
  service: "#d6d8db",
  rail: "#bdbab3",
  boundary: "#b8b5ad",
  label: "#4b514b",
  labelMajor: "#23272a",
  labelHalo: "#ffffff",
  waterLabel: "#3a6f8f",
  driveRoad: { curb: "#cbc8c0", walk: "#f6f5f2", road: "#c9ccd1", center: "#ffffff", centerDash: true, edge: "#ffffff" },
  // Heldere dag: zacht wit licht van linksboven, lichtblauwe lucht met een witte horizon.
  light: { color: "#ffffff", intensity: 0.32, position: [1.3, 210, 40] },
  sky: { "sky-color": "#9cc8ee", "horizon-color": "#eef4fa", "fog-color": "#f1f4f7", "sky-horizon-blend": 0.6, "horizon-fog-blend": 0.75, "fog-ground-blend": 0.55, "atmosphere-blend": 0 },
};

/** Strak in donkere modus: antraciet, rustig, gedimde belijning; de groene route blijft het helderst. */
const CLEAN_DARK: Palette = {
  ...CLEAN,
  background: "#16191e",
  residential: "#191c21",
  park: "#1a2a21",
  wood: "#18261e",
  grass: "#1b2b22",
  farmland: "#1a1d21",
  sand: "#24231f",
  ice: "#2a2d31",
  wetland: "#18261f",
  water: "#0f2233",
  waterway: "#0f2233",
  building: "#2a2e34",
  buildingLine: "#23272c",
  extrusion: ["#3a3f47", "#363b43", "#3d424a"],
  roofColors: ["#2e3238", "#2b2f35"],
  label: "#a3aaa6",
  labelMajor: "#dde2df",
  labelHalo: "#16191e",
  waterLabel: "#6d9cb8",
  driveRoad: { curb: "#3a3e44", walk: "#24272c", road: "#2e3238", center: "#aab0b8", centerDash: true, edge: "#8d939b" },
  light: { color: "#cdd8ff", intensity: 0.22, position: [1.3, 210, 40] },
  sky: { "sky-color": "#0d1526", "horizon-color": "#26344a", "fog-color": "#1b2333", "sky-horizon-blend": 0.6, "horizon-fog-blend": 0.75, "fog-ground-blend": 0.5, "atmosphere-blend": 0 },
};

const ZOMBIE: Palette = {
  background: "#262a22",
  backgroundPattern: "zombie-grime",
  residential: "#2b2f27",
  park: "#2c3824",
  wood: "#212d19",
  grass: "#2a3423",
  farmland: "#2f3126",
  sand: "#38352a",
  ice: "#3a3d38",
  wetland: "#24332a",
  water: "#1b3a32",
  waterway: "#23493f",
  building: "#1f211c",
  buildingLine: "#151612",
  extrusion: ["#25271f", "#2d2f27", "#1d1f18"],
  extrusionOpacity: 0.95,
  motorway: "#57544a",
  motorwayCase: "#13140f",
  major: "#4a4940",
  majorCase: "#13140f",
  minor: "#3b3b34",
  minorCase: "#17180f",
  service: "#33332d",
  rail: "#5b4a3a",
  boundary: "#7a1020",
  label: "#8fa07c",
  labelMajor: "#b7c7a3",
  labelHalo: "#141610",
  waterLabel: "#5fa38a",
  uppercasePlaces: true,
};

const SPACE: Palette = {
  background: "#060a1c",
  backgroundPattern: "space-stars",
  residential: "#0a1030",
  park: "#0d1740",
  wood: "#0b1438",
  grass: "#0c163c",
  farmland: "#0a1133",
  sand: "#141a44",
  ice: "#1b2258",
  wetland: "#0c1a40",
  water: "#1c0f48",
  waterway: "#2a1866",
  building: "#111a46",
  buildingLine: "#2a3b9a",
  extrusion: ["#17235f", "#1f2f7c", "#283c99"],
  extrusionOpacity: 0.9,
  motorway: "#b48cff",
  motorwayCase: "#060a1c",
  major: "#3de8ff",
  majorCase: "#060a1c",
  minor: "#2a3c8a",
  minorCase: "#060a1c",
  service: "#1f2c66",
  rail: "#3a4a99",
  boundary: "#5b3fc4",
  roadGlow: "#3de8ff",
  label: "#a9b8ff",
  labelMajor: "#e2e8ff",
  labelHalo: "#060a1c",
  waterLabel: "#c19bff",
  uppercasePlaces: true,
};

export function paletteFor(theme: MapTheme, dark: boolean): Palette {
  switch (theme) {
    case "candy":
      return CANDY;
    case "lego":
      return LEGO;
    case "drive":
      return dark ? DRIVE_NIGHT : DRIVE;
    case "clean3d":
      return dark ? CLEAN_DARK : CLEAN;
    case "zombie":
      return ZOMBIE;
    case "space":
      return SPACE;
    default:
      return dark ? STANDARD_DARK : STANDARD_LIGHT;
  }
}

export function routeColors(theme: MapTheme, dark: boolean): RouteColors {
  switch (theme) {
    case "satellite":
      // Fel groen met witte rand: goed zichtbaar op zowel bos als akkers en daken.
      return { line: "#1fd18c", casing: "#ffffff", traveled: "#b8c0bc", fastest: "#e6ebef", fastestCase: "#3c4650" };
    case "candy":
      return { line: "#e8174b", casing: "#ffffff", stripe: "#ffffff", traveled: "#e9b4c6", fastest: "#b98aa3", fastestCase: "#ffffff" };
    case "lego":
      // Rood op zwart: valt op tegen groen, grijs, blauw en de gele snelwegen.
      return { line: "#e3170a", casing: "#1b2a34", traveled: "#8a8d88", fastest: "#f4f4f4", fastestCase: "#3f4240" };
    case "clean3d":
      // Groene gidslijn (huisstijl), strak en zonder gloed.
      return dark
        ? { line: "#2fbf86", casing: "#0b3a2b", traveled: "#4d5553", fastest: "#59625f", fastestCase: "#1d2221" }
        : { line: "#139168", casing: "#0b5c44", traveled: "#a9b0ad", fastest: "#b9bec4", fastestCase: "#8d949b" };
    case "drive":
      // Paars-roze gidslijn op de weg, zoals de route in een game.
      return { line: "#d94cf0", casing: "#5b1470", glow: "#e27bff", traveled: "#8a7c6a", fastest: "#cfc2a6", fastestCase: "#5a4d3c" };
    case "zombie":
      return { line: "#c4001f", casing: "#1a0005", glow: "#ff1a3c", traveled: "#4d3d3d", fastest: "#5d6152", fastestCase: "#13140f" };
    case "space":
      return { line: "#ff4fd8", casing: "#2a0b33", glow: "#ff4fd8", traveled: "#3b3f6e", fastest: "#4a5aa8", fastestCase: "#060a1c" };
    default:
      return dark
        ? { line: "#2fbf86", casing: "#0b3a2b", traveled: "#4d5553", fastest: "#59625f", fastestCase: "#1d2221" }
        : { line: "#139168", casing: "#0b5c44", traveled: "#a8b0ab", fastest: "#a9b2b8", fastestCase: "#7d8890" };
  }
}

/* ------------------------------------------------------------------ helpers */

const z = (stops: [number, number][]): ExpressionSpecification =>
  ["interpolate", ["exponential", 1.5], ["zoom"], ...stops.flat()] as unknown as ExpressionSpecification;

const NAME: ExpressionSpecification = ["coalesce", ["get", "name:latin"], ["get", "name"]];

function roadLayers(
  p: Palette,
  prefix: string,
  classes: string[],
  widths: [number, number][],
  fill: string,
  casing: string,
  minzoom = 0,
  opts: { center?: boolean } = {},
): LayerSpecification[] {
  const filter = ["all", ["in", ["get", "class"], ["literal", classes]], ["!=", ["get", "brunnel"], "tunnel"]] as unknown as FilterSpecification;
  if (p.roadScale) widths = widths.map(([zz, w]) => [zz, w * p.roadScale!] as [number, number]);
  const caseWidths = widths.map(([zz, w]) => [zz, w * 1.6 + 1] as [number, number]);
  const layers: LayerSpecification[] = [
    {
      id: `${prefix}-case`,
      type: "line",
      source: "openmaptiles",
      "source-layer": "transportation",
      minzoom,
      filter,
      layout: { "line-cap": "round", "line-join": "round" },
      paint: { "line-color": casing, "line-width": z(caseWidths) },
    },
    {
      id: `${prefix}-fill`,
      type: "line",
      source: "openmaptiles",
      "source-layer": "transportation",
      minzoom,
      filter,
      // Tegels: korte naden in de weg (de rand eronder schemert door). Vanaf z15, anders te druk.
      layout: { "line-cap": p.roadTiles ? "butt" : "round", "line-join": "round" },
      paint: {
        "line-color": fill,
        "line-width": z(widths),
        ...(p.roadTiles
          ? { "line-dasharray": ["step", ["zoom"], ["literal", [1, 0]], 15, ["literal", [7, 0.18]]] as unknown as ExpressionSpecification }
          : {}),
      },
    },
  ];
  if (p.roadEdge) {
    // Donkere naad langs de buitenkant van de stoep: de wegplaat ligt "op" de grondplaat.
    layers.unshift({
      id: `${prefix}-edge`,
      type: "line",
      source: "openmaptiles",
      "source-layer": "transportation",
      minzoom: Math.max(minzoom, 12),
      filter,
      layout: { "line-cap": "butt", "line-join": "round" },
      paint: { "line-color": p.roadEdge, "line-opacity": 0.55, "line-width": z(caseWidths.map(([zz, w]) => [zz, w + 1.6] as [number, number])) },
    });
  }
  if (p.roadTiles) {
    // Glans op de tegels: een smalle lichte streep langs de bovenrand.
    layers.push({
      id: `${prefix}-shine`,
      type: "line",
      source: "openmaptiles",
      "source-layer": "transportation",
      minzoom: Math.max(minzoom, 13),
      filter,
      layout: { "line-cap": "butt", "line-join": "round" },
      paint: {
        "line-color": "#ffffff",
        "line-opacity": 0.22,
        "line-width": z(widths.map(([zz, w]) => [zz, Math.max(0.3, w * 0.18)] as [number, number])),
        "line-offset": z(widths.map(([zz, w]) => [zz, -w * 0.3] as [number, number])),
      },
    });
  }
  if (p.roadGlow && fill === p.major) {
    layers.unshift({
      id: `${prefix}-glow`,
      type: "line",
      source: "openmaptiles",
      "source-layer": "transportation",
      minzoom,
      filter,
      layout: { "line-cap": "round", "line-join": "round" },
      paint: { "line-color": p.roadGlow, "line-width": z(widths.map(([zz, w]) => [zz, w * 5] as [number, number])), "line-blur": z(widths.map(([zz, w]) => [zz, w * 3] as [number, number])), "line-opacity": 0.35 },
    });
  }
  if (p.centerLine && opts.center !== false) {
    layers.push({
      id: `${prefix}-center`,
      type: "line",
      source: "openmaptiles",
      "source-layer": "transportation",
      minzoom: Math.max(minzoom, 14),
      filter,
      layout: { "line-cap": "butt", "line-join": "round" },
      paint: { "line-color": p.centerLine, "line-width": z([[14, 0.8], [18, 2.5]]), "line-dasharray": [3, 3] },
    });
  }
  return layers;
}

/* ------------------------------------------------------------------- stijl */

export function buildStyle(theme: MapTheme, dark: boolean): StyleSpecification {
  if (theme === "satellite") return satelliteStyle(dark);
  const p = paletteFor(theme, dark);
  // Afwisselende kleuren per gebouw: ID en hoogte gemengd (sommige tegels hebben geen bruikbaar ID).
  const pick = (list: string[]): ExpressionSpecification =>
    list.length > 1
      ? ([
          "match",
          [
            "%",
            [
              "round",
              [
                "abs",
                [
                  "+",
                  ["to-number", ["coalesce", ["id"], 0], 0],
                  // 13 en 11: priemgetallen, zodat elke lijstlengte (4–7) gemengd blijft.
                  ["*", 13, ["to-number", ["coalesce", ["get", "render_height"], 8], 8]],
                  ["*", 11, ["to-number", ["coalesce", ["get", "render_min_height"], 0], 0]],
                ],
              ],
            ],
            list.length,
          ],
          ...list.slice(0, -1).flatMap((c, i) => [i, c]),
          list[list.length - 1],
        ] as unknown as ExpressionSpecification)
      : (list[0] as unknown as ExpressionSpecification);
  const extrusionColor = pick(p.extrusion);
  const rawHeight: ExpressionSpecification = ["coalesce", ["get", "render_height"], 8] as unknown as ExpressionSpecification;
  // Blokjes: hoogtes in hele stenen van 5 m, minstens 2 en hoogstens 7 stenen. Bewust wat
  // overdreven, zoals in een diorama: dan zie je de muren met raampjes als je schuin kijkt.
  const height: ExpressionSpecification = p.blockyHeights
    ? (["*", 5, ["max", 2, ["min", 7, ["+", 1, ["round", ["/", rawHeight, 4]]]]]] as unknown as ExpressionSpecification)
    : isDriveTheme(theme)
      ? (["max", 6, rawHeight] as unknown as ExpressionSpecification)
      : rawHeight;
  /** Dak: Blokjes één plaat (1,2 m), 3D rijden een dunne dakrand. */
  const ROOF = isDriveTheme(theme) ? 0.5 : 1.2;
  const wallHeight = ["-", height, ROOF] as unknown as ExpressionSpecification;

  /* ------------------------------------------------ Avondstad: winkelpuien */

  /** Begane grond van hogere panden (≥ 9 m): een winkelpui met etalages en luifel. */
  const SHOP_H = 4.2;
  const driveShops = (): LayerSpecification => ({
    id: "drive-shops",
    type: "fill-extrusion",
    source: "openmaptiles",
    "source-layer": "building",
    minzoom: 13.5,
    filter: [">=", ["coalesce", ["get", "render_height"], 0], 9] as unknown as FilterSpecification,
    paint: {
      "fill-extrusion-pattern": pick(p.shopPatterns ?? ["sa-shop-red", "sa-shop-green", "sa-shop-blue"]),
      "fill-extrusion-base": 0,
      "fill-extrusion-height": SHOP_H,
      "fill-extrusion-opacity": 1,
      "fill-extrusion-vertical-gradient": false,
    },
  });

  /* ------------------------------------------------ Avondstad: wegen */

  /**
   * Een weg zoals in een 3D-stadsgame, in echte meters: stoeprand, betonnen stoep,
   * asfalt met korrel, een gele dubbele middenstreep en witte kantstrepen.
   */
  const driveRoads = (prefix: string, classes: string[], width: number, minzoom: number, o: { center: boolean; edges: boolean }): LayerSpecification[] => {
    const filter = ["all", ["in", ["get", "class"], ["literal", classes]], ["!=", ["get", "brunnel"], "tunnel"]] as unknown as FilterSpecification;
    const base = { type: "line" as const, source: "openmaptiles", "source-layer": "transportation", filter };
    const walk = width >= 7 ? 3 : 1.2; // stoep aan beide kanten
    const r = p.driveRoad!;
    const look = (color: string, pattern?: string) => (pattern ? { "line-pattern": pattern } : { "line-color": color });
    const out: LayerSpecification[] = [
      { ...base, id: `${prefix}-curb`, minzoom, layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": r.curb, "line-width": metres(width + walk * 2 + 0.6, 1.2) } },
      { ...base, id: `${prefix}-case`, minzoom, layout: { "line-cap": "round", "line-join": "round" }, paint: { ...look(r.walk, r.walkPattern), "line-width": metres(width + walk * 2, 1) } },
      { ...base, id: `${prefix}-fill`, minzoom, layout: { "line-cap": "round", "line-join": "round" }, paint: { ...look(r.road, r.roadPattern), "line-width": metres(width, 0.8) } },
    ];
    if (o.center && r.centerDash) {
      // Strak: één witte, gestreepte middenlijn.
      out.push({
        ...base,
        id: `${prefix}-center`,
        minzoom: Math.max(minzoom, 15),
        layout: { "line-cap": "butt", "line-join": "round" },
        paint: { "line-color": r.center, "line-opacity": 0.95, "line-width": metres(0.15, 0.3), "line-dasharray": [12, 10] },
      });
      o = { ...o, center: false };
    }
    if (o.center) {
      for (const side of [-1, 1]) {
        out.push({
          ...base,
          id: `${prefix}-yellow${side > 0 ? "R" : "L"}`,
          minzoom: Math.max(minzoom, 15),
          layout: { "line-cap": "butt", "line-join": "round" },
          paint: { "line-color": r.center, "line-opacity": 0.9, "line-width": metres(0.14, 0.3), "line-offset": metres(0.2 * side, 0) },
        });
      }
    }
    if (o.edges) {
      for (const side of [-1, 1]) {
        out.push({
          ...base,
          id: `${prefix}-edge${side > 0 ? "R" : "L"}`,
          minzoom: Math.max(minzoom, 15),
          layout: { "line-cap": "butt", "line-join": "round" },
          paint: { "line-color": r.edge, "line-opacity": 0.8, "line-width": metres(0.13, 0.3), "line-offset": metres((width / 2 - 0.45) * side, 0) },
        });
      }
    }
    return out;
  };

  /* ------------------------------------------------ Blokjes: extra lagen */

  /** Daken: een plaat met noppen in een dakkleur bovenop elk huisje. */
  const brickRoofs = (): LayerSpecification => ({
    id: "brick-roofs",
    type: "fill-extrusion",
    source: "openmaptiles",
    "source-layer": "building",
    minzoom: 13.5,
    paint: {
      ...(p.roofPatterns ? { "fill-extrusion-pattern": pick(p.roofPatterns) } : { "fill-extrusion-color": pick(p.roofColors!) }),
      "fill-extrusion-base": wallHeight,
      "fill-extrusion-height": height,
      "fill-extrusion-opacity": 1,
      "fill-extrusion-vertical-gradient": true,
    },
  });

  /**
   * Grond: zandranden langs het water, sportvelden (groen met witte lijn),
   * atletiekbanen (rood), speelplaatsen en industrie (zand, als een bouwplaats).
   */
  const brickGround = (): LayerSpecification[] => {
    const landuse = (id: string, classes: string[], pattern: string): LayerSpecification => ({
      id,
      type: "fill",
      source: "openmaptiles",
      "source-layer": "landuse",
      minzoom: 12,
      filter: ["in", ["get", "class"], ["literal", classes]] as unknown as FilterSpecification,
      paint: { "fill-pattern": pattern, "fill-antialias": false },
    });
    return [
      landuse("brick-industrial", ["industrial", "railway", "quarry"], "brick-plate-tan"),
      landuse("brick-playground", ["playground"], "brick-plate-tan"),
      landuse("brick-track", ["track"], "brick-plate-track"),
      landuse("brick-pitch", ["pitch", "stadium"], "brick-plate-lightgreen"),
      {
        id: "brick-pitch-lines",
        type: "line",
        source: "openmaptiles",
        "source-layer": "landuse",
        minzoom: 14,
        filter: ["==", ["get", "class"], "pitch"] as unknown as FilterSpecification,
        paint: { "line-color": "#ffffff", "line-width": z([[14, 0.8], [18, 3]]), "line-opacity": 0.9 },
      },
      {
        // Strand: een rand zandkleurige noppen langs al het water (het water dekt de binnenste helft).
        id: "brick-beach",
        type: "line",
        source: "openmaptiles",
        "source-layer": "water",
        minzoom: 9,
        filter: ["!=", ["get", "brunnel"], "tunnel"] as unknown as FilterSpecification,
        layout: { "line-join": "round" },
        paint: { "line-pattern": "brick-plate-tan", "line-width": z([[9, 4], [12, 12], [15, 28], [18, 48]]) },
      },
    ];
  };

  /**
   * Boompjes langs de randen van parken, grasvelden en bos. (Niet langs straten:
   * daar staan in echte wijken huizen op die plek.) Iconen met botsingscontrole,
   * dus nooit te veel tegelijk.
   */
  const brickTrees = (): LayerSpecification[] => {
    const size = z([[14.5, 0.9], [16, 1.35], [18, 2.1]]);
    const tree = (id: string, sourceLayer: string, filter: unknown, spacing: number, minzoom: number): LayerSpecification => ({
      id,
      type: "symbol",
      source: "openmaptiles",
      "source-layer": sourceLayer,
      minzoom,
      filter: filter as FilterSpecification,
      layout: {
        "symbol-placement": "line",
        "symbol-spacing": spacing,
        "icon-image": "brick-tree",
        "icon-size": size,
        "icon-rotation-alignment": "map",
        "icon-pitch-alignment": "map",
        "icon-ignore-placement": true,
        "icon-padding": 0,
      },
    });
    return [
      tree("brick-trees-park", "park", ["all"], 30, 14.5),
      tree("brick-trees-grass", "landcover", ["in", ["get", "class"], ["literal", ["grass", "wood"]]], 34, 14.5),
    ];
  };

  const fillLandcover = (cls: keyof NonNullable<Palette["patterns"]> | "wetland", color: string, minzoom = 0): LayerSpecification => {
    const pattern = cls !== "wetland" ? p.patterns?.[cls] : undefined;
    return {
      id: `landcover-${cls}`,
      type: "fill",
      source: "openmaptiles",
      "source-layer": "landcover",
      minzoom,
      filter: ["==", ["get", "class"], cls] as unknown as FilterSpecification,
      paint: pattern ? { "fill-pattern": pattern, "fill-antialias": false } : { "fill-color": color, "fill-antialias": false },
    };
  };

  const placeText = (classes: string[], sizes: [number, number][], bold: boolean, minzoom: number, maxzoom = 24): LayerSpecification => ({
    id: `place-${classes[0]}`,
    type: "symbol",
    source: "openmaptiles",
    "source-layer": "place",
    minzoom,
    maxzoom,
    filter: ["in", ["get", "class"], ["literal", classes]] as unknown as FilterSpecification,
    layout: {
      "text-field": NAME,
      "text-font": [bold ? "Noto Sans Bold" : "Noto Sans Regular"],
      "text-size": z(sizes),
      "text-transform": p.uppercasePlaces && bold ? "uppercase" : "none",
      "text-letter-spacing": p.uppercasePlaces && bold ? 0.08 : 0.02,
      "text-max-width": 8,
    },
    paint: {
      "text-color": bold ? p.labelMajor : p.label,
      "text-halo-color": p.labelHalo,
      // Blokjes: dikke witte rand (als een naambordje), anders zacht.
      "text-halo-width": p.roadTiles ? 2.4 : 1.6,
      "text-halo-blur": p.roadTiles ? 0 : 0.5,
    },
  });

  const layers: LayerSpecification[] = [
    p.backgroundPattern
      ? { id: "background", type: "background", paint: { "background-pattern": p.backgroundPattern } }
      : { id: "background", type: "background", paint: { "background-color": p.background } },
    fillLandcover("farmland", p.farmland),
    fillLandcover("grass", p.grass),
    fillLandcover("wood", p.wood),
    fillLandcover("wetland", p.wetland),
    fillLandcover("sand", p.sand),
    fillLandcover("ice", p.ice),
    {
      id: "landuse-residential",
      type: "fill",
      source: "openmaptiles",
      "source-layer": "landuse",
      filter: ["in", ["get", "class"], ["literal", ["residential", "suburb", "neighbourhood"]]] as unknown as FilterSpecification,
      // Met een patroon (noppen, hagelslag, sterren) laten we de ondergrond doorschemeren.
      // Blokjes: een eigen grijze noppenplaat voor de bebouwing.
      paint: p.patterns?.residential
        ? {
            "fill-pattern": p.patterns.residential,
            "fill-antialias": false,
            // Blokjes: uitgezoomd grijs (dorpen herkenbaar), ingezoomd weg. Avondstad: half doorschijnend gras.
            "fill-opacity":
              theme === "drive" ? 0.55 : (["interpolate", ["linear"], ["zoom"], 9, 0.7, 11.5, 0] as unknown as ExpressionSpecification),
          }
        : { "fill-color": p.residential, "fill-opacity": p.backgroundPattern ? 0.3 : 0.8 },
    },
    {
      id: "park",
      type: "fill",
      source: "openmaptiles",
      "source-layer": "park",
      paint: p.patterns?.park ? { "fill-pattern": p.patterns.park, "fill-antialias": false } : { "fill-color": p.park, "fill-opacity": 0.9 },
    },
    ...(theme === "lego" ? brickGround() : []),
    {
      id: "water",
      type: "fill",
      source: "openmaptiles",
      "source-layer": "water",
      filter: ["!=", ["get", "brunnel"], "tunnel"] as unknown as FilterSpecification,
      paint: p.waterPattern ? { "fill-pattern": p.waterPattern } : { "fill-color": p.water },
    },
    {
      id: "waterway",
      type: "line",
      source: "openmaptiles",
      "source-layer": "waterway",
      filter: ["!=", ["get", "brunnel"], "tunnel"] as unknown as FilterSpecification,
      layout: { "line-cap": "round" },
      paint: { "line-color": p.waterway, "line-width": z([[8, 0.5], [14, 2], [18, 6]]) },
    },
    ...(theme === "lego" || isDriveTheme(theme)
      ? ([
          {
            // Schaduw onder de blokjes (naar rechtsonder), zodat ze los van de plaat lijken te staan.
            id: "building-shadow",
            type: "fill",
            source: "openmaptiles",
            "source-layer": "building",
            minzoom: 13.5,
            paint:
              theme === "drive"
                ? { "fill-color": "#2a1a10", "fill-opacity": 0.3, "fill-translate": [2, 3], "fill-translate-anchor": "map" }
                : theme === "clean3d"
                ? { "fill-color": "#5b6066", "fill-opacity": 0.16, "fill-translate": [1.5, 2.5], "fill-translate-anchor": "map" }
                : { "fill-color": "#000000", "fill-opacity": 0.22, "fill-translate": [3, 4], "fill-translate-anchor": "viewport" },
          },
        ] as LayerSpecification[])
      : []),
    ...(theme === "clean3d"
      ? ([
          {
            // Zachte contactschaduw rondom elk gebouw (zoals "ambient occlusion"): gebouwen staan echt op de grond.
            id: "building-ao",
            type: "line",
            source: "openmaptiles",
            "source-layer": "building",
            minzoom: 15,
            paint: { "line-color": dark ? "#000000" : "#4a4f55", "line-opacity": dark ? 0.35 : 0.16, "line-width": metres(2.4, 1), "line-blur": metres(2.4, 1) },
          },
        ] as LayerSpecification[])
      : []),
    {
      id: "building",
      type: "fill",
      source: "openmaptiles",
      "source-layer": "building",
      minzoom: 13.5,
      paint: { "fill-color": p.building, "fill-outline-color": p.buildingLine },
    },
    {
      id: "boundary",
      type: "line",
      source: "openmaptiles",
      "source-layer": "boundary",
      filter: ["all", ["<=", ["get", "admin_level"], 4], ["!=", ["get", "maritime"], 1]] as unknown as FilterSpecification,
      paint: { "line-color": p.boundary, "line-width": z([[3, 0.6], [10, 1.4]]), "line-dasharray": [3, 2], "line-opacity": 0.7 },
    },
    {
      id: "rail",
      type: "line",
      source: "openmaptiles",
      "source-layer": "transportation",
      minzoom: 10,
      filter: ["==", ["get", "class"], "rail"] as unknown as FilterSpecification,
      paint: { "line-color": p.rail, "line-width": z([[10, 0.6], [16, 1.6]]), "line-dasharray": [4, 3] },
    },
    ...(isDriveTheme(theme)
      ? [
          ...driveRoads("road-service", ["service", "track"], 4, 13, { center: false, edges: false }),
          ...driveRoads("road-minor", ["minor"], 7, 11, { center: true, edges: false }),
          ...driveRoads("road-secondary", ["secondary", "tertiary"], 9, 8, { center: true, edges: true }),
          ...driveRoads("road-primary", ["primary", "trunk"], 11, 6, { center: true, edges: true }),
          ...driveRoads("road-motorway", ["motorway"], 15, 5, { center: true, edges: true }),
        ]
      : [
        ...roadLayers(p, "road-service", ["service", "track"], [[13, 0.5], [16, 3], [20, 10]], p.service, p.minorCase, 13),
        ...roadLayers(p, "road-minor", ["minor"], [[11, 0.4], [14, 2.2], [16, 5], [20, 18]], p.minor, p.minorCase, 11),
        ...roadLayers(p, "road-secondary", ["secondary", "tertiary"], [[8, 0.6], [12, 2], [16, 7], [20, 22]], p.major, p.majorCase, 8),
        ...roadLayers(p, "road-primary", ["primary", "trunk"], [[6, 0.6], [10, 1.8], [14, 5], [16, 9], [20, 26]], p.major, p.majorCase, 6),
        ...roadLayers(p, "road-motorway", ["motorway"], [[5, 0.8], [10, 2.4], [14, 6], [16, 10], [20, 28]], p.motorway, p.motorwayCase, 5),
        ]),
    // 3D na de wegen: anders tekent de kaart wegen over de gebouwen heen als je schuin kijkt.
    {
      // 3D-gebouwen; MapView zet ze aan in de navigatiestand (en altijd in Legoland).
      id: "dsr-buildings",
      type: "fill-extrusion",
      source: "openmaptiles",
      "source-layer": "building",
      minzoom: ALWAYS_3D.includes(theme) ? 13.5 : 14.5,
      layout: { visibility: "none" },
      paint: {
        "fill-extrusion-color": extrusionColor,
        ...(p.extrusionPatterns ? { "fill-extrusion-pattern": pick(p.extrusionPatterns) } : {}),
        // Met daken: de muren houden één plaatdikte onder de dakrand op.
        "fill-extrusion-height": p.roofPatterns || p.roofColors ? wallHeight : height,
        "fill-extrusion-base": p.blockyHeights
          ? 0
          : theme === "drive"
            ? // Avondstad: hogere panden beginnen boven de winkelpui (zie "drive-shops").
              (["case", [">=", ["coalesce", ["get", "render_height"], 0], 9], SHOP_H, ["coalesce", ["get", "render_min_height"], 0]] as unknown as ExpressionSpecification)
            : (["coalesce", ["get", "render_min_height"], 0] as unknown as ExpressionSpecification),
        "fill-extrusion-opacity": p.extrusionOpacity,
        "fill-extrusion-vertical-gradient": true,
      },
    },
    ...(theme === "drive" ? [driveShops()] : []),
    ...(p.roofPatterns || p.roofColors ? [brickRoofs()] : []),
    ...(theme === "lego" ? brickTrees() : []),
    {
      id: "water-name",
      type: "symbol",
      source: "openmaptiles",
      "source-layer": "water_name",
      minzoom: 9,
      layout: {
        "text-field": NAME,
        "text-font": ["Noto Sans Italic"],
        "text-size": z([[9, 11], [16, 14]]),
        "symbol-placement": "point",
        "text-max-width": 7,
      },
      paint: { "text-color": p.waterLabel, "text-halo-color": p.waterLabelHalo ?? p.labelHalo, "text-halo-width": 1.2 },
    },
    {
      id: "road-name",
      type: "symbol",
      source: "openmaptiles",
      "source-layer": "transportation_name",
      minzoom: 13,
      layout: {
        "text-field": NAME,
        "text-font": ["Noto Sans Regular"],
        "text-size": z([[13, 10], [17, 13]]),
        "symbol-placement": "line",
        "text-rotation-alignment": "map",
        "text-pitch-alignment": "viewport",
      },
      paint: { "text-color": p.label, "text-halo-color": p.labelHalo, "text-halo-width": 1.4 },
    },
    placeText(["neighbourhood", "suburb", "hamlet"], [[12, 10], [16, 13]], false, 12),
    placeText(["village"], [[10, 11], [15, 15]], false, 10),
    placeText(["town"], [[8, 12], [14, 17]], true, 8),
    placeText(["city"], [[4, 12], [12, 20]], true, 4),
  ];

  return {
    version: 8,
    name: `dsr-${theme}-${dark ? "dark" : "light"}`,
    glyphs: OFM_GLYPHS,
    sources: {
      openmaptiles: { type: "vector", url: OFM_SOURCE, attribution: "© OpenFreeMap © OpenMapTiles © OpenStreetMap" },
    },
    layers,
    // Blokjes: zacht licht van linksboven (mooiere schaduwkanten aan de blokjes) en een blauwe lucht bij schuin kijken.
    // 3D rijden: lucht en licht uit het palet (dag of nacht).
    ...(isDriveTheme(theme) && p.sky && p.light ? { light: { anchor: "map", ...p.light }, sky: p.sky } : {}),
    ...(theme === "lego"
      ? {
          light: { anchor: "viewport", color: "#ffffff", intensity: 0.38, position: [1.2, 220, 35] },
          sky: { "sky-color": "#6fb8f5", "horizon-color": "#d6ecff", "fog-color": "#e8f4ff", "sky-horizon-blend": 0.6, "horizon-fog-blend": 0.7, "fog-ground-blend": 0.85 },
        }
      : {}),
  } as StyleSpecification;
}

/**
 * Stijl voor de minimap (radar) in de rij-weergave: eenvoudig en snel. Groen-grijs
 * land, blauw water, lichte wegen; geen gebouwen en geen namen.
 */
export type RadarVariant = "game" | "game-night" | "clean" | "clean-dark";
export function radarStyle(variant: RadarVariant = "game"): StyleSpecification {
  const c = {
    clean: { bg: "#eceae5", green: "#d3e6c8", water: "#a9d0e8", minor: "#ffffff", major: "#ffffff", motorway: "#fbe6a6", caseC: "#c9c6bf" },
    "clean-dark": { bg: "#1a1d22", green: "#1d2b23", water: "#12283a", minor: "#3a3f46", major: "#4a5058", motorway: "#6b6447", caseC: "" },
    game: { bg: "#5d6b4c", green: "#4f6640", water: "#3d6f92", minor: "#c9c4b4", major: "#e2ddce", motorway: "#e8cf7e", caseC: "" },
    "game-night": { bg: "#232838", green: "#1f2a2a", water: "#1c2c4a", minor: "#6a6c7c", major: "#8a8c9c", motorway: "#9c8a52", caseC: "" },
  }[variant];
  const road = (id: string, classes: string[], color: string, w: [number, number][]): LayerSpecification => ({
    id,
    type: "line",
    source: "openmaptiles",
    "source-layer": "transportation",
    filter: ["in", ["get", "class"], ["literal", classes]] as unknown as FilterSpecification,
    layout: { "line-cap": "round", "line-join": "round" },
    paint: { "line-color": color, "line-width": z(w) },
  });
  return {
    version: 8,
    name: "dsr-radar",
    sources: { openmaptiles: { type: "vector", url: OFM_SOURCE } },
    layers: [
      { id: "bg", type: "background", paint: { "background-color": c.bg } },
      { id: "park", type: "fill", source: "openmaptiles", "source-layer": "park", paint: { "fill-color": c.green } },
      {
        id: "green",
        type: "fill",
        source: "openmaptiles",
        "source-layer": "landcover",
        filter: ["in", ["get", "class"], ["literal", ["grass", "wood"]]] as unknown as FilterSpecification,
        paint: { "fill-color": c.green },
      },
      { id: "water", type: "fill", source: "openmaptiles", "source-layer": "water", paint: { "fill-color": c.water } },
      // Strak: witte wegen met een fijne grijze rand (anders vallen ze weg op de lichte ondergrond).
      ...(c.caseC ? [road("road-case", ["minor", "service", "primary", "secondary", "tertiary", "trunk", "motorway"], c.caseC, [[10, 2], [16, 6.5]])] : []),
      road("minor", ["minor", "service"], c.minor, [[13, 1], [16, 3.5]]),
      road("major", ["primary", "secondary", "tertiary", "trunk"], c.major, [[10, 1.2], [16, 5]]),
      road("motorway", ["motorway"], c.motorway, [[8, 1.4], [16, 6]]),
    ],
  };
}

/**
 * Satelliet: luchtfoto's als ondergrond, met alleen de namen (plaatsen, straten, water)
 * van de standaardkaart erover, in licht op donker zodat ze op elke foto leesbaar zijn.
 */
function satelliteStyle(dark: boolean): StyleSpecification {
  const base = buildStyle("standard", true);
  const labels = base.layers.filter((l) => l.type === "symbol");
  return {
    ...base,
    name: `dsr-satellite-${dark ? "dark" : "light"}`,
    sources: {
      ...base.sources,
      satellite: {
        type: "raster",
        tiles: [SATELLITE_TILES],
        tileSize: 256,
        maxzoom: 19,
        attribution: SATELLITE_ATTRIBUTION,
      },
    },
    layers: [
      { id: "background", type: "background", paint: { "background-color": "#1d2419" } },
      {
        id: "satellite",
        type: "raster",
        source: "satellite",
        paint: {
          "raster-fade-duration": 150,
          // In het donker iets gedimd, zodat het scherm 's avonds niet verblindt.
          "raster-brightness-max": dark ? 0.78 : 1,
          "raster-saturation": dark ? -0.15 : 0.05,
          "raster-contrast": 0.05,
        },
      },
      ...labels,
    ],
  } as StyleSpecification;
}
