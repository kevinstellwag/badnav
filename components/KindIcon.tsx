import { CircleHelp, Eye, Activity, Repeat, RotateCw, Ship, Signpost, TriangleAlert, Waypoints, MoveHorizontal, Waves, Trees, Sparkles } from "lucide-react";
import type { StopKind } from "@/lib/types";

const ICONS: Record<StopKind, typeof Ship> = {
  ferry: Ship,
  view: Eye,
  water: Waves,
  nature: Trees,
  scenic: Sparkles,
  street: Signpost,
  narrow: MoveHorizontal,
  bumps: Activity,
  roundabout: RotateCw,
  detour: Waypoints,
  loop: Repeat,
  prank: CircleHelp,
  penalty: TriangleAlert,
};

export default function KindIcon({ kind, size = 14 }: { kind: StopKind; size?: number }) {
  const Icon = ICONS[kind];
  return <Icon size={size} strokeWidth={2.4} aria-hidden />;
}
