"use client";

import { Award, FlaskConical, Lock, Ship, TrafficCone, Volume2, Wallet, X } from "lucide-react";
import { useEffect, useState } from "react";
import { BADGES, loadTotals } from "@/lib/badges";
import { useI18n } from "@/lib/i18n";
import type { BadgeId, Locale, Prefs, ThemePref, Units } from "@/lib/types";

interface Props {
  open: boolean;
  prefs: Prefs;
  onChange: (p: Prefs) => void;
  /** Volgorde van de voorkeuren; de regio bepaalt wat bovenaan staat. */
  order: (keyof Prefs)[];
  simulate: boolean;
  onSimulate: (v: boolean) => void;
  /** Gesproken aanwijzingen standaard aan of uit. */
  voice: boolean;
  onVoice: (v: boolean) => void;
  themePref: ThemePref;
  onThemePref: (t: ThemePref) => void;
  onClose: () => void;
}

const ICONS: Record<keyof Prefs, typeof Ship> = {
  avoidMotorways: TrafficCone,
  avoidTolls: Wallet,
  avoidFerries: Ship,
};

export function Switch({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={`relative h-[30px] w-[50px] shrink-0 rounded-full transition-colors duration-200 ${
        checked ? "bg-accent" : "bg-ink-200 dark:bg-ink-700"
      }`}
    >
      <span
        className={`absolute top-[3px] left-[3px] h-6 w-6 rounded-full bg-white shadow-[0_2px_6px_rgba(0,0,0,0.25)] transition-transform duration-200 ease-[cubic-bezier(0.3,1.4,0.5,1)] ${
          checked ? "translate-x-5" : "translate-x-0"
        }`}
      />
    </button>
  );
}

