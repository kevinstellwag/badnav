import { ImageResponse } from "next/og";

/**
 * POST /api/share  →  PNG (1080×1350) van een geplande route:
 * kaartje met de route en de snelste route, het verhaal en de highlights.
 * De app stuurt de teksten al vertaald mee; hier wordt alleen getekend.
 * Er wordt niets opgeslagen.
 */

export const dynamic = "force-dynamic";

type Pt = [number, number];

interface Body {
  title: string;
  time: string;
  distance: string;
  style: string;
  compare: string;
  story?: string;
  chips: string[];
  footer: string;
  /** Genormaliseerde coördinaten (0..1, y naar beneden). */
  lines: { via: Pt[]; fast: Pt[] };
  pins: { at: Pt; color: string }[];
  start: Pt;
  end: Pt;
}

const MAP_W = 968;
const MAP_H = 520;
const PAD = 44;

const C = {
  bg: "#f3f4f1",
  card: "#ffffff",
  ink: "#141614",
  muted: "#6b706a",
  line: "#e0e3df",
  green: "#12795b",
  greenLine: "#139168",
  greenCase: "#0b5c44",
  greenSoft: "#e3f1ea",
  mapBg: "#eef1ec",
  mapWater: "#cfe6f1",
  mapPark: "#dcecd5",
  fast: "#a9b2b8",
  red: "#d93025",
};

const clip = (s: unknown, n: number) => {
  const v = String(s ?? "");
  return v.length > n ? `${v.slice(0, n - 1)}…` : v;
};
const okPt = (p: unknown): p is Pt =>
  Array.isArray(p) && p.length === 2 && p.every((v) => typeof v === "number" && v >= -0.2 && v <= 1.2);
const okColor = (c: unknown) => (typeof c === "string" && /^#[0-9a-f]{6}$/i.test(c) ? c : C.green);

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
  const pins = (b.pins ?? []).filter((p) => okPt(p?.at)).slice(0, 10);
  const chips = (b.chips ?? []).slice(0, 4).map((c) => clip(c, 34));
  const start = okPt(b.start) ? px(b.start) : null;
  const end = okPt(b.end) ? px(b.end) : null;

  return new ImageResponse(
    (
      <div style={{ width: 1080, height: 1350, display: "flex", flexDirection: "column", backgroundColor: C.bg, color: C.ink, padding: "64px 56px 48px", fontFamily: "sans-serif" }}>
        {/* Kop */}
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
            <div style={{ display: "flex", width: 52, height: 52, borderRadius: 16, backgroundColor: C.green, alignItems: "center", justifyContent: "center" }}>
              <svg width="30" height="30" viewBox="0 0 24 24">
                <path d="M4 19c4-1 5-5 8-7s6-2 8-7" stroke="#fff" strokeWidth="2.6" fill="none" strokeLinecap="round" />
                <circle cx="4" cy="19" r="2" fill="#fff" />
                <circle cx="20" cy="5" r="2" fill="#fff" />
              </svg>
            </div>
            <div style={{ display: "flex", fontSize: 38, fontWeight: 700, letterSpacing: -1 }}>ViaVia</div>
          </div>
          <div style={{ display: "flex", padding: "10px 24px", borderRadius: 999, backgroundColor: C.greenSoft, color: C.greenCase, fontSize: 26, fontWeight: 600 }}>
            {clip(b.style, 24)}
          </div>
        </div>

        <div style={{ display: "flex", fontSize: 52, fontWeight: 700, marginTop: 40, letterSpacing: -1.2, lineHeight: 1.1 }}>{clip(b.title, 56)}</div>
        <div style={{ display: "flex", alignItems: "baseline", gap: 18, marginTop: 14 }}>
          <div style={{ display: "flex", fontSize: 44, fontWeight: 700, color: C.green }}>{clip(b.time, 16)}</div>
          <div style={{ display: "flex", fontSize: 32, color: C.muted }}>{clip(b.distance, 14)}</div>
          <div style={{ display: "flex", fontSize: 28, color: C.muted }}>· {clip(b.compare, 48)}</div>
        </div>

        {/* Kaartje */}
        <div style={{ display: "flex", marginTop: 34, borderRadius: 28, overflow: "hidden", backgroundColor: C.card, border: `2px solid ${C.line}` }}>
          <svg width={MAP_W} height={MAP_H} viewBox={`0 0 ${MAP_W} ${MAP_H}`}>
            <rect width={MAP_W} height={MAP_H} fill={C.mapBg} />
            <path d={`M0 ${MAP_H * 0.78} C ${MAP_W * 0.3} ${MAP_H * 0.68}, ${MAP_W * 0.55} ${MAP_H * 0.95}, ${MAP_W} ${MAP_H * 0.8} L ${MAP_W} ${MAP_H} L 0 ${MAP_H} Z`} fill={C.mapWater} opacity="0.7" />
            <circle cx={MAP_W * 0.2} cy={MAP_H * 0.25} r="110" fill={C.mapPark} opacity="0.8" />
            <circle cx={MAP_W * 0.78} cy={MAP_H * 0.3} r="80" fill={C.mapPark} opacity="0.7" />
            {fast.length > 1 && <path d={toPath(fast)} stroke={C.fast} strokeWidth="8" fill="none" strokeLinecap="round" strokeLinejoin="round" />}
            {via.length > 1 && <path d={toPath(via)} stroke={C.greenCase} strokeWidth="17" fill="none" strokeLinecap="round" strokeLinejoin="round" />}
            {via.length > 1 && <path d={toPath(via)} stroke={C.greenLine} strokeWidth="10" fill="none" strokeLinecap="round" strokeLinejoin="round" />}
            {pins.map((p, i) => {
              const [x, y] = px(p.at);
              return <circle key={i} cx={x} cy={y} r="17" fill={okColor(p.color)} stroke="#ffffff" strokeWidth="5" />;
            })}
            {start && <circle cx={start[0]} cy={start[1]} r="13" fill="#ffffff" stroke={C.ink} strokeWidth="7" />}
            {end && <circle cx={end[0]} cy={end[1]} r="17" fill={C.red} stroke="#ffffff" strokeWidth="5" />}
            {end && <circle cx={end[0]} cy={end[1]} r="6" fill="#ffffff" />}
          </svg>
        </div>

        {b.story ? (
          <div style={{ display: "flex", marginTop: 34, fontSize: 32, lineHeight: 1.38, color: C.ink }}>{clip(b.story, 230)}</div>
        ) : null}

        {chips.length > 0 && (
          <div style={{ display: "flex", flexWrap: "wrap", gap: 12, marginTop: 28 }}>
            {chips.map((c, i) => (
              <div
                key={c}
                style={{
                  display: "flex",
                  padding: "10px 22px",
                  borderRadius: 999,
                  backgroundColor: i === 0 ? C.greenSoft : C.card,
                  color: i === 0 ? C.greenCase : C.ink,
                  border: i === 0 ? "none" : `2px solid ${C.line}`,
                  fontSize: 25,
                  fontWeight: 500,
                }}
              >
                {c}
              </div>
            ))}
          </div>
        )}

        <div style={{ display: "flex", marginTop: "auto", fontSize: 26, color: C.muted }}>{clip(b.footer, 60)}</div>
      </div>
    ),
    { width: 1080, height: 1350 },
  );
}
