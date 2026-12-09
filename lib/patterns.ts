/**
 * Patronen voor de kaartthema's, getekend op een canvas en als afbeelding aan
 * MapLibre gegeven (via het "styleimagemissing"-event).
 */

type Draw = (ctx: CanvasRenderingContext2D, s: number) => void;

function seeded(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* ===================================================================== Blokjes
 * Bouwsteen-wereld van bovenaf. Alles in "noppen-maat": één nop per 16 px
 * (op het scherm), zodat alle vlakken in hetzelfde raster lijken te liggen.
 * Kleuren volgen de klassieke heldere bouwsteen-tinten.
 */

/** Nop-afstand in CSS-pixels. Klein genoeg voor detail, groot genoeg om op de telefoon te zien. */
export const STUD = 16;

/** Bouwsteen-kleuren: vlak (top), zijkant (donkerder) en glans (lichter). */
export const BRICK = {
  green: { top: "#4b9f4a", side: "#357a34", shine: "#7fc77e" },
  lightGreen: { top: "#6cbc4b", side: "#4c9633", shine: "#a6e08a" },
  darkGreen: { top: "#237841", side: "#16562d", shine: "#4fa66a" },
  lime: { top: "#a5c832", side: "#7c9a1f", shine: "#d2ec72" },
  tan: { top: "#e4cd9e", side: "#c2a874", shine: "#f7ead0" },
  lightGrey: { top: "#a0a5a9", side: "#7d8286", shine: "#d3d7da" },
  darkGrey: { top: "#6c6e68", side: "#4f514c", shine: "#9a9c96" },
  blue: { top: "#0a5fc4", side: "#05438f", shine: "#5ea2ee" },
  white: { top: "#f4f4f4", side: "#cfd2d4", shine: "#ffffff" },
  red: { top: "#c91a09", side: "#8f1206", shine: "#f0604f" },
  yellow: { top: "#f2cd37", side: "#c9a417", shine: "#fff0a0" },
} as const;
export type BrickColor = keyof typeof BRICK;

/**
 * Eén nop van bovenaf: slagschaduw naar rechtsonder, een zijkant (hoogte), een
 * bovenvlak met zachte verloop-glans en een lichtrandje linksboven.
 */
function stud(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, c: { top: string; side: string; shine: string }) {
  // Slagschaduw: twee lagen voor een zachte rand.
  ctx.fillStyle = "rgba(0,0,0,0.16)";
  ctx.beginPath();
  ctx.arc(x + r * 0.28, y + r * 0.36, r * 1.08, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "rgba(0,0,0,0.14)";
  ctx.beginPath();
  ctx.arc(x + r * 0.16, y + r * 0.22, r, 0, Math.PI * 2);
  ctx.fill();
  // Zijkant van de nop (de cilinder).
  ctx.fillStyle = c.side;
  ctx.beginPath();
  ctx.arc(x, y + r * 0.16, r, 0, Math.PI * 2);
  ctx.fill();
  // Bovenvlak met glans linksboven.
  const g = ctx.createRadialGradient(x - r * 0.4, y - r * 0.45, r * 0.1, x, y, r);
  g.addColorStop(0, c.shine);
  g.addColorStop(0.55, c.top);
  g.addColorStop(1, c.top);
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, r * 0.9, 0, Math.PI * 2);
  ctx.fill();
  // Dun lichtrandje linksboven, donker randje rechtsonder.
  ctx.lineWidth = Math.max(0.6, r * 0.12);
  ctx.strokeStyle = "rgba(255,255,255,0.55)";
  ctx.beginPath();
  ctx.arc(x, y, r * 0.84, Math.PI * 0.95, Math.PI * 1.65);
  ctx.stroke();
  ctx.strokeStyle = "rgba(0,0,0,0.18)";
  ctx.beginPath();
  ctx.arc(x, y, r * 0.88, Math.PI * 0.05, Math.PI * 0.75);
  ctx.stroke();
}

/** Een grondplaat: effen kleur met een regelmatig raster noppen (naadloos herhaalbaar). */
function baseplate(color: BrickColor, extra?: (ctx: CanvasRenderingContext2D, s: number) => void): { size: number; draw: Draw } {
  return {
    size: STUD * 2,
    draw: (ctx, s) => {
      const c = BRICK[color];
      ctx.fillStyle = c.top;
      ctx.fillRect(0, 0, s, s);
      for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) stud(ctx, STUD * (i + 0.5), STUD * (j + 0.5), STUD * 0.3, c);
      extra?.(ctx, s);
    },
  };
}

