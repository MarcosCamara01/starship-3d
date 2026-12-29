import { Group, Mesh, Vector3, type BufferGeometry, type Material } from "three";
import { RADIUS } from "../../dimensions";
import type { Assembly } from "../../types";
import { baked, boltCircle, merge, mesh, polar, revolve, ring, stage, TAU, type P2 } from "../kit";
import type { Materials } from "../materials";
import { Callouts } from "../mechanisms/callouts";
import { finishes, type Finishes } from "../mechanisms/finishes";
import { PlanetaryStage, ringGear, splines } from "../mechanisms/gears";
import { ballSet, cageRatio, motorCasing, motorCover, motorRotor, motorStator, race, type BearingSpec, type MotorSpec } from "../mechanisms/motor";
import { Removable, Section, type SectionBuilder, type Wedge } from "../mechanisms/section";
import { arc, bend, block, bolts, circle, clip, hexagon, loft, plate, prism, rect, sectioned, type XZ } from "../mechanisms/solids";

/**
 * Built in the ship's frame: y along the hull and the hinge, x outboard, z windward. The flap folds
 * from +x towards -z. The finished machine is laid on its side so the hull becomes the base.
 */

/** Hinge axis to hull skin, along x. */
const STANDOFF = 0.62;
const HULL_AXIS = -(RADIUS + STANDOFF);
const HULL_ARC = (16.5 * Math.PI) / 180;
const HALF_LENGTH = 1.62;
const SKIN = 0.014;
const TILE = { pitch: 0.3, gap: 0.007, height: 0.038, lift: 0.005 } as const;

const FAIRING = 0.46;
/** The flap leaves the fairing between these azimuths. */
const MOUTH = { from: (60 * Math.PI) / 180, half: 0.61 } as const;
/** In the cutaway the fairing opens from the windward foot to here. */
const FAIRING_CUT = (128 * Math.PI) / 180;

const SHAFT = { radius: 0.105, bore: 0.055, half: 0.785 } as const;
const HULL_LUGS = [-0.42, 0, 0.42];
const FLAP_LUGS = [-0.21, 0.21];
const LUG = 0.1;

const FLAP = { root: 0.5, tip: 1.62, half: 0.58, rootDepth: 0.34, tipDepth: 0.25, skin: 0.012 } as const;
const WINDOW = { x0: 0.74, y1: 0.06 } as const;
const depthAt = (x: number) => FLAP.rootDepth + ((FLAP.tipDepth - FLAP.rootDepth) * (x - FLAP.root)) / (FLAP.tip - FLAP.root);

const DRIVE = { start: 0.63, radius: 0.36 } as const;
const MAIN_BEARING: BearingSpec = { inner: SHAFT.radius + 0.012, outer: 0.2, y0: 0.655, y1: 0.705, balls: 14 };
const LUG_BEARING = { inner: SHAFT.radius + 0.001, outer: 0.158, y0: -0.036, y1: 0.036, balls: 16 };
const MOTOR: MotorSpec = { radius: DRIVE.radius, y0: 1.1, y1: 1.44, shaft: 0.032, slots: 18, poles: 16 };

const REAR_BEARING: BearingSpec = { inner: MOTOR.shaft, outer: 0.068, y0: MOTOR.y1 - 0.052, y1: MOTOR.y1 - 0.026, balls: 11 };

const WEDGE_WIDTH = (100 * Math.PI) / 180;
/** Lines the section planes up with the tips of the 72 ring-gear teeth. */
const WEDGE_AZIMUTH = (32.5 * Math.PI) / 180;

type Map3 = (x: number, y: number, z: number) => Vector3;

/** Hex tiles over a rectangle, clipped at its edges, then carried onto a surface by `map`. */
function tileField(x0: number, x1: number, z0: number, z1: number, map: Map3, keep: (x: number, z: number) => boolean = () => true): BufferGeometry {
  const row = (TILE.pitch * Math.sqrt(3)) / 2;
  const tiles: BufferGeometry[] = [];
  const g = TILE.gap / 2;
  for (let r = Math.floor(z0 / row) - 1; r <= Math.ceil(z1 / row) + 1; r++) {
    for (let c = Math.floor(x0 / TILE.pitch) - 1; c <= Math.ceil(x1 / TILE.pitch) + 1; c++) {
      const x = (c + (r % 2 ? 0.5 : 0)) * TILE.pitch;
      const z = r * row;
      if (!keep(x, z)) continue;
      let tile = hexagon(TILE.pitch - TILE.gap, x, z);
      tile = clip(clip(clip(clip(tile, 1, 0, x1 - g), -1, 0, g - x0), 0, 1, z1 - g), 0, -1, g - z0);
      const xs = tile.map((p) => p[0]);
      const zs = tile.map((p) => p[1]);
      if (tile.length < 3 || Math.max(...xs) - Math.min(...xs) < 0.05 || Math.max(...zs) - Math.min(...zs) < 0.05) continue;
      tiles.push(bend(loft(tile, [[0, TILE.lift], [0, TILE.lift + TILE.height - 0.005], [0.005, TILE.lift + TILE.height]]), map));
    }
  }
  return merge(tiles);
}

