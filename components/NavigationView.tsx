"use client";

import { buildStory } from "@/lib/story";
import TrafficIcon from "./TrafficIcon";
import {
  ArrowUp,
  ArrowUpLeft,
  ArrowUpRight,
  Award,
  CornerUpLeft,
  CornerUpRight,
  Flag,
  Loader2,
  LocateFixed,
  Map as MapIcon,
  MapPin,
  Merge,
  MoreHorizontal,
  Navigation,
  RotateCw,
  Satellite,
  Share2,
  Ship,
  Split,
  Undo2,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { speedUnit, speedValue, useI18n } from "@/lib/i18n";
import { shareImage } from "@/lib/native";
import { instruction, maneuverIcon, roadName, type ManeuverIcon } from "@/lib/navigation";
import type { NavState } from "@/hooks/useNavigation";
import type { RouteStep, StopKind } from "@/lib/types";
import KindIcon from "./KindIcon";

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

const LANE_ICONS: Record<string, typeof ArrowUp> = {
  straight: ArrowUp,
  left: CornerUpLeft,
  "sharp left": CornerUpLeft,
  "slight left": ArrowUpLeft,
  right: CornerUpRight,
  "sharp right": CornerUpRight,
  "slight right": ArrowUpRight,
  uturn: Undo2,
  none: ArrowUp,
};

interface Props {
  nav: NavState;
  simulate: boolean;
  googleUrl: string | null;
  onStop: () => void;
  onRecenter: () => void;
  onOverview: () => void;
  onToggleMute: () => void;
  onGiveUp: () => void;
  onClearBanner: () => void;
  onToast: (msg: string) => void;
  onMapStyle: () => void;
  /** Meet de hoogte van de bovenste kaart en onderste balk voor de camera. */
  onInsets: (insets: { top: number; bottom: number }) => void;
}

function Lanes({ step, label }: { step: RouteStep; label: string }) {
  if (!step.lanes?.length || step.lanes.length > 8) return null;
  const want = step.modifier ?? "straight";
  return (
    <div className="mt-2 flex items-center justify-center gap-1 rounded-2xl bg-white/8 px-2 py-1.5" aria-label={label}>
      {step.lanes.map((lane, i) => {
        // Bij een geldige rijstrook de pijl tonen die bij de manoeuvre hoort.
        const ind = lane.valid && lane.indications.includes(want) ? want : (lane.indications[0] ?? "none");
        const Icon = LANE_ICONS[ind] ?? ArrowUp;
        return (
          <span
            key={i}
            className={`grid h-8 w-8 place-items-center rounded-lg ${lane.valid ? "bg-white/15 text-white" : "text-white/30"}`}
          >
            <Icon size={20} strokeWidth={2.6} />
          </span>
        );
      })}
    </div>
  );
}

export default function NavigationView({
  nav,
  simulate,
  googleUrl,
  onStop,
  onRecenter,
  onOverview,
  onToggleMute,
  onGiveUp,
  onClearBanner,
  onToast,
  onMapStyle,
  onInsets,
}: Props) {
  const { t, locale, units, dist, dur, clock } = useI18n();
  const [menuOpen, setMenuOpen] = useState(false);
  const [sharing, setSharing] = useState(false);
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
  }, [onInsets, nav.arrived]);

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
  const stopNameFor = (st: RouteStep) => {
    if (st.type !== "arrive" || !tracker || tracker.isFinal(tracker.route.steps.indexOf(st))) return undefined;
    const s = nav.stops.find((x) => x.id === nav.waypoints[st.leg]?.stopId);
    return s ? (s.hidden ? t.hiddenStop.name : s.name) : undefined;
  };
  const text = step ? instruction(step, locale, { isFinal, stopName: stopNameFor(step) }) : t.nav.gpsWaiting;
  const name = step && step.type !== "arrive" ? roadName(step) : "";

  // "Daarna": de manoeuvre na de volgende, als die binnen ~1 km komt.
  const step2 = p && tracker && p.next2 >= 0 && p.gapToNext2 < 1000 ? tracker.route.steps[p.next2] : null;
  const Icon2 = step2 && tracker ? ICONS[maneuverIcon(step2, tracker.isFinal(p!.next2))] : null;

  const limit = p?.maxspeed ?? null;
  const speed = nav.speedKmh;
  const over = limit != null && speed != null && speed > limit + 3;

  const card =
    "pointer-events-auto rounded-[24px] shadow-[0_8px_28px_-8px_rgba(15,20,30,0.45)] ring-1 ring-black/5 dark:ring-white/8";

  /* ------------------------------------------------------------ Aankomst */
  const report = nav.report;
  const reportUrl = useMemo(() => {
    if (!report) return null;
    const q = new URLSearchParams({
      l: locale,
      u: units,
      d: report.difficulty,
      t: String(Math.round(report.duration)),
      x: String(Math.round(report.duration - report.fastest)),
      m: String(Math.round(report.distance)),
      r: String(report.roundabouts),
      f: String(report.ferries),
      p: report.penalty ? "1" : "0",
      g: report.gaveUp ? "1" : "0",
    });
    if (report.prankName) q.set("k", report.prankName.slice(0, 60));
    // Wat je tegenkwam, al vertaald: "1 pont|2 uitzichten|…"
    const counts = new Map<StopKind, number>();
    for (const x of report.seen) counts.set(x.kind, (counts.get(x.kind) ?? 0) + 1);
    if (report.roundabouts > (counts.get("roundabout") ?? 0)) counts.set("roundabout", report.roundabouts);
    if (report.ferries > (counts.get("ferry") ?? 0)) counts.set("ferry", report.ferries);
    const chips = [...counts.entries()].filter(([, n]) => n > 0).map(([k, n]) => t.via.count(k, n));
    if (chips.length) q.set("c", chips.slice(0, 6).join("|"));
    const discoveries = report.seen.length;
    if (discoveries) q.set("hh", t.via.seenCount(discoveries));
    q.set("hs", t.more.report.extra);
    const story = buildStory(report.seen, locale, 3);
    if (story) q.set("s", story.slice(0, 160));
    return `/api/report?${q}`;
  }, [report, locale, units, t]);

  if (nav.arrived) {
    const normal = report?.difficulty === "normal";
    const prank = nav.stops.find((s) => s.hidden);
    const extra = report ? Math.max(0, report.duration - report.fastest) : 0;
    const share = async () => {
      if (!reportUrl) return;
      setSharing(true);
      const res = await shareImage(reportUrl, t.more.report.shareText(dur(extra)));
      setSharing(false);
      if (res === "failed") onToast(t.search.failed);
    };
    const rows: [string, string][] = report
      ? [
          [t.more.report.driven, `${dur(report.duration)} · ${dist(report.distance)}`],
          ...(normal ? [] : ([[t.more.report.extra, `+${dur(extra)}`]] as [string, string][])),
          [t.more.report.roundabouts, String(report.roundabouts)],
          ...(report.ferries ? ([[t.more.report.ferries, String(report.ferries)]] as [string, string][]) : []),
          [t.more.report.reroutes, String(report.reroutes)],
          ...(report.difficulty === "hardcore"
            ? ([[t.more.report.penalty, report.penalty ? t.more.report.yes : t.more.report.no]] as [string, string][])
            : []),
          ...(report.gaveUp ? ([[t.more.report.gaveUp, t.more.report.yes]] as [string, string][]) : []),
        ]
      : [];

    return (
      <div
        className="pointer-events-none fixed inset-0 z-40 flex flex-col justify-end px-3"
        style={{ paddingBottom: "calc(var(--sab) + 14px)", paddingTop: "calc(var(--sat) + 14px)" }}
      >
        <div className={`${card} mx-auto max-h-full w-full max-w-xl overflow-y-auto bg-white p-5 dark:bg-ink-850`}>
          <div className="mb-1 flex items-center gap-2 text-accent-strong dark:text-accent">
            <Flag size={20} />
            <span className="text-[12px] font-semibold uppercase tracking-wide">{t.more.report.title}</span>
          </div>
          <p className="text-[20px] font-semibold tracking-tight">{normal ? t.mode.arrivedTitle : t.nav.arrivedTitle}</p>
          {!normal && <p className="mt-1 text-[14px] text-ink-500 dark:text-ink-400">{t.nav.arrivedSub}</p>}

          {report && report.seen.length > 0 && (
            <div className="mt-4">
              <p className="mb-3 text-[15px] font-medium leading-snug">{buildStory(report.seen, locale)}</p>
              <p className="mb-1.5 text-[11px] font-bold uppercase tracking-wide text-ink-400">
                {t.via.seen} · {t.via.seenCount(report.seen.length)}
              </p>
              <ul className="flex flex-wrap gap-1.5">
                {report.seen.slice(0, 10).map((x, i) => (
                  <li
                    key={`${x.name}-${i}`}
                    className="flex max-w-full items-center gap-1.5 rounded-full bg-accent-soft py-1 pl-2 pr-2.5 text-[12.5px] font-semibold text-ink-900 dark:bg-accent/15 dark:text-accent"
                  >
                    <KindIcon kind={x.kind} size={13} />
                    <span className="truncate">{x.name}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {rows.length > 0 && (
            <dl className="mt-4 grid grid-cols-2 gap-2">
              {rows.map(([k, v]) => (
                <div key={k} className="rounded-2xl bg-ink-50 px-3 py-2.5 dark:bg-ink-800">
                  <dt className="text-[11px] font-medium uppercase tracking-wide text-ink-400">{k}</dt>
                  <dd className="tnum mt-0.5 text-[16px] font-semibold">{v}</dd>
                </div>
              ))}
            </dl>
          )}

          {prank && report?.prankName && (
            <div className="mt-3 rounded-2xl bg-accent-soft px-4 py-3 dark:bg-accent/15">
              <p className="text-[12px] font-semibold uppercase tracking-wide text-accent-strong dark:text-accent">
                {t.nav.prankReveal} · {prank.name}
              </p>
              <p className="mt-1 text-[14px] leading-snug text-ink-800 dark:text-ink-100">{prank.reason}</p>
            </div>
          )}

          {nav.newBadges.length > 0 && (
            <div className="mt-3">
              <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-ink-400">{t.more.badgesNew}</p>
              <ul className="space-y-1.5">
                {nav.newBadges.map((b) => (
                  <li key={b} className="pop-in flex items-center gap-3 rounded-2xl bg-amber-50 px-3 py-2.5 dark:bg-amber-400/10">
                    <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-amber-400 text-ink-900">
                      <Award size={18} />
                    </span>
                    <span className="min-w-0">
                      <span className="block text-[14px] font-semibold">{t.more.badge[b].title}</span>
                      <span className="block text-[12px] text-ink-500 dark:text-ink-400">{t.more.badge[b].desc}</span>
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="mt-4 grid grid-cols-[1fr_auto] gap-2">
            <button
              type="button"
              onClick={onStop}
              className="h-12 rounded-2xl bg-ink-100 text-[15px] font-bold text-ink-900 transition active:scale-[0.98] dark:bg-ink-700 dark:text-white"
            >
              {t.nav.back}
            </button>
            {reportUrl && !normal && (
              <button
                type="button"
                onClick={share}
                disabled={sharing}
                className="flex h-12 items-center gap-2 rounded-2xl bg-accent px-4 text-[15px] font-semibold text-ink-900 transition active:scale-[0.98] disabled:opacity-60"
              >
                {sharing ? <Loader2 size={17} className="animate-spin" /> : <Share2 size={17} />}
                {t.more.report.share}
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  /* ---------------------------------------------------------- Onderweg */
  const eta = nav.eta != null ? new Date(Date.now() + nav.eta * 1000) : null;
  const searching = nav.gps === "searching" && !simulate;

  return (
    <>
      {/* Bovenste navigatiekaart */}
      <div
        ref={topRef}
        className="pointer-events-none fixed inset-x-0 top-0 z-40 mx-auto max-w-xl px-3"
        style={{ paddingTop: "calc(var(--sat) + 10px)" }}
      >
        <div className={`${card} overflow-hidden bg-ink-900 text-white dark:bg-ink-800`} aria-live="polite">
          <div className="flex items-center gap-4 px-4 py-3.5">
            <span className="grid h-14 w-14 shrink-0 place-items-center rounded-2xl bg-white/10">
              {nav.rerouting || searching ? (
                <Loader2 size={30} className="animate-spin" />
              ) : (
                <Icon size={34} strokeWidth={2.4} />
              )}
            </span>
            <div className="min-w-0 flex-1">
              {nav.rerouting || searching ? (
                <p className="text-[18px] font-semibold">{nav.rerouting ? t.nav.rerouting : t.more.gpsSearching}</p>
              ) : (
                <>
                  <p className="tnum text-[26px] font-bold leading-none tracking-tight">{p ? dist(p.distToNext) : "–"}</p>
                  <p className="mt-1 truncate text-[15px] font-medium text-white/85">{name || text}</p>
                  {name && <p className="truncate text-[12px] text-white/55">{text}</p>}
                </>
              )}
            </div>
          </div>
          {step && !nav.rerouting && !searching && p && p.distToNext < 1500 && (
            <div className="px-4 pb-3 empty:hidden">
              <Lanes step={step} label={t.more.lanes} />
            </div>
          )}
          {step2 && Icon2 && !nav.rerouting && !searching && (
            <div className="flex items-center gap-2 border-t border-white/10 bg-black/15 px-4 py-2 text-[13px] text-white/75">
              <span className="font-medium">{t.nav.then}</span>
              <Icon2 size={16} strokeWidth={2.6} />
              <span className="truncate">{roadName(step2) || instruction(step2, locale, { isFinal: tracker!.isFinal(p!.next2) })}</span>
            </div>
          )}
        </div>

        {nav.banner && (
          <button
            type="button"
            onClick={onClearBanner}
            className={`${card} pop-in mt-2 block w-full bg-accent px-4 py-3 text-left text-[14px] font-semibold text-ink-900`}
          >
            {nav.banner}
          </button>
        )}

        <div className="mt-2 flex flex-wrap gap-2">
          {nav.trafficAhead && nav.trafficAhead.dist < 8000 && (
            <span className="pop-in tnum flex items-center gap-1.5 rounded-full bg-danger px-3 py-1.5 text-[12.5px] font-bold text-white shadow-lg">
              <TrafficIcon kind={nav.trafficAhead.kind} size={14} />
              {t.traffic.banner(nav.trafficAhead.kind, dist(nav.trafficAhead.dist), nav.trafficAhead.delay >= 60 ? dur(nav.trafficAhead.delay) : "")}
            </span>
          )}
          {simulate && (
            <span className="rounded-full bg-amber-400/95 px-2.5 py-1 text-[11px] font-semibold text-ink-900 shadow">{t.nav.sim}</span>
          )}
          {nav.gps === "weak" && !simulate && (
            <span className="pop-in flex items-center gap-1 rounded-full bg-white/95 px-2.5 py-1 text-[11px] font-semibold text-ink-700 shadow dark:bg-ink-800 dark:text-ink-200">
              <Satellite size={12} /> {t.more.gpsWeak}
            </span>
          )}
        </div>
      </div>

      {/* Snelheid + limiet, links boven de balk */}
      <div className="pointer-events-none fixed left-3 z-30 flex items-end gap-2" style={{ bottom: "calc(var(--sab) + 104px)" }}>
        <div
          className={`grid h-[58px] w-[58px] place-items-center rounded-full shadow-lg ring-1 ring-black/5 transition-colors ${
            over ? "bg-danger text-white" : "bg-white text-ink-900 dark:bg-ink-850 dark:text-ink-50 dark:ring-white/8"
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
              units === "imperial" ? "rounded-md border-2 border-ink-900" : "rounded-full border-[4px] border-danger"
            }`}
            aria-label={`${t.nav.limit} ${speedValue(limit, units)}`}
          >
            <span className="tnum text-[15px] font-bold leading-none">{speedValue(limit, units)}</span>
          </div>
        )}
      </div>

      {/* Rechts: overzicht, geluid, nooduitgang */}
      <div className="fixed right-3 z-30 flex flex-col items-end gap-2.5" style={{ bottom: "calc(var(--sab) + 104px)" }}>
        {menuOpen && (
          <div className={`${card} pop-in mb-1 w-60 overflow-hidden bg-white dark:bg-ink-850`}>
            <p className="px-4 pb-1 pt-3 text-[11px] font-semibold uppercase tracking-wide text-ink-400">{t.nav.emergency}</p>
            {!nav.plain && (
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
            )}
            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                onMapStyle();
              }}
              className="block w-full px-4 py-3 text-left text-[14px] font-medium hover:bg-ink-50 dark:hover:bg-ink-800"
            >
              {t.mapStyle.open}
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
        <RoundButton label={t.more.overview} onClick={onOverview}>
          <MapIcon size={19} />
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
            <p className="tnum text-[22px] font-bold leading-tight tracking-tight">{nav.eta != null ? dur(nav.eta) : "–"}</p>
            <p className="tnum truncate text-[13px] text-ink-500 dark:text-ink-400">
              {eta ? `${clock(eta)} ${t.nav.arrival}` : ""}
              {p ? ` · ${dist(p.remainingDist)}` : ""}
            </p>
          </div>
          <button
            type="button"
            onClick={onStop}
            className="h-12 shrink-0 rounded-2xl bg-danger px-6 text-[15px] font-semibold text-white transition active:scale-95"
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
