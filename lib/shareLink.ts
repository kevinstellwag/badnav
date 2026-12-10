import { supabase } from "./supabase";

/**
 * Korte deellink (…/r/abc1234) via Supabase, met titel en een kaartje voor de voorvertoning
 * in WhatsApp, iMessage enz. Lukt dat niet (geen Supabase, geen verbinding), dan gewoon de
 * lange link met alle punten erin.
 */

const ABC = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";
const code = (n = 7) => Array.from(crypto.getRandomValues(new Uint8Array(n)), (b) => ABC[b % ABC.length]).join("");

export interface ShareCardData {
  title: string;
  time: string;
  distance: string;
  style: string;
  compare: string;
  story?: string;
  chips: string[];
  lines: { via: [number, number][]; fast: [number, number][] };
  pins: { at: [number, number]; color: string }[];
  start: [number, number];
  end: [number, number];
}

export async function shortLink(params: string, meta: { title: string; summary: string; card: ShareCardData }): Promise<string | null> {
  const sb = supabase();
  if (!sb) return null;
  for (let attempt = 0; attempt < 3; attempt++) {
    const id = code();
    const { error } = await sb.from("shared_routes").insert({
      id,
      params,
      title: meta.title.slice(0, 160),
      summary: meta.summary.slice(0, 300),
      card: meta.card,
    });
    if (!error) return `${window.location.origin}/r/${id}`;
    // Bestaat de code toevallig al: nog eens. Andere fout (tabel ontbreekt …): opgeven.
    if ((error as { code?: string }).code !== "23505") return null;
  }
  return null;
}
