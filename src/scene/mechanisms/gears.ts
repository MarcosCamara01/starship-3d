import { BufferGeometry, Group, Matrix4, PlaneGeometry, Quaternion, Vector3, type Material, type Object3D } from "three";
import { bake, baked, Instances, merge, mesh, polar, revolve, ring, scaleUv, TAU } from "../kit";
import type { Finishes } from "./finishes";
import { arc, circle, prism, type XZ } from "./solids";

const PRESSURE = (20 * Math.PI) / 180;
const involute = (a: number) => Math.tan(a) - a;

interface Tooth {
  teeth: number;
  /** Pitch diameter per tooth, metres. */
  module: number;
}

/** Involute outline points for teeth `first` to `first + count`, with tooth k centred on azimuth k * TAU / teeth. */
function outline({ teeth, module }: Tooth, tip: number, root: number, slack: number, first = 0, count = teeth): XZ[] {
  const pitch = (teeth * module) / 2;
  const base = pitch * Math.cos(PRESSURE);
  const ra = pitch + tip * module;
  const rf = pitch - root * module;
  const half = (r: number) =>
    Math.PI / (2 * teeth) + involute(PRESSURE) - involute(Math.acos(Math.min(1, base / Math.max(r, base)))) + slack / pitch;
  const STEPS = 4;
  const flank = Array.from({ length: STEPS + 1 }, (_, i) => rf + ((ra - rf) * i) / STEPS);
  const out: XZ[] = [];
  const add = (phi: number, r: number) => out.push([Math.sin(phi) * r, Math.cos(phi) * r]);
  for (let k = first; k < first + count; k++) {
    const mid = (k / teeth) * TAU;
    for (const r of flank) add(mid - half(r), r);
    for (const r of [...flank].reverse()) add(mid + half(r), r);
  }
  return out;
}

export const pitchRadius = ({ teeth, module }: Tooth) => (teeth * module) / 2;

interface GearBody extends Tooth {
  y0: number;
  y1: number;
  holes?: readonly (readonly XZ[])[];
}

export function spurGear({ y0, y1, holes, ...tooth }: GearBody): BufferGeometry {
  return prism(outline(tooth, 1, 1.25, -tooth.module * 0.03), y0, y1, { holes, bevel: tooth.module * 0.12 });
}

/** Internal gear over part of a turn. Tooth spaces are centred on whole multiples of the pitch angle. */
export function ringGear(
  { y0, y1, ...tooth }: GearBody,
  outer: number,
  from: number,
  sweep: number,
  material: Material,
  cap: Material,
): Group {
  const { teeth } = tooth;
  const first = Math.round((from / TAU) * teeth + 0.5);
  const count = Math.round((sweep / TAU) * teeth);
  const inside = outline(tooth, 1.25, 1, tooth.module * 0.03, first, count);
  const inner = pitchRadius(tooth) - tooth.module;
  const start = arc(inner, from, from, 1).slice(0, 1);
  const end = arc(inner, from + sweep, from + sweep, 1).slice(0, 1);
  const back = arc(outer, from + sweep, from, Math.max(8, Math.round((sweep / TAU) * 96)));
  const g = new Group();
  g.add(mesh(prism([...start, ...inside, ...end, ...back], y0, y1), material));
  if (sweep < TAU - 1e-3) {
    for (const side of [0, 1] as const) {
      const face = scaleUv(new PlaneGeometry(outer - inner, y1 - y0), outer - inner, y1 - y0);
      const phi = from + sweep * side;
      const cut = mesh(face, cap);
      // Lift the coloured face half a millimetre off the solid it covers.
      cut.position.copy(polar(phi, (outer + inner) / 2, (y0 + y1) / 2)).addScaledVector(polar(phi + Math.PI / 2, 1), side === 1 ? 0.0005 : -0.0005);
      cut.rotation.y = phi + (side === 1 ? Math.PI / 2 : -Math.PI / 2);
      g.add(cut);
    }
  }
  return g;
}

const UP = new Vector3(0, 1, 0);
const ONE = new Vector3(1, 1, 1);
const spin = new Quaternion();
const place = new Vector3();
const matrix = new Matrix4();

