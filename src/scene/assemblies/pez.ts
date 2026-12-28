import { BufferAttribute, BufferGeometry, Group, Matrix4, Mesh, Quaternion, Vector3 } from "three";
import { DEPLOY_SECONDS } from "../../simulation";
import { RADIUS } from "../../dimensions";
import type { Assembly } from "../../types";
import { bake, baked, clamp01, Fader, Instances, mesh, polar, revolve, ring, rod, skipBounds, stage, TAU } from "../kit";
import type { Materials } from "../materials";
import { Callouts } from "../mechanisms/callouts";
import { finishes, type Finishes } from "../mechanisms/finishes";
import { splines } from "../mechanisms/gears";
import { motorCasing, motorCover, type MotorSpec } from "../mechanisms/motor";
import { satelliteParts } from "../mechanisms/satellite";
import { Section, SectionBuilder, type Wedge } from "../mechanisms/section";
import { block, bolts, circle, prism, type XZ } from "../mechanisms/solids";

/**
 * A slice of the payload bay with its slot facing +z. Satellites hang on chain dogs, drop one pitch at a
 * time to the exit level, and a pusher slides the lowest one out.
 */
const degrees = (d: number) => (d * Math.PI) / 180;

const PUSH = { start: 0.4, end: 3.4, speed: 1.6 } as const;
const PUSH_LENGTH = (PUSH.speed * (PUSH.end - PUSH.start)) / 2;
const RETURN_SECONDS = 3;
const GONE = 7.6;
const INDEX = { start: 6.9, end: 9.4 } as const;
const LOAD = { start: 0.8, end: 5.2, height: 0.5 } as const;

const PITCH = 0.42;
const EXIT = 0.9;
const LEVELS = 8;

/** Half a sprocket turn feeds exactly one pitch, and the loop is a whole number of pitches long. */
const SPROCKET = PITCH / Math.PI;
const TEETH = 14;
const LINK = 0.06;
const RUN = { bottom: EXIT - PITCH, top: EXIT + LEVELS * PITCH } as const;
const STRAIGHT = RUN.top - RUN.bottom;
const LOOP = STRAIGHT * 2 + PITCH * 2;
const LINKS = Math.round(LOOP / LINK);
const DOGS = Math.round(LOOP / PITCH);
const CHAIN_X = 3.755;
const CHAIN_Z = [-0.9, 0.9] as const;

const HULL = { height: 5.2, skin: 0.03 } as const;
const SLOT = { half: degrees(56), bottom: 0.72, top: 1.36 } as const;
/** Opens the bay on the visitor's side, clear of the slot. */
const WEDGE: Wedge = { center: degrees(106), width: degrees(90) };

/* ---------- Motion ---------- */

function ejected(u: number): number {
  if (u <= PUSH.start) return 0;
  const t = u - PUSH.start;
  const ramp = PUSH.end - PUSH.start;
  if (t <= ramp) return (PUSH.speed / ramp) * t * t * 0.5;
  return PUSH_LENGTH + PUSH.speed * (t - ramp);
}

/** Follows the satellite, lets go at full speed, then swings back under the stack. */
function pusherTravel(u: number): number {
  if (u <= PUSH.end) return ejected(u);
  const s = clamp01((u - PUSH.end) / RETURN_SECONDS);
  return PUSH_LENGTH * (1 - s * s * (3 - 2 * s)) + PUSH.speed * RETURN_SECONDS * s * (1 - s) * (1 - s);
}

/* ---------- Hull ---------- */

