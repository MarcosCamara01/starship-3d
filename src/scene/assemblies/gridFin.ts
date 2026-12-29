import { Group, Vector3, type Material } from "three";
import { RADIUS } from "../../dimensions";
import type { Assembly } from "../../types";
import { catchPoint, FIN_INSET, GRID_FIN, gridFinLattice } from "../gridFin";
import { baked, boltCircle, mesh, polar, revolve, ring, stage, TAU, type P2 } from "../kit";
import type { Materials } from "../materials";
import { Callouts } from "../mechanisms/callouts";
import { finishes, type Finishes } from "../mechanisms/finishes";
import { pitchRadius, PlanetaryStage, ringGear, splines, spurGear } from "../mechanisms/gears";
import { ballSet, cageRatio, motorCasing, motorCover, motorRotor, motorStator, race, type BearingSpec, type MotorSpec } from "../mechanisms/motor";
import { Removable, Section, type Wedge } from "../mechanisms/section";
import { arc, bolts, circle, plate, portedShell, prism, sectioned, type XZ } from "../mechanisms/solids";

/**
 * Machine frame: +y is the fin shaft, pointing outboard (world +x); world up is -x here. The hull's outer
 * face crosses the axis at y = 0, so everything with negative y is inside the booster.
 */
const degrees = (d: number) => (d * Math.PI) / 180;
const WEDGE: Wedge = { center: degrees(-32.5), width: degrees(100) };

/**
 * The drive is drawn around a 27 cm shaft and scaled whole to the fin, so its gears and bearings keep
 * their fits. Everything outside `machine` is in metres.
 */
const DRAWN_SHAFT = 0.27;
const SCALE = GRID_FIN.shaftRadius / DRAWN_SHAFT;
const PORT = 0.556 * SCALE;
const SHAFT = { radius: DRAWN_SHAFT, bore: 0.12, spline: 0.236, end: -0.95 } as const;
const FRONT: BearingSpec = { inner: SHAFT.radius + 0.001, outer: 0.375, y0: -0.27, y1: -0.17, balls: 22 };
const REAR: BearingSpec = { ...FRONT, y0: -0.68, y1: -0.58 };

const MODULE = 0.0105;
const BULL = { teeth: 80, module: MODULE };
const PINION = { teeth: 16, module: MODULE };
const PINION_AT = degrees(-55);
const CENTRES = pitchRadius(BULL) + pitchRadius(PINION);
const CASE = { top: -0.745, bottom: -0.945 } as const;

/** The servo is built along its own +y, which points inboard. */
const REDUCTION = { sun: 18, planet: 27, planets: 3, module: 0.0046, y0: 1.014, y1: 1.074, plate: 0.014 };
const MOTOR: MotorSpec = { radius: 0.2, y0: 1.128, y1: 1.4, shaft: 0.02, slots: 18, poles: 16 };

/** Outline round the bull gear and its pinion, with straight tangents. Starts and ends opposite the pinion. */
function caseOutline(grow: number): XZ[] {
  const big = pitchRadius(BULL) + 0.028 + grow;
  const small = pitchRadius(PINION) + 0.045 + grow;
  const lean = Math.acos((big - small) / CENTRES);
  const p = polar(PINION_AT, CENTRES);
  return [
    ...arc(big, PINION_AT - Math.PI, PINION_AT - lean, 40),
    ...arc(small, PINION_AT - lean, PINION_AT + lean, 18, p.x, p.z),
    ...arc(big, PINION_AT + lean, PINION_AT + Math.PI, 40),
  ];
}

const FRAME_Y = 0.98;

/** The same tangent outline, wide enough for the housing flange at one end and the servo at the other. */
function shroudOutline(grow: number): XZ[] {
  const big = 0.545 + grow;
  const small = 0.275 + grow;
  const lean = Math.acos((big - small) / CENTRES);
  const p = polar(PINION_AT, CENTRES);
  return [
    ...arc(big, PINION_AT - Math.PI, PINION_AT - lean, 40),
    ...arc(small, PINION_AT - lean, PINION_AT + lean, 18, p.x, p.z),
    ...arc(big, PINION_AT + lean, PINION_AT + Math.PI, 40),
  ];
}

