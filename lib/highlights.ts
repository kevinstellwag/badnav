import type { Plan, StopKind } from "./types";

export interface Highlight {
  kind: StopKind;
  count: number;
  names: string[];
}

/** Volgorde waarin highlights getoond worden: het leukste eerst. */
const ORDER: StopKind[] = ["ferry", "view", "scenic", "water", "nature", "street", "narrow", "bumps", "roundabout", "detour", "loop"];

/**
 * Wat je onderweg tegenkomt: de stops plus de plekken waar je langs rijdt.
 * Verborgen verrassingen (Hardcore) en strafomwegen tellen niet mee; die blijven een geheim.
 */
export function highlightsOf(plan: Plan): Highlight[] {
  const map = new Map<StopKind, Highlight>();
  const add = (kind: StopKind, name?: string, n = 1) => {
    const h = map.get(kind) ?? { kind, count: 0, names: [] };
    h.count += n;
    if (name && !h.names.includes(name)) h.names.push(name);
    map.set(kind, h);
  };
  for (const s of plan.stops) if (!s.hidden && s.kind !== "penalty" && s.kind !== "prank") add(s.kind, s.name);
  for (const s of plan.sights) add(s.kind, s.name);

  // Rotondes en ponten: de route zelf weet het precies.
  const rb = map.get("roundabout");
  const routeRb = plan.worst.roundabouts;
  if (routeRb > (rb?.count ?? 0)) map.set("roundabout", { kind: "roundabout", count: routeRb, names: rb?.names ?? [] });
  const fe = map.get("ferry");
  if (plan.worst.ferries > (fe?.count ?? 0)) map.set("ferry", { kind: "ferry", count: plan.worst.ferries, names: fe?.names ?? [] });

  return ORDER.filter((k) => map.has(k) && map.get(k)!.count > 0).map((k) => map.get(k)!);
}

/** Korte samenvatting voor deelteksten: de eerste paar highlights. */
export function highlightSummary(list: Highlight[], fmt: (kind: StopKind, n: number) => string, max = 3): string {
  return list
    .slice(0, max)
    .map((h) => fmt(h.kind, h.count))
    .join(", ");
}
