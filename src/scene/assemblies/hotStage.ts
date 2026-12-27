import { Group, Matrix4, Quaternion, Vector3 } from "three";
import { RADIUS, STAGING, stagingTravel } from "../../dimensions";
import type { Assembly } from "../../types";
import { bake, domeContour, Instances, mesh, polar, revolve, ring, rod, stage, TAU, wall, type P2 } from "../kit";
import type { Materials } from "../materials";
import { Callouts } from "../mechanisms/callouts";
import { finishes, type Finishes } from "../mechanisms/finishes";
import { Fader, Section, type SectionBuilder, type Wedge } from "../mechanisms/section";
import { bolts, prism, type XZ } from "../mechanisms/solids";

/** y = 0 is the booster joint and y = 1.8 the staging plane. */
const HEIGHT = 1.8;
const LIFT = 1.5;
const degrees = (d: number) => (d * Math.PI) / 180;

const BAYS = 30;
const BAY = TAU / BAYS;
/** Eight whole truss bays, so the section never slices a strut. */
const WEDGE: Wedge = { center: degrees(38), width: BAY * 8 };
const EDGE = WEDGE.center - WEDGE.width / 2;
const SLIDE = 2.2;

const TRUSS_RADIUS = 4.345;
const DOME = { radius: 4.12, y: 0.13, height: 1.16, skin: 0.03 } as const;
const SHIELD_GAP = 0.055;

const LATCHES = 15;
const LATCH_PIVOT = { r: 4.165, y: 1.705 } as const;
const LATCH_SWING = degrees(62);
/** Lay a contour drawn as [radius, y] against a radial plane, `width` thick and centred on azimuth 0. */
const radialPlate = (contour: readonly P2[], width: number) =>
  prism(contour.map(([r, y]): XZ => [y, r]), -width / 2, width / 2, { bevel: width * 0.1 }).applyMatrix4(
    new Matrix4().makeBasis(new Vector3(0, 1, 0), new Vector3(1, 0, 0), new Vector3(0, 0, 1)).scale(new Vector3(1, -1, 1)),
  );

function buildLower(b: SectionBuilder, m: Finishes): void {
  const R = RADIUS;
  b.solid([[4.22, 0], [R, 0], [R, 0.1], [R - 0.025, 0.1], [R - 0.025, 0.035], [4.22, 0.035]], m.steel, m.cutFace, 192);
  b.around(BAYS * 5, EDGE + BAY / 10, () => bolts([new Vector3(0, 0.035, 4.44)], new Vector3(0, 1, 0), 0.02, m.bolt));
}

function buildTruss(b: SectionBuilder, m: Finishes): void {
  b.solid(ring(4.285, 4.405, 0.037, 0.12), m.forged, m.cutFace, 192);
  b.solid(ring(4.285, 4.405, 1.41, 1.488), m.forged, m.cutFace, 192);
  b.around(BAYS, EDGE + BAY / 2, () => {
    const g = new Group();
    const foot = polar(0, TRUSS_RADIUS, 0.1);
    for (const side of [-1, 1]) {
      const top = polar((side * BAY) / 2 - side * 0.012, TRUSS_RADIUS, 1.42);
      g.add(rod(foot.clone().setX(side * 0.05), top, 0.044, m.sheet, 20));
    }
    const gusset: XZ[] = [[-0.16, 0.11], [0.16, 0.11], [0.12, 0.27], [-0.12, 0.27]];
    const flat = (points: XZ[], x: number) => {
      const plate = mesh(prism(points.map(([px, py]): XZ => [px, -py]), -0.009, 0.009), m.forged, [x, 0, TRUSS_RADIUS]);
      plate.rotation.x = Math.PI / 2;
      return plate;
    };
    g.add(flat(gusset, 0));
    for (const side of [-1, 1]) {
      const lug = new Group();
      const ear: XZ[] = [[0, 1.42], [-0.15, 1.42], [-0.12, 1.28], [0, 1.28]];
      lug.add(flat(side === -1 ? ear.map(([x, y]): XZ => [-x, y]) : ear, 0));
      lug.rotation.y = (side * BAY) / 2;
      g.add(lug);
    }
    return g;
  });
}