function buildHull(b: SectionBuilder, m: Finishes): void {
  const R = RADIUS;
  const inner = R - HULL.skin;
  const [cutFrom, cutTo] = [WEDGE.center - WEDGE.width / 2, WEDGE.center + WEDGE.width / 2];
  b.solid(ring(inner, R, 0, SLOT.bottom), m.steel, m.cutFace, 192);
  b.solid(ring(inner, R, SLOT.top, HULL.height), m.steel, m.cutFace, 192);
  const band = (from: number, to: number) => {
    const o = mesh(revolve(ring(inner, R, SLOT.bottom, SLOT.top), { start: from, sweep: to - from, segments: 192 }), m.steel);
    return o;
  };
  b.kept.add(band(SLOT.half, cutFrom), band(cutTo, TAU - SLOT.half));
  b.removed.add(band(cutFrom, cutTo));
  for (const side of [cutFrom, cutTo]) {
    const o = mesh(prism([[0, inner], [0, R], [0.002, R], [0.002, inner]], SLOT.bottom, SLOT.top), m.cutFace);
    o.rotation.y = side + (side === cutFrom ? 0.0001 : -0.0006);
    b.kept.add(o);
  }
  // Red edges where the slice was taken from the ship.
  b.solid(ring(inner, R, HULL.height + 0.0005, HULL.height + 0.004), m.cutFace, m.cutFace, 192);

  for (const y of [1.62, 3.3, 4.95]) {
    b.solid([[4.36, y], [inner - 0.001, y], [inner - 0.001, y + 0.008], [4.368, y + 0.008], [4.368, y + 0.05], [4.36, y + 0.05]], m.sheet, m.cutFace, 160);
  }
  const hat: XZ[] = [[-0.05, 0], [-0.026, 0], [-0.016, -0.045], [0.016, -0.045], [0.026, 0], [0.05, 0]];
  b.around(60, degrees(3), () => {
    const g = new Group();
    for (const [y0, y1] of [[0.06, 0.6], [1.68, 3.29], [3.36, 4.94]] as const) {
      const contour = [...hat, ...hat.map(([x, z]): XZ => [x * 0.94, z + 0.004]).reverse()];
      g.add(mesh(prism(contour, y0, y1), m.sheet, [0, 0, inner - 0.006]));
    }
    return g;
  });
  // Heat-shield tiles cover the half away from the slot.
  const tiles = (from: number, to: number) => mesh(revolve(ring(R + 0.004, R + 0.05, 0, HULL.height), { start: from, sweep: to - from, segments: 192 }), m.tps);
  b.removed.add(tiles(degrees(100), cutTo));
  b.kept.add(tiles(cutTo, degrees(260)));

  // Reinforced frame round the slot.
  const lip = (y0: number, y1: number) =>
    b.kept.add(mesh(revolve(ring(4.4, R + 0.012, y0, y1), { start: -SLOT.half - 0.02, sweep: SLOT.half * 2 + 0.04, segments: 160 }), m.forged));
  lip(SLOT.bottom - 0.0005, SLOT.bottom + 0.05);
  lip(SLOT.top - 0.05, SLOT.top + 0.0005);
  for (const side of [-1, 1]) {
    const a = side * (SLOT.half + 0.004);
    b.kept.add(mesh(revolve(ring(4.4, R + 0.012, SLOT.bottom + 0.0505, SLOT.top - 0.0505), { start: a - 0.016, sweep: 0.032, segments: 400 }), m.forged));
    // Door guides.
    const guide = block([0.05, 1.5, 0.07], m.stringer, [0, 1.45, 4.315], 0.006);
    const o = new Group();
    o.add(guide);
    o.rotation.y = side * (SLOT.half + 0.012);
    b.kept.add(o);
  }
  const heads: Vector3[] = [];
  for (let i = -26; i <= 26; i++) for (const y of [SLOT.bottom + 0.025, SLOT.top - 0.025]) heads.push(polar((i / 26) * SLOT.half, R + 0.012, y));
  for (const p of heads) b.kept.add(bolts([p], new Vector3(p.x, 0, p.z).normalize(), 0.011, m.bolt));
}

function buildDoor(m: Finishes): Group {
  const g = new Group();
  const sweep = SLOT.half * 2 - 0.03;
  const [y0, y1] = [1.42, 2.1];
  g.add(mesh(revolve(ring(4.305, 4.325, y0, y1), { start: -sweep / 2, sweep, segments: 200 }), m.steel));
  for (const y of [y0 + 0.02, (y0 + y1) / 2, y1 - 0.045]) {
    g.add(mesh(revolve(ring(4.265, 4.3045, y, y + 0.025), { start: -sweep / 2, sweep, segments: 200 }), m.sheet));
  }
  for (let i = -5; i <= 5; i++) {
    const o = new Group();
    o.add(block([0.025, y1 - y0 - 0.05, 0.038], m.sheet, [0, (y0 + y1) / 2, 4.2845], 0.002));
    o.rotation.y = (i / 5) * (sweep / 2 - 0.02);
    g.add(o);
  }
  return baked(g);
}

/* ---------- Rack ---------- */

