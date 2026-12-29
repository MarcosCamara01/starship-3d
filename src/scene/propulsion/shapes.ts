import {
  BufferAttribute,
  BufferGeometry,
  CylinderGeometry,
  Group,
  Mesh,
  ShapeUtils,
  Vector2,
  type Material,
  type Object3D,
  type Vector3,
} from "three";
import { Fader, merge, mesh, polar, stage, TAU, type P2 } from "../kit";
import type { Foundry } from "./foundry";

/** An azimuth range. Casings are built once for the part that stays and once for the part that opens. */
export interface Sector {
  start: number;
  sweep: number;
}
export const FULL: Sector = { start: 0, sweep: TAU };

/** Opening described in degrees, 0 = +z, 90 = +x. */
export const opening = (from: number, to: number): Sector => ({
  start: (from * Math.PI) / 180,
  sweep: ((to - from) * Math.PI) / 180,
});

export function inSector(phi: number, { start, sweep }: Sector, margin = 0): boolean {
  if (sweep > TAU - 1e-5) return true;
  const at = (((phi - start) % TAU) + TAU) % TAU;
  return at > margin && at < sweep - margin;
}

/** Evenly spaced azimuths that fall inside a sector. */
export function azimuths(count: number, sector: Sector, margin = 0, phase = 0): number[] {
  return Array.from({ length: count }, (_, i) => phase + (i / count) * TAU).filter((phi) => inSector(phi, sector, margin));
}

/** [radius, y, corner radius] */
export type Corner = readonly [number, number, number?];

/** Round the corners of a polyline, the way a casting or a turned part is drawn. */
export function fillet(corners: readonly Corner[], steps = 5): P2[] {
  return corners.flatMap(([x, y, radius = 0], i): P2[] => {
    const before = corners[i - 1];
    const after = corners[i + 1];
    if (!before || !after || radius === 0) return [[x, y]];
    const la = Math.hypot(before[0] - x, before[1] - y);
    const lb = Math.hypot(after[0] - x, after[1] - y);
    const a: P2 = [(before[0] - x) / la, (before[1] - y) / la];
    const b: P2 = [(after[0] - x) / lb, (after[1] - y) / lb];
    const half = Math.acos(Math.min(1, Math.max(-1, a[0] * b[0] + a[1] * b[1]))) / 2;
    const d = Math.min(radius / Math.tan(half), la * 0.49, lb * 0.49);
    if (d < 1e-6) return [[x, y]];
    return Array.from({ length: steps + 1 }, (_, k): P2 => {
      const t = k / steps;
      const p = (1 - t) * (1 - t) * d;
      const q = t * t * d;
      return [x + a[0] * p + b[0] * q, y + a[1] * p + b[1] * q];
    });
  });
}

/** Shift a contour sideways. For contours listed top to bottom, positive distance grows away from the axis. */
export function offset(contour: readonly P2[], distance: number): P2[] {
  return contour.map(([r, y], i): P2 => {
    const [r0, y0] = contour[Math.max(0, i - 1)] ?? [r, y];
    const [r1, y1] = contour[Math.min(contour.length - 1, i + 1)] ?? [r, y];
    const l = Math.hypot(r1 - r0, y1 - y0) || 1;
    return [Math.max(0, r - ((y1 - y0) / l) * distance), y + ((r1 - r0) / l) * distance];
  });
}

export type ContourSource = readonly P2[] | ((phi: number) => readonly P2[]);
const CREASE = Math.cos((34 * Math.PI) / 180);

/**
 * A casing from an outer and an inner contour, both listed top to bottom. A contour may depend on
 * azimuth, which gives scroll volutes. Material groups: 0 outer skin, 1 wetted inside, 2 section faces.
 */
