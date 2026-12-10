/**
 * Rij-weergave "Avondstad": een three.js-laag in de MapLibre-kaart.
 *
 * Tekent een sedan (je eigen auto), lantaarnpalen, palmen en loofbomen langs de
 * route, verkeerslichten bij afslagen en een zwevende afslagpijl met tekst. Alle
 * modellen worden hier in code opgebouwd uit simpele vormen (low-poly, zoals een
 * klassieke 3D-stadsgame) — geen externe bestanden.
 *
 * Prestaties: alles wat vaak voorkomt (palen, bomen, schaduwen) is één
 * InstancedMesh per onderdeel: een handvol tekenopdrachten per beeld, hoeveel
 * bomen er ook staan. Er worden alleen objecten geplaatst in een venster rond je
 * positie (150 m achter, 450 m vooruit), en dat venster wordt pas herberekend als
 * je 60 m verder bent.
 *
 * Coördinaten: lokaal in meters (x = oost, y = noord, z = omhoog) rond een
 * vast punt van de route. De camera-matrix van MapLibre wordt per beeld
 * gecombineerd met een verschuiving naar je auto, zodat er ook op 50 km van het
 * startpunt geen trillen (afrondingsfouten) ontstaat.
 */
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import maplibregl, { type CustomLayerInterface, type Map as MLMap } from "maplibre-gl";
import type { LngLat, RouteResult, RouteStep } from "./types";
import { CAR_SPECS, type CarId, type CarSpec } from "./cars";
export { LANE_OFFSET, offsetPoint } from "./lane";
import { LANE_OFFSET } from "./lane";

export interface DriveState {
  /** Positie van de auto (al op de rijstrook). */
  pos: LngLat;
  /** Rijrichting in graden (0 = noord, met de klok mee). */
  heading: number;
  /** Afstand langs de route (m), of null als je ernaast zit. */
  along: number | null;
  route: RouteResult;
  /** Volgende manoeuvre (stap) met index, of null. */
  next: { step: RouteStep; index: number } | null;
  /** Afstand tot de volgende manoeuvre (m). */
  distToNext: number;
  /** Korte tekst voor het bord: "LINKS AF". */
  label: string;
  /** Afstandstekst: "120 m". */
  distLabel: string;
  /** Komende stops (lichtbakens) en de bestemming. */
  stops?: { coord: LngLat; color: string }[];
  destination?: LngLat;
}

/* ------------------------------------------------------------- hulpjes */

function seeded(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Cilinder rechtop (langs z) met de voet op z = 0. */
function pole(rTop: number, rBottom: number, h: number, seg = 6) {
  const g = new THREE.CylinderGeometry(rTop, rBottom, h, seg);
  g.rotateX(Math.PI / 2);
  g.translate(0, 0, h / 2);
  return g;
}

/** Zachte ronde schaduw-textuur (voor onder de auto en de bomen). */
function blobTexture() {
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const ctx = c.getContext("2d")!;
  const g = ctx.createRadialGradient(32, 32, 4, 32, 32, 31);
  g.addColorStop(0, "rgba(30,15,5,0.55)");
  g.addColorStop(0.6, "rgba(30,15,5,0.3)");
  g.addColorStop(1, "rgba(30,15,5,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Alle geometrie en materialen in een boom opruimen. */
function disposeTree(root: THREE.Object3D) {
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    mesh.geometry?.dispose?.();
    const mat = mesh.material as THREE.Material | THREE.Material[] | undefined;
    if (Array.isArray(mat)) mat.forEach((x) => x.dispose());
    else mat?.dispose?.();
  });
}

/** Avondlucht als omgevingsbeeld (equirectangulair): oranje boven, gloed aan de horizon, warme grond. */
function skyTexture(cols: string[]) {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 128;
  const ctx = c.getContext("2d")!;
  const g = ctx.createLinearGradient(0, 0, 0, 128);
  g.addColorStop(0, cols[0]);
  g.addColorStop(0.42, cols[1]);
  g.addColorStop(0.5, cols[2]);
  g.addColorStop(0.53, cols[3]);
  g.addColorStop(1, cols[4]);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 128);
  // Lage zon (een felle vlek op de horizon).
  const sun = ctx.createRadialGradient(70, 60, 0, 70, 60, 34);
  sun.addColorStop(0, "rgba(255,250,220,1)");
  sun.addColorStop(1, "rgba(255,210,140,0)");
  ctx.fillStyle = sun;
  ctx.fillRect(0, 0, 256, 128);
  const t = new THREE.CanvasTexture(c);
  t.mapping = THREE.EquirectangularReflectionMapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/* ------------------------------------------------------------- modellen */

/* -------------------------------------------------------- auto's + vering */

/** Glanzende lak en chroom: realistisch maar niet te (wat speelgoedachtig blijft het mooiste). */
function paintMaterial(color: string) {
  // Lakkleur blijft leidend; de glanslaag geeft alleen een zachte weerspiegeling van de lucht.
  return new THREE.MeshPhysicalMaterial({ color, metalness: 0.05, roughness: 0.5, clearcoat: 0.45, clearcoatRoughness: 0.3 });
}

/** Zachte rode/witte gloed achter een lamp (remlicht, koplamp). */
function glowTexture(rgb: string) {
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const ctx = c.getContext("2d")!;
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, `rgba(${rgb},1)`);
  g.addColorStop(0.35, `rgba(${rgb},0.45)`);
  g.addColorStop(1, `rgba(${rgb},0)`);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

interface Vehicle {
  root: THREE.Group;
  /** Geveerd deel (carrosserie); draait om het zwaartepunt. */
  body: THREE.Group;
  wheels: { pivot: THREE.Group; tyre: THREE.Group; front: boolean; side: number; y: number }[];
  tail: THREE.MeshBasicMaterial;
  brakeGlow: THREE.MeshBasicMaterial;
  /** Koplampen (nacht): lichtplas op de weg en gloed bij de lampen. */
  headGlow: THREE.MeshBasicMaterial[];
  lightsOn: boolean;
  spec: CarSpec;
}

/** Hoogte van het zwaartepunt: daaromheen duikt en helt de carrosserie. */
const CG = 0.55;

function buildVehicle(spec: CarSpec): Vehicle {
  const root = new THREE.Group();
  // Eerst kantelen (helling van een brug) om de eigen as, dan pas draaien naar de rijrichting.
  root.rotation.order = "ZXY";
  const body = new THREE.Group();
  body.position.z = CG;
  root.add(body);
  const inner = new THREE.Group();
  inner.position.z = -CG;
  body.add(inner);

  const W = spec.width;
  const rear = spec.body[0][0];
  const front = spec.body[spec.body.length - 1][0];
  const basis = new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1), new THREE.Vector3(1, 0, 0));
  const extrude = (pts: [number, number][], depth: number, bevel = 0.05) => {
    const shape = new THREE.Shape();
    shape.moveTo(pts[0][0], pts[0][1]);
    for (const [a, b] of pts.slice(1)) shape.lineTo(a, b);
    shape.closePath();
    const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 2 });
    g.applyMatrix4(basis);
    g.translate(-depth / 2, 0, 0);
    return g;
  };
  const paint = paintMaterial(spec.paint);
  inner.add(new THREE.Mesh(extrude(spec.body, W - 0.1), paint));
  const glass = new THREE.MeshPhysicalMaterial({ color: 0x141a20, metalness: 0.1, roughness: 0.05, clearcoat: 1 });
  inner.add(new THREE.Mesh(extrude(spec.glass, W - 0.06, 0.07), glass));

  // Sierstreep langs beide kanten.
  if (spec.stripe) {
    const m = new THREE.MeshStandardMaterial({ color: spec.stripe.color, roughness: 0.4 });
    for (const x of [-(W / 2 + 0.006), W / 2 + 0.006]) {
      const strip = new THREE.Mesh(new THREE.BoxGeometry(0.02, front - rear - 0.3, spec.stripe.h), m);
      strip.position.set(x, (front + rear) / 2, spec.stripe.z);
      inner.add(strip);
    }
  }

  // Bumpers, kenteken, lampen.
  const chrome = new THREE.MeshStandardMaterial({ color: 0xc9ced3, metalness: 1, roughness: 0.18 });
  const blackTrim = new THREE.MeshStandardMaterial({ color: 0x1c1f22, roughness: 0.6 });
  const bumper = spec.rims === "black" ? blackTrim : chrome;
  const bz = spec.body[0][1] + 0.12;
  for (const y of [rear - 0.08, front + 0.08]) {
    const b = new THREE.Mesh(new THREE.BoxGeometry(W + 0.06, 0.14, 0.17), bumper);
    b.position.set(0, y, bz);
    inner.add(b);
  }
  const tail = new THREE.MeshBasicMaterial({ color: 0xb3180e });
  const head = new THREE.MeshBasicMaterial({ color: 0xfff1c8 });
  const brakeGlow = new THREE.MeshBasicMaterial({ map: glowTexture("255,40,20"), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0 });
  for (const x of [-(W / 2 - 0.28), W / 2 - 0.28]) {
    const t = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.06, 0.17), tail);
    t.position.set(x, rear - 0.07, spec.lightZ);
    inner.add(t);
    const glow = new THREE.Mesh(new THREE.PlaneGeometry(1.3, 0.8), brakeGlow);
    glow.rotation.x = Math.PI / 2;
    glow.position.set(x, rear - 0.16, spec.lightZ);
    inner.add(glow);
    const h = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.06, 0.14), head);
    h.position.set(x, front + 0.07, spec.lightZ - 0.04);
    inner.add(h);
  }
  // Koplampen: een gloed bij elke lamp en een lichtplas op de weg voor de auto (alleen 's nachts zichtbaar).
  const flare = new THREE.MeshBasicMaterial({ map: glowTexture("255,244,214"), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0 });
  const beam = new THREE.MeshBasicMaterial({ map: glowTexture("255,238,200"), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0 });
  for (const x of [-(W / 2 - 0.28), W / 2 - 0.28]) {
    const f = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 0.7), flare);
    f.rotation.x = -Math.PI / 2;
    f.position.set(x, front + 0.16, spec.lightZ - 0.04);
    inner.add(f);
  }
  const pool = new THREE.Mesh(new THREE.PlaneGeometry(6.5, 13), beam);
  pool.position.set(0, front + 6.5, 0.05);
  root.add(pool);
  const plate = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.03, 0.12), new THREE.MeshBasicMaterial({ color: 0xe9e3cf }));
  plate.position.set(0, rear - 0.09, spec.lightZ - 0.1);
  inner.add(plate);
  for (const x of [-(W / 2 + 0.12), W / 2 + 0.12]) {
    const mirror = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.08, 0.1), paint);
    const wy = spec.glass[spec.glass.length - 1][0] - 0.12;
    mirror.position.set(x, wy, spec.glass[spec.glass.length - 1][1] + 0.06);
    inner.add(mirror);
  }

  // Extra's per model.
  if (spec.extras?.includes("taxi-sign")) {
    const c = document.createElement("canvas");
    c.width = 128;
    c.height = 40;
    const ctx = c.getContext("2d")!;
    ctx.fillStyle = "#fff3a8";
    ctx.fillRect(0, 0, 128, 40);
    ctx.fillStyle = "#1c1c1c";
    ctx.font = '900 30px "Arial Black", Arial, sans-serif';
    ctx.textAlign = "center";
    ctx.fillText("TAXI", 64, 31);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const signM = new THREE.MeshBasicMaterial({ map: tex });
    const roofZ = Math.max(...spec.body.map((p) => p[1]));
    const sign = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.32, 0.24), [blackTrim, blackTrim, signM, signM, new THREE.MeshBasicMaterial({ color: 0xfff3a8 }), blackTrim]);
    sign.position.set(0, -0.15, roofZ + 0.16);
    inner.add(sign);
  }
  if (spec.extras?.includes("spoiler")) {
    const wing = new THREE.Mesh(new THREE.BoxGeometry(W - 0.1, 0.32, 0.05), blackTrim);
    wing.position.set(0, rear + 0.2, 0.98);
    inner.add(wing);
    for (const x of [-(W / 2 - 0.3), W / 2 - 0.3]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.08, 0.16), blackTrim);
      post.position.set(x, rear + 0.22, 0.9);
      inner.add(post);
    }
  }
  if (spec.extras?.includes("bed")) {
    // Open laadbak: donkere bodem met ribbels, net binnen de rand.
    const bedLen = -0.58 - rear - 0.2;
    const liner = new THREE.Mesh(new THREE.BoxGeometry(W - 0.28, bedLen, 0.02), new THREE.MeshStandardMaterial({ color: 0x2a2724, roughness: 0.9 }));
    liner.position.set(0, rear + 0.1 + bedLen / 2, 1.035);
    inner.add(liner);
    for (let i = 0; i < 6; i++) {
      const rib = new THREE.Mesh(new THREE.BoxGeometry(0.05, bedLen - 0.1, 0.02), blackTrim);
      rib.position.set(-0.6 + i * 0.24, rear + 0.1 + bedLen / 2, 1.05);
      inner.add(rib);
    }
  }

  // Wielen (ongeveerd): band, velg en een paar spaken zodat je ze ziet draaien.
  const tyreM = new THREE.MeshStandardMaterial({ color: 0x151515, roughness: 0.95 });
  const rimColor = { steel: 0xa9afb5, chrome: 0xe0e4e8, gold: 0xd8b04a, black: 0x2e3134 }[spec.rims];
  const rimM = new THREE.MeshStandardMaterial({ color: rimColor, metalness: spec.rims === "steel" ? 0.6 : 1, roughness: spec.rims === "steel" ? 0.4 : 0.15 });
  const r = spec.wheelR;
  const tyreG = new THREE.CylinderGeometry(r, r, spec.wheelW, 18);
  tyreG.rotateZ(Math.PI / 2);
  const rimG = new THREE.CylinderGeometry(r * 0.6, r * 0.6, spec.wheelW + 0.02, 14);
  rimG.rotateZ(Math.PI / 2);
  const spokeG = new THREE.BoxGeometry(spec.wheelW + 0.03, r * 1.1, r * 0.14);
  const wheels: Vehicle["wheels"] = [];
  for (const [y, isFront] of [[spec.axles[0], false], [spec.axles[1], true]] as const) {
    for (const side of [-1, 1]) {
      const pivot = new THREE.Group();
      pivot.position.set(side * (W / 2 - 0.02), y, r);
      const tyre = new THREE.Group();
      tyre.add(new THREE.Mesh(tyreG, tyreM), new THREE.Mesh(rimG, rimM));
      for (let k = 0; k < 3; k++) {
        const spoke = new THREE.Mesh(spokeG, rimM);
        spoke.rotation.x = (k / 3) * Math.PI;
        tyre.add(spoke);
      }
      pivot.add(tyre);
      root.add(pivot);
      wheels.push({ pivot, tyre, front: isFront, side, y });
    }
  }

  // Schaduw onder de auto (op de grond, beweegt niet mee met de vering).
  const len = front - rear;
  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(W + 0.8, len + 0.8),
    new THREE.MeshBasicMaterial({ map: blobTexture(), transparent: true, depthWrite: false }),
  );
  shadow.position.set(0, (front + rear) / 2, 0.03);
  root.add(shadow);
  return { root, body, wheels, tail, brakeGlow, headGlow: [flare, beam], lightsOn: false, spec };
}

