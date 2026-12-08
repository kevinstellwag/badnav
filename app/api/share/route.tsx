import { ImageResponse } from "next/og";

/**
 * POST /api/share  →  PNG (1080×1350) van een geplande ViaVia:
 * mini-kaart met ViaVia en normale route, highlights en de vergelijking.
 * De app stuurt de teksten al vertaald mee; hier wordt alleen getekend.
 * Er wordt niets opgeslagen.
 */

export const dynamic = "force-dynamic";

type Pt = [number, number];

interface Body {
  title: string;
  via: string;
  normal: string;
  level: string;
  chips: string[];
  story?: string;
  footer: string;
  /** Genormaliseerde coördinaten (0..1, y naar beneden). */
  lines: { via: Pt[]; fast: Pt[] };
  pins: Pt[];
  start: Pt;
  end: Pt;
}

const MAP_W = 920;
const MAP_H = 540;
const PAD = 46;

const clip = (s: unknown, n: number) => String(s ?? "").slice(0, n);
const okPt = (p: unknown): p is Pt =>
  Array.isArray(p) && p.length === 2 && p.every((v) => typeof v === "number" && v >= -0.2 && v <= 1.2);

function toPath(pts: Pt[]) {
  return pts
    .map(([x, y], i) => `${i ? "L" : "M"}${(PAD + x * (MAP_W - 2 * PAD)).toFixed(1)} ${(PAD + y * (MAP_H - 2 * PAD)).toFixed(1)}`)
    .join(" ");
}
const px = ([x, y]: Pt): Pt => [PAD + x * (MAP_W - 2 * PAD), PAD + y * (MAP_H - 2 * PAD)];

export async function POST(req: Request) {
  let b: Body;
  try {
    b = (await req.json()) as Body;
  } catch {
    return new Response("Invalid body", { status: 400 });
  }
  const via = (b.lines?.via ?? []).filter(okPt).slice(0, 400);
  const fast = (b.lines?.fast ?? []).filter(okPt).slice(0, 400);
  const pins = (b.pins ?? []).filter(okPt).slice(0, 8);
  const chips = (b.chips ?? []).slice(0, 6).map((c) => clip(c, 40));
  const start = okPt(b.start) ? px(b.start) : null;
  const end = okPt(b.end) ? px(b.end) : null;

  return new ImageResponse(
    (
      <div
        style={{
          width: 1080,
          height: 1350,
          display: "flex",
          flexDirection: "column",
          backgroundColor: "#f1ede3",
          color: "#181714",
          fontFamily: "sans-serif",
        }}
      >
        <div style={{ display: "flex", height: 18, backgroundImage: "repeating-linear-gradient(135deg, #ffc800 0 36px, #181714 36px 72px)" }} />
        <div style={{ display: "flex", flexDirection: "column", padding: "56px 80px 0" }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 18 }}>
              <svg width="64" height="64" viewBox="0 0 100 100">
                <rect x="2" y="2" width="96" height="96" rx="20" fill="#ffc800" />
                <path d="M28 84 C 14 66, 44 62, 34 46 C 24 30, 52 22, 60 38 C 66 50, 80 46, 72 30" stroke="#181714" strokeWidth="9" fill="none" strokeLinecap="round" />
                <path d="M60 24 L80 18 L76 39 Z" fill="#181714" />
              </svg>
              <div style={{ display: "flex", fontSize: 44, fontWeight: 800, letterSpacing: -1 }}>ViaVia</div>
            </div>
            <div style={{ display: "flex", padding: "10px 26px", borderRadius: 999, backgroundColor: "#181714", color: "#ffc800", fontSize: 28, fontWeight: 700 }}>
              {clip(b.level, 24)}
            </div>
          </div>
          <div style={{ display: "flex", fontSize: 58, fontWeight: 800, marginTop: 34, letterSpacing: -1.5, lineHeight: 1.05 }}>{clip(b.title, 60)}</div>
        </div>

        {/* Mini-kaart */}
        <div style={{ display: "flex", margin: "32px 80px 0", borderRadius: 32, overflow: "hidden", border: "3px solid #181714" }}>
          <svg width={MAP_W - 6} height={MAP_H} viewBox={`0 0 ${MAP_W} ${MAP_H}`}>
            <rect width={MAP_W} height={MAP_H} fill="#e7e1d3" />
            {Array.from({ length: 14 }, (_, i) => (
              <path key={`v${i}`} d={`M${i * 70} 0 L${i * 70 + 40} ${MAP_H}`} stroke="#ddd6c6" strokeWidth="2" />
            ))}
            {Array.from({ length: 9 }, (_, i) => (
              <path key={`h${i}`} d={`M0 ${i * 72} L${MAP_W} ${i * 72 + 20}`} stroke="#ddd6c6" strokeWidth="2" />
            ))}
            {fast.length > 1 && <path d={toPath(fast)} stroke="#9e9685" strokeWidth="9" fill="none" strokeLinecap="round" strokeLinejoin="round" strokeDasharray="2 16" />}
            {via.length > 1 && <path d={toPath(via)} stroke="#181714" strokeWidth="20" fill="none" strokeLinecap="round" strokeLinejoin="round" />}
            {via.length > 1 && <path d={toPath(via)} stroke="#ffc800" strokeWidth="11" fill="none" strokeLinecap="round" strokeLinejoin="round" />}
            {pins.map((p, i) => {
              const [x, y] = px(p);
              return <rect key={i} x={x - 15} y={y - 15} width="30" height="30" rx="6" fill="#ffc800" stroke="#181714" strokeWidth="5" transform={`rotate(45 ${x} ${y})`} />;
            })}
            {start && <circle cx={start[0]} cy={start[1]} r="15" fill="#ffffff" stroke="#181714" strokeWidth="8" />}
            {end && <rect x={end[0] - 18} y={end[1] - 18} width="36" height="36" rx="6" fill="#181714" />}
            {end && <rect x={end[0] - 9} y={end[1] - 9} width="18" height="18" rx="3" fill="#ffffff" />}
          </svg>
        </div>

        {/* Vergelijking */}
        <div style={{ display: "flex", gap: 20, margin: "28px 80px 0" }}>
          <div style={{ display: "flex", flex: 1.3, padding: "24px 30px", borderRadius: 26, backgroundColor: "#ffc800", fontSize: 36, fontWeight: 800 }}>{clip(b.via, 40)}</div>
          <div style={{ display: "flex", flex: 1, padding: "24px 30px", borderRadius: 26, border: "3px solid #cbc2b2", color: "#555047", fontSize: 32, fontWeight: 600 }}>{clip(b.normal, 40)}</div>
        </div>

        {b.story ? (
          <div style={{ display: "flex", margin: "26px 80px 0", fontSize: 32, lineHeight: 1.3, fontWeight: 600, color: "#181714" }}>{clip(b.story, 180)}</div>
        ) : null}

        {/* Highlights */}
        <div style={{ display: "flex", flexWrap: "wrap", gap: 14, margin: "26px 80px 0" }}>
          {chips.map((c) => (
            <div key={c} style={{ display: "flex", padding: "12px 24px", borderRadius: 999, backgroundColor: "#181714", color: "#ffffff", fontSize: 28, fontWeight: 600 }}>
              {c}
            </div>
          ))}
        </div>

        <div style={{ display: "flex", marginTop: "auto", padding: "0 80px 54px", fontSize: 28, color: "#746d60" }}>{clip(b.footer, 80)}</div>
      </div>
    ),
    { width: 1080, height: 1350 },
  );
}