function buildDeck(m: Finishes): Group {
  const g = new Group();
  g.add(mesh(revolve(ring(0, 4.46, 0.0, 0.04), { segments: 160 }), m.sheet));
  for (let i = -6; i <= 6; i++) {
    const half = Math.sqrt(4.4 ** 2 - (i * 0.62) ** 2);
    g.add(block([0.05, 0.012, half * 2], m.stringer, [i * 0.62, 0.0465, 0], 0.002));
  }
  // Roller tracks carry the lowest satellite to the slot.
  for (const [x, end] of [[-3.2, 2.7], [-1.1, 3.95], [1.1, 3.95], [3.2, 2.7]] as const) {
    const [z0, z1] = [-1.45, end];
    for (const s of [-0.075, 0.075]) g.add(block([0.018, 0.1, z1 - z0], m.forged, [x + s, EXIT - 0.075, (z0 + z1) / 2], 0.002));
    for (let z = z0 + 0.1; z < z1 - 0.05; z += 0.2) {
      const roller = mesh(revolve([[0, -0.062], [0.03, -0.062], [0.034, -0.056], [0.034, 0.056], [0.03, 0.062], [0, 0.062]], { segments: 18 }), m.bearing, [x, EXIT - 0.0355, z]);
      roller.rotation.z = Math.PI / 2;
      g.add(roller);
    }
    for (const z of [z0 + 0.15, (z0 + z1) / 2, z1 - 0.2]) {
      g.add(block([0.13, 0.7, 0.05], m.forged, [x, 0.42, z], 0.004), block([0.24, 0.016, 0.18], m.forged, [x, 0.0625, z], 0.003));
    }
  }
  // Pusher bed.
  g.add(block([0.34, 0.09, 4.5], m.forged, [0, 0.46, -0.55], 0.008));
  for (const z of [-2.5, -0.6, 1.4]) g.add(block([0.2, 0.36, 0.08], m.forged, [0, 0.234, z], 0.006));
  for (const x of [-0.12, 0.12]) g.add(block([0.035, 0.04, 4.4], m.bearing, [x, 0.526, -0.55], 0.004));
  for (const z of [-2.62, 1.6]) g.add(block([0.12, 0.13, 0.05], m.castDark, [0, 0.571, z], 0.005));
  for (const z of [-1.75, 1.75]) g.add(block([7.39, 0.09, 0.1], m.sheet, [0, 0.0985, z], 0.006));
  const motor: MotorSpec = { radius: 0.105, y0: 0, y1: 0.3, shaft: 0.012, slots: 12, poles: 10 };
  const o = closedMotor(motor, m);
  o.position.set(0, 0.575, -2.66);
  o.rotation.x = -Math.PI / 2;
  g.add(o);
  return baked(g);
}

function closedMotor(spec: MotorSpec, m: Finishes): Group {
  const b = new SectionBuilder({ center: 0, width: 1 });
  motorCasing(b, spec, m);
  const nose = mesh(revolve([[0, -0.012], [spec.radius * 0.6, -0.012], [spec.radius * 0.95, 0], [0, 0]], { segments: 48 }), m.castDark);
  return new Group().add(b.kept, b.removed, nose, motorCover(spec, m));
}

function buildPusher(m: Finishes): Group {
  const g = new Group();
  // Finger face sits on the trailing edge of the satellite, z = -1.5.
  g.add(block([0.32, 0.07, 0.34], m.castDark, [0, 0.584, -1.72], 0.008));
  g.add(block([0.9, 0.06, 0.1], m.machined, [0, 0.65, -1.62], 0.008));
  for (const x of [-0.38, 0.38]) {
    g.add(block([0.07, 0.4, 0.06], m.machined, [x, 0.85, -1.568], 0.006), block([0.08, 0.09, 0.03], m.rubber, [x, 0.99, -1.5205], 0.004));
  }
  return baked(g);
}

/** One side of the rack: posts, cheeks, two chain loops and their sprockets. Built for +x; the other is turned round. */
class ChainSide {
  readonly root = new Group();
  readonly links: Instances;
  readonly dogs: Instances;
  private readonly shafts: Group[] = [];

