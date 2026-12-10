"use client";

import { ArrowRight, Loader2 } from "lucide-react";
import { useEffect, useState } from "react";
import { useAccountText } from "@/lib/accountText";
import { useI18n } from "@/lib/i18n";
import { saveRoute } from "@/lib/savedRoutes";
import type { Plan } from "@/lib/types";
import Sheet, { field, labelCls, primary, secondary } from "./Sheet";

export default function SaveRouteSheet({
  plan,
  open,
  onClose,
  onSaved,
  seed,
}: {
  seed?: number;
  plan: Plan | null;
  open: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const text = useAccountText();
  const r = text.route;
  const { t, dist, dur, locale } = useI18n();
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !plan) return;
    const m = plan.loop ?? 0;
    const minText = m < 60 ? `${m} min` : `${m % 60 ? `${Math.floor(m / 60)}½` : m / 60} ${locale === "nl" ? "u" : "h"}`;
    setName(plan.loop ? r.loopName(plan.start.label, minText) : `${plan.start.label} → ${plan.end.label}`);
    setError(null);
    setBusy(false);
  }, [open, plan, r, locale]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!plan) return;
    setBusy(true);
    setError(null);
    try {
      await saveRoute(name, plan, seed);
      onSaved();
    } catch {
      setError(r.failed);
      setBusy(false);
    }
  };

  return (
    <Sheet open={open && Boolean(plan)} onClose={onClose} label={r.title} title={r.title} closeLabel={text.account.close} z={56}>
      {plan && (
        <form onSubmit={submit} className="space-y-4 pb-2">
          <div className="rounded-2xl bg-ink-50 px-4 py-3 ring-1 ring-inset ring-ink-100 dark:bg-ink-800 dark:ring-ink-700">
            <p className="flex min-w-0 items-center gap-1.5 text-[14px] font-semibold">
              <span className="truncate">{plan.start.label}</span>
              <ArrowRight size={14} className="shrink-0 text-ink-400" />
              <span className="truncate">{plan.loop ? plan.start.label : plan.end.label}</span>
            </p>
            <p className="tnum mt-0.5 text-[12.5px] text-ink-500 dark:text-ink-400">
              {t.plan.styles[plan.style].label} · {dist(plan.route.distance)} · {dur(plan.route.duration)} · {r.stops(plan.stops.length)}
            </p>
          </div>
          <label className="block">
            <span className={labelCls}>{r.name}</span>
            <input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} className={field} autoFocus />
          </label>
          {error && <p role="alert" className="text-[13px] font-medium text-danger">{error}</p>}
          <div className="flex gap-2">
            <button type="button" className={secondary} onClick={onClose}>
              {text.account.cancel}
            </button>
            <button type="submit" className={primary} disabled={busy || !name.trim()}>
              {busy && <Loader2 size={17} className="animate-spin" />}
              {r.save}
            </button>
          </div>
        </form>
      )}
    </Sheet>
  );
}
