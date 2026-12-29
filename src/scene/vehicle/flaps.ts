import { BufferAttribute, BufferGeometry, Group, Matrix4, Quaternion, ShapeUtils, Vector2, Vector3 } from "three";
import { SECTION_SPAN, shipOuterRadius } from "../../dimensions";
import { mesh, polar, revolve, ring, type P2 } from "../kit";
import type { Materials } from "../materials";
import { degrees, type Section } from "./section";
import { loft, onHull } from "./shapes";

interface FlapSpec {
  /** Hinge azimuth from windward; the flap on the other side mirrors it. */
  azimuth: number;
  /** Vehicle-space y of the hinge ends. */
  hinge: readonly [number, number];
  /** Planform as [outboard, up from the hinge foot], counter-clockwise from the foot. */
  planform: (length: number) => P2[];
  /** Half thickness at the root and at the tip. */
  thickness: readonly [number, number];
}

export const FORWARD_FLAP: FlapSpec = {
  azimuth: degrees(112),
  hinge: [114.3, 119.7],
  // The hinge leans inwards with the ogive, so the foot drops outboard to stay level and the tip stands upright.
  planform: (l) => [[0, 0.34], [2.95, -0.72], [3.42, 0.5], [0.5, l - 0.02], [0, l - 0.02]],
  thickness: [0.17, 0.08],
};

export const AFT_FLAP: FlapSpec = {
  azimuth: degrees(90),
  hinge: [73.4, 82],
  planform: (l) => [[0, 0.02], [3.45, 0.02], [3.9, 0.55], [3.9, 3.7], [1.15, l - 0.45], [0.5, l - 0.02], [0, l - 0.02]],
  thickness: [0.2, 0.1],
};

const BARREL = 0.24;
const CLEARANCE = 0.04;
const EDGE = 0.15;
/** The lower aft pod ends inside the skirt, clear of the hot-staging ring. */
const POD_FLOOR = SECTION_SPAN.shipAft[0] + 0.03;
const UP = new Vector3(0, 1, 0);
const turn = new Quaternion();

/** Hinge axis radius at height y. The axis is straight, so on the ogive it clears the fullest point. */
function hingeLine({ hinge: [bottom, top] }: FlapSpec): (y: number) => number {
  const chord = (y: number) => {
    const t = (y - bottom) / (top - bottom);
    return shipOuterRadius(bottom) * (1 - t) + shipOuterRadius(top) * t;
  };
  let bulge = 0;
  for (let i = 0; i <= 20; i++) {
    const y = bottom + ((top - bottom) * i) / 20;
    bulge = Math.max(bulge, shipOuterRadius(y) - chord(y));
  }
  return (y) => chord(y) + bulge + BARREL + CLEARANCE * 2;
}

/** Outline with rounded corners: points and outward normals. */
function rounded(corners: readonly P2[], radius: number): { p: P2; n: P2 }[] {
  const out: { p: P2; n: P2 }[] = [];
  const unit = (a: P2, b: P2): P2 => {
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
  };
  corners.forEach((c, i) => {
    const before = corners[(i + corners.length - 1) % corners.length] ?? c;
    const after = corners[(i + 1) % corners.length] ?? c;
    const d0 = unit(before, c);
    const d1 = unit(c, after);
    const n0: P2 = [d0[1], -d0[0]];
    const n1: P2 = [d1[1], -d1[0]];
    const turn = Math.acos(Math.min(1, Math.max(-1, d0[0] * d1[0] + d0[1] * d1[1])));
    const cut = radius * Math.tan(turn / 2);
    const centre: P2 = [c[0] - d0[0] * cut - n0[0] * radius, c[1] - d0[1] * cut - n0[1] * radius];
    const steps = Math.max(2, Math.ceil(turn / 0.16));
    const a0 = Math.atan2(n0[1], n0[0]);
    for (let s = 0; s <= steps; s++) {
      const a = a0 + (turn * s) / steps;
      const n: P2 = s === steps ? n1 : [Math.cos(a), Math.sin(a)];
      out.push({ p: [centre[0] + n[0] * radius, centre[1] + n[1] * radius], n });
    }
  });
  return out;
}

/**
 * One face of the plate, from the middle of its rounded edge to the flat. x is outboard, y runs up the
 * hinge and z is the plate normal, positive on the side this face looks to.
 */
