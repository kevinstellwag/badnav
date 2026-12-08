"use client";

import { ArrowUpDown, LocateFixed, Loader2, MapPin, SlidersHorizontal, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useI18n } from "@/lib/i18n";
import type { LngLat, Place } from "@/lib/types";

type Field = "start" | "end";

interface Props {
  start: Place | null;
  end: Place | null;
  onChange: (field: Field, place: Place | null) => void;
  onSwap: () => void;
  onLocate: () => void;
  locating: boolean;
  onOpenOptions: () => void;
  activeFilters: number;
  bias?: LngLat;
  onHeight?: (h: number) => void;
}

function useDebounced<T>(value: T, ms: number) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

export default function SearchPill({
  start,
  end,
  onChange,
  onSwap,
  onLocate,
  locating,
  onOpenOptions,
  activeFilters,
  bias,
  onHeight,
}: Props) {
  const { t, locale } = useI18n();
  const [active, setActive] = useState<Field | null>(null);
  const [text, setText] = useState<Record<Field, string>>({ start: start?.label ?? "", end: end?.label ?? "" });
  const [results, setResults] = useState<Place[]>([]);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const pillRef = useRef<HTMLDivElement>(null);
  const inputs = { start: useRef<HTMLInputElement>(null), end: useRef<HTMLInputElement>(null) };

  // Externe wijzigingen (bijv. huidige locatie, wisselen) doorzetten naar de velden.
  useEffect(() => setText((t) => ({ ...t, start: start?.label ?? "" })), [start]);
  useEffect(() => setText((t) => ({ ...t, end: end?.label ?? "" })), [end]);

  const query = active ? text[active] : "";
  const debounced = useDebounced(query, 380);

  useEffect(() => {
    if (!active) return;
    const current = active === "start" ? start : end;
    if (debounced.trim().length < 3 || debounced === current?.label) {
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
  }, [debounced, active, bias, start, end, locale]);

  // Klik buiten de pil sluit de suggesties.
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
    if (!pillRef.current || !onHeight) return;
    const ro = new ResizeObserver(() => {
      const r = pillRef.current!.getBoundingClientRect();
      onHeight(r.bottom);
    });
    ro.observe(pillRef.current);
    return () => ro.disconnect();
  }, [onHeight]);

  const pick = (p: Place) => {
    if (!active) return;
    onChange(active, p);
    setText((t) => ({ ...t, [active]: p.label }));
    setResults([]);
    const next: Field | null = active === "start" && !end ? "end" : null;
    setActive(next);
    if (next) inputs[next].current?.focus();
    else (document.activeElement as HTMLElement | null)?.blur();
  };

  const row = (field: Field) => {
    const isStart = field === "start";
    const value = text[field];
    const place = isStart ? start : end;
    return (
      <label className="flex h-11 items-center gap-3 pl-4 pr-2">
        {isStart ? (
          <span className="h-3 w-3 shrink-0 rounded-full border-[2.5px] border-ink-700 dark:border-ink-200" aria-hidden />
        ) : (
          <span className="grid h-3 w-3 shrink-0 place-items-center rounded-[3px] bg-ink-900 dark:bg-ink-50" aria-hidden />
        )}
        <input
          ref={inputs[field]}
          value={value}
          onChange={(e) => {
            setText((t) => ({ ...t, [field]: e.target.value }));
            if (place) onChange(field, null);
          }}
          onFocus={(e) => {
            setActive(field);
            e.currentTarget.select();
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && results[0]) pick(results[0]);
            if (e.key === "Escape") (e.target as HTMLInputElement).blur();
          }}
          placeholder={isStart ? t.search.start : t.search.end}
          className="min-w-0 flex-1 bg-transparent text-[15px] font-medium text-ink-900 placeholder:font-normal placeholder:text-ink-400 focus:outline-none dark:text-ink-50 dark:placeholder:text-ink-500"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="search"
          aria-label={isStart ? t.search.startLabel : t.search.endLabel}
        />
        {value && active === field && (
          <button
            type="button"
            onPointerDown={(e) => e.preventDefault()}
            onClick={() => {
              setText((t) => ({ ...t, [field]: "" }));
              onChange(field, null);
              inputs[field].current?.focus();
            }}
            className="grid h-7 w-7 place-items-center rounded-full text-ink-400 hover:bg-ink-100 dark:hover:bg-ink-700"
            aria-label={t.search.clear}
          >
            <X size={15} />
          </button>
        )}
      </label>
    );
  };

  const iconBtn =
    "relative grid h-10 w-10 place-items-center rounded-full text-ink-600 transition hover:bg-ink-100 active:scale-95 dark:text-ink-300 dark:hover:bg-ink-700";

  return (
    <div
      ref={wrapRef}
      className="pointer-events-none fixed inset-x-0 top-0 z-30 mx-auto max-w-xl px-3"
      style={{ paddingTop: "calc(var(--sat) + 10px)" }}
    >
      <div
        ref={pillRef}
        className="pointer-events-auto flex items-stretch rounded-[26px] bg-white/92 shadow-[0_6px_24px_-8px_rgba(15,20,30,0.28)] ring-1 ring-black/5 backdrop-blur-xl dark:bg-ink-850/90 dark:ring-white/8 dark:shadow-[0_6px_24px_-8px_rgba(0,0,0,0.7)]"
      >
        <div className="relative min-w-0 flex-1 py-1">
          {row("start")}
          <div className="ml-[42px] mr-2 h-px bg-ink-200 dark:bg-ink-700" />
          {row("end")}
          {/* stippellijn tussen de iconen */}
          <span
            className="pointer-events-none absolute left-[21.5px] top-[31px] h-[26px] border-l-2 border-dotted border-ink-300 dark:border-ink-600"
            aria-hidden
          />
        </div>
        <div className="flex flex-col items-center justify-center gap-0.5 border-l border-ink-200 px-1.5 dark:border-ink-700">
          <button type="button" onClick={onLocate} className={iconBtn} aria-label={t.search.locate}>
            {locating ? <Loader2 size={19} className="animate-spin" /> : <LocateFixed size={19} />}
          </button>
          <button type="button" onClick={onOpenOptions} className={iconBtn} aria-label={t.search.options}>
            <SlidersHorizontal size={18} />
            {activeFilters > 0 && (
              <span className="tnum absolute right-1 top-1 grid h-4 min-w-4 place-items-center rounded-full bg-ink-900 px-1 text-[10px] font-semibold leading-none text-white dark:bg-ink-50 dark:text-ink-900">
                {activeFilters}
              </span>
            )}
          </button>
        </div>
      </div>

      {start && end && !active && (
        <div className="pointer-events-none mt-2 flex justify-start pl-2">
          <button
            type="button"
            onClick={onSwap}
            className="pointer-events-auto flex items-center gap-1.5 rounded-full bg-white/90 px-3 py-1.5 text-xs font-medium text-ink-600 shadow-sm ring-1 ring-black/5 backdrop-blur-xl transition active:scale-95 dark:bg-ink-850/90 dark:text-ink-300 dark:ring-white/8"
          >
            <ArrowUpDown size={13} /> {t.search.swap}
          </button>
        </div>
      )}

      {active && (loading || results.length > 0 || failed || query.trim().length >= 3) && (
        <ul
          className="pointer-events-auto mt-2 max-h-[50dvh] overflow-y-auto rounded-3xl bg-white/95 py-1.5 shadow-[0_10px_30px_-10px_rgba(15,20,30,0.3)] ring-1 ring-black/5 backdrop-blur-xl dark:bg-ink-850/95 dark:ring-white/8"
          role="listbox"
        >
          {loading && results.length === 0 &&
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
                <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-ink-100 text-ink-500 dark:bg-ink-700 dark:text-ink-300">
                  <MapPin size={15} />
                </span>
                <span className="min-w-0">
                  <span className="block truncate text-[15px] font-medium">{p.label}</span>
                  {p.sub && <span className="block truncate text-xs text-ink-500 dark:text-ink-400">{p.sub}</span>}
                </span>
              </button>
            </li>
          ))}
          {!loading && !results.length && (
            <li className="px-4 py-3 text-sm text-ink-500 dark:text-ink-400">
              {failed ? t.search.failed : t.search.none}
            </li>
          )}
        </ul>
      )}
    </div>
  );
}
