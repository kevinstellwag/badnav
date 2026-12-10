import type { StopKind } from "./types";

/** Kleur per soort plek: rustig, goed van elkaar te onderscheiden, leesbaar met wit erop. */
export const KIND_COLOR: Record<StopKind, string> = {
  custom: "#141614",
  view: "#c26a00",
  cafe: "#8a5a3b",
  restaurant: "#c2410c",
  ferry: "#1d5fd6",
  water: "#0a7bb8",
  nature: "#2f8a3e",
  sight: "#6d42c7",
  scenic: "#12795b",
  narrow: "#5b6b2f",
};