/** Breedte van het wegdek per wegklasse (m), gelijk aan de kaartstijl. */
const ROAD_W: Record<string, number> = { service: 4, track: 4, minor: 7, tertiary: 9, secondary: 9, primary: 11, trunk: 11, motorway: 15 };

/** Kleine pseudo-willekeur op een geheel getal (voor hobbels in de weg). */
const hash = (n: number) => {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
};

/**
 * Wegdek-hoogte (m) op afstand s langs de route, per wielspoor (-1 links, 1 rechts):
 * zachte golving, fijne ruwheid en af en toe een hobbel of putdeksel.
 */
function roadHeight(s: number, track: number) {
  let h = 0.006 * Math.sin(s * 0.55 + track * 0.9) + 0.004 * Math.sin(s * 1.9 + track * 2.3) + 0.0015 * Math.sin(s * 7.3 + track);
  const cell = Math.floor(s / 17);
  for (const c of [cell - 1, cell, cell + 1]) {
    const r = hash(c * 3 + (track > 0 ? 1 : 0));
    if (r < 0.28) {
      const at = c * 17 + hash(c + 9) * 17;
      const d = (s - at) / 0.45;
      h += (r < 0.08 ? -0.022 : 0.028) * Math.exp(-d * d);
    }
  }
  return h;
}

/**
 * Vering en rijgedrag: een veer-demper per beweging (op en neer, duiken, hellen),
 * aangestuurd door snelheid, versnelling, bochten en het wegdek.
 */
export class CarPhysics {
  heave = 0; heaveV = 0;
  pitch = 0; pitchV = 0;
  roll = 0; rollV = 0;
  v = 0; a = 0; yaw = 0;
  s = 0; spin = 0; steer = 0; still = 0; brake = 0;
  private lastX: number | null = null;
  /** shake: motor/wegdek-trilling, bumps: hobbels (1 = Avondstad, lager = rustiger). */
  constructor(private shakeK = 1, private bumpK = 1) {}
  private lastY = 0;
  private lastH = 0;

  step(car: Vehicle, dt: number, x: number, y: number, heading: number, t: number) {
    const spec = car.spec;
    if (this.lastX == null) {
      this.lastX = x; this.lastY = y; this.lastH = heading;
      return;
    }
    // Snelheid, versnelling en draaisnelheid uit de beweging (gladgestreken).
    const dist = Math.hypot(x - this.lastX, y - this.lastY);
    const vNow = dt > 0 ? dist / dt : this.v;
    const vPrev = this.v;
    this.v += (Math.min(vNow, 60) - this.v) * (1 - Math.exp(-dt * 6));
    const aNow = dt > 0 ? (this.v - vPrev) / dt : 0;
    this.a += (Math.max(-9, Math.min(6, aNow)) - this.a) * (1 - Math.exp(-dt * 2.5));
    let dh = heading - this.lastH;
    dh = ((dh + 540) % 360) - 180;
    const yawNow = dt > 0 ? (dh * Math.PI) / 180 / dt : 0;
    this.yaw += (Math.max(-1.5, Math.min(1.5, yawNow)) - this.yaw) * (1 - Math.exp(-dt * 5));
    this.lastX = x; this.lastY = y; this.lastH = heading;
    this.s += dist;
    this.spin -= dist / spec.wheelR;
    this.still = this.v < 0.4 ? this.still + dt : 0;

    // Stuurhoek voorwielen (fietsmodel): draaisnelheid × wielbasis / snelheid.
    const wb = spec.axles[1] - spec.axles[0];
    const steerT = this.v > 0.5 ? Math.max(-0.55, Math.min(0.55, (-this.yaw * wb) / this.v)) : this.steer * 0.98;
    this.steer += (steerT - this.steer) * (1 - Math.exp(-dt * 8));

    // Wegdek onder elk wiel.
    const rh = (wy: number, side: number) => roadHeight(this.s + wy, side) * this.bumpK;
    const fl = rh(spec.axles[1], -1), fr = rh(spec.axles[1], 1), rl = rh(spec.axles[0], -1), rr = rh(spec.axles[0], 1);

    // Doelstanden: duiken bij remmen, hurken bij optrekken, hellen in bochten, plus het wegdek.
    const soft = spec.softness;
    const lat = this.v * this.yaw; // dwarsversnelling (m/s²)
    let heaveT = (fl + fr + rl + rr) / 4;
    let pitchT = Math.max(-0.07, Math.min(0.07, this.a * 0.011 * soft)) + ((fl + fr) / 2 - (rl + rr) / 2) / wb;
    const rollT = Math.max(-0.085, Math.min(0.085, lat * 0.013 * soft)) + ((rl + fl) / 2 - (rr + fr) / 2) / spec.width;
    // Lowrider: hydrauliek laten stuiteren als je even stilstaat.
    if (spec.extras?.includes("hop") && this.still > 1.2) {
      const hop = Math.max(0, Math.sin((this.still - 1.2) * 4.2));
      heaveT += 0.16 * hop * hop;
      pitchT += 0.05 * hop * Math.sin((this.still - 1.2) * 2.1);
    }

    // Veer-demper, in kleine stapjes (stabiel ook bij haperende beelden).
    const w = 2 * Math.PI * spec.springHz;
    const z = spec.damping;
    const n = Math.max(1, Math.ceil(dt / 0.008));
    const h = dt / n;
    for (let i = 0; i < n; i++) {
      this.heaveV += (w * w * (heaveT - this.heave) - 2 * z * w * this.heaveV) * h;
      this.heave += this.heaveV * h;
      this.pitchV += (w * w * (pitchT - this.pitch) - 2 * z * w * this.pitchV) * h;
      this.pitch += this.pitchV * h;
      this.rollV += (w * w * 0.9 * (rollT - this.roll) - 2 * z * w * this.rollV) * h;
      this.roll += this.rollV * h;
    }

    // Remlichten: feller bij afremmen.
    // Alleen bij echt afremmen (geen geflikker door kleine schommelingen) en bij stilstand.
    this.brake += ((this.a < -1.4 || this.still > 0.4 ? 1 : 0) - this.brake) * (1 - Math.exp(-dt * 8));

    // Motor en wegdek laten de carrosserie fijn trillen (sneller rijden = meer geroezemoes).
    const buzz = (0.0012 + Math.min(0.0022, this.v * 0.00012)) * this.shakeK;
    const shakeZ = buzz * (Math.sin(t * 2 * Math.PI * 29) + 0.6 * Math.sin(t * 2 * Math.PI * 47 + 1.3));
    const shakeR = buzz * 0.9 * Math.sin(t * 2 * Math.PI * 23 + 0.4);

    car.body.position.z = CG + this.heave + shakeZ;
    car.body.rotation.set(this.pitch, -this.roll + shakeR, 0);
    for (const wh of car.wheels) {
      wh.pivot.position.z = spec.wheelR + rh(wh.y, wh.side);
      wh.pivot.rotation.z = wh.front ? this.steer : 0;
      wh.tyre.rotation.x = this.spin;
    }
    car.tail.color.setRGB(0.55 + 0.45 * this.brake, 0.06 + 0.08 * this.brake, 0.04);
    // 's Nachts gloeien de achterlichten altijd een beetje; remmen maakt ze fel.
    car.brakeGlow.opacity = Math.max(car.lightsOn ? 0.32 : 0, 0.85 * this.brake);
    car.headGlow[0].opacity = car.lightsOn ? 0.9 : 0;
    car.headGlow[1].opacity = car.lightsOn ? 0.55 : 0;
  }
}