export interface StageSpec {
  sun: number;
  planet: number;
  module: number;
  planets: number;
  /** Tooth face, bottom and top. The carrier plate sits below y0, towards the output. */
  y0: number;
  y1: number;
  plate: number;
}

/**
 * One epicyclic reduction with a fixed ring: sun in, carrier out, ratio 1 + ring / sun.
 * `fixtures` are extra solids welded to the carrier.
 */
export class PlanetaryStage {
  readonly ring: Tooth;
  readonly ratio: number;
  /** Turns with the output. Origin on the axis. */
  readonly carrier = new Group();
  /** Turns with the input. */
  readonly sun = new Group();
  readonly planets: Instances;
  /** Carrier azimuth at which every planet meshes with both sun and ring. */
  private readonly phase: number;
  private readonly orbit: number;

  constructor(readonly spec: StageSpec, m: Finishes, sunBore: number, fixtures: Object3D[] = []) {
    const { sun, planet, module, planets, y0, y1, plate } = spec;
    const teeth = sun + planet * 2;
    this.ring = { teeth, module };
    this.ratio = 1 + teeth / sun;
    this.phase = (Math.PI * (1 - planet)) / (teeth + sun);
    this.orbit = ((sun + planet) * module) / 2;

    const pin = planet * module * 0.17;
    const gear = new Group();
    const web = circle(pin * 1.02, 24);
    gear.add(mesh(spurGear({ teeth: planet, module, y0, y1, holes: [web] }), m.machined));
    this.planets = new Instances(bake(gear), planets);

    this.sun.add(mesh(spurGear({ teeth: sun, module, y0, y1, holes: [circle(sunBore, 28)] }), m.titanium));

    const body = new Group();
    const lobe = this.orbit + pin * 2;
    const disc: XZ[] = [];
    for (let i = 0; i < 96; i++) {
      const phi = (i / 96) * TAU;
      const swell = Math.pow(0.5 + 0.5 * Math.cos(phi * planets), 0.7);
      const r = this.orbit * 0.78 + (lobe - this.orbit * 0.78) * swell;
      disc.push([Math.sin(phi) * r, Math.cos(phi) * r]);
    }
    const eye = pitchRadius({ teeth: sun, module }) + module * 2;
    body.add(mesh(prism(disc, y0 - 0.006 - plate, y0 - 0.006, { bevel: 0.002 }), m.castDark));
    body.add(mesh(prism(disc, y1 + 0.006, y1 + 0.006 + plate * 0.6, { bevel: 0.002, holes: [circle(eye, 40)] }), m.castDark));
    for (let i = 0; i < planets; i++) {
      const p = polar((i / planets) * TAU, this.orbit);
      body.add(mesh(revolve(ring(0, pin, y0 - 0.006 - plate * 0.5, y1 + 0.01 + plate * 0.6), { segments: 28 }), m.bearing, p));
    }
    this.carrier.add(baked(body.add(...fixtures)));
  }

  /** Pose from the output angle. Returns the input angle that goes with it. */
  turn(output: number): number {
    const { sun, planet, planets } = this.spec;
    const input = output * this.ratio;
    this.carrier.rotation.y = this.phase + output;
    this.sun.rotation.y = input;
    for (let k = 0; k < planets; k++) {
      const at = this.phase + output + (k / planets) * TAU;
      const own = at + Math.PI - Math.PI / planet + ((at - input) * sun) / planet;
      place.set(Math.sin(at) * this.orbit, 0, Math.cos(at) * this.orbit);
      this.planets.place(k, matrix.compose(place, spin.setFromAxisAngle(UP, own), ONE));
    }
    this.planets.commit();
    return input;
  }
}

/** Straight splines standing proud of a shaft. */
export function splines(count: number, radius: number, height: number, y0: number, y1: number): BufferGeometry {
  const width = ((TAU * radius) / count) * 0.5;
  return merge(
    Array.from({ length: count }, (_, i) =>
      prism(
        [
          [-width / 2, radius - 0.002],
          [width / 2, radius - 0.002],
          [width * 0.36, radius + height],
          [-width * 0.36, radius + height],
        ],
        y0,
        y1,
        { bevel: 0.0015 },
      ).rotateY((i / count) * TAU),
    ),
  );
}
