"use client";

import { Briefcase, Check, Cloud, Home, Loader2, MapPin, Plus, Smartphone, Star, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { useAccountText } from "@/lib/accountText";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { placeTitle, removePlace, upsertPlace, useSavedPlaces, type PlaceType, type SavedPlace } from "@/lib/savedPlaces";
import type { LngLat, Place } from "@/lib/types";
import Sheet, { field, labelCls, primary, secondary } from "./Sheet";

export const PLACE_ICON: Record<PlaceType, typeof Home> = { home: Home, work: Briefcase, custom: Star };

export interface PlacesIntent {
  /** Meteen de editor openen voor dit soort plek (bijv. "Thuis instellen"). */
  type?: PlaceType;
  /** Vooraf ingevuld adres (bijv. "Bewaren als plek" vanuit een ingevuld veld). */
  place?: Place;
  edit?: SavedPlace;
}

export default function PlacesSheet({
  open,
  intent,
  onClose,
  onToast,
  bias,
}: {
  open: boolean;
  intent: PlacesIntent | null;
  onClose: () => void;
  onToast: (m: string) => void;
  bias?: LngLat;
}) {
  const p = useAccountText().places;
  const a = useAccountText().account;
  const { user } = useAuth();
  const places = useSavedPlaces();
  const [editor, setEditor] = useState<PlacesIntent | null>(null);

  useEffect(() => {
    if (open) setEditor(intent && (intent.type || intent.place || intent.edit) ? intent : null);
  }, [open, intent]);

  const labels = { home: p.home, work: p.work };
  const home = places.find((x) => x.type === "home");
  const work = places.find((x) => x.type === "work");
  const custom = places.filter((x) => x.type === "custom");

  const row = (sp: SavedPlace | undefined, type: PlaceType, emptyLabel?: string) => {
    const Icon = PLACE_ICON[type];
    return (
      <li key={sp?.id ?? type} className="flex items-center">
        <button
          type="button"
          onClick={() => setEditor(sp ? { edit: sp } : { type })}
          className="flex min-w-0 flex-1 items-center gap-3 py-2.5 text-left"
        >
          <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-full ${sp ? "bg-accent-soft text-accent dark:bg-accent/15 dark:text-accent-bright" : "bg-ink-100 text-ink-500 dark:bg-ink-800 dark:text-ink-400"}`}>
            <Icon size={18} />
          </span>
          <span className="min-w-0 flex-1">
            <span className={`block truncate text-[15px] font-semibold ${sp ? "" : "text-accent dark:text-accent-bright"}`}>
              {sp ? placeTitle(sp, labels) : emptyLabel}
            </span>
            {sp?.address && <span className="block truncate text-[12.5px] text-ink-500 dark:text-ink-400">{sp.address}</span>}
          </span>
        </button>
        {sp && (
          <button
            type="button"
            onClick={async () => {
              try {
                await removePlace(sp.id);
                onToast(p.removed(placeTitle(sp, labels)));
              } catch {
                onToast(a.errors.unknown);
              }
            }}
            className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-ink-400 transition hover:bg-ink-100 hover:text-danger dark:hover:bg-ink-800"
            aria-label={`${p.remove}: ${placeTitle(sp, labels)}`}
            title={p.remove}
          >
            <Trash2 size={16} />
          </button>
        )}
      </li>
    );
  };

  return (
    <Sheet open={open} onClose={onClose} label={p.title} title={editor ? (editor.edit ? placeTitle(editor.edit, labels) : editor.type === "home" ? p.setHome : editor.type === "work" ? p.setWork : p.add) : p.title} subtitle={editor ? undefined : p.sub} closeLabel={a.close} z={58}>
      {editor ? (
        <Editor
          key={JSON.stringify(editor)}
          intent={editor}
          bias={bias}
          onDone={(saved) => {
            if (saved) onToast(p.saved(placeTitle(saved, labels)));
            // Vanuit "Thuis instellen" e.d. geopend: na bewaren meteen dicht.
            if (intent && (intent.type || intent.place || intent.edit)) onClose();
            else setEditor(null);
          }}
          onCancel={() => (intent && (intent.type || intent.place || intent.edit) ? onClose() : setEditor(null))}
        />
      ) : (
        <div className="space-y-4 pb-2">
          <ul className="divide-y divide-ink-100 dark:divide-ink-800">
            {row(home, "home", p.setHome)}
            {row(work, "work", p.setWork)}
            {custom.map((c) => row(c, "custom"))}
          </ul>
          <button type="button" className={secondary} onClick={() => setEditor({ type: "custom" })}>
            <Plus size={17} /> {p.add}
          </button>
          <p className="flex items-center justify-center gap-1.5 text-center text-[12px] leading-snug text-ink-400">
            {user ? <Cloud size={13} /> : <Smartphone size={13} />}
            {user ? p.synced : p.local}
          </p>
        </div>
      )}
    </Sheet>
  );
}

function Editor({ intent, bias, onDone, onCancel }: { intent: PlacesIntent; bias?: LngLat; onDone: (p: SavedPlace | null) => void; onCancel: () => void }) {
  const p = useAccountText().places;
  const a = useAccountText().account;
  const { locale } = useI18n();
  const [type, setType] = useState<PlaceType>(intent.edit?.type ?? intent.type ?? "custom");
  const [name, setName] = useState(intent.edit?.name ?? (intent.place && intent.type === "custom" ? intent.place.label : ""));
  const initial: Place | null = intent.edit ? { label: intent.edit.address, coord: intent.edit.coord } : intent.place ?? null;
  const [picked, setPicked] = useState<Place | null>(initial);
  const [query, setQuery] = useState(initial ? [initial.label, initial.sub].filter(Boolean).join(", ") : "");
  const [results, setResults] = useState<Place[]>([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (picked || query.trim().length < 3) {
      setResults([]);
      return;
    }
    const ctrl = new AbortController();
    const id = setTimeout(() => {
      setLoading(true);
      const qs = new URLSearchParams({ q: query, lang: locale });
      if (bias) {
        qs.set("lat", String(bias[1]));
        qs.set("lon", String(bias[0]));
      }
      fetch(`/api/geocode?${qs}`, { signal: ctrl.signal })
        .then((r) => r.json())
        .then((j: { results?: Place[] }) => setResults(j.results ?? []))
        .catch(() => undefined)
        .finally(() => !ctrl.signal.aborted && setLoading(false));
    }, 300);
    return () => {
      clearTimeout(id);
      ctrl.abort();
    };
  }, [query, picked, locale, bias]);

  const save = async () => {
    if (!picked) return setError(p.pickAddress);
    if (type === "custom" && !name.trim()) return setError(a.nameRequired);
    setBusy(true);
    setError(null);
    try {
      const saved = await upsertPlace({
        id: intent.edit?.id,
        type,
        name: type === "custom" ? name.trim() : "",
        address: [picked.label, picked.sub].filter(Boolean).join(", "),
        coord: picked.coord,
      });
      onDone(saved);
    } catch {
      setError(a.errors.unknown);
      setBusy(false);
    }
  };

  const types: { id: PlaceType; label: string }[] = [
    { id: "home", label: p.home },
    { id: "work", label: p.work },
    { id: "custom", label: p.custom },
  ];

  return (
    <div className="space-y-4 pb-2">
      <div>
        <span className={labelCls}>{p.type}</span>
        <div className="grid grid-cols-3 gap-1 rounded-2xl bg-ink-100 p-1 dark:bg-ink-800" role="radiogroup">
          {types.map((x) => {
            const Icon = PLACE_ICON[x.id];
            return (
              <button
                key={x.id}
                type="button"
                role="radio"
                aria-checked={type === x.id}
                onClick={() => setType(x.id)}
                className={`flex h-10 items-center justify-center gap-1.5 rounded-xl text-[13.5px] font-semibold transition ${
                  type === x.id ? "bg-white text-ink-900 shadow-sm dark:bg-ink-700 dark:text-white" : "text-ink-600 dark:text-ink-300"
                }`}
              >
                <Icon size={15} /> {x.label}
              </button>
            );
          })}
        </div>
      </div>
      {type === "custom" && (
        <label className="block">
          <span className={labelCls}>{p.nameLabel}</span>
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} placeholder={p.namePlaceholder} className={field} />
        </label>
      )}
      <div>
        <label className="block">
          <span className={labelCls}>{p.address}</span>
          <span className="relative block">
            <input
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setPicked(null);
              }}
              placeholder={p.searchAddress}
              className={`${field} pr-10`}
              autoComplete="off"
              spellCheck={false}
            />
            <span className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-ink-400">
              {loading ? <Loader2 size={17} className="animate-spin" /> : picked ? <Check size={17} className="text-accent" /> : <MapPin size={17} />}
            </span>
          </span>
        </label>
        {results.length > 0 && (
          <ul className="mt-1.5 overflow-hidden rounded-2xl ring-1 ring-inset ring-ink-200 dark:ring-ink-700">
            {results.slice(0, 6).map((r, i) => (
              <li key={`${r.coord.join(",")}-${i}`}>
                <button
                  type="button"
                  onClick={() => {
                    setPicked(r);
                    setQuery([r.label, r.sub].filter(Boolean).join(", "));
                    setResults([]);
                    if (type === "custom" && !name.trim()) setName(r.label.slice(0, 40));
                  }}
                  className="flex w-full items-center gap-3 px-3.5 py-2.5 text-left transition hover:bg-ink-50 dark:hover:bg-ink-800"
                >
                  <MapPin size={15} className="shrink-0 text-ink-400" />
                  <span className="min-w-0">
                    <span className="block truncate text-[14px] font-medium">{r.label}</span>
                    {r.sub && <span className="block truncate text-[12px] text-ink-500 dark:text-ink-400">{r.sub}</span>}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      {error && <p role="alert" className="text-[13px] font-medium text-danger">{error}</p>}
      <div className="flex gap-2">
        <button type="button" className={secondary} onClick={onCancel}>
          {a.cancel}
        </button>
        <button type="button" className={primary} onClick={save} disabled={busy}>
          {busy && <Loader2 size={17} className="animate-spin" />}
          {p.keep}
        </button>
      </div>
    </div>
  );
}