/** Palmkruin: 8 hangende bladen rond de top, samengevoegd tot één vorm. */
function palmCrown(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 8; i++) {
    const leaf = new THREE.ConeGeometry(0.6, 4.4, 4, 1);
    leaf.rotateX(-Math.PI / 2); // punt naar +y
    leaf.translate(0, 2.2, 0);
    leaf.scale(1, 1, 0.25); // plat blad
    leaf.rotateX(-0.5 - (i % 2) * 0.25); // hangt naar beneden
    leaf.rotateZ((i / 8) * Math.PI * 2);
    parts.push(leaf);
  }
  const top = new THREE.SphereGeometry(0.45, 6, 4);
  parts.push(top);
  const g = mergeGeometries(parts.map((p) => p.toNonIndexed()))!;
  g.computeVertexNormals();
  return g;
}

/* ------------------------------------------------------------- de laag */

interface Placement {
  poles: { m: THREE.Matrix4; tops: THREE.Vector3[] }[];
  bushes: { m: THREE.Matrix4; color: THREE.Color }[];
  lamps: THREE.Matrix4[];
  palms: { trunk: THREE.Matrix4; crown: THREE.Matrix4 }[];
  trees: { trunk: THREE.Matrix4; crown: THREE.Matrix4; color: THREE.Color }[];
  shadows: THREE.Matrix4[];
}

/**
 * Werelden: "sunset" (Avondstad: game-sfeer, veel details) en "clean" (Strak:
 * rustig, effen, alleen wat helpt bij het navigeren).
 */
export type DriveWorld = "sunset" | "night" | "clean" | "clean-dark";
interface WorldCfg {
  hemi: [number, number, number];
  sun: [number, number, number, number, number];
  palms: boolean; utility: boolean; bushes: boolean; sunDisc: boolean;
  /** Lichtkegels en lichtplassen onder de lantaarns. */
  cones: boolean; coneOpacity: number; pools: boolean;
  /** Koplampen aan (met een lichtplas voor de auto) en achterlichten die gloeien. */
  headlights: boolean;
  lamp: { pole: number; head: number; headLit: boolean };
  trees: "lowpoly" | "round"; treeChance: number; treeLight: number;
  sign: "game" | "card"; cardDark: boolean;
  shake: number; bumps: number;
  sky: string[]; envIntensity: number;
  /** Bruggen: wegdek, beton (zijkanten, stoep, pijlers) en belijning; gidslijn op de brug. */
  bridge: { road: number; side: number; mark: number; doubleCenter: boolean };
  route: number;
  destination: number;
}
const SUNSET: WorldCfg = {
  hemi: [0xffe2b8, 0x5a4630, 1.6], sun: [0xffc27a, 2.2, -0.8, -0.6, 0.7],
  palms: true, utility: true, bushes: true, sunDisc: true,
  cones: true, coneOpacity: 0.075, pools: false, headlights: false,
  lamp: { pole: 0x3b4450, head: 0xffd58a, headLit: true },
  trees: "lowpoly", treeChance: 0.65, treeLight: 1,
  sign: "game", cardDark: false,
  shake: 1, bumps: 1,
  sky: ["#c9773f", "#f4b56c", "#ffe1a8", "#8a7656", "#4d4030"], envIntensity: 0.35,
  bridge: { road: 0x4f4c48, side: 0xb8ad94, mark: 0xd8ae3a, doubleCenter: true },
  route: 0xd94cf0,
  destination: 0xff4d4d,
};
const CLEAN: WorldCfg = {
  hemi: [0xffffff, 0xe2ddd3, 2.6], sun: [0xfffaf0, 2.1, -0.5, -0.7, 1.0],
  palms: false, utility: false, bushes: false, sunDisc: false,
  cones: false, coneOpacity: 0, pools: false, headlights: false,
  lamp: { pole: 0xb6bbc1, head: 0xe9ecef, headLit: false },
  trees: "round", treeChance: 0.42, treeLight: 1,
  sign: "card", cardDark: false,
  // Rustig: nauwelijks trillen en hobbels, het blijft wel een auto met vering.
  shake: 0.15, bumps: 0.3,
  sky: ["#8fbfe9", "#cfe3f5", "#f4f8fb", "#c9c6bf", "#9b978f"], envIntensity: 0.45,
  bridge: { road: 0xc9ccd1, side: 0xeeeeeb, mark: 0xffffff, doubleCenter: false },
  route: 0x139168,
  destination: 0xe0463b,
};
/**
 * Werelden: Avondstad (game-sfeer, veel details) en Strak (rustig, effen), elk
 * met een dag- en een nachtversie (volgt de lichte/donkere modus).
 */
const WORLDS: Record<DriveWorld, WorldCfg> = {
  sunset: SUNSET,
  night: {
    ...SUNSET,
    hemi: [0x5a6aa0, 0x1a1612, 1.05], sun: [0x9fb4ff, 0.7, -0.6, -0.4, 0.9],
    sunDisc: false, coneOpacity: 0.1, pools: true, headlights: true,
    treeLight: 0.6,
    sky: ["#070b1e", "#1b1f45", "#4a3060", "#16131a", "#0b0a0c"], envIntensity: 0.25,
    bridge: { road: 0x24252b, side: 0x4a4a50, mark: 0x8f7a3a, doubleCenter: true },
  },
  clean: CLEAN,
  "clean-dark": {
    ...CLEAN,
    hemi: [0x8a98c0, 0x101317, 1.25], sun: [0xc8d4ff, 0.9, -0.5, -0.7, 1.0],
    cones: true, coneOpacity: 0.045, pools: true, headlights: true,
    lamp: { pole: 0x4a4f57, head: 0xfff1d6, headLit: true },
    treeLight: 0.45, cardDark: true,
    sky: ["#0d1526", "#1c2a40", "#2a3a52", "#15181d", "#0c0e11"], envIntensity: 0.3,
    bridge: { road: 0x2e3238, side: 0x3d4249, mark: 0xaab0b8, doubleCenter: false },
    route: 0x2fbf86,
  },
};