const hullPoint = (azimuth: number, r: number): XZ => {
  const p = polar(azimuth, r);
  return [p.x + HULL_AXIS, p.z];
};
/** Height of the hull's outer face at a windward offset z. */
const hullX = (z: number) => HULL_AXIS + Math.sqrt(RADIUS * RADIUS - z * z);

function buildHull(m: Finishes): Group {
  const g = new Group();
  const path = (r: number) => arc(r, Math.PI / 2 - HULL_ARC, Math.PI / 2 + HULL_ARC, 36, HULL_AXIS, 0);
  g.add(sectioned(plate(path(RADIUS), SKIN, -HALF_LENGTH, HALF_LENGTH), m.skin, m.cutFace));

  // Ring frames: web plus inner cap, standing on the inside of the skin.
  for (const y of [-1.2, -0.42, 0.42, 1.2]) {
    const inside = RADIUS - SKIN - 0.001;
    g.add(mesh(plate(path(inside), 0.1, y - 0.004, y + 0.004), m.stringer));
    g.add(mesh(plate(path(inside - 0.1), 0.006, y - 0.004, y + 0.05), m.stringer));
  }
  for (const a of [-13, -8, -3, 3, 8, 13]) {
    const [x, z] = hullPoint(Math.PI / 2 + (a * Math.PI) / 180, RADIUS - SKIN - 0.001);
    const hat: XZ[] = [[0.045, 0], [0.024, 0], [0.015, -0.036], [-0.015, -0.036], [-0.024, 0], [-0.045, 0]];
    for (const [y0, y1] of [[-HALF_LENGTH, -1.206], [-1.148, -0.426], [-0.368, 0.414], [0.472, 1.194], [1.252, HALF_LENGTH]] as const) {
      const cut = y0 === -HALF_LENGTH ? (["y0"] as const) : y1 === HALF_LENGTH ? (["y1"] as const) : [];
      const s = sectioned(plate(hat, 0.0025, y0, y1, cut), m.stringer, m.cutFace);
      s.position.set(x, 0, z);
      s.rotation.y = Math.PI / 2 + (a * Math.PI) / 180;
      s.scale.x = -1;
      g.add(s);
    }
  }

  // Tiles from the windward edge of the slice up to the foot of the fairing.
  const reach = HULL_ARC * RADIUS;
  g.add(
    mesh(
      tileField(-HALF_LENGTH, HALF_LENGTH, FAIRING + 0.075, reach, (x, y, z) => {
        const [px, pz] = hullPoint(Math.PI / 2 - z / RADIUS, RADIUS + y);
        return new Vector3(px, -x, pz);
      }),
      m.blackGlaze,
    ),
  );
  return g;
}

/** Hull-side half of a hinge knuckle: pedestal, half eye and bearing-cap joint at x = 0. */
function buildSaddle(m: Finishes, eye: number, half: number): Group {
  const g = new Group();
  const foot = hullX(0) + 0.022;
  const contour: XZ[] = [
    ...arc(eye, 0, 0, 1).slice(0, 1),
    [0, half],
    [-0.03, half],
    [foot, half + 0.12],
    [foot, -half - 0.12],
    [-0.03, -half],
    [0, -half],
    ...arc(eye, Math.PI, TAU, 28),
  ];
  g.add(mesh(prism(contour, -LUG / 2, LUG / 2, { bevel: 0.004 }), m.forged));
  g.add(block([0.018, LUG + 0.11, half * 2 + 0.34], m.forged, [hullX(0) + 0.0125, 0, 0], 0.003));
  const feet = [-1, 1].flatMap((a) => [-1, 1].map((b) => new Vector3(hullX(0) + 0.0215, a * (LUG / 2 + 0.028), b * (half + 0.13))));
  g.add(bolts(feet, new Vector3(1, 0, 0), 0.013, m.forged));
  return g;
}

