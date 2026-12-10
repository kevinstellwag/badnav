/**
 * Patronen en iconen voor de kaartthema's, getekend op een canvas en als
 * afbeelding aan MapLibre gegeven (vooraf bij het laden van de stijl, en als
 * vangnet via het "styleimagemissing"-event).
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
 * Bouwsteen-wereld van bovenaf, naar het voorbeeld van een bouwplaat-diorama.
 * Alles in "noppen-maat": één nop per 16 px (op het scherm), zodat alle vlakken
 * in hetzelfde raster lijken te liggen. Kleuren volgen de klassieke bouwsteen-tinten.
 *
 * Alle afbeeldingen zijn klein (32–64 px, op 2× resolutie) en worden één keer
 * getekend; daarna hergebruikt de grafische chip ze. Dat houdt het snel op de telefoon.
 */

/** Nop-afstand in CSS-pixels. */
export const STUD = 12;

/** Bouwsteen-kleuren: vlak (top), zijkant (donkerder) en glans (lichter). */
export const BRICK = {
  green: { top: "#4a9c45", side: "#3b8338", shine: "#76bf6f" },
  lightGreen: { top: "#62b34f", side: "#4f9a3f", shine: "#93d47f" },
  darkGreen: { top: "#237841", side: "#195d32", shine: "#4f9f69" },
  lime: { top: "#a5c832", side: "#8aa926", shine: "#cfe874" },
  tan: { top: "#e4cd9e", side: "#cdb382", shine: "#f6e9cd" },
  lightGrey: { top: "#a0a5a9", side: "#8a8f93", shine: "#c9cdd0" },
  midGrey: { top: "#8d9296", side: "#777c80", shine: "#b5b9bc" },
  darkGrey: { top: "#6c6e68", side: "#585a55", shine: "#94968f" },
  blue: { top: "#1e6fd1", side: "#155aad", shine: "#6aa6ec" },
  white: { top: "#f2f3f2", side: "#d6d9da", shine: "#ffffff" },
  red: { top: "#c91a09", side: "#a01507", shine: "#ee5a49" },
  yellow: { top: "#f2cd37", side: "#d8b225", shine: "#fff0a0" },
  orange: { top: "#fe8a18", side: "#d9700c", shine: "#ffbb6e" },
  trackRed: { top: "#b8452f", side: "#9a3825", shine: "#df7a63" },
} as const;
export type BrickColor = keyof typeof BRICK;
type Tone = { top: string; side: string; shine: string };

/**
 * Eén nop van bovenaf, zoals op een echte bouwplaat: dezelfde kleur als de plaat,
 * zichtbaar door een zachte schaduw rechtsonder en een glansrand linksboven.
 * Bewust subtiel: te harde noppen ogen goedkoop.
 */
function stud(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, c: Tone, strength = 1) {
  // Zachte slagschaduw naar rechtsonder.
  ctx.fillStyle = `rgba(0,0,0,${0.12 * strength})`;
  ctx.beginPath();
  ctx.arc(x + r * 0.22, y + r * 0.3, r * 1.02, 0, Math.PI * 2);
  ctx.fill();
  // Zijkant van de nop (cilinder), net iets donkerder dan de plaat.
  ctx.fillStyle = c.side;
  ctx.beginPath();
  ctx.arc(x, y + r * 0.12, r, 0, Math.PI * 2);
  ctx.fill();
  // Bovenvlak: vlakke kleur met een zachte glans linksboven.
  const g = ctx.createRadialGradient(x - r * 0.45, y - r * 0.5, 0, x - r * 0.1, y - r * 0.1, r * 1.05);
  g.addColorStop(0, c.shine);
  g.addColorStop(0.5, c.top);
  g.addColorStop(1, c.top);
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, r * 0.92, 0, Math.PI * 2);
  ctx.fill();
  // Glansrandje linksboven.
  ctx.lineWidth = Math.max(0.5, r * 0.1);
  ctx.strokeStyle = `rgba(255,255,255,${0.45 * strength})`;
  ctx.beginPath();
  ctx.arc(x, y, r * 0.86, Math.PI * 1.0, Math.PI * 1.6);
  ctx.stroke();
}

