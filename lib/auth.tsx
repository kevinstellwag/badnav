"use client";

import type { Session, User } from "@supabase/supabase-js";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { isNative } from "./native";
import { NATIVE_AUTH_CALLBACK, errorCode, supabase, supabaseEnabled } from "./supabase";

/**
 * Accounts (optioneel). De app werkt volledig zonder; pas als je iets wilt dat een account
 * nodig heeft (route bewaren, beoordelen) vragen we je in te loggen, en daarna gaat die actie
 * gewoon door.
 */

export type AccountReason = "saveRoute" | "rate" | "report" | "places" | "favorite";
export type AccountMode = "signin" | "signup" | "reset" | "newPassword" | "account";

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  provider: string;
}

interface AuthValue {
  enabled: boolean;
  ready: boolean;
  user: AuthUser | null;
  /** Accountpaneel: open/dicht, met de reden waarom we om inloggen vragen. */
  sheet: { open: boolean; mode: AccountMode; reason?: AccountReason; notice?: string };
  openAccount: (mode?: AccountMode, reason?: AccountReason) => void;
  closeAccount: () => void;
  setMode: (mode: AccountMode) => void;
  /** true = ingelogd, ga door. false = inlogscherm getoond; `then` loopt na het inloggen. */
  requireAccount: (reason: AccountReason, then?: () => void) => boolean;
  signIn: (email: string, password: string) => Promise<string | null>;
  signUp: (email: string, password: string, name: string) => Promise<{ error: string | null; confirm: boolean }>;
  signInWithGoogle: () => Promise<string | null>;
  resetPassword: (email: string) => Promise<string | null>;
  updatePassword: (password: string) => Promise<string | null>;
  updateName: (name: string) => Promise<string | null>;
  signOut: () => Promise<void>;
  deleteAccount: () => Promise<string | null>;
}

const Ctx = createContext<AuthValue | null>(null);

