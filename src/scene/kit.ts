import {
  BufferAttribute,
  BufferGeometry,
  CatmullRomCurve3,
  CustomBlending,
  CylinderGeometry,
  DynamicDrawUsage,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  OneFactor,
  OneMinusSrcAlphaFactor,
  Quaternion,
  ShapeUtils,
  SrcAlphaFactor,
  Texture,
  TubeGeometry,
  Vector2,
  Vector3,
  type Material,
  type Object3D,
} from "three";
import { pack, shared, type Piece } from "./pack";

/**
 * Shared solid-modelling helpers. Conventions:
 * - azimuth phi: 0 = +z, PI/2 = +x (three's LatheGeometry convention)
 * - UVs are in metres, so textures land at true scale
 * - solids are closed and carry real wall thickness, so cut faces exist
 */

/** [radius, y] */
export type P2 = readonly [number, number];
export const TAU = Math.PI * 2;
export const polar = (phi: number, r: number, y = 0) => new Vector3(Math.sin(phi) * r, y, Math.cos(phi) * r);

const CREASE = Math.cos((32 * Math.PI) / 180);

function signedArea(profile: readonly P2[]): number {
  let a = 0;
  profile.forEach(([x0, y0], i) => {
    const [x1, y1] = profile[(i + 1) % profile.length] ?? [x0, y0];
    a += x0 * y1 - x1 * y0;
  });
  return a / 2;
}

export interface RevolveOptions {
  /** Start azimuth and sweep, radians. Default: full turn. */
  start?: number;
  sweep?: number;
  /** Segments for a full turn; partial sweeps use a share of it. */
  segments?: number;
  /** Cover the two radial ends of a partial sweep. Default true. */
  caps?: boolean;
}

/**
 * Revolve a CLOSED profile polygon about y. Edges sharper than 32 degrees stay crisp and gentler ones
 * are smooth. Geometry group 0 is the surface and group 1 the section caps.
 */
export function revolve(input: readonly P2[], options: RevolveOptions = {}): BufferGeometry {
  const { start = 0, sweep = TAU, segments = 96, caps = true } = options;
  const profile = signedArea(input) < 0 ? [...input].reverse() : [...input];
  const n = profile.length;
  const at = (i: number): P2 => profile[((i % n) + n) % n] ?? [0, 0];
  const steps = Math.max(3, Math.round((segments * sweep) / TAU));

  const edgeNormal = (i: number): P2 => {
    const [r0, y0] = at(i);
    const [r1, y1] = at(i + 1);
    const l = Math.hypot(r1 - r0, y1 - y0) || 1;
    return [(y1 - y0) / l, -(r1 - r0) / l];
  };
  const corner = (own: P2, other: P2): P2 => {
    if (own[0] * other[0] + own[1] * other[1] < CREASE) return own;
    const x = own[0] + other[0];
    const y = own[1] + other[1];
    const l = Math.hypot(x, y) || 1;
    return [x / l, y / l];
  };

  const position: number[] = [];
  const normal: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  const uvRadius = Math.max(...profile.map((p) => p[0]));
  let arc = 0;

  for (let i = 0; i < n; i++) {
    const a = at(i);
    const b = at(i + 1);
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    // Edges lying on the axis have no area.
    if (length < 1e-7 || (a[0] < 1e-6 && b[0] < 1e-6)) continue;
    const own = edgeNormal(i);
    const na = corner(own, edgeNormal(i - 1));
    const nb = corner(own, edgeNormal(i + 1));
    // Upright walls use true y, so ring welds line up between neighbouring sections.
    const upright = Math.abs(own[0]) > 0.5;
    const va = upright ? a[1] : arc;
    const vb = upright ? b[1] : arc + length;
    const base = position.length / 3;
    for (let s = 0; s <= steps; s++) {
      const phi = start + (sweep * s) / steps;
      const sin = Math.sin(phi);
      const cos = Math.cos(phi);
      position.push(a[0] * sin, a[1], a[0] * cos, b[0] * sin, b[1], b[0] * cos);
      normal.push(na[0] * sin, na[1], na[0] * cos, nb[0] * sin, nb[1], nb[0] * cos);
      uv.push(phi * uvRadius, va, phi * uvRadius, vb);
    }
    for (let s = 0; s < steps; s++) {
      const k = base + s * 2;
      index.push(k, k + 2, k + 1, k + 1, k + 2, k + 3);
    }
    arc += length;
  }
  const surfaceCount = index.length;

  if (caps && sweep < TAU - 1e-5) {
    const contour = profile.map(([r, y]) => new Vector2(r, y));
    const faces = ShapeUtils.triangulateShape(contour, []);
    for (const end of [0, 1] as const) {
      const phi = start + sweep * end;
      const sin = Math.sin(phi);
      const cos = Math.cos(phi);
      const sign = end === 0 ? -1 : 1;
      const base = position.length / 3;
      for (const [r, y] of profile) {
        position.push(r * sin, y, r * cos);
        normal.push(cos * sign, 0, -sin * sign);
        uv.push(r, y);
      }
      for (const face of faces) {
        const [i0 = 0, i1 = 0, i2 = 0] = face;
        if (end === 0) index.push(base + i0, base + i1, base + i2);
        else index.push(base + i0, base + i2, base + i1);
      }
    }
  }

  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array(position), 3));
  g.setAttribute("normal", new BufferAttribute(new Float32Array(normal), 3));
  g.setAttribute("uv", new BufferAttribute(new Float32Array(uv), 2));
  g.setIndex(index);
  g.addGroup(0, surfaceCount, 0);
  g.addGroup(surfaceCount, index.length - surfaceCount, 1);
  return g;
}

