import { ImageResponse } from "next/og";
import { loadShared } from "./load";

export const size = { width: 1200, height: 630 };
export const contentType = "image/png";
export const alt = "Route in ViaVia";

type Pt = [number, number];
const MW = 560;
const MH = 630;
const PAD = 56;
const ok = (p: unknown): p is Pt => Array.isArray(p) && p.length === 2 && p.every((v) => typeof v === "number" && v >= -0.2 && v <= 1.2);
const clip = (s: unknown, n: number) => {
  const v = String(s ?? "");
  return v.length > n ? `${v.slice(0, n - 1)}…` : v;
};

/** Voorvertoning (WhatsApp, iMessage, …): het routelijntje links, de samenvatting rechts. */
export default async function Image({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const r = await loadShared(code);
  const card = r?.card;
  // Lijnen staan genormaliseerd op 968 × 520; hier passend in het vak links.
  const scale = Math.min((MW - 2 * PAD) / 968, (MH - 2 * PAD) / 520);
  const ox = (MW - 968 * scale) / 2;
  const oy = (MH - 520 * scale) / 2;
  const px = ([x, y]: Pt): Pt => [ox + x * 968 * scale, oy + y * 520 * scale];
  const path = (pts: Pt[]) => pts.filter(ok).map((p, i) => `${i ? "L" : "M"}${px(p)[0].toFixed(1)} ${px(p)[1].toFixed(1)}`).join(" ");
  const via = card?.lines?.via ?? [];
  const fast = card?.lines?.fast ?? [];
  const start = card && ok(card.start) ? px(card.start) : null;
  const end = card && ok(card.end) ? px(card.end) : null;

  return new ImageResponse(
    (
      <div style={{ width: 1200, height: 630, display: "flex", backgroundColor: "#f3f4f1", fontFamily: "sans-serif", color: "#141614" }}>
        <div style={{ display: "flex", width: MW, height: MH, backgroundColor: "#e8ede6" }}>
          <svg width={MW} height={MH} viewBox={`0 0 ${MW} ${MH}`}>
            <path d={`M0 ${MH * 0.8} C ${MW * 0.3} ${MH * 0.7}, ${MW * 0.6} ${MH * 0.95}, ${MW} ${MH * 0.82} L ${MW} ${MH} L 0 ${MH} Z`} fill="#cfe6f1" />
            <circle cx={MW * 0.22} cy={MH * 0.26} r="120" fill="#d6e9cf" />
            <circle cx={MW * 0.8} cy={MH * 0.35} r="90" fill="#d6e9cf" />
            {fast.length > 1 && <path d={path(fast)} stroke="#a9b2b8" strokeWidth="7" fill="none" strokeLinecap="round" strokeLinejoin="round" />}
            {via.length > 1 && <path d={path(via)} stroke="#0b5c44" strokeWidth="15" fill="none" strokeLinecap="round" strokeLinejoin="round" />}
            {via.length > 1 && <path d={path(via)} stroke="#139168" strokeWidth="9" fill="none" strokeLinecap="round" strokeLinejoin="round" />}
            {(card?.pins ?? []).filter((p) => ok(p.at)).map((p, i) => {
              const [x, y] = px(p.at);
              return <circle key={i} cx={x} cy={y} r="14" fill={/^#[0-9a-f]{6}$/i.test(p.color) ? p.color : "#12795b"} stroke="#fff" strokeWidth="4" />;
            })}
            {start && <circle cx={start[0]} cy={start[1]} r="11" fill="#fff" stroke="#141614" strokeWidth="6" />}
            {end && <circle cx={end[0]} cy={end[1]} r="14" fill="#d93025" stroke="#fff" strokeWidth="4" />}
          </svg>
        </div>
        <div style={{ display: "flex", flexDirection: "column", flex: 1, padding: "56px 56px 48px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
            <div style={{ display: "flex", width: 48, height: 48, borderRadius: 14, backgroundColor: "#12795b", alignItems: "center", justifyContent: "center" }}>
              <svg width="28" height="28" viewBox="0 0 24 24">
                <path d="M4 19c4-1 5-5 8-7s6-2 8-7" stroke="#fff" strokeWidth="2.6" fill="none" strokeLinecap="round" />
                <circle cx="4" cy="19" r="2" fill="#fff" />
                <circle cx="20" cy="5" r="2" fill="#fff" />
              </svg>
            </div>
            <div style={{ display: "flex", fontSize: 34, fontWeight: 700 }}>ViaVia</div>
          </div>
          <div style={{ display: "flex", fontSize: 46, fontWeight: 700, marginTop: 44, lineHeight: 1.12, letterSpacing: -1 }}>{clip(card?.title ?? r?.title ?? "Route", 60)}</div>
          {card && (
            <div style={{ display: "flex", alignItems: "baseline", gap: 16, marginTop: 18 }}>
              <div style={{ display: "flex", fontSize: 40, fontWeight: 700, color: "#12795b" }}>{clip(card.time, 16)}</div>
              <div style={{ display: "flex", fontSize: 30, color: "#6b706a" }}>{clip(card.distance, 14)}</div>
            </div>
          )}
          {card?.story && <div style={{ display: "flex", fontSize: 26, lineHeight: 1.38, marginTop: 22, color: "#2b2f2b" }}>{clip(card.story, 150)}</div>}
          <div style={{ display: "flex", marginTop: "auto", alignSelf: "flex-start", padding: "14px 28px", borderRadius: 999, backgroundColor: "#12795b", color: "#fff", fontSize: 28, fontWeight: 600 }}>
            Open in ViaVia →
          </div>
        </div>
      </div>
    ),
    size,
  );
}
