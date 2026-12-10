import type { Locale, Poi, StopKind } from "./types";

/**
 * Korte, feitelijke omschrijvingen van plekken. Geen grapjes: wat is het, en waarom
 * is het de moeite waard ("Terras aan het water", "Uitzicht over de Lek").
 */

export interface PlaceContext {
  /** Water binnen ~150 m. */
  water: boolean;
  /** Bos of natuurgebied binnen ~200 m. */
  nature: boolean;
  /** Naam van water of natuur vlakbij. */
  near?: string;
  nearKind?: "water" | "nature";
  /** Afstand tot de route (m). */
  offRoute: number;
  /** Positie langs de route (0..1), voor "halverwege". */
  t?: number;
}

const SIGHT_LABEL: Record<Locale, Record<string, string>> = {
  nl: {
    castle: "Kasteel",
    fort: "Fort",
    manor: "Landgoed",
    ruins: "Ruïne",
    city_gate: "Stadspoort",
    monument: "Monument",
    windmill: "Molen",
    watermill: "Watermolen",
    lighthouse: "Vuurtoren",
    museum: "Museum",
    attraction: "Bezienswaardigheid",
  },
  en: {
    castle: "Castle",
    fort: "Fort",
    manor: "Country estate",
    ruins: "Ruins",
    city_gate: "City gate",
    monument: "Monument",
    windmill: "Windmill",
    watermill: "Watermill",
    lighthouse: "Lighthouse",
    museum: "Museum",
    attraction: "Attraction",
  },
};

const CUISINE_NL: Record<string, string> = {
  italian: "Italiaans",
  pizza: "pizza",
  pancake: "pannenkoeken",
  french: "Frans",
  greek: "Grieks",
  chinese: "Chinees",
  asian: "Aziatisch",
  indian: "Indiaas",
  japanese: "Japans",
  sushi: "sushi",
  thai: "Thais",
  mexican: "Mexicaans",
  spanish: "Spaans",
  turkish: "Turks",
  steak_house: "steakhouse",
  "steak house": "steakhouse",
  seafood: "vis",
  fish: "vis",
  regional: "streekgerechten",
  dutch: "Hollands",
  burger: "burgers",
  vegetarian: "vegetarisch",
  vegan: "veganistisch",
  international: "internationaal",
  tapas: "tapas",
  breakfast: "ontbijt",
  lunch: "lunch",
};

function cuisineLabel(c: string | undefined, locale: Locale) {
  if (!c) return "";
  const key = c.toLowerCase();
  if (locale === "nl") return CUISINE_NL[key] ?? "";
  return key.replace(/^\w/, (m) => m.toUpperCase());
}

/** Naam voor een plek zonder naam in OSM. */
export function fallbackName(poi: Poi, locale: Locale, near?: string, nearKind: "water" | "nature" = "water"): string {
  const nl = locale === "nl";
  switch (poi.fallback) {
    case "peak":
      return nl ? "Heuveltop" : "Hilltop";
    case "ferry":
      return near ? (nl ? `Pont over ${article(near, locale)}` : `${near} ferry`) : nl ? "Autopont" : "Car ferry";
    case "scenic":
      return nl ? "Mooie binnenweg" : "Scenic road";
    case "narrow":
      return nl ? "Smalle binnenweg" : "Narrow back road";
    case "nature":
      return poi.sub === "beach"
        ? nl ? "Strandje" : "Beach"
        : poi.sub === "visitor_centre"
          ? nl ? "Bezoekerscentrum" : "Visitor centre"
          : near
            ? nl ? `Picknickplek bij ${article(near, locale, nearKind)}` : `Picnic spot by ${article(near, locale, nearKind)}`
            : nl ? "Picknickplek" : "Picnic spot";
    default:
      return near ? (nl ? `Uitzichtpunt bij ${article(near, locale, nearKind)}` : `${near} viewpoint`) : nl ? "Uitzichtpunt" : "Viewpoint";
  }
}