/**
 * Bakstenen voor de blokjes (gebouwen). MapLibre legt hetzelfde patroon op dak en
 * gevels. Daarom: noppen (van bovenaf zie je vooral daken, en die horen noppen te
 * hebben) plus een lichte en donkere naad per laag, zodat de gevels als
 * gestapelde stenen lezen als je schuin kijkt (navigatie).
 */
function bricks(color: BrickColor): { size: number; draw: Draw } {
  return {
    size: STUD * 2,
    draw: (ctx, s) => {
      const c = BRICK[color];
      ctx.fillStyle = c.top;
      ctx.fillRect(0, 0, s, s);
      // Naden tussen de lagen: licht randje boven, donker randje onder.
      for (let row = 0; row < 2; row++) {
        const y = row * STUD;
        ctx.fillStyle = "rgba(255,255,255,0.25)";
        ctx.fillRect(0, y, s, 1);
        ctx.fillStyle = "rgba(0,0,0,0.22)";
        ctx.fillRect(0, y + STUD - 1.2, s, 1.2);
      }
      for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) stud(ctx, STUD * (i + 0.5), STUD * (j + 0.5), STUD * 0.3, c);
    },
  };
}

/** Bos: donkergroene plaat met ronde boomkruinen (2×2 ronde stenen) in verspringend raster. */
function trees(): { size: number; draw: Draw } {
  return {
    size: STUD * 2,
    draw: (ctx, s) => {
      const base = BRICK.darkGreen;
      ctx.fillStyle = base.side;
      ctx.fillRect(0, 0, s, s);
      const crown = { top: "#2e8f4a", side: "#1a5e30", shine: "#6cc488" };
      // Vier kruinen: midden + de hoeken (die samen naadloos een verspringend raster maken).
      const pts: [number, number][] = [[s / 2, s / 2], [0, 0], [s, 0], [0, s], [s, s]];
      for (const [x, y] of pts) {
        stud(ctx, x, y, STUD * 0.62, crown);
        // Kleine nop bovenop de kruin.
        stud(ctx, x, y, STUD * 0.2, crown);
      }
    },
  };
}