export function shellGeometry(outer: ContourSource, inner: ContourSource, sector: Sector, segments = 96): BufferGeometry {
  const { start, sweep } = sector;
  const steps = Math.max(2, Math.round((segments * sweep) / TAU));
  const loopAt = (phi: number): P2[] => [
    ...[...(typeof outer === "function" ? outer(phi) : outer)].reverse(),
    ...(typeof inner === "function" ? inner(phi) : inner),
  ];
  const outerCount = (typeof outer === "function" ? outer(start) : outer).length;
  const fixed = typeof outer !== "function" && typeof inner !== "function";
  const sample = fixed ? loopAt(start) : null;
  const rows = Array.from({ length: steps + 1 }, (_, s) => sample ?? loopAt(start + (sweep * s) / steps));
  const n = rows[0]?.length ?? 0;
  const uvRadius = Math.max(...(rows[0] ?? []).map((p) => p[0]));

  const position: number[] = [];
  const normal: number[] = [];
  const uv: number[] = [];
  const index: [number[], number[], number[]] = [[], [], []];
  const point = (row: number, i: number): P2 => rows[row]?.[((i % n) + n) % n] ?? [0, 0];
  const edge = (row: number, i: number): P2 => {
    const a = point(row, i);
    const b = point(row, i + 1);
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return [(b[1] - a[1]) / l, -(b[0] - a[0]) / l];
  };
  const pitch = sweep / steps;

  const vertex = (row: number, i: number, own: P2, other: P2, v: number) => {
    const [r, y] = point(row, i);
    const phi = start + pitch * row;
    let nr = own[0];
    let ny = own[1];
    if (own[0] * other[0] + own[1] * other[1] > CREASE) {
      nr += other[0];
      ny += other[1];
    }
    let around = 0;
    if (!fixed && r > 1e-5) {
      const lo = Math.max(0, row - 1);
      const hi = Math.min(steps, row + 1);
      const p = point(lo, i);
      const q = point(hi, i);
      const span = pitch * (hi - lo);
      around = -(nr * (q[0] - p[0]) + ny * (q[1] - p[1])) / (span * r);
    }
    const l = Math.hypot(nr, ny, around) || 1;
    const sin = Math.sin(phi);
    const cos = Math.cos(phi);
    position.push(r * sin, y, r * cos);
    normal.push((nr * sin + around * cos) / l, ny / l, (nr * cos - around * sin) / l);
    uv.push(phi * uvRadius, v);
  };

  let arc = 0;
  for (let i = 0; i < n; i++) {
    const a = point(0, i);
    const b = point(0, i + 1);
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (length < 1e-7 || (a[0] < 1e-6 && b[0] < 1e-6)) continue;
    const upright = Math.abs(edge(0, i)[0]) > 0.5;
    const base = position.length / 3;
    for (let s = 0; s <= steps; s++) {
      const own = edge(s, i);
      vertex(s, i, own, edge(s, i - 1), upright ? a[1] : arc);
      vertex(s, i + 1, own, edge(s, i + 1), upright ? b[1] : arc + length);
    }
    const wet = i >= outerCount && i < n - 1;
    const bucket = index[wet ? 1 : 0];
    for (let s = 0; s < steps; s++) {
      const k = base + s * 2;
      bucket.push(k, k + 2, k + 1, k + 1, k + 2, k + 3);
    }
    arc += length;
  }

  if (sweep < TAU - 1e-5) {
    for (const end of [0, 1] as const) {
      const row = rows[end * steps] ?? [];
      const faces = ShapeUtils.triangulateShape(row.map(([r, y]) => new Vector2(r, y)), []);
      const phi = start + sweep * end;
      const sin = Math.sin(phi);
      const cos = Math.cos(phi);
      const sign = end === 0 ? -1 : 1;
      const base = position.length / 3;
      for (const [r, y] of row) {
        position.push(r * sin, y, r * cos);
        normal.push(cos * sign, 0, -sin * sign);
        uv.push(r, y);
      }
      for (const [i0 = 0, i1 = 0, i2 = 0] of faces) {
        if (end === 0) index[2].push(base + i0, base + i1, base + i2);
        else index[2].push(base + i0, base + i2, base + i1);
      }
    }
  }

  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array(position), 3));
  g.setAttribute("normal", new BufferAttribute(new Float32Array(normal), 3));
  g.setAttribute("uv", new BufferAttribute(new Float32Array(uv), 2));
  g.setIndex(index.flat());
  let from = 0;
  index.forEach((list, i) => {
    g.addGroup(from, list.length, i);
    from += list.length;
  });
  return g;
}

