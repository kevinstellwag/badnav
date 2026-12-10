"use client";

import { ArrowRight, Bookmark, ChevronRight, Eye, EyeOff, Info, Loader2, LogOut, MailCheck, MapPin, Pencil, Route as RouteIcon, Trash2 } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useAccountText } from "@/lib/accountText";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { deleteRoute, listRoutes, onRoutesChange, type SavedRoute } from "@/lib/savedRoutes";
import { placeTitle, useSavedPlaces } from "@/lib/savedPlaces";
import Sheet, { field, labelCls, primary, secondary } from "./Sheet";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function GoogleLogo({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" aria-hidden>
      <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
      <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
    </svg>
  );
}

export function Avatar({ name, size = 36, muted = false }: { name: string; size?: number; muted?: boolean }) {
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("") || "•";
  return (
    <span
      className={`grid shrink-0 place-items-center rounded-full font-semibold ${
        muted ? "bg-ink-100 text-ink-600 ring-1 ring-inset ring-ink-200 dark:bg-ink-800 dark:text-ink-300 dark:ring-ink-700" : "bg-accent text-white"
      }`}
      style={{ width: size, height: size, fontSize: size * 0.38 }}
      aria-hidden
    >
      {initials}
    </span>
  );
}

interface Props {
  onOpenRoute: (r: SavedRoute) => void;
  onManagePlaces: () => void;
  onToast: (msg: string) => void;
}

export default function AccountSheet({ onOpenRoute, onManagePlaces, onToast }: Props) {
  const auth = useAuth();
  const a = useAccountText().account;
  const { sheet, user } = auth;
  const mode = user && (sheet.mode === "signin" || sheet.mode === "signup") ? "account" : !user && sheet.mode === "account" ? "signin" : sheet.mode;

  // Net ingelogd via het accountmenu: welkom.
  const wasUser = useRef(Boolean(user));
  useEffect(() => {
    if (user && !wasUser.current) onToast(a.welcome(user.name));
    wasUser.current = Boolean(user);
  }, [user, a, onToast]);

  const title =
    mode === "signup" ? a.titleUp : mode === "reset" ? a.resetTitle : mode === "newPassword" ? a.newPasswordTitle : mode === "account" ? a.button : a.titleIn;
  const subtitle = mode === "signin" || mode === "signup" ? (sheet.reason ? undefined : a.sub) : mode === "reset" ? a.resetSub : undefined;

  return (
    <Sheet open={sheet.open} onClose={auth.closeAccount} label={title} title={title} subtitle={subtitle} closeLabel={a.close} z={55}>
      {!auth.enabled ? (
        <p className="pb-2 text-[14px] text-ink-600 dark:text-ink-300">{a.notConfigured}</p>
      ) : mode === "account" && user ? (
        <AccountView onOpenRoute={onOpenRoute} onManagePlaces={onManagePlaces} onToast={onToast} />
      ) : mode === "reset" ? (
        <ResetForm />
      ) : mode === "newPassword" ? (
        <NewPasswordForm onToast={onToast} />
      ) : (
        <SignForm signup={mode === "signup"} />
      )}
    </Sheet>
  );
}

function ErrorLine({ text }: { text: string | null }) {
  if (!text) return null;
  return (
    <p role="alert" className="rounded-xl bg-danger/[0.07] px-3.5 py-2.5 text-[13px] font-medium text-danger ring-1 ring-inset ring-danger/15">
      {text}
    </p>
  );
}

function PasswordField({ value, onChange, autoComplete, label, hint }: { value: string; onChange: (v: string) => void; autoComplete: string; label: string; hint?: string }) {
  const [show, setShow] = useState(false);
  const a = useAccountText().account;
  return (
    <label className="block">
      <span className={labelCls}>{label}</span>
      <span className="relative block">
        <input
          type={show ? "text" : "password"}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          autoComplete={autoComplete}
          className={`${field} pr-12`}
          minLength={8}
          required
        />
        <button
          type="button"
          onClick={() => setShow((s) => !s)}
          className="absolute right-1.5 top-1/2 grid h-9 w-9 -translate-y-1/2 place-items-center rounded-full text-ink-400 hover:bg-ink-100 dark:hover:bg-ink-700"
          aria-label={show ? a.hidePassword : a.showPassword}
          aria-pressed={show}
        >
          {show ? <EyeOff size={17} /> : <Eye size={17} />}
        </button>
      </span>
      {hint && <span className="mt-1 block text-[12px] text-ink-400">{hint}</span>}
      <span className="sr-only">{a.passwordHint}</span>
    </label>
  );
}