const PATTERNS: Record<string, { size: number; draw: Draw }> = {
  /* --- Blokjes: grondplaten met noppen --- */
  "brick-plate-green": baseplate("green"),
  "brick-plate-lightgreen": baseplate("lightGreen"),
  "brick-plate-lime": baseplate("lime"),
  "brick-plate-tan": baseplate("tan"),
  "brick-plate-grey": baseplate("lightGrey"),
  "brick-plate-white": baseplate("white"),
  // Water: blauw met noppen en een schuine glansstreep (glanzend plastic).
  "brick-plate-blue": baseplate("blue", (ctx, s) => {
    const g = ctx.createLinearGradient(0, s, s, 0);
    g.addColorStop(0, "rgba(255,255,255,0)");
    g.addColorStop(0.45, "rgba(255,255,255,0)");
    g.addColorStop(0.5, "rgba(255,255,255,0.10)");
    g.addColorStop(0.55, "rgba(255,255,255,0)");
    g.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, s, s);
  }),
  "brick-trees": trees(),
  /* --- Blokjes: bakstenen voor gebouwen --- */
  "brick-wall-red": bricks("red"),
  "brick-wall-yellow": bricks("yellow"),
  "brick-wall-blue": bricks("blue"),
  "brick-wall-white": bricks("white"),
  "brick-wall-green": bricks("darkGreen"),
  "candy-sprinkles": {
    size: 96,
    draw: (ctx, s) => {
      ctx.fillStyle = "#ffe4ef";
      ctx.fillRect(0, 0, s, s);
      const rnd = seeded(7);
      const colors = ["#ff6fae", "#7fd8ff", "#ffd84d", "#8ff0b5", "#c49bff", "#ffffff"];
      ctx.lineCap = "round";
      for (let i = 0; i < 26; i++) {
        const x = rnd() * s;
        const y = rnd() * s;
        const a = rnd() * Math.PI;
        const l = 4 + rnd() * 4;
        ctx.strokeStyle = colors[i % colors.length];
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.moveTo(x - Math.cos(a) * l, y - Math.sin(a) * l);
        ctx.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l);
        ctx.stroke();
      }
    },
  },
  "space-stars": {
    size: 160,
    draw: (ctx, s) => {
      ctx.fillStyle = "#060a1c";
      ctx.fillRect(0, 0, s, s);
      const rnd = seeded(42);
      for (let i = 0; i < 70; i++) {
        const big = rnd() > 0.93;
        ctx.globalAlpha = 0.25 + rnd() * 0.75;
        ctx.fillStyle = rnd() > 0.8 ? "#9fc4ff" : rnd() > 0.9 ? "#ffd2f4" : "#ffffff";
        ctx.beginPath();
        ctx.arc(rnd() * s, rnd() * s, big ? 1.6 : 0.5 + rnd() * 0.7, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    },
  },
  "zombie-grime": {
    size: 128,
    draw: (ctx, s) => {
      ctx.fillStyle = "#262a22";
      ctx.fillRect(0, 0, s, s);
      const rnd = seeded(13);
      for (let i = 0; i < 260; i++) {
        ctx.fillStyle = rnd() > 0.5 ? "rgba(0,0,0,0.18)" : "rgba(120,140,90,0.10)";
        const r = 0.5 + rnd() * 2.2;
        ctx.fillRect(rnd() * s, rnd() * s, r, r);
      }
      // Een paar scheuren.
      ctx.strokeStyle = "rgba(0,0,0,0.35)";
      ctx.lineWidth = 1;
      for (let c = 0; c < 3; c++) {
        let x = rnd() * s;
        let y = rnd() * s;
        ctx.beginPath();
        ctx.moveTo(x, y);
        for (let k = 0; k < 6; k++) {
          x += (rnd() - 0.5) * 18;
          y += (rnd() - 0.5) * 18;
          ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
    },
  },
};

export function hasPattern(id: string) {
  return id in PATTERNS;
}

/**
 * Alle patroonnamen die een stijl gebruikt (ook binnen expressies zoals "match").
 * Nodig omdat MapLibre een achtergrondpatroon niet via "styleimagemissing" opvraagt:
 * die moeten we vooraf toevoegen.
 */
export function patternsInStyle(layers: { paint?: unknown }[]): string[] {
  const out = new Set<string>();
  const walk = (v: unknown) => {
    if (typeof v === "string") {
      if (hasPattern(v)) out.add(v);
    } else if (Array.isArray(v)) v.forEach(walk);
  };
  for (const l of layers) {
    const paint = (l.paint ?? {}) as Record<string, unknown>;
    for (const [k, v] of Object.entries(paint)) if (k.endsWith("-pattern")) walk(v);
  }
  return [...out];
}

/** Tekent een patroon op 2× resolutie voor scherpe weergave. */
export function renderPattern(id: string): { width: number; height: number; data: Uint8Array } | null {
  const def = PATTERNS[id];
  if (!def || typeof document === "undefined") return null;
  const ratio = 2;
  const px = def.size * ratio;
  const canvas = document.createElement("canvas");
  canvas.width = px;
  canvas.height = px;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.scale(ratio, ratio);
  def.draw(ctx, def.size);
  const img = ctx.getImageData(0, 0, px, px);
  return { width: px, height: px, data: new Uint8Array(img.data.buffer) };
}
