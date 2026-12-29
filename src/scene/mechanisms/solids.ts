import { BufferAttribute, BufferGeometry, CylinderGeometry, ExtrudeGeometry, Matrix4, Mesh, Path, Shape, ShapeUtils, Vector2, Vector3, type Material } from "three";
import { merge, mesh, scaleUv, TAU, type P2 } from "../kit";

/**
 * Prismatic solids. Contours live in the xz plane and grow along +y, matching the revolve axis, so
 * turned and milled parts of one machine share a frame. UVs are in metres.
 */

/** [x, z] */
export type XZ = readonly [number, number];
const CREASE = Math.cos((32 * Math.PI) / 180);

export const arc = (radius: number, from: number, to: number, steps: number, cx = 0, cz = 0): XZ[] =>
  Array.from({ length: steps + 1 }, (_, i): XZ => {
    const phi = from + ((to - from) * i) / steps;
    return [cx + Math.sin(phi) * radius, cz + Math.cos(phi) * radius];
  });

export const circle = (radius: number, steps = 32, cx = 0, cz = 0): XZ[] => arc(radius, 0, TAU, steps, cx, cz).slice(0, -1);

export const rect = (x0: number, x1: number, z0: number, z1: number): XZ[] => [
  [x0, z0],
  [x1, z0],
  [x1, z1],
  [x0, z1],
];

export function roundRect(width: number, depth: number, radius: number, steps = 4): XZ[] {
  const x = width / 2 - radius;
  const z = depth / 2 - radius;
  return [
    ...arc(radius, 0, TAU / 4, steps, x, z),
    ...arc(radius, TAU / 4, TAU / 2, steps, x, -z),
    ...arc(radius, TAU / 2, (TAU * 3) / 4, steps, -x, -z),
    ...arc(radius, (TAU * 3) / 4, TAU, steps, -x, z),
  ];
}

/** Regular hexagon with points along z, sized flat to flat. */
export const hexagon = (flat: number, cx = 0, cz = 0): XZ[] => circle(flat / Math.sqrt(3), 6, cx, cz);

/** Keep the part of a convex contour where nx * x + nz * z <= limit. */
export function clip(contour: readonly XZ[], nx: number, nz: number, limit: number): XZ[] {
  const out: XZ[] = [];
  contour.forEach((a, i) => {
    const b = contour[(i + 1) % contour.length] ?? a;
    const da = nx * a[0] + nz * a[1] - limit;
    const db = nx * b[0] + nz * b[1] - limit;
    if (da <= 0) out.push(a);
    if (da * db < 0) {
      const t = da / (da - db);
      out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
    }
  });
  return out;
}

interface PrismOptions {
  holes?: readonly (readonly XZ[])[];
  /** Edge break on both ends, taken out of the solid. */
  bevel?: number;
}

export function prism(contour: readonly XZ[], y0: number, y1: number, { holes = [], bevel = 0 }: PrismOptions = {}): BufferGeometry {
  const shape = new Shape(contour.map(([x, z]) => new Vector2(x, z)));
  for (const hole of holes) shape.holes.push(new Path(hole.map(([x, z]) => new Vector2(x, z))));
  const g = new ExtrudeGeometry(shape, {
    depth: y1 - y0 - bevel * 2,
    bevelEnabled: bevel > 0,
    bevelSize: bevel,
    bevelThickness: bevel,
    bevelOffset: -bevel,
    bevelSegments: 1,
  });
  g.rotateX(Math.PI / 2);
  g.translate(0, y1 - bevel, 0);
  return g;
}

/** Box centred on `position`, with a small edge break so it catches light. */
export function block(
  size: readonly [number, number, number],
  material: Material,
  position: readonly [number, number, number] = [0, 0, 0],
  bevel = Math.min(...size) * 0.08,
): Mesh {
  const [w, h, d] = size;
  return mesh(prism(rect(-w / 2, w / 2, -d / 2, d / 2), -h / 2, h / 2, { bevel }), material, position);
}

/**
 * Walls through a convex contour at successive [inset, y] levels, capped at both ends. Levels may turn
 * back on themselves, which is how a thin cup gets its inner face. Edges picked by `flush` ignore the
 * inset, so two halves of a part meet without a groove; with `open` they get no wall at all.
 */
