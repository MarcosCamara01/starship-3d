import { Group, Matrix4, Quaternion, Vector3 } from "three";
import { RADIUS, STAGING, stagingTravel } from "../../dimensions";
import type { Assembly } from "../../types";
import { bake, domeContour, Fader, Instances, mesh, polar, revolve, ring, rod, stage, TAU, wall, type P2 } from "../kit";
import type { Materials } from "../materials";
import { Callouts } from "../mechanisms/callouts";
import { finishes, type Finishes } from "../mechanisms/finishes";
import { Section, type SectionBuilder, type Wedge } from "../mechanisms/section";
import { bolts, prism, sectioned, type XZ } from "../mechanisms/solids";

/** y = 0 is the weld to the methane tank of the booster and y = 2.3 the staging plane. */
const HEIGHT = 2.3;
const LIFT = 1.5;
const degrees = (d: number) => (d * Math.PI) / 180;

const BAYS = 20;
const BAY = TAU / BAYS;
/** Five whole truss bays, so the section never slices a strut. */
const WEDGE: Wedge = { center: degrees(36), width: BAY * 5 };
const EDGE = WEDGE.center - WEDGE.width / 2;
const SLIDE = 2.2;

const TRUSS_RADIUS = 4.36;
/** Pin through the clevis at the foot of each pair of struts. */
const FOOT_PIN = { r: 4.47, y: 0.3 } as const;
/** Lower edge of the ring under the ship. */
const CROWN = 1.99;
/** Top of the methane tank. The steel plates over it are the only thing between it and the ship engines. */
const DOME = { radius: 4.2, y: 0.08, height: 1.74, skin: 0.03 } as const;
const SHIELD_GAP = 0.055;

const LATCHES = 15;
/** Half a pitch in, so no clamp stands on a section plane. */
const LATCH_START = EDGE + TAU / LATCHES / 2;
const LATCH_PIVOT = { r: 4.165, y: HEIGHT - 0.095 } as const;
const LATCH_SWING = degrees(62);
/** Lay a contour drawn as [radius, y] against a radial plane, `width` thick and centred on azimuth 0. */
const radialPlate = (contour: readonly P2[], width: number) =>
  prism(contour.map(([r, y]): XZ => [y, r]), -width / 2, width / 2, { bevel: width * 0.1 }).applyMatrix4(
    new Matrix4().makeBasis(new Vector3(0, 1, 0), new Vector3(1, 0, 0), new Vector3(0, 0, 1)).scale(new Vector3(1, -1, 1)),
  );

/** Top of the tank wall with the crown forging welded to it. There is no joint to unbolt. */
function buildLower(b: SectionBuilder, m: Finishes): void {
  const R = RADIUS;
  b.solid(ring(R - 0.014, R, -0.62, -0.012), m.skin, m.cutFace, 192);
  b.solid([[4.3, 0], [R, 0], [R, 0.1], [4.42, 0.1], [4.42, 0.035], [4.3, 0.035]], m.forged, m.cutFace, 192);
  // Weld bead.
  b.solid([[R - 0.02, -0.014], [R, -0.02], [R + 0.009, -0.006], [R, 0.008], [R - 0.02, 0.002]], m.machined, m.cutFaceMetal, 192);
  b.around(BAYS * 3, EDGE + BAY / 6, () => mesh(prism([[-0.02, R + 0.001], [0.02, R + 0.001], [0.02, R + 0.045], [-0.02, R + 0.045]], -0.6, -0.04, { bevel: 0.004 }), m.sheet));
  // Forged pads that spread each truss foot into the wall.
  b.around(BAYS, EDGE + BAY / 2, () => mesh(prism([[-0.17, R + 0.001], [0.17, R + 0.001], [0.17, R + 0.055], [-0.17, R + 0.055]], -0.6, 0.09, { bevel: 0.01 }), m.forged));
}