/** Waarom deze plek? Eén korte regel. */
export function describe(poi: Poi, ctx: PlaceContext, locale: Locale): string {
  const nl = locale === "nl";
  const d = poi.details;
  const parts: string[] = [];
  switch (poi.kind) {
    case "view":
      if (poi.sub === "peak") parts.push(nl ? "Heuveltop met uitzicht" : "Hilltop with a view");
      else if (ctx.near) parts.push(nl ? `Uitzicht over ${article(ctx.near, locale, ctx.nearKind)}` : `Views over ${article(ctx.near, locale, ctx.nearKind)}`);
      else if (ctx.water) parts.push(nl ? "Uitzicht over het water" : "Views over the water");
      else if (ctx.nature) parts.push(nl ? "Uitzicht over het groen" : "Views over the countryside");
      else parts.push(nl ? "Uitzichtpunt" : "Viewpoint");
      break;
    case "cafe":
      if (poi.sub === "ice_cream") parts.push(nl ? "IJssalon" : "Ice cream");
      else parts.push(nl ? "Koffie en iets lekkers" : "Coffee and something sweet");
      if (d?.terrace && ctx.water) parts.splice(0, 1, nl ? "Terras aan het water" : "Terrace by the water");
      else if (d?.terrace) parts.push(nl ? "met terras" : "with a terrace");
      else if (ctx.water) parts.push(nl ? "aan het water" : "by the water");
      break;
    case "restaurant": {
      const c = cuisineLabel(d?.cuisine, locale);
      parts.push(c ? (nl ? `Restaurant · ${c}` : `${c} restaurant`) : nl ? "Restaurant" : "Restaurant");
      if (d?.terrace && ctx.water) parts.push(nl ? "terras aan het water" : "terrace by the water");
      else if (d?.terrace) parts.push(nl ? "met terras" : "with a terrace");
      else if (ctx.water) parts.push(nl ? "aan het water" : "by the water");
      break;
    }
    case "ferry":
      parts.push(ctx.near ? (nl ? `Overvaren over ${article(ctx.near, locale)}` : `Crossing ${article(ctx.near, locale)}`) : nl ? "Autopont" : "Car ferry");
      break;
    case "sight": {
      const label = SIGHT_LABEL[locale][poi.sub ?? "attraction"] ?? SIGHT_LABEL[locale].attraction;
      parts.push(label);
      if (d?.notable) parts.push(nl ? "bekend in de streek" : "a local landmark");
      break;
    }
    case "scenic":
      parts.push(
        poi.sub === "waterside"
          ? nl ? "Weg langs het water" : "Road along the water"
          : poi.sub === "woodland"
            ? nl ? "Weg door het groen" : "Road through the woods"
            : nl ? "Mooie binnenweg" : "Scenic road",
      );
      break;
    case "narrow":
      parts.push(nl ? "Smalle binnenweg" : "Narrow back road");
      break;
    default:
      break;
  }
  let line = parts.join(nl ? ", " : ", ");
  if (ctx.offRoute > 250) line += ` · ${offRouteText(ctx.offRoute, locale)}`;
  return line;
}

function offRouteText(m: number, locale: Locale) {
  const v = m < 1000 ? `${Math.round(m / 50) * 50} m` : `${(m / 1000).toFixed(1).replace(".", locale === "nl" ? "," : ".")} km`;
  return locale === "nl" ? `${v} van de snelste weg` : `${v} off the direct road`;
}

/**
 * Lidwoord bij een naam van water of natuur ("de Lek", "het IJsselmeer",
 * "the River Thames"). Klopt niet altijd, maar meestal wel.
 */