  constructor(m: Finishes) {
    const frame = new Group();
    for (const z of [-1.7, 1.7]) {
      frame.add(block([0.12, 4.45, 0.12], m.sheet, [CHAIN_X, 2.365, z], 0.01), block([0.2, 0.02, 0.2], m.sheet, [CHAIN_X, 0.128, z], 0.003));
    }
    frame.add(block([0.12, 0.08, 3.5], m.sheet, [CHAIN_X, 0.095, 0], 0.006), block([0.12, 0.1, 3.52], m.sheet, [CHAIN_X, 4.645, 0], 0.008));
    for (const z of CHAIN_Z) {
      for (const s of [-1, 1]) {
        const cheek: XZ[] = [[-0.07, 0.14], [0.07, 0.14], [0.07, 4.59], [-0.07, 4.59]];
        const plate = mesh(prism(cheek.map(([x, y]): XZ => [x, -y]), -0.007, 0.007), m.forged, [CHAIN_X, 0, z + s * 0.085]);
        plate.rotation.x = Math.PI / 2;
        frame.add(plate);
        for (const y of [RUN.bottom, RUN.top]) {
          const housing = mesh(revolve(ring(0.0335, 0.062, 0.008, 0.045), { segments: 32 }), m.castDark, [CHAIN_X, y, z + s * 0.085]);
          housing.rotation.x = (s * Math.PI) / 2;
          frame.add(housing);
        }
      }
      // Chain guide between the two runs.
      frame.add(block([0.1, STRAIGHT - 0.42, 0.05], m.stringer, [CHAIN_X, (RUN.top + RUN.bottom) / 2, z], 0.006));
      for (const y of [1.5, 2.4, 3.3]) {
        for (const s of [-1, 1]) frame.add(block([0.1, 0.03, 0.045], m.stringer, [CHAIN_X, y, z + s * 0.052], 0.002));
      }
    }
    for (const s of [-1, 1]) {
      for (const y of [1.2, 2.6, 4.0]) frame.add(rod(new Vector3(CHAIN_X, y, s * 0.993), new Vector3(CHAIN_X, y, s * 1.64), 0.022, m.sheet, 14));
      frame.add(rod(new Vector3(CHAIN_X, 1.25, s * 0.993), new Vector3(CHAIN_X, 2.55, s * 1.64), 0.014, m.stringer, 12));
      frame.add(rod(new Vector3(CHAIN_X, 2.65, s * 0.993), new Vector3(CHAIN_X, 3.95, s * 1.64), 0.014, m.stringer, 12));
    }
    const motor: MotorSpec = { radius: 0.125, y0: 0, y1: 0.33, shaft: 0.014, slots: 12, poles: 10 };
    const drive = closedMotor(motor, m);
    drive.position.set(CHAIN_X, RUN.bottom, -1.19);
    drive.rotation.x = -Math.PI / 2;
    frame.add(drive);
    for (const z of [-1.28, -1.44]) frame.add(block([0.09, 0.225, 0.03], m.forged, [CHAIN_X, 0.249, z], 0.003));
    this.root.add(baked(frame));

    const turning = new Group();
    const sprocket: XZ[] = [];
    for (let i = 0; i < TEETH * 8; i++) {
      const a = (i / (TEETH * 8)) * TAU;
      const wave = Math.cos(a * TEETH);
      const r = SPROCKET + (wave > 0 ? -0.0155 * Math.sqrt(wave) : 0.013 * Math.pow(-wave, 0.6));
      sprocket.push([Math.cos(a) * r, Math.sin(a) * r]);
    }
    const holes = Array.from({ length: 6 }, (_, i) => {
      const p = polar(((i + 0.5) / 6) * TAU, 0.078);
      return circle(0.017, 18, p.x, p.z);
    });
    const alongZ = new Group();
    alongZ.rotation.x = Math.PI / 2;
    for (const z of CHAIN_Z) {
      alongZ.add(mesh(prism(sprocket, z - 0.011, z + 0.011, { holes, bevel: 0.002 }), m.machined));
      alongZ.add(mesh(revolve(ring(0.03, 0.05, z - 0.035, z + 0.035), { segments: 32 }), m.machined));
    }
    alongZ.add(mesh(revolve(ring(0, 0.0325, -1.1, 1.06), { segments: 28 }), m.machined), mesh(splines(12, 0.0325, 0.006, -0.55, 0.55), m.machined));
    alongZ.add(mesh(revolve(ring(0, 0.07, -1.17, -1.101), { segments: 6 }), m.machined));
    turning.add(alongZ);
    for (const y of [RUN.bottom, RUN.top]) {
      const shaft = baked(turning);
      shaft.position.set(CHAIN_X, y, 0);
      this.shafts.push(shaft);
      this.root.add(shaft);
    }

    const link = new Group();
    const outline = (grow: number): XZ[] => {
      const r = 0.0135 + grow;
      return [
        ...Array.from({ length: 7 }, (_, i): XZ => [Math.cos((i / 6) * Math.PI) * r, Math.sin((i / 6) * Math.PI) * r]),
        ...Array.from({ length: 7 }, (_, i): XZ => [-Math.cos((i / 6) * Math.PI) * r, -LINK - Math.sin((i / 6) * Math.PI) * r]),
      ];
    };
    const side = new Group();
    side.rotation.x = -Math.PI / 2;
    // Alternate ends sit inside and outside each other, so every link can be the same part.
    for (const s of [-1, 1]) side.add(mesh(prism(outline(0), s * 0.0195 - 0.0016, s * 0.0195 + 0.0016), m.titanium));
    side.add(mesh(revolve(ring(0, 0.0115, -0.017, 0.017), { segments: 12 }), m.bearing));
    side.add(mesh(revolve(ring(0, 0.005, -0.0245, 0.0245), { segments: 8 }), m.bearing));
    link.add(side);
    this.links = new Instances(bake(link), LINKS * CHAIN_Z.length);

    const dog = new Group();
    const arm: XZ[] = [[-0.2, 0], [-0.02, 0], [-0.02, 0.075], [-0.05, 0.075], [-0.2, 0.026]];
    const lift = mesh(prism(arm, -0.045, 0.045, { bevel: 0.003 }), m.castDark);
    lift.rotation.x = Math.PI / 2;
    dog.add(lift, block([0.09, 0.004, 0.08], m.brass, [-0.15, 0.0021, 0], 0.0005));
    this.dogs = new Instances(bake(dog), DOGS * CHAIN_Z.length);
    this.root.add(this.links.group, this.dogs.group);
  }