const shellProfile = (offset: number, thickness: number) =>
  wall(domeContour(DOME.radius + offset, DOME.y + 0.02, DOME.height + offset, 40), thickness);

function buildDome(b: SectionBuilder, m: Finishes): void {
  b.solid(shellProfile(0, DOME.skin), m.sheet, m.cutFace, 160);
  b.solid([[4.0, 0.04], [4.215, 0.04], [4.215, 0.075], [4.13, 0.075], [4.13, 0.146], [4.0, 0.146]], m.forged, m.cutFace, 160);
  b.around(BAYS * 2, EDGE + BAY / 4, () => bolts([new Vector3(0, 0.075, 4.175)], new Vector3(0, 1, 0), 0.016, m.bolt));
  // Radial ribs under the skin.
  const under = domeContour(DOME.radius - DOME.skin - 0.002, DOME.y + 0.02, DOME.height - DOME.skin - 0.002, 28).slice(3, -4);
  const sweep = 0.006;
  b.around(15, EDGE + BAY, () => mesh(revolve(wall(under, 0.11), { start: -sweep / 2, sweep, segments: 200 }), m.forged));
  const hoop = under[Math.floor(under.length * 0.62)] ?? [2, 1];
  b.solid(ring(hoop[0] - 0.02, hoop[0] + 0.02, hoop[1] - 0.24, hoop[1] - 0.118), m.forged, m.cutFace, 120);
}

/** Loose steel plates on stand-offs: each may grow with heat without loading the dome. */
function buildShield(b: SectionBuilder, m: Finishes): void {
  const tones = (["#8f8b84", "#85837f", "#857d70", "#949089"] as const).map((colour) => {
    const tint = m.sheet.clone();
    tint.color.set(colour);
    tint.roughness = 0.44;
    return tint;
  });
  const contour = domeContour(DOME.radius + SHIELD_GAP, DOME.y + 0.02, DOME.height + SHIELD_GAP, 72);
  const rows = [[2, 12, 45], [12, 22, 45], [22, 32, 30], [32, 43, 30], [43, 54, 15], [54, 65, 15]] as const;
  rows.forEach(([from, to, count], row) => {
    const strip = contour.slice(from, to + 1);
    const [a, z] = [strip[0], strip.at(-1)];
    if (!a || !z) return;
    // Trim each row a little, leaving an open joint to its neighbour.
    const joint = (p: P2, q: P2): P2 => {
      const l = Math.hypot(q[0] - p[0], q[1] - p[1]);
      return [p[0] + ((q[0] - p[0]) * 0.012) / l, p[1] + ((q[1] - p[1]) * 0.012) / l];
    };
    const trimmed = [joint(a, strip[1] ?? z), ...strip.slice(1, -1), joint(z, strip.at(-2) ?? a)];
    const profile = wall(trimmed, 0.016);
    const pitch = TAU / count;
    const gap = 0.012 / Math.max(0.6, (a[0] + z[0]) / 2);
    const segments = Math.max(180, count * 5);
    let i = 0;
    b.around(count, EDGE + pitch / 2, () => {
      const g = new Group();
      const tone = tones[(i++ * 7 + row * 3) % tones.length] ?? m.sheet;
      g.add(mesh(revolve(profile, { start: -pitch / 2 + gap, sweep: pitch - gap * 2, segments }), tone));
      const heads: Vector3[] = [];
      const lean = new Vector3();
      for (const k of [1, trimmed.length - 2]) {
        const [r, y] = trimmed[k] ?? a;
        const [r1, y1] = trimmed[k + 1] ?? z;
        lean.add(new Vector3(0, r - r1, y1 - y).normalize());
        const spread = pitch / 2 - 0.06 / r;
        heads.push(polar(-spread, r, y), polar(spread, r, y));
      }
      g.add(bolts(heads, lean.normalize(), 0.017, m.bolt));
      return g;
    });
  });
  const cap = contour.slice(65);
  const first = cap[0];
  if (first) b.solid(wall([[first[0] - 0.02, first[1] + 0.002], ...cap.slice(1)], 0.016), m.forged, m.cutFace, 72);
}