function buildHull(m: Finishes): Group {
  const g = new Group();
  const halfWidth = 1.2;
  const halfHeight = 1.8;
  g.add(sectioned(portedShell({ radius: RADIUS, thickness: 0.014, hole: PORT + 0.001, halfWidth, halfHeight }), m.skin, m.cutFace));
  const inside = RADIUS - 0.0145;
  const span = halfWidth / RADIUS;
  const curve = (r: number) => arc(r, Math.PI / 2 - span, Math.PI / 2 + span, 24, -RADIUS, 0);
  for (const y of [-FRAME_Y, FRAME_Y]) {
    g.add(mesh(plate(curve(inside), 0.13, y - 0.005, y + 0.005), m.sheet));
    g.add(mesh(plate(curve(inside - 0.1305), 0.008, y - 0.03, y + 0.03), m.sheet));
  }
  for (const z of [-0.96, 0.96]) {
    const hat: XZ[] = [[-0.05, 0], [-0.026, 0], [-0.016, -0.045], [0.016, -0.045], [0.026, 0], [0.05, 0]];
    // Only the ends on the edge of the patch are cuts. The others butt against a frame.
    for (const [y0, y1, cut] of [[-halfHeight, -FRAME_Y - 0.007, ["y0"]], [-FRAME_Y + 0.007, FRAME_Y - 0.007, []], [FRAME_Y + 0.007, halfHeight, ["y1"]]] as const) {
      const s = sectioned(plate(hat, 0.004, y0, y1, cut), m.sheet, m.cutFace);
      s.rotation.y = Math.PI / 2 - z / RADIUS;
      s.position.set(Math.cos(z / RADIUS) * inside - RADIUS, 0, Math.sin(z / RADIUS) * inside);
      g.add(s);
    }
  }
  // Forged port ring welded into the skin.
  const port = new Group();
  port.rotation.z = -Math.PI / 2;
  port.add(
    mesh(revolve([[0.362, -0.082], [PORT, -0.082], [PORT, 0.024], [PORT - 0.035, 0.04], [0.391, 0.04], [0.362, 0.024]]), m.forged),
    boltCircle(24, 0.533, 0.017, 0.04, m.bolt),
  );
  return g.add(port, catchPoint(m));
}

function buildShaft(m: Finishes): Group {
  const g = new Group();
  const { radius: r, bore, spline, end } = SHAFT;
  const top = (GRID_FIN.hubX - FIN_INSET - 0.002) / SCALE;
  const profile: P2[] = [
    [bore, end],
    [spline - 0.008, end],
    [spline, end + 0.008],
    [spline, -0.755],
    [r, -0.735],
    [r, top - 0.085],
    [r + 0.03, top - 0.055],
    [0.36, top - 0.045],
    [0.36, top],
    [bore, top],
  ];
  g.add(mesh(revolve(profile), m.machined));
  g.add(mesh(splines(40, spline, 0.016, end + 0.01, -0.77), m.machined));
  const heads = Array.from({ length: 16 }, (_, i) => polar((i / 16) * TAU, 0.33, top - 0.046));
  g.add(bolts(heads, new Vector3(0, -1, 0), 0.014, m.bolt));
  return baked(g);
}

function buildBull(m: Finishes): Group {
  const g = new Group();
  const holes = Array.from({ length: 8 }, (_, i) => {
    const p = polar(((i + 0.5) / 8) * TAU, 0.342);
    return circle(0.034, 24, p.x, p.z);
  });
  g.add(mesh(spurGear({ ...BULL, y0: -0.9, y1: -0.8, holes: [circle(SHAFT.spline + 0.018, 64), ...holes] }), m.machined));
  for (const [a, b] of [[-0.918, -0.9005], [-0.7995, -0.782]] as const) g.add(mesh(revolve(ring(SHAFT.spline + 0.018, 0.29, a, b)), m.titanium));
  return baked(g);
}

/** Pinion, epicyclic stage and motor on the layshaft. */
class Servo {
  readonly root = new Group();
  readonly pinion = new Group();
  readonly planets = new Group();
  readonly case: Section;
  readonly motor: Section;
  readonly rotor: Group;
  readonly cover: Group;
  private readonly stage: PlanetaryStage;
  private readonly sun: Group;