/** Outboard half of the eye, bolted down on the joint. */
function buildCap(m: Finishes, eye: number, half: number): Group {
  const g = new Group();
  const contour: XZ[] = [
    ...arc(eye, Math.PI, 0, 28),
    [0.001, half],
    [0.05, half],
    // Flat landings for the bolt heads.
    [0.05, half - 0.042],
    ...arc(eye + 0.05, 0.42, Math.PI - 0.42, 20),
    [0.05, 0.042 - half],
    [0.05, -half],
    [0.001, -half],
  ].map(([x = 0, z = 0]): XZ => [Math.max(x, 0.001), z]);
  g.add(mesh(prism(contour, -LUG / 2, LUG / 2, { bevel: 0.004 }), m.forged));
  const heads = [-1, 1].flatMap((a) => [-1, 1].map((b) => new Vector3(0.05, a * 0.024, b * (half - 0.02))));
  g.add(bolts(heads, new Vector3(1, 0, 0), 0.011, m.forged));
  return g;
}

const seg = (z: number, x: number): XZ => [x, z];
/** Fairing section from the windward foot, over the hinge, to the leeward foot. */
const fairingPath = (from: "foot" | number, to: "foot" | number): XZ[] => {
  const foot = hullX(FAIRING) + 0.004;
  const a = from === "foot" ? 0 : from;
  const b = to === "foot" ? Math.PI : to;
  const curve = arc(FAIRING, a, b, Math.max(4, Math.round((b - a) * 16)));
  return [...(from === "foot" ? [seg(FAIRING, foot)] : []), ...curve, ...(to === "foot" ? [seg(-FAIRING, foot)] : [])];
};

/** Rows of narrow fairing tiles following the skin. */
function fairingTiles(m: Finishes, to: number, y0: number, y1: number): Mesh {
  const foot = hullX(FAIRING) + 0.03;
  const parts: BufferGeometry[] = [];
  const count = Math.max(1, Math.round((y1 - y0) / 0.26));
  const pitch = (y1 - y0) / count;
  const r = FAIRING + TILE.lift + 0.03;
  const step = (15.5 * Math.PI) / 180;
  const rows: XZ[][] = [];
  const straight = 3;
  for (let i = 0; i < straight; i++) {
    const h = (0 - foot) / straight;
    rows.push([[foot + h * i + 0.003, r], [foot + h * (i + 1) - 0.003, r]]);
  }
  const bands = Math.floor((to - 0.02) / step);
  for (let i = 0; i < bands; i++) rows.push(arc(r, i * step + 0.007, (i + 1) * step - 0.007, 4));
  rows.forEach((row, k) => {
    for (let i = -1; i < count; i++) {
      const shift = k % 2 ? 0.5 : 0;
      const a = Math.max(y0, y0 + (i + shift) * pitch) + 0.003;
      const b = Math.min(y1, y0 + (i + shift + 1) * pitch) - 0.003;
      if (b - a > 0.02) parts.push(plate(row, 0.03, a, b));
    }
  });
  return mesh(merge(parts), m.blackGlaze);
}