export interface ShellLook {
  skin: Material;
  wet: Material;
  cap: Material;
}
export function weld(radius: number, y: number, material: Material, sector = FULL) {
  const bead = Array.from({ length: 9 }, (_, i): P2 => {
    const angle = Math.PI * i / 8;
    return [radius + 0.004 * Math.sin(angle), y + 0.005 * Math.cos(angle)];
  });
  return shell(bead, [[radius - 0.001, y + 0.005], [radius - 0.001, y - 0.005]], sector,
    { skin: material, wet: material, cap: material });
}

export function shell(outer: ContourSource, inner: ContourSource, sector: Sector, look: ShellLook, segments?: number) {
  const m = mesh(shellGeometry(outer, inner, sector, segments), look.skin);
  if (sector.sweep < TAU - 1e-5) m.userData.hasCapGroup = true;
  return Object.assign(m, { material: [look.skin, look.wet, look.cap] });
}

/** Solid of revolution from a contour listed top to bottom, closed along the axis or a bore radius. */
export function turned(contour: readonly P2[], sector: Sector, look: ShellLook, bore = 0, segments?: number) {
  const top = contour[0]?.[1] ?? 0;
  const bottom = contour[contour.length - 1]?.[1] ?? 0;
  return shell(contour, [[bore, top], [bore, bottom]], sector, look, segments);
}

/** Bolt with washer, standing on y. `up` = -1 hangs it below the flange. */
export function boltRing(
  count: number,
  radius: number,
  size: number,
  y: number,
  material: Material,
  sector: Sector = FULL,
  { up = 1, phase = 0 }: { up?: 1 | -1; phase?: number } = {},
): Group {
  const g = new Group();
  const margin = (size * 1.6) / radius;
  const parts = azimuths(count, sector, margin, phase).flatMap((phi) => {
    const p = polar(phi, radius, y);
    const washer = new CylinderGeometry(size * 1.35, size * 1.35, size * 0.24, 12).translate(p.x, y + up * size * 0.12, p.z);
    const head = new CylinderGeometry(size * (up > 0 ? 0.94 : 1), size * (up > 0 ? 1 : 0.94), size * 1.05, 6)
      .rotateY(phi)
      .translate(p.x, y + up * size * 0.76, p.z);
    const stud = new CylinderGeometry(size * 0.5, size * 0.5, size * 0.5, 8).translate(p.x, y + up * size * 1.52, p.z);
    return [washer, head, stud];
  });
  if (parts.length) g.add(mesh(merge(parts), material));
  return g;
}

interface Opened {
  body: Group;
  /** Leaves in both the cutaway and the exploded view. */
  wedge: Group;
  /** Stays for the cutaway and leaves with the wedge when exploded, so casings part in true halves. */
  strip: Group | null;
  /** Section faces, hidden while closed so that no red shows along the seams. */
  caps: Group[];
  slideAlong: Vector3;
  travelAlong: Vector3;
  reach: number;
  back: number;
  slide: number;
  from: number;
}

export interface OpeningOptions {
  /** Exploded travel of the removed side, metres. */
  reach?: number;
  /** Exploded travel of the remaining side, the opposite way. */
  back?: number;
  /** Cutaway travel of the wedge while it fades. */
  slide?: number;
  /** Extra angle before `start` that joins the wedge when exploded. */
  strip?: number;
  /** Azimuth of the exploded travel. Default: the middle of what leaves. */
  along?: number;
  /** When the exploded travel starts, 0 to 0.4. */
  from?: number;
}

/**
 * Everything in one assembly that opens. Each casing is built once per side, so bolts, vanes and tubes
 * go with the side they belong to.
 */
export class Openings {
  private readonly fader: Fader;
  private readonly pairs: Opened[] = [];

  constructor(private readonly foundry: Foundry) {
    this.fader = new Fader((source) => foundry.copy(source));
  }

