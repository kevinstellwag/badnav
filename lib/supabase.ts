import { createClient, type SupabaseClient } from "@supabase/supabase-js";

/**
 * Supabase-client (accounts, opgeslagen routes, plekken en beoordelingen).
 *
 * Alles hieraan is optioneel: zonder NEXT_PUBLIC_SUPABASE_URL en NEXT_PUBLIC_SUPABASE_ANON_KEY
 * werkt de app gewoon, alleen zonder accountfuncties. De anon-sleutel mag openbaar zijn:
 * de beveiliging zit in de Row Level Security-regels van de database (zie supabase/schema.sql).
 */

// Beide namen werken: Supabase toont in "Connect" tegenwoordig NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY.
// (Elke variabele letterlijk uitschrijven: Next.js vult alleen zo de waarde in bij het bouwen.)
const URL = (process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").trim().replace(/^["']|["']$/g, "").replace(/\/+$/, "");
const KEY = (process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || "").trim().replace(/^["']|["']$/g, "");

export const supabaseEnabled = Boolean(URL && KEY);

/** Deep link waarmee de native app terugkomt na inloggen met Google. */
export const NATIVE_AUTH_CALLBACK = "nl.deslechtsteroute.app://auth-callback";

let client: SupabaseClient | null = null;

export function supabase(): SupabaseClient | null {
  if (!supabaseEnabled || typeof window === "undefined") return null;
  if (!client) {
    client = createClient(URL, KEY, {
      auth: {
        flowType: "pkce",
        persistSession: true,
        autoRefreshToken: true,
        // Web: na Google of de wachtwoord-resetlink staat ?code= in de URL; die wisselen we zelf om.
        detectSessionInUrl: true,
        storageKey: "viavia-auth",
      },
    });
  }
  return client;
}

/** Vriendelijke foutmelding uit een Supabase-fout (of iets anders dat misging). */
export function errorCode(e: unknown): string {
  if (!e) return "unknown";
  const err = e as { code?: string; message?: string; status?: number };
  const m = (err.message ?? "").toLowerCase();
  if (err.code) return err.code;
  if (m.includes("invalid login")) return "invalid_credentials";
  if (m.includes("already registered")) return "user_already_exists";
  if (m.includes("email not confirmed")) return "email_not_confirmed";
  if (m.includes("password should")) return "weak_password";
  if (m.includes("rate limit")) return "over_request_rate_limit";
  if (m.includes("failed to fetch") || m.includes("network")) return "network";
  return "unknown";
}