/** Clamshell over the hinge. It opens at the crest; the cutaway also takes the crown past it. */
function buildFairing(m: Finishes) {
  const front = new Group();
  const crown = new Group();
  const back = new Group();
  const ends = [new Group(), new Group()] as const;
  const crest = Math.PI / 2;
  /** Only the edge at FAIRING_CUT is a section. The rest are the mouth, the crest joint and the feet. */
  const skin = (path: XZ[], y0: number, y1: number, cut: readonly ("start" | "end")[] = []) => sectioned(plate(path, 0.01, y0, y1, cut), m.skin, m.cutFace);
  const hoop = (from: number, to: number, y: number) =>
    mesh(plate(arc(FAIRING - 0.0105, from, to, 20), 0.045, y - 0.004, y + 0.004), m.sheet);
  for (const side of [-1, 1] as const) {
    const [y0, y1] = side === 1 ? [MOUTH.half, HALF_LENGTH - 0.03] : [-HALF_LENGTH + 0.03, -MOUTH.half];
    front.add(skin(fairingPath("foot", crest), y0, y1), fairingTiles(m, crest, y0, y1));
    crown.add(skin(fairingPath(crest, FAIRING_CUT), y0, y1, ["end"]));
    back.add(skin(fairingPath(FAIRING_CUT, "foot"), y0, y1, ["start"]));
    // Edge frame where the flap comes through.
    const y = side * (MOUTH.half + 0.006);
    front.add(hoop(0.05, crest, y));
    crown.add(hoop(crest, FAIRING_CUT, y));
    back.add(hoop(FAIRING_CUT, Math.PI * 1.02, y));

    const end = ends[side === 1 ? 1 : 0];
    const at = side * (HALF_LENGTH - 0.024);
    const outline = [...fairingPath("foot", "foot"), seg(-FAIRING, hullX(0) + 0.012), seg(FAIRING, hullX(0) + 0.012)];
    end.add(mesh(prism(outline, at - 0.0055, at + 0.0055), m.sheet));
    const rim = arc(FAIRING - 0.03, 0, Math.PI, 14).map(([x, z]) => new Vector3(x, at + side * 0.0055, z));
    for (const x of [-0.13, -0.26, -0.39, -0.52]) for (const z of [-1, 1]) rim.push(new Vector3(x, at + side * 0.0055, z * (FAIRING - 0.03)));
    end.add(bolts(rim, new Vector3(0, side, 0), 0.011, m.machined));
    const lid = new Group();
    lid.add(mesh(prism(circle(0.2, 40), 0, 0.012, { bevel: 0.002 }), m.machined), boltCircle(10, 0.175, 0.009, 0.012, m.machined));
    if (side === -1) lid.rotation.x = Math.PI;
    lid.position.y = at + side * 0.0062;
    end.add(lid);
  }
  front.add(skin(fairingPath("foot", MOUTH.from), -MOUTH.half, MOUTH.half), fairingTiles(m, MOUTH.from, -MOUTH.half, MOUTH.half));
  return { front, crown, back, ends };
}

function buildFlap(m: Finishes) {
  const kept = new Group();
  const panel = new Group();
  const { root, tip, half, skin } = FLAP;
  const face = (x0: number, x1: number, y0: number, y1: number, side: 1 | -1, material: Material) => {
    const path: XZ[] = [
      [x0, (side * depthAt(x0)) / 2],
      [x1, (side * depthAt(x1)) / 2],
    ];
    return sectioned(plate(side === 1 ? path : path.reverse(), skin, y0, y1), material, m.cutFace);
  };
  kept.add(face(root, tip, -half, half, -1, m.sheet));
  kept.add(face(root, WINDOW.x0, -half, half, 1, m.sheet), face(WINDOW.x0, tip, WINDOW.y1, half, 1, m.sheet));
  panel.add(face(WINDOW.x0, tip, -half, WINDOW.y1, 1, m.sheet));

  // Spars run along the hinge; ribs run outboard between them with flanged lightening holes.
  const inner = (x: number) => depthAt(x) / 2 - skin - 0.0015;
  const spars = [root + 0.006, 0.86, 1.22, tip - 0.05];
  spars.forEach((x, i) => {
    const t = i === 0 ? 0.022 : 0.009;
    const h = inner(x + t);
    kept.add(mesh(prism(rect(x, x + t, -h, h), -half + 0.002, half - 0.002), m.stringer));
    if (i > 0) {
      for (const s of [-1, 1] as const) {
        kept.add(mesh(prism(rect(x + t + 0.0005, x + t + 0.04, s === 1 ? h - 0.007 : -h, s === 1 ? h : -h + 0.007), -half + 0.002, half - 0.002), m.stringer));
      }
    }
  });
  for (const y of [-0.36, 0, 0.36]) {
    for (let i = 0; i < spars.length - 1; i++) {
      const a = (spars[i] ?? 0) + (i === 0 ? 0.024 : 0.042);
      const b = (spars[i + 1] ?? 0) - 0.002;
      const web: XZ[] = [[a, -inner(a)], [b, -inner(b)], [b, inner(b)], [a, inner(a)]];
      const centre = (a + b) / 2;
      const r = Math.min(inner(centre) * 0.62, (b - a) * 0.36);
      const m0 = prism(web, y - 0.0035, y + 0.0035, { holes: [circle(r, 32, centre, 0)] });
      kept.add(mesh(m0, m.stringer));
      kept.add(mesh(revolve(ring(r - 0.004, r + 0.001, y + 0.0037, y + 0.018), { segments: 40 }), m.stringer, [centre, 0, 0]));
    }
  }
  // Tip-side closing rib and rivet lines on the leeward skin.
  const rivets: Vector3[] = [];
  for (const x of [0.88, 1.24, 1.595, 0.522]) for (let y = -0.54; y <= 0.55; y += 0.06) rivets.push(new Vector3(x, y, -depthAt(x) / 2));
  kept.add(bolts(rivets, new Vector3(0, 0, -1), 0.005, m.stringer));

  const surface: Map3 = (x, y, z) => new Vector3(x, -z, depthAt(x) / 2 + y);
  const inWindow = (x: number, z: number) => x > WINDOW.x0 + 0.02 && -z < WINDOW.y1 - 0.08;
  const field = (keep: (x: number, z: number) => boolean) => tileField(root, tip, -half, half, surface, keep);
  kept.add(mesh(field((x, z) => !inWindow(x, z)), m.blackGlaze));
  panel.add(mesh(field(inWindow), m.blackGlaze));

  // Root lugs: the outboard half of each eye is one piece with the flap.
  for (const y of FLAP_LUGS) {
    const eye = SHAFT.radius + 0.008;
    const contour: XZ[] = [
      ...arc(eye, Math.PI, 0, 28),
      [0, 0.2],
      [0.06, 0.2],
      [root - 0.03, 0.12],
      [root + 0.004, 0.12],
      [root + 0.004, -0.12],
      [root - 0.03, -0.12],
      [0.06, -0.2],
      [0, -0.2],
    ].map(([x = 0, z = 0]): XZ => [Math.max(x, 0.001), z]);
    const lug = new Group();
    lug.add(mesh(prism(contour, -LUG / 2, LUG / 2, { bevel: 0.004, holes: [circle(0.055, 28, 0.29, 0)] }), m.sheet));
    lug.position.y = y;
    kept.add(lug);
  }

  // Curved apron that keeps the mouth of the fairing closed as the flap folds.
  const apron = sectioned(plate(arc(FAIRING - 0.075, MOUTH.from - Math.PI / 2 - 0.05, (72 * Math.PI) / 180, 32), 0.008, -half, half), m.sheet, m.cutFace);
  panel.add(apron);
  for (const y of [-half + 0.006, half - 0.006]) {
    panel.add(mesh(prism([[0.362, 0.116], [0.283, 0.09], [root + 0.002, 0.04], [root + 0.002, 0.15]], y - 0.004, y + 0.004), m.stringer));
    const web: XZ[] = [
      ...arc(FAIRING - 0.085, (72 * Math.PI) / 180, (30 * Math.PI) / 180, 8),
      ...arc(0.3, (30 * Math.PI) / 180, (72 * Math.PI) / 180, 8),
    ];
    panel.add(mesh(prism(web, y - 0.004, y + 0.004), m.stringer));
  }
  return { kept, panel };
}

