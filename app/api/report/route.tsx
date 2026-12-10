import { ImageResponse } from "next/og";

/**
 * GET /api/report?l=nl&t=1 u 12 min&d=84 km&p=62&n=5&s=Onderweg: …&c=view~De Horn|cafe~Aan de Dijk
 * Een deelbare afbeelding (1080×1350) van je rit. Alle data zit in de URL
 * (al opgemaakt door de app); er wordt niets opgeslagen.
 */

const TEXT = {
  nl: { title: "Ritoverzicht", driven: "Gereden", distance: "Afstand", scenic: "Water en groen", seen: "Onderweg", footer: "Gepland met ViaVia" },
  en: { title: "Trip summary", driven: "Driven", distance: "Distance", scenic: "Water and greenery", seen: "Along the way", footer: "Planned with ViaVia" },
} as const;

const COLOR: Record<string, string> = {
  custom: "#141614",
  view: "#c26a00",
  cafe: "#8a5a3b",
  restaurant: "#c2410c",
  ferry: "#1d5fd6",
  water: "#0a7bb8",
  nature: "#2f8a3e",
  sight: "#6d42c7",
  scenic: "#12795b",
  narrow: "#5b6b2f",
};

const clip = (s: string | null, n: number) => {
  const v = (s ?? "").trim();
  return v.length > n ? `${v.slice(0, n - 1)}…` : v;
};

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", flex: 1, padding: "26px 30px", borderRadius: 26, backgroundColor: "#ffffff", border: "2px solid #e0e3df" }}>
      <div style={{ display: "flex", fontSize: 25, color: "#6b706a" }}>{label}</div>
      <div style={{ display: "flex", fontSize: 50, fontWeight: 700, color: "#141614", marginTop: 6 }}>{value}</div>
    </div>
  );
}

export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const locale = q.get("l") === "en" ? "en" : "nl";
  const T = TEXT[locale];
  const time = clip(q.get("t"), 16) || "–";
  const dist = clip(q.get("d"), 14) || "–";
  const pct = Math.max(0, Math.min(100, Math.round(Number(q.get("p")) || 0)));
  const story = clip(q.get("s"), 200);
  const seen = (q.get("c") ?? "")
    .split("|")
    .filter(Boolean)
    .slice(0, 5)
    .map((x) => {
      const [kind, ...name] = x.split("~");
      return { kind, name: clip(name.join("~"), 40) };
    });

  return new ImageResponse(
    (
      <div style={{ width: 1080, height: 1350, display: "flex", flexDirection: "column", backgroundColor: "#f3f4f1", padding: "70px 64px 56px", fontFamily: "sans-serif", color: "#141614" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
          <div style={{ display: "flex", width: 52, height: 52, borderRadius: 16, backgroundColor: "#12795b", alignItems: "center", justifyContent: "center" }}>
            <svg width="30" height="30" viewBox="0 0 24 24">
              <path d="M4 19c4-1 5-5 8-7s6-2 8-7" stroke="#fff" strokeWidth="2.6" fill="none" strokeLinecap="round" />
              <circle cx="4" cy="19" r="2" fill="#fff" />
              <circle cx="20" cy="5" r="2" fill="#fff" />
            </svg>
          </div>
          <div style={{ display: "flex", fontSize: 38, fontWeight: 700, letterSpacing: -1 }}>ViaVia</div>
          <div style={{ display: "flex", fontSize: 30, color: "#6b706a", marginLeft: 8 }}>{T.title}</div>
        </div>

        <div style={{ display: "flex", gap: 18, marginTop: 56 }}>
          <Stat label={T.driven} value={time} />
          <Stat label={T.distance} value={dist} />
        </div>
        {pct >= 10 && (
          <div style={{ display: "flex", flexDirection: "column", marginTop: 18, padding: "26px 30px", borderRadius: 26, backgroundColor: "#e3f1ea" }}>
            <div style={{ display: "flex", fontSize: 25, color: "#0b5c44" }}>{T.scenic}</div>
            <div style={{ display: "flex", alignItems: "center", gap: 24, marginTop: 12 }}>
              <div style={{ display: "flex", fontSize: 50, fontWeight: 700, color: "#0b5c44" }}>{pct}%</div>
              <div style={{ display: "flex", flex: 1, height: 18, borderRadius: 9, backgroundColor: "#c4e2d3" }}>
                <div style={{ display: "flex", width: `${pct}%`, height: 18, borderRadius: 9, backgroundColor: "#12795b" }} />
              </div>
            </div>
          </div>
        )}

        {story ? <div style={{ display: "flex", fontSize: 34, lineHeight: 1.38, marginTop: 44 }}>{story}</div> : null}

        {seen.length > 0 && (
          <div style={{ display: "flex", flexDirection: "column", gap: 16, marginTop: 40 }}>
            <div style={{ display: "flex", fontSize: 25, color: "#6b706a", textTransform: "uppercase", letterSpacing: 2 }}>{T.seen}</div>
            {seen.map((s, i) => (
              <div key={`${s.name}-${i}`} style={{ display: "flex", alignItems: "center", gap: 20 }}>
                <div style={{ display: "flex", width: 26, height: 26, borderRadius: 13, backgroundColor: COLOR[s.kind] ?? "#12795b" }} />
                <div style={{ display: "flex", fontSize: 32, fontWeight: 600 }}>{s.name}</div>
              </div>
            ))}
          </div>
        )}

        <div style={{ display: "flex", marginTop: "auto", fontSize: 26, color: "#6b706a" }}>{T.footer}</div>
      </div>
    ),
    { width: 1080, height: 1350 },
  );
}