export function loft(
  contour: readonly XZ[],
  levels: readonly P2[],
  { flush = () => false, open = false }: { flush?: (a: XZ, b: XZ) => boolean; open?: boolean } = {},
): BufferGeometry {
  const n = contour.length;
  const ccw = ShapeUtils.area(contour.map(([x, z]) => new Vector2(x, z))) > 0;
  const loop = ccw ? [...contour].reverse() : [...contour];
  const at = (i: number): XZ => loop[((i % n) + n) % n] ?? [0, 0];
  const edges = loop.map((a, i) => {
    const b = at(i + 1);
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return { nx: (b[1] - a[1]) / l, nz: -(b[0] - a[0]) / l, flush: flush(a, b) };
  });
  const point = (i: number, [inset, y]: P2): Vector3 => {
    const j = ((i % n) + n) % n;
    const [x, z] = at(j);
    const e0 = edges[(j - 1 + n) % n];
    const e1 = edges[j];
    if (!e0 || !e1) return new Vector3(x, y, z);
    const d0 = e0.flush ? 0 : inset;
    const d1 = e1.flush ? 0 : inset;
    const det = e0.nx * e1.nz - e0.nz * e1.nx || 1;
    return new Vector3(x + (d0 * e1.nz - d1 * e0.nz) / det, y, z + (d1 * e0.nx - d0 * e1.nx) / det);
  };
  const position: number[] = [];
  const uv: number[] = [];
  const push = (p: Vector3, u: number, v: number) => {
    position.push(p.x, p.y, p.z);
    uv.push(u, v);
  };
  let run = 0;
  levels.slice(1).forEach((upper, l) => {
    const lower = levels[l] ?? upper;
    const rise = Math.hypot(upper[0] - lower[0], upper[1] - lower[1]);
    let along = 0;
    for (let i = 0; i < n; i++) {
      if (open && edges[i]?.flush) continue;
      const [a, b, c, d] = [point(i, lower), point(i + 1, lower), point(i, upper), point(i + 1, upper)];
      const width = a.distanceTo(b);
      push(a, along, run);
      push(b, along + width, run);
      push(d, along + width, run + rise);
      push(a, along, run);
      push(d, along + width, run + rise);
      push(c, along, run + rise);
      along += width;
    }
    run += rise;
  });
  const cap = (level: P2, up: boolean) => {
    const points = loop.map((_, i) => point(i, level));
    for (let i = 1; i < n - 1; i++) {
      const [a, b, c] = [points[0], points[up ? i : i + 1], points[up ? i + 1 : i]];
      if (a && b && c) for (const p of [a, b, c]) push(p, p.x, p.z);
    }
  };
  const [first] = levels;
  const last = levels.at(-1);
  if (first && last) {
    cap(first, false);
    cap(last, true);
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array(position), 3));
  g.setAttribute("uv", new BufferAttribute(new Float32Array(uv), 2));
  g.computeVertexNormals();
  return g;
}

type PlateEdge = "y0" | "y1" | "start" | "end";
const PLATE_EDGES: readonly PlateEdge[] = ["y0", "y1", "start", "end"];

/**
 * Bent plate: a path listed in the direction of growing azimuth is the outer face and the plate grows
 * inwards. Geometry group 1 is the edges named in `cut`, where the model is sectioned. The two faces and
 * the edges the part was made with are group 0.
 */
