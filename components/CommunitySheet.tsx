"use client";

import { Bookmark, MapPin, MessageSquareText, Star, Trophy } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { useAccountText } from "@/lib/accountText";
import { useAuth } from "@/lib/auth";
import { listPlaces, recentReviews, useFavorites, type CommunityPlace, type FeedItem, type PlaceSort } from "@/lib/community";
import { haversine } from "@/lib/geo";
import { useI18n } from "@/lib/i18n";
import type { LngLat, StopKind } from "@/lib/types";
import { KindBadge } from "./KindIcon";
import Sheet from "./Sheet";
import { RatingBadge, Stars } from "./Stars";

export interface OpenPlace {
  key: string;
  name: string;
  kind: StopKind;
  coord: LngLat;
  address?: string;
}

type Tab = "top" | "new" | "saved";
const KIND_FILTERS: StopKind[] = ["cafe", "restaurant", "view", "sight", "nature"];

export default function CommunitySheet({
  open,
  onClose,
  onOpen,
  origin,
}: {
  open: boolean;
  onClose: () => void;
  onOpen: (p: OpenPlace) => void;
  origin?: LngLat;
}) {
  const c = useAccountText().community;
  const a = useAccountText().account;
  const anon = useAccountText().ratings.anon;
  const { t, dist, locale } = useI18n();
  const auth = useAuth();
  const favs = useFavorites();
  const [tab, setTab] = useState<Tab>("top");
  const [sort, setSort] = useState<PlaceSort>("best");
  const [kind, setKind] = useState<StopKind | null>(null);
  const [places, setPlaces] = useState<CommunityPlace[] | null>(null);
  const [feed, setFeed] = useState<FeedItem[] | null>(null);
  const [failed, setFailed] = useState(false);

  const load = useCallback(() => {
    setFailed(false);
    if (tab === "top") {
      setPlaces(null);
      listPlaces({ sort, kind, near: sort === "near" ? origin : null })
        .then(setPlaces)
        .catch(() => setFailed(true));
    } else if (tab === "new") {
      setFeed(null);
      recentReviews(kind)
        .then(setFeed)
        .catch(() => setFailed(true));
    }
  }, [tab, sort, kind, origin]);

  useEffect(() => {
    if (open) load();
  }, [open, load]);

  const away = (lng: number, lat: number) => (origin ? c.away(dist(haversine(origin, [lng, lat]))) : null);
  const when = (iso: string) =>
    new Date(iso).toLocaleDateString(locale === "nl" ? "nl-NL" : "en-GB", { day: "numeric", month: "short" });

  const chip = (active: boolean) =>
    `flex h-9 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-[13px] font-semibold transition active:scale-[0.97] ${
      active ? "bg-ink-900 text-white dark:bg-white dark:text-ink-900" : "bg-ink-100 text-ink-700 dark:bg-ink-800 dark:text-ink-200"
    }`;

  const tabs: { id: Tab; label: string; icon: typeof Star }[] = [
    { id: "top", label: c.tabTop, icon: Trophy },
    { id: "new", label: c.tabNew, icon: MessageSquareText },
    { id: "saved", label: c.tabSaved, icon: Bookmark },
  ];
  const sorts: { id: PlaceSort; label: string }[] = [
    { id: "best", label: c.sortBest },
    { id: "most", label: c.sortMost },
    { id: "recent", label: c.sortRecent },
    ...(origin ? [{ id: "near" as const, label: c.sortNear }] : []),
  ];

  const skeleton = (
    <div className="space-y-2 pt-1">
      {[0, 1, 2, 3].map((i) => (
        <div key={i} className="skeleton h-[78px] rounded-2xl" />
      ))}
    </div>
  );
  const emptyLine = (text: string) => <p className="rounded-2xl bg-ink-50 px-4 py-4 text-[13.5px] leading-snug text-ink-500 dark:bg-ink-800 dark:text-ink-400">{text}</p>;
  const failedLine = (
    <div className="flex items-center justify-between rounded-2xl bg-ink-50 px-4 py-3 text-[13.5px] dark:bg-ink-800">
      <span className="text-ink-600 dark:text-ink-300">{c.loadFailed}</span>
      <button type="button" onClick={load} className="font-semibold text-accent dark:text-accent-bright">
        {a.retry}
      </button>
    </div>
  );
  const row = "flex w-full items-start gap-3 rounded-2xl bg-white p-3 text-left ring-1 ring-inset ring-ink-200 transition hover:bg-ink-50 active:scale-[0.99] dark:bg-ink-850 dark:ring-ink-700 dark:hover:bg-ink-800";

  const visibleFavs = favs.filter((f) => !kind || f.kind === kind);

  return (
    <Sheet open={open} onClose={onClose} label={c.title} title={c.title} subtitle={c.sub} closeLabel={a.close} z={48}>
      <div className="sticky top-0 z-[1] -mx-5 bg-white px-5 pb-3 dark:bg-ink-850">
        <div className="grid grid-cols-3 gap-1 rounded-2xl bg-ink-100 p-1 dark:bg-ink-800" role="tablist">
          {tabs.map((x) => {
            const Icon = x.icon;
            return (
              <button
                key={x.id}
                type="button"
                role="tab"
                aria-selected={tab === x.id}
                onClick={() => setTab(x.id)}
                className={`flex h-10 items-center justify-center gap-1.5 rounded-xl text-[13.5px] font-semibold transition ${
                  tab === x.id ? "bg-white text-ink-900 shadow-sm dark:bg-ink-700 dark:text-white" : "text-ink-600 dark:text-ink-300"
                }`}
              >
                <Icon size={15} /> {x.label}
              </button>
            );
          })}
        </div>
        {tab === "top" && (
          <div className="no-scrollbar -mx-5 mt-2.5 flex gap-1.5 overflow-x-auto px-5" role="radiogroup">
            {sorts.map((x) => (
              <button key={x.id} type="button" role="radio" aria-checked={sort === x.id} onClick={() => setSort(x.id)} className={chip(sort === x.id)}>
                {x.label}
              </button>
            ))}
          </div>
        )}
        <div className="no-scrollbar -mx-5 mt-2 flex gap-1.5 overflow-x-auto px-5" role="radiogroup">
          <button type="button" role="radio" aria-checked={kind == null} onClick={() => setKind(null)} className={chip(kind == null)}>
            {c.all}
          </button>
          {KIND_FILTERS.map((k) => (
            <button key={k} type="button" role="radio" aria-checked={kind === k} onClick={() => setKind(kind === k ? null : k)} className={chip(kind === k)}>
              {t.kinds[k]}
            </button>
          ))}
        </div>
      </div>

      <div className="pb-2">
        {tab === "top" &&
          (failed ? (
            failedLine
          ) : !places ? (
            skeleton
          ) : !places.length ? (
            emptyLine(kind ? c.emptyKind : c.empty)
          ) : (
            <ol className="space-y-2">
              {places.map((p, i) => (
                <li key={p.place_key}>
                  <button type="button" className={row} onClick={() => onOpen({ key: p.place_key, name: p.place_name, kind: p.place_kind, coord: [p.lng, p.lat] })}>
                    <span className="relative">
                      <KindBadge kind={p.place_kind} size={42} />
                      {sort !== "near" && sort !== "recent" && i < 3 && (
                        <span className="tnum absolute -bottom-1 -right-1 grid h-5 w-5 place-items-center rounded-full bg-[#e5a100] text-[11px] font-bold text-white ring-2 ring-white dark:ring-ink-850">
                          {i + 1}
                        </span>
                      )}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[15px] font-semibold">{p.place_name || t.kinds[p.place_kind]}</span>
                      <span className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12.5px] text-ink-500 dark:text-ink-400">
                        <RatingBadge avg={p.avg_stars} count={p.rating_count} locale={locale} />
                        <span>{t.kinds[p.place_kind]}</span>
                        {away(p.lng, p.lat) && <span className="tnum">· {away(p.lng, p.lat)}</span>}
                      </span>
                      {p.last_comment && <span className="mt-1 line-clamp-2 block text-[13px] leading-snug text-ink-700 dark:text-ink-200">“{p.last_comment}”</span>}
                    </span>
                  </button>
                </li>
              ))}
            </ol>
          ))}

        {tab === "new" &&
          (failed ? (
            failedLine
          ) : !feed ? (
            skeleton
          ) : !feed.length ? (
            emptyLine(kind ? c.emptyKind : c.empty)
          ) : (
            <ul className="space-y-2">
              {feed.map((f) => (
                <li key={f.id}>
                  <button type="button" className={row} onClick={() => onOpen({ key: f.place_key, name: f.place_name, kind: f.place_kind, coord: [Number(f.lng), Number(f.lat)] })}>
                    <KindBadge kind={f.place_kind} size={36} />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center justify-between gap-2">
                        <span className="truncate text-[14.5px] font-semibold">{f.place_name || t.kinds[f.place_kind]}</span>
                        <span className="tnum shrink-0 text-[11.5px] text-ink-400">{when(f.updated_at)}</span>
                      </span>
                      <span className="mt-0.5 flex items-center gap-1.5 text-[12px] text-ink-500 dark:text-ink-400">
                        <Stars value={f.stars} size={11} />
                        <span className="truncate">{f.author ?? anon}</span>
                      </span>
                      {f.comment && <span className="mt-1 line-clamp-3 block text-[13.5px] leading-snug text-ink-800 dark:text-ink-100">{f.comment}</span>}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          ))}

        {tab === "saved" &&
          (!auth.user ? (
            <div className="space-y-3">
              {emptyLine(c.signInSaved)}
              <button
                type="button"
                onClick={() => auth.openAccount("signin", "favorite")}
                className="flex h-12 w-full items-center justify-center rounded-2xl bg-accent text-[15px] font-semibold text-white"
              >
                {a.signIn}
              </button>
            </div>
          ) : !visibleFavs.length ? (
            emptyLine(kind ? c.emptyKind : c.emptySaved)
          ) : (
            <ul className="space-y-2">
              {visibleFavs.map((f) => (
                <li key={f.id}>
                  <button type="button" className={row} onClick={() => onOpen({ key: f.place_key, name: f.name, kind: f.kind, coord: [f.lng, f.lat], address: f.address })}>
                    <KindBadge kind={f.kind} size={40} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[15px] font-semibold">{f.name}</span>
                      <span className="flex items-center gap-1 text-[12.5px] text-ink-500 dark:text-ink-400">
                        <MapPin size={12} className="shrink-0" />
                        <span className="truncate">{[f.address || t.kinds[f.kind], away(f.lng, f.lat)].filter(Boolean).join(" · ")}</span>
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          ))}
      </div>
    </Sheet>
  );
}