/**
 * Turn a contour into a closed wall. A contour listed bottom to top is the outer skin and the wall grows
 * inwards; listed top to bottom (bellContour) it is the inner skin and the wall grows outwards.
 */
export function wall(outer: readonly P2[], thickness: number): P2[] {
  const inner = outer.map(([r, y], i): P2 => {
    const [r0, y0] = outer[Math.max(0, i - 1)] ?? [r, y];
    const [r1, y1] = outer[Math.min(outer.length - 1, i + 1)] ?? [r, y];
    const l = Math.hypot(r1 - r0, y1 - y0) || 1;
    return [Math.max(0, r - ((y1 - y0) / l) * thickness), y + ((r1 - r0) / l) * thickness];
  });
  return [...outer, ...inner.reverse()];
}

/** Rectangular ring profile. */
export const ring = (inner: number, outer: number, bottom: number, top: number): P2[] => [
  [inner, bottom],
  [outer, bottom],
  [outer, top],
  [inner, top],
];

/** Half-ellipse dome contour from the rim at `y` to the axis at `y + height`. Negative height hangs down. */
export function domeContour(radius: number, y: number, height: number, steps = 20): P2[] {
  return Array.from({ length: steps + 1 }, (_, i): P2 => {
    const a = (i / steps) * (Math.PI / 2);
    return [i === steps ? 0 : radius * Math.cos(a), y + height * Math.sin(a)];
  });
}

/** Contour of a rocket bell from throat to exit; `y` falls from throatY to exitY. */
export function bellContour(throat: number, exit: number, throatY: number, exitY: number, steps = 28): P2[] {
  return Array.from({ length: steps + 1 }, (_, i): P2 => {
    const t = i / steps;
    return [throat + (exit - throat) * (1 - Math.pow(1 - t, 1.75)) * (0.9 + 0.1 * t), throatY + (exitY - throatY) * t];
  });
}

/** Material.clone drops shader hooks, and the thermal overlays live in them. */
export function cloneMaterial<T extends Material>(source: T): T {
  const copy = source.clone();
  copy.onBeforeCompile = source.onBeforeCompile;
  copy.customProgramCacheKey = source.customProgramCacheKey;
  return copy;
}

/** Private copies of shared materials, so one group can fade while the rest of the archive stays solid. */
export class Fader {
  private readonly copies = new Map<Material, Material>();

  constructor(private readonly clone: (source: Material) => Material = cloneMaterial) {}