type Def = { size: number; draw: Draw };

/** Een grondplaat: effen kleur met een regelmatig raster noppen (naadloos herhaalbaar). */
function baseplate(color: BrickColor, extra?: (ctx: CanvasRenderingContext2D, s: number) => void, strength = 1): Def {
  return {
    size: STUD * 2,
    draw: (ctx, s) => {
      const c = BRICK[color];
      ctx.fillStyle = c.top;
      ctx.fillRect(0, 0, s, s);
      for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) stud(ctx, STUD * (i + 0.5), STUD * (j + 0.5), STUD * 0.3, c, strength);
      extra?.(ctx, s);
    },
  };
}

/**
 * Muur van een huisje: gestapelde stenen (naad per laag) met raampjes van
 * doorzichtig blauw in een wit kozijn. Alleen te zien als je schuin kijkt.
 */
function wall(color: BrickColor): Def {
  return {
    size: STUD * 2,
    draw: (ctx, s) => {
      const c = BRICK[color];
      ctx.fillStyle = c.top;
      ctx.fillRect(0, 0, s, s);
      // Naden tussen de lagen.
      for (let y = 0; y < s; y += STUD) {
        ctx.fillStyle = "rgba(255,255,255,0.3)";
        ctx.fillRect(0, y, s, 0.8);
        ctx.fillStyle = "rgba(0,0,0,0.13)";
        ctx.fillRect(0, y + STUD - 1, s, 1);
      }
      // Raam: kozijn, glas met verloop en een glansstreepje.
      // Raam in verhouding tot de tegel (2×2 noppen).
      const wx = s * 0.28, wy = s * 0.19, ww = s * 0.44, wh = s * 0.38;
      ctx.fillStyle = color === "white" ? "#c9ced2" : "#ffffff";
      ctx.fillRect(wx - 1.5, wy - 1.5, ww + 3, wh + 3);
      const g = ctx.createLinearGradient(wx, wy, wx + ww, wy + wh);
      g.addColorStop(0, "#9fd0f2");
      g.addColorStop(1, "#3f86c9");
      ctx.fillStyle = g;
      ctx.fillRect(wx, wy, ww, wh);
      ctx.fillStyle = "rgba(255,255,255,0.55)";
      ctx.fillRect(wx + ww * 0.14, wy + wh * 0.12, ww * 0.2, wh * 0.76);
      ctx.fillStyle = "rgba(0,0,0,0.15)";
      ctx.fillRect(wx + ww / 2 - 0.5, wy, 1, wh);
    },
  };
}

/** Bos: donkergroene plaat met ronde boomkruinen (2×2 ronde stenen) in verspringend raster. */
function trees(): Def {
  return {
    size: STUD * 2,
    draw: (ctx, s) => {
      ctx.fillStyle = BRICK.darkGreen.side;
      ctx.fillRect(0, 0, s, s);
      const crown: Tone = { top: "#2c8a45", side: "#1d6233", shine: "#62b87c" };
      const pts: [number, number][] = [[s / 2, s / 2], [0, 0], [s, 0], [0, s], [s, s]];
      for (const [x, y] of pts) {
        stud(ctx, x, y, STUD * 0.62, crown);
        stud(ctx, x, y, STUD * 0.2, crown);
      }
    },
  };
}

/**
 * Losse boom (icoon) voor langs parken en straten: een ronde kruin van bovenaf
 * met vier noppen erop. Geen schuine schaduw in het icoon, zodat hij er bij elke
 * draaiing van de kaart goed uitziet; de schaduw is rondom.
 */