  constructor(m: Finishes) {
    const wedge: Wedge = { center: Math.PI - WEDGE.center, width: WEDGE.width };
    this.stage = new PlanetaryStage(REDUCTION, m, MOTOR.shaft - 0.0004, [mesh(revolve(ring(0, 0.06, 0.974, 0.9935), { segments: 40 }), m.castDark)]);
    this.pinion.add(
      baked(
        new Group().add(
          mesh(spurGear({ ...PINION, y0: 0.795, y1: 0.905, holes: [circle(0.0445, 32)] }), m.titanium),
          mesh(revolve([[0, 0.775], [0.04, 0.775], [0.044, 0.779], [0.044, 0.972], [0, 0.972]], { segments: 40 }), m.machined),
        ),
      ),
    );
    this.planets.add(this.stage.carrier, this.stage.planets.group);
    this.sun = this.stage.sun;
    this.sun.add(mesh(revolve(ring(0, MOTOR.shaft, 1.01, 1.118), { segments: 32 }), m.titanium));

    const { radius: R } = MOTOR;
    this.case = new Section(wedge, 0.18, (b) => {
      b.solid(ring(0.176, R, 0.961, 1.092), m.machined, m.cutFace);
      b.solid([[0.05, 1.094], [R, 1.094], [R, 1.126], [R * 0.9, 1.126], [R * 0.9, 1.108], [0.05, 1.108]], m.castDark, m.cutFace);
      b.split((from, sweep) => ringGear({ ...this.stage.ring, y0: 1.01, y1: 1.078 }, 0.1755, from, sweep, m.titanium, m.cutFace));
    });
    this.motor = new Section(wedge, 0.18, (b) => {
      motorCasing(b, MOTOR, m);
      motorStator(b, MOTOR, m);
    });
    this.rotor = baked(new Group().add(motorRotor(MOTOR, m), mesh(revolve(ring(0, MOTOR.shaft - 0.0004, 1.119, 1.398), { segments: 32 }), m.titanium)));
    this.cover = motorCover(MOTOR, m);
    this.root.add(this.pinion, this.planets, this.case.group, this.sun, this.motor.group, this.rotor, this.cover);
  }

  update(output: number, cut: number, apart: number): void {
    const input = this.stage.turn(output);
    this.pinion.rotation.y = output;
    this.rotor.rotation.y = input;
    this.case.open(cut);
    this.motor.open(cut);
    this.planets.position.y = 1.28 * apart;
    this.sun.position.y = 1.42 * apart;
    this.case.group.position.y = 1.62 * apart;
    this.motor.group.position.y = 1.82 * apart;
    this.rotor.position.y = 2.18 * apart;
    this.cover.position.y = 2.26 * apart;
    this.pinion.position.y = 1.04 * apart;
  }
}

