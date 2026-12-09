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
export { LANE_OFFSET, offsetPoint } from "./lane";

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

/* ------------------------------------------------------------- modellen */

/** Sedan uit de jaren '80: zijprofiel uitgetrokken over de breedte, met ruiten, wielen en lampen. */
function buildCar(): THREE.Group {
  const car = new THREE.Group();
  const W = 1.84;
  // Zijprofiel (y = vooruit, z = omhoog), achterbumper → voorbumper.
  const profile = new THREE.Shape();
  const pts: [number, number][] = [
    [-2.45, 0.32], [-2.45, 0.78], [-2.3, 0.94], [-1.3, 0.97], [-0.78, 1.4], [0.42, 1.42], [1.02, 0.99], [2.3, 0.9], [2.45, 0.74], [2.45, 0.32],
  ];
  profile.moveTo(pts[0][0], pts[0][1]);
  for (const [a, b] of pts.slice(1)) profile.lineTo(a, b);
  profile.closePath();
  // Uittrekken langs z, daarna draaien: vorm-x → vooruit (y), vorm-y → omhoog (z), uittrek → breedte (x).
  const basis = new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1), new THREE.Vector3(1, 0, 0));
  const extrude = (shape: THREE.Shape, depth: number, bevel = 0.05) => {
    const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 2 });
    g.applyMatrix4(basis);
    g.translate(-depth / 2, 0, 0);
    return g;
  };
  const paint = new THREE.MeshPhongMaterial({ color: 0x46694c, specular: 0xb8a888, shininess: 80 });
  const body = new THREE.Mesh(extrude(profile, W - 0.1), paint);
  car.add(body);

  // Ruiten: het cabine-profiel iets breder, in donker glas.
  const glassShape = new THREE.Shape();
  // Iets groter dan de cabine, zodat het glas net buiten de carrosserie ligt.
  // Bovenrand onder de daklijn: het dak blijft in lakkleur, alleen de ramen zijn glas.
  const gp: [number, number][] = [[-1.42, 0.95], [-0.86, 1.34], [0.5, 1.36], [1.16, 0.95]];
  glassShape.moveTo(gp[0][0], gp[0][1]);
  for (const [a, b] of gp.slice(1)) glassShape.lineTo(a, b);
  glassShape.closePath();
  const glass = new THREE.MeshPhongMaterial({ color: 0x1b2026, specular: 0xffc58a, shininess: 120 });
  // Met dezelfde afgeronde rand als de carrosserie, plus een paar cm: dan ligt het glas er echt buiten.
  car.add(new THREE.Mesh(extrude(glassShape, W - 0.06, 0.07), glass));
  // B-stijl in lakkleur over het zijraam.
  const pillar = new THREE.Mesh(new THREE.BoxGeometry(W + 0.06, 0.14, 0.42), paint);
  pillar.position.set(0, -0.15, 1.18);
  car.add(pillar);

  // Bumpers (chroom), lampen en kenteken.
  const chrome = new THREE.MeshPhongMaterial({ color: 0xa7adb3, specular: 0xffffff, shininess: 90 });
  for (const y of [-2.56, 2.56]) {
    const b = new THREE.Mesh(new THREE.BoxGeometry(W + 0.06, 0.14, 0.17), chrome);
    b.position.set(0, y, 0.42);
    car.add(b);
  }
  const tail = new THREE.MeshBasicMaterial({ color: 0xff2a1a });
  const head = new THREE.MeshBasicMaterial({ color: 0xfff1c8 });
  for (const x of [-0.62, 0.62]) {
    const t = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.06, 0.18), tail);
    t.position.set(x, -2.53, 0.68);
    car.add(t);
    const h = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.05, 0.13), head);
    h.position.set(x, 2.53, 0.64);
    car.add(h);
  }
  const plate = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.03, 0.12), new THREE.MeshBasicMaterial({ color: 0xe9e3cf }));
  plate.position.set(0, -2.54, 0.6);
  // Donkere sierlijst onderlangs: geeft de carrosserie diepte.
  const trim = new THREE.MeshLambertMaterial({ color: 0x1d2420 });
  for (const x of [-(W / 2 + 0.005), W / 2 + 0.005]) {
    const strip = new THREE.Mesh(new THREE.BoxGeometry(0.04, 4.0, 0.12), trim);
    strip.position.set(x, 0, 0.42);
    car.add(strip);
  }
  // Achteruitkijkspiegels.
  for (const x of [-(W / 2 + 0.12), W / 2 + 0.12]) {
    const mirror = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.08, 0.1), paint);
    mirror.position.set(x, 0.95, 1.02);
    car.add(mirror);
  }
  car.add(plate);

  // Wielen: band + wieldop.
  const tyre = new THREE.MeshLambertMaterial({ color: 0x161616 });
  const cap = new THREE.MeshPhongMaterial({ color: 0x9aa0a6, shininess: 60 });
  const tyreG = new THREE.CylinderGeometry(0.33, 0.33, 0.24, 14);
  tyreG.rotateZ(Math.PI / 2);
  const capG = new THREE.CylinderGeometry(0.17, 0.17, 0.26, 10);
  capG.rotateZ(Math.PI / 2);
  for (const x of [-(W / 2 - 0.02), W / 2 - 0.02]) {
    for (const y of [-1.5, 1.45]) {
      const t = new THREE.Mesh(tyreG, tyre);
      t.position.set(x, y, 0.33);
      car.add(t);
      const c = new THREE.Mesh(capG, cap);
      c.position.set(x, y, 0.33);
      car.add(c);
    }
  }

  // Schaduw eronder.
  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(2.6, 5.6),
    new THREE.MeshBasicMaterial({ map: blobTexture(), transparent: true, depthWrite: false }),
  );
  shadow.position.z = 0.03;
  car.add(shadow);
  return car;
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
  lamps: THREE.Matrix4[];
  palms: { trunk: THREE.Matrix4; crown: THREE.Matrix4 }[];
  trees: { trunk: THREE.Matrix4; crown: THREE.Matrix4; color: THREE.Color }[];
  shadows: THREE.Matrix4[];
}