function treeIcon(): Def {
  return {
    size: 28,
    draw: (ctx, s) => {
      const c = s / 2;
      const crown: Tone = { top: "#2f9148", side: "#1f6a35", shine: "#6fc487" };
      // Schaduw rondom op de grond.
      const sh = ctx.createRadialGradient(c, c + 1.5, 6, c, c + 1.5, 13.5);
      sh.addColorStop(0, "rgba(0,0,0,0.35)");
      sh.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = sh;
      ctx.fillRect(0, 0, s, s);
      // Kruin als ronde 2×2-steen.
      ctx.fillStyle = crown.side;
      ctx.beginPath();
      ctx.arc(c, c + 1, 10, 0, Math.PI * 2);
      ctx.fill();
      const g = ctx.createRadialGradient(c - 3.5, c - 4, 1, c, c, 10);
      g.addColorStop(0, crown.shine);
      g.addColorStop(0.6, crown.top);
      g.addColorStop(1, crown.top);
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(c, c, 9.4, 0, Math.PI * 2);
      ctx.fill();
      for (const [dx, dy] of [[-3.6, -3.6], [3.6, -3.6], [-3.6, 3.6], [3.6, 3.6]]) stud(ctx, c + dx, c + dy, 2.5, crown, 0.8);
    },
  };
}

/* ================================================================= Avondstad
 * Texturen voor de rij-weergave in de stijl van een klassieke 3D-stadsgame bij
 * zonsondergang: korrelige grond, olijfgroen gras, asfalt en gevels van stucwerk
 * met ramen. Allemaal met zacht "ruis" (vlekjes), zodat vlakken niet plastic ogen.
 */

/** Nacht: alles donkerder en blauwer (vermenigvuldigen met een nachtblauw). */
function darken(ctx: CanvasRenderingContext2D, s: number, tint = "#39426a") {
  ctx.save();
  ctx.globalCompositeOperation = "multiply";
  ctx.fillStyle = tint;
  ctx.fillRect(0, 0, s, s);
  ctx.restore();
}

/** Vlakke kleur met fijne vlekjes (licht en donker), naadloos herhaalbaar. */
function grain(base: string, seed: number, amount: number, size = 64, dark = 0.12, light = 0.08): Def {
  return {
    size,
    draw: (ctx, s) => {
      ctx.fillStyle = base;
      ctx.fillRect(0, 0, s, s);
      const rnd = seeded(seed);
      for (let i = 0; i < amount; i++) {
        const r = 0.4 + rnd() * 1.4;
        ctx.fillStyle = rnd() > 0.5 ? `rgba(0,0,0,${dark * rnd()})` : `rgba(255,255,255,${light * rnd()})`;
        ctx.fillRect(rnd() * s, rnd() * s, r, r);
      }
      // Een paar grotere, zachte vlekken voor variatie.
      for (let i = 0; i < 6; i++) {
        const x = rnd() * s, y = rnd() * s, r = 6 + rnd() * 12;
        const g = ctx.createRadialGradient(x, y, 0, x, y, r);
        g.addColorStop(0, rnd() > 0.5 ? "rgba(0,0,0,0.06)" : "rgba(255,240,200,0.06)");
        g.addColorStop(1, "rgba(0,0,0,0)");
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, s, s);
      }
    },
  };
}

/**
 * Asfalt voor een lijn-patroon: de hoogte van de afbeelding loopt dwars over de weg,
 * de breedte langs de weg. Donkere bandensporen in beide rijstroken, wat lichtere
 * gerepareerde vlakken en fijne scheurtjes.
 */