  update(travel: number): void {
    CHAIN_Z.forEach((z, chain) => {
      for (let i = 0; i < LINKS; i++) this.links.place(chain * LINKS + i, onLoop(i * LINK + travel, z));
      for (let i = 0; i < DOGS; i++) this.dogs.place(chain * DOGS + i, onLoop(i * PITCH + travel, z, -0.0045));
    });
    this.links.commit();
    this.dogs.commit();
    for (const s of this.shafts) s.rotation.z = travel / SPROCKET;
  }
}

const matrix = new Matrix4();
const position = new Vector3();
const spin = new Quaternion();
const ONE = new Vector3(1, 1, 1);
const Z_AXIS = new Vector3(0, 0, 1);

/** Pose at distance `s` along the chain: down the inner run, round the bottom, up the outer run, over the top. */
function onLoop(s: number, z: number, drop = 0): Matrix4 {
  const at = ((s % LOOP) + LOOP) % LOOP;
  let angle = Math.PI;
  let y: number = RUN.top;
  if (at < STRAIGHT) y = RUN.top - at;
  else if (at < STRAIGHT + PITCH) {
    y = RUN.bottom;
    angle += (at - STRAIGHT) / SPROCKET;
  } else if (at < STRAIGHT * 2 + PITCH) {
    y = RUN.bottom + (at - STRAIGHT - PITCH);
    angle = TAU;
  } else angle = TAU + (at - STRAIGHT * 2 - PITCH) / SPROCKET;
  spin.setFromAxisAngle(Z_AXIS, angle - Math.PI);
  position.set(CHAIN_X + Math.cos(angle) * SPROCKET, y + Math.sin(angle) * SPROCKET + (at < STRAIGHT ? drop : 0), z);
  return matrix.compose(position, spin, ONE);
}

/** A satellite that can fade: the one leaving and the one being loaded. */
class Guest {
  readonly group = new Group();
  private readonly fader = new Fader();
  private readonly meshes: Mesh[];

  constructor(parts: ReturnType<typeof satelliteParts>) {
    this.meshes = parts.map((p) => mesh(p.geometry, this.fader.of(p.material)));
    this.group.add(...this.meshes);
    skipBounds(this.group);
  }

  show(opacity: number): void {
    this.group.visible = opacity > 0.01;
    this.fader.fade(1 - opacity);
    for (const m of this.meshes) m.castShadow = opacity > 0.5;
  }
}

/** Two points that hold room in the frame for the satellite on its way out. */
function runway(): Mesh {
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array([-1, 0.3, 6.4, 1, 0.3, 6.4, 1, 0.3, 6.4]), 3));
  return new Mesh(g);
}

