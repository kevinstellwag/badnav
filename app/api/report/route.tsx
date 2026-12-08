import { ImageResponse } from "next/og";

/**
 * GET /api/report?l=nl&u=metric&d=hardcore&t=2700&x=1500&m=48000&r=14&f=1&p=1&g=0&k=Parkeerplaats
 * Een deelbare afbeelding (1080×1350) van je rit. Alle data zit in de URL;
 * er wordt niets opgeslagen.
 */

const TEXT = {
  nl: {
    title: "Ritrapport",
    extra: "langer dan de normale route",
    driven: "Gereden",
    roundabouts: "Rotondes",
    ferries: "Ponten",
    penalty: "Verrassing: strafomweg",
    gaveUp: "Halverwege de snelle genomen",
    prank: "Eigen schuld",
    footer: "ViaVia · de leukere weg",
    level: { normal: "Gewoon snel", easy: "Easy", medium: "Medium", hard: "Hard", hardcore: "Hardcore" },
    hu: "u",
  },
  en: {
    title: "Trip report",
    extra: "longer than the regular route",
    driven: "Driven",
    roundabouts: "Roundabouts",
    ferries: "Ferries",
    penalty: "Earned a penalty detour",
    gaveUp: "Switched to fast halfway",
    prank: "Your own fault",
    footer: "ViaVia · the more interesting way",
    level: { normal: "Just fast", easy: "Easy", medium: "Medium", hard: "Hard", hardcore: "Hardcore" },
    hu: "h",
  },
} as const;

