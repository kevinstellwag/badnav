"use client";

import { Check, Trash2, X } from "lucide-react";
import { useEffect, useState } from "react";
import { clearExplored, exploredKm, onExploredChange } from "@/lib/explore";
import { useI18n } from "@/lib/i18n";
import { DRIVE_THEMES, isDriveTheme, MAP_THEMES, paletteFor, routeColors, type MapTheme } from "@/lib/mapstyle";
import { THEME_VEHICLE, VEHICLES, vehicleSvg, type VehicleId } from "@/lib/vehicles";
import { CARS, carSideSvg, type CarId } from "@/lib/cars";

interface Props {
  open: boolean;
  dark: boolean;
  mapTheme: MapTheme;
  onMapTheme: (t: MapTheme) => void;
  /** "auto" = voertuig dat bij het thema hoort. */
  vehicle: VehicleId | "auto";
  onVehicle: (v: VehicleId | "auto") => void;
  /** Auto in de rij-weergave (Avondstad). */
  car: CarId;
  onCar: (c: CarId) => void;
  onClose: () => void;
}

/** Mini-kaartje als voorbeeld: ondergrond, een weg, de route en het voertuig. */
function Preview({ theme, dark }: { theme: MapTheme; dark: boolean }) {
  const p = paletteFor(theme, dark);
  const rc = routeColors(theme, dark);
  const bg =
    theme === "candy"
      ? `radial-gradient(circle at 20% 30%, #ff6fae 0 1.5px, transparent 2px), radial-gradient(circle at 70% 60%, #7fd8ff 0 1.5px, transparent 2px), radial-gradient(circle at 45% 80%, #ffd84d 0 1.5px, transparent 2px), ${p.background}`
      : theme === "lego"
        ? // Noppen: glans, bovenvlak, zijkant en schaduw, net als de echte kaart.
          `radial-gradient(circle at 42% 38%, #a6e08a 0 0.8px, #4b9f4a 1.6px 3.1px, #2f6e2e 3.5px 3.9px, rgba(0,0,0,.18) 4.3px, transparent 4.8px) 0 0/12px 12px, ${p.background}`
        : theme === "satellite"
          ? // Akkers, bos en een dorp, zoals van bovenaf.
            `radial-gradient(ellipse 30% 22% at 22% 70%, #2f4a26 0 60%, transparent 62%), radial-gradient(ellipse 26% 30% at 80% 22%, #8a8a78 0 55%, transparent 58%), linear-gradient(115deg, #5b6b3a 0 28%, #7d7a4f 28% 46%, #44562f 46% 70%, #6e7a48 70%)`
        : theme === "clean3d"
          ? // Lichte lucht boven een lichte, effen wereld.
            `linear-gradient(180deg, #9cc8ee 0%, #eef4fa 38%, #e9e7e2 39%, #dedbd4 100%)`
        : theme === "drive"
          ? // Avondlucht boven zanderige grond.
            `linear-gradient(180deg, #d7894a 0%, #f6c07a 38%, #a58d62 39%, #8f7852 100%)`
          : theme === "space"
          ? `radial-gradient(circle at 15% 20%, #fff 0 1px, transparent 1.5px), radial-gradient(circle at 80% 35%, #9fc4ff 0 1px, transparent 1.5px), radial-gradient(circle at 60% 75%, #fff 0 0.8px, transparent 1.3px), radial-gradient(circle at 30% 65%, #fff 0 0.8px, transparent 1.3px), ${p.background}`
          : p.background;
  const fog = theme === "explore";
  return (
    <div className="relative h-20 overflow-hidden rounded-xl" style={{ background: bg }}>
      <div className="absolute -left-2 -right-2 top-[30%] h-3" style={{ background: p.water, opacity: 0.9 }} />
      <div className="absolute bottom-0 left-[62%] top-0 w-[7px]" style={{ background: p.major, boxShadow: `0 0 0 1.5px ${p.majorCase}` }} />
      <svg className="absolute inset-0 h-full w-full" viewBox="0 0 100 60" preserveAspectRatio="none" aria-hidden>
        <path d="M8 56 C 22 20, 40 62, 55 30 S 85 8, 96 6" fill="none" stroke={rc.casing} strokeWidth="7" strokeLinecap="round" />
        <path d="M8 56 C 22 20, 40 62, 55 30 S 85 8, 96 6" fill="none" stroke={rc.line} strokeWidth="4" strokeLinecap="round" />
        {rc.stripe && (
          <path d="M8 56 C 22 20, 40 62, 55 30 S 85 8, 96 6" fill="none" stroke={rc.stripe} strokeWidth="4" strokeDasharray="3 4" />
        )}
      </svg>
      {fog && (
        <div
          className="absolute inset-0"
          style={{
            background: dark ? "#181714" : "#e9e3d6",
            WebkitMaskImage: "radial-gradient(ellipse 30% 45% at 35% 60%, transparent 60%, #000 100%)",
            maskImage: "radial-gradient(ellipse 30% 45% at 35% 60%, transparent 60%, #000 100%)",
          }}
        />
      )}
      <div
        className="absolute bottom-1.5 right-1.5 drop-shadow"
        dangerouslySetInnerHTML={{ __html: vehicleSvg(THEME_VEHICLE[theme], 30) }}
      />
    </div>
  );
}