  private castSplit(tree: Object3D, fade: boolean): { part: Group; caps: Group | null } {
    const saved: { mesh: Mesh; material: Material | Material[] }[] = [];
    let hasCaps = false;
    tree.traverse((o) => {
      if (!(o instanceof Mesh)) return;
      saved.push({ mesh: o, material: o.material });
      if (o.userData.hasCapGroup && Array.isArray(o.material) && o.material.length === 3) {
        hasCaps = true;
        o.material = [o.material[0]!, o.material[1]!, undefined as unknown as Material];
      } else if (o.userData.sectionCap) {
        hasCaps = true;
        o.material = [];
      }
    });
    const part = this.foundry.cast(tree);
    let caps: Group | null = null;
    if (hasCaps) {
      for (const { mesh: o, material } of saved) {
        if (o.userData.hasCapGroup && Array.isArray(material) && material.length === 3) {
          o.material = [undefined as unknown as Material, undefined as unknown as Material, material[2]!];
        } else if (o.userData.sectionCap) {
          o.material = material;
        } else {
          o.material = [];
        }
      }
      const built = this.foundry.cast(tree);
      if (built.children.length > 0) {
        caps = built;
        caps.visible = false;
        part.add(caps);
      }
    }
    for (const { mesh: o, material } of saved) o.material = material;
    if (fade) {
      const applyFade = (g: Group) => {
        for (const child of g.children) {
          if (child instanceof Mesh) child.material = this.fader.of(child.material as Material);
        }
      };
      applyFade(part);
      if (caps) applyFade(caps);
    }
    return { part, caps };
  }

  add(
    { start, sweep }: Sector,
    build: (sector: Sector) => Object3D,
    { reach = 0, back = 0, slide = 0.2, strip = 0, along = start + (sweep - strip) / 2, from = 0 }: OpeningOptions = {},
  ): Group {
    const out = new Group();
    const caps: Group[] = [];
    const { part: wedge, caps: wedgeCaps } = this.castSplit(build({ start, sweep }), true);
    const { part: body, caps: bodyCaps } = this.castSplit(build({ start: start + sweep, sweep: TAU - sweep - strip }), false);
    const split = strip > 0 ? this.castSplit(build({ start: start - strip, sweep: strip }), false) : null;
    if (bodyCaps) caps.push(bodyCaps);
    if (wedgeCaps) caps.push(wedgeCaps);
    if (split?.caps) caps.push(split.caps);
    out.add(body, wedge);
    if (split) out.add(split.part);
    this.pairs.push({
      body,
      wedge,
      strip: split?.part ?? null,
      caps,
      slideAlong: polar(start + sweep / 2, 1),
      travelAlong: polar(along, 1),
      reach,
      back,
      slide,
      from,
    });
    return out;
  }

  update(cut: number, explode: number): void {
    for (const { body, wedge, strip, caps, slideAlong, travelAlong, reach, back, slide, from } of this.pairs) {
      const out = stage(explode, from, from === 0 ? 0.7 : 1);
      const showCaps = cut > 0.01 || (out > 0.001 && (reach > 0 || back > 0));
      body.position.copy(travelAlong).multiplyScalar(-out * back);
      strip?.position.copy(travelAlong).multiplyScalar(out * reach);
      wedge.position.copy(travelAlong).multiplyScalar(out * reach).addScaledVector(slideAlong, cut * slide);
      wedge.visible = cut < 0.985;
      for (const c of caps) c.visible = showCaps;
      wedge.traverse((child) => {
        if (child instanceof Mesh) child.castShadow = cut < 0.5;
      });
    }
    this.fader.fade(cut);
  }
}

/** Parts that travel in the exploded view, each along one straight line. */
export class Travel {
  private readonly parts: { object: Object3D; home: Vector3; by: Vector3; from: number; to: number }[] = [];

  add<T extends Object3D>(object: T, by: Vector3, from = 0, to = 1): T {
    this.parts.push({ object, home: object.position.clone(), by, from, to });
    return object;
  }

  update(explode: number): void {
    for (const { object, home, by, from, to } of this.parts) {
      object.position.copy(home).addScaledVector(by, stage(explode, from, to));
    }
  }
}