export function createDriveLayer(map: MLMap, carId: CarId = "sedan", worldId: DriveWorld = "sunset") {
  const W = WORLDS[worldId];
  const scene = new THREE.Scene();
  const camera = new THREE.Camera();
  let renderer: THREE.WebGLRenderer | null = null;

  // Licht: per wereld (warm en laag bij Avondstad, helder en zacht bij Strak).
  const hemi = new THREE.HemisphereLight(W.hemi[0], W.hemi[1], W.hemi[2]);
  // (Nacht: maanlicht in plaats van zon; zie WORLDS.)
  hemi.position.set(0, 0, 1);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(W.sun[0], W.sun[1]);
  sun.position.set(W.sun[2], W.sun[3], W.sun[4]);
  scene.add(sun);

  // Wereld-groep (alles wat stilstaat), verschoven t.o.v. de auto.
  const world = new THREE.Group();
  scene.add(world);

  // Je auto (verwisselbaar) met vering.
  let car = buildVehicle(CAR_SPECS[carId] ?? CAR_SPECS.sedan);
  car.lightsOn = W.headlights;
  scene.add(car.root);
  let physics = new CarPhysics(W.shake, W.bumps);
  const setCar = (id: CarId) => {
    if (car.spec === CAR_SPECS[id]) return;
    scene.remove(car.root);
    disposeTree(car.root);
    car = buildVehicle(CAR_SPECS[id] ?? CAR_SPECS.sedan);
    car.lightsOn = W.headlights;
    scene.add(car.root);
    physics = new CarPhysics(W.shake, W.bumps);
  };

  const MAX = 420;
  const dark = new THREE.MeshLambertMaterial({ color: W.lamp.pole });
  // Lantaarnpaal: paal, arm naar de weg, lampkap (brandt bij Avondstad; Strak: slank en modern).
  const slim = worldId === "clean";
  const lampPole = new THREE.InstancedMesh(slim ? pole(0.05, 0.08, 7.8, 12) : pole(0.08, 0.12, 7.6), dark, MAX);
  const armG = slim ? new THREE.CylinderGeometry(0.035, 0.035, 2.0, 8).rotateZ(Math.PI / 2) : new THREE.BoxGeometry(2.0, 0.09, 0.09);
  armG.translate(1.0, 0, 7.5);
  const lampArm = new THREE.InstancedMesh(armG, dark, MAX);
  const headG = slim ? new THREE.BoxGeometry(0.8, 0.22, 0.07) : new THREE.BoxGeometry(0.7, 0.32, 0.14);
  headG.translate(1.9, 0, 7.42);
  const lampHead = new THREE.InstancedMesh(
    headG,
    W.lamp.headLit ? new THREE.MeshBasicMaterial({ color: W.lamp.head }) : new THREE.MeshLambertMaterial({ color: W.lamp.head }),
    MAX,
  );
  // Palm: slanke stam en kruin.
  const palmTrunk = new THREE.InstancedMesh(pole(0.16, 0.26, 9.5, 7), new THREE.MeshLambertMaterial({ color: 0x7a6248 }), MAX);
  const palmTop = new THREE.InstancedMesh(
    palmCrown(),
    new THREE.MeshLambertMaterial({ color: new THREE.Color(0x4f7a32).multiplyScalar(W.treeLight), flatShading: true }),
    MAX,
  );
  // Loofboom: stam en een hoekige kruin (low-poly, zoals vroeger).
  // Loofboom: hoekig low-poly (Avondstad) of een gladde, ronde kruin (Strak).
  const treeTrunk = new THREE.InstancedMesh(
    W.trees === "round" ? pole(0.12, 0.17, 3.6, 10) : pole(0.18, 0.28, 3.4, 6),
    new THREE.MeshLambertMaterial({ color: W.trees === "round" ? 0x8a7a68 : 0x5d4632 }),
    MAX,
  );
  const crownG = W.trees === "round" ? new THREE.SphereGeometry(2.3, 20, 14) : new THREE.IcosahedronGeometry(2.6, 0);
  crownG.scale(1, 1, W.trees === "round" ? 1.05 : 0.85);
  crownG.translate(0, 0, W.trees === "round" ? 5.2 : 4.6);
  const treeTop = new THREE.InstancedMesh(crownG, new THREE.MeshLambertMaterial({ color: 0xffffff, flatShading: W.trees !== "round" }), MAX);
  // Schaduwvlekken onder bomen en palen.
  const shadowMesh = new THREE.InstancedMesh(
    new THREE.PlaneGeometry(1, 1),
    new THREE.MeshBasicMaterial({ map: blobTexture(), transparent: true, depthWrite: false }),
    MAX * 2,
  );
  // Lichtkegel onder elke lantaarn: zacht, warm, doorzichtig (sfeer bij schemer).
  const coneG = new THREE.ConeGeometry(2.4, 7.0, 20, 1, true);
  coneG.rotateX(Math.PI / 2);
  coneG.translate(1.9, 0, 3.75);
  const lampCone = new THREE.InstancedMesh(
    coneG,
    new THREE.MeshBasicMaterial({ color: 0xffc777, transparent: true, opacity: W.coneOpacity, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }),
    MAX,
  );
  // Nacht: een warme lichtplas op straat onder elke lantaarn.
  const poolG = new THREE.PlaneGeometry(1, 1);
  poolG.scale(10, 10, 1);
  poolG.translate(1.9, 0, 0.06);
  const lampPool = new THREE.InstancedMesh(
    poolG,
    new THREE.MeshBasicMaterial({ map: glowTexture("255,200,120"), transparent: true, opacity: 0.42, blending: THREE.AdditiveBlending, depthWrite: false }),
    MAX,
  );
  // Houten elektriciteitspaal met dwarsarm en isolatoren.
  const wood = new THREE.MeshLambertMaterial({ color: 0x6b5238 });
  const utilPole = new THREE.InstancedMesh(pole(0.12, 0.17, 9.2, 7), wood, MAX);
  const crossG = new THREE.BoxGeometry(2.3, 0.12, 0.12);
  crossG.translate(0, 0, 8.7);
  const utilArm = new THREE.InstancedMesh(crossG, wood, MAX);
  const insG = mergeGeometries([-0.9, 0, 0.9].map((x) => {
    const g = new THREE.CylinderGeometry(0.05, 0.07, 0.22, 6);
    g.rotateX(Math.PI / 2);
    g.translate(x, 0, 8.88);
    return g.toNonIndexed();
  }))!;
  const utilIns = new THREE.InstancedMesh(insG, new THREE.MeshLambertMaterial({ color: 0xd9d4c8 }), MAX);
  // Draden tussen de palen (één tekenopdracht voor alle draden).
  const wires = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0x2b241c }));
  wires.frustumCulled = false;
  world.add(wires);
  // Struiken: lage, hoekige bollen in verschillende groenen.
  const bushG = new THREE.IcosahedronGeometry(1, 0);
  bushG.scale(1.25, 1.25, 0.85);
  bushG.translate(0, 0, 0.55);
  const bushes = new THREE.InstancedMesh(bushG, new THREE.MeshLambertMaterial({ color: 0xffffff, flatShading: true }), MAX);

  for (const m of [lampPool, lampPole, lampArm, lampHead, lampCone, utilPole, utilArm, utilIns, bushes, palmTrunk, palmTop, treeTrunk, treeTop, shadowMesh]) {
    m.count = 0;
    m.frustumCulled = false;
    world.add(m);
  }

  // Lage zon aan de horizon (west-zuidwest), met een zachte gloed.
  const sunMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(420, 420),
    new THREE.MeshBasicMaterial({ map: glowTexture("255,214,150"), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.9 }),
  );
  sunMesh.rotation.order = "ZXY";
  sunMesh.visible = W.sunDisc;
  scene.add(sunMesh);

  // Verkeerslichten bij afslagen en de zwevende pijl met tekst.
  const lights = new THREE.Group();
  world.add(lights);
  const sign = W.sign === "card" ? buildCardSign(W.cardDark) : buildSign();
  world.add(sign.group);

  /* ---------------------------------------------- coördinaten */
  let origin: maplibregl.MercatorCoordinate | null = null;
  let scale = 1; // mercator-eenheden per meter
  const toLocal = (p: LngLat): [number, number] => {
    const m = maplibregl.MercatorCoordinate.fromLngLat(p, 0);
    return [(m.x - origin!.x) / scale, -(m.y - origin!.y) / scale];
  };

  /* ---------------------------------------------- plaatsing */
  let routeRef: RouteResult | null = null;
  let line: [number, number][] = [];
  let acc: number[] = [];
  let lastBuildAlong = -1e9;
  let lastBuildAt = 0;

  const pointAt = (d: number) => {
    let i = 1;
    while (i < acc.length - 1 && acc[i] < d) i++;
    const a = line[i - 1], b = line[i];
    const seg = acc[i] - acc[i - 1] || 1;
    const f = Math.max(0, Math.min(1, (d - acc[i - 1]) / seg));
    const x = a[0] + (b[0] - a[0]) * f, y = a[1] + (b[1] - a[1]) * f;
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const len = Math.hypot(dx, dy) || 1;
    return { x, y, fx: dx / len, fy: dy / len };
  };

  /** Gebouwen en wegen in de buurt (uit de al geladen kaarttegels) om niet in te planten. */
  const obstacles = (minX: number, minY: number, maxX: number, maxY: number, ll: [number, number, number, number]) => {
    const polys: [number, number][][] = [];
    const roads: [number, number][][] = [];
    const bridgeParts: { cls: string; pts: [number, number][] }[] = [];
    const inBox = (c: [number, number]) => c[0] > minX - 30 && c[0] < maxX + 30 && c[1] > minY - 30 && c[1] < maxY + 30;
    // Eerst grof op lengte/breedte (goedkoop), pas daarna omrekenen naar meters.
    const nearLL = (r: number[][]) => r.some((c) => c[0] > ll[0] && c[0] < ll[2] && c[1] > ll[1] && c[1] < ll[3]);
    try {
      for (const f of map.querySourceFeatures("openmaptiles", { sourceLayer: "building" })) {
        const g = f.geometry;
        const rings = g.type === "Polygon" ? [g.coordinates[0]] : g.type === "MultiPolygon" ? g.coordinates.map((p) => p[0]) : [];
        for (const r of rings) {
          if (!nearLL(r)) continue;
          const loc = r.map((c) => toLocal(c as LngLat));
          if (loc.some(inBox)) polys.push(loc);
        }
      }
      for (const f of map.querySourceFeatures("openmaptiles", { sourceLayer: "transportation" })) {
        const g = f.geometry;
        const lines = g.type === "LineString" ? [g.coordinates] : g.type === "MultiLineString" ? g.coordinates : [];
        const isBridge = f.properties?.brunnel === "bridge" && ROAD_W[f.properties?.class as string] != null;
        for (const l of lines) {
          if (!nearLL(l)) continue;
          const loc = l.map((c) => toLocal(c as LngLat));
          if (!loc.some(inBox)) continue;
          roads.push(loc);
          if (isBridge) bridgeParts.push({ cls: f.properties!.class as string, pts: loc });
        }
      }
    } catch {
      // Stijl nog niet klaar: dan zonder controle.
    }
    return { polys, roads, bridgeParts };
  };
  const insidePoly = (x: number, y: number, ring: [number, number][]) => {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i], [xj, yj] = ring[j];
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi || 1e-9) + xi) inside = !inside;
    }
    return inside;
  };
  const distToLine = (x: number, y: number, l: [number, number][]) => {
    let best = Infinity;
    for (let i = 1; i < l.length; i++) {
      const [ax, ay] = l[i - 1], [bx, by] = l[i];
      const dx = bx - ax, dy = by - ay;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
      best = Math.min(best, Math.hypot(ax + dx * t - x, ay + dy * t - y));
    }
    return best;
  };

  /* ---------------------------------------------- bruggen */
  interface Bridge { pts: [number, number][]; acc: number[]; hw: number; w: number; H: number; ramp: number; box: [number, number, number, number] }
  let bridges: Bridge[] = [];
  const bridgeMats = {
    road: new THREE.MeshLambertMaterial({ color: W.bridge.road, side: THREE.DoubleSide }),
    side: new THREE.MeshLambertMaterial({ color: W.bridge.side, side: THREE.DoubleSide }),
    mark: new THREE.MeshBasicMaterial({ color: W.bridge.mark }),
  };
  const bridgeMeshes = { road: new THREE.Mesh(new THREE.BufferGeometry(), bridgeMats.road), side: new THREE.Mesh(new THREE.BufferGeometry(), bridgeMats.side), mark: new THREE.Mesh(new THREE.BufferGeometry(), bridgeMats.mark) };
  for (const m of Object.values(bridgeMeshes)) {
    m.frustumCulled = false;
    world.add(m);
  }
  const routeOnBridge = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ color: W.route, side: THREE.DoubleSide }));
  routeOnBridge.frustumCulled = false;
  world.add(routeOnBridge);

  /** Hoogte van een brug op afstand s: rustige aanloop (zachte S-curve), vlak middenstuk. */
  const bridgeH = (b: Bridge, s: number) => {
    const L = b.acc[b.acc.length - 1];
    const t = Math.min(1, Math.max(0, Math.min(s, L - s) / b.ramp));
    return b.H * t * t * (3 - 2 * t);
  };
  /** Hoogte van het wegdek op (x, y): 0 op de grond, anders de brug. */
  const elevAt = (x: number, y: number) => {
    for (const b of bridges) {
      if (x < b.box[0] || x > b.box[2] || y < b.box[1] || y > b.box[3]) continue;
      let best = Infinity, at = 0;
      for (let i = 1; i < b.pts.length; i++) {
        const [ax, ay] = b.pts[i - 1], [bx, by] = b.pts[i];
        const dx = bx - ax, dy = by - ay;
        const len2 = dx * dx + dy * dy || 1;
        const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / len2));
        const d = Math.hypot(ax + dx * t - x, ay + dy * t - y);
        if (d < best) { best = d; at = b.acc[i - 1] + Math.sqrt(len2) * t; }
      }
      if (best < b.hw + 0.3) return bridgeH(b, at);
    }
    return 0;
  };

  /** Brugstukken uit de kaarttegels: dubbele weg, aan elkaar plakken (tegels knippen ze op). */
  const buildBridges = (parts: { cls: string; pts: [number, number][] }[]) => {
    const seen = new Set<string>();
    let segs = parts.filter((p) => {
      const k = `${p.cls}:${p.pts.map(([x, y]) => `${Math.round(x / 3)},${Math.round(y / 3)}`).join(";")}`;
      if (seen.has(k)) return false;
      seen.add(k);
      return p.pts.length > 1;
    }).map((p) => ({ cls: p.cls, pts: [...p.pts] }));
    const close = (a: [number, number], b: [number, number]) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 1.5;
    for (let merged = true; merged; ) {
      merged = false;
      outer: for (let i = 0; i < segs.length; i++) {
        for (let j = 0; j < segs.length; j++) {
          if (i === j || segs[i].cls !== segs[j].cls) continue;
          const A = segs[i].pts, B = segs[j].pts;
          let joined: [number, number][] | null = null;
          if (close(A[A.length - 1], B[0])) joined = [...A, ...B.slice(1)];
          else if (close(A[A.length - 1], B[B.length - 1])) joined = [...A, ...B.slice(0, -1).reverse()];
          else if (close(A[0], B[B.length - 1])) joined = [...B, ...A.slice(1)];
          else if (close(A[0], B[0])) joined = [...B.slice().reverse(), ...A.slice(1)];
          if (joined) {
            segs[i] = { cls: segs[i].cls, pts: joined };
            segs.splice(j, 1);
            merged = true;
            break outer;
          }
        }
      }
    }
    // Overlappende stukken (zelfde brug uit verschillende zoomniveaus): de langste houden.
    segs.sort((a, b) => b.pts.length - a.pts.length);
    segs = segs.filter((s, i) => !segs.slice(0, i).some((o) => o.cls === s.cls && s.pts.every((p) => o.pts.some((q) => close(p, q) || Math.hypot(p[0] - q[0], p[1] - q[1]) < 4))));

    bridges = segs.map((sg) => {
      const acc = [0];
      for (let i = 1; i < sg.pts.length; i++) acc.push(acc[i - 1] + Math.hypot(sg.pts[i][0] - sg.pts[i - 1][0], sg.pts[i][1] - sg.pts[i - 1][1]));
      const L = acc[acc.length - 1];
      const w = ROAD_W[sg.cls];
      const hw = w / 2 + (w >= 7 ? 3 : 1.2);
      const H = L < 25 ? 0.5 + L * 0.04 : Math.min(7, Math.max(2.6, L * 0.07));
      const xs = sg.pts.map((p) => p[0]), ys = sg.pts.map((p) => p[1]);
      return { pts: sg.pts, acc, hw, w, H, ramp: Math.min(L / 2, 42), box: [Math.min(...xs) - hw - 2, Math.min(...ys) - hw - 2, Math.max(...xs) + hw + 2, Math.max(...ys) + hw + 2] as [number, number, number, number] };
    });

    // Geometrie: wegdek, stoepen, zijkanten, borstwering, belijning en pijlers.
    const road: number[] = [], side: number[] = [], mark: number[] = [];
    const quad = (out: number[], a: number[], b: number[], c: number[], d: number[]) => out.push(...a, ...b, ...c, ...a, ...c, ...d);
    const box = (out: number[], cx: number, cy: number, ux: number, uy: number, len: number, wid: number, z0: number, z1: number) => {
      const vx = -uy, vy = ux;
      const P = (a: number, b: number, z: number) => [cx + ux * a + vx * b, cy + uy * a + vy * b, z];
      const c = [[-len / 2, -wid / 2], [len / 2, -wid / 2], [len / 2, wid / 2], [-len / 2, wid / 2]];
      for (let k = 0; k < 4; k++) {
        const [a1, b1] = c[k], [a2, b2] = c[(k + 1) % 4];
        quad(out, P(a1, b1, z0), P(a2, b2, z0), P(a2, b2, z1), P(a1, b1, z1));
      }
    };
    for (const b of bridges) {
      const L = b.acc[b.acc.length - 1];
      const step = 2;
      const samples: { x: number; y: number; nx: number; ny: number; h: number; s: number }[] = [];
      for (let sd = 0; sd <= L + 0.01; sd += Math.min(step, L - sd || step)) {
        let i = 1;
        while (i < b.acc.length - 1 && b.acc[i] < sd) i++;
        const [ax, ay] = b.pts[i - 1], [bx, by] = b.pts[i];
        const seg = b.acc[i] - b.acc[i - 1] || 1;
        const f = Math.max(0, Math.min(1, (sd - b.acc[i - 1]) / seg));
        const dx = (bx - ax) / seg, dy = (by - ay) / seg;
        samples.push({ x: ax + (bx - ax) * f, y: ay + (by - ay) * f, nx: dy, ny: -dx, h: bridgeH(b, sd), s: sd });
        if (sd >= L) break;
      }
      const T = 0.85; // dikte van het brugdek
      const PH = 0.95; // hoogte borstwering
      const PW = 0.28; // dikte borstwering
      for (let i = 1; i < samples.length; i++) {
        const p = samples[i - 1], q = samples[i];
        const at = (o: { x: number; y: number; nx: number; ny: number }, off: number, z: number) => [o.x + o.nx * off, o.y + o.ny * off, z];
        const rw = b.w / 2;
        // Wegdek en stoepen.
        quad(road, at(p, -rw, p.h), at(p, rw, p.h), at(q, rw, q.h), at(q, -rw, q.h));
        quad(side, at(p, rw, p.h + 0.12), at(p, b.hw, p.h + 0.12), at(q, b.hw, q.h + 0.12), at(q, rw, q.h + 0.12));
        quad(side, at(p, -b.hw, p.h + 0.12), at(p, -rw, p.h + 0.12), at(q, -rw, q.h + 0.12), at(q, -b.hw, q.h + 0.12));
        // Onderkant en zijkanten van het dek.
        quad(side, at(p, -b.hw, p.h - T), at(p, b.hw, p.h - T), at(q, b.hw, q.h - T), at(q, -b.hw, q.h - T));
        for (const sgn of [-1, 1]) {
          const e = sgn * b.hw;
          quad(side, at(p, e, p.h - T), at(q, e, q.h - T), at(q, e, q.h + PH), at(p, e, p.h + PH)); // buitenkant
          const ei = sgn * (b.hw - PW);
          quad(side, at(p, ei, p.h + 0.12), at(q, ei, q.h + 0.12), at(q, ei, q.h + PH), at(p, ei, p.h + PH)); // binnenkant
          quad(side, at(p, ei, p.h + PH), at(q, ei, q.h + PH), at(q, e, q.h + PH), at(p, e, p.h + PH)); // bovenkant
        }
        // Belijning: gestreepte (Strak) of dubbele gele (Avondstad) middenlijn, en witte kantlijnen.
        const mid = (p.s + q.s) / 2;
        if (W.bridge.doubleCenter) {
          for (const o of [-0.2, 0.2]) quad(mark, at(p, o - 0.07, p.h + 0.03), at(p, o + 0.07, p.h + 0.03), at(q, o + 0.07, q.h + 0.03), at(q, o - 0.07, q.h + 0.03));
        } else if (Math.floor(mid / 3) % 2 === 0) {
          quad(mark, at(p, -0.08, p.h + 0.03), at(p, 0.08, p.h + 0.03), at(q, 0.08, q.h + 0.03), at(q, -0.08, q.h + 0.03));
        }
        if (b.w >= 9) for (const sgn of [-1, 1]) {
          const o = sgn * (rw - 0.45);
          quad(mark, at(p, o - 0.07, p.h + 0.03), at(p, o + 0.07, p.h + 0.03), at(q, o + 0.07, q.h + 0.03), at(q, o - 0.07, q.h + 0.03));
        }
      }
      // Pijlers: om de 20 m waar de brug hoog genoeg is.
      for (const smp of samples) {
        if (smp.h < 1.8 || Math.round(smp.s) % 20 > 1) continue;
        box(side, smp.x, smp.y, -smp.ny, smp.nx, 1.3, b.hw * 1.3, 0, smp.h - T);
      }
    }
    const setGeo = (m: THREE.Mesh, v: number[]) => {
      m.geometry.dispose();
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(v, 3));
      g.computeVertexNormals();
      m.geometry = g;
    };
    setGeo(bridgeMeshes.road, road);
    setGeo(bridgeMeshes.side, side);
    setGeo(bridgeMeshes.mark, mark);
  };

  /** De gidslijn loopt mee over bruggen (op de rijstrook, net boven het wegdek). */
  const buildRouteOnBridges = (from: number, to: number) => {
    const v: number[] = [];
    if (bridges.length) {
      let prev: { x: number; y: number; nx: number; ny: number; e: number } | null = null;
      for (let d = from; d <= to; d += 1.5) {
        const p = pointAt(d);
        const nx = p.fy, ny = -p.fx;
        const x = p.x + nx * LANE_OFFSET, y = p.y + ny * LANE_OFFSET;
        const e = elevAt(x, y);
        const cur = { x, y, nx, ny, e };
        if (prev && prev.e > 0.15 && e > 0.15) {
          const w = 0.7;
          v.push(
            prev.x - prev.nx * w, prev.y - prev.ny * w, prev.e + 0.07, prev.x + prev.nx * w, prev.y + prev.ny * w, prev.e + 0.07, x + nx * w, y + ny * w, e + 0.07,
            prev.x - prev.nx * w, prev.y - prev.ny * w, prev.e + 0.07, x + nx * w, y + ny * w, e + 0.07, x - nx * w, y - ny * w, e + 0.07,
          );
        }
        prev = cur;
      }
    }
    routeOnBridge.geometry.dispose();
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(v, 3));
    routeOnBridge.geometry = g;
  };

  /* ---------------------------------------------- lichtbakens (stops en bestemming) */
  const beaconTex = (() => {
    const c = document.createElement("canvas");
    c.width = 4;
    c.height = 128;
    const ctx = c.getContext("2d")!;
    const g = ctx.createLinearGradient(0, 0, 0, 128);
    g.addColorStop(0, "rgba(255,255,255,0)");
    g.addColorStop(0.65, "rgba(255,255,255,0.35)");
    g.addColorStop(1, "rgba(255,255,255,0.9)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 4, 128);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  })();
  const beacons = new THREE.Group();
  world.add(beacons);
  let beaconKey = "";
  const beaconParts: { ring: THREE.Mesh; gem: THREE.Mesh }[] = [];
  const buildBeacons = (list: { coord: LngLat; color: string | number; big?: boolean }[]) => {
    const key = list.map((b) => `${b.coord[0].toFixed(5)},${b.coord[1].toFixed(5)}`).join("|");
    if (key === beaconKey) return;
    beaconKey = key;
    disposeTree(beacons);
    beacons.clear();
    beaconParts.length = 0;
    for (const b of list) {
      const [x, y] = toLocal(b.coord);
      const color = new THREE.Color(b.color);
      const g = new THREE.Group();
      g.position.set(x, y, 0);
      // Lichtzuil: onderaan fel, naar boven toe vervagend.
      const beam = new THREE.Mesh(
        new THREE.CylinderGeometry(b.big ? 1.3 : 0.9, b.big ? 1.3 : 0.9, 70, 28, 1, true).rotateX(Math.PI / 2).translate(0, 0, 35),
        new THREE.MeshBasicMaterial({ map: beaconTex, color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, opacity: 0.85 }),
      );
      g.add(beam);
      // Ring op de grond die zacht pulseert.
      const ring = new THREE.Mesh(new THREE.RingGeometry(2.2, 2.9, 48), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.8, depthWrite: false }));
      ring.position.z = 0.12;
      g.add(ring);
      // Draaiend icoontje boven de zuil.
      const gem = new THREE.Mesh(new THREE.OctahedronGeometry(b.big ? 1.6 : 1.1, 0), new THREE.MeshStandardMaterial({ color, roughness: 0.3, metalness: 0.2, emissive: color, emissiveIntensity: 0.35 }));
      gem.scale.set(1, 1, 1.5);
      gem.position.z = b.big ? 8 : 6;
      g.add(gem);
      beacons.add(g);
      beaconParts.push({ ring, gem });
    }
  };

  const tmpM = new THREE.Matrix4();
  const place = (along: number, route: RouteResult) => {
    const from = Math.max(0, along - 150);
    const to = Math.min(acc[acc.length - 1], along + 450);
    // Afslagpunten (daar geen bomen midden op de kruising).
    const turns = route.steps
      .filter((st) => st.type !== "depart" && st.type !== "arrive")
      .map((st) => acc[Math.min(st.geomIndex, acc.length - 1)])
      .filter((d) => d > from - 30 && d < to + 30);
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (let d = from; d <= to; d += 40) {
      const p = pointAt(d);
      minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x); minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y);
    }
    // Zelfde vak in lengte/breedte (met 40 m marge).
    const toLL = (x: number, y: number) => {
      const mc = new maplibregl.MercatorCoordinate(origin!.x + x * scale, origin!.y - y * scale, 0).toLngLat();
      return [mc.lng, mc.lat] as const;
    };
    const a = toLL(minX - 40, minY - 40), b = toLL(maxX + 40, maxY + 40);
    const { polys, roads, bridgeParts } = obstacles(minX, minY, maxX, maxY, [a[0], a[1], b[0], b[1]]);
    buildBridges(bridgeParts);
    buildRouteOnBridges(from, to);
    const free = (x: number, y: number, clearRoad: number) => {
      for (const r of polys) if (insidePoly(x, y, r)) return false;
      for (const l of roads) if (distToLine(x, y, l) < clearRoad) return false;
      return true;
    };

    const out: Placement = { poles: [], bushes: [], lamps: [], palms: [], trees: [], shadows: [] };
    // Elektriciteitspalen om de 46 m aan de linkerkant, met draden ertussen (alleen Avondstad).
    for (let k = Math.ceil(from / 46); W.utility && k * 46 <= to && out.poles.length < MAX; k++) {
      const d = k * 46 + 11;
      if (turns.some((t) => Math.abs(t - d) < 15)) continue;
      const p = pointAt(d);
      const nx = -p.fy, ny = p.fx; // links
      const x = p.x + nx * 8.6, y = p.y + ny * 8.6;
      if (!free(x, y, 3.5)) continue;
      const ang = Math.atan2(ny, nx); // dwarsarm haaks op de weg
      const m = new THREE.Matrix4().makeRotationZ(ang).setPosition(x, y, 0);
      const tops = [-0.9, 0, 0.9].map((o) => new THREE.Vector3(x + nx * o, y + ny * o, 8.95));
      out.poles.push({ m, tops });
      out.shadows.push(new THREE.Matrix4().makeScale(1, 1, 1).setPosition(x, y, 0.04));
    }
    // Struiken langs de rand, om de 9 m met toeval.
    for (let k = Math.ceil(from / 9); W.bushes && k * 9 <= to && out.bushes.length < MAX; k++) {
      for (const side of [-1, 1]) {
        const rnd = seeded(k * 104729 + (side > 0 ? 5 : 11));
        if (rnd() < 0.62) continue;
        const d = k * 9 + (rnd() - 0.5) * 5;
        if (turns.some((t) => Math.abs(t - d) < 14)) continue;
        const p = pointAt(d);
        const off = 6.6 + rnd() * 3;
        const nx = p.fy * side, ny = -p.fx * side;
        const x = p.x + nx * off, y = p.y + ny * off;
        if (!free(x, y, 3.6)) continue;
        const sc = 0.6 + rnd() * 0.6;
        const m = new THREE.Matrix4().makeRotationZ(rnd() * 6.3).scale(new THREE.Vector3(sc, sc * (0.8 + rnd() * 0.4), sc)).setPosition(x, y, 0);
        out.bushes.push({ m, color: new THREE.Color().setHSL(0.22 + rnd() * 0.07, 0.4 + rnd() * 0.2, (0.2 + rnd() * 0.08) * W.treeLight) });
        out.shadows.push(new THREE.Matrix4().makeScale(2.8 * sc, 2.8 * sc, 1).setPosition(x, y, 0.035));
      }
    }
    // Lantaarnpalen om de 36 m, afwisselend rechts en links, 6,5 m uit het midden.
    for (let k = Math.ceil(from / 36); k * 36 <= to && out.lamps.length < MAX; k++) {
      const d = k * 36;
      if (turns.some((t) => Math.abs(t - d) < 18)) continue;
      const p = pointAt(d);
      const side = k % 2 ? 1 : -1;
      const nx = p.fy * side, ny = -p.fx * side; // naar rechts (side=1) of links
      const x = p.x + nx * 6.5, y = p.y + ny * 6.5;
      if (!free(x, y, 3.2)) continue;
      // Arm wijst naar de weg (tegengesteld aan de normaal).
      const ang = Math.atan2(-ny, -nx);
      out.lamps.push(new THREE.Matrix4().makeRotationZ(ang).setPosition(x, y, 0));
      out.shadows.push(new THREE.Matrix4().makeScale(1.2, 1.2, 1).setPosition(x, y, 0.04));
    }
    // Bomen om de 19 m aan beide kanten, met wat toeval; palmen en loofbomen door elkaar.
    for (let k = Math.ceil(from / 19); k * 19 <= to; k++) {
      for (const side of [-1, 1]) {
        const rnd = seeded(k * 7919 + (side > 0 ? 17 : 3));
        if (rnd() > W.treeChance) continue;
        const d = k * 19 + (rnd() - 0.5) * 8;
        if (turns.some((t) => Math.abs(t - d) < 16)) continue;
        const p = pointAt(d);
        const off = 8.2 + rnd() * 3.5;
        const nx = p.fy * side, ny = -p.fx * side;
        const x = p.x + nx * off, y = p.y + ny * off;
        if (!free(x, y, 4)) continue;
        const rot = rnd() * Math.PI * 2;
        const s = 0.85 + rnd() * 0.4;
        if (W.palms && rnd() < 0.45) {
          if (out.palms.length >= MAX) continue;
          const lean = (rnd() - 0.5) * 0.12;
          const trunk = new THREE.Matrix4().makeRotationZ(rot).multiply(tmpM.makeRotationX(lean)).scale(new THREE.Vector3(s, s, s)).setPosition(x, y, 0);
          const top = new THREE.Vector3(0, 0, 9.5 * s).applyMatrix4(new THREE.Matrix4().makeRotationZ(rot).multiply(tmpM.makeRotationX(lean)));
          const crown = new THREE.Matrix4().makeRotationZ(rot).scale(new THREE.Vector3(s, s, s)).setPosition(x + top.x, y + top.y, top.z);
          out.palms.push({ trunk, crown });
          out.shadows.push(new THREE.Matrix4().makeScale(5 * s, 5 * s, 1).setPosition(x + top.x * 0.6, y + top.y * 0.6, 0.04));
        } else {
          if (out.trees.length >= MAX) continue;
          const m = new THREE.Matrix4().makeRotationZ(rot).scale(new THREE.Vector3(s, s, s)).setPosition(x, y, 0);
          const color =
            W.trees === "round"
              ? new THREE.Color().setHSL(0.27 + rnd() * 0.04, 0.32 + rnd() * 0.1, (0.5 + rnd() * 0.08) * W.treeLight) // zacht, licht groen
              : new THREE.Color().setHSL(0.24 + rnd() * 0.06, 0.45 + rnd() * 0.15, (0.24 + rnd() * 0.08) * W.treeLight);
          out.trees.push({ trunk: m, crown: m, color });
          out.shadows.push(new THREE.Matrix4().makeScale(6.5 * s, 6.5 * s, 1).setPosition(x, y, 0.04));
        }
      }
    }

    const fill = (mesh: THREE.InstancedMesh, mats: THREE.Matrix4[]) => {
      const n = Math.min(mats.length, mesh.instanceMatrix.count);
      for (let i = 0; i < n; i++) mesh.setMatrixAt(i, mats[i]);
      mesh.count = n;
      mesh.instanceMatrix.needsUpdate = true;
    };
    fill(lampPole, out.lamps);
    fill(lampArm, out.lamps);
    fill(lampHead, out.lamps);
    fill(lampCone, W.cones ? out.lamps : []);
    fill(lampPool, W.pools ? out.lamps : []);
    fill(utilPole, out.poles.map((p) => p.m));
    fill(utilArm, out.poles.map((p) => p.m));
    fill(utilIns, out.poles.map((p) => p.m));
    fill(bushes, out.bushes.map((b) => b.m));
    out.bushes.forEach((b, i) => bushes.setColorAt(i, b.color));
    if (bushes.instanceColor) bushes.instanceColor.needsUpdate = true;
    // Draden: doorhangend (kettinglijn benaderd met een sinus), tussen opeenvolgende palen.
    const wv: number[] = [];
    for (let i = 1; i < out.poles.length; i++) {
      const A = out.poles[i - 1].tops, B = out.poles[i].tops;
      if (A[1].distanceTo(B[1]) > 75) continue;
      for (let w = 0; w < 3; w++) {
        const segs = 10;
        for (let k = 0; k < segs; k++) {
          for (const f of [k / segs, (k + 1) / segs]) {
            const sag = Math.sin(Math.PI * f) * 0.75;
            wv.push(A[w].x + (B[w].x - A[w].x) * f, A[w].y + (B[w].y - A[w].y) * f, A[w].z + (B[w].z - A[w].z) * f - sag);
          }
        }
      }
    }
    wires.geometry.dispose();
    wires.geometry = new THREE.BufferGeometry();
    wires.geometry.setAttribute("position", new THREE.Float32BufferAttribute(wv, 3));
    fill(palmTrunk, out.palms.map((p) => p.trunk));
    fill(palmTop, out.palms.map((p) => p.crown));
    fill(treeTrunk, out.trees.map((p) => p.trunk));
    fill(treeTop, out.trees.map((p) => p.crown));
    out.trees.forEach((t, i) => treeTop.setColorAt(i, t.color));
    if (treeTop.instanceColor) treeTop.instanceColor.needsUpdate = true;
    fill(shadowMesh, out.shadows);
  };

  /** Verkeerslichten bij de komende afslagen (paal rechts, arm over de weg). */
  const placeLights = (route: RouteResult, along: number) => {
    lights.clear();
    const steps = route.steps.filter((st) => st.type === "turn" || st.type === "end of road" || st.type === "fork" || st.type === "new name");
    for (const st of steps) {
      const d = acc[Math.min(st.geomIndex, acc.length - 1)];
      if (d < along - 50 || d > along + 500) continue;
      const before = pointAt(Math.max(0, d - 14));
      lights.add(trafficLight(before.x + before.fy * 6, before.y - before.fx * 6, Math.atan2(-before.fx, before.fy)));
    }
  };

  /* ---------------------------------------------- per beeld */
  let state: DriveState | null = null;
  const t0 = performance.now();
  let lastFrame = t0;
  let carZ = 0;

  const update = (s: DriveState) => {
    state = s;
    if (s.route !== routeRef) {
      routeRef = s.route;
      const first = s.route.geometry.coordinates[0];
      origin = maplibregl.MercatorCoordinate.fromLngLat(first, 0);
      scale = origin.meterInMercatorCoordinateUnits();
      line = s.route.geometry.coordinates.map(toLocal);
      acc = [0];
      for (let i = 1; i < line.length; i++) acc.push(acc[i - 1] + Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]));
      lastBuildAlong = -1e9;
    }
    const along = s.along ?? lastBuildAlong;
    const now = performance.now();
    // Opnieuw plaatsen: na 60 m rijden, of elke 2,5 s (er kunnen nieuwe kaarttegels binnen zijn).
    if (s.along != null && (Math.abs(along - lastBuildAlong) > 60 || now - lastBuildAt > 2500)) {
      place(along, s.route);
      placeLights(s.route, along);
      lastBuildAlong = along;
      lastBuildAt = now;
    }
  };

  const layer: CustomLayerInterface = {
    id: "drive-3d",
    type: "custom",
    renderingMode: "3d",
    onAdd: (_map, gl) => {
      renderer = new THREE.WebGLRenderer({ canvas: map.getCanvas(), context: gl, antialias: true });
      renderer.autoClear = false;
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      // Omgeving voor weerspiegelingen in lak, chroom en ramen: de avondlucht.
      const pmrem = new THREE.PMREMGenerator(renderer);
      scene.environment = pmrem.fromEquirectangular(skyTexture(W.sky)).texture;
      scene.environmentRotation.set(Math.PI / 2, 0, 0); // onze "omhoog" is z
      scene.environmentIntensity = W.envIntensity;
      pmrem.dispose();
    },
    render: (_gl, opts) => {
      if (!renderer || !state || !origin) return;
      const s = state;
      // Auto op zijn plek (lokaal), wereld verschoven zodat de auto het nulpunt is.
      const [cx, cy] = toLocal(s.pos);
      // Zon: vaste richting (250°), 1 km weg, naar de auto gekeerd.
      const az = (250 * Math.PI) / 180;
      sunMesh.position.set(Math.sin(az) * 1000, Math.cos(az) * 1000, 60);
      // Vlak kijkt langs lokaal -y; draai die naar de auto (oorsprong).
      sunMesh.rotation.set(Math.PI / 2, 0, -az);

      // Rijgedrag: vering, duiken, hellen, trillen.
      const now = performance.now();
      const dt = Math.min(0.1, (now - lastFrame) / 1000);
      lastFrame = now;
      physics.step(car, dt, cx, cy, s.heading, (now - t0) / 1000);
      car.root.rotation.set(0, 0, (-s.heading * Math.PI) / 180);
      // Over een brug: de auto rijdt mee omhoog (vloeiend), en kantelt mee met de helling.
      const e = elevAt(cx, cy);
      carZ += (e - carZ) * (1 - Math.exp(-dt * 10));
      const h = (-s.heading * Math.PI) / 180;
      const ahead = elevAt(cx - Math.sin(h) * 2, cy + Math.cos(h) * 2);
      const behind = elevAt(cx + Math.sin(h) * 2, cy - Math.cos(h) * 2);
      car.root.position.z = carZ;
      car.root.rotation.x = Math.atan2(ahead - behind, 4);
      world.position.set(-cx, -cy, 0);

      // Lichtbakens: stops in hun eigen kleur, bestemming groter in rood.
      buildBeacons([
        ...(s.stops ?? []).map((b) => ({ coord: b.coord, color: b.color })),
        ...(s.destination ? [{ coord: s.destination, color: W.destination, big: true }] : []),
      ]);
      const tt = (performance.now() - t0) / 1000;
      for (const [i, bp] of beaconParts.entries()) {
        const k = 1 + 0.18 * Math.sin(tt * 2.4 + i);
        bp.ring.scale.set(k, k, 1);
        bp.gem.rotation.z = tt * 1.2 + i;
        bp.gem.position.z = (bp.gem.position.z > 7 ? 8 : 6) + Math.sin(tt * 1.6 + i) * 0.3;
      }

      // Zwevende pijl + tekst bij de volgende afslag.
      const t = (performance.now() - t0) / 1000;
      if (s.next && s.distToNext < 450 && line.length) {
        const st = s.next.step;
        const d = acc[Math.min(st.geomIndex, acc.length - 1)];
        const p = pointAt(Math.max(0, d - 2));
        sign.group.visible = true;
        // Groter op afstand (zoals een markering in een game), dichtbij normaal formaat.
        const dist = Math.hypot(p.x - cx, p.y - cy);
        const k = Math.max(1, Math.min(4, dist / 45));
        sign.group.scale.setScalar(k);
        // Game-pijl zweeft op en neer; het kaartje van Strak staat stil (rustiger lezen).
        const bob = W.sign === "game" ? Math.sin(t * 2.2) * 0.35 * k : 0;
        sign.group.position.set(p.x, p.y, 5.2 * k + bob);
        // Naar de auto gekeerd.
        // Het bord kijkt langs zijn lokale -y; draai die richting naar de auto.
        sign.group.rotation.set(0, 0, Math.atan2(cx - p.x, -(cy - p.y)));
        sign.setArrow(st);
        sign.setText(s.label, s.distLabel);
      } else sign.group.visible = false;

      // MapLibre-matrix × verschuiving naar de auto × meters → mercator.
      const anchor = maplibregl.MercatorCoordinate.fromLngLat(s.pos, 0);
      const m = new THREE.Matrix4().fromArray(opts.defaultProjectionData.mainMatrix as unknown as number[]);
      const l = new THREE.Matrix4().makeTranslation(anchor.x, anchor.y, 0).scale(new THREE.Vector3(scale, -scale, scale));
      camera.projectionMatrix = m.multiply(l);
      camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
      renderer.resetState();
      renderer.render(scene, camera);
      // Blijven tekenen: de vering en het trillen bewegen ook als de kaart stilstaat.
      map.triggerRepaint();
    },
    onRemove: () => {
      renderer?.dispose();
      renderer = null;
    },
  };

  return {
    layer,
    update,
    setCar,
    /** Hoogte van de auto (m): op een brug hoger dan 0. De camera gaat mee omhoog. */
    carElevation: () => carZ,
    dispose: () => disposeTree(scene),
  };
}