  of(source: Material): Material {
    const known = this.copies.get(source);
    if (known) return known;
    const copy = this.clone(source);
    // The factors of NormalBlending, spelled out. Three compiles alpha out of an opaque material that blends
    // normally, so `transparent` would need a second program in the middle of every fade.
    copy.blending = CustomBlending;
    copy.blendSrc = SrcAlphaFactor;
    copy.blendDst = OneMinusSrcAlphaFactor;
    copy.blendSrcAlpha = OneFactor;
    copy.blendDstAlpha = OneMinusSrcAlphaFactor;
    this.copies.set(source, copy);
    return copy;
  }

  /** `cut` 0 is solid and 1 is gone. */
  fade(cut: number): void {
    for (const m of this.copies.values()) {
      m.transparent = cut > 0.01;
      m.opacity = 1 - cut;
    }
  }
}

export interface SplitOptions {
  profile: readonly P2[];
  material: Material;
  /** Section face. */
  cap: Material;
  /** Opening azimuth and width in radians. */
  wedge: { center: number; width: number };
  segments?: number;
}

/**
 * A solid of revolution cut into a fixed body and a removable wedge. Closed, the two halves meet
 * exactly and read as one part.
 */
export function splitSolid({ profile, material, cap, wedge, segments }: SplitOptions): { body: Mesh; wedge: Mesh } {
  const from = wedge.center - wedge.width / 2;
  const part = (start: number, sweep: number) => {
    const m = new Mesh(revolve(profile, { start, sweep, segments }), [material, cap]);
    m.castShadow = m.receiveShadow = true;
    return m;
  };
  return { body: part(from + wedge.width, TAU - wedge.width), wedge: part(from, wedge.width) };
}

/* ---------- Small parts ---------- */

export function mesh(geometry: BufferGeometry, material: Material, position?: Vector3 | readonly [number, number, number]) {
  const m = new Mesh(geometry, material);
  if (position) {
    if (position instanceof Vector3) m.position.copy(position);
    else m.position.set(position[0], position[1], position[2]);
  }
  m.castShadow = m.receiveShadow = true;
  return m;
}

/** Pipe through points, with UVs in metres. */
export function pipe(points: readonly Vector3[], radius: number, material: Material, segments = 48, radial = 14): Mesh {
  const curve = new CatmullRomCurve3([...points], false, "centripetal");
  const g = new TubeGeometry(curve, segments, radius, radial, false);
  scaleUv(g, curve.getLength(), TAU * radius);
  return mesh(g, material);
}

/** Solid cylinder between two points: struts, rods, shafts. */
export function rod(from: Vector3, to: Vector3, radius: number, material: Material, radial = 18, radiusEnd = radius): Mesh {
  const d = new Vector3().subVectors(to, from);
  const g = new CylinderGeometry(radiusEnd, radius, d.length(), radial);
  scaleUv(g, TAU * radius, d.length());
  const m = mesh(g, material);
  m.position.copy(from).addScaledVector(d, 0.5);
  m.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), d.normalize());
  return m;
}

export function scaleUv(g: BufferGeometry, u: number, v: number): BufferGeometry {
  const uv = g.getAttribute("uv");
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * u, uv.getY(i) * v);
  return g;
}

/** Hex-head bolts standing on a circle in the xz plane, heads pointing +y. */
export function boltCircle(count: number, radius: number, size: number, y: number, material: Material, phase = 0): Mesh {
  const heads = Array.from({ length: count }, (_, i) => {
    const g = new CylinderGeometry(size, size, size * 1.1, 6);
    const p = polar(phase + (i / count) * TAU, radius, y + size * 0.55);
    return g.translate(p.x, p.y, p.z);
  });
  return mesh(merge(heads), material);
}

/** One geometry out of many, with UVs, for a mesh that is still to be baked or moved. */
export function merge(geometries: BufferGeometry[]): BufferGeometry {
  return pack(geometries.map((geometry) => ({ geometry })));
}

export interface BakedPart {
  geometry: BufferGeometry;
  material: Material;
}

