import { CarFront, Construction, OctagonX, TrafficCone, TriangleAlert, Turtle } from "lucide-react";
import type { TrafficKind } from "@/lib/types";

const ICONS: Record<TrafficKind, typeof CarFront> = {
  jam: CarFront,
  slow: Turtle,
  accident: TriangleAlert,
  closure: OctagonX,
  roadworks: Construction,
  hazard: TrafficCone,
};

export default function TrafficIcon({ kind, size = 14, className }: { kind: TrafficKind; size?: number; className?: string }) {
  const Icon = ICONS[kind];
  return <Icon size={size} strokeWidth={2.4} className={className} aria-hidden />;
}