/* ------------------------------------------------------ verkeerslicht */

function trafficLight(x: number, y: number, ang: number): THREE.Group {
  const g = new THREE.Group();
  const metal = new THREE.MeshLambertMaterial({ color: 0x5c6670 });
  const box = new THREE.MeshLambertMaterial({ color: 0x23272b });
  const mast = new THREE.Mesh(pole(0.13, 0.17, 6.6, 8), metal);
  g.add(mast);
  // Arm over de weg (naar links, lokaal -x).
  const arm = new THREE.Mesh(new THREE.BoxGeometry(6.5, 0.14, 0.14), metal);
  arm.position.set(-3.25, 0, 6.4);
  g.add(arm);
  for (const ax of [-2.6, -5.6]) {
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.3, 1.0), box);
    head.position.set(ax, -0.05, 5.75);
    g.add(head);
    const cols = [0x4a1410, 0x4a3a10, 0x3dff6a];
    cols.forEach((c, i) => {
      const lamp = new THREE.Mesh(new THREE.CircleGeometry(0.11, 10), new THREE.MeshBasicMaterial({ color: c }));
      lamp.rotation.x = Math.PI / 2;
      lamp.position.set(ax, -0.21, 6.07 - i * 0.31);
      g.add(lamp);
    });
  }
  g.position.set(x, y, 0);
  g.rotation.z = ang;
  return g;
}

