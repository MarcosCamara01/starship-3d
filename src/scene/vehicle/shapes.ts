import { BoxGeometry, BufferAttribute, BufferGeometry, ExtrudeGeometry, Path, Shape, ShapeUtils, Vector2, Vector3 } from "three";
import { polar, TAU, type P2 } from "../kit";

const CREASE = Math.cos((34 * Math.PI) / 180);

/** Unit outward normal at each point of a contour listed bottom to top. */
export function contourNormals(contour: readonly P2[]): P2[] {
  return contour.map(([r, y], i): P2 => {
    const [r0, y0] = contour[Math.max(0, i - 1)] ?? [r, y];
    const [r1, y1] = contour[Math.min(contour.length - 1, i + 1)] ?? [r, y];
    const l = Math.hypot(r1 - r0, y1 - y0) || 1;
    return [(y1 - y0) / l, -(r1 - r0) / l];
  });
}

export function offsetContour(contour: readonly P2[], distance: number): P2[] {
  const normals = contourNormals(contour);
  return contour.map(([r, y], i): P2 => {
    const [nr, ny] = normals[i] ?? [1, 0];
    return [Math.max(0, r + nr * distance), y + ny * distance];
  });
}

interface PatchOptions {
  start: number;
  sweep: number;
  steps?: number;
  /** True for a surface seen from inside. */
  inward?: boolean;
  /** Texture coordinate along the contour, metres. Default: y. */
  v?: readonly number[];
  /** Radius at which u is measured. Default: the largest one. */
  uRadius?: number;
  normals?: readonly P2[];
}

/** Open surface of revolution, for skins that show one side only. Contour runs bottom to top. */
export function patch(contour: readonly P2[], options: PatchOptions): BufferGeometry {
  const { start, sweep, inward = false, v, steps = Math.max(2, Math.round((128 * sweep) / TAU)) } = options;
  const uRadius = options.uRadius ?? Math.max(...contour.map((p) => p[0]));
  const normals = options.normals ?? contourNormals(contour);
  const sign = inward ? -1 : 1;
  const position: number[] = [];
  const normal: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  contour.forEach(([r, y], j) => {
    const [nr, ny] = normals[j] ?? [1, 0];
    for (let s = 0; s <= steps; s++) {
      const phi = start + (sweep * s) / steps;
      position.push(Math.sin(phi) * r, y, Math.cos(phi) * r);
      normal.push(Math.sin(phi) * nr * sign, ny * sign, Math.cos(phi) * nr * sign);
      uv.push(phi * uRadius, v?.[j] ?? y);
    }
  });
  for (let j = 0; j < contour.length - 1; j++) {
    for (let s = 0; s < steps; s++) {
      const a = j * (steps + 1) + s;
      const b = a + steps + 1;
      if (inward) index.push(a, b, a + 1, a + 1, b, b + 1);
      else index.push(a, a + 1, b, b, a + 1, b + 1);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array(position), 3));
  g.setAttribute("normal", new BufferAttribute(new Float32Array(normal), 3));
  g.setAttribute("uv", new BufferAttribute(new Float32Array(uv), 2));
  g.setIndex(index);
  return g;
}

export interface LoftSection {
  /** Closed section polygon in its own plane. Every section has the same number of points. */
  polygon: readonly P2[];
  map: (a: number, b: number) => Vector3;
}

/**
 * Closed solid through a series of matching sections, with UVs in metres. Edges between sides sharper than
 * 34 degrees stay crisp. Normals follow the section grid rather than its triangles, so bars that continue
 * from one section into the next shade as one.
 */
