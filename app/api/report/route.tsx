import { ImageResponse } from "next/og";

/**
 * GET /api/report?l=nl&u=metric&d=hardcore&t=2700&x=1500&m=48000&r=14&f=1&p=1&g=0&k=Parkeerplaats
 * Een deelbare afbeelding (1080×1350) van je rit. Alle data zit in de URL;
 * er wordt niets opgeslagen.
 */

const TEXT = {
  nl: {
    title: "Ritrapport",
    extra: "langer dan nodig",
    driven: "Gereden",
    roundabouts: "Rotondes",
    ferries: "Ponten",
    penalty: "Strafomweg gekregen",
    gaveUp: "Halverwege opgegeven",
    prank: "Eigen schuld",
    footer: "Navigatie, maar dan expres verkeerd.",
    level: { easy: "Easy", medium: "Medium", hard: "Hard", hardcore: "Hardcore" },
    hu: "u",
  },
  en: {
    title: "Trip report",
    extra: "longer than necessary",
    driven: "Driven",
    roundabouts: "Roundabouts",
    ferries: "Ferries",
    penalty: "Earned a penalty detour",
    gaveUp: "Gave up halfway",
    prank: "Your own fault",
    footer: "Navigation, deliberately wrong.",
    level: { easy: "Easy", medium: "Medium", hard: "Hard", hardcore: "Hardcore" },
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
  const level = (["easy", "medium", "hard", "hardcore"] as const).find((d) => d === q.get("d")) ?? "medium";
  const total = num(q.get("t"));
  const extra = Math.max(0, num(q.get("x")));
  const meters = num(q.get("m"));
  const roundabouts = Math.max(0, Math.round(num(q.get("r"))));
  const ferries = Math.max(0, Math.round(num(q.get("f"))));
  const penalty = q.get("p") === "1";
  const gaveUp = q.get("g") === "1";
  const prank = (q.get("k") ?? "").slice(0, 60);

  const stat = (label: string, value: string) => (
    <div style={{ display: "flex", flexDirection: "column", padding: "28px 32px", borderRadius: 32, background: "rgba(255,255,255,0.07)", flex: 1 }}>
      <div style={{ fontSize: 26, color: "#98a1ad", textTransform: "uppercase", letterSpacing: 2 }}>{label}</div>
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
          backgroundImage: "linear-gradient(165deg, #2a313c 0%, #161a21 70%)",
          color: "#ffffff",
          fontFamily: "sans-serif",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 20 }}>
            <svg width="72" height="72" viewBox="0 0 100 100">
              <path
                d="M22 80 C 8 60, 40 58, 30 40 C 20 22, 52 10, 56 32 C 60 54, 90 50, 70 70 C 56 84, 92 40, 78 22"
                stroke="#f2542d"
                strokeWidth="10"
                fill="none"
                strokeLinecap="round"
              />
              <circle cx="22" cy="80" r="8" fill="#ffffff" />
              <circle cx="78" cy="22" r="9" fill="#ffffff" />
            </svg>
            <div style={{ display: "flex", flexDirection: "column" }}>
              <div style={{ fontSize: 40, fontWeight: 700 }}>{locale === "nl" ? "De Slechtste Route" : "The Worst Route"}</div>
              <div style={{ fontSize: 28, color: "#98a1ad" }}>{T.title}</div>
            </div>
          </div>
          <div
            style={{
              display: "flex",
              padding: "12px 28px",
              borderRadius: 999,
              background: level === "hardcore" ? "#f2542d" : "rgba(255,255,255,0.12)",
              fontSize: 30,
              fontWeight: 700,
            }}
          >
            {T.level[level]}
          </div>
        </div>

        <div style={{ display: "flex", flexDirection: "column", marginTop: 110 }}>
          <div style={{ display: "flex", fontSize: 190, fontWeight: 800, lineHeight: 1, color: "#f2542d", letterSpacing: -6 }}>
            {`+${duration(extra, T.hu)}`}
          </div>
          <div style={{ fontSize: 48, color: "#c9cfd7", marginTop: 18 }}>{T.extra}</div>
        </div>

        <div style={{ display: "flex", gap: 24, marginTop: 90 }}>
          {stat(T.driven, `${duration(total, T.hu)}`)}
          {stat(locale === "nl" ? "Afstand" : "Distance", distance(meters, imperial, locale))}
        </div>
        <div style={{ display: "flex", gap: 24, marginTop: 24 }}>
          {stat(T.roundabouts, String(roundabouts))}
          {stat(T.ferries, String(ferries))}
        </div>

        <div style={{ display: "flex", flexWrap: "wrap", gap: 16, marginTop: 36 }}>
          {tags.map((tag) => (
            <div key={tag} style={{ display: "flex", padding: "14px 26px", borderRadius: 999, background: "rgba(242,84,45,0.18)", color: "#ffb39f", fontSize: 28 }}>
              {tag}
            </div>
          ))}
        </div>

        <div style={{ display: "flex", marginTop: "auto", fontSize: 30, color: "#6b7480" }}>{T.footer}</div>
      </div>
    ),
    { width: 1080, height: 1350, headers: { "Cache-Control": "public, max-age=86400" } },
  );
}