function plateFace(spec: FlapSpec, length: number, sign: 1 | -1, from: number, to: number, flat: boolean): BufferGeometry {
  const outline = rounded(spec.planform(length), EDGE + 0.02);
  const reach = Math.max(...outline.map((o) => o.p[0]));
  const [root, tip] = spec.thickness;
  const rings = 7;
  const position: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  const inset = (a: number) => EDGE * (1 - Math.cos(a));
  const push = ({ p, n: normal }: { p: P2; n: P2 }, a: number) => {
    const [x, y] = [p[0] - normal[0] * inset(a), p[1] - normal[1] * inset(a)];
    const half = root + (tip - root) * Math.max(0, x / reach);
    position.push(x, y, sign * half * Math.sin(a));
    // Tiles are laid out flat: past the flat of the plate they go on by the length of the bend.
    const bend = ((EDGE + half) / 2) * (Math.PI / 2 - a) - EDGE;
    uv.push(p[0] + normal[0] * bend, p[1] + normal[1] * bend);
  };
  const n = outline.length;
  const count = Math.max(1, Math.round((rings * (to - from)) / (Math.PI / 2)));
  for (let j = 0; j <= count; j++) {
    const a = from + ((to - from) * j) / count;
    for (const point of outline) push(point, a);
  }
  for (let j = 0; j < count; j++) {
    for (let k = 0; k < n; k++) {
      const a = j * n + k;
      const b = j * n + ((k + 1) % n);
      if (sign > 0) index.push(a, b, a + n, a + n, b, b + n);
      else index.push(a, a + n, b, a + n, b + n, b);
    }
  }
  if (flat) {
    const base = count * n;
    const contour = outline.map(({ p, n: normal }) => new Vector2(p[0] - normal[0] * EDGE, p[1] - normal[1] * EDGE));
    for (const [a = 0, b = 0, c = 0] of ShapeUtils.triangulateShape(contour, [])) {
      if (sign > 0) index.push(base + a, base + b, base + c);
      else index.push(base + a, base + c, base + b);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array(position), 3));
  g.setAttribute("uv", new BufferAttribute(new Float32Array(uv), 2));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

export class Flap {
  /** Carries the moving plate; +x points outboard and y runs along the hinge. */
  readonly pivot = new Group();
  private readonly rest: Quaternion;
  private readonly home: Vector3;
  private readonly outboard: Vector3;

  constructor(
    m: Materials,
    spec: FlapSpec,
    private readonly side: 1 | -1,
  ) {
    const [bottom, top] = spec.hinge;
    const radius = hingeLine(spec);
    const phi = spec.azimuth * side;
    const foot = polar(phi, radius(bottom), bottom);
    const axis = polar(phi, radius(top), top).sub(foot);
    const length = axis.length();
    axis.normalize();
    const outboard = polar(phi, 1).addScaledVector(axis, -polar(phi, 1).dot(axis)).normalize();
    this.pivot.applyMatrix4(
      new Matrix4().makeBasis(outboard, axis, new Vector3().crossVectors(outboard, axis)).setPosition(foot),
    );
    this.rest = this.pivot.quaternion.clone();
    this.home = foot;
    this.outboard = outboard;

    const plate = new Group();
    const windward = side;
    const leeward = side > 0 ? -1 : 1;
    const quarter = Math.PI / 2;
    // The pods are cut level, so on the leaning hinge a square shaft end needs this much room.
    const shoulder = 0.02 + BARREL * Math.sqrt(1 / axis.y ** 2 - 1);
    plate.add(
      mesh(plateFace(spec, length, windward, 0, quarter, true), m.flapTps),
      // Tiles wrap the edge and stop where the leeward face goes flat.
      mesh(plateFace(spec, length, leeward, 0, quarter * 0.72, false), m.flapTps),
      mesh(plateFace(spec, length, leeward, quarter * 0.72, quarter, true), m.steel),
      mesh(revolve(ring(0, BARREL - 0.02, shoulder, length - shoulder), { segments: 32 }), m.machined),
    );
    for (let y = 0.5; y < length - 0.3; y += 0.78) {
      plate.add(mesh(revolve(ring(0.1, BARREL, y, y + 0.22), { segments: 32 }), m.castDark));
    }
    // The shaft ends in thinner journals. They reach into the pods, so they stay out of the plate that must clear them.
    const journals = [ring(0, 0.13, -0.12, shoulder + 0.01), ring(0, 0.13, length - shoulder - 0.01, length + 0.12)]
      .map((outline) => mesh(revolve(outline, { segments: 24 }), m.machined));
    this.pivot.add(m.alloys.cast(plate), ...journals);
  }

  /** Moves the whole flap `distance` metres off the hull. */
  stepAside(distance: number): void {
    this.pivot.position.copy(this.home).addScaledVector(this.outboard, distance);
  }

  update(angle: number): void {
    this.pivot.quaternion.copy(this.rest).multiply(turn.setFromAxisAngle(UP, angle * this.side));
  }
}

/**
 * Fixed fairing on the hull: a tiled ramp in front of the hinge barrel, a trough under it and a closed
 * pod at each end. The leeward side stays below the plate at its full 90 degree fold.
 */
export function addHingeFairing(section: Section, spec: FlapSpec, side: 1 | -1, from: number, to: number): void {
  const { m } = section;
  const [bottom, top] = spec.hinge;
  const radius = hingeLine(spec);
  const phi = spec.azimuth * side;
  const face = BARREL + CLEARANCE;
  const windward = 0.86;
  const leeward = 0.62;
  const at = (y: number) => {
    const hull = shipOuterRadius(y);
    return { hull, height: radius(Math.min(top, Math.max(bottom, y))) - hull, map: onHull(phi, hull, y, side) };
  };
  const ease = (t: number) => t * t * (3 - 2 * t);
  const steps = 9;

  const span = (a: number, b: number, count: number) => Array.from({ length: count + 1 }, (_, i) => a + ((b - a) * i) / count);
  const y0 = Math.max(from, bottom - 0.025);
  const y1 = Math.min(to, top + 0.025);
  const ramp = span(y0, y1, 14).map((y) => {
    const { height, map } = at(y);
    const crest = height + 0.1;
    const rise = span(0, 1, steps).map((t): P2 => [-windward + (windward - face) * t, 0.004 + crest * ease(t) ** 0.8]);
    const foot = span(0, 1, 4).map((t): P2 => [-face - (windward - face) * t, -0.01]);
    return { polygon: [...rise, ...foot], map };
  });
  const trough = span(y0, y1, 14).map((y) => {
    const { height, map } = at(y);
    const floor = height - BARREL - CLEARANCE;
    return {
      polygon: [
        [-face - 0.02, floor],
        [0.2, floor],
        [0.4, floor * 0.45],
        [leeward, 0.004],
        [leeward, -0.01],
        [0.2, -0.01],
        [-face - 0.02, -0.01],
      ] satisfies P2[],
      map,
    };
  });
  section.outside.add(mesh(loft(ramp), m.fairingTps), mesh(loft(trough), m.steel));

  const pod = (end: number, direction: 1 | -1) => {
    const start = end + direction * 0.018;
    const length = direction < 0 ? Math.min(1.17, start - POD_FLOOR) : 1.17;
    const stations = span(0, Math.PI / 2, 14).map((a) => {
      const t = Math.sin(a);
      const y = start + direction * t * length;
      const { height, map } = at(y);
      const k = Math.max(0.03, Math.sqrt(1 - t * t));
      const crest = (height + BARREL * 0.75) * k;
      const w = 0.35 + 0.65 * k;
      const hump = span(0, 1, 16).map((u): P2 => {
        const x = -windward + (windward + leeward) * u;
        return [x * w, 0.004 + crest * Math.sin(Math.PI * u) ** 0.85];
      });
      const foot = span(0, 1, 5).map((u): P2 => [(leeward - (windward + leeward) * u) * w, -0.01]);
      return { polygon: [...hump, ...foot], map };
    });
    section.outside.add(mesh(loft(stations), m.fairingTps));
  };
  if (from <= bottom) pod(bottom, -1);
  if (to >= top) pod(top, 1);
}

/** Middle of the plate, for callouts on `Flap.pivot`. */
export const flapCentre = (spec: FlapSpec): Vector3 => {
  const [bottom, top] = spec.hinge;
  return new Vector3(spec === AFT_FLAP ? 2.4 : 1.6, (top - bottom) * (spec === AFT_FLAP ? 0.42 : 0.28), 0);
};