export function loft(sections: readonly LoftSection[]): BufferGeometry {
  const n = sections[0]?.polygon.length ?? 0;
  const last = sections.length - 1;
  const rings = sections.map(({ polygon, map }) => polygon.map(([a, b]) => map(a, b)));
  const at = (j: number, k: number) => rings[Math.min(last, Math.max(0, j))]?.[(k + n) % n] ?? new Vector3();
  const centres = rings.map((ring) => ring.reduce((sum, p) => sum.add(p), new Vector3()).divideScalar(n));
  const lengths = centres.map(() => 0);
  centres.forEach((c, j) => {
    const before = centres[j - 1];
    if (before) lengths[j] = (lengths[j - 1] ?? 0) + c.distanceTo(before);
  });

  // The sign of the volume tells whether this polygon and direction wind outwards.
  const origin = at(0, 0);
  let volume = 0;
  const wedge = (p: Vector3, q: Vector3, r: Vector3) =>
    p.clone().sub(origin).dot(q.clone().sub(origin).cross(r.clone().sub(origin)));
  for (let j = 0; j < last; j++) {
    for (let k = 0; k < n; k++) {
      volume += wedge(at(j, k), at(j, k + 1), at(j + 1, k)) + wedge(at(j + 1, k), at(j, k + 1), at(j + 1, k + 1));
    }
  }
  const outward = volume >= 0;

  const sideNormal = (j: number, k: number) => {
    const around = at(j, k + 1).clone().sub(at(j, k));
    const along = at(j + 1, k).clone().add(at(j + 1, k + 1)).sub(at(j - 1, k)).sub(at(j - 1, k + 1));
    return around.cross(along).multiplyScalar(outward ? 1 : -1).normalize();
  };
  const blend = (own: Vector3, other: Vector3) => (own.dot(other) < CREASE ? own : own.clone().add(other).normalize());

  const position: number[] = [];
  const normal: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  const push = (p: Vector3, nrm: Vector3, u: number, v: number) => {
    position.push(p.x, p.y, p.z);
    normal.push(nrm.x, nrm.y, nrm.z);
    uv.push(u, v);
  };
  const face = (a: number, b: number, c: number) => (outward ? index.push(a, b, c) : index.push(a, c, b));
  const around = rings.map(() => 0);
  for (let k = 0; k < n; k++) {
    const base = position.length / 3;
    for (let j = 0; j <= last; j++) {
      const own = sideNormal(j, k);
      const u = around[j] ?? 0;
      const next = u + at(j, k).distanceTo(at(j, k + 1));
      push(at(j, k), blend(own, sideNormal(j, k - 1)), u, lengths[j] ?? 0);
      push(at(j, k + 1), blend(own, sideNormal(j, k + 1)), next, lengths[j] ?? 0);
      around[j] = next;
    }
    for (let j = 0; j < last; j++) {
      const a = base + j * 2;
      face(a, a + 1, a + 2);
      face(a + 2, a + 1, a + 3);
    }
  }

  for (const end of [0, last]) {
    const section = sections[end];
    const own = centres[end];
    const other = centres[end === 0 ? 1 : last - 1];
    if (!section || !own || !other) continue;
    const facing = own.clone().sub(other).normalize();
    const base = position.length / 3;
    section.polygon.forEach(([a, b], k) => push(at(end, k), facing, a, b));
    for (const [i0 = 0, i1 = 0, i2 = 0] of ShapeUtils.triangulateShape(section.polygon.map(([a, b]) => new Vector2(a, b)), [])) {
      const turn = at(end, i1).clone().sub(at(end, i0)).cross(at(end, i2).clone().sub(at(end, i0)));
      if (turn.dot(facing) > 0) index.push(base + i0, base + i1, base + i2);
      else index.push(base + i0, base + i2, base + i1);
    }
  }

  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array(position), 3));
  g.setAttribute("normal", new BufferAttribute(new Float32Array(normal), 3));
  g.setAttribute("uv", new BufferAttribute(new Float32Array(uv), 2));
  g.setIndex(index);
  return g;
}

/** Section plane wrapped on the hull: `a` is arc length along the skin and `b` the height above it. */
export const onHull = (phi: number, radius: number, y: number, side = 1) => (a: number, b: number) =>
  polar(phi + (side * a) / radius, radius + b, y);

/** Low cover with rounded shoulders, e.g. a cable raceway. */
export function cover(width: number, height: number): P2[] {
  const w = width / 2;
  const r = Math.min(height, w) * 0.55;
  const arc = Array.from({ length: 5 }, (_, i) => (i / 4) * (Math.PI / 2));
  return [
    [-w, -0.01],
    ...arc.map((a): P2 => [-w + r - Math.cos(a) * r, height - r + Math.sin(a) * r]),
    ...arc.map((a): P2 => [w - r + Math.sin(a) * r, height - r + Math.cos(a) * r]),
    [w, -0.01],
  ];
}

/** Bar standing on the inside (depth < 0) or outside (depth > 0) of a hull of radius `r`. */
export function bar(phi: number, r: number, bottom: number, top: number, width: number, depth: number): BufferGeometry {
  const g = new BoxGeometry(width, top - bottom, Math.abs(depth));
  return g.translate(0, (bottom + top) / 2, r + depth / 2).rotateY(phi);
}

/** Horizontal annular plate with a row of lightening holes. */
export function perforatedArc(
  inner: number,
  outer: number,
  start: number,
  sweep: number,
  y: number,
  thickness: number,
  hole: { pitch: number; radius: number },
): BufferGeometry {
  const steps = Math.max(6, Math.round((96 * sweep) / TAU));
  const at = (r: number, phi: number) => new Vector2(Math.sin(phi) * r, Math.cos(phi) * r);
  const shape = new Shape([
    ...Array.from({ length: steps + 1 }, (_, i) => at(outer, start + (sweep * i) / steps)),
    ...Array.from({ length: steps + 1 }, (_, i) => at(inner, start + sweep - (sweep * i) / steps)),
  ]);
  const middle = (inner + outer) / 2;
  const count = Math.floor((sweep * middle) / hole.pitch);
  for (let i = 0; i < count; i++) {
    const c = at(middle, start + (sweep * (i + 0.5)) / count);
    shape.holes.push(new Path().absarc(c.x, c.y, hole.radius, 0, TAU, true));
  }
  const g = new ExtrudeGeometry(shape, { depth: thickness, bevelEnabled: false, curveSegments: 14 });
  return g.rotateX(Math.PI / 2).translate(0, y + thickness, 0);
}