function SignForm({ signup }: { signup: boolean }) {
  const auth = useAuth();
  const a = useAccountText().account;
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState<"form" | "google" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmFor, setConfirmFor] = useState<string | null>(null);
  const msg = (code: string) => a.errors[code] ?? a.errors.unknown;

  useEffect(() => setError(null), [signup]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!EMAIL_RE.test(email.trim())) return setError(a.invalidEmail);
    if (password.length < 8) return setError(a.shortPassword);
    if (signup && (name.trim().length < 2 || name.trim().length > 40)) return setError(a.nameRequired);
    setBusy("form");
    setError(null);
    if (signup) {
      const r = await auth.signUp(email, password, name);
      setBusy(null);
      if (r.error) return setError(msg(r.error));
      if (r.confirm) setConfirmFor(email.trim());
    } else {
      const err = await auth.signIn(email, password);
      setBusy(null);
      if (err) setError(msg(err));
    }
  };

  const google = async () => {
    setBusy("google");
    setError(null);
    const err = await auth.signInWithGoogle();
    // Bij succes verlaat de pagina zich (web) of opent de browser (app).
    setBusy(null);
    if (err) setError(msg(err));
  };

  if (confirmFor) {
    return (
      <div className="space-y-4 pb-2">
        <div className="flex gap-3 rounded-2xl bg-accent-soft px-4 py-3.5 text-[14px] leading-snug text-accent-strong dark:bg-accent/15 dark:text-accent-bright">
          <MailCheck size={20} className="mt-0.5 shrink-0" />
          <p>{a.checkEmail(confirmFor)}</p>
        </div>
        <button type="button" className={secondary} onClick={() => (setConfirmFor(null), auth.setMode("signin"))}>
          {a.signIn}
        </button>
      </div>
    );
  }

  const reason = auth.sheet.reason ? a.reasons[auth.sheet.reason] : null;
  return (
    <div className="space-y-4 pb-2">
      {auth.sheet.notice && <ErrorLine text={`${a.errors.unknown} (${auth.sheet.notice})`} />}
      {reason && (
        <p className="flex gap-2.5 rounded-2xl bg-ink-50 px-4 py-3 text-[14px] leading-snug text-ink-700 ring-1 ring-inset ring-ink-100 dark:bg-ink-800 dark:text-ink-200 dark:ring-ink-700">
          <Info size={17} className="mt-0.5 shrink-0 text-accent dark:text-accent-bright" />
          <span>{reason}</span>
        </p>
      )}
      <button type="button" onClick={google} disabled={busy !== null} className={secondary}>
        {busy === "google" ? <Loader2 size={18} className="animate-spin" /> : <GoogleLogo />}
        {a.google}
      </button>
      <div className="flex items-center gap-3 text-[12px] font-medium uppercase tracking-[0.08em] text-ink-400" aria-hidden>
        <span className="h-px flex-1 bg-ink-200 dark:bg-ink-700" />
        {a.or}
        <span className="h-px flex-1 bg-ink-200 dark:bg-ink-700" />
      </div>
      <form onSubmit={submit} className="space-y-3" noValidate>
        {signup && (
          <label className="block">
            <span className={labelCls}>{a.name}</span>
            <input value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" maxLength={40} className={field} />
            <span className="mt-1 block text-[12px] text-ink-400">{a.nameHint}</span>
          </label>
        )}
        <label className="block">
          <span className={labelCls}>{a.email}</span>
          <input
            type="email"
            inputMode="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            autoComplete="email"
            autoCapitalize="none"
            spellCheck={false}
            className={field}
          />
        </label>
        <PasswordField
          value={password}
          onChange={setPassword}
          autoComplete={signup ? "new-password" : "current-password"}
          label={a.password}
          hint={signup ? a.passwordHint : undefined}
        />
        {!signup && (
          <button type="button" onClick={() => auth.setMode("reset")} className="text-[13px] font-semibold text-accent hover:underline dark:text-accent-bright">
            {a.forgot}
          </button>
        )}
        <ErrorLine text={error} />
        <button type="submit" disabled={busy !== null} className={primary}>
          {busy === "form" && <Loader2 size={18} className="animate-spin" />}
          {signup ? a.signUp : a.signIn}
        </button>
      </form>
      <p className="text-center text-[13.5px] text-ink-500 dark:text-ink-400">
        {signup ? a.haveAccount : a.noAccount}{" "}
        <button type="button" onClick={() => auth.setMode(signup ? "signin" : "signup")} className="font-semibold text-accent hover:underline dark:text-accent-bright">
          {signup ? a.signIn : a.signUp}
        </button>
      </p>
      <p className="text-center text-[12px] leading-snug text-ink-400">{a.privacy}</p>
    </div>
  );
}