export function article(name: string, locale: Locale, kind: "water" | "nature" = "water"): string {
  if (/^(de|het|the|le|la|les|der|die|das|'t)\s/i.test(name)) return name;
  const words = name.trim().split(/\s+/);
  const last = words[words.length - 1].toLowerCase();
  if (locale === "en") {
    // Rivieren en kanalen met "the"; meren ("Lake …") en gebieden zonder.
    if (kind === "nature") return /^(forest|woods|park|heath|reserve)$/.test(last) && words.length > 1 && !/forest$/i.test(name) ? `the ${name}` : name;
    return /^lake\s/i.test(name) || /(lake|reservoir|water)$/i.test(last) ? name : `the ${name}`;
  }
  const het = /(meer|kanaal|bos|park|gebied|ven|veen|water|diep|gat|wad|duin|ij|reservaat|landgoed|woud|wold)$/.test(last) && !/(bossen|duinen|plassen|meren|venen)$/.test(last);
  if (/^(nationaal|natuurgebied|landgoed|natuurreservaat)$/i.test(words[0])) return `het ${name}`;
  // Landgoednamen ("Amelisweerd", "Meijendel", "Elswout") zonder lidwoord; de rest meestal met "de" (de Veluwe, de Biesbosch).
  if (kind === "nature" && !het && /(weerd|dal|del|oord|horst|stein|burg|wijk|loo|rode|hof|hoven|gaarde|daal|wout|enk)$/.test(last)) return name;
  return het ? `het ${name}` : `de ${name}`;
}

/** Korte label per soort (voor chips en kaartlabels). */
export const KIND_ORDER: StopKind[] = ["custom", "ferry", "view", "sight", "cafe", "restaurant", "water", "nature", "scenic", "narrow"];

/* ------------------------------------------------------------ Waarom deze stop? */

const DAYS: Record<Locale, Record<string, string>> = {
  nl: { Mo: "ma", Tu: "di", We: "wo", Th: "do", Fr: "vr", Sa: "za", Su: "zo", PH: "feestdagen", off: "gesloten" },
  en: { Mo: "Mon", Tu: "Tue", We: "Wed", Th: "Thu", Fr: "Fri", Sa: "Sat", Su: "Sun", PH: "holidays", off: "closed" },
};

/** OSM-openingstijden leesbaar maken ("Mo-Su 10:00-18:00" → "ma–zo 10:00–18:00"). */
export function formatHours(raw: string, locale: Locale): string {
  if (raw.trim() === "24/7") return locale === "nl" ? "Altijd open" : "Open 24/7";
  return raw
    .replace(/\b(Mo|Tu|We|Th|Fr|Sa|Su|PH|off)\b/g, (m) => DAYS[locale][m] ?? m)
    .replace(/(\d)-(\d)/g, "$1–$2")
    .replace(/([a-z]{2,3})-([a-z]{2,3})/gi, "$1–$2")
    .replace(/;\s*/g, " · ");
}

function distText(m: number, locale: Locale) {
  if (m < 1000) return `${Math.max(50, Math.round(m / 50) * 50)} m`;
  return `${(m / 1000).toFixed(1).replace(".", locale === "nl" ? "," : ".")} km`;
}

/**
 * Waarom deze stop? Een korte uitleg in gewone taal, plus feitjes als labels.
 * Alleen wat we echt weten uit OpenStreetMap, Wikipedia en de omgeving.
 */
export function explain(poi: Poi, ctx: PlaceContext, locale: Locale): { why: string; facts: string[] } {
  const nl = locale === "nl";
  const d = poi.details;
  const facts: string[] = [];
  const where =
    ctx.offRoute < 150
      ? nl ? "direct aan de route" : "right on the route"
      : ctx.offRoute < 600
        ? nl ? `vlak bij de route (${distText(ctx.offRoute, locale)})` : `close to the route (${distText(ctx.offRoute, locale)})`
        : nl ? `${distText(ctx.offRoute, locale)} van de snelste weg` : `${distText(ctx.offRoute, locale)} off the direct road`;
  const midway = ctx.t != null && ctx.t > 0.3 && ctx.t < 0.7;
  const setting = ctx.water ? (nl ? "aan het water" : "by the water") : ctx.nature ? (nl ? "in het groen" : "surrounded by greenery") : "";
  const nearTxt = ctx.near ? article(ctx.near, locale, ctx.nearKind) : "";
  let why: string;

  switch (poi.kind) {
    case "view":
      why =
        poi.sub === "peak"
          ? nl ? `Een heuveltop met uitzicht over de omgeving, ${where}.` : `A hilltop with views over the surroundings, ${where}.`
          : nearTxt
            ? nl ? `Uitzicht over ${nearTxt}, ${where}.` : `Views over ${nearTxt}, ${where}.`
            : nl ? `Een uitzichtpunt ${setting ? `${setting}, ` : ""}${where}.` : `A viewpoint ${setting ? `${setting}, ` : ""}${where}.`;
      break;
    case "cafe": {
      const what = poi.sub === "ice_cream" ? (nl ? "IJssalon" : "Ice cream parlour") : nl ? "Café" : "Café";
      const extra = d?.terrace && ctx.water ? (nl ? " met terras aan het water" : " with a terrace by the water") : d?.terrace ? (nl ? " met terras" : " with a terrace") : setting ? ` ${setting}` : "";
      why = midway
        ? nl ? `${what}${extra}, mooi halverwege de rit om even te pauzeren.` : `${what}${extra}, nicely placed halfway for a break.`
        : nl ? `${what}${extra}, gunstig gelegen: ${where}.` : `${what}${extra}, conveniently placed ${where}.`;
      break;
    }
    case "restaurant": {
      const c = d?.cuisine ? describe({ ...poi, details: { cuisine: d.cuisine } }, { water: false, nature: false, offRoute: 0 }, locale).split(" · ")[1] : "";
      const extra = d?.terrace && ctx.water ? (nl ? " met terras aan het water" : " with a terrace by the water") : d?.terrace ? (nl ? " met terras" : " with a terrace") : setting ? ` ${setting}` : "";
      why = nl
        ? `Restaurant${c ? ` (${c})` : ""}${extra}, ${midway ? "goed te combineren met een pauze halverwege" : where}.`
        : `${c ? `${c} restaurant` : "Restaurant"}${extra}, ${midway ? "a good spot for a break halfway" : where}.`;
      break;
    }
    case "ferry":
      why = nearTxt
        ? nl ? `Een korte overtocht over ${nearTxt}: een mooi rustmoment onderweg.` : `A short crossing of ${nearTxt}: a relaxed moment along the way.`
        : nl ? "Een korte overtocht met de pont: een mooi rustmoment onderweg." : "A short ferry crossing: a relaxed moment along the way.";
      break;
    case "sight": {
      const label = SIGHT_LABEL[locale][poi.sub ?? "attraction"] ?? SIGHT_LABEL[locale].attraction;
      why = d?.notable
        ? nl ? `${label} met een eigen Wikipedia-pagina, ${where}.` : `${label} with its own Wikipedia page, ${where}.`
        : nl ? `${label} ${setting ? `${setting}, ` : ""}${where}.` : `${label} ${setting ? `${setting}, ` : ""}${where}.`;
      break;
    }
    case "nature":
      why =
        poi.sub === "beach"
          ? nl ? `Een strandje om even de benen te strekken, ${where}.` : `A small beach to stretch your legs, ${where}.`
          : poi.sub === "visitor_centre"
            ? nl ? `Bezoekerscentrum met informatie over de omgeving, ${where}.` : `Visitor centre with information about the area, ${where}.`
            : nl ? `Een plek in het groen om even te pauzeren, ${where}.` : `A green spot for a short break, ${where}.`;
      break;
    default:
      why = "";
  }

  // Feitjes als labels.
  if (d?.notable) facts.push(nl ? "Bekende plek" : "Well known");
  if (d?.terrace) facts.push(nl ? "Terras" : "Terrace");
  if (ctx.water) facts.push(nl ? "Aan het water" : "By the water");
  else if (ctx.nature) facts.push(nl ? "In het groen" : "In the green");
  if (ctx.offRoute < 150) facts.push(nl ? "Op de route" : "On the route");
  else facts.push(nl ? `${distText(ctx.offRoute, locale)} van de route` : `${distText(ctx.offRoute, locale)} off route`);
  if (poi.chain) facts.push(nl ? "Keten" : "Chain");
  return { why: why.charAt(0).toUpperCase() + why.slice(1), facts };
}