/** Lower cap that clamps the flap to the shaft splines. */
function buildClamp(m: Finishes): Group {
  const g = new Group();
  const eye = SHAFT.radius + 0.008;
  const contour: XZ[] = [
    [-0.001, 0.2],
    [-0.001, eye],
    ...arc(eye, TAU, Math.PI, 28).map(([x, z]): XZ => [Math.min(x, -0.001), z]),
    [-0.001, -0.2],
    [-0.05, -0.2],
    [-0.05, -0.16],
    ...arc(eye + 0.05, Math.PI + 0.45, TAU - 0.45, 20),
    [-0.05, 0.16],
    [-0.05, 0.2],
  ];
  g.add(mesh(prism(contour, -LUG / 2, LUG / 2, { bevel: 0.004 }), m.sheet));
  const heads = [-1, 1].flatMap((a) => [-1, 1].map((b) => new Vector3(-0.05, a * 0.024, b * 0.18)));
  g.add(bolts(heads, new Vector3(-1, 0, 0), 0.011, m.sheet));
  return g;
}

function buildShaft(m: Finishes): Group {
  const g = new Group();
  const { radius, bore, half } = SHAFT;
  const p: P2[] = [
    [bore, -half],
    [radius - 0.022, -half],
    [radius - 0.018, -half + 0.004],
    [radius - 0.018, -0.713],
    [radius, -0.708],
    [radius, 0.708],
    [radius - 0.018, 0.713],
    [radius - 0.018, half - 0.004],
    [radius - 0.022, half],
    [bore, half],
  ];
  g.add(mesh(revolve(p, { segments: 72 }), m.machined));
  for (const y of FLAP_LUGS) g.add(mesh(splines(36, radius, 0.0065, y - 0.062, y + 0.062), m.machined));
  for (const s of [-1, 1]) {
    const [a, b] = s === 1 ? [0.716, half - 0.004] : [-half + 0.004, -0.716];
    g.add(mesh(splines(28, radius - 0.018, 0.007, a, b), m.machined));
    g.add(mesh(revolve(ring(radius + 0.0005, radius + 0.03, s === 1 ? 0.6 : -0.64, s === 1 ? 0.64 : -0.6)), m.bearing));
  }
  return baked(g);
}