export function plate(path: readonly XZ[], thickness: number, y0: number, y1: number, cut = PLATE_EDGES): BufferGeometry {
  const n = path.length;
  const at = (i: number): XZ => path[Math.min(n - 1, Math.max(0, i))] ?? [0, 0];
  const segment = (i: number): XZ => {
    const [ax, az] = at(i);
    const [bx, bz] = at(i + 1);
    const l = Math.hypot(bx - ax, bz - az) || 1;
    return [-(bz - az) / l, (bx - ax) / l];
  };
  const inner = path.map(([x, z], i): XZ => {
    const a = segment(Math.max(0, i - 1));
    const b = segment(Math.min(n - 2, i));
    const k = Math.max(0.3, 1 + a[0] * b[0] + a[1] * b[1]);
    return [x - ((a[0] + b[0]) / k) * thickness, z - ((a[1] + b[1]) / k) * thickness];
  });
  const position: number[] = [];
  const normal: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  type Corner = { p: readonly [number, number, number]; n: readonly [number, number, number]; uv: readonly [number, number] };
  const quad = (a: Corner, b: Corner, c: Corner, d: Corner) => {
    const base = position.length / 3;
    for (const v of [a, b, c, d]) {
      position.push(...v.p);
      normal.push(...v.n);
      uv.push(...v.uv);
    }
    index.push(base, base + 1, base + 2, base, base + 2, base + 3);
  };
  const smooth = (own: XZ, other: XZ): XZ => {
    if (own[0] * other[0] + own[1] * other[1] < CREASE) return own;
    const l = Math.hypot(own[0] + other[0], own[1] + other[1]) || 1;
    return [(own[0] + other[0]) / l, (own[1] + other[1]) / l];
  };
  let s = 0;
  const stations: number[] = [];
  for (let i = 0; i < n; i++) {
    stations.push(s);
    const [ax, az] = at(i);
    const [bx, bz] = at(i + 1);
    s += Math.hypot(bx - ax, bz - az);
  }
  for (const side of [1, -1] as const) {
    const line = side === 1 ? path : inner;
    for (let i = 0; i < n - 1; i++) {
      const own = segment(i);
      const na = i === 0 ? own : smooth(own, segment(i - 1));
      const nb = i === n - 2 ? own : smooth(own, segment(i + 1));
      const corner = (k: number, y: number, nn: XZ): Corner => {
        const [x, z] = line[k] ?? [0, 0];
        return { p: [x, y, z], n: [nn[0] * side, 0, nn[1] * side], uv: [stations[k] ?? 0, y] };
      };
      const [a, b, c, d] = [corner(i, y0, na), corner(i + 1, y0, nb), corner(i + 1, y1, nb), corner(i, y1, na)];
      if (side === 1) quad(a, b, c, d);
      else quad(a, d, c, b);
    }
  }
  const flat = (points: readonly (readonly [number, number, number])[], nn: readonly [number, number, number]) => {
    const [a, b, c, d] = points.map((p): Corner => ({ p, n: nn, uv: [p[0] + p[2], p[1]] }));
    if (a && b && c && d) quad(a, b, c, d);
  };
  const edge = (which: PlateEdge) => {
    if (which === "start" || which === "end") {
      const i = which === "start" ? 0 : n - 1;
      const [ox, oz] = at(i);
      const [ix, iz] = inner[i] ?? [0, 0];
      const [nx, nz] = segment(i === 0 ? 0 : n - 2);
      const corners = [[ox, y0, oz], [ox, y1, oz], [ix, y1, iz], [ix, y0, iz]] as const;
      if (i === 0) flat(corners, [-nz, 0, nx]);
      else flat([...corners].reverse(), [nz, 0, -nx]);
      return;
    }
    for (let i = 0; i < n - 1; i++) {
      const [ox0, oz0] = at(i);
      const [ox1, oz1] = at(i + 1);
      const [ix0, iz0] = inner[i] ?? [0, 0];
      const [ix1, iz1] = inner[i + 1] ?? [0, 0];
      if (which === "y1") flat([[ox0, y1, oz0], [ox1, y1, oz1], [ix1, y1, iz1], [ix0, y1, iz0]], [0, 1, 0]);
      else flat([[ox0, y0, oz0], [ix0, y0, iz0], [ix1, y0, iz1], [ox1, y0, oz1]], [0, -1, 0]);
    }
  };
  for (const which of PLATE_EDGES) if (!cut.includes(which)) edge(which);
  const faces = index.length;
  for (const which of cut) edge(which);
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array(position), 3));
  g.setAttribute("normal", new BufferAttribute(new Float32Array(normal), 3));
  g.setAttribute("uv", new BufferAttribute(new Float32Array(uv), 2));
  g.setIndex(index);
  g.addGroup(0, faces, 0);
  g.addGroup(faces, index.length - faces, 1);
  return g;
}

/** A solid whose geometry marks its section faces as group 1, like `revolve` and `plate`. */
export function sectioned(g: BufferGeometry, material: Material, cap: Material): Mesh {
  const m = new Mesh(g, [material, cap]);
  m.castShadow = m.receiveShadow = true;
  return m;
}

const LENGTHWISE = new Matrix4().makeBasis(new Vector3(0, 0, 1), new Vector3(1, 0, 0), new Vector3(0, 1, 0));
/** Lay a prism down so it runs along x, with its contour's z pointing up and its x along z. */
export const lengthwise = (g: BufferGeometry): BufferGeometry => g.applyMatrix4(LENGTHWISE);

/** Move every vertex through `map` and re-light it with flat faces. */
export function bend(g: BufferGeometry, map: (x: number, y: number, z: number) => Vector3): BufferGeometry {
  const out = g.index ? g.toNonIndexed() : g;
  const p = out.getAttribute("position");
  for (let i = 0; i < p.count; i++) {
    const v = map(p.getX(i), p.getY(i), p.getZ(i));
    p.setXYZ(i, v.x, v.y, v.z);
  }
  out.computeVertexNormals();
  return out;
}

