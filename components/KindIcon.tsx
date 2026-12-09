import { Binoculars, Castle, Coffee, MapPin, Route, Ship, Signpost, Trees, UtensilsCrossed, Waves } from "lucide-react";
import { KIND_COLOR } from "@/lib/kinds";
import type { StopKind } from "@/lib/types";

export const KIND_ICONS: Record<StopKind, typeof Ship> = {
  custom: MapPin,
  view: Binoculars,
  cafe: Coffee,
  restaurant: UtensilsCrossed,
  ferry: Ship,
  water: Waves,
  nature: Trees,
  sight: Castle,
  scenic: Route,
  narrow: Signpost,
};

export default function KindIcon({ kind, size = 14, className }: { kind: StopKind; size?: number; className?: string }) {
  const Icon = KIND_ICONS[kind];
  return <Icon size={size} strokeWidth={2.2} className={className} aria-hidden />;
}

/** Rond icoon in de kleur van de soort (lijsten, kaartjes). */
export function KindBadge({ kind, size = 32 }: { kind: StopKind; size?: number }) {
  return (
    <span
      className="grid shrink-0 place-items-center rounded-full text-white"
      style={{ width: size, height: size, background: KIND_COLOR[kind] }}
      aria-hidden
    >
      <KindIcon kind={kind} size={Math.round(size * 0.5)} />
    </span>
  );
}
