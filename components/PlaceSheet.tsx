"use client";

import { Accessibility, Bookmark, BookmarkCheck, Clock, ExternalLink, Globe, Loader2, Map as MapIcon, MapPin, Navigation, Phone, Plus, Trash2, Umbrella, Utensils, X } from "lucide-react";
import { useAccountText } from "@/lib/accountText";
import { useAuth } from "@/lib/auth";
import { addFavorite, removeFavorite, useFavorites } from "@/lib/community";
import { supabaseEnabled } from "@/lib/supabase";
import { useEffect, useState } from "react";
import { KindBadge } from "./KindIcon";
import { formatHours } from "@/lib/describe";
import { useI18n } from "@/lib/i18n";
import { KIND_COLOR } from "@/lib/kinds";
import { ratingKey, useRatingSummaries } from "@/lib/ratings";
import RatingSection from "./RatingSection";
import { RatingBadge } from "./Stars";
import type { LngLat, StopDetails, StopKind } from "@/lib/types";

export interface PlaceInfo {
  id: string;
  kind: StopKind;
  name: string;
  coord: LngLat;
  details?: StopDetails;
  why?: string;
  facts?: string[];
  /** "stop": staat in de route; "sight": onderweg, nog geen stop; "poi": aangetikt op de kaart of uit Plekken. */
  role: "stop" | "sight" | "poi";
  /** Gegevens worden nog opgehaald (plekken van de kaart). */
  loading?: boolean;
  /** Vaste sleutel voor beoordelingen (plekken uit het overzicht houden hun sleutel). */
  placeKey?: string;
  custom?: boolean;
  arrival?: number;
  open?: { status: "open" | "closing" | "closed" | "unknown"; closesIn?: number; opensAt?: string };
}

interface Props {
  place: PlaceInfo | null;
  onClose: () => void;
  onRemove?: (p: PlaceInfo) => void;
  onAdd?: (p: PlaceInfo) => void;
  onToast: (msg: string) => void;
  /** Route naar deze plek plannen. */
  onRouteTo?: (p: PlaceInfo) => void;
}

