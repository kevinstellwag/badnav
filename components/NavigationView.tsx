"use client";

import {
  ArrowUp,
  ArrowUpLeft,
  ArrowUpRight,
  CornerUpLeft,
  CornerUpRight,
  Flag,
  Loader2,
  LocateFixed,
  MapPin,
  Merge,
  MoreHorizontal,
  Navigation,
  RotateCw,
  Ship,
  Split,
  Undo2,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { speedUnit, speedValue, useI18n } from "@/lib/i18n";
import { instruction, maneuverIcon, roadName, type ManeuverIcon } from "@/lib/navigation";
import type { NavState } from "@/hooks/useNavigation";

const ICONS: Record<ManeuverIcon, typeof ArrowUp> = {
  straight: ArrowUp,
  left: CornerUpLeft,
  right: CornerUpRight,
  slightLeft: ArrowUpLeft,
  slightRight: ArrowUpRight,
  sharpLeft: CornerUpLeft,
  sharpRight: CornerUpRight,
  uturn: Undo2,
  roundabout: RotateCw,
  merge: Merge,
  fork: Split,
  ferry: Ship,
  waypoint: MapPin,
  arrive: Flag,
  depart: Navigation,
};

interface Props {
  nav: NavState;
  simulate: boolean;
  googleUrl: string | null;
  onStop: () => void;
  onRecenter: () => void;
  onToggleMute: () => void;
  onGiveUp: () => void;
  onClearBanner: () => void;
  /** Meet de hoogte van de bovenste kaart en onderste balk voor de camera. */
  onInsets: (insets: { top: number; bottom: number }) => void;
}

export default function NavigationView({
  nav,
  simulate,
  googleUrl,
  onStop,
  onRecenter,
  onToggleMute,
  onGiveUp,
  onClearBanner,
  onInsets,
}: Props) {
  const { t, locale, units, dist, dur, clock } = useI18n();
  const [menuOpen, setMenuOpen] = useState(false);
  const topRef = useRef<HTMLDivElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const measure = () => {
      const top = topRef.current?.getBoundingClientRect().bottom ?? 140;
      const b = bottomRef.current?.getBoundingClientRect();
      const bottom = b ? window.innerHeight - b.top : 110;
      onInsets({ top, bottom });
    };
    measure();
    const ro = new ResizeObserver(measure);
    if (topRef.current) ro.observe(topRef.current);
    if (bottomRef.current) ro.observe(bottomRef.current);
    return () => ro.disconnect();
  }, [onInsets]);

  // Banner na een tijdje weg.
  useEffect(() => {
    if (!nav.banner) return;
    const id = setTimeout(onClearBanner, 9000);
    return () => clearTimeout(id);
  }, [nav.banner, onClearBanner]);

  const p = nav.progress;
  const tracker = nav.tracker;
  const step = p && tracker && p.next >= 0 ? tracker.route.steps[p.next] : null;
  const isFinal = p && tracker ? tracker.isFinal(p.next) : false;
  const Icon = step ? ICONS[maneuverIcon(step, isFinal)] : Navigation;
  const nextStop =
    step && step.type === "arrive" && !isFinal ? nav.stops.find((s) => s.id === nav.waypoints[step.leg]?.stopId) : undefined;
  const stopName = nextStop ? (nextStop.hidden ? t.hiddenStop.name : nextStop.name) : undefined;
  const text = step ? instruction(step, locale, { isFinal, stopName }) : t.nav.gpsWaiting;
  const name = step && step.type !== "arrive" ? roadName(step) : "";

  const limit = p?.maxspeed ?? null;
  const speed = nav.speedKmh;
  const over = limit != null && speed != null && speed > limit + 3;
  const prank = nav.stops.find((s) => s.hidden);

  const card =
    "pointer-events-auto rounded-[24px] shadow-[0_8px_28px_-8px_rgba(15,20,30,0.45)] ring-1 ring-black/5 dark:ring-white/8";

  /* ------------------------------------------------------------ Aankomst */
  if (nav.arrived) {
    return (
      <div className="pointer-events-none fixed inset-0 z-40 flex flex-col justify-end px-3" style={{ paddingBottom: "calc(var(--sab) + 14px)" }}>
        <div className={`${card} mx-auto w-full max-w-xl bg-white p-5 dark:bg-ink-850`}>
          <div className="mb-1 flex items-center gap-2 text-accent">
            <Flag size={20} />
          </div>
          <p className="text-[20px] font-semibold tracking-tight">{t.nav.arrivedTitle}</p>
          <p className="mt-1 text-[14px] text-ink-500 dark:text-ink-400">{t.nav.arrivedSub}</p>
          {prank && (
            <div className="mt-4 rounded-2xl bg-accent-soft px-4 py-3 dark:bg-accent/15">
              <p className="text-[12px] font-semibold uppercase tracking-wide text-accent-strong dark:text-accent">
                {t.nav.prankReveal} · {prank.name}
              </p>
              <p className="mt-1 text-[14px] leading-snug text-ink-800 dark:text-ink-100">{prank.reason}</p>
            </div>
          )}
          <button
            type="button"
            onClick={onStop}
            className="mt-4 h-12 w-full rounded-2xl bg-ink-900 text-[15px] font-semibold text-white transition active:scale-[0.98] dark:bg-white dark:text-ink-900"
          >
            {t.nav.back}
          </button>
        </div>
      </div>
    );
  }

  /* ---------------------------------------------------------- Onderweg */
  const eta = p ? new Date(Date.now() + p.remainingTime * 1000) : null;

  return (
    <>
      {/* Bovenste navigatiekaart */}
      <div
        ref={topRef}
        className="pointer-events-none fixed inset-x-0 top-0 z-40 mx-auto max-w-xl px-3"
        style={{ paddingTop: "calc(var(--sat) + 10px)" }}
      >
        <div className={`${card} flex items-center gap-4 bg-ink-900 px-4 py-3.5 text-white dark:bg-ink-800`} aria-live="polite">
          <span className="grid h-14 w-14 shrink-0 place-items-center rounded-2xl bg-white/10">
            {nav.rerouting ? <Loader2 size={30} className="animate-spin" /> : <Icon size={34} strokeWidth={2.4} />}
          </span>
          <div className="min-w-0 flex-1">
            {nav.rerouting ? (
              <p className="text-[18px] font-semibold">{t.nav.rerouting}</p>
            ) : (
              <>
                <p className="tnum text-[26px] font-bold leading-none tracking-tight">{p ? dist(p.distToNext) : "–"}</p>
                <p className="mt-1 truncate text-[15px] font-medium text-white/85">{name || text}</p>
                {name && <p className="truncate text-[12px] text-white/55">{text}</p>}
              </>
            )}
          </div>
        </div>

        {nav.banner && (
          <button
            type="button"
            onClick={onClearBanner}
            className={`${card} pop-in mt-2 block w-full bg-accent px-4 py-3 text-left text-[14px] font-medium text-white`}
          >
            {nav.banner}
          </button>
        )}

        {simulate && (
          <span className="pointer-events-none mt-2 inline-block rounded-full bg-amber-400/95 px-2.5 py-1 text-[11px] font-semibold text-ink-900 shadow">
            {t.nav.sim}
          </span>
        )}
      </div>

      {/* Snelheid + limiet, links boven de balk */}
      <div className="pointer-events-none fixed left-3 z-30 flex items-end gap-2" style={{ bottom: "calc(var(--sab) + 104px)" }}>
        <div
          className={`grid h-[58px] w-[58px] place-items-center rounded-full shadow-lg ring-1 ring-black/5 ${
            over ? "bg-accent text-white" : "bg-white text-ink-900 dark:bg-ink-850 dark:text-ink-50 dark:ring-white/8"
          }`}
        >
          <span className="text-center leading-none">
            <span className="tnum block text-[20px] font-bold">{speed != null ? speedValue(speed, units) : "–"}</span>
            <span className="block text-[9px] font-medium opacity-70">{speedUnit(units, locale)}</span>
          </span>
        </div>
        {limit != null && (
          <div
            className={`grid h-11 w-11 place-items-center bg-white text-ink-900 shadow ${
              units === "imperial" ? "rounded-md border-2 border-ink-900" : "rounded-full border-[4px] border-[#d7261e]"
            }`}
            aria-label={`${t.nav.limit} ${speedValue(limit, units)}`}
          >
            <span className="tnum text-[15px] font-bold leading-none">{speedValue(limit, units)}</span>
          </div>
        )}
      </div>

      {/* Rechts: hercentreren, geluid, nooduitgang */}
      <div className="fixed right-3 z-30 flex flex-col items-end gap-2.5" style={{ bottom: "calc(var(--sab) + 104px)" }}>
        {menuOpen && (
          <div className={`${card} pop-in mb-1 w-60 overflow-hidden bg-white dark:bg-ink-850`}>
            <p className="px-4 pb-1 pt-3 text-[11px] font-semibold uppercase tracking-wide text-ink-400">{t.nav.emergency}</p>
            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                onGiveUp();
              }}
              className="block w-full px-4 py-3 text-left text-[14px] font-medium hover:bg-ink-50 dark:hover:bg-ink-800"
            >
              {t.nav.giveUp}
            </button>
            {googleUrl && (
              <a
                href={googleUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="block w-full px-4 py-3 text-left text-[14px] font-medium hover:bg-ink-50 dark:hover:bg-ink-800"
              >
                {t.sheet.google}
              </a>
            )}
          </div>
        )}
        <RoundButton label={t.nav.emergency} onClick={() => setMenuOpen((m) => !m)}>
          {menuOpen ? <X size={19} /> : <MoreHorizontal size={19} />}
        </RoundButton>
        <RoundButton label={nav.muted ? t.nav.unmute : t.nav.mute} onClick={onToggleMute}>
          {nav.muted ? <VolumeX size={19} /> : <Volume2 size={19} />}
        </RoundButton>
      </div>

      {!nav.following && (
        <div className="pointer-events-none fixed inset-x-0 z-30 flex justify-center" style={{ bottom: "calc(var(--sab) + 108px)" }}>
          <button
            type="button"
            onClick={onRecenter}
            className="pop-in pointer-events-auto flex items-center gap-2 rounded-full bg-white px-4 py-2.5 text-[14px] font-semibold text-ink-900 shadow-lg ring-1 ring-black/5 transition active:scale-95 dark:bg-ink-850 dark:text-ink-50 dark:ring-white/8"
          >
            <LocateFixed size={16} /> {t.nav.recenter}
          </button>
        </div>
      )}

      {/* Onderste balk */}
      <div ref={bottomRef} className="fixed inset-x-0 bottom-0 z-40 mx-auto max-w-xl px-3" style={{ paddingBottom: "calc(var(--sab) + 10px)" }}>
        <div className={`${card} flex items-center gap-3 bg-white px-4 py-3 dark:bg-ink-850`}>
          <div className="min-w-0 flex-1">
            <p className="tnum text-[22px] font-bold leading-tight tracking-tight">{p ? dur(p.remainingTime) : "–"}</p>
            <p className="tnum truncate text-[13px] text-ink-500 dark:text-ink-400">
              {eta ? `${clock(eta)} ${t.nav.arrival}` : ""}
              {p ? ` · ${dist(p.remainingDist)}` : ""}
            </p>
          </div>
          <button
            type="button"
            onClick={onStop}
            className="h-12 shrink-0 rounded-2xl bg-[#d7261e] px-6 text-[15px] font-semibold text-white transition active:scale-95"
          >
            {t.nav.stop}
          </button>
        </div>
      </div>
    </>
  );
}

function RoundButton({ children, label, onClick }: { children: React.ReactNode; label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      className="grid h-12 w-12 place-items-center rounded-full bg-white/95 text-ink-700 shadow-[0_4px_16px_-4px_rgba(15,20,30,0.3)] ring-1 ring-black/5 backdrop-blur-xl transition active:scale-95 dark:bg-ink-850/95 dark:text-ink-200 dark:ring-white/8"
    >
      {children}
    </button>
  );
}