/* ------------------------------------------------------ afslagbord */

type Dir = "left" | "right" | "straight" | "uturn" | "slight-left" | "slight-right";

function dirOf(step: RouteStep): Dir {
  const m = step.modifier ?? "straight";
  if (m === "uturn") return "uturn";
  if (m.includes("slight")) return m.includes("left") ? "slight-left" : "slight-right";
  if (m.includes("left")) return "left";
  if (m.includes("right")) return "right";
  return "straight";
}

/**
 * Zwevende afslagpijl (goudgeel, met donkere rand) met daarboven een tekstbord:
 * "LINKS AF" en de afstand, in dikke witte letters met zwarte rand.
 */
function buildSign() {
  const group = new THREE.Group();
  const arrowHolder = new THREE.Group();
  arrowHolder.rotation.x = Math.PI / 2; // rechtop, naar de auto gekeerd
  group.add(arrowHolder);
  const gold = new THREE.MeshPhongMaterial({ color: 0xffc933, emissive: 0x6a4a00, specular: 0xffffff, shininess: 80 });
  const rim = new THREE.MeshBasicMaterial({ color: 0x1b1308 });
  const arrows: Partial<Record<Dir, THREE.Group>> = {};

  const makeArrow = (dir: Dir) => {
    const shape = new THREE.Shape();
    // Pijl naar boven (y), 2,4 m hoog.
    shape.moveTo(-0.32, -1.2);
    shape.lineTo(0.32, -1.2);
    shape.lineTo(0.32, 0.25);
    shape.lineTo(0.85, 0.25);
    shape.lineTo(0, 1.2);
    shape.lineTo(-0.85, 0.25);
    shape.lineTo(-0.32, 0.25);
    shape.closePath();
    const geo = new THREE.ExtrudeGeometry(shape, { depth: 0.25, bevelEnabled: true, bevelThickness: 0.06, bevelSize: 0.06, bevelSegments: 1 });
    geo.translate(0, 0, -0.125);
    const g = new THREE.Group();
    const front = new THREE.Mesh(geo, gold);
    const outline = new THREE.Mesh(geo, rim);
    outline.scale.set(1.12, 1.08, 0.8);
    outline.position.z = -0.05;
    g.add(outline, front);
    const rot: Record<Dir, number> = { straight: 0, left: Math.PI / 2, right: -Math.PI / 2, "slight-left": Math.PI / 4, "slight-right": -Math.PI / 4, uturn: Math.PI };
    g.rotation.z = rot[dir];
    return g;
  };

  // Tekstbord op een canvas.
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 192;
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const board = new THREE.Mesh(new THREE.PlaneGeometry(6, 2.25), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false }));
  board.rotation.x = Math.PI / 2;
  board.position.z = 2.7;
  group.add(board);

  let curDir: Dir | null = null;
  let curText = "";
  return {
    group,
    setArrow(step: RouteStep) {
      const d = dirOf(step);
      if (d === curDir) return;
      curDir = d;
      arrowHolder.clear();
      arrows[d] ??= makeArrow(d);
      arrowHolder.add(arrows[d]!);
    },
    setText(label: string, dist: string) {
      const key = `${label}|${dist}`;
      if (key === curText) return;
      curText = key;
      const ctx = canvas.getContext("2d")!;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.textAlign = "center";
      ctx.lineJoin = "round";
      const write = (text: string, y: number, size: number, fill: string) => {
        // Lettergrootte zo kiezen dat de tekst op het bord past.
        ctx.font = `900 ${size}px "Arial Black", "Helvetica Neue", Arial, sans-serif`;
        const w = ctx.measureText(text).width;
        if (w > 480) {
          size = Math.floor((size * 480) / w);
          ctx.font = `900 ${size}px "Arial Black", "Helvetica Neue", Arial, sans-serif`;
        }
        ctx.lineWidth = size * 0.2;
        ctx.strokeStyle = "#0d0a06";
        ctx.strokeText(text, 256, y);
        ctx.fillStyle = fill;
        ctx.fillText(text, 256, y);
      };
      write(label.toUpperCase(), 86, 66, "#ffffff");
      write(dist, 166, 54, "#ffd04a");
      tex.needsUpdate = true;
    },
  };
}