function nameOf(u: User, profileName?: string | null): string {
  const m = (u.user_metadata ?? {}) as Record<string, string | undefined>;
  return (profileName || m.name || m.full_name || u.email?.split("@")[0] || "").slice(0, 40);
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = useState(!supabaseEnabled);
  const [session, setSession] = useState<Session | null>(null);
  const [profileName, setProfileName] = useState<string | null>(null);
  const [sheet, setSheet] = useState<AuthValue["sheet"]>({ open: false, mode: "signin" });
  const pending = useRef<(() => void) | null>(null);

  // Sessie bijhouden (ook ophalen uit ?code= na Google of de herstellink).
  useEffect(() => {
    const sb = supabase();
    if (!sb) return;
    let alive = true;
    // Links uit de e-mails (bevestigen, wachtwoord herstellen) met ?token_hash=…&type=…:
    // werken in elke browser, ook als je de aanvraag in de app deed.
    const q = new URLSearchParams(window.location.search);
    // Terug van Google (of een e-maillink) met een foutmelding van Supabase: laten zien in plaats van stil negeren.
    const hash = new URLSearchParams(window.location.hash.replace(/^#/, ""));
    const oauthError = q.get("error_description") || hash.get("error_description") || q.get("error") || hash.get("error");
    if (oauthError) {
      ["error", "error_code", "error_description"].forEach((k) => q.delete(k));
      const rest = q.toString();
      window.history.replaceState(null, "", `${window.location.pathname}${rest ? `?${rest}` : ""}`);
      setSheet({ open: true, mode: "signin", notice: oauthError.replace(/\+/g, " ") });
    }
    const tokenHash = q.get("token_hash");
    const type = q.get("type") as "recovery" | "signup" | "email" | "invite" | "magiclink" | "email_change" | null;
    if (tokenHash && type) {
      ["token_hash", "type", "next"].forEach((k) => q.delete(k));
      const rest = q.toString();
      window.history.replaceState(null, "", `${window.location.pathname}${rest ? `?${rest}` : ""}`);
      void sb.auth.verifyOtp({ token_hash: tokenHash, type }).then(({ error }) => {
        if (!alive) return;
        if (!error && type === "recovery") setSheet({ open: true, mode: "newPassword" });
        if (error) setSheet({ open: true, mode: "signin" });
      });
    }
    void sb.auth.getSession().then(({ data }) => {
      if (!alive) return;
      setSession(data.session);
      setReady(true);
    });
    const { data } = sb.auth.onAuthStateChange((event, s) => {
      setSession(s);
      setReady(true);
      if (event === "PASSWORD_RECOVERY") setSheet({ open: true, mode: "newPassword" });
      if (event === "SIGNED_IN" && pending.current) {
        const run = pending.current;
        pending.current = null;
        setSheet((cur) => ({ ...cur, open: false }));
        // Even wachten tot de rest van de app de nieuwe gebruiker kent.
        setTimeout(run, 50);
      }
      if (event === "SIGNED_OUT") setProfileName(null);
    });
    return () => {
      alive = false;
      data.subscription.unsubscribe();
    };
  }, []);

  // Native: terug uit de browser na inloggen met Google (nl.deslechtsteroute.app://auth-callback?code=…).
  useEffect(() => {
    const sb = supabase();
    if (!sb || !isNative()) return;
    let remove = () => undefined as void;
    void (async () => {
      try {
        const { App } = await import("@capacitor/app");
        const sub = await App.addListener("appUrlOpen", async ({ url }) => {
          if (!url.startsWith(NATIVE_AUTH_CALLBACK)) return;
          const q = new URL(url.replace(NATIVE_AUTH_CALLBACK, "https://callback.local/"));
          const params = new URLSearchParams(q.search || q.hash.slice(1));
          const code = params.get("code");
          try {
            const { Browser } = await import("@capacitor/browser");
            await Browser.close();
          } catch {}
          if (code) await sb.auth.exchangeCodeForSession(code);
        });
        remove = () => void sub.remove();
      } catch {}
    })();
    return () => remove();
  }, []);

  const user = session?.user ?? null;

  // Profielnaam (die anderen zien bij je beoordelingen).
  useEffect(() => {
    const sb = supabase();
    if (!sb || !user) return;
    let alive = true;
    void sb
      .from("profiles")
      .select("display_name")
      .eq("id", user.id)
      .maybeSingle()
      .then(({ data }) => alive && setProfileName((data as { display_name?: string } | null)?.display_name ?? null));
    return () => {
      alive = false;
    };
  }, [user]);

  const authUser = useMemo<AuthUser | null>(
    () =>
      user
        ? {
            id: user.id,
            email: user.email ?? "",
            name: nameOf(user, profileName),
            provider: (user.app_metadata?.provider as string) ?? "email",
          }
        : null,
    [user, profileName],
  );

  const openAccount = useCallback((mode?: AccountMode, reason?: AccountReason) => {
    setSheet({ open: true, mode: mode ?? "signin", reason });
  }, []);
  const closeAccount = useCallback(() => {
    pending.current = null;
    setSheet((cur) => ({ ...cur, open: false }));
  }, []);
  const setMode = useCallback((mode: AccountMode) => setSheet((cur) => ({ ...cur, mode })), []);

  const userRef = useRef(authUser);
  userRef.current = authUser;
  const requireAccount = useCallback((reason: AccountReason, then?: () => void) => {
    if (userRef.current) return true;
    pending.current = then ?? null;
    setSheet({ open: true, mode: "signin", reason });
    return false;
  }, []);

  const signIn = useCallback(async (email: string, password: string) => {
    const sb = supabase();
    if (!sb) return "unknown";
    const { error } = await sb.auth.signInWithPassword({ email: email.trim(), password });
    return error ? errorCode(error) : null;
  }, []);

  const signUp = useCallback(async (email: string, password: string, name: string) => {
    const sb = supabase();
    if (!sb) return { error: "unknown", confirm: false };
    const { data, error } = await sb.auth.signUp({
      email: email.trim(),
      password,
      options: { data: { name: name.trim() }, emailRedirectTo: window.location.origin },
    });
    if (error) return { error: errorCode(error), confirm: false };
    // Bestaat het adres al, dan geeft Supabase (bewust) een gebruiker zonder identiteiten terug.
    if (data.user && data.user.identities && data.user.identities.length === 0) return { error: "user_already_exists", confirm: false };
    return { error: null, confirm: !data.session };
  }, []);

  const signInWithGoogle = useCallback(async () => {
    const sb = supabase();
    if (!sb) return "unknown";
    if (isNative()) {
      // Google staat inloggen in een ingebedde webview niet toe: open de systeembrowser.
      const { data, error } = await sb.auth.signInWithOAuth({
        provider: "google",
        options: { redirectTo: NATIVE_AUTH_CALLBACK, skipBrowserRedirect: true },
      });
      if (error || !data.url) return errorCode(error);
      try {
        const { Browser } = await import("@capacitor/browser");
        await Browser.open({ url: data.url, presentationStyle: "popover" });
      } catch {
        window.open(data.url, "_system");
      }
      return null;
    }
    const { error } = await sb.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: `${window.location.origin}${window.location.pathname}` },
    });
    return error ? errorCode(error) : null;
  }, []);

  const resetPassword = useCallback(async (email: string) => {
    const sb = supabase();
    if (!sb) return "unknown";
    const { error } = await sb.auth.resetPasswordForEmail(email.trim(), { redirectTo: window.location.origin });
    return error ? errorCode(error) : null;
  }, []);

  const updatePassword = useCallback(async (password: string) => {
    const sb = supabase();
    if (!sb) return "unknown";
    const { error } = await sb.auth.updateUser({ password });
    return error ? errorCode(error) : null;
  }, []);

  const updateName = useCallback(async (name: string) => {
    const sb = supabase();
    const u = userRef.current;
    if (!sb || !u) return "unknown";
    const clean = name.trim().slice(0, 40);
    const { error } = await sb.from("profiles").upsert({ id: u.id, display_name: clean });
    if (error) return errorCode(error);
    setProfileName(clean);
    return null;
  }, []);

  const signOut = useCallback(async () => {
    const sb = supabase();
    if (!sb) return;
    await sb.auth.signOut({ scope: "local" });
  }, []);

  const deleteAccount = useCallback(async () => {
    const sb = supabase();
    if (!sb) return "unknown";
    const { error } = await sb.rpc("delete_my_account");
    if (error) return errorCode(error);
    await sb.auth.signOut({ scope: "local" });
    return null;
  }, []);

  const value = useMemo<AuthValue>(
    () => ({
      enabled: supabaseEnabled,
      ready,
      user: authUser,
      sheet,
      openAccount,
      closeAccount,
      setMode,
      requireAccount,
      signIn,
      signUp,
      signInWithGoogle,
      resetPassword,
      updatePassword,
      updateName,
      signOut,
      deleteAccount,
    }),
    [ready, authUser, sheet, openAccount, closeAccount, setMode, requireAccount, signIn, signUp, signInWithGoogle, resetPassword, updatePassword, updateName, signOut, deleteAccount],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth(): AuthValue {
  const v = useContext(Ctx);
  if (!v) throw new Error("useAuth outside AuthProvider");
  return v;
}