export default function MapStyleSheet({ open, dark, mapTheme, onMapTheme, vehicle, onVehicle, car, onCar, onClose }: Props) {
  const { t, locale } = useI18n();
  const [mounted, setMounted] = useState(open);
  const [visible, setVisible] = useState(false);
  const [km, setKm] = useState(0);

  useEffect(() => {
    if (open) {
      setMounted(true);
      setKm(exploredKm());
      const r = requestAnimationFrame(() => requestAnimationFrame(() => setVisible(true)));
      return () => cancelAnimationFrame(r);
    }
    setVisible(false);
    const id = setTimeout(() => setMounted(false), 300);
    return () => clearTimeout(id);
  }, [open]);

  useEffect(() => onExploredChange(() => setKm(exploredKm())), []);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!mounted) return null;
  const heading = "mb-2 mt-4 text-xs font-semibold uppercase tracking-wide text-ink-400";
  const kmText = `${km.toLocaleString(locale === "nl" ? "nl-NL" : "en-US", { maximumFractionDigits: 1 })} km`;

  return (
    <div className="fixed inset-0 z-50" role="dialog" aria-modal="true" aria-label={t.mapStyle.title}>
      <div
        className={`absolute inset-0 bg-ink-900/35 backdrop-blur-[2px] transition-opacity duration-300 ${visible ? "opacity-100" : "opacity-0"}`}
        onClick={onClose}
      />
      <div
        className={`absolute inset-x-0 bottom-0 mx-auto flex max-h-[92dvh] max-w-xl flex-col rounded-t-[26px] bg-ink-50 shadow-2xl transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] dark:bg-ink-850 ${
          visible ? "translate-y-0" : "translate-y-full"
        }`}
      >
        <div className="shrink-0 px-5 pt-2.5">
          <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-ink-300 dark:bg-ink-600" aria-hidden />
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-lg font-semibold tracking-tight">{t.mapStyle.title}</h2>
              <p className="text-sm text-ink-500 dark:text-ink-400">{t.mapStyle.sub}</p>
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
          {/* Twee groepen: gewone kaarten, en 3D rijden (derde persoon, achter je auto). */}
          {([
            { key: "map", title: t.mapStyle.groupMap, sub: "", themes: MAP_THEMES.filter((x) => !isDriveTheme(x)) },
            { key: "drive", title: t.mapStyle.groupDrive, sub: t.mapStyle.groupDriveSub, themes: DRIVE_THEMES },
          ] as const).map((g) => (
            <section key={g.key}>
              <p className={`${heading} flex items-center gap-1.5`}>
                {g.key === "drive" && <span className="rounded bg-ink-900 px-1.5 py-px text-[10px] font-bold text-white dark:bg-white dark:text-ink-900">3D</span>}
                {g.title}
              </p>
              {g.sub && <p className="-mt-0.5 mb-2 text-[12px] text-ink-500 dark:text-ink-400">{g.sub}</p>}
              <div role="radiogroup" aria-label={g.title} className="grid grid-cols-2 gap-2.5">
                {g.themes.map((th) => {
              const active = th === mapTheme;
                  return (
                    <button
                      key={th}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => onMapTheme(th)}
                      className={`relative rounded-2xl p-1.5 text-left transition active:scale-[0.98] ${
                        active ? "bg-accent-soft ring-2 ring-accent dark:bg-accent/15" : "bg-white ring-1 ring-ink-200 dark:bg-ink-800 dark:ring-ink-700"
                      }`}
                    >
                      <Preview theme={th} dark={dark} />
                      <span className="block px-1.5 pb-1 pt-2">
                        <span className={`block text-[14px] font-semibold leading-tight ${active ? "text-accent-strong dark:text-accent-bright" : ""}`}>
                          {t.mapStyle.themes[th].label}
                        </span>
                        <span className={`block text-[11px] ${active ? "text-ink-600 dark:text-ink-300" : "text-ink-500 dark:text-ink-400"}`}>
                          {th === "explore" && km > 0 ? t.mapStyle.exploreKm(kmText) : t.mapStyle.themes[th].sub}
                        </span>
                      </span>
                      {active && (
                        <span className="absolute right-3 top-3 grid h-6 w-6 place-items-center rounded-full bg-accent text-white">
                          <Check size={14} strokeWidth={3} />
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </section>
          ))}

          {mapTheme === "explore" && km > 0 && (
            <button
              type="button"
              onClick={() => clearExplored()}
              className="mt-2.5 flex items-center gap-2 rounded-full px-3 py-1.5 text-[12px] font-semibold text-ink-500 hover:bg-ink-100 dark:text-ink-400 dark:hover:bg-ink-800"
            >
              <Trash2 size={13} /> {t.mapStyle.exploreClear}
            </button>
          )}

          {isDriveTheme(mapTheme) && (
            <>
              <p className={heading}>{t.mapStyle.car}</p>
              <div role="radiogroup" aria-label={t.mapStyle.car} className="grid grid-cols-3 gap-2">
                {CARS.map((c) => {
                  const active = c === car;
                  return (
                    <button
                      key={c}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => onCar(c)}
                      className={`flex flex-col items-center gap-1 rounded-2xl px-1 pb-2 pt-2.5 transition active:scale-95 ${
                        active ? "bg-accent-soft ring-2 ring-accent dark:bg-accent/15" : "bg-white ring-1 ring-ink-200 dark:bg-ink-800 dark:ring-ink-700"
                      }`}
                    >
                      <span dangerouslySetInnerHTML={{ __html: carSideSvg(c, 96) }} />
                      <span className="text-[12px] font-semibold">{t.mapStyle.cars[c]}</span>
                    </button>
                  );
                })}
              </div>
              <p className="mt-1.5 text-[12px] text-ink-500 dark:text-ink-400">{t.mapStyle.carHint}</p>
            </>
          )}

          <p className={heading}>{t.mapStyle.vehicle}</p>
          <div role="radiogroup" aria-label={t.mapStyle.vehicle} className="-mx-5 flex gap-2 overflow-x-auto px-5 pb-1">
            {(["auto", ...VEHICLES] as const).map((v) => {
              const active = v === vehicle;
              const shown: VehicleId = v === "auto" ? THEME_VEHICLE[mapTheme] : v;
              return (
                <button
                  key={v}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => onVehicle(v)}
                  className={`flex w-[84px] shrink-0 flex-col items-center gap-1 rounded-2xl px-1 py-2.5 transition active:scale-95 ${
                    active ? "bg-accent-soft ring-2 ring-accent dark:bg-accent/15" : "bg-white ring-1 ring-ink-200 dark:bg-ink-800 dark:ring-ink-700"
                  }`}
                >
                  <span dangerouslySetInnerHTML={{ __html: vehicleSvg(shown, 44) }} />
                  <span className="w-full truncate text-center text-[11px] font-semibold">
                    {v === "auto" ? t.mapStyle.vehicleAuto : t.mapStyle.vehicles[v]}
                  </span>
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={onClose}
            className="mt-5 h-12 w-full rounded-2xl bg-accent text-[15px] font-semibold text-white transition hover:bg-accent-strong active:scale-[0.98]"
          >
            {t.options.done}
          </button>
        </div>
      </div>
    </div>
  );
}