/** Hex heads sitting at `points`, all facing `normal`. */
export function bolts(points: readonly Vector3[], normal: Vector3, size: number, material: Material): Mesh {
  const up = new Vector3(0, 1, 0);
  return mesh(
    merge(
      points.map((p) => {
        const g = scaleUv(new CylinderGeometry(size, size, size * 1.1, 6), size * 6, size);
        const m = mesh(g.translate(0, size * 0.55, 0), material, p);
        m.quaternion.setFromUnitVectors(up, normal);
        m.updateMatrix();
        return g.applyMatrix4(m.matrix);
      }),
    ),
    material,
  );
}

interface PortedShell {
  /** Hull radius; the axis is parallel to y and the outer face passes through the origin, facing +x. */
  radius: number;
  thickness: number;
  hole: number;
  halfWidth: number;
  halfHeight: number;
}

/** Curved rectangular hull patch with a round port. Group 1 is the outer cut edge. */
export function portedShell({ radius, thickness, hole, halfWidth: w, halfHeight: h }: PortedShell): BufferGeometry {
  const corner = Math.atan2(h, w);
  const stops = [0, corner, Math.PI - corner, Math.PI, Math.PI + corner, TAU - corner, TAU];
  const angles = stops.slice(1).flatMap((to, i) => {
    const from = stops[i] ?? 0;
    return Array.from({ length: 16 }, (_, k) => from + ((to - from) * k) / 16);
  });
  const RINGS = 8;
  const position: number[] = [];
  const normal: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  const add = (z: number, y: number, r: number, n?: Vector3) => {
    const azimuth = z / radius;
    position.push(Math.cos(azimuth) * r - radius, y, Math.sin(azimuth) * r);
    if (n) normal.push(n.x, n.y, n.z);
    else normal.push(Math.cos(azimuth), 0, Math.sin(azimuth));
    uv.push(z, y);
    return position.length / 3 - 1;
  };
  const point = (angle: number, t: number): XZ => {
    const [c, s] = [Math.cos(angle), Math.sin(angle)];
    const edge = Math.min(w / Math.max(1e-6, Math.abs(c)), h / Math.max(1e-6, Math.abs(s)));
    const r = hole + (edge - hole) * t;
    return [c * r, s * r];
  };
  const n = angles.length;
  const angle = (i: number) => angles[i % n] ?? 0;
  for (const side of [1, -1] as const) {
    const r = side === 1 ? radius : radius - thickness;
    const base = position.length / 3;
    for (let i = 0; i < n; i++) {
      for (let j = 0; j <= RINGS; j++) {
        const k = add(...point(angle(i), j / RINGS), r);
        if (side === -1) for (const o of [0, 1, 2]) normal[k * 3 + o] = -(normal[k * 3 + o] ?? 0);
      }
    }
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < RINGS; j++) {
        const a = base + i * (RINGS + 1) + j;
        const b = base + ((i + 1) % n) * (RINGS + 1) + j;
        if (side === 1) index.push(a, b, a + 1, b, b + 1, a + 1);
        else index.push(a, a + 1, b, b, a + 1, b + 1);
      }
    }
  }
  const rim = (t: number, facing: 1 | -1) => {
    for (let i = 0; i < n; i++) {
      const [z0, y0] = point(angle(i), t);
      const [z1, y1] = point(angle(i + 1), t);
      const l = Math.hypot(z1 - z0, y1 - y0) || 1;
      const out = new Vector3(0, (-(z1 - z0) / l) * facing, ((y1 - y0) / l) * facing);
      const [a, b, c, d] = [add(z0, y0, radius, out), add(z1, y1, radius, out), add(z1, y1, radius - thickness, out), add(z0, y0, radius - thickness, out)];
      if (facing === 1) index.push(a, c, b, a, d, c);
      else index.push(a, b, c, a, c, d);
    }
  };
  rim(0, -1);
  const faces = index.length;
  rim(1, 1);
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array(position), 3));
  g.setAttribute("normal", new BufferAttribute(new Float32Array(normal), 3));
  g.setAttribute("uv", new BufferAttribute(new Float32Array(uv), 2));
  g.setIndex(index);
  g.addGroup(0, faces, 0);
  g.addGroup(faces, index.length - faces, 1);
  return g;
}