function asphalt(): Def {
  return {
    size: 128,
    draw: (ctx, s) => {
      grain("#4c4945", 17, 2600, 128, 0.22, 0.07).draw(ctx, s);
      const rnd = seeded(61);
      // Bandensporen: twee per rijstrook, zacht donker.
      for (const y of [0.17, 0.33, 0.67, 0.83]) {
        const g = ctx.createLinearGradient(0, (y - 0.06) * s, 0, (y + 0.06) * s);
        g.addColorStop(0, "rgba(0,0,0,0)");
        g.addColorStop(0.5, "rgba(15,12,10,0.22)");
        g.addColorStop(1, "rgba(0,0,0,0)");
        ctx.fillStyle = g;
        ctx.fillRect(0, (y - 0.06) * s, s, 0.12 * s);
      }
      // Gerepareerde vlakken (iets donkerder, strakke randen).
      for (let i = 0; i < 2; i++) {
        ctx.fillStyle = "rgba(25,22,20,0.22)";
        ctx.fillRect(rnd() * s * 0.8, rnd() * s * 0.8, 18 + rnd() * 26, 10 + rnd() * 16);
      }
      // Scheurtjes.
      ctx.strokeStyle = "rgba(15,12,10,0.4)";
      ctx.lineWidth = 0.8;
      for (let c = 0; c < 4; c++) {
        let x = rnd() * s, y = rnd() * s;
        ctx.beginPath();
        ctx.moveTo(x, y);
        for (let k = 0; k < 5; k++) {
          x += (rnd() - 0.5) * 14;
          y += (rnd() - 0.5) * 8;
          ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
    },
  };
}

/** Stoep voor een lijn-patroon: betontegels met voegen dwars op de weg en een lichte rand aan de buitenkant. */
function sidewalk(): Def {
  return {
    size: 128,
    draw: (ctx, s) => {
      grain("#b7ab90", 19, 1800, 128, 0.12, 0.08).draw(ctx, s);
      // Tegelvoegen dwars op de weg, om de 32 px.
      ctx.fillStyle = "rgba(70,60,45,0.35)";
      for (let x = 0; x < s; x += 32) ctx.fillRect(x, 0, 1.2, s);
      // Wat vlekken en verkleuring per tegel.
      const rnd = seeded(71);
      for (let x = 0; x < s; x += 32) {
        ctx.fillStyle = `rgba(${rnd() > 0.5 ? "0,0,0" : "255,240,210"},${0.03 + rnd() * 0.05})`;
        ctx.fillRect(x + 1, 0, 31, s);
      }
      // Stoeprand: lichte bovenkant aan beide buitenranden.
      ctx.fillStyle = "rgba(235,228,210,0.8)";
      ctx.fillRect(0, 0, s, 4);
      ctx.fillRect(0, s - 4, s, 4);
    },
  };
}

/** Gras met plukjes (korte streepjes in licht en donker groen) en een paar droge plekken. */
function grass(base: string, seed: number): Def {
  return {
    size: 128,
    draw: (ctx, s) => {
      grain(base, seed, 1400, 128, 0.16, 0.07).draw(ctx, s);
      const rnd = seeded(seed + 1);
      for (let i = 0; i < 6; i++) {
        const x = rnd() * s, y = rnd() * s, r = 8 + rnd() * 16;
        const g = ctx.createRadialGradient(x, y, 0, x, y, r);
        g.addColorStop(0, "rgba(170,150,90,0.35)");
        g.addColorStop(1, "rgba(170,150,90,0)");
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, s, s);
      }
      ctx.lineCap = "round";
      for (let i = 0; i < 420; i++) {
        const x = rnd() * s, y = rnd() * s;
        ctx.strokeStyle = rnd() > 0.5 ? "rgba(140,160,80,0.5)" : "rgba(40,55,20,0.45)";
        ctx.lineWidth = 0.8;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + (rnd() - 0.5) * 2.5, y - 2 - rnd() * 3);
        ctx.stroke();
      }
    },
  };
}

