"use client";

import { ArrowDownUp, BookmarkPlus, ChevronUp, GripVertical, LocateFixed, Loader2, MapPin, Pencil, Plus, Repeat, Settings2, SlidersHorizontal, UserRound, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useAccountText } from "@/lib/accountText";
import { useI18n } from "@/lib/i18n";
import { toPlace, useSavedPlaces } from "@/lib/savedPlaces";
import type { LngLat, Place, StopKind } from "@/lib/types";
import { Avatar } from "./AccountSheet";
import { KindBadge } from "./KindIcon";
import { PLACE_ICON, type PlacesIntent } from "./PlacesSheet";

/** Eén regel in het zoekpaneel: vertrek, tussenstop of bestemming. */
export interface Slot {
  id: string;
  place: Place | null;
  /** Door ViaVia gekozen stop (highlight), niet door jou ingevuld. */
  auto?: { stopId: string; kind: StopKind };
}

export const MAX_VIA = 5;
/** Keuzes voor de duur van een rondrit (minuten). */
export const LOOP_MINUTES = [30, 60, 90, 120, 180] as const;
const ROW_H = 46;

interface Props {
  slots: Slot[];
  onChange: (slots: Slot[]) => void;
  onLocate: () => void;
  locating: boolean;
  onOpenOptions: () => void;
  activeFilters: number;
  bias?: LngLat;
  onHeight?: (h: number) => void;
  onToast: (msg: string) => void;
  /** Een door ViaVia gekozen stop weghalen (de route wordt opnieuw gepland). */
  onRemoveAuto: (stopId: string) => void;
  /** Rondrit: gewenste duur in minuten, of null voor een gewone rit naar een bestemming. */
  loop: number | null;
  onLoop: (minutes: number | null) => void;
  /** Ingeklapt tot één regel (als er een route staat), zodat je de kaart ziet. */
  collapsed?: boolean;
  onExpand?: () => void;
  /** Weer inklappen (alleen als er een route is). */
  onCollapse?: () => void;
  /** Account: null = accounts staan uit. */
  account: { name: string | null } | null;
  onAccount: () => void;
  onManagePlaces: (intent: PlacesIntent) => void;
}

function useDebounced<T>(value: T, ms: number) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

let nextId = 1;
export const newSlot = (place: Place | null = null): Slot => ({ id: `s${Date.now().toString(36)}${nextId++}`, place });

/** Begin en eind zijn altijd gewone punten (een highlight die daar belandt, wordt vastgezet). */
function pinEnds(slots: Slot[]): Slot[] {
  return slots.map((s, i) => (i === 0 || i === slots.length - 1) && s.auto ? { ...s, auto: undefined } : s);
}