function buildUpper(b: SectionBuilder, m: Finishes): void {
  const R = RADIUS;
  b.solid(
    [[4.25, 1.49], [R, 1.49], [R, HEIGHT], [4.235, HEIGHT], [4.235, 1.772], [R - 0.025, 1.772], [R - 0.025, 1.518], [4.25, 1.518]],
    m.steel,
    m.cutFace,
    192,
  );
  b.around(BAYS * 4, EDGE + BAY / 8, () => bolts([new Vector3(0, 1.518, 4.3)], new Vector3(0, 1, 0), 0.016, m.bolt));
  // Web stiffeners between the flanges.
  b.around(BAYS * 2, EDGE + BAY / 4, () =>
    mesh(radialPlate([[4.26, 1.519], [4.474, 1.519], [4.474, 1.771], [4.245, 1.771], [4.245, 1.74], [4.36, 1.66], [4.36, 1.62]], 0.012), m.forged),
  );
  // Latch clevises hang from the inner edge.
  b.around(LATCHES, EDGE + BAY, () => {
    const g = new Group();
    for (const x of [-0.052, 0.052]) {
      const ear = mesh(radialPlate([[4.12, 1.665], [4.165, 1.65], [4.234, 1.6], [4.234, 1.77], [4.165, 1.75], [4.12, 1.735]], 0.016), m.forged);
      ear.position.x = x;
      g.add(ear);
    }
    const pin = mesh(revolve([[0, -0.07], [0.017, -0.07], [0.017, 0.07], [0, 0.07]], { segments: 20 }), m.bearing, [0, LATCH_PIVOT.y, LATCH_PIVOT.r]);
    pin.rotation.z = Math.PI / 2;
    return g.add(pin);
  });
}

function buildShip(b: SectionBuilder, m: Finishes): void {
  const R = RADIUS;
  const top = 2.36;
  const y = HEIGHT + 0.002;
  b.solid([[4.235, y], [R, y], [R, top], [R - 0.022, top], [R - 0.022, y + 0.03], [4.235, y + 0.03]], m.steel, m.cutFace, 192);
  b.solid([[4.34, 2.2], [R - 0.0225, 2.2], [R - 0.0225, 2.212], [4.352, 2.212], [4.352, 2.26], [4.34, 2.26]], m.sheet, m.cutFace, 160);
  b.around(BAYS * 2, EDGE + BAY / 4, () =>
    mesh(radialPlate([[4.29, y + 0.031], [R - 0.023, y + 0.031], [R - 0.023, 2.199], [4.45, 2.199]], 0.012), m.forged),
  );
  // Windward tiles stop short of the joint.
  const skin = (from: number, to: number) =>
    mesh(revolve(ring(R + 0.004, R + 0.05, y + 0.08, top), { start: from, sweep: to - from, segments: 192 }), m.tps);
  const cutFrom = EDGE;
  const cutTo = EDGE + WEDGE.width;
  b.kept.add(skin(-Math.PI / 2, cutFrom));
  b.removed.add(skin(cutFrom, Math.PI / 2));
  if (cutTo < Math.PI / 2) b.kept.add(skin(cutTo, Math.PI / 2));
}

/** Hooked clamp, drawn around its own pivot at azimuth 0. */
function buildLatch(m: Finishes): Group {
  const { y } = LATCH_PIVOT;
  const hook: P2[] = [
    [-0.045, -0.03],
    [-0.02, -0.05],
    [0.02, -0.05],
    [0.045, -0.02],
    [0.045, HEIGHT + 0.036 - y],
    [0.16, HEIGHT + 0.036 - y],
    [0.165, HEIGHT + 0.06 - y],
    [0.12, HEIGHT + 0.092 - y],
    [0, HEIGHT + 0.092 - y],
    [-0.035, HEIGHT + 0.05 - y],
  ];
  return new Group().add(mesh(radialPlate(hook, 0.062), m.titanium));
}

const axisX = new Vector3(1, 0, 0);
const axisY = new Vector3(0, 1, 0);
const turn = new Quaternion();
const swing = new Quaternion();
const at = new Vector3();
const one = new Vector3(1, 1, 1);
const matrix = new Matrix4();