function ResetForm() {
  const auth = useAuth();
  const a = useAccountText().account;
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!EMAIL_RE.test(email.trim())) return setError(a.invalidEmail);
    setBusy(true);
    setError(null);
    const err = await auth.resetPassword(email);
    setBusy(false);
    if (err) setError(a.errors[err] ?? a.errors.unknown);
    else setSent(email.trim());
  };

  return (
    <div className="space-y-4 pb-2">
      {sent ? (
        <div className="flex gap-3 rounded-2xl bg-accent-soft px-4 py-3.5 text-[14px] leading-snug text-accent-strong dark:bg-accent/15 dark:text-accent-bright">
          <MailCheck size={20} className="mt-0.5 shrink-0" />
          <p>{a.resetSent(sent)}</p>
        </div>
      ) : (
        <form onSubmit={submit} className="space-y-3" noValidate>
          <label className="block">
            <span className={labelCls}>{a.email}</span>
            <input type="email" inputMode="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" autoCapitalize="none" className={field} />
          </label>
          <ErrorLine text={error} />
          <button type="submit" disabled={busy} className={primary}>
            {busy && <Loader2 size={18} className="animate-spin" />}
            {a.resetSend}
          </button>
        </form>
      )}
      <button type="button" onClick={() => auth.setMode("signin")} className={secondary}>
        {a.back}
      </button>
    </div>
  );
}

function NewPasswordForm({ onToast }: { onToast: (m: string) => void }) {
  const auth = useAuth();
  const a = useAccountText().account;
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (password.length < 8) return setError(a.shortPassword);
    setBusy(true);
    const err = await auth.updatePassword(password);
    setBusy(false);
    if (err) return setError(a.errors[err] ?? a.errors.unknown);
    onToast(a.passwordSaved);
    auth.setMode("account");
  };
  return (
    <form onSubmit={submit} className="space-y-3 pb-2" noValidate>
      <PasswordField value={password} onChange={setPassword} autoComplete="new-password" label={a.newPassword} hint={a.passwordHint} />
      <ErrorLine text={error} />
      <button type="submit" disabled={busy} className={primary}>
        {busy && <Loader2 size={18} className="animate-spin" />}
        {a.savePassword}
      </button>
    </form>
  );
}

/* ---------------------------------------------------------------- Ingelogd */