/** Motor, two epicyclic stages and the bearing that carries them, on one axis from y = DRIVE.start outwards. */
class DriveUnit {
  readonly root = new Group();
  readonly parts: Record<"front" | "output" | "sun" | "ring" | "input" | "pinion" | "casing" | "stator" | "rotor" | "cover", Group>;
  private readonly sections: Section[];
  private readonly inner: Group[];
  private readonly second: PlanetaryStage;
  private readonly first: PlanetaryStage;
  private readonly balls: Mesh;
  private readonly rearBalls: Mesh;

  /** `separable` keeps the casings apart for the exploded view; otherwise they share one set of meshes. */
  constructor(m: Finishes, wedgeAzimuth: number, separable: boolean) {
    const wedge: Wedge = { center: wedgeAzimuth, width: WEDGE_WIDTH };
    const { radius: R } = DRIVE;
    const wallIn = 0.325;
    this.second = new PlanetaryStage({ sun: 18, planet: 27, planets: 3, module: 0.0084, y0: 0.824, y1: 0.914, plate: 0.028 }, m, 0.045, [
      // Splined eye that sits on the hinge shaft.
      mesh(revolve(ring(SHAFT.radius - 0.009, 0.135, 0.714, 0.7895)), m.castDark),
    ]);
    this.first = new PlanetaryStage({ sun: 18, planet: 27, planets: 3, module: 0.0084, y0: 0.971, y1: 1.031, plate: 0.02 }, m, MOTOR.shaft - 0.0005, [
      // Quill that carries the second sun.
      mesh(revolve(ring(0.02, 0.0445, 0.84, 0.95), { segments: 40 }), m.castDark),
    ]);
    this.first.sun.add(mesh(revolve(ring(0.012, MOTOR.shaft, 0.976, 1.084), { segments: 40 }), m.titanium));

    const front = (b: SectionBuilder) => {
      b.solid([[0.202, 0.64], [0.3, 0.64], [R, 0.66], [R, 0.735], [wallIn, 0.735], [wallIn, 0.72], [0.23, 0.712], [0.202, 0.707]], m.castDark, m.cutFace);
      b.solid(race(MAIN_BEARING, -1), m.bearing, m.bearing, 64);
      b.around(18, wedge.center - WEDGE_WIDTH / 2 + 0.17, () => bolts([new Vector3(0, 0.64, 0.255)], new Vector3(0, -1, 0), 0.009, m.castDark));
    };
    const ringCase = (b: SectionBuilder) => {
      b.solid([[wallIn, 0.7365], [R, 0.7365], [R, 1.06], [0.29, 1.06], [0.29, 1.045], [wallIn, 1.04]], m.machined, m.cutFace);
      for (const y of [0.7365, 1.032]) b.solid(ring(R + 0.0005, R + 0.022, y, y + 0.028), m.machined, m.cutFace);
      for (const [s, y0, y1] of [[this.second, 0.821, 0.917], [this.first, 0.968, 1.034]] as const) {
        b.split((from, sweep) => ringGear({ ...s.ring, y0, y1 }, wallIn - 0.0005, from, sweep, m.titanium, m.cutFace));
      }
      b.around(24, wedge.center - WEDGE_WIDTH / 2 + 0.13, () => bolts([new Vector3(0, 0.7645, R + 0.011)], new Vector3(0, 1, 0), 0.007, m.machined));
    };
    const casing = (b: SectionBuilder) => {
      motorCasing(b, MOTOR, m);
      b.solid([[0.05, 1.064], [R, 1.064], [R, 1.0985], [R * 0.9, 1.0985], [R * 0.9, 1.08], [0.05, 1.08]], m.castDark, m.cutFace);
    };
    const stator = (b: SectionBuilder) => motorStator(b, MOTOR, m);
    const builders = [front, ringCase, casing, stator];
    this.sections = separable
      ? builders.map((build) => new Section(wedge, 0.3, build))
      : [new Section(wedge, 0.3, (b) => builders.forEach((build) => build(b)))];

    const rotor = new Group().add(motorRotor(MOTOR, m), mesh(revolve(ring(0, MOTOR.shaft - 0.0005, 1.085, MOTOR.y1 - 0.02), { segments: 40 }), m.titanium));
    rotor.add(mesh(revolve(race(REAR_BEARING, 1), { segments: 48 }), m.bearing));
    const cover = new Group().add(motorCover(MOTOR, m));
    cover.add(mesh(revolve(ring(0.0685, 0.09, MOTOR.y1 - 0.055, MOTOR.y1 + 0.003), { segments: 48 }), m.machined));
    cover.add(mesh(revolve(race(REAR_BEARING, -1), { segments: 48 }), m.bearing));
    this.balls = mesh(ballSet(MAIN_BEARING), m.bearing);
    this.rearBalls = mesh(ballSet(REAR_BEARING), m.bearing);

    const [a, b, c, d] = this.sections;
    this.parts = {
      front: new Group().add(this.balls, ...(a ? [a.group] : [])),
      output: new Group().add(this.second.carrier, this.second.planets.group),
      sun: this.second.sun,
      ring: b?.group ?? new Group(),
      input: new Group().add(this.first.carrier, this.first.planets.group),
      pinion: this.first.sun,
      casing: c?.group ?? new Group(),
      stator: d?.group ?? new Group(),
      rotor: baked(rotor),
      cover: new Group().add(baked(cover), this.rearBalls),
    };
    const { output, sun, input, pinion, rotor: spinning } = this.parts;
    this.inner = [output, sun, input, pinion, spinning];
    this.root.add(...Object.values(this.parts));
  }