function num(v: string | null, fallback = 0) {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function duration(sec: number, hu: string) {
  const min = Math.max(0, Math.round(sec / 60));
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m ? `${h} ${hu} ${m} min` : `${h} ${hu}`;
}

function distance(m: number, imperial: boolean, locale: "nl" | "en") {
  const v = imperial ? m / 1609.344 : m / 1000;
  const s = v.toLocaleString(locale === "nl" ? "nl-NL" : "en-US", { maximumFractionDigits: v < 100 ? 1 : 0 });
  return `${s} ${imperial ? "mi" : "km"}`;
}

export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const locale = q.get("l") === "en" ? "en" : "nl";
  const T = TEXT[locale];
  const imperial = q.get("u") === "imperial";
  const level = (["normal", "easy", "medium", "hard", "hardcore"] as const).find((d) => d === q.get("d")) ?? "medium";
  const total = num(q.get("t"));
  const extra = Math.max(0, num(q.get("x")));
  const meters = num(q.get("m"));
  const roundabouts = Math.max(0, Math.round(num(q.get("r"))));
  const ferries = Math.max(0, Math.round(num(q.get("f"))));
  const penalty = q.get("p") === "1";
  const gaveUp = q.get("g") === "1";
  const prank = (q.get("k") ?? "").slice(0, 60);
  // Door de app al vertaald: "1 pont|2 uitzichten", "5 ontdekkingen", "Langer dan normaal".
  const chips = (q.get("c") ?? "").split("|").filter(Boolean).slice(0, 6).map((c) => c.slice(0, 40));
  const hero = (q.get("hh") ?? "").slice(0, 40);
  const story = (q.get("s") ?? "").slice(0, 160);
  const extraLabel = (q.get("hs") ?? "").slice(0, 40) || T.extra;

  const stat = (label: string, value: string) => (
    <div style={{ display: "flex", flexDirection: "column", padding: "28px 32px", borderRadius: 32, background: "rgba(255,255,255,0.07)", flex: 1 }}>
      <div style={{ fontSize: 26, color: "#9e9685", textTransform: "uppercase", letterSpacing: 2 }}>{label}</div>
      <div style={{ fontSize: 56, fontWeight: 700, color: "#ffffff", marginTop: 6 }}>{value}</div>
    </div>
  );

  const tags = [penalty && T.penalty, gaveUp && T.gaveUp, prank && `${T.prank}: ${prank}`].filter(Boolean) as string[];

  return new ImageResponse(
    (
      <div
        style={{
          width: 1080,
          height: 1350,
          display: "flex",
          flexDirection: "column",
          padding: 80,
          backgroundColor: "#181714",
          color: "#ffffff",
          fontFamily: "sans-serif",
        }}
      >
        <div style={{ display: "flex", height: 18, margin: "-80px -80px 62px", backgroundImage: "repeating-linear-gradient(135deg, #ffc800 0 36px, #181714 36px 72px)" }} />
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 20 }}>
            <svg width="72" height="72" viewBox="0 0 100 100">
              <rect x="2" y="2" width="96" height="96" rx="20" fill="#ffc800" />
              <path
                d="M28 84 C 14 66, 44 62, 34 46 C 24 30, 52 22, 60 38 C 66 50, 80 46, 72 30"
                stroke="#181714"
                strokeWidth="9"
                fill="none"
                strokeLinecap="round"
              />
              <path d="M60 24 L80 18 L76 39 Z" fill="#181714" />
            </svg>
            <div style={{ display: "flex", flexDirection: "column" }}>
              <div style={{ fontSize: 40, fontWeight: 700 }}>ViaVia</div>
              <div style={{ fontSize: 28, color: "#9e9685" }}>{T.title}</div>
            </div>
          </div>
          <div
            style={{
              display: "flex",
              padding: "12px 28px",
              borderRadius: 999,
              background: level === "hardcore" ? "#ffc800" : "rgba(255,255,255,0.12)",
              color: level === "hardcore" ? "#181714" : "#ffffff",
              fontSize: 30,
              fontWeight: 700,
            }}
          >
            {T.level[level]}
          </div>
        </div>

        <div style={{ display: "flex", flexDirection: "column", marginTop: 90 }}>
          <div style={{ display: "flex", fontSize: hero ? 120 : 170, fontWeight: 800, lineHeight: 1, color: "#ffc800", letterSpacing: -4 }}>
            {hero || `+${duration(extra, T.hu)}`}
          </div>
          <div style={{ display: "flex", fontSize: 40, color: "#cbc2b2", marginTop: 18 }}>
            {hero ? `${extraLabel}: +${duration(extra, T.hu)}` : T.extra}
          </div>
        </div>

        {story ? <div style={{ display: "flex", fontSize: 34, lineHeight: 1.3, color: "#ffffff", marginTop: 36 }}>{story}</div> : null}

        {chips.length > 0 && (
          <div style={{ display: "flex", flexWrap: "wrap", gap: 14, marginTop: 40 }}>
            {chips.map((c) => (
              <div key={c} style={{ display: "flex", padding: "14px 26px", borderRadius: 999, backgroundColor: "#ffc800", color: "#181714", fontSize: 30, fontWeight: 700 }}>
                {c}
              </div>
            ))}
          </div>
        )}

        <div style={{ display: "flex", gap: 24, marginTop: 50 }}>
          {stat(T.driven, `${duration(total, T.hu)}`)}
          {stat(locale === "nl" ? "Afstand" : "Distance", distance(meters, imperial, locale))}
        </div>
        <div style={{ display: "flex", gap: 24, marginTop: 24 }}>
          {stat(T.roundabouts, String(roundabouts))}
          {stat(T.ferries, String(ferries))}
        </div>

        <div style={{ display: "flex", flexWrap: "wrap", gap: 16, marginTop: 36 }}>
          {tags.map((tag) => (
            <div key={tag} style={{ display: "flex", padding: "14px 26px", borderRadius: 999, background: "rgba(255,200,0,0.16)", color: "#ffd84d", fontSize: 28 }}>
              {tag}
            </div>
          ))}
        </div>

        <div style={{ display: "flex", marginTop: "auto", fontSize: 30, color: "#746d60" }}>{T.footer}</div>
      </div>
    ),
    { width: 1080, height: 1350, headers: { "Cache-Control": "public, max-age=86400" } },
  );
}
