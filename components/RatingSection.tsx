"use client";

import { Flag, Loader2, Pencil, Trash2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useAccountText } from "@/lib/accountText";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { deleteRating, hasProfanity, reportRating, saveRating, usePlaceRatings, type PublicRating } from "@/lib/ratings";
import { supabaseEnabled } from "@/lib/supabase";
import type { LngLat, StopKind } from "@/lib/types";
import { Avatar } from "./AccountSheet";
import { StarPicker, Stars } from "./Stars";

const MAX = 280;

export default function RatingSection({
  place,
  onToast,
}: {
  place: { key: string; name: string; kind: StopKind; coord: LngLat };
  onToast: (m: string) => void;
}) {
  const r = useAccountText().ratings;
  const cancel = useAccountText().account.cancel;
  const { locale } = useI18n();
  const auth = useAuth();
  const { loading, error, list, reload } = usePlaceRatings(place.key);
  const [form, setForm] = useState<{ stars: number; comment: string; id?: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [confirm, setConfirm] = useState<{ kind: "report" | "delete"; id: string } | null>(null);
  const [reportedIds, setReportedIds] = useState<Set<string>>(new Set());

  // Na inloggen opnieuw laden (dan weten we welke beoordeling van jou is).
  const uid = auth.user?.id;
  useEffect(() => {
    if (uid !== undefined) reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uid]);

  const mine = list.find((x) => x.mine) ?? null;
  const others = list.filter((x) => !x.mine);
  const stats = useMemo(() => {
    if (!list.length) return null;
    return { avg: list.reduce((n, x) => n + x.stars, 0) / list.length, count: list.length };
  }, [list]);

  if (!supabaseEnabled) return null;

  const fmtAvg = (n: number) => n.toLocaleString(locale === "nl" ? "nl-NL" : "en-GB", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const when = (x: PublicRating) =>
    new Date(x.updated_at).toLocaleDateString(locale === "nl" ? "nl-NL" : "en-GB", { day: "numeric", month: "short", year: "numeric" });

  const startRating = (stars: number) => {
    const open = () => setForm({ stars, comment: "" });
    if (auth.requireAccount("rate", open)) open();
  };

  const submit = async () => {
    if (!form) return;
    if (form.stars < 1) return setFormError(r.pickStars);
    if (form.comment && hasProfanity(form.comment)) return setFormError(r.profanity);
    setBusy(true);
    setFormError(null);
    try {
      await saveRating(place, form.stars, form.comment, form.id);
      onToast(form.id ? r.updated : r.saved);
      setForm(null);
      reload();
    } catch {
      setFormError(r.failed);
    }
    setBusy(false);
  };

  const doDelete = async (id: string) => {
    setBusy(true);
    try {
      await deleteRating(id, place.key);
      onToast(r.deleted);
      reload();
    } catch {
      onToast(r.failed);
    }
    setBusy(false);
    setConfirm(null);
  };

  const doReport = async (id: string) => {
    setBusy(true);
    try {
      const res = await reportRating(id);
      onToast(res === "already" ? r.alreadyReported : r.reported);
      setReportedIds((s) => new Set(s).add(id));
    } catch {
      onToast(r.failed);
    }
    setBusy(false);
    setConfirm(null);
  };

  const askReport = (id: string) => {
    const go = () => setConfirm({ kind: "report", id });
    if (auth.requireAccount("report", go)) go();
  };

  const smallBtn = "flex h-8 items-center gap-1.5 rounded-full px-2.5 text-[12.5px] font-semibold transition active:scale-[0.97]";

  const formView = form && (
    <div className="space-y-3 rounded-2xl bg-ink-50 p-4 ring-1 ring-inset ring-ink-100 dark:bg-ink-800/70 dark:ring-ink-700">
      <StarPicker value={form.stars} onChange={(n) => setForm({ ...form, stars: n })} labels={r.words} ariaLabel={r.stars} />
      <label className="block">
        <span className="mb-1.5 block text-[12.5px] font-semibold text-ink-600 dark:text-ink-300">{r.comment}</span>
        <textarea
          value={form.comment}
          onChange={(e) => setForm({ ...form, comment: e.target.value.slice(0, MAX) })}
          rows={3}
          placeholder={r.placeholder}
          className="w-full resize-none rounded-2xl bg-white px-3.5 py-3 text-[14.5px] leading-snug outline-none ring-1 ring-inset ring-ink-200 placeholder:text-ink-400 focus:ring-2 focus:ring-accent dark:bg-ink-850 dark:ring-ink-700"
        />
        <span className="tnum mt-0.5 block text-right text-[11.5px] text-ink-400">
          {form.comment.length}/{MAX}
        </span>
      </label>
      {formError && <p role="alert" className="text-[13px] font-medium text-danger">{formError}</p>}
      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => (setForm(null), setFormError(null))}
          className="h-11 flex-1 rounded-2xl bg-white text-[14px] font-semibold text-ink-700 ring-1 ring-inset ring-ink-200 transition active:scale-[0.98] dark:bg-ink-850 dark:text-ink-200 dark:ring-ink-700"
        >
          {cancel}
        </button>
        <button
          type="button"
          onClick={submit}
          disabled={busy}
          className="flex h-11 flex-1 items-center justify-center gap-2 rounded-2xl bg-accent text-[14px] font-semibold text-white transition active:scale-[0.98] disabled:opacity-60"
        >
          {busy && <Loader2 size={16} className="animate-spin" />}
          {form.id ? r.update : r.submit}
        </button>
      </div>
    </div>
  );

  const shown = showAll ? others : others.slice(0, 5);

  return (
    <section className="mt-5" aria-label={r.title}>
      <div className="flex items-end justify-between gap-3">
        <p className="text-[11.5px] font-semibold uppercase tracking-[0.06em] text-ink-400">{r.title}</p>
        {stats && (
          <span className="tnum flex items-center gap-2">
            <span className="text-[20px] font-bold leading-none tracking-tight">{fmtAvg(stats.avg)}</span>
            <span className="flex flex-col items-start">
              <Stars value={stats.avg} size={13} />
              <span className="text-[11.5px] text-ink-500 dark:text-ink-400">{r.count(stats.count)}</span>
            </span>
          </span>
        )}
      </div>

      <div className="mt-3 space-y-3">
        {/* Jouw beoordeling, of de knop om er een te geven */}
        {form ? (
          formView
        ) : mine ? (
          <div className="rounded-2xl bg-accent-soft/60 p-3.5 ring-1 ring-inset ring-accent/15 dark:bg-accent/10">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[12px] font-semibold uppercase tracking-[0.06em] text-accent-strong dark:text-accent-bright">{r.yours}</span>
              <Stars value={mine.stars} size={14} />
            </div>
            {mine.comment && <p className="mt-1.5 text-[14px] leading-snug text-ink-800 dark:text-ink-100">{mine.comment}</p>}
            {mine.status === "reported" && <p className="mt-1.5 text-[12px] text-[#a06b00] dark:text-[#e0b050]">{r.ownReported}</p>}
            {confirm?.kind === "delete" && confirm.id === mine.id ? (
              <div className="mt-2.5 flex items-center gap-2">
                <span className="min-w-0 flex-1 text-[13px] font-medium">{r.deleteConfirm}</span>
                <button type="button" onClick={() => setConfirm(null)} className={`${smallBtn} text-ink-600 hover:bg-white/60 dark:text-ink-300`}>
                  {cancel}
                </button>
                <button type="button" onClick={() => doDelete(mine.id)} disabled={busy} className={`${smallBtn} bg-danger text-white`}>
                  {r.delete}
                </button>
              </div>
            ) : (
              <div className="mt-2 flex gap-1">
                <button type="button" onClick={() => setForm({ stars: mine.stars, comment: mine.comment ?? "", id: mine.id })} className={`${smallBtn} -ml-2.5 text-accent-strong hover:bg-white/60 dark:text-accent-bright dark:hover:bg-white/5`}>
                  <Pencil size={13} /> {r.edit}
                </button>
                <button type="button" onClick={() => setConfirm({ kind: "delete", id: mine.id })} className={`${smallBtn} text-ink-500 hover:bg-white/60 dark:text-ink-400 dark:hover:bg-white/5`}>
                  <Trash2 size={13} /> {r.delete}
                </button>
              </div>
            )}
          </div>
        ) : (
          <div className="rounded-2xl p-3.5 ring-1 ring-inset ring-ink-200 dark:ring-ink-700">
            <p className="mb-1 text-[13.5px] font-semibold">{r.rate}</p>
            <StarPicker value={0} onChange={startRating} labels={r.words} ariaLabel={r.stars} />
          </div>
        )}

        {loading && !list.length ? (
          <div className="space-y-2">
            {[0, 1].map((i) => (
              <div key={i} className="skeleton h-16 rounded-2xl" />
            ))}
          </div>
        ) : error ? (
          <p className="text-[13px] text-ink-500 dark:text-ink-400">{r.failed}</p>
        ) : !list.length ? (
          <p className="text-[13px] leading-snug text-ink-500 dark:text-ink-400">{r.none}</p>
        ) : (
          <ul className="divide-y divide-ink-100 dark:divide-ink-700/70">
            {shown.map((x) => {
              const hiddenText = x.status !== "visible" || reportedIds.has(x.id);
              const name = x.author ?? r.anon;
              return (
                <li key={x.id} className="py-3">
                  <div className="flex items-center gap-2.5">
                    <Avatar name={name} size={30} muted />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[13.5px] font-semibold">{name}</p>
                      <p className="flex items-center gap-1.5 text-[11.5px] text-ink-400">
                        <Stars value={x.stars} size={11} />
                        <span className="tnum">{when(x)}</span>
                        {x.updated_at !== x.created_at && Math.abs(Date.parse(x.updated_at) - Date.parse(x.created_at)) > 60000 && <span>· {r.edited}</span>}
                      </p>
                    </div>
                    {x.comment && !hiddenText && (
                      <button
                        type="button"
                        onClick={() => askReport(x.id)}
                        className="grid h-8 w-8 place-items-center rounded-full text-ink-300 transition hover:bg-ink-100 hover:text-ink-600 dark:text-ink-600 dark:hover:bg-ink-800 dark:hover:text-ink-300"
                        aria-label={`${r.report}: ${name}`}
                        title={r.report}
                      >
                        <Flag size={14} />
                      </button>
                    )}
                  </div>
                  {hiddenText ? (
                    x.comment !== null || x.status !== "visible" ? <p className="mt-1.5 pl-[40px] text-[12.5px] italic text-ink-400">{r.underReview}</p> : null
                  ) : (
                    x.comment && <p className="mt-1.5 pl-[40px] text-[14px] leading-snug text-ink-700 dark:text-ink-200">{x.comment}</p>
                  )}
                  {confirm?.kind === "report" && confirm.id === x.id && (
                    <div className="ml-[40px] mt-2 rounded-xl bg-ink-50 p-3 dark:bg-ink-800">
                      <p className="text-[13px] leading-snug">{r.reportConfirm}</p>
                      <div className="mt-2 flex justify-end gap-1.5">
                        <button type="button" onClick={() => setConfirm(null)} className={`${smallBtn} text-ink-600 hover:bg-ink-100 dark:text-ink-300 dark:hover:bg-ink-700`}>
                          {cancel}
                        </button>
                        <button type="button" onClick={() => doReport(x.id)} disabled={busy} className={`${smallBtn} bg-ink-900 text-white dark:bg-white dark:text-ink-900`}>
                          <Flag size={13} /> {r.reportYes}
                        </button>
                      </div>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        {!showAll && others.length > 5 && (
          <button type="button" onClick={() => setShowAll(true)} className="text-[13px] font-semibold text-accent dark:text-accent-bright">
            {r.more(others.length - 5)}
          </button>
        )}
      </div>
    </section>
  );
}
