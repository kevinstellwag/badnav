"use client";

import { useEffect, useState } from "react";

/** Zelfde voorwaarde als de CSS-variant `ls:` (app/globals.css). */
export const LANDSCAPE_QUERY = "(orientation: landscape) and (max-height: 560px)";

/** Ligt de telefoon dwars? Dan staan de panelen in een kolom links. */
export function useLandscape(): boolean {
  const [ls, setLs] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia(LANDSCAPE_QUERY);
    const on = () => setLs(mq.matches);
    on();
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  return ls;
}

/** Rechterrand van de kolom links (px), of 0 als de telefoon rechtop staat. */
export function landscapeColumnRight(): number {
  if (typeof window === "undefined" || !window.matchMedia(LANDSCAPE_QUERY).matches) return 0;
  const probe = document.createElement("div");
  probe.style.cssText = "position:fixed;left:calc(var(--sal) + 12px);width:var(--col);top:0;height:1px;visibility:hidden;pointer-events:none";
  document.body.appendChild(probe);
  const r = probe.getBoundingClientRect().right;
  probe.remove();
  return r;
}