function buildTruss(b: SectionBuilder, m: Finishes): void {
  b.solid(ring(4.3, 4.415, 0.037, 0.12), m.forged, m.cutFace, 192);
  b.solid(ring(4.285, 4.405, CROWN - 0.08, CROWN - 0.002), m.forged, m.cutFace, 192);
  // Two tubes rise from every foot and lean to the heads half a bay away. Each is swaged down to an eye on the pin.
  b.around(BAYS, EDGE + BAY / 2, () => {
    const g = new Group();
    for (const side of [-1, 1]) {
      const foot = polar(side * 0.028, FOOT_PIN.r, FOOT_PIN.y);
      const top = polar((side * BAY) / 2 - side * 0.045, TRUSS_RADIUS, CROWN - 0.12);
      const along = (t: number) => foot.clone().lerp(top, t);
      g.add(
        rod(along(0.03), along(0.1), 0.042, m.sheet, 24),
        rod(along(0.1), along(0.26), 0.042, m.sheet, 24, 0.09),
        rod(along(0.26), along(0.84), 0.09, m.sheet, 24),
        rod(along(0.84), top, 0.09, m.sheet, 24, 0.055),
      );
      const eye = mesh(revolve(ring(0.0355, 0.075, -0.042, 0.042), { segments: 28 }), m.forged, foot);
      eye.rotation.z = Math.PI / 2;
      g.add(eye);
      const cap = mesh(revolve(ring(0, 0.115, CROWN - 0.16, CROWN - 0.079), { segments: 28 }), m.forged, [top.x, 0, top.z]);
      g.add(cap);
      g.add(mesh(prism([[side * 0.235 - 0.022, 4.36], [side * 0.235 + 0.022, 4.36], [side * 0.235 + 0.022, 4.55], [side * 0.235 - 0.022, 4.55]], 0.102, 0.42, { bevel: 0.006 }), m.castDark));
    }
    g.add(mesh(prism([[-0.257, 4.425], [0.257, 4.425], [0.257, 4.55], [-0.257, 4.55]], 0.102, 0.17, { bevel: 0.006 }), m.castDark));
    const pin = mesh(revolve(ring(0, 0.035, -0.29, 0.29), { segments: 20 }), m.bearing, [0, FOOT_PIN.y, FOOT_PIN.r]);
    pin.rotation.z = Math.PI / 2;
    return g.add(pin);
  });
}

const shellProfile = (offset: number, thickness: number) =>
  wall(domeContour(DOME.radius + offset, DOME.y + 0.02, DOME.height + offset, 40), thickness);

function buildDome(b: SectionBuilder, m: Finishes): void {
  b.solid(shellProfile(0, DOME.skin), m.sheet, m.cutFace, 160);
  b.solid([[4.08, 0.037], [4.292, 0.037], [4.292, 0.075], [4.212, 0.075], [4.212, 0.1], [4.08, 0.1]], m.forged, m.cutFace, 160);
    // Radial ribs under the skin.
  const under = domeContour(DOME.radius - DOME.skin - 0.002, DOME.y + 0.02, DOME.height - DOME.skin - 0.002, 28).slice(3, -4);
  const sweep = 0.006;
  b.around(15, EDGE + BAY, () => mesh(revolve(wall(under, 0.11), { start: -sweep / 2, sweep, segments: 200 }), m.forged));
  const hoop = under[Math.floor(under.length * 0.62)] ?? [2, 1];
  b.solid(ring(hoop[0] - 0.02, hoop[0] + 0.02, hoop[1] - 0.24, hoop[1] - 0.118), m.forged, m.cutFace, 120);
}