export function createDriveLayer(map: MLMap) {
  const scene = new THREE.Scene();
  const camera = new THREE.Camera();
  let renderer: THREE.WebGLRenderer | null = null;

  // Licht: warm, laag zonlicht van linksachter plus een zachte hemel.
  const hemi = new THREE.HemisphereLight(0xffe2b8, 0x5a4630, 1.6);
  hemi.position.set(0, 0, 1);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xffc27a, 2.2);
  sun.position.set(-0.8, -0.6, 0.7);
  scene.add(sun);

  // Wereld-groep (alles wat stilstaat), verschoven t.o.v. de auto.
  const world = new THREE.Group();
  scene.add(world);

  const car = buildCar();
  scene.add(car);

  const MAX = 420;
  const dark = new THREE.MeshLambertMaterial({ color: 0x3b4450 });
  // Lantaarnpaal: paal, arm naar de weg, lampkap die warm brandt.
  const lampPole = new THREE.InstancedMesh(pole(0.08, 0.12, 7.6), dark, MAX);
  const armG = new THREE.BoxGeometry(2.0, 0.09, 0.09);
  armG.translate(1.0, 0, 7.5);
  const lampArm = new THREE.InstancedMesh(armG, dark, MAX);
  const headG = new THREE.BoxGeometry(0.7, 0.32, 0.14);
  headG.translate(1.9, 0, 7.42);
  const lampHead = new THREE.InstancedMesh(headG, new THREE.MeshBasicMaterial({ color: 0xffd58a }), MAX);
  // Palm: slanke stam en kruin.
  const palmTrunk = new THREE.InstancedMesh(pole(0.16, 0.26, 9.5, 7), new THREE.MeshLambertMaterial({ color: 0x7a6248 }), MAX);
  const palmTop = new THREE.InstancedMesh(palmCrown(), new THREE.MeshLambertMaterial({ color: 0x4f7a32, flatShading: true }), MAX);
  // Loofboom: stam en een hoekige kruin (low-poly, zoals vroeger).
  const treeTrunk = new THREE.InstancedMesh(pole(0.18, 0.28, 3.4, 6), new THREE.MeshLambertMaterial({ color: 0x5d4632 }), MAX);
  const crownG = new THREE.IcosahedronGeometry(2.6, 0);
  crownG.scale(1, 1, 0.85);
  crownG.translate(0, 0, 4.6);
  const treeTop = new THREE.InstancedMesh(crownG, new THREE.MeshLambertMaterial({ color: 0xffffff, flatShading: true }), MAX);
  // Schaduwvlekken onder bomen en palen.
  const shadowMesh = new THREE.InstancedMesh(
    new THREE.PlaneGeometry(1, 1),
    new THREE.MeshBasicMaterial({ map: blobTexture(), transparent: true, depthWrite: false }),
    MAX * 2,
  );
  for (const m of [lampPole, lampArm, lampHead, palmTrunk, palmTop, treeTrunk, treeTop, shadowMesh]) {
    m.count = 0;
    m.frustumCulled = false;
    world.add(m);
  }

  // Verkeerslichten bij afslagen en de zwevende pijl met tekst.
  const lights = new THREE.Group();
  world.add(lights);
  const sign = buildSign();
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
        for (const l of lines) {
          if (!nearLL(l)) continue;
          const loc = l.map((c) => toLocal(c as LngLat));
          if (loc.some(inBox)) roads.push(loc);
        }
      }
    } catch {
      // Stijl nog niet klaar: dan zonder controle.
    }
    return { polys, roads };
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
    const { polys, roads } = obstacles(minX, minY, maxX, maxY, [a[0], a[1], b[0], b[1]]);
    const free = (x: number, y: number, clearRoad: number) => {
      for (const r of polys) if (insidePoly(x, y, r)) return false;
      for (const l of roads) if (distToLine(x, y, l) < clearRoad) return false;
      return true;
    };

    const out: Placement = { lamps: [], palms: [], trees: [], shadows: [] };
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
        if (rnd() < 0.35) continue;
        const d = k * 19 + (rnd() - 0.5) * 8;
        if (turns.some((t) => Math.abs(t - d) < 16)) continue;
        const p = pointAt(d);
        const off = 8.2 + rnd() * 3.5;
        const nx = p.fy * side, ny = -p.fx * side;
        const x = p.x + nx * off, y = p.y + ny * off;
        if (!free(x, y, 4)) continue;
        const rot = rnd() * Math.PI * 2;
        const s = 0.85 + rnd() * 0.4;
        if (rnd() < 0.45) {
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
          const color = new THREE.Color().setHSL(0.24 + rnd() * 0.06, 0.45 + rnd() * 0.15, 0.24 + rnd() * 0.08);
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
    },
    render: (_gl, opts) => {
      if (!renderer || !state || !origin) return;
      const s = state;
      // Auto op zijn plek (lokaal), wereld verschoven zodat de auto het nulpunt is.
      const [cx, cy] = toLocal(s.pos);
      car.position.set(0, 0, 0);
      car.rotation.set(0, 0, (-s.heading * Math.PI) / 180);
      world.position.set(-cx, -cy, 0);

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
        sign.group.position.set(p.x, p.y, 5.2 * k + Math.sin(t * 2.2) * 0.35 * k);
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
      // Pijl laten zweven: blijven tekenen zolang hij in beeld is.
      if (sign.group.visible) map.triggerRepaint();
    },
    onRemove: () => {
      renderer?.dispose();
      renderer = null;
    },
  };

  return {
    layer,
    update,
    dispose: () => {
      scene.traverse((o) => {
        const mesh = o as THREE.Mesh;
        mesh.geometry?.dispose?.();
        const mat = mesh.material as THREE.Material | THREE.Material[] | undefined;
        if (Array.isArray(mat)) mat.forEach((x) => x.dispose());
        else mat?.dispose?.();
      });
    },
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