/** Visits every run of triangles in a static tree with its material and its place in the tree. */
export function pieces(root: Object3D, visit: (material: Material, piece: Piece) => void): void {
  root.updateMatrixWorld(true);
  const inverse = new Matrix4().copy(root.matrixWorld).invert();
  root.traverse((o) => {
    if (!(o instanceof Mesh) || o instanceof InstancedMesh) return;
    const matrix = new Matrix4().multiplyMatrices(inverse, o.matrixWorld);
    const geometry: BufferGeometry = o.geometry;
    const materials: Material[] = Array.isArray(o.material) ? o.material : [o.material];
    if (materials.length > 1) {
      for (const { start, count, materialIndex = 0 } of geometry.groups) {
        const material = materials[materialIndex];
        if (material && count > 0) visit(material, { geometry, matrix, start, count });
      }
    } else if (materials[0]) {
      visit(materials[0], { geometry, matrix });
    }
  });
}

/** Whether a material reads UVs. Flat metals do not, and most of the vehicle is flat metal. */
export const isTextured = (material: Material) => Object.values(material).some((value) => value instanceof Texture);

/** Flatten a static object tree to one geometry per material. Use before instancing or to cut draw calls. */
export function bake(root: Object3D): BakedPart[] {
  const buckets = new Map<Material, Piece[]>();
  pieces(root, (material, piece) => {
    const bucket = buckets.get(material);
    if (bucket) bucket.push(piece);
    else buckets.set(material, [piece]);
  });
  return [...buckets].map(([material, list]) => ({ material, geometry: shared(pack(list, { uv: isTextured(material) })) }));
}

/** A mesh that never moves inside its group. */
export function fixed(geometry: BufferGeometry, material: Material): Mesh {
  const m = mesh(geometry, material);
  m.matrixAutoUpdate = false;
  return m;
}

/** Bake a static tree into a new, light group. */
export function baked(root: Object3D): Group {
  const g = new Group();
  for (const part of bake(root)) g.add(fixed(part.geometry, part.material));
  return g;
}

/** Many copies of a baked part. Pose with `place`, then call `commit` once. */
export class Instances {
  readonly group = new Group();
  private readonly meshes: InstancedMesh[];

  constructor(parts: readonly BakedPart[], readonly count: number) {
    this.meshes = parts.map(({ geometry, material }) => {
      const m = new InstancedMesh(geometry, material, count);
      m.instanceMatrix.setUsage(DynamicDrawUsage);
      m.castShadow = m.receiveShadow = true;
      m.frustumCulled = false;
      this.group.add(m);
      return m;
    });
  }

  place(i: number, matrix: Matrix4): void {
    for (const m of this.meshes) m.setMatrixAt(i, matrix);
  }

  commit(): void {
    for (const m of this.meshes) {
      m.instanceMatrix.needsUpdate = true;
      m.computeBoundingBox();
      m.computeBoundingSphere();
    }
  }
}

/** Evenly spaced positions on a ring, with the azimuth of each. */
export function ringPlacements(count: number, radius: number, y: number, phase = 0) {
  return Array.from({ length: count }, (_, i) => {
    const phi = phase + (i / count) * TAU;
    return { phi, position: polar(phi, radius, y) };
  });
}

const Y_AXIS = new Vector3(0, 1, 0);
const X_AXIS = new Vector3(1, 0, 0);
const Z_AXIS = new Vector3(0, 0, 1);
const tiltX = new Quaternion();
const tiltZ = new Quaternion();
const yaw = new Quaternion();
const ONE = new Vector3(1, 1, 1);

/** Matrix for an engine at `position`, yawed by `phi`, tilted by the common gimbal command. */
export function engineMatrix(out: Matrix4, position: Vector3, phi: number, gimbalX: number, gimbalZ: number): Matrix4 {
  tiltX.setFromAxisAngle(X_AXIS, gimbalX);
  tiltZ.setFromAxisAngle(Z_AXIS, gimbalZ);
  yaw.setFromAxisAngle(Y_AXIS, phi);
  return out.compose(position, tiltX.multiply(tiltZ).multiply(yaw), ONE);
}

/** Exclude from camera framing, e.g. plumes. */
export function skipBounds<T extends Object3D>(o: T): T {
  o.userData.skipBounds = true;
  return o;
}

export const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
/** Portion of an eased 0..1 value, for staggering the parts of an exploded view. */
export const stage = (v: number, from: number, to: number) => {
  const t = clamp01((v - from) / (to - from));
  return t * t * (3 - 2 * t);
};
