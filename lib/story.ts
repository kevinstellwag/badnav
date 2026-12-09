import { article } from "./describe";
import type { Locale, RouteStyle, StopKind } from "./types";

/**
 * Het verhaal van een route in één of twee zinnen:
 * "Een mooie route langs de Lek en door het Amelisweerd, zonder onnodige omwegen.
 *  Via uitzichtpunt De Horn en een koffiestop bij Café Aan de Dijk."
 */

export interface StoryStop {
  kind: StopKind;
  name: string;
  near?: string;
  nearKind?: "water" | "nature";
  sub?: string;
  /** Geen echte naam in OSM (de naam is een omschrijving). */
  unnamed?: boolean;
}

export interface StoryInput {
  stops: StoryStop[];
  passed: { name: string; kind: "water" | "nature"; big: boolean }[];
  sights: { kind: StopKind; name: string }[];
  scenicShare: number;
  motorwayShare: number;
  ratio: number;
  style: RouteStyle;
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function join(parts: string[], locale: Locale) {
  if (parts.length <= 1) return parts[0] ?? "";
  const and = locale === "nl" ? " en " : " and ";
  return `${parts.slice(0, -1).join(", ")}${and}${parts[parts.length - 1]}`;
}

/** "langs de Lek en door het Amelisweerd" */
function scenery(passed: StoryInput["passed"], locale: Locale): string {
  const nl = locale === "nl";
  const water = passed.filter((p) => p.kind === "water").slice(0, 2);
  const nature = passed.filter((p) => p.kind === "nature").slice(0, 1);
  const bits: string[] = [];
  if (water.length) bits.push(`${nl ? "langs" : "along"} ${join(water.map((w) => article(w.name, locale, "water")), locale)}`);
  if (nature.length) bits.push(`${nl ? "door" : "through"} ${article(nature[0].name, locale, "nature")}`);
  return join(bits, locale);
}

/** Eerste zin: wat voor route is het? */
function character(i: StoryInput, locale: Locale): string {
  const nl = locale === "nl";
  const where = scenery(i.passed, locale);
  const quiet = i.motorwayShare < 0.08;
  const lean = i.ratio < 1.12;
  let adj: string;
  if (i.scenicShare >= 0.4) adj = nl ? "Een mooie route" : "A beautiful route";
  else if (i.scenicShare >= 0.2 || where) adj = nl ? "Een rustige route" : "A relaxed route";
  else if (quiet) adj = nl ? "Een route binnendoor" : "A back-road route";
  else adj = nl ? "Een vlotte route" : "A smooth route";
  if (i.style === "adventure" && quiet) adj = nl ? "Een avontuurlijke route binnendoor" : "An adventurous back-road route";

  let s = adj;
  if (where) s += ` ${where}`;
  else if (i.scenicShare >= 0.3) s += nl ? " met veel water en groen" : " with plenty of water and greenery";
  if (lean && (where || i.scenicShare >= 0.2)) s += nl ? ", zonder onnodige omwegen" : ", without unnecessary detours";
  else if (quiet && !adj.includes(nl ? "binnendoor" : "back-road")) s += nl ? ", grotendeels binnendoor" : ", mostly on quiet roads";
  return `${s}.`;
}

/** Eén stop als zinsdeel. */
function phrase(s: StoryStop, locale: Locale): string | null {
  const nl = locale === "nl";
  const n = s.name;
  switch (s.kind) {
    case "custom":
      return nl ? `je stop in ${n}` : `your stop at ${n}`;
    case "ferry":
      if (s.near) return nl ? `de pont over ${article(s.near, locale)}` : `the ferry across ${article(s.near, locale)}`;
      if (!s.unnamed && /pont|veer|ferry/i.test(n)) return nl ? `de ${n}` : `the ${n}`;
      return s.unnamed ? (nl ? "een pontje" : "a short ferry crossing") : nl ? `de pont ${n}` : `the ${n} ferry`;
    case "view":
      if (s.unnamed) return s.near ? (nl ? `het uitzichtpunt bij ${article(s.near, locale, s.nearKind)}` : `the viewpoint over ${article(s.near, locale, s.nearKind)}`) : nl ? "een uitzichtpunt" : "a viewpoint";
      if (s.sub === "peak") return nl ? `de ${n}` : n;
      return /uitzicht|uitkijk|view|lookout|overlook/i.test(n) ? n : nl ? `uitzichtpunt ${n}` : `the ${n} viewpoint`;
    case "cafe":
      return s.sub === "ice_cream" ? (nl ? `een ijsje bij ${n}` : `ice cream at ${n}`) : nl ? `een koffiestop bij ${n}` : `a coffee stop at ${n}`;
    case "restaurant":
      return nl ? `een etensstop bij ${n}` : `a meal at ${n}`;
    case "sight":
      if (s.sub === "windmill" && !/molen|mill/i.test(n)) return nl ? `molen ${n}` : `the ${n} windmill`;
      return n;
    case "nature":
      if (s.sub === "beach") return s.unnamed ? (nl ? "een strandje" : "a small beach") : n;
      if (s.sub === "visitor_centre") return s.unnamed ? (nl ? "een bezoekerscentrum" : "a visitor centre") : n;
      return s.unnamed ? (nl ? "een picknickplek in het groen" : "a picnic spot in the green") : nl ? `picknickplek ${n}` : `the ${n} picnic spot`;
    default:
      return null;
  }
}

/** Het verhaal van een geplande route. */
export function buildStory(i: StoryInput, locale: Locale): string {
  const nl = locale === "nl";
  const first = character(i, locale);
  const parts = [...new Set(i.stops.map((s) => phrase(s, locale)).filter((x): x is string => Boolean(x)))].slice(0, 4);
  if (!parts.length) {
    // Geen stops: noem wat je onderweg ziet, als dat er is.
    const sights = i.sights.filter((s) => s.kind === "sight" || s.kind === "view").slice(0, 2).map((s) => s.name);
    if (!sights.length) return first;
    return `${first} ${nl ? "Je rijdt langs" : "You'll pass"} ${join(sights, locale)}.`;
  }
  return `${first} ${cap(nl ? "via" : "via")} ${join(parts, locale)}.`;
}

/** Na de rit: "Onderweg: de pont over de Lek, uitzichtpunt De Horn en Kasteel de Haar." */
export function tripStory(seen: StoryStop[], locale: Locale): string {
  const parts = [...new Set(seen.map((s) => phrase(s, locale)).filter((x): x is string => Boolean(x)))].slice(0, 4);
  if (!parts.length) return "";
  return `${locale === "nl" ? "Onderweg" : "Along the way"}: ${join(parts, locale)}.`;
}