  /** `output` is the hinge angle about this unit's own axis. */
  update(output: number, cut: number, apart: number): void {
    // The second sun and the first carrier are one shaft.
    const input = this.first.turn(this.second.turn(output));
    const { parts } = this;
    parts.rotor.rotation.y = input;
    this.balls.rotation.y = output * cageRatio(MAIN_BEARING);
    this.rearBalls.rotation.y = input * cageRatio(REAR_BEARING);
    for (const s of this.sections) s.open(cut);
    const open = cut > 0 || apart > 0;
    for (const o of this.inner) o.visible = open;
    parts.front.position.y = 0.1 * apart;
    parts.output.position.y = 0.27 * apart;
    parts.sun.position.y = 0.42 * apart;
    parts.ring.position.y = 0.68 * apart;
    parts.input.position.y = 0.98 * apart;
    parts.pinion.position.y = 1.1 * apart;
    parts.casing.position.y = 1.3 * apart;
    parts.stator.position.y = 1.72 * apart;
    parts.rotor.position.y = 2.1 * apart;
    parts.cover.position.y = 2.24 * apart;
  }
}

/** Cradles between a drive unit and the hull. */
function buildMounts(m: Finishes): Group {
  const g = new Group();
  const foot = hullX(0) + 0.022;
  const seat = DRIVE.radius + 0.0015;
  for (const side of [-1, 1]) {
    for (const y of [0.7, 0.99, 1.4]) {
      const r = y > 1.2 ? DRIVE.radius + 0.0035 : seat;
      const contour: XZ[] = [...arc(r, Math.PI + 0.55, TAU - 0.55, 28), [-0.2, 0.33], [foot, 0.33], [foot, -0.33], [-0.2, -0.33]];
      const y0 = side * y;
      g.add(mesh(prism(contour, y0 - 0.012, y0 + 0.012, { bevel: 0.002 }), m.forged));
    }
    g.add(block([0.018, 0.86, 0.7], m.forged, [hullX(0) + 0.0125, side * 1.05, 0], 0.003));
  }
  return g;
}

