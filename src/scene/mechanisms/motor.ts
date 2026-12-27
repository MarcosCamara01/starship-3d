import { Group, SphereGeometry, type BufferGeometry } from "three";
import { baked, boltCircle, merge, mesh, polar, revolve, ring, TAU, type P2 } from "../kit";
import type { Finishes } from "./finishes";
import type { SectionBuilder } from "./section";
import { block, circle, prism, rect, roundRect } from "./solids";

/** Deep-groove ball bearing on +y. Races are separate so each can join the part it is pressed into. */
export interface BearingSpec {
  inner: number;
  outer: number;
  y0: number;
  y1: number;
  balls: number;
}

const mean = ({ inner, outer }: BearingSpec) => (inner + outer) / 2;
const ballRadius = ({ inner, outer }: BearingSpec) => (outer - inner) * 0.29;

/** Race profile with its groove. `side` 1 is the inner race. */
export function race(b: BearingSpec, side: 1 | -1): P2[] {
  const r = ballRadius(b) * 1.03;
  const mid = (b.y0 + b.y1) / 2;
  const land = mean(b) - side * r * 0.55;
  const back = side === 1 ? b.inner : b.outer;
  const reach = Math.sqrt(r * r - (r * 0.55) ** 2);
  const groove = Array.from({ length: 9 }, (_, i): P2 => {
    const y = -reach + (2 * reach * i) / 8;
    return [mean(b) - side * Math.sqrt(r * r - y * y), mid + y];
  });
  return [[back, b.y0], [land, b.y0], ...groove, [land, b.y1], [back, b.y1]];
}

export function ballSet(b: BearingSpec): BufferGeometry {
  return merge(
    Array.from({ length: b.balls }, (_, i) => {
      const p = polar((i / b.balls) * TAU, mean(b), (b.y0 + b.y1) / 2);
      return new SphereGeometry(ballRadius(b), 14, 10).translate(p.x, p.y, p.z);
    }),
  );
}

/** Turn of the ball set for one turn of the inner race. */
export const cageRatio = (b: BearingSpec) => 0.5 * (1 - (ballRadius(b) * 2) / (mean(b) * 2));

export interface MotorSpec {
  /** Outer radius of the casing. */
  radius: number;
  y0: number;
  y1: number;
  /** Shaft radius. */
  shaft: number;
  slots: number;
  poles: number;
}

const rings = ({ radius }: MotorSpec) => ({
  yokeOut: radius * 0.9,
  yokeIn: radius * 0.78,
  bore: radius * 0.52,
  rotor: radius * 0.505,
});
/** Active length, leaving room for the end turns. */
const stack = ({ y0, y1, radius }: MotorSpec) => ({ y0: y0 + radius * 0.24, y1: y1 - radius * 0.24 });

/** Finned casing: turned barrel plus axial cooling ribs. */
export function motorCasing(b: SectionBuilder, s: MotorSpec, m: Finishes): void {
  const { yokeOut } = rings(s);
  const wallOut = s.radius * 0.95;
  b.solid(ring(yokeOut + 0.0005, wallOut, s.y0, s.y1), m.castDark, m.cutFace);
  const pitch = (12 * Math.PI) / 180;
  b.around(Math.round(TAU / pitch), b.wedge.center - b.wedge.width / 2 + pitch * 0.42, () =>
    block([s.radius * 0.022, (s.y1 - s.y0) * 0.86, s.radius * 0.075], m.castDark, [0, (s.y0 + s.y1) / 2, s.radius * 0.968], 0.001),
  );
}

