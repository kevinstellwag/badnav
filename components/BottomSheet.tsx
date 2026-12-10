"use client";

import { useLandscape } from "@/lib/useLandscape";
import { useCallback, useEffect, useRef, useState } from "react";

export type SheetSnap = "collapsed" | "half" | "open";

interface Props {
  snap: SheetSnap;
  onSnapChange: (s: SheetSnap) => void;
  /** Wordt aangeroepen met de zichtbare hoogte (px), voor kaart-padding en knoppen. */
  onHeightChange?: (h: number) => void;
  header: React.ReactNode;
  children: React.ReactNode;
  collapsedHeight?: number;
  /** Onderkant van wat er bovenin staat (zoekpaneel): helemaal open stopt het blad daaronder. */
  topInset?: number;
}

/** Hoogte van de veilige zone onderaan (thuisbalk iPhone), in px. */
function safeBottom(): number {
  if (typeof document === "undefined") return 0;
  const probe = document.createElement("div");
  probe.style.cssText = "position:fixed;visibility:hidden;height:var(--sab);";
  document.body.appendChild(probe);
  const h = probe.getBoundingClientRect().height;
  probe.remove();
  return h;
}

function snapHeights(collapsedBase: number, topInset: number) {
  const vh = typeof window === "undefined" ? 800 : window.innerHeight;
  const collapsed = collapsedBase + safeBottom();
  const open = Math.min(Math.round(vh * 0.9), vh - topInset - 10);
  return {
    collapsed,
    half: Math.min(open, Math.max(collapsed + 80, Math.round(vh * 0.5))),
    open: Math.max(open, collapsed + 80),
  };
}