function AccountView({ onOpenRoute, onManagePlaces, onToast }: Props) {
  const auth = useAuth();
  const user = auth.user!;
  const a = useAccountText().account;
  const places = useSavedPlaces();
  const pt = useAccountText().places;
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(user.name);
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const saveName = async () => {
    const clean = name.trim();
    if (clean.length < 2 || clean.length > 40) return setError(a.nameRequired);
    setBusy(true);
    const err = await auth.updateName(clean);
    setBusy(false);
    if (err) return setError(a.errors[err] ?? a.errors.unknown);
    setError(null);
    setEditing(false);
    onToast(a.nameSaved);
  };

  const removeAccount = async () => {
    setBusy(true);
    const err = await auth.deleteAccount();
    setBusy(false);
    if (err) return setError(a.errors[err] ?? a.errors.unknown);
    auth.closeAccount();
    onToast(a.deleted);
  };

  const sectionLabel = "mb-2 text-[12px] font-semibold uppercase tracking-[0.06em] text-ink-400 dark:text-ink-500";

  return (
    <div className="space-y-6 pb-2">
      {/* Profiel */}
      <section className="rounded-2xl bg-ink-50 p-4 ring-1 ring-inset ring-ink-100 dark:bg-ink-800 dark:ring-ink-700">
        {editing ? (
          <div className="space-y-2.5">
            <label className="block">
              <span className={labelCls}>{a.name}</span>
              <input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} className={field} autoFocus />
              <span className="mt-1 block text-[12px] text-ink-400">{a.nameHint}</span>
            </label>
            <ErrorLine text={error} />
            <div className="flex gap-2">
              <button type="button" className={secondary} onClick={() => (setEditing(false), setName(user.name), setError(null))}>
                {a.cancel}
              </button>
              <button type="button" className={primary} onClick={saveName} disabled={busy}>
                {busy && <Loader2 size={17} className="animate-spin" />}
                {a.save}
              </button>
            </div>
          </div>
        ) : (
          <div className="flex items-center gap-3">
            <Avatar name={user.name} size={46} />
            <div className="min-w-0 flex-1">
              <p className="truncate text-[16px] font-semibold">{user.name}</p>
              <p className="truncate text-[13px] text-ink-500 dark:text-ink-400">{user.email}</p>
            </div>
            <button
              type="button"
              onClick={() => setEditing(true)}
              className="grid h-9 w-9 place-items-center rounded-full text-ink-500 transition hover:bg-ink-100 dark:hover:bg-ink-700"
              aria-label={a.editName}
              title={a.editName}
            >
              <Pencil size={16} />
            </button>
          </div>
        )}
      </section>

      <section>
        <p className={sectionLabel}>{a.savedRoutes}</p>
        <SavedRoutesList onOpen={onOpenRoute} onToast={onToast} />
      </section>

      <section>
        <p className={sectionLabel}>{a.myPlaces}</p>
        <button
          type="button"
          onClick={onManagePlaces}
          className="flex w-full items-center gap-3 rounded-2xl bg-white px-4 py-3 text-left ring-1 ring-inset ring-ink-200 transition hover:bg-ink-50 active:scale-[0.99] dark:bg-ink-850 dark:ring-ink-700 dark:hover:bg-ink-800"
        >
          <span className="grid h-9 w-9 place-items-center rounded-full bg-accent-soft text-accent dark:bg-accent/15 dark:text-accent-bright">
            <MapPin size={17} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-[14.5px] font-semibold">{a.myPlaces}</span>
            <span className="block truncate text-[12.5px] text-ink-500 dark:text-ink-400">
              {places.length ? places.map((x) => placeTitle(x, { home: pt.home, work: pt.work })).join(" · ") : pt.empty}
            </span>
          </span>
          <ChevronRight size={17} className="text-ink-400" />
        </button>
      </section>

      <section className="space-y-2">
        <button type="button" onClick={() => void auth.signOut().then(() => onToast(a.signedOut))} className={secondary}>
          <LogOut size={17} /> {a.signOut}
        </button>
        {confirmDelete ? (
          <div className="space-y-2 rounded-2xl bg-danger/[0.06] p-4 ring-1 ring-inset ring-danger/15">
            <p className="text-[13.5px] font-semibold text-danger">{a.deleteConfirm}</p>
            <p className="text-[12.5px] leading-snug text-ink-600 dark:text-ink-300">{a.deleteSub}</p>
            <ErrorLine text={error} />
            <div className="flex gap-2 pt-1">
              <button type="button" className={secondary} onClick={() => setConfirmDelete(false)}>
                {a.cancel}
              </button>
              <button
                type="button"
                onClick={removeAccount}
                disabled={busy}
                className="flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-danger text-[14.5px] font-semibold text-white transition active:scale-[0.98] disabled:opacity-60"
              >
                {busy && <Loader2 size={17} className="animate-spin" />}
                {a.deleteYes}
              </button>
            </div>
          </div>
        ) : (
          <button type="button" onClick={() => setConfirmDelete(true)} className="w-full py-2 text-center text-[13px] font-medium text-ink-400 hover:text-danger">
            {a.deleteAccount}
          </button>
        )}
      </section>
    </div>
  );
}

