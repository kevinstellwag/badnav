"use client";

import { Eye, Ship, Signpost, TrafficCone, Wallet, X } from "lucide-react";
import { useEffect, useState } from "react";
import type { Prefs } from "@/lib/types";

interface Props {
  open: boolean;
  prefs: Prefs;
  onChange: (p: Prefs) => void;
  onClose: () => void;
}

const ITEMS: { key: keyof Prefs; title: string; sub: string; Icon: typeof Ship }[] = [
  { key: "avoidMotorways", title: "Snelwegen vermijden", sub: "Binnenwegen en dorpskernen. Veel dorpskernen.", Icon: TrafficCone },
  { key: "avoidTolls", title: "Tolwegen vermijden", sub: "Gratis omrijden is ook omrijden.", Icon: Wallet },
  { key: "ferries", title: "Veerponten opzoeken", sub: "Een pontje in de buurt als verplichte tussenstop.", Icon: Ship },
  { key: "views", title: "Uitzichten & mooie plekken", sub: "Uitzichtpunten en heuvels langs een omweg.", Icon: Eye },
  { key: "roundabouts", title: "Extra rotondes & gekke straatnamen", sub: "Een bewuste lus langs rare namen en veel rondjes.", Icon: Signpost },
];

export function Switch({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={`relative h-[30px] w-[50px] shrink-0 rounded-full transition-colors duration-200 ${
        checked ? "bg-ink-900 dark:bg-accent" : "bg-ink-200 dark:bg-ink-700"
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

export default function OptionsSheet({ open, prefs, onChange, onClose }: Props) {
  const [mounted, setMounted] = useState(open);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (open) {
      setMounted(true);
      const r = requestAnimationFrame(() => requestAnimationFrame(() => setVisible(true)));
      return () => cancelAnimationFrame(r);
    }
    setVisible(false);
    const t = setTimeout(() => setMounted(false), 300);
    return () => clearTimeout(t);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!mounted) return null;

  return (
    <div className="fixed inset-0 z-50" role="dialog" aria-modal="true" aria-label="Voorkeuren">
      <div
        className={`absolute inset-0 bg-ink-900/35 backdrop-blur-[2px] transition-opacity duration-300 ${visible ? "opacity-100" : "opacity-0"}`}
        onClick={onClose}
      />
      <div
        className={`absolute inset-x-0 bottom-0 mx-auto max-w-xl rounded-t-[28px] bg-white px-5 pt-2.5 shadow-2xl transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] dark:bg-ink-850 ${
          visible ? "translate-y-0" : "translate-y-full"
        }`}
        style={{ paddingBottom: "calc(var(--sab) + 20px)" }}
      >
        <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-ink-300 dark:bg-ink-600" aria-hidden />
        <div className="mb-2 flex items-center justify-between">
          <div>
            <h2 className="text-lg font-semibold tracking-tight">Voorkeuren</h2>
            <p className="text-sm text-ink-500 dark:text-ink-400">Wat mag er wel en niet mee op deze dwaaltocht?</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="grid h-9 w-9 place-items-center rounded-full bg-ink-100 text-ink-600 transition active:scale-95 dark:bg-ink-700 dark:text-ink-200"
            aria-label="Sluiten"
          >
            <X size={18} />
          </button>
        </div>

        <ul className="divide-y divide-ink-100 dark:divide-ink-700/70">
          {ITEMS.map(({ key, title, sub, Icon }) => (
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
          ))}
        </ul>

        <button
          type="button"
          onClick={onClose}
          className="mt-3 h-12 w-full rounded-2xl bg-ink-900 text-[15px] font-semibold text-white transition active:scale-[0.98] dark:bg-white dark:text-ink-900"
        >
          Klaar
        </button>
      </div>
    </div>
  );
}
