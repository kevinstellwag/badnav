import { ImageResponse } from "next/og";
import { IconArt } from "@/lib/icon-art";

const ALLOWED = new Set([192, 512, 1024]);

export async function GET(req: Request, ctx: { params: Promise<{ size: string }> }) {
  const { size: raw } = await ctx.params;
  const size = ALLOWED.has(Number(raw)) ? Number(raw) : 512;
  const maskable = new URL(req.url).searchParams.get("maskable") === "1";
  return new ImageResponse(<IconArt size={size} padded={maskable} />, {
    width: size,
    height: size,
    headers: { "Cache-Control": "public, max-age=604800, immutable" },
  });
}