/* ------------------------------------------------------ afslagkaartje (Strak) */

/**
 * Strak: een wit, afgerond kaartje boven de afslag, met een groene cirkel met
 * pijl, de korte instructie en de afstand. Rustig en goed leesbaar, ook op afstand.
 */
function buildCardSign(darkCard = false) {
  const group = new THREE.Group();
  const canvas = document.createElement("canvas");
  canvas.width = 640;
  canvas.height = 200;
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  const card = new THREE.Mesh(new THREE.PlaneGeometry(6.4, 2), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false }));
  card.rotation.x = Math.PI / 2;
  card.position.z = 1;
  group.add(card);
  // Een dunne paal eronder, zodat het kaartje ergens "staat".
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 5.2, 8).rotateX(Math.PI / 2).translate(0, 0, -2.6), new THREE.MeshLambertMaterial({ color: 0xc4c8cd }));
  group.add(stem);

  let dir: Dir = "straight";
  let label = "";
  let dist = "";
  let key = "";
  const draw = () => {
    const k = `${dir}|${label}|${dist}`;
    if (k === key) return;
    key = k;
    const ctx = canvas.getContext("2d")!;
    ctx.clearRect(0, 0, 640, 200);
    // Kaart met zachte schaduw.
    ctx.shadowColor = "rgba(0,0,0,0.25)";
    ctx.shadowBlur = 18;
    ctx.shadowOffsetY = 6;
    ctx.fillStyle = darkCard ? "#1d2126" : "#ffffff";
    ctx.beginPath();
    ctx.roundRect(14, 10, 612, 170, 40);
    ctx.fill();
    ctx.shadowColor = "transparent";
    // Groene cirkel met pijl.
    ctx.fillStyle = darkCard ? "#1f9f72" : "#139168";
    ctx.beginPath();
    ctx.arc(100, 95, 62, 0, Math.PI * 2);
    ctx.fill();
    ctx.save();
    ctx.translate(100, 95);
    const rot: Record<Dir, number> = { straight: 0, left: -Math.PI / 2, right: Math.PI / 2, "slight-left": -Math.PI / 4, "slight-right": Math.PI / 4, uturn: Math.PI };
    ctx.rotate(rot[dir]);
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.moveTo(0, -40);
    ctx.lineTo(30, -6);
    ctx.lineTo(11, -6);
    ctx.lineTo(11, 36);
    ctx.lineTo(-11, 36);
    ctx.lineTo(-11, -6);
    ctx.lineTo(-30, -6);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    // Tekst: instructie en afstand.
    const fit = (text: string, weight: number, size: number, max: number) => {
      ctx.font = `${weight} ${size}px -apple-system, "SF Pro Display", "Helvetica Neue", Arial, sans-serif`;
      const w = ctx.measureText(text).width;
      if (w > max) ctx.font = `${weight} ${Math.floor((size * max) / w)}px -apple-system, "SF Pro Display", "Helvetica Neue", Arial, sans-serif`;
    };
    ctx.textAlign = "left";
    ctx.fillStyle = darkCard ? "#ffffff" : "#1b1f23";
    fit(label, 700, 56, 440);
    ctx.fillText(label, 186, 90);
    ctx.fillStyle = darkCard ? "#2fbf86" : "#139168";
    fit(dist, 700, 46, 440);
    ctx.fillText(dist, 186, 148);
    tex.needsUpdate = true;
  };
  return {
    group,
    setArrow(step: RouteStep) {
      dir = dirOf(step);
      draw();
    },
    setText(l: string, d: string) {
      label = l;
      dist = d;
      draw();
    },
  };
}