export function createFlapDrive(shared: Materials): Assembly {
  const m = finishes(shared);
  const root = new Group();
  // Ship frame laid on its side: outboard points up and windward faces the visitor.
  const ship = new Group();
  ship.rotation.z = Math.PI / 2;
  root.add(ship);

  const hull = new Group();
  const base = new Group();
  const eye = LUG_BEARING.outer + 0.001;
  base.add(buildHull(m), buildMounts(m));
  const caps = new Group();
  const races = new Group();
  for (const y of HULL_LUGS) {
    const saddle = buildSaddle(m, eye, 0.235);
    const cap = buildCap(m, eye, 0.235);
    const r = new Group();
    for (const side of [1, -1] as const) r.add(mesh(revolve(race(LUG_BEARING, side), { segments: 56 }), m.bearing));
    saddle.position.y = cap.position.y = r.position.y = y;
    base.add(saddle);
    caps.add(cap);
    races.add(r);
  }
  const fairing = buildFairing(m);
  hull.add(baked(base));
  const taken = {
    front: new Removable(fairing.front, new Vector3(0.1, 0, 0.6)),
    crown: new Removable(fairing.crown, new Vector3(0.4, 0, 0)),
    nearEnd: new Removable(fairing.ends[0], new Vector3(0, -0.4, 0)),
    farEnd: new Removable(fairing.ends[1], new Vector3(0, 0.4, 0)),
  };
  const shells = {
    front: new Group().add(taken.front.group),
    back: new Group().add(baked(fairing.back), taken.crown.group),
    nearEnd: new Group().add(taken.nearEnd.group),
    farEnd: new Group().add(taken.farEnd.group),
  };
  hull.add(...Object.values(shells));

  const line = new Group();
  const shaft = buildShaft(m);
  const balls = new Group();
  for (const y of HULL_LUGS) balls.add(mesh(ballSet(LUG_BEARING), m.bearing, [0, y, 0]));
  const lugBalls = baked(balls);
  const turned = new Group().add(shaft, mesh(revolve(race(MAIN_BEARING, 1)), m.bearing));
  const mirrored = mesh(revolve(race(MAIN_BEARING, 1)), m.bearing);
  mirrored.rotation.x = Math.PI;
  const turning = baked(turned.add(mirrored));
  const clamps = new Group();
  for (const y of FLAP_LUGS) {
    const c = buildClamp(m);
    c.position.y = y;
    clamps.add(c);
  }
  const clampBody = baked(clamps);

  const near = new DriveUnit(m, Math.PI - WEDGE_AZIMUTH, true);
  near.root.rotation.x = Math.PI;
  const far = new DriveUnit(m, WEDGE_AZIMUTH, false);
  line.add(turning, baked(races), lugBalls, near.root, far.root);

  const flap = new Group();
  const flapParts = buildFlap(m);
  const flapPanel = new Removable(flapParts.panel, new Vector3(0, 0, 0.6));
  flap.add(baked(flapParts.kept), flapPanel.group);
  const capBody = baked(caps);
  ship.add(hull, line, capBody, clampBody, flap);

  const callouts = new Callouts()
    .add("Tiled Windward Hull", hull, [hullX(1.1) + 0.05, -1.45, 1.1])
    .add("Hinge Fairing", shells.back, [0.233, -1.405, -0.385], { closed: [0.446, 1.075, -0.112] })
    .add("Ribbed Flap Box", flap, [1.225, -0.578, 0.05])
    .add("Hinge Shaft", turning, [0.07, 0.32, 0.078], { closed: null })
    .add("Knuckle Bearing Cap", capBody, [0.03, 0, 0.235], { closed: null })
    .add("Output Planetary Stage", near.parts.output, [0.12, 0.93, -0.13], { closed: null })
    .add("Input Planetary Stage", near.parts.input, [0.12, 1.04, -0.13], { closed: null })
    .add("Copper Windings", near.parts.stator, [0.24, 1.27, -0.06], { exploded: [0.2, 1.375, -0.08], closed: null })
    .add("Magnet Rotor", near.parts.rotor, [0.12, 1.34, -0.12], { closed: null })
    .add("Fixed Ring Gear", near.parts.ring, [0.313, 0.856, -0.042], { exploded: [0.337, 0.897, 0.127], closed: null });

  return {
    root,
    labels: callouts.labels,
    focus: {},
    view: { azimuth: 24, elevation: 24 },
    update({ flaps, cut, explode }) {
      callouts.update(cut, explode);
      taken.front.open(cut);
      taken.crown.open(cut);
      taken.nearEnd.open(cut);
      taken.farEnd.open(cut);
      flapPanel.open(cut);
      // The clamshell clears first, then the line rises out of it and comes apart along the hinge.
      const clear = stage(explode, 0, 0.4);
      const lift = stage(explode, 0.25, 0.8);
      const apart = stage(explode, 0.5, 1);
      shells.front.position.set(-0.3 * clear, 0, 1.35 * clear);
      shells.back.position.z = -0.8 * clear;
      shells.nearEnd.position.y = -0.55 * clear;
      shells.farEnd.position.y = 0.55 * clear;
      line.position.x = 1.25 * lift;
      clampBody.position.x = 0.95 * lift;
      capBody.position.x = 1.62 * lift;
      flap.position.x = 1.95 * lift;
      flap.rotation.y = turning.rotation.y = clampBody.rotation.y = flaps;
      lugBalls.rotation.y = flaps * cageRatio(LUG_BEARING);
      far.update(flaps, cut, 0);
      near.update(-flaps, cut, apart);
      far.root.position.y = 0.45 * apart;
    },
  };
}