/** Loose steel plates on stand-offs: each may grow with heat without loading the dome. */
function buildShield(b: SectionBuilder, m: Finishes): void {
  const tones = (["#b8b6b0", "#aeaca8", "#aea79b", "#bcb8b1"] as const).map((colour) => {
    const tint = m.sheet.clone();
    tint.color.set(colour);
    tint.roughness = 0.44;
    return tint;
  });
  const contour = domeContour(DOME.radius + SHIELD_GAP, DOME.y + 0.02, DOME.height + SHIELD_GAP, 72);
  // Counts divide by four, so every row has a joint on both section planes.
  const rows = [[2, 12, 48], [12, 22, 48], [22, 32, 32], [32, 43, 32], [43, 54, 16], [54, 65, 16]] as const;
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
    [[4.25, CROWN], [R, CROWN], [R, HEIGHT], [4.235, HEIGHT], [4.235, HEIGHT - 0.028], [R - 0.025, HEIGHT - 0.028], [R - 0.025, CROWN + 0.028], [4.25, CROWN + 0.028]],
    m.steel,
    m.cutFace,
    192,
  );
  b.around(BAYS * 6, EDGE + BAY / 12, () => bolts([new Vector3(0, CROWN + 0.028, 4.3)], new Vector3(0, 1, 0), 0.016, m.bolt));
  // Web stiffeners between the flanges.
  b.around(BAYS * 3, EDGE + BAY / 6, () =>
    mesh(radialPlate([[4.26, CROWN + 0.029], [4.474, CROWN + 0.029], [4.474, HEIGHT - 0.029], [4.245, HEIGHT - 0.029], [4.245, HEIGHT - 0.06], [4.36, HEIGHT - 0.14], [4.36, CROWN + 0.13]], 0.012), m.forged),
  );
  // Latch clevises hang from the inner edge.
  b.around(LATCHES, LATCH_START, () => {
    const g = new Group();
    for (const x of [-0.052, 0.052]) {
      const ear = mesh(radialPlate(([[4.12, -0.135], [4.165, -0.15], [4.234, -0.2], [4.234, -0.03], [4.165, -0.05], [4.12, -0.065]] as const).map(([r, dy]): P2 => [r, HEIGHT + dy]), 0.016), m.forged);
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
  const top = HEIGHT + 0.56;
  const y = HEIGHT + 0.002;
  const rib = HEIGHT + 0.4;
  b.solid([[4.235, y], [R, y], [R, top], [R - 0.022, top], [R - 0.022, y + 0.03], [4.235, y + 0.03]], m.steel, m.cutFace, 192);
  b.solid([[4.34, rib], [R - 0.0225, rib], [R - 0.0225, rib + 0.012], [4.352, rib + 0.012], [4.352, rib + 0.06], [4.34, rib + 0.06]], m.sheet, m.cutFace, 160);
  b.around(BAYS * 3, EDGE + BAY / 6, () =>
    mesh(radialPlate([[4.29, y + 0.031], [R - 0.023, y + 0.031], [R - 0.023, rib - 0.001], [4.45, rib - 0.001]], 0.012), m.forged),
  );
  // Windward tiles stop short of the joint.
  const skin = (from: number, to: number) =>
    sectioned(revolve(ring(R + 0.004, R + 0.05, y + 0.08, top), { start: from, sweep: to - from, segments: 192 }), m.tps, m.cutFace);
  const cutFrom = EDGE;
  const cutTo = EDGE + WEDGE.width;
  b.kept.add(skin(-Math.PI / 2, cutFrom));
  b.removed.add(skin(cutFrom, Math.min(cutTo, Math.PI / 2)));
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
    const azimuths = Array.from({ length: LATCHES }, (_, i) => LATCH_START + (i / LATCHES) * TAU);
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
    this.fader.fade(cut);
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
    .add("Ship Aft Interface", ship.group, spot(-20, RADIUS + 0.05, 2.7))
    .add("Release Clamp", crown, spot(147.3, 4.145, 2.243), { exploded: spot(51, 4.077, 2.346) })
    .add("Upper Ring", crown, spot(-20, RADIUS, 2.14))
    .add("Truss Strut", truss.group, spot(-31.5, 4.5, 1.05))
    .add("Vent Opening", truss.group, spot(-18, TRUSS_RADIUS, 1.45))
    .add("Shield Plate", shield.group, spot(132, 2.732, 1.476), { exploded: spot(59, 2.062, 1.656) })
    .add("Pressure Dome", dome.group, spot(81, 1.634, 1.664), { exploded: spot(62, 3.822, 0.821), closed: null })
    .add("Welded Booster Crown", lower.group, spot(-9, RADIUS, -0.2));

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
      dome.group.position.y = 3.6 * apart;
      shield.group.position.y = 5.5 * apart;
      crown.position.y = 6.8 * apart;
      ship.group.position.y = 8.5 * apart + lift;
      callouts.update(cut, explode);
    },
  };
}
