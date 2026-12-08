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

/** Lego-nop: cirkel met lichte rand boven en schaduw onder. */
function stud(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, base: string, light: string, dark: string) {
  ctx.fillStyle = dark;
  ctx.beginPath();
  ctx.arc(x + r * 0.12, y + r * 0.16, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = base;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = light;
  ctx.lineWidth = r * 0.22;
  ctx.beginPath();
  ctx.arc(x, y, r * 0.72, Math.PI * 1.05, Math.PI * 1.7);
  ctx.stroke();
}

const PATTERNS: Record<string, { size: number; draw: Draw }> = {
  "lego-green": {
    size: 32,
    draw: (ctx, s) => {
      ctx.fillStyle = "#2e8b39";
      ctx.fillRect(0, 0, s, s);
      stud(ctx, s / 2, s / 2, s * 0.3, "#35994a", "#5cc06d", "#1f6b29");
    },
  },
  "lego-blue": {
    size: 32,
    draw: (ctx, s) => {
      ctx.fillStyle = "#0057a8";
      ctx.fillRect(0, 0, s, s);
      stud(ctx, s / 2, s / 2, s * 0.3, "#0a63bb", "#4b95dc", "#00437f");
    },
  },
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
