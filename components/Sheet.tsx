"use client";

import { X } from "lucide-react";
import { useEffect, useState } from "react";

/**
 * Een paneel dat van onderen inschuift (op brede schermen gecentreerd als venster).
 * Inhoud blijft staan tot de animatie klaar is.
 */
export default function Sheet({
  open,
  onClose,
  label,
  title,
  subtitle,
  closeLabel,
  children,
  footer,
  z = 50,
}: {
  open: boolean;
  onClose: () => void;
  label: string;
  title?: React.ReactNode;
  subtitle?: React.ReactNode;
  closeLabel: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  z?: number;
}) {
  const [mounted, setMounted] = useState(open);
  const [visible, setVisible] = useState(false);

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
  return (
    <div className="fixed inset-0" style={{ zIndex: z }} role="dialog" aria-modal="true" aria-label={label}>
      <div
        className={`absolute inset-0 bg-ink-900/40 backdrop-blur-[2px] transition-opacity duration-300 ${visible ? "opacity-100" : "opacity-0"}`}
        onClick={onClose}
      />
      <div
        className={`absolute inset-x-0 bottom-0 mx-auto flex max-h-[92dvh] max-w-xl flex-col rounded-t-[28px] bg-white shadow-2xl transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] sm:bottom-auto sm:top-1/2 sm:max-h-[86dvh] sm:w-[min(32rem,calc(100vw-2rem))] sm:rounded-[28px] dark:bg-ink-850 ${
          visible ? "translate-y-0 sm:-translate-y-1/2" : "translate-y-full sm:translate-y-[60%] sm:opacity-0"
        }`}
      >
        <div className="shrink-0 px-5 pt-2.5">
          <div className="mx-auto mb-2.5 h-1.5 w-10 rounded-full bg-ink-300 sm:hidden dark:bg-ink-600" aria-hidden />
          {(title || subtitle) && (
            <div className="flex items-start gap-3 pb-3 sm:pt-2">
              <div className="min-w-0 flex-1">
                {title && <h2 className="text-[19px] font-semibold leading-tight tracking-tight">{title}</h2>}
                {subtitle && <p className="mt-1 text-[13.5px] leading-snug text-ink-500 dark:text-ink-400">{subtitle}</p>}
              </div>
              <button
                type="button"
                onClick={onClose}
                className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-ink-100 text-ink-600 transition active:scale-95 dark:bg-ink-700 dark:text-ink-200"
                aria-label={closeLabel}
              >
                <X size={18} />
              </button>
            </div>
          )}
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-[max(1.5rem,env(safe-area-inset-bottom))]">{children}</div>
        {footer && <div className="shrink-0 border-t border-ink-100 px-5 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] dark:border-ink-800">{footer}</div>}
      </div>
    </div>
  );
}

/* Gedeelde stijlen voor formulieren in panelen. */
export const field =
  "h-12 w-full rounded-2xl bg-ink-50 px-4 text-[15px] text-ink-900 outline-none ring-1 ring-inset ring-ink-200 transition placeholder:text-ink-400 focus:bg-white focus:ring-2 focus:ring-accent dark:bg-ink-800 dark:text-ink-50 dark:ring-ink-700 dark:focus:bg-ink-800";
export const primary =
  "flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-accent text-[15px] font-semibold text-white shadow-[0_6px_16px_-8px_rgba(18,121,91,0.8)] transition hover:bg-accent-strong active:scale-[0.98] disabled:bg-ink-200 disabled:text-ink-400 disabled:shadow-none dark:disabled:bg-ink-800 dark:disabled:text-ink-500";
export const secondary =
  "flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-white text-[15px] font-semibold text-ink-800 ring-1 ring-inset ring-ink-200 transition hover:bg-ink-50 active:scale-[0.98] disabled:opacity-60 dark:bg-ink-800 dark:text-ink-100 dark:ring-ink-700 dark:hover:bg-ink-700";
export const labelCls = "mb-1.5 block text-[12.5px] font-semibold text-ink-600 dark:text-ink-300";
