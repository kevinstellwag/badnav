import type { Plan, StopKind } from "./types";

/** Wat je tegenkomt, per soort geteld (stops en plekken onderweg), belangrijkste eerst. */
const ORDER: StopKind[] = ["ferry", "view", "sight", "cafe", "restaurant", "water", "nature", "scenic"];

export interface Highlight {
  kind: StopKind;
  count: number;
}

export function highlightsOf(plan: Plan): Highlight[] {
  const counts = new Map<StopKind, number>();
  for (const s of plan.stops) if (!s.custom) counts.set(s.kind, (counts.get(s.kind) ?? 0) + 1);
  for (const s of plan.sights) counts.set(s.kind, (counts.get(s.kind) ?? 0) + 1);
  // Ponten waar de route sowieso overheen gaat.
  if (plan.route.ferries > (counts.get("ferry") ?? 0)) counts.set("ferry", plan.route.ferries);
  return ORDER.filter((k) => counts.get(k)).map((k) => ({ kind: k, count: counts.get(k)! }));
}
