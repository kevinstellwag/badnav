"use client";

import { Binoculars, Castle, Check, Coffee, Compass, Leaf, Ship, Sparkles, UtensilsCrossed, Route as RouteIcon } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import { CATEGORIES, ROUTE_STYLES, type Category, type RouteStyle } from "@/lib/types";

const STYLE_ICONS: Record<RouteStyle, typeof Leaf> = {
  scenic: RouteIcon,
  highlights: Sparkles,
  adventure: Compass,
};

const CAT_ICONS: Record<Category, typeof Leaf> = {
  view: Binoculars,
  coffee: Coffee,
  food: UtensilsCrossed,
  ferry: Ship,
  nature: Leaf,
  sights: Castle,
};

/** Drie duidelijke route-stijlen, als segmenten. */
export function StyleSelector({ value, onChange }: { value: RouteStyle; onChange: (s: RouteStyle) => void }) {
  const { t } = useI18n();
  return (
    <div>
      <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label={t.plan.style}>
        {ROUTE_STYLES.map((s) => {
          const on = s === value;
          const Icon = STYLE_ICONS[s];
          return (
            <button
              key={s}
              type="button"
              role="radio"
              aria-checked={on}
              onClick={() => onChange(s)}
              className={`flex flex-col items-start gap-2 rounded-2xl px-3 py-3 text-left transition active:scale-[0.98] ${
                on
                  ? "bg-accent text-white shadow-[0_6px_16px_-8px_rgba(18,121,91,0.7)]"
                  : "bg-ink-50 text-ink-800 ring-1 ring-inset ring-ink-200 hover:bg-ink-100 dark:bg-ink-800 dark:text-ink-100 dark:ring-ink-700 dark:hover:bg-ink-700"
              }`}
            >
              <Icon size={18} strokeWidth={2.2} className={on ? "text-white" : "text-accent dark:text-accent-bright"} />
              <span className="min-w-0">
                <span className="block text-[13.5px] font-semibold leading-tight">{t.plan.styles[s].label}</span>
                <span className={`mt-0.5 block text-[11.5px] leading-tight ${on ? "text-white/80" : "text-ink-500 dark:text-ink-400"}`}>
                  {t.plan.styles[s].sub}
                </span>
              </span>
            </button>
          );
        })}
      </div>
      <p className="mt-2.5 text-[12.5px] leading-snug text-ink-500 dark:text-ink-400">{t.plan.styles[value].desc}</p>
    </div>
  );
}

/** Wat wil je onderweg tegenkomen? Meerdere keuzes mogelijk. */
export function CategoryChips({
  value,
  onChange,
  disabled,
}: {
  value: Category[];
  onChange: (c: Category[]) => void;
  disabled?: boolean;
}) {
  const { t } = useI18n();
  const toggle = (c: Category) => onChange(value.includes(c) ? value.filter((x) => x !== c) : [...value, c]);
  return (
    <div>
      <ul className={`flex flex-wrap gap-2 ${disabled ? "opacity-45" : ""}`} aria-label={t.plan.categories}>
        {CATEGORIES.map((c) => {
          const on = value.includes(c);
          const Icon = CAT_ICONS[c];
          return (
            <li key={c}>
              <button
                type="button"
                aria-pressed={on}
                disabled={disabled}
                onClick={() => toggle(c)}
                className={`flex h-9 items-center gap-1.5 rounded-full pl-2.5 pr-3.5 text-[13px] font-medium transition active:scale-[0.97] disabled:active:scale-100 ${
                  on
                    ? "bg-accent-soft text-accent-strong ring-1 ring-inset ring-accent/30 dark:bg-accent/20 dark:text-accent-bright dark:ring-accent/40"
                    : "bg-white text-ink-700 ring-1 ring-inset ring-ink-200 hover:bg-ink-50 dark:bg-ink-850 dark:text-ink-200 dark:ring-ink-700 dark:hover:bg-ink-800"
                }`}
              >
                {on ? <Check size={15} strokeWidth={2.6} /> : <Icon size={15} strokeWidth={2.2} />}
                {t.plan.cats[c]}
              </button>
            </li>
          );
        })}
      </ul>
      {disabled && <p className="mt-2 text-[12.5px] leading-snug text-ink-500 dark:text-ink-400">{t.plan.categoriesHint}</p>}
    </div>
  );
}