/** Fifteen clamps, sorted so the ones over the opening leave with it. */
class Latches {
  readonly group = new Group();
  private readonly away = new Group();
  private readonly fader = new Fader();
  private readonly sets: { instances: Instances; azimuths: number[] }[];

  constructor(m: Finishes) {
    const parts = bake(buildLatch(m));
    const azimuths = Array.from({ length: LATCHES }, (_, i) => EDGE + BAY + (i / LATCHES) * TAU);
    const removed = azimuths.filter((a) => a < EDGE + WEDGE.width);
    const kept = azimuths.filter((a) => a >= EDGE + WEDGE.width);
    this.sets = [
      { instances: new Instances(parts, kept.length), azimuths: kept },
      { instances: new Instances(parts.map((p) => ({ ...p, material: this.fader.of(p.material) })), removed.length), azimuths: removed },
    ];
    const [stay, leave] = this.sets;
    if (stay && leave) {
      this.away.add(leave.instances.group);
      this.group.add(stay.instances.group, this.away);
    }
  }

  update(open: number, cut: number): void {
    swing.setFromAxisAngle(axisX, -LATCH_SWING * open);
    for (const { instances, azimuths } of this.sets) {
      for (let i = 0; i < azimuths.length; i++) {
        const phi = azimuths[i] ?? 0;
        at.set(Math.sin(phi) * LATCH_PIVOT.r, LATCH_PIVOT.y, Math.cos(phi) * LATCH_PIVOT.r);
        instances.place(i, matrix.compose(at, turn.setFromAxisAngle(axisY, phi).multiply(swing), one));
      }
      instances.commit();
    }
    this.away.position.set(Math.sin(WEDGE.center), 0, Math.cos(WEDGE.center)).multiplyScalar(SLIDE * cut);
    this.away.visible = cut < 0.985;
    this.fader.set(1 - cut);
  }
}

export function createHotStage(shared: Materials): Assembly {
  const m = finishes(shared);
  const root = new Group();
  const section = (build: (b: SectionBuilder, m: Finishes) => void) => new Section(WEDGE, SLIDE, (b) => build(b, m));
  const lower = section(buildLower);
  const truss = section(buildTruss);
  const dome = section(buildDome);
  const shield = section(buildShield);
  const upper = section(buildUpper);
  const ship = section(buildShip);
  const latches = new Latches(m);
  const crown = new Group().add(upper.group, latches.group);
  root.add(lower.group, truss.group, dome.group, shield.group, crown, ship.group);
  const sections = [lower, truss, dome, shield, upper, ship];

  const spot = (phi: number, r: number, y: number): [number, number, number] => polar(degrees(phi), r, y).toArray();
  const callouts = new Callouts()
    .add("Ship Aft Interface", ship.group, spot(-20, RADIUS + 0.05, 2.2))
    .add("Release Clamp", crown, spot(98, 4.2, 1.86), { closed: spot(146, 4.2, 1.86) })
    .add("Upper Ring", crown, spot(-20, RADIUS, 1.65))
    .add("Truss Strut", truss.group, spot(-25, TRUSS_RADIUS, 0.76))
    .add("Vent Opening", truss.group, spot(-16, TRUSS_RADIUS, 1.05))
    .add("Shield Plate", shield.group, spot(200, 2.4, 1.22))
    .add("Pressure Dome", dome.group, spot(86, 3.0, 0.98), { exploded: spot(60, 3.9, 0.6), closed: null })
    .add("Booster Flange", lower.group, spot(-16, RADIUS, 0.06));

  return {
    root,
    labels: callouts.labels,
    focus: {},
    view: { azimuth: 30, elevation: 20 },
    update({ stageSep, cut, explode }) {
      const apart = stage(explode, 0, 1);
      const lift = LIFT * stagingTravel(stageSep);
      for (const s of sections) s.open(cut);
      latches.update(Math.max(apart, stage(stageSep, STAGING.ignition, STAGING.release)), cut);
      truss.group.position.y = 1.15 * apart;
      dome.group.position.y = 3.35 * apart;
      shield.group.position.y = 4.7 * apart;
      crown.position.y = 5.6 * apart;
      ship.group.position.y = 7.1 * apart + lift;
      callouts.update(cut, explode);
    },
  };
}