/** Laminated stator with one concentrated coil per tooth. */
export function motorStator(b: SectionBuilder, s: MotorSpec, m: Finishes): void {
  const { yokeOut, yokeIn, bore } = rings(s);
  const { y0, y1 } = stack(s);
  b.solid(ring(yokeIn, yokeOut, y0, y1), m.titanium, m.cutFace);
  const slot = TAU / s.slots;
  const width = bore * slot * 0.42;
  const reach = yokeIn - bore;
  const coilDepth = reach * 0.68;
  const build = width * 0.42;
  const TURNS = 6;
  const from = b.wedge.center - b.wedge.width / 2 + slot / 2;
  b.around(s.slots, from, () => {
    const g = new Group();
    g.add(block([width, y1 - y0, reach + 0.002], m.titanium, [0, (y0 + y1) / 2, bore + reach / 2 + 0.001], 0.0004));
    g.add(block([bore * slot * 0.86, y1 - y0, reach * 0.12], m.titanium, [0, (y0 + y1) / 2, bore + reach * 0.06], 0.0004));
    const h = y1 - y0;
    const t = coilDepth / TURNS;
    for (let i = 0; i < TURNS; i++) {
      // Coils fan out with radius, filling the slot as real windings do.
      const w = build * (1 + i * 0.09);
      const loop = prism(roundRect(width + w * 2, h + w * 2, w * 0.95, 3), 0, t * 0.94, {
        holes: [rect(-width / 2 - 0.0004, width / 2 + 0.0004, -h / 2 - 0.0004, h / 2 + 0.0004)],
        bevel: t * 0.2,
      });
      loop.rotateX(Math.PI / 2);
      loop.translate(0, (y0 + y1) / 2, bore + reach * 0.17 + (i + 1) * t);
      g.add(mesh(loop, m.windingCopper));
    }
    return g;
  });
}

/** Rotor with surface magnets, alternate poles in contrasting metal, on a hub with lightening holes. */
export function motorRotor(s: MotorSpec, m: Finishes): Group {
  const { rotor } = rings(s);
  const { y0, y1 } = stack(s);
  const g = new Group();
  const rim = rotor * 0.86;
  g.add(mesh(revolve(ring(rim * 0.86, rim, y0, y1), { segments: 64 }), m.titanium));
  const holes = Array.from({ length: 6 }, (_, i) => {
    const p = polar((i / 6) * TAU, (rim * 0.86 + s.shaft * 1.5) / 2);
    return circle((rim * 0.86 - s.shaft * 1.5) * 0.36, 18, p.x, p.z);
  });
  const mid = (y0 + y1) / 2;
  g.add(mesh(prism(circle(rim * 0.865, 64), mid - 0.012, mid + 0.012, { holes: [...holes, circle(s.shaft, 32)] }), m.titanium));
  g.add(mesh(revolve(ring(s.shaft, s.shaft * 1.5, mid - 0.04, mid + 0.04), { segments: 40 }), m.titanium));
  const pole = TAU / s.poles;
  for (let i = 0; i < s.poles; i++) {
    const magnet = revolve(ring(rim + 0.0004, rotor, y0, y1), { start: i * pole + pole * 0.05, sweep: pole * 0.9, segments: 96 });
    g.add(mesh(magnet, i % 2 ? m.bearing : m.castDark));
  }
  return baked(g);
}

/** Dished end cover with its bolts, closing the motor at y1. */
export function motorCover(s: MotorSpec, m: Finishes): Group {
  const g = new Group();
  const { radius: r, y1 } = s;
  g.add(
    mesh(
      revolve([
        [0, y1 + 0.004],
        [r * 0.95, y1 + 0.004],
        [r * 0.95, y1 + 0.02],
        [r * 0.86, y1 + 0.03],
        [r * 0.5, y1 + 0.036],
        [r * 0.42, y1 + 0.062],
        [r * 0.36, y1 + 0.068],
        [0, y1 + 0.068],
      ]),
      m.machined,
    ),
  );
  g.add(boltCircle(12, r * 0.905, r * 0.022, y1 + 0.022, m.machined));
  g.add(boltCircle(6, r * 0.28, r * 0.016, y1 + 0.068, m.machined));
  return baked(g);
}