export function createGridFin(shared: Materials): Assembly {
  const m = finishes(shared);
  const root = new Group();
  const machine = new Group();
  machine.rotation.z = -Math.PI / 2;
  machine.scale.setScalar(SCALE);
  root.add(baked(buildHull(m)), machine);

  const fin = baked(gridFinLattice(m, shared.gridFin));
  root.add(fin);
  const shaft = buildShaft(m);
  const bull = buildBull(m);

  const bearing = (spec: BearingSpec) => {
    const group = new Group();
    const balls = mesh(ballSet(spec), m.bearing);
    const races = new Section(WEDGE, 0.3, (b) => b.solid(race(spec, -1), m.bearing, m.bearing));
    const inner = mesh(revolve(race(spec, 1)), m.bearing);
    group.add(races.group, inner, balls);
    return { group, balls, races, inner };
  };
  const front = bearing(FRONT);
  const rear = bearing(REAR);

  const housing = new Section(WEDGE, 0.35, (b) => {
    b.solid(
      [
        [0.31, -0.0715],
        [0.53, -0.0715],
        [0.53, -0.108],
        [0.45, -0.115],
        [0.425, -0.14],
        [0.418, -0.3],
        [0.408, -0.5],
        [0.42, -0.56],
        [0.42, -0.7],
        [0.46, -0.712],
        [0.46, -0.743],
        [0.3, -0.743],
        [0.3, -0.7],
        [0.3765, -0.7],
        [0.3765, -0.56],
        [0.355, -0.55],
        [0.355, -0.3],
        [0.3765, -0.29],
        [0.3765, -0.13],
        [0.31, -0.12],
      ],
      m.castDark,
      m.cutFace,
    );
    b.solid(ring(SHAFT.radius + 0.002, 0.3095, -0.115, -0.075), m.rubber, m.cutFaceMetal);
    b.around(10, WEDGE.center - WEDGE.width / 2 + degrees(18), () =>
      mesh(prism([[-0.011, 0.41], [0.011, 0.41], [0.009, 0.455], [-0.009, 0.455]], -0.6, -0.16, { bevel: 0.004 }), m.castDark),
    );
    b.around(20, WEDGE.center - WEDGE.width / 2 + degrees(9), () => bolts([new Vector3(0, -0.109, 0.492)], new Vector3(0, -1, 0), 0.014, m.bolt));
  });

  // Gear case: a rim between two cover plates. The section lifts the near side of the rim and the rear plate.
  const outer = caseOutline(0.012);
  const pivot = polar(PINION_AT, CENTRES);
  const open = { from: 22, to: 74 };
  const caseKept = new Group();
  const caseOff = new Group();
  const wall = (outline: XZ[], thickness: number, y0: number, y1: number, material: Material) => {
    const piece = (path: XZ[], cut: ("start" | "end")[]) => sectioned(plate(path, thickness, y0, y1, cut), material, m.cutFace);
    return {
      kept: [piece(outline.slice(0, open.from + 1), ["end"]), piece(outline.slice(open.to), ["start"])],
      off: piece(outline.slice(open.from, open.to + 1), ["start", "end"]),
    };
  };
  const rim = wall(outer, 0.012, CASE.bottom + 0.0005, CASE.top - 0.0125, m.castDark);
  caseKept.add(...rim.kept);
  caseOff.add(rim.off);
  caseKept.add(mesh(prism(outer.slice(0, -1), CASE.top - 0.012, CASE.top - 0.0005, { holes: [circle(0.3, 64)] }), m.castDark));
  caseKept.add(mesh(revolve(ring(0.0445, 0.07, CASE.top - 0.03, CASE.top - 0.0125), { segments: 40 }), m.brass, pivot));
  const backPlate = new Group();
  backPlate.add(
    mesh(prism(outer.slice(0, -1), CASE.bottom - 0.014, CASE.bottom, { holes: [circle(0.262, 64), circle(0.05, 32, pivot.x, pivot.z)], bevel: 0.002 }), m.castDark),
  );
  const lip = caseOutline(-0.012).filter((_, i) => i % 6 === 3).map(([x, z]) => new Vector3(x, CASE.bottom - 0.014, z));
  backPlate.add(bolts(lip, new Vector3(0, -1, 0), 0.01, m.bolt));
  const gearCase = baked(caseKept);
  const rimOff = new Removable(caseOff, polar(PINION_AT, 0.3));
  gearCase.add(rimOff.group);
  const rearPlate = new Removable(backPlate, new Vector3(0, -0.4, 0));
  const rearCover = new Group().add(rearPlate.group);

  const nut = new Group();
  nut.add(mesh(revolve(ring(SHAFT.bore, 0.225, -0.985, -0.953)), m.titanium));
  const nutBolts = boltCircle(10, 0.185, 0.013, 0.985, m.bolt);
  nutBolts.rotation.x = Math.PI;
  nut.add(nutBolts);
  const retainer = baked(nut);

  const servo = new Servo(m);
  servo.root.rotation.x = Math.PI;
  servo.root.position.copy(pivot);

  // Sealed can round the gears and the servo. On the vehicle it stands in liquid methane.
  const can = { top: -0.125, bottom: -1.5 } as const;
  const shell = shroudOutline(0);
  const canKept = new Group();
  const canOff = new Group();
  const side = wall(shell, 0.014, can.bottom + 0.0005, can.top, m.sheet);
  canKept.add(...side.kept);
  canOff.add(side.off);
  canOff.add(mesh(prism(shell.slice(0, -1), can.bottom - 0.016, can.bottom, { bevel: 0.003 }), m.sheet));
  for (const y of [-0.42, -0.98, can.bottom + 0.06]) {
    const band = shroudOutline(0.012);
    const hoop = (path: XZ[]) => mesh(plate(path, 0.012, y - 0.02, y + 0.02), m.forged);
    canKept.add(hoop(band.slice(0, open.from + 1)), hoop(band.slice(open.to)));
    canOff.add(hoop(band.slice(open.from, open.to + 1)));
  }
  const shroud = baked(canKept);
  const shroudOff = new Removable(canOff, polar(PINION_AT, 0.4));
  shroud.add(shroudOff.group);
  machine.add(shaft, bull, front.group, rear.group, housing.group, gearCase, rearCover, retainer, servo.root, shroud);

  const callouts = new Callouts()
    .add("Waffle Lattice", fin, [4.55, GRID_FIN.depth / 2, -0.9])
    .add("Knife-Edge Webs", fin, [2.9, GRID_FIN.depth * 0.45, 0.7])
    .add("Fin Hub", fin, [0.85, 0.184, 0.282])
    .add("Booster Hull Patch", root, [-0.02, 1.1, -0.6])
    .add("Integrated Catch Point", root, [0.638, -0.735, 0.205])
    .add("Internal Fin Drive", shroud, [0.545, -1.1, 0], { exploded: [-0.539, -0.797, 0.533], closed: [-0.539, -0.797, 0.533] })
    .add("Fin Shaft", shaft, [-0.2, -0.42, 0.18], { exploded: [-0.2, -0.2, 0.18], closed: null })
    .add("Main Bearing", front.group, [-0.2, -0.2, 0.25], { exploded: [-0.25, -0.2, 0.25], closed: null })
    .add("Bearing Housing", housing.group, [0.1, -0.4, 0.41], { exploded: [-0.2, -0.4, 0.38], closed: null })
    .add("Bull Gear", bull, [0.2, -0.9, 0.36], { closed: null })
    .add("Drive Pinion", servo.pinion, [0, 0.8, -0.08], { closed: null })
    .add("Planetary Stage", servo.planets, [0, 1.09, -0.1], { closed: null })
    .add("Servo Motor", servo.motor.group, [-0.1, 1.3, -0.14], { exploded: [-0.1, 1.3, -0.17], closed: null });

  const reach = BULL.teeth / PINION.teeth;
  return {
    root,
    labels: callouts.labels,
    focus: {},
    view: { azimuth: -26, elevation: 50 },
    update({ gridFins, cut, explode }) {
      const apart = stage(explode, 0, 1);
      fin.rotation.x = gridFins;
      shaft.rotation.y = bull.rotation.y = retainer.rotation.y = gridFins;
      for (const b of [front, rear]) {
        b.inner.rotation.y = gridFins;
        b.balls.rotation.y = gridFins * cageRatio(FRONT);
        b.races.open(cut);
      }
      housing.open(cut);
      rimOff.open(cut);
      rearPlate.open(cut);
      shroudOff.open(cut);
      const pinion = PINION_AT + Math.PI - Math.PI / PINION.teeth + (PINION_AT - gridFins) * reach;
      // The servo faces the other way, so its own angle runs backwards.
      servo.update(-pinion, cut, apart);

      fin.position.x = 1.4 * apart - FIN_INSET;
      shaft.position.y = 0.78 * apart;
      front.group.position.y = -0.1 * apart;
      housing.group.position.y = -0.42 * apart;
      rear.group.position.y = -0.72 * apart;
      gearCase.position.y = -0.82 * apart;
      bull.position.y = -1.04 * apart;
      rearCover.position.y = -1.22 * apart;
      retainer.position.y = -1.4 * apart;
      // World down, clear of the train it covers.
      shroud.position.set(1.7 * apart, -0.6 * apart, 0);
      callouts.update(cut, explode);
    },
  };
}
