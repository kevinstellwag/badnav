"use client";

import { useI18n } from "@/lib/i18n";
import { DIFFICULTY_ORDER, type Difficulty } from "@/lib/types";

const DOTS: Record<Difficulty, number> = { easy: 1, medium: 2, hard: 3, hardcore: 4 };

export default function DifficultySelector({
  value,
  onChange,
}: {
  value: Difficulty;
  onChange: (d: Difficulty) => void;
}) {
  const { t } = useI18n();
  const tagline = t.difficulty[value].tagline;

  return (
    <div>
      <div role="radiogroup" aria-label={t.sheet.difficulty} className="grid grid-cols-4 gap-1.5">
        {DIFFICULTY_ORDER.map((d) => {
          const active = d === value;
          const hardcore = d === "hardcore";
          const { label, sub } = t.difficulty[d];
          return (
            <button
              key={d}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => onChange(d)}
              className={`flex min-w-0 flex-col items-start gap-2 rounded-2xl px-2.5 py-2.5 text-left ring-1 transition active:scale-[0.97] ${
                active
                  ? hardcore
                    ? "bg-accent text-white ring-accent"
                    : "bg-ink-900 text-white ring-ink-900 dark:bg-white dark:text-ink-900 dark:ring-white"
                  : "bg-ink-50 text-ink-800 ring-ink-200 hover:bg-ink-100 dark:bg-ink-800 dark:text-ink-100 dark:ring-ink-700 dark:hover:bg-ink-700"
              }`}
            >
              <span className="flex gap-0.5" aria-hidden>
                {[1, 2, 3, 4].map((i) => (
                  <span
                    key={i}
                    className={`h-1.5 w-2.5 rounded-full ${
                      i <= DOTS[d]
                        ? active && hardcore
                          ? "bg-white"
                          : "bg-accent"
                        : active
                          ? "bg-white/25 dark:bg-ink-900/15"
                          : "bg-ink-200 dark:bg-ink-600"
                    }`}
                  />
                ))}
              </span>
              <span className="min-w-0">
                <span className="block truncate text-[13px] font-semibold leading-tight">{label}</span>
                <span
                  className={`tnum mt-0.5 block truncate text-[11px] ${active ? "opacity-75" : "text-ink-500 dark:text-ink-400"}`}
                >
                  {sub}
                </span>
              </span>
            </button>
          );
        })}
      </div>
      {tagline && (
        <p className="mt-2 text-[12px] font-medium italic text-accent-strong dark:text-accent" role="note">
          {tagline}
        </p>
      )}
    </div>
  );
}