function Segmented<T extends string>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
  label: string;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="flex rounded-xl bg-ink-100 p-1 dark:bg-ink-800">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          onClick={() => onChange(o.value)}
          className={`h-8 min-w-14 rounded-lg px-3 text-[13px] font-semibold transition ${
            o.value === value
              ? "bg-white text-ink-900 shadow-sm dark:bg-ink-600 dark:text-white"
              : "text-ink-500 dark:text-ink-400"
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export default function OptionsSheet({ open, prefs, onChange, order, simulate, onSimulate, voice, onVoice, themePref, onThemePref, onClose }: Props) {
  const { t, locale, units, setLocale, setUnits } = useI18n();
  const [mounted, setMounted] = useState(open);
  const [visible, setVisible] = useState(false);
  const [earned, setEarned] = useState<BadgeId[]>([]);

  useEffect(() => {
    if (open) setEarned(loadTotals().earned);
  }, [open]);

  useEffect(() => {
    if (open) {
      setMounted(true);
      const r = requestAnimationFrame(() => requestAnimationFrame(() => setVisible(true)));
      return () => cancelAnimationFrame(r);
    }
    setVisible(false);
    const id = setTimeout(() => setMounted(false), 300);
    return () => clearTimeout(id);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!mounted) return null;

  const heading = "mb-1 mt-4 text-xs font-medium uppercase tracking-wide text-ink-400";

  return (
    <div className="fixed inset-0 z-50" role="dialog" aria-modal="true" aria-label={t.options.title}>
      <div
        className={`absolute inset-0 bg-ink-900/35 backdrop-blur-[2px] transition-opacity duration-300 ${visible ? "opacity-100" : "opacity-0"}`}
        onClick={onClose}
      />
      <div
        className={`absolute inset-x-0 bottom-0 mx-auto flex max-h-[92dvh] max-w-xl flex-col rounded-t-[28px] bg-white shadow-2xl transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] dark:bg-ink-850 ${
          visible ? "translate-y-0" : "translate-y-full"
        }`}
      >
        <div className="shrink-0 px-5 pt-2.5">
          <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-ink-300 dark:bg-ink-600" aria-hidden />
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-lg font-semibold tracking-tight">{t.options.title}</h2>
              <p className="text-sm text-ink-500 dark:text-ink-400">{t.options.sub}</p>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-ink-100 text-ink-600 transition active:scale-95 dark:bg-ink-700 dark:text-ink-200"
              aria-label={t.options.close}
            >
              <X size={18} />
            </button>
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5" style={{ paddingBottom: "calc(var(--sab) + 20px)" }}>
          <p className={heading}>{t.options.route}</p>
          <ul className="divide-y divide-ink-100 dark:divide-ink-700/70">
            {order.map((key) => {
              const Icon = ICONS[key];
              const { title, sub } = t.options.items[key];
              return (
                <li key={key} className="flex items-center gap-3.5 py-3.5">
                  <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-ink-100 text-ink-600 dark:bg-ink-800 dark:text-ink-300">
                    <Icon size={19} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[15px] font-medium leading-tight">{title}</span>
                    <span className="mt-0.5 block text-[13px] leading-snug text-ink-500 dark:text-ink-400">{sub}</span>
                  </span>
                  <Switch label={title} checked={prefs[key]} onChange={(v) => onChange({ ...prefs, [key]: v })} />
                </li>
              );
            })}
          </ul>

          <p className={heading}>{t.options.app}</p>
          <div className="flex items-center gap-3.5 py-3">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-accent-soft text-accent dark:bg-accent/15 dark:text-accent-bright">
              <Volume2 size={19} />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-[15px] font-medium leading-tight">{t.options.voice.title}</span>
              <span className="mt-0.5 block text-[13px] leading-snug text-ink-500 dark:text-ink-400">{t.options.voice.sub}</span>
            </span>
            <Switch label={t.options.voice.title} checked={voice} onChange={onVoice} />
          </div>
          <div className="flex items-center justify-between py-2.5">
            <span className="text-[15px] font-medium">{t.options.language}</span>
            <Segmented<Locale>
              label={t.options.language}
              value={locale}
              onChange={setLocale}
              options={[
                { value: "nl", label: "NL" },
                { value: "en", label: "EN" },
              ]}
            />
          </div>
          <div className="flex items-center justify-between py-2.5">
            <span className="text-[15px] font-medium">{t.options.units}</span>
            <Segmented<Units>
              label={t.options.units}
              value={units}
              onChange={setUnits}
              options={[
                { value: "metric", label: "km" },
                { value: "imperial", label: "mi" },
              ]}
            />
          </div>

          <div className="flex items-center justify-between py-2.5">
            <span className="text-[15px] font-medium">{t.more.theme}</span>
            <Segmented<ThemePref>
              label={t.more.theme}
              value={themePref}
              onChange={onThemePref}
              options={[
                { value: "auto", label: t.more.themeAuto },
                { value: "light", label: t.more.themeLight },
                { value: "dark", label: t.more.themeDark },
              ]}
            />
          </div>

          <p className={heading}>
            {t.more.badges} · <span className="normal-case tracking-normal">{t.more.badgesCount(earned.length, BADGES.length)}</span>
          </p>
          <ul className="grid grid-cols-2 gap-2 py-2">
            {BADGES.map((b) => {
              const has = earned.includes(b);
              return (
                <li
                  key={b}
                  className={`flex items-start gap-2.5 rounded-2xl px-3 py-2.5 ${has ? "bg-accent-soft dark:bg-accent/15" : "bg-ink-50 opacity-60 dark:bg-ink-800"}`}
                >
                  <span
                    className={`mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-full ${has ? "bg-accent text-white" : "bg-ink-200 text-ink-500 dark:bg-ink-700 dark:text-ink-400"}`}
                  >
                    {has ? <Award size={15} /> : <Lock size={13} />}
                  </span>
                  <span className="min-w-0">
                    <span className="block text-[13px] font-semibold leading-tight">{t.more.badge[b].title}</span>
                    <span className="mt-0.5 block text-[11px] leading-snug text-ink-500 dark:text-ink-400">{t.more.badge[b].desc}</span>
                  </span>
                </li>
              );
            })}
          </ul>

          <p className={heading}>{t.options.testing}</p>
          <div className="flex items-center gap-3.5 py-3">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-accent-soft text-accent dark:bg-accent/15 dark:text-accent-bright">
              <FlaskConical size={19} />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-[15px] font-medium leading-tight">{t.options.simulate.title}</span>
              <span className="mt-0.5 block text-[13px] leading-snug text-ink-500 dark:text-ink-400">{t.options.simulate.sub}</span>
            </span>
            <Switch label={t.options.simulate.title} checked={simulate} onChange={onSimulate} />
          </div>

          <button
            type="button"
            onClick={onClose}
            className="mt-3 h-12 w-full rounded-2xl bg-accent text-[15px] font-semibold text-white transition hover:bg-accent-strong active:scale-[0.98]"
          >
            {t.options.done}
          </button>
        </div>
      </div>
    </div>
  );
}
