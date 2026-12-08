"use client";

import { CHAOS_LEVELS, type Chaos } from "@/lib/types";

const ORDER: Chaos[] = ["licht", "flink", "spijt"];
const DOTS: Record<Chaos, number> = { licht: 1, flink: 2, spijt: 3 };

export default function ChaosSelector({ value, onChange }: { value: Chaos; onChange: (c: Chaos) => void }) {
  return (
    <div role="radiogroup" aria-label="Chaos-niveau" className="grid grid-cols-3 gap-2">
      {ORDER.map((c) => {
        const active = c === value;
        const { label, sub } = CHAOS_LEVELS[c];
        return (
          <button
            key={c}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(c)}
            className={`flex flex-col items-start gap-2 rounded-2xl px-3 py-3 text-left ring-1 transition active:scale-[0.97] ${
              active
                ? "bg-ink-900 text-white ring-ink-900 dark:bg-white dark:text-ink-900 dark:ring-white"
                : "bg-ink-50 text-ink-800 ring-ink-200 hover:bg-ink-100 dark:bg-ink-800 dark:text-ink-100 dark:ring-ink-700 dark:hover:bg-ink-700"
            }`}
          >
            <span className="flex gap-1" aria-hidden>
              {[1, 2, 3].map((i) => (
                <span
                  key={i}
                  className={`h-1.5 w-3.5 rounded-full ${
                    i <= DOTS[c]
                      ? "bg-accent"
                      : active
                        ? "bg-white/25 dark:bg-ink-900/15"
                        : "bg-ink-200 dark:bg-ink-600"
                  }`}
                />
              ))}
            </span>
            <span>
              <span className="block text-[13px] font-semibold leading-tight">{label}</span>
              <span className={`tnum mt-0.5 block text-[11px] ${active ? "opacity-70" : "text-ink-500 dark:text-ink-400"}`}>
                {sub}
              </span>
            </span>
          </button>
        );
      })}
    </div>
  );
}