export function SavedRoutesList({ onOpen, onToast }: { onOpen: (r: SavedRoute) => void; onToast: (m: string) => void }) {
  const a = useAccountText().account;
  const { t, dist, dur, locale } = useI18n();
  const [routes, setRoutes] = useState<SavedRoute[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [confirm, setConfirm] = useState<string | null>(null);

  const load = useCallback(() => {
    setFailed(false);
    listRoutes()
      .then(setRoutes)
      .catch(() => setFailed(true));
  }, []);
  useEffect(() => {
    load();
    return onRoutesChange(load);
  }, [load]);

  if (failed)
    return (
      <div className="flex items-center justify-between rounded-2xl bg-ink-50 px-4 py-3 text-[13.5px] dark:bg-ink-800">
        <span className="text-ink-600 dark:text-ink-300">{a.loadFailed}</span>
        <button type="button" onClick={load} className="font-semibold text-accent dark:text-accent-bright">
          {a.retry}
        </button>
      </div>
    );
  if (!routes)
    return (
      <div className="space-y-2">
        {[0, 1].map((i) => (
          <div key={i} className="skeleton h-[74px] rounded-2xl" />
        ))}
      </div>
    );
  if (!routes.length)
    return (
      <p className="flex items-center gap-2.5 rounded-2xl bg-ink-50 px-4 py-3.5 text-[13.5px] leading-snug text-ink-500 dark:bg-ink-800 dark:text-ink-400">
        <Bookmark size={17} className="shrink-0 text-ink-400" />
        {a.noRoutes}
      </p>
    );

  const date = (iso: string) =>
    new Date(iso).toLocaleDateString(locale === "nl" ? "nl-NL" : "en-GB", { day: "numeric", month: "short", year: new Date(iso).getFullYear() === new Date().getFullYear() ? undefined : "numeric" });

  return (
    <ul className="space-y-2">
      {routes.map((r) => (
        <li key={r.id} className="overflow-hidden rounded-2xl bg-white ring-1 ring-inset ring-ink-200 dark:bg-ink-850 dark:ring-ink-700">
          {confirm === r.id ? (
            <div className="flex items-center gap-2 px-4 py-3">
              <p className="min-w-0 flex-1 truncate text-[13.5px] font-medium">{a.removeRouteConfirm(r.name)}</p>
              <button type="button" onClick={() => setConfirm(null)} className="h-9 rounded-full px-3 text-[13px] font-semibold text-ink-600 hover:bg-ink-100 dark:text-ink-300 dark:hover:bg-ink-800">
                {a.cancel}
              </button>
              <button
                type="button"
                onClick={async () => {
                  try {
                    await deleteRoute(r.id);
                    onToast(a.routeDeleted);
                  } catch {
                    onToast(a.errors.unknown);
                  }
                  setConfirm(null);
                }}
                className="h-9 rounded-full bg-danger px-3.5 text-[13px] font-semibold text-white"
              >
                {a.delete}
              </button>
            </div>
          ) : (
            <div className="flex items-center">
              <button type="button" onClick={() => onOpen(r)} className="flex min-w-0 flex-1 items-center gap-3 px-4 py-3 text-left transition hover:bg-ink-50 dark:hover:bg-ink-800">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent dark:bg-accent/15 dark:text-accent-bright">
                  <RouteIcon size={18} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[14.5px] font-semibold">{r.name}</span>
                  {r.name !== `${r.start_label} → ${r.end_label}` && (
                    <span className="flex min-w-0 items-center gap-1 text-[12.5px] text-ink-600 dark:text-ink-300">
                      <span className="truncate">{r.start_label}</span>
                      <ArrowRight size={12} className="shrink-0 text-ink-400" />
                      <span className="truncate">{r.end_label}</span>
                    </span>
                  )}
                  {(r.data.stops?.length ?? 0) > 0 && (
                    <span className="block truncate text-[12.5px] text-ink-600 dark:text-ink-300">
                      via {r.data.stops!.map((x) => x.label).join(", ")}
                    </span>
                  )}
                  <span className="tnum block truncate text-[12px] text-ink-400">
                    {date(r.created_at)} · {t.plan.styles[r.style]?.label ?? r.style} · {dist(r.distance_m)} · {dur(r.duration_s)}
                  </span>
                </span>
              </button>
              <button
                type="button"
                onClick={() => setConfirm(r.id)}
                className="mr-2 grid h-9 w-9 shrink-0 place-items-center rounded-full text-ink-400 transition hover:bg-ink-100 hover:text-danger dark:hover:bg-ink-800"
                aria-label={`${a.delete}: ${r.name}`}
                title={a.delete}
              >
                <Trash2 size={16} />
              </button>
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}
