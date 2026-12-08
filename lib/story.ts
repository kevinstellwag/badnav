import type { Locale, StopKind } from "./types";

/**
 * De verhaalzin: "Via uitzichtpunt X, de pont over de Lek en door het Reeuwijkse Bos."
 * Benoemt wat een route de moeite waard maakt, in plaats van hoeveel langer hij is.
 */

export interface StoryItem {
  kind: StopKind;
  name: string;
  /** Naam van water of natuur vlakbij (bijv. bij een pont: de rivier). */
  near?: string;
}

/** Hoe belangrijk een soort is in het verhaal (hoger = eerder genoemd). */
const WEIGHT: Partial<Record<StopKind, number>> = {
  ferry: 9,
  view: 8,
  scenic: 7,
  nature: 6,
  water: 5,
  street: 3,
  narrow: 2,
};

function phrase(item: StoryItem, locale: Locale): string | null {
  const n = item.name?.trim();
  const nl = locale === "nl";
  switch (item.kind) {
    case "ferry":
      if (item.near) return nl ? `met de pont over de ${item.near}` : `by ferry across the ${item.near}`;
      if (n && /pont|veer|ferry/i.test(n)) return nl ? `met de ${n}` : `on the ${n}`;
      return n ? (nl ? `met de pont ${n}` : `on the ${n} ferry`) : nl ? "met een pontje" : "on a little ferry";
    case "view":
      if (n && /uitzicht|uitkijk|view|lookout|overlook/i.test(n)) return nl ? `langs ${n}` : `past ${n}`;
      return n ? (nl ? `langs uitzichtpunt ${n}` : `past the ${n} viewpoint`) : nl ? "langs een uitzichtpunt" : "past a viewpoint";
    case "scenic":
      return n ? (nl ? `over de mooie ${n}` : `along scenic ${n}`) : nl ? "over een officieel mooie weg" : "along an officially scenic road";
    case "nature":
      return n ? (nl ? `door ${n}` : `through ${n}`) : nl ? "door het groen" : "through the green";
    case "water":
      return n ? (nl ? `langs ${n}` : `along ${n}`) : nl ? "langs het water" : "along the water";
    case "street":
      return n ? (nl ? `via de ${n}` : `down ${n}`) : null;
    case "narrow":
      return n ? (nl ? `over de smalle ${n}` : `along narrow ${n}`) : nl ? "over een smal polderweggetje" : "along a narrow back road";
    default:
      return null;
  }
}

export function buildStory(items: StoryItem[], locale: Locale, max = 4): string {
  // Eerst dubbele zinsdelen weg ("langs een uitzichtpunt" maar één keer), dan de mooiste kiezen.
  const seen = new Set<string>();
  const unique: { p: string; i: number; w: number }[] = [];
  items.forEach((it, i) => {
    const w = WEIGHT[it.kind] ?? 0;
    const p = w > 0 ? phrase(it, locale) : null;
    if (p && !seen.has(p)) {
      seen.add(p);
      unique.push({ p, i, w });
    }
  });
  const parts = unique
    .sort((a, b) => b.w - a.w || a.i - b.i)
    .slice(0, max)
    // In de volgorde van de rit vertellen.
    .sort((a, b) => a.i - b.i)
    .map((x) => x.p);
  if (!parts.length) return "";
  const and = locale === "nl" ? " en " : " and ";
  const list = parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(", ")}${and}${parts[parts.length - 1]}`;
  return `${list.charAt(0).toUpperCase()}${list.slice(1)}.`;
}
