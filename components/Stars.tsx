"use client";

import { Star } from "lucide-react";
import { useState } from "react";

const GOLD = "#e5a100";

/** Sterren als weergave, met gedeeltelijk gevulde ster voor halve waarden. */
export function Stars({ value, size = 14, className = "" }: { value: number; size?: number; className?: string }) {
  return (
    <span className={`inline-flex items-center gap-[1px] ${className}`} aria-hidden>
      {[0, 1, 2, 3, 4].map((i) => {
        const fill = Math.max(0, Math.min(1, value - i));
        return (
          <span key={i} className="relative inline-block" style={{ width: size, height: size }}>
            <Star size={size} strokeWidth={1.8} className="absolute inset-0 text-ink-300 dark:text-ink-600" />
            {fill > 0 && (
              <span className="absolute inset-0 overflow-hidden" style={{ width: `${fill * 100}%` }}>
                <Star size={size} strokeWidth={1.8} style={{ color: GOLD, fill: GOLD }} />
              </span>
            )}
          </span>
        );
      })}
    </span>
  );
}

/** Compacte samenvatting: ★ 4,3 (12). */
export function RatingBadge({ avg, count, locale, size = 12 }: { avg: number; count: number; locale: string; size?: number }) {
  return (
    <span className="tnum inline-flex items-center gap-1 text-[12px] font-semibold text-ink-700 dark:text-ink-200">
      <Star size={size} strokeWidth={1.8} style={{ color: GOLD, fill: GOLD }} aria-hidden />
      {avg.toLocaleString(locale === "nl" ? "nl-NL" : "en-GB", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}
      <span className="font-normal text-ink-400">({count})</span>
    </span>
  );
}

/** Sterren kiezen (1–5), ook met toetsenbord. */
export function StarPicker({
  value,
  onChange,
  labels,
  ariaLabel,
}: {
  value: number;
  onChange: (n: number) => void;
  labels: string[];
  ariaLabel: (n: number) => string;
}) {
  const [hover, setHover] = useState(0);
  const shown = hover || value;
  return (
    <div className="flex items-center gap-3">
      <div role="radiogroup" className="flex" onPointerLeave={() => setHover(0)}>
        {[1, 2, 3, 4, 5].map((n) => (
          <button
            key={n}
            type="button"
            role="radio"
            aria-checked={value === n}
            aria-label={ariaLabel(n)}
            onPointerEnter={(e) => e.pointerType === "mouse" && setHover(n)}
            onClick={() => onChange(n)}
            onKeyDown={(e) => {
              if (e.key === "ArrowRight") onChange(Math.min(5, (value || 0) + 1));
              if (e.key === "ArrowLeft") onChange(Math.max(1, (value || 2) - 1));
            }}
            className="grid h-11 w-10 place-items-center transition active:scale-90"
          >
            <Star
              size={30}
              strokeWidth={1.6}
              className={n <= shown ? "" : "text-ink-300 dark:text-ink-600"}
              style={n <= shown ? { color: GOLD, fill: GOLD } : undefined}
            />
          </button>
        ))}
      </div>
      <span className="text-[13.5px] font-semibold text-ink-600 dark:text-ink-300">{shown ? labels[shown - 1] : ""}</span>
    </div>
  );
}