/** Zanderige grond met steentjes. */
function ground(base: string, seed: number): Def {
  return {
    size: 128,
    draw: (ctx, s) => {
      grain(base, seed, 1600, 128, 0.14, 0.08).draw(ctx, s);
      const rnd = seeded(seed + 3);
      for (let i = 0; i < 70; i++) {
        const x = rnd() * s, y = rnd() * s, r = 0.6 + rnd() * 1.6;
        ctx.fillStyle = "rgba(60,45,30,0.35)";
        ctx.beginPath();
        ctx.arc(x + 0.5, y + 0.6, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = rnd() > 0.5 ? "rgba(225,210,180,0.7)" : "rgba(150,130,100,0.7)";
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
      }
    },
  };
}

/**
 * Winkelpui voor de begane grond: grote etalageruiten, een deur, een gestreepte
 * luifel en een naambord. Kleur van luifel en bord per variant.
 */
function shopfront(wall: string, awning: string, seed: number, night = false): Def {
  return {
    size: 128,
    draw: (ctx, s) => {
      grain(wall, seed, 600, 128, 0.1, 0.06).draw(ctx, s);
      if (night) darken(ctx, s);
      // Naambord en luifel bovenin.
      ctx.fillStyle = "rgba(30,24,18,0.8)";
      ctx.fillRect(6, 6, s - 12, 16);
      ctx.fillStyle = "rgba(255,226,160,0.85)";
      for (let i = 0; i < 7; i++) ctx.fillRect(14 + i * 15, 12, 9, 4);
      for (let i = 0; i < 8; i++) {
        ctx.fillStyle = i % 2 ? awning : "#efe6d2";
        ctx.beginPath();
        ctx.moveTo(4 + i * 15, 24);
        ctx.lineTo(19 + i * 15, 24);
        ctx.lineTo(19 + i * 15, 36);
        ctx.lineTo(4 + i * 15, 36);
        ctx.fill();
      }
      ctx.fillStyle = "rgba(0,0,0,0.25)";
      ctx.fillRect(4, 36, s - 8, 3);
      // Etalages (warm verlicht) en een deur.
      const glass = (x: number, w: number) => {
        ctx.fillStyle = "rgba(50,38,26,0.9)";
        ctx.fillRect(x - 2, 42, w + 4, 80);
        const g = ctx.createLinearGradient(0, 44, 0, 120);
        g.addColorStop(0, "#ffd99a");
        g.addColorStop(0.6, "#c98b4f");
        g.addColorStop(1, "#5a4636");
        ctx.fillStyle = g;
        ctx.fillRect(x, 44, w, 76);
        ctx.fillStyle = "rgba(255,255,255,0.18)";
        ctx.fillRect(x + 4, 46, 4, 70);
      };
      glass(8, 46);
      glass(84, 36);
      ctx.fillStyle = "rgba(55,40,28,0.95)";
      ctx.fillRect(60, 46, 20, 78);
      ctx.fillStyle = "rgba(255,220,150,0.6)";
      ctx.fillRect(63, 50, 14, 30);
      ctx.fillStyle = "#d8b04a";
      ctx.fillRect(75, 88, 3, 3);
    },
  };
}

/**
 * Gevel: stucwerk met een rij ramen per verdieping. Een deel van de ramen brandt
 * warm (avond), de rest weerspiegelt de oranje lucht.
 */
function facade(base: string, seed: number, night = false): Def {
  // Groot (128 px): bij de lage rij-camera zijn ramen dan ~1 m breed, niet baksteen-klein.
  return {
    size: 128,
    draw: (ctx, s) => {
      grain(base, seed, 700, 128, 0.1, 0.06).draw(ctx, s);
      if (night) darken(ctx, s);
      const rnd = seeded(seed + 7);
      // Twee verdiepingen per tegel, met een lijst ertussen.
      for (const fy of [0, 64]) {
        ctx.fillStyle = "rgba(0,0,0,0.14)";
        ctx.fillRect(0, fy + 60, s, 4);
        ctx.fillStyle = "rgba(255,240,210,0.18)";
        ctx.fillRect(0, fy + 58, s, 2);
        for (const wx of [14, 74]) {
          // Overdag brandt een enkel raam, 's nachts de meeste.
          const lit = rnd() < (night ? 0.62 : 0.3);
          const wy = fy + 12, ww = 40, wh = 38;
          // Kozijn en vensterbank.
          ctx.fillStyle = "rgba(70,52,36,0.75)";
          ctx.fillRect(wx - 3, wy - 3, ww + 6, wh + 6);
          ctx.fillStyle = "rgba(255,245,225,0.55)";
          ctx.fillRect(wx - 5, wy + wh + 2, ww + 10, 3);
          const g = ctx.createLinearGradient(wx, wy, wx, wy + wh);
          if (lit) {
            g.addColorStop(0, "#ffe6a8");
            g.addColorStop(1, "#eaa24a");
          } else if (night) {
            g.addColorStop(0, "#2a3150");
            g.addColorStop(1, "#11141f");
          } else {
            g.addColorStop(0, "#d89a68");
            g.addColorStop(0.45, "#6a5c55");
            g.addColorStop(1, "#2c3035");
          }
          ctx.fillStyle = g;
          ctx.fillRect(wx, wy, ww, wh);
          // Roede (kruis) en een schuine weerspiegeling.
          ctx.fillStyle = "rgba(55,40,28,0.8)";
          ctx.fillRect(wx + ww / 2 - 1.5, wy, 3, wh);
          ctx.fillRect(wx, wy + wh * 0.42, ww, 3);
          ctx.fillStyle = "rgba(255,255,255,0.16)";
          ctx.beginPath();
          ctx.moveTo(wx + 4, wy + wh);
          ctx.lineTo(wx + 14, wy);
          ctx.lineTo(wx + 20, wy);
          ctx.lineTo(wx + 10, wy + wh);
          ctx.fill();
        }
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
  "brick-plate-track": baseplate("trackRed"),
  // Stoep: lichtgrijze tegels met een fijn voegje (glad, zonder noppen).
  "brick-tile-grey": {
    size: STUD * 2,
    draw: (ctx, s) => {
      ctx.fillStyle = "#b9bdc0";
      ctx.fillRect(0, 0, s, s);
      ctx.fillStyle = "rgba(0,0,0,0.12)";
      ctx.fillRect(0, STUD - 0.5, s, 1);
      ctx.fillRect(STUD - 0.5, 0, 1, s);
      ctx.fillStyle = "rgba(255,255,255,0.35)";
      ctx.fillRect(0, 0, s, 0.8);
      ctx.fillRect(0, STUD + 0.5, s, 0.8);
    },
  },
  // Water: blauw met noppen en een zachte glans (glanzend plastic).
  "brick-plate-blue": baseplate("blue", (ctx, s) => {
    const g = ctx.createLinearGradient(0, s, s, 0);
    g.addColorStop(0, "rgba(255,255,255,0)");
    g.addColorStop(0.45, "rgba(255,255,255,0)");
    g.addColorStop(0.5, "rgba(255,255,255,0.08)");
    g.addColorStop(0.55, "rgba(255,255,255,0)");
    g.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, s, s);
  }),
  "brick-trees": trees(),
  "brick-tree": treeIcon(),
  /* --- Blokjes: huisjes (muren met raampjes, daken met noppen) --- */
  "brick-wall-white": wall("white"),
  "brick-wall-grey": wall("lightGrey"),
  "brick-wall-tan": wall("tan"),
  "brick-wall-yellow": wall("yellow"),
  "brick-roof-red": baseplate("red"),
  "brick-roof-blue": baseplate("blue"),
  "brick-roof-yellow": baseplate("yellow"),
  "brick-roof-white": baseplate("white"),
  "brick-roof-orange": baseplate("orange"),
  /* --- 3D rijden: richtingspijltje in de gidslijn (wijst naar rechts = rijrichting) --- */
  "nav-chevron": {
    size: 32,
    draw: (ctx) => {
      ctx.lineJoin = "round";
      ctx.lineCap = "round";
      ctx.strokeStyle = "rgba(0,0,0,0.25)";
      ctx.lineWidth = 7;
      ctx.beginPath();
      ctx.moveTo(10, 6);
      ctx.lineTo(22, 16);
      ctx.lineTo(10, 26);
      ctx.stroke();
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 4.5;
      ctx.stroke();
    },
  },
  /* --- Avondstad --- */
  "sa-ground": ground("#a58d62", 3),
  "sa-dirt": ground("#b49a6a", 11),
  "sa-grass": grass("#6f7a3d", 5),
  "sa-wood": grass("#55622f", 9),
  "sa-asphalt": asphalt(),
  "sa-concrete": sidewalk(),
  "sa-shop-red": shopfront("#cdb48e", "#b8322a", 81),
  "sa-shop-green": shopfront("#c2a685", "#2f7a4a", 83),
  "sa-shop-blue": shopfront("#d2bf9c", "#2f5f9e", 87),
  "sa-water": grain("#3c6a74", 23, 400, 96, 0.08, 0.1),
  "sa-wall-beige": facade("#d3bf98", 31),
  "sa-wall-peach": facade("#c9a183", 37),
  "sa-wall-sage": facade("#9eab92", 41),
  "sa-wall-sand": facade("#d7b98a", 43),
  "sa-wall-grey": facade("#a9a397", 47),
  // Nacht: gevels en winkels met verlichte ramen (de rest volgt automatisch via "-night").
  "sa-wall-beige-night": facade("#d3bf98", 31, true),
  "sa-wall-peach-night": facade("#c9a183", 37, true),
  "sa-wall-sage-night": facade("#9eab92", 41, true),
  "sa-wall-sand-night": facade("#d7b98a", 43, true),
  "sa-wall-grey-night": facade("#a9a397", 47, true),
  "sa-shop-red-night": shopfront("#cdb48e", "#b8322a", 81, true),
  "sa-shop-green-night": shopfront("#c2a685", "#2f7a4a", 83, true),
  "sa-shop-blue-night": shopfront("#d2bf9c", "#2f5f9e", 87, true),
  "sa-roof-tar": grain("#5a4d43", 51, 300, 32, 0.2, 0.05),
  "sa-roof-grey": grain("#6d6862", 53, 300, 32, 0.2, 0.05),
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

/** Elk patroon heeft ook een "-night"-versie: hetzelfde, maar donkerder en blauwer. */
function defFor(id: string): Def | undefined {
  if (PATTERNS[id]) return PATTERNS[id];
  if (id.endsWith("-night")) {
    const base = PATTERNS[id.slice(0, -6)];
    if (base) return { size: base.size, draw: (ctx, s) => (base.draw(ctx, s), darken(ctx, s)) };
  }
  return undefined;
}

export function hasPattern(id: string) {
  return defFor(id) != null;
}

/**
 * Alle patroonnamen die een stijl gebruikt (ook binnen expressies zoals "match").
 * Nodig omdat MapLibre een achtergrondpatroon niet via "styleimagemissing" opvraagt:
 * die moeten we vooraf toevoegen.
 */
export function patternsInStyle(layers: { paint?: unknown; layout?: unknown }[]): string[] {
  const out = new Set<string>();
  const walk = (v: unknown) => {
    if (typeof v === "string") {
      if (hasPattern(v)) out.add(v);
    } else if (Array.isArray(v)) v.forEach(walk);
  };
  for (const l of layers) {
    const paint = (l.paint ?? {}) as Record<string, unknown>;
    for (const [k, v] of Object.entries(paint)) if (k.endsWith("-pattern")) walk(v);
    // Iconen (zoals de boompjes) horen er ook bij.
    const layout = (l.layout ?? {}) as Record<string, unknown>;
    if (layout["icon-image"]) walk(layout["icon-image"]);
  }
  return [...out];
}

/** Tekent een patroon op 2× resolutie voor scherpe weergave. */
export function renderPattern(id: string): { width: number; height: number; data: Uint8Array } | null {
  const def = defFor(id);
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