export default function SearchPanel({
  slots,
  onChange,
  onLocate,
  locating,
  onOpenOptions,
  activeFilters,
  bias,
  onHeight,
  onToast,
  onRemoveAuto,
  loop,
  onLoop,
  collapsed = false,
  onExpand,
  onCollapse,
  account,
  onAccount,
  onManagePlaces,
}: Props) {
  const { t, locale } = useI18n();
  const at = useAccountText();
  const saved = useSavedPlaces();
  const [active, setActive] = useState<string | null>(null);
  const [text, setText] = useState<Record<string, string>>({});
  const [results, setResults] = useState<Place[]>([]);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [drag, setDrag] = useState<{ id: string; dy: number } | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const inputs = useRef<Record<string, HTMLInputElement | null>>({});
  const slotsRef = useRef(slots);
  slotsRef.current = slots;

  // Labels van gekozen plekken doorzetten naar de velden (ook na wisselen of slepen).
  const placeKey = slots.map((s) => `${s.id}:${s.place?.label ?? ""}`).join("|");
  useEffect(() => {
    setText((cur) => {
      const next: Record<string, string> = {};
      for (const s of slotsRef.current) next[s.id] = s.place ? s.place.label : s.id === active ? (cur[s.id] ?? "") : (cur[s.id] ?? "");
      return next;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [placeKey]);

  const activeSlot = slots.find((s) => s.id === active) ?? null;
  const query = active ? (text[active] ?? "") : "";
  const debounced = useDebounced(query, 350);

  useEffect(() => {
    if (!active) return;
    if (debounced.trim().length < 3 || debounced === activeSlot?.place?.label) {
      setResults([]);
      setLoading(false);
      return;
    }
    const ctrl = new AbortController();
    setLoading(true);
    setFailed(false);
    const qs = new URLSearchParams({ q: debounced, lang: locale });
    if (bias) {
      qs.set("lat", String(bias[1]));
      qs.set("lon", String(bias[0]));
    }
    fetch(`/api/geocode?${qs}`, { signal: ctrl.signal })
      .then((r) => r.json())
      .then((j: { results: Place[]; error?: string }) => {
        setResults(j.results ?? []);
        setFailed(Boolean(j.error));
      })
      .catch((e) => {
        if (e.name !== "AbortError") setFailed(true);
      })
      .finally(() => {
        if (!ctrl.signal.aborted) setLoading(false);
      });
    return () => ctrl.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debounced, active, bias, locale]);

  // Klik buiten het paneel sluit de suggesties.
  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) {
        setActive(null);
        setResults([]);
      }
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, []);

  // Hoogte doorgeven voor de kaart-padding.
  useEffect(() => {
    if (!panelRef.current || !onHeight) return;
    const ro = new ResizeObserver(() => onHeight(panelRef.current!.getBoundingClientRect().bottom));
    ro.observe(panelRef.current);
    onHeight(panelRef.current.getBoundingClientRect().bottom);
    return () => ro.disconnect();
  }, [onHeight, collapsed]);

  // Ingeklapt: geen open zoekveld meer.
  useEffect(() => {
    if (collapsed) {
      setActive(null);
      setResults([]);
    }
  }, [collapsed]);

  const setPlace = (id: string, place: Place | null) => onChange(slotsRef.current.map((s) => (s.id === id ? { ...s, place } : s)));

  const pick = (p: Place) => {
    if (!active) return;
    const updated = slotsRef.current.map((s) => (s.id === active ? { ...s, place: p } : s));
    onChange(updated);
    setText((cur) => ({ ...cur, [active]: p.label }));
    setResults([]);
    // Volgende lege regel meteen klaarzetten.
    // Bij een rondrit is de bestemming verborgen (= vertrekpunt): die niet invullen.
    const next = updated.find((s, i) => !s.place && s.id !== active && !(loop != null && i === updated.length - 1));
    setActive(next?.id ?? null);
    if (next) requestAnimationFrame(() => inputs.current[next.id]?.focus());
    else (document.activeElement as HTMLElement | null)?.blur();
  };

  const addStop = () => {
    const via = slots.filter((s) => !s.auto).length - 2;
    if (via >= MAX_VIA) {
      onToast(t.search.maxStops(MAX_VIA));
      return;
    }
    const slot = newSlot();
    onChange([...slots.slice(0, -1), slot, slots[slots.length - 1]]);
    setActive(slot.id);
    requestAnimationFrame(() => inputs.current[slot.id]?.focus());
  };

  const removeSlot = (id: string) => {
    if (slots.length <= 2) return;
    const slot = slots.find((s) => s.id === id);
    if (active === id) setActive(null);
    // Door ViaVia gekozen: niet alleen weghalen, maar ook niet opnieuw kiezen.
    if (slot?.auto) {
      onRemoveAuto(slot.auto.stopId);
      return;
    }
    onChange(pinEnds(slots.filter((s) => s.id !== id)));
  };

  const swap = () => onChange([...slots].reverse());

  /* ------------------------------------------------------------- Slepen */
  const dragStart = useRef<{ y: number; index: number } | null>(null);
  const onHandleDown = useCallback((e: React.PointerEvent, id: string) => {
    e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    dragStart.current = { y: e.clientY, index: slotsRef.current.findIndex((s) => s.id === id) };
    setDrag({ id, dy: 0 });
    setActive(null);
  }, []);
  const onHandleMove = useCallback(
    (e: React.PointerEvent) => {
      const st = dragStart.current;
      if (!st || !drag) return;
      const dy = e.clientY - st.y;
      const cur = slotsRef.current;
      const from = cur.findIndex((s) => s.id === drag.id);
      const target = Math.max(0, Math.min(cur.length - 1, st.index + Math.round(dy / ROW_H)));
      if (target !== from) {
        const next = [...cur];
        const [moved] = next.splice(from, 1);
        next.splice(target, 0, moved);
        onChange(next);
      }
      setDrag({ id: drag.id, dy: dy - (target - st.index) * ROW_H });
    },
    [drag, onChange],
  );
  const onHandleUp = useCallback(() => {
    const moved = dragStart.current && slotsRef.current.findIndex((s) => s.id === drag?.id) !== dragStart.current.index;
    dragStart.current = null;
    setDrag(null);
    // Zelf geschoven? Dan worden de stops van ViaVia jouw stops, in deze volgorde.
    if (moved) onChange(slotsRef.current.map((s) => (s.auto ? { ...s, auto: undefined } : s)));
  }, [drag, onChange]);

  const canReorder = slots.length > (loop != null ? 3 : 2);
  const durLabel = (m: number) =>
    m < 60 ? `${m} min` : `${m % 60 ? `${Math.floor(m / 60)}½` : m / 60} ${locale === "nl" ? "u" : "h"}`;

  // Rondrit: de laatste regel wordt "terug naar je vertrekpunt".
  const loopRow = () => (
    <div className="relative flex items-center gap-3 pl-4 pr-3" style={{ height: ROW_H }}>
      <span className="relative z-[1] grid w-3.5 shrink-0 place-items-center bg-white dark:bg-ink-850" aria-hidden>
        <Repeat size={15} strokeWidth={2.6} className="text-accent dark:text-accent-bright" />
      </span>
      <span className="min-w-0 flex-1 truncate text-[15px] font-medium text-ink-700 dark:text-ink-200">{t.search.loopBack}</span>
    </div>
  );

  const row = (slot: Slot, i: number) => {
    const isStart = i === 0;
    const isEnd = i === slots.length - 1;
    const isVia = !isStart && !isEnd;
    const value = text[slot.id] ?? "";
    const placeholder = isStart ? t.search.start : isEnd ? t.search.end : t.search.via;
    const label = isStart ? t.search.startLabel : isEnd ? t.search.endLabel : t.search.viaLabel(i);
    const dragging = drag?.id === slot.id;
    return (
      <div
        key={slot.id}
        className={`relative flex items-center gap-3 pl-4 pr-1.5 ${dragging ? "z-10 rounded-xl bg-white shadow-lg ring-1 ring-black/5 dark:bg-ink-800" : ""}`}
        style={{ height: ROW_H, transform: dragging ? `translateY(${drag!.dy}px)` : undefined, transition: dragging ? "none" : "transform 150ms" }}
      >
        <span className="relative z-[1] grid w-3.5 shrink-0 place-items-center" aria-hidden>
          {isStart ? (
            <span className="h-3 w-3 rounded-full border-[2.5px] border-ink-500 bg-white dark:border-ink-300 dark:bg-ink-850" />
          ) : isEnd ? (
            <MapPin size={16} strokeWidth={2.6} className="text-danger" />
          ) : slot.auto || (slot.place?.kind && slot.place.kind !== "custom") ? (
            <span className="-mx-[3px] rounded-full ring-2 ring-white dark:ring-ink-850">
              <KindBadge kind={slot.auto?.kind ?? slot.place!.kind!} size={20} />
            </span>
          ) : (
            <span className="h-2.5 w-2.5 rounded-full bg-ink-400 ring-2 ring-white dark:ring-ink-850" />
          )}
        </span>
        <input
          ref={(n) => void (inputs.current[slot.id] = n)}
          value={value}
          onChange={(e) => {
            setText((cur) => ({ ...cur, [slot.id]: e.target.value }));
            if (slot.place || slot.auto) onChange(slotsRef.current.map((x) => (x.id === slot.id ? { ...x, place: null, auto: undefined } : x)));
          }}
          onFocus={(e) => {
            setActive(slot.id);
            e.currentTarget.select();
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && results[0]) pick(results[0]);
            if (e.key === "Escape") (e.target as HTMLInputElement).blur();
          }}
          placeholder={placeholder}
          className="min-w-0 flex-1 truncate bg-transparent text-[15px] font-medium text-ink-900 placeholder:font-normal placeholder:text-ink-400 focus:outline-none dark:text-ink-50 dark:placeholder:text-ink-500"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="search"
          aria-label={label}
        />
        {value && active === slot.id && slots.length <= 2 && (
          <button
            type="button"
            onPointerDown={(e) => e.preventDefault()}
            onClick={() => {
              setText((cur) => ({ ...cur, [slot.id]: "" }));
              setPlace(slot.id, null);
              inputs.current[slot.id]?.focus();
            }}
            className="grid h-8 w-8 place-items-center rounded-full text-ink-400 hover:bg-ink-100 dark:hover:bg-ink-700"
            aria-label={t.search.clear}
          >
            <X size={15} />
          </button>
        )}
        {slots.length > 2 && (
          <button
            type="button"
            onPointerDown={(e) => e.preventDefault()}
            onClick={() => removeSlot(slot.id)}
            className="grid h-8 w-8 place-items-center rounded-full text-ink-400 hover:bg-ink-100 hover:text-ink-700 dark:hover:bg-ink-700 dark:hover:text-ink-200"
            aria-label={t.search.removeStop}
            title={t.search.removeStop}
          >
            <X size={16} />
          </button>
        )}
        {canReorder && (
          <span
            role="button"
            tabIndex={-1}
            aria-label={t.search.reorder}
            title={t.search.reorder}
            onPointerDown={(e) => onHandleDown(e, slot.id)}
            onPointerMove={onHandleMove}
            onPointerUp={onHandleUp}
            onPointerCancel={onHandleUp}
            className="grid h-8 w-7 cursor-grab touch-none place-items-center text-ink-300 active:cursor-grabbing dark:text-ink-600"
          >
            <GripVertical size={16} />
          </span>
        )}
      </div>
    );
  };

  const iconBtn =
    "relative grid h-10 w-10 place-items-center rounded-full text-ink-600 transition hover:bg-ink-100 active:scale-95 dark:text-ink-300 dark:hover:bg-ink-700";
  const showResults = active && (loading || results.length > 0 || failed || query.trim().length >= 3);

  /* ---------------------------------------------------- Eigen plekken */
  const labels = { home: at.places.home, work: at.places.work };
  const home = saved.find((x) => x.type === "home");
  const work = saved.find((x) => x.type === "work");
  const isLoopEnd = loop != null && activeSlot != null && slots[slots.length - 1].id === activeSlot.id;
  const showSaved = Boolean(active && !isLoopEnd && (query.trim().length < 3 || (activeSlot?.place && query === activeSlot.place.label)));
  const near = (a: LngLat, b: LngLat) => Math.abs(a[0] - b[0]) < 1e-4 && Math.abs(a[1] - b[1]) < 1e-4;
  const canSaveActive =
    activeSlot?.place && !activeSlot.auto && !saved.some((x) => near(x.coord, activeSlot.place!.coord)) ? activeSlot.place : null;
  const savedRow = (key: string, Icon: typeof MapPin, title: string, sub: string | undefined, onClick: () => void, muted = false) => (
    <li key={key}>
      <button
        type="button"
        onPointerDown={(e) => e.preventDefault()}
        onClick={onClick}
        className="flex w-full items-center gap-3 px-4 py-2.5 text-left transition hover:bg-ink-50 active:bg-ink-100 dark:hover:bg-ink-800 dark:active:bg-ink-700"
      >
        <span
          className={`grid h-8 w-8 shrink-0 place-items-center rounded-full ${
            muted ? "bg-ink-100 text-ink-500 dark:bg-ink-800 dark:text-ink-300" : "bg-accent-soft text-accent dark:bg-accent/15 dark:text-accent-bright"
          }`}
        >
          <Icon size={15} />
        </span>
        <span className="min-w-0">
          <span className={`block truncate text-[15px] font-medium ${muted ? "text-accent dark:text-accent-bright" : ""}`}>{title}</span>
          {sub && <span className="block truncate text-[12.5px] text-ink-500 dark:text-ink-400">{sub}</span>}
        </span>
      </button>
    </li>
  );
  const savedList = (
    <div className="surface pointer-events-auto fade-up mt-2 max-h-[50dvh] overflow-y-auto rounded-[20px] py-1.5">
      <p className="px-4 pb-1 pt-1.5 text-[11.5px] font-semibold uppercase tracking-[0.06em] text-ink-400">{at.places.heading}</p>
      <ul>
        {home
          ? savedRow(home.id, PLACE_ICON.home, labels.home, home.address, () => pick(toPlace(home, labels)))
          : savedRow("set-home", PLACE_ICON.home, at.places.setHome, undefined, () => onManagePlaces({ type: "home" }), true)}
        {work
          ? savedRow(work.id, PLACE_ICON.work, labels.work, work.address, () => pick(toPlace(work, labels)))
          : savedRow("set-work", PLACE_ICON.work, at.places.setWork, undefined, () => onManagePlaces({ type: "work" }), true)}
        {saved
          .filter((x) => x.type === "custom")
          .map((x) => savedRow(x.id, PLACE_ICON.custom, x.name, x.address, () => pick(toPlace(x, labels))))}
        {canSaveActive &&
          savedRow("save-this", BookmarkPlus, at.places.saveThis, canSaveActive.label, () => onManagePlaces({ type: "custom", place: canSaveActive }), true)}
      </ul>
      <div className="mt-1 border-t border-ink-100 px-2 pt-1 dark:border-ink-800">
        <button
          type="button"
          onPointerDown={(e) => e.preventDefault()}
          onClick={() => onManagePlaces({})}
          className="flex h-9 items-center gap-1.5 rounded-full px-2.5 text-[13px] font-semibold text-ink-600 transition hover:bg-ink-100 dark:text-ink-300 dark:hover:bg-ink-800"
        >
          <Settings2 size={14} /> {at.places.manage}
        </button>
      </div>
    </div>
  );

  /* ------------------------------------------------------------ Account */
  const accountBtn = account ? (
    <button
      type="button"
      onClick={onAccount}
      className={iconBtn}
      aria-label={account.name ? `${at.account.button}: ${account.name}` : at.account.signIn}
      title={account.name ?? at.account.signIn}
    >
      {account.name ? (
        <Avatar name={account.name} size={30} />
      ) : (
        <span className="grid h-[30px] w-[30px] place-items-center rounded-full ring-[1.5px] ring-inset ring-ink-300 dark:ring-ink-600">
          <UserRound size={17} />
        </span>
      )}
    </button>
  ) : null;

  /* ---------------------------------------------------- Ingeklapte balk */
  if (collapsed) {
    const filled = slots.filter((s) => s.place);
    const first = slots[0].place?.label ?? "";
    const last = loop != null ? null : slots[slots.length - 1].place?.label ?? "";
    const mids = slots.slice(1, -1).filter((s) => s.place).length;
    const durText = loop != null ? (loop < 60 ? `${loop} min` : `${loop % 60 ? `${Math.floor(loop / 60)}½` : loop / 60} ${locale === "nl" ? "u" : "h"}`) : "";
    return (
      <div
        ref={wrapRef}
        className="pointer-events-none fixed inset-x-0 top-0 z-30 mx-auto max-w-xl px-3 ls:right-auto ls:mx-0 ls:w-[calc(var(--col)+var(--sal)+12px)] ls:pl-[calc(var(--sal)+12px)] ls:pr-0"
        style={{ paddingTop: "calc(var(--sat) + 10px)" }}
      >
        <div ref={panelRef} className="surface fade-up pointer-events-auto flex items-center gap-1 rounded-[22px] py-1.5 pl-1.5 pr-1.5">
          <button
            type="button"
            onClick={onExpand}
            className="flex min-w-0 flex-1 items-center gap-3 rounded-[18px] py-1 pl-2.5 pr-1 text-left transition hover:bg-ink-50 dark:hover:bg-ink-800/60"
            aria-label={at.overview.edit}
          >
            <span className="flex w-3.5 shrink-0 flex-col items-center" aria-hidden>
              <span className="h-2.5 w-2.5 rounded-full border-[2.2px] border-ink-500 dark:border-ink-300" />
              <span className="my-0.5 h-3 border-l-2 border-dotted border-ink-300 dark:border-ink-600" />
              {loop != null ? (
                <Repeat size={12} strokeWidth={2.8} className="text-accent dark:text-accent-bright" />
              ) : (
                <MapPin size={13} strokeWidth={2.8} className="text-danger" />
              )}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[15px] font-semibold leading-tight">
                {loop != null ? `${at.overview.loop} · ${durText}` : `${first} → ${last}`}
              </span>
              <span className="block truncate text-[12.5px] text-ink-500 dark:text-ink-400">
                {loop != null ? first : mids > 0 ? at.overview.via(mids) : (filled.length >= 2 && slots[slots.length - 1].place?.sub) || at.overview.edit}
              </span>
            </span>
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-ink-500 dark:text-ink-400" aria-hidden>
              <Pencil size={16} />
            </span>
          </button>
          {accountBtn}
        </div>
      </div>
    );
  }

  return (
    <div
      ref={wrapRef}
      className="pointer-events-none fixed inset-x-0 top-0 z-30 mx-auto max-w-xl px-3 ls:right-auto ls:mx-0 ls:w-[calc(var(--col)+var(--sal)+12px)] ls:pl-[calc(var(--sal)+12px)] ls:pr-0"
      style={{ paddingTop: "calc(var(--sat) + 10px)" }}
    >
      <div ref={panelRef} className="surface pointer-events-auto rounded-[22px]">
        <div className="flex items-stretch">
          <div className="relative min-w-0 flex-1 py-1">
            {/* Verbindingslijn tussen de punten */}
            <span
              className="pointer-events-none absolute left-[22.5px] border-l-2 border-dotted border-ink-300 dark:border-ink-600"
              style={{ top: 4 + ROW_H / 2 + 8, height: (slots.length - 1) * ROW_H - 16 }}
              aria-hidden
            />
            {slots.map((s, i) => (
              <div key={s.id}>
                {i > 0 && <div className="ml-[46px] mr-3 h-px bg-ink-100 dark:bg-ink-800" />}
                {loop != null && i === slots.length - 1 ? loopRow() : row(s, i)}
              </div>
            ))}
          </div>
          <div className="flex flex-col items-center justify-start gap-0.5 py-1.5 pr-1.5">
            <button type="button" onClick={onLocate} className={iconBtn} aria-label={t.search.locate} title={t.search.locate}>
              {locating ? <Loader2 size={19} className="animate-spin" /> : <LocateFixed size={19} />}
            </button>
            {account ? (
              accountBtn
            ) : (
              <button type="button" onClick={onOpenOptions} className={iconBtn} aria-label={t.search.options} title={t.search.options}>
                <SlidersHorizontal size={18} />
                {activeFilters > 0 && (
                  <span className="tnum absolute right-1 top-1 grid h-4 min-w-4 place-items-center rounded-full bg-accent px-1 text-[10px] font-semibold leading-none text-white">
                    {activeFilters}
                  </span>
                )}
              </button>
            )}
          </div>
        </div>
        <div className="flex items-center gap-1 border-t border-ink-100 px-2 py-1.5 dark:border-ink-800">
          <button
            type="button"
            onClick={addStop}
            className="flex h-8 items-center gap-1.5 rounded-full px-2.5 text-[13px] font-semibold text-accent transition hover:bg-accent-soft active:scale-[0.97] dark:text-accent-bright dark:hover:bg-accent/15"
          >
            <Plus size={15} strokeWidth={2.6} /> {t.search.addStop}
          </button>
          <button
            type="button"
            onClick={() => onLoop(loop != null ? null : 60)}
            aria-pressed={loop != null}
            className={`flex h-8 items-center gap-1.5 rounded-full px-2.5 text-[13px] font-semibold transition active:scale-[0.97] ${
              loop != null
                ? "bg-accent text-white"
                : "text-ink-600 hover:bg-ink-100 dark:text-ink-300 dark:hover:bg-ink-800"
            }`}
          >
            <Repeat size={14} strokeWidth={2.4} /> {t.search.loop}
          </button>
          {loop == null && slots.length === 2 && slots.some((s) => s.place) && (
            <button
              type="button"
              onClick={swap}
              className="ml-auto flex h-8 items-center gap-1.5 rounded-full px-2.5 text-[13px] font-medium text-ink-500 transition hover:bg-ink-100 active:scale-[0.97] dark:text-ink-400 dark:hover:bg-ink-800"
            >
              <ArrowDownUp size={14} /> {t.search.swap}
            </button>
          )}
        </div>
        {loop != null && (
          <div className="border-t border-ink-100 px-3 pb-2.5 pt-2 dark:border-ink-800">
            <p className="mb-1.5 text-[12px] font-medium text-ink-500 dark:text-ink-400">{t.search.loopDuration}</p>
            <div className="flex gap-1.5" role="radiogroup" aria-label={t.search.loopDuration}>
              {LOOP_MINUTES.map((m) => (
                <button
                  key={m}
                  type="button"
                  role="radio"
                  aria-checked={loop === m}
                  onClick={() => onLoop(m)}
                  className={`tnum h-8 flex-1 rounded-full text-[13px] font-semibold transition active:scale-[0.96] ${
                    loop === m
                      ? "bg-ink-900 text-white dark:bg-white dark:text-ink-900"
                      : "bg-ink-100 text-ink-700 dark:bg-ink-800 dark:text-ink-200"
                  }`}
                >
                  {durLabel(m)}
                </button>
              ))}
            </div>
          </div>
        )}
        {onCollapse && (
          <button
            type="button"
            onClick={onCollapse}
            className="flex w-full items-center justify-center gap-1.5 rounded-b-[22px] border-t border-ink-100 py-2 text-[13px] font-semibold text-ink-600 transition hover:bg-ink-50 dark:border-ink-800 dark:text-ink-300 dark:hover:bg-ink-800/60"
          >
            <ChevronUp size={16} /> {at.overview.done}
          </button>
        )}
      </div>

      {showSaved && savedList}

      {showResults && !showSaved && (
        <ul className="surface pointer-events-auto fade-up mt-2 max-h-[50dvh] overflow-y-auto rounded-[20px] py-1.5" role="listbox">
          {loading &&
            results.length === 0 &&
            [0, 1, 2].map((i) => (
              <li key={i} className="flex items-center gap-3 px-4 py-3">
                <span className="skeleton h-8 w-8 rounded-full" />
                <span className="flex-1 space-y-1.5">
                  <span className="skeleton block h-3 w-2/3 rounded" />
                  <span className="skeleton block h-2.5 w-1/3 rounded" />
                </span>
              </li>
            ))}
          {results.map((p, i) => (
            <li key={`${p.coord.join(",")}-${i}`}>
              <button
                type="button"
                onPointerDown={(e) => e.preventDefault()}
                onClick={() => pick(p)}
                className="flex w-full items-center gap-3 px-4 py-2.5 text-left transition hover:bg-ink-50 active:bg-ink-100 dark:hover:bg-ink-800 dark:active:bg-ink-700"
                role="option"
                aria-selected={false}
              >
                <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-ink-100 text-ink-500 dark:bg-ink-800 dark:text-ink-300">
                  <MapPin size={15} />
                </span>
                <span className="min-w-0">
                  <span className="block truncate text-[15px] font-medium">{p.label}</span>
                  {p.sub && <span className="block truncate text-[12.5px] text-ink-500 dark:text-ink-400">{p.sub}</span>}
                </span>
              </button>
            </li>
          ))}
          {!loading && !results.length && (
            <li className="px-4 py-3 text-[13.5px] text-ink-500 dark:text-ink-400">{failed ? t.search.failed : t.search.none}</li>
          )}
        </ul>
      )}
    </div>
  );
}