export default function PlaceSheet({ place, onClose, onRemove, onAdd, onToast, onRouteTo }: Props) {
  const { t, locale } = useI18n();
  const [shown, setShown] = useState<PlaceInfo | null>(place);
  const [visible, setVisible] = useState(false);

  // In- en uitschuiven: de inhoud blijft staan tot de animatie klaar is.
  useEffect(() => {
    if (place) {
      setShown(place);
      const r = requestAnimationFrame(() => requestAnimationFrame(() => setVisible(true)));
      return () => cancelAnimationFrame(r);
    }
    setVisible(false);
    const id = setTimeout(() => setShown(null), 300);
    return () => clearTimeout(id);
  }, [place]);

  useEffect(() => {
    if (!place) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [place, onClose]);

  if (!shown) return null;
  return (
    <div className="fixed inset-0 z-50" role="dialog" aria-modal="true" aria-label={shown.name}>
      <div
        className={`absolute inset-0 bg-ink-900/35 backdrop-blur-[2px] transition-opacity duration-300 ${visible ? "opacity-100" : "opacity-0"}`}
        onClick={onClose}
      />
      <div
        className={`absolute inset-x-0 bottom-0 mx-auto flex max-h-[88dvh] max-w-xl flex-col rounded-t-[28px] bg-white shadow-2xl transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] dark:bg-ink-850 ${
          visible ? "translate-y-0" : "translate-y-full"
        }`}
      >
        <Body key={shown.id} place={shown} t={t} locale={locale} onClose={onClose} onRemove={onRemove} onAdd={onAdd} onToast={onToast} onRouteTo={onRouteTo} />
      </div>
    </div>
  );
}

type T = ReturnType<typeof useI18n>["t"];

function Body({
  place,
  t,
  locale,
  onClose,
  onRemove,
  onAdd,
  onToast,
  onRouteTo,
}: Omit<Props, "place"> & { place: PlaceInfo; t: T; locale: string }) {
  const d = place.details ?? {};
  const at = useAccountText();
  const auth = useAuth();
  const key = place.placeKey ?? ratingKey(place);
  // Beoordelen kan bij elke echte plek (ook als je hem zelf als stop toevoegde); niet bij een los adres.
  const rateable = place.kind !== "custom" && !place.loading;
  const summary = useRatingSummaries(rateable ? [key] : [])(key);
  const favs = useFavorites();
  const isFav = favs.some((f) => f.place_key === key);
  const [favBusy, setFavBusy] = useState(false);
  const toggleFav = () => {
    const go = async () => {
      setFavBusy(true);
      try {
        if (favs.some((f) => f.place_key === key)) {
          await removeFavorite(key);
          onToast(at.place.removedToast(place.name));
        } else {
          await addFavorite({ key, name: place.name, kind: place.kind, coord: place.coord, address: place.details?.address });
          onToast(at.place.savedToast(place.name));
        }
      } catch {
        onToast(at.ratings.failed);
      }
      setFavBusy(false);
    };
    if (auth.requireAccount("favorite", () => void go())) void go();
  };
  const pill = "flex items-center gap-1.5 rounded-full px-3.5 py-2 text-[13.5px] font-semibold transition active:scale-[0.97]";
  const isWiki = d.website && /wikipedia\.org/.test(d.website);
  const site = d.website && !isWiki ? d.website : undefined;
  const wiki = isWiki ? d.website : undefined;
  const cuisine = d.cuisine?.split(";").map((c) => c.trim().replace(/_/g, " ")).filter(Boolean).join(", ");
  const wheel = d.wheelchair === "yes" || d.wheelchair === "limited" || d.wheelchair === "no" ? t.place.wheelchair[d.wheelchair] : undefined;

  const infoRow = "flex items-start gap-3 py-2.5 text-[14px] text-ink-700 dark:text-ink-200";
  const icon = "mt-0.5 shrink-0 text-ink-400";
  const link = "font-medium text-accent hover:underline dark:text-accent-bright";

  const rows: React.ReactNode[] = [];
  if (d.address) rows.push(<div key="a" className={infoRow}><MapPin size={17} className={icon} /><span>{d.address}</span></div>);
  if (d.openingHours || place.arrival)
    rows.push(
      <div key="h" className={infoRow}>
        <Clock size={17} className={icon} />
        <span>
          {place.arrival && (
            <span className="block font-semibold text-ink-800 dark:text-ink-100">
              {t.plan.arrive(new Date(place.arrival).toLocaleTimeString(locale === "nl" ? "nl-NL" : "en-GB", { hour: "2-digit", minute: "2-digit" }))}
              {place.open && place.open.status !== "unknown" && (
                <span className={`ml-2 font-medium ${place.open.status === "open" ? "text-accent dark:text-accent-bright" : place.open.status === "closing" ? "text-[#b07400]" : "text-danger"}`}>
                  {place.open.status === "open"
                    ? t.plan.openAtArrival
                    : place.open.status === "closing"
                      ? t.plan.closingAtArrival(place.open.closesIn ?? 30)
                      : t.plan.closedAtArrival(place.open.opensAt)}
                </span>
              )}
            </span>
          )}
          {d.openingHours && <span className="block">{formatHours(d.openingHours, locale as "nl" | "en")}</span>}
        </span>
      </div>,
    );
  if (cuisine) rows.push(<div key="c" className={infoRow}><Utensils size={17} className={icon} /><span><span className="text-ink-500 dark:text-ink-400">{t.place.cuisine}: </span>{cuisine}</span></div>);
  if (d.terrace) rows.push(<div key="t" className={infoRow}><Umbrella size={17} className={icon} /><span>{t.place.terrace}</span></div>);
  if (wheel) rows.push(<div key="w" className={infoRow}><Accessibility size={17} className={icon} /><span>{wheel}</span></div>);
  if (d.phone) rows.push(<div key="p" className={infoRow}><Phone size={17} className={icon} /><a className={link} href={`tel:${d.phone.split(";")[0].replace(/[^\d+]/g, "")}`}>{d.phone.split(";")[0]}</a></div>);
  if (site) rows.push(<div key="s" className={infoRow}><Globe size={17} className={icon} /><a className={`${link} truncate`} href={site} target="_blank" rel="noopener noreferrer">{site.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "")}</a></div>);
  if (wiki) rows.push(<div key="wk" className={infoRow}><Globe size={17} className={icon} /><a className={link} href={wiki} target="_blank" rel="noopener noreferrer">{t.plan.wikipedia}</a></div>);
  if (d.osm) rows.push(<div key="o" className={infoRow}><MapIcon size={17} className={icon} /><a className={`${link} flex items-center gap-1`} href={`https://www.openstreetmap.org/${d.osm}`} target="_blank" rel="noopener noreferrer">{t.place.osm} <ExternalLink size={12} /></a></div>);

  return (
    <>
      <div className="shrink-0 px-5 pt-2.5">
        <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-ink-300 dark:bg-ink-600" aria-hidden />
        <div className="flex items-start gap-3">
          <KindBadge kind={place.kind} size={44} />
          <div className="min-w-0 flex-1">
            <h2 className="text-[19px] font-semibold leading-tight tracking-tight">{place.name}</h2>
            <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[13.5px] text-ink-500 dark:text-ink-400">
              <span style={{ color: KIND_COLOR[place.kind] }} className="font-medium">
                {place.kind === "custom" ? t.plan.yourStop : t.kinds[place.kind]}
              </span>
              {summary && <RatingBadge avg={summary.avg} count={summary.count} locale={locale} />}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-ink-100 text-ink-600 transition active:scale-95 dark:bg-ink-700 dark:text-ink-200"
            aria-label={t.place.close}
          >
            <X size={18} />
          </button>
        </div>
        <div className="mt-3.5 flex flex-wrap gap-2 pb-3 empty:hidden">
          {place.role === "poi" && onRouteTo && (
            <button type="button" onClick={() => onRouteTo(place)} className={`${pill} bg-accent text-white`}>
              <Navigation size={15} /> {at.place.routeTo}
            </button>
          )}
          {place.role === "poi" && onAdd && (
            <button type="button" onClick={() => onAdd(place)} className={`${pill} bg-ink-100 text-ink-800 dark:bg-ink-700 dark:text-ink-100`}>
              <Plus size={15} /> {t.place.add}
            </button>
          )}
          {supabaseEnabled && place.kind !== "custom" && (
            <button
              type="button"
              onClick={toggleFav}
              disabled={favBusy || place.loading}
              aria-pressed={isFav}
              className={`${pill} disabled:opacity-60 ${
                isFav ? "bg-accent-soft text-accent-strong dark:bg-accent/20 dark:text-accent-bright" : "bg-ink-100 text-ink-800 dark:bg-ink-700 dark:text-ink-100"
              }`}
            >
              {isFav ? <BookmarkCheck size={15} /> : <Bookmark size={15} />} {isFav ? at.place.saved : at.place.save}
            </button>
          )}
          {place.role === "stop" && onRemove && (
            <button
              type="button"
              onClick={() => onRemove(place)}
              className="flex items-center gap-1.5 rounded-full bg-ink-100 px-3.5 py-2 text-[13.5px] font-semibold text-ink-700 transition active:scale-[0.97] dark:bg-ink-700 dark:text-ink-100"
            >
              <Trash2 size={15} /> {t.place.remove}
            </button>
          )}
          {place.role === "sight" && onAdd && (
            <button
              type="button"
              onClick={() => onAdd(place)}
              className="flex items-center gap-1.5 rounded-full bg-accent px-3.5 py-2 text-[13.5px] font-semibold text-white transition active:scale-[0.97]"
            >
              <Plus size={15} /> {t.place.add}
            </button>
          )}
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
        {place.why && (
          <div className="rounded-2xl bg-ink-50 px-4 py-3 ring-1 ring-inset ring-ink-100 dark:bg-ink-800/70 dark:ring-ink-700">
            <p className="text-[11px] font-semibold uppercase tracking-[0.06em]" style={{ color: KIND_COLOR[place.kind] }}>
              {place.role === "sight" ? t.place.whySight : t.plan.why}
            </p>
            <p className="mt-0.5 text-[14px] leading-snug text-ink-700 dark:text-ink-200">{place.why}</p>
            {place.facts && place.facts.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1">
                {place.facts.map((f) => (
                  <span key={f} className="rounded-full bg-white px-2 py-0.5 text-[11.5px] font-medium text-ink-600 ring-1 ring-inset ring-ink-200 dark:bg-ink-850 dark:text-ink-300 dark:ring-ink-700">
                    {f}
                  </span>
                ))}
              </div>
            )}
          </div>
        )}

        {rows.length > 0 && (
          <section className="mt-4">
            <p className="text-[11.5px] font-semibold uppercase tracking-[0.06em] text-ink-400">{t.place.info}</p>
            <div className="divide-y divide-ink-100 dark:divide-ink-700/70">{rows}</div>
          </section>
        )}

        {place.loading && (
          <p className="mt-4 flex items-center gap-2 text-[13px] text-ink-500 dark:text-ink-400">
            <Loader2 size={15} className="animate-spin" /> {at.place.loading}
          </p>
        )}
        {rateable && <RatingSection place={{ key, name: place.name, kind: place.kind, coord: place.coord }} onToast={onToast} />}
      </div>
    </>
  );
}
