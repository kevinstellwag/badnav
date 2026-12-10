import type { ShareCardData } from "@/lib/shareLink";

export interface SharedRoute {
  params: string;
  title: string;
  summary: string;
  card: ShareCardData | null;
}

/** Gedeelde route ophalen (server): rechtstreeks via de REST-API van Supabase. */
export async function loadShared(code: string): Promise<SharedRoute | null> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim().replace(/\/+$/, "");
  const key = (process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || "").trim();
  if (!url || !key || !/^[A-Za-z0-9]{7,12}$/.test(code)) return null;
  try {
    const res = await fetch(`${url}/rest/v1/shared_routes?id=eq.${code}&select=params,title,summary,card`, {
      headers: { apikey: key },
      next: { revalidate: 86400 },
    });
    if (!res.ok) return null;
    const rows = (await res.json()) as SharedRoute[];
    return rows[0] ?? null;
  } catch {
    return null;
  }
}