export default function BottomSheet({
  snap,
  onSnapChange,
  onHeightChange,
  header,
  children,
  collapsedHeight = 148,
  topInset = 0,
}: Props) {
  const [heights, setHeights] = useState(() => snapHeights(collapsedHeight, topInset));
  const [dragH, setDragH] = useState<number | null>(null);
  const drag = useRef<{ y: number; h: number; t: number; lastY: number; lastT: number } | null>(null);
  const moved = useRef(false);

  useEffect(() => {
    const onResize = () => setHeights(snapHeights(collapsedHeight, topInset));
    onResize();
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [collapsedHeight, topInset]);

  const landscape = useLandscape();
  const height = dragH ?? heights[snap];

  useEffect(() => {
    // Liggend staat het paneel opzij: dan neemt het onderaan geen ruimte in.
    if (dragH === null) onHeightChange?.(landscape ? 0 : heights[snap]);
  }, [snap, heights, dragH, onHeightChange, landscape]);

  const onPointerDown = useCallback(
    (e: React.PointerEvent) => {
      // Niet slepen als je op een knop of invoerveld in de header tikt.
      if ((e.target as HTMLElement).closest("button, a, input")) return;
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      drag.current = { y: e.clientY, h: heights[snap], t: e.timeStamp, lastY: e.clientY, lastT: e.timeStamp };
      moved.current = false;
    },
    [heights, snap],
  );

  const onPointerMove = useCallback(
    (e: React.PointerEvent) => {
      const d = drag.current;
      if (!d) return;
      const dy = d.y - e.clientY;
      if (Math.abs(dy) > 4) moved.current = true;
      const h = Math.min(heights.open + 24, Math.max(heights.collapsed - 40, d.h + dy));
      d.lastY = e.clientY;
      d.lastT = e.timeStamp;
      setDragH(h);
    },
    [heights],
  );

  const onPointerUp = useCallback(
    (e: React.PointerEvent) => {
      const d = drag.current;
      drag.current = null;
      if (!d) return;
      if (!moved.current) {
        // Tik op de handle: één stand verder.
        setDragH(null);
        onSnapChange(snap === "collapsed" ? "half" : snap === "half" ? "open" : "half");
        return;
      }
      const current = d.h + (d.y - e.clientY);
      const dt = Math.max(1, e.timeStamp - d.t);
      const velocity = (d.y - e.clientY) / dt; // px/ms, positief = omhoog
      const order: SheetSnap[] = ["collapsed", "half", "open"];
      let target: SheetSnap;
      if (Math.abs(velocity) > 0.6) {
        const idx = order.indexOf(snap);
        target = order[Math.max(0, Math.min(2, idx + (velocity > 0 ? 1 : -1)))];
      } else {
        target = order.reduce((best, s) =>
          Math.abs(heights[s] - current) < Math.abs(heights[best] - current) ? s : best,
        );
      }
      setDragH(null);
      onSnapChange(target);
    },
    [heights, onSnapChange, snap],
  );

  // Kop en inhoud scrollen samen. Scrol je, dan gaat het blad vanzelf helemaal open;
  // veeg je bovenaan naar beneden, dan zakt het terug naar half.
  const scrollRef = useRef<HTMLDivElement>(null);
  const touch = useRef<{ y: number; top: number; done: boolean } | null>(null);
  useEffect(() => {
    if (snap !== "open" && scrollRef.current) scrollRef.current.scrollTop = 0;
  }, [snap]);
  const onScroll = () => {
    const el = scrollRef.current;
    if (el && el.scrollTop > 6 && snap !== "open" && dragH === null) onSnapChange("open");
  };
  const onTouchStart = (e: React.TouchEvent) => {
    touch.current = { y: e.touches[0].clientY, top: scrollRef.current?.scrollTop ?? 0, done: false };
  };
  const onTouchMove = (e: React.TouchEvent) => {
    const t = touch.current;
    if (!t || t.done || snap !== "open") return;
    if (t.top <= 0 && (scrollRef.current?.scrollTop ?? 0) <= 0 && e.touches[0].clientY - t.y > 60) {
      t.done = true;
      onSnapChange("half");
    }
  };

  // Liggend: geen blad dat omhoog schuift, maar een vast paneel in de kolom links (onder het zoekveld).
  if (landscape) {
    return (
      <section
        className="fixed z-20 flex flex-col overflow-hidden rounded-[22px] bg-white shadow-[0_8px_30px_-10px_rgba(16,24,20,0.35)] ring-1 ring-black/5 dark:bg-ink-850 dark:ring-white/8"
        style={{ top: topInset + 8, bottom: "calc(var(--sab) + 10px)", left: "calc(var(--sal) + 12px)", width: "var(--col)" }}
        aria-label="ViaVia"
      >
        <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pt-4" style={{ paddingBottom: 16 }}>
          {header}
          {children}
        </div>
      </section>
    );
  }

  return (
    <section
      className="fixed inset-x-0 bottom-0 z-20 mx-auto flex max-w-xl flex-col rounded-t-[26px] bg-white shadow-[0_-1px_0_rgba(16,24,20,0.06),0_-10px_36px_-14px_rgba(16,24,20,0.3)] dark:bg-ink-850 dark:shadow-[0_-8px_40px_-12px_rgba(0,0,0,0.6)]"
      style={{
        height,
        transition: dragH === null ? "height 380ms cubic-bezier(0.22, 1, 0.36, 1)" : "none",
      }}
      aria-label="ViaVia"
    >
      <div
        className="shrink-0 cursor-grab touch-none select-none px-5 pb-2 pt-2.5 active:cursor-grabbing"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
      >
        <div className="mx-auto h-1.5 w-10 rounded-full bg-ink-300 dark:bg-ink-600" aria-hidden />
      </div>
      <div
        ref={scrollRef}
        onScroll={onScroll}
        onTouchStart={onTouchStart}
        onTouchMove={onTouchMove}
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5"
        style={{ paddingBottom: "calc(var(--sab) + 20px)" }}
      >
        {header}
        {children}
      </div>
    </section>
  );
}