export function createPez(shared: Materials): Assembly {
  const m = finishes(shared);
  const root = new Group();
  const hull = new Section(WEDGE, 3, (b) => buildHull(b, m));
  const door = buildDoor(m);
  const deck = buildDeck(m);
  const pusher = buildPusher(m);
  const screw = new Group();
  const thread = mesh(splines(4, 0.017, 0.004, -2.1, 2.1), m.machined);
  const core = mesh(revolve(ring(0, 0.0165, -2.12, 2.12), { segments: 20 }), m.bearing);
  const lay = new Group();
  lay.rotation.x = Math.PI / 2;
  screw.position.set(0, 0.582, -0.51);
  screw.add(lay.add(thread, core));
  const base = new Group().add(deck, pusher, screw);

  const right = new ChainSide(m);
  const left = new ChainSide(m);
  left.root.rotation.y = Math.PI;
  const ties = new Group();
  for (const z of [-1.7, 1.7]) {
    ties.add(block([7.388, 0.1, 0.12], m.sheet, [0, 4.645, z], 0.008));
    for (const s of [-1, 1]) ties.add(block([0.2, 0.012, 0.13], m.forged, [s * 3.58, 4.7015, z], 0.002));
  }
  const tieBars = baked(ties);

  const parts = satelliteParts(m);
  const stack = new Instances(parts, LEVELS - 1);
  const leaving = new Guest(parts);
  const arriving = new Guest(parts);
  root.add(hull.group, door, base, right.root, left.root, tieBars, stack.group, leaving.group, arriving.group, runway());

  const topSatellite = new Group();
  root.add(topSatellite);
  const pose = new Matrix4();
  const callouts = new Callouts()
    .add("Payload Bay Hull", hull.group, polar(degrees(-30), RADIUS, 4.3).toArray())
    .add("Dispenser Slot", hull.group, polar(degrees(-20), RADIUS, 1.37).toArray())
    .add("Slot Door", door, polar(degrees(50), 4.3, 1.9).toArray(), { closed: null })
    .add("Starlink V3 Stack", stack.group, [3.5, EXIT + PITCH * 4 + 0.12, 0.35], { exploded: [3.5, EXIT + PITCH * 5 + 0.12, 1.4], closed: null })
    .add("Phased-Array Panels", topSatellite, [2.9, 0.19, -0.9], { closed: [1.9, 0.19, -1.2] })
    .add("Folded Solar Wing", topSatellite, [-2, 0.19, 0.4], { exploded: [-2.4, 0.12 - PITCH * 2.5, 1.5] })
    .add("Chain Hoist", right.root, [CHAIN_X + 0.14, 2.7, 0.9], { closed: null })
    .add("Support Dog", right.root, [CHAIN_X + 0.3, EXIT + PITCH * 2, -0.9], { closed: null })
    .add("Hoist Motor", right.root, [CHAIN_X + 0.1, RUN.bottom, -1.35], { closed: null })
    .add("Exit Roller Track", base, [3.2, EXIT, 2.4]);

  return {
    root,
    labels: callouts.labels,
    focus: {},
    view: { azimuth: 50, elevation: 24 },
    update({ deploy, cut, explode }) {
      const u = (deploy % 1) * DEPLOY_SECONDS;
      const apart = stage(explode, 0, 1);
      const pitch = PITCH * (1 + 0.25 * apart);
      const step = stage(u, INDEX.start, INDEX.end);

      hull.open(cut);
      right.update(step * PITCH);
      left.update(step * PITCH);

      for (let i = 0; i < LEVELS - 1; i++) stack.place(i, pose.makeTranslation(0, EXIT + (i + 1 - step) * pitch, 0));
      stack.commit();
      topSatellite.position.y = EXIT + (LEVELS - 1 - step) * pitch;

      const out = ejected(u);
      leaving.group.position.set(0, EXIT, out);
      leaving.show(1 - stage(out, GONE - 2, GONE));
      const load = stage(u, LOAD.start, LOAD.end);
      arriving.group.position.set(0, EXIT + (LEVELS - step) * pitch + LOAD.height * (1 - load), 0);
      arriving.show(stage(u, LOAD.start, LOAD.start + 2.2));

      const reach = pusherTravel(u);
      pusher.position.z = reach;
      screw.rotation.z = (reach / 0.12) * TAU;

      // The hull goes first, straight up; only then do the rack sides have room to part.
      const lift = stage(explode, 0, 0.75);
      const spread = stage(explode, 0.55, 1);
      hull.group.position.y = 6.9 * lift;
      const open = stage(u, 0, 1.4) * (1 - stage(u, 6.5, 8.5));
      door.position.set(0, 6.9 * lift - 0.72 * (1 - open) * (1 - lift), 1.5 * spread);
      right.root.position.x = 1.9 * spread;
      left.root.position.x = -1.9 * spread;
      tieBars.position.y = 0.9 * spread;
      base.position.y = -0.8 * spread;
      callouts.update(cut, explode);
    },
  };
}
