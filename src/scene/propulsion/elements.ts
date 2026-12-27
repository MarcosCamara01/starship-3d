import {
  BufferAttribute,
  BufferGeometry,
  CylinderGeometry,
  Group,
  SphereGeometry,
  TorusGeometry,
  Vector3,
  type Material,
} from "three";
import { merge, mesh, polar, scaleUv, TAU, type P2 } from "../kit";
import { azimuths, FULL, shell, shellGeometry, turned, type Sector, type ShellLook } from "./shapes";

/** One material for skin, inside and section face. */
export const plain = (material: Material, cap = material): ShellLook => ({ skin: material, wet: material, cap });

type Surface = (u: number, v: number) => Vector3;

/** A blade: a curved mid-surface given a thickness, closed along its edges. */
function bladeGeometry(mid: Surface, thickness: (u: number, v: number) => number, nu: number, nv: number): BufferGeometry {
  const position: number[] = [];
  const normal: number[] = [];
  const index: number[] = [];
  const e = 1e-3;
  const du = new Vector3();
  const dv = new Vector3();
  const face = (u: number, v: number) => {
    du.subVectors(mid(Math.min(1, u + e), v), mid(Math.max(0, u - e), v));
    dv.subVectors(mid(u, Math.min(1, v + e)), mid(u, Math.max(0, v - e)));
    return new Vector3().crossVectors(du, dv).normalize();
  };
  const grid = Array.from({ length: nu + 1 }, (_, i) =>
    Array.from({ length: nv + 1 }, (_, j) => {
      const u = i / nu;
      const v = j / nv;
      const n = face(u, v);
      const p = mid(u, v);
      const half = thickness(u, v) / 2;
      return { n, a: p.clone().addScaledVector(n, half), b: p.addScaledVector(n, -half) };
    }),
  );
  const at = (i: number, j: number) => grid[i]![j]!;
  const quad = (p: Vector3[], n: Vector3[]) => {
    const k = position.length / 3;
    p.forEach((q, i) => {
      position.push(q.x, q.y, q.z);
      const m = n[i]!;
      normal.push(m.x, m.y, m.z);
    });
    index.push(k, k + 1, k + 2, k, k + 2, k + 3);
  };
  for (let i = 0; i < nu; i++) {
    for (let j = 0; j < nv; j++) {
      const c = [at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1)];
      quad(c.map((x) => x.a), c.map((x) => x.n));
      const r = [...c].reverse();
      quad(r.map((x) => x.b), r.map((x) => x.n.clone().negate()));
    }
  }
  const strip = (p: { a: Vector3; b: Vector3 }, q: { a: Vector3; b: Vector3 }) => {
    const points = [p.a, p.b, q.b, q.a];
    const n = new Vector3()
      .crossVectors(new Vector3().subVectors(p.b, p.a), new Vector3().subVectors(q.a, p.a))
      .normalize();
    quad(points, [n, n, n, n]);
  };
  for (let i = 0; i < nu; i++) {
    strip(at(i, 0), at(i + 1, 0));
    strip(at(i + 1, nv), at(i, nv));
  }
  for (let j = 0; j < nv; j++) {
    strip(at(0, j + 1), at(0, j));
    strip(at(nu, j), at(nu, j + 1));
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array(position), 3));
  g.setAttribute("normal", new BufferAttribute(new Float32Array(normal), 3));
  g.setAttribute("uv", new BufferAttribute(new Float32Array((position.length / 3) * 2), 2));
  g.setIndex(index);
  return g;
}

const copies = (g: BufferGeometry, at: readonly number[]) => merge(at.map((phi) => g.clone().rotateY(phi)));
const smooth = (t: number) => t * t * (3 - 2 * t);

interface InducerSpec {
  top: number;
  bottom: number;
  hub: readonly [number, number];
  tip: number;
  blades?: number;
  /** Radians each blade wraps around the hub. */
  wrap?: number;
  thickness?: number;
}
/** Helical blades on a tapered hub with a spinner nose. Shafts turn towards +phi and drive flow along -y. */
export function inducer({ top, bottom, hub, tip, blades = 3, wrap = 4.4, thickness = tip * 0.045 }: InducerSpec, m: Material): Group {
  const g = new Group();
  const [h0, h1] = hub;
  const hubAt = (u: number) => h0 + (h1 - h0) * smooth(u);
  const nose = h0 * 1.1;
  const contour: P2[] = [
    ...Array.from({ length: 9 }, (_, i): P2 => {
      const a = (i / 8) * (Math.PI / 2);
      return [h0 * Math.sin(a), top + nose * Math.cos(a)];
    }),
    ...Array.from({ length: 12 }, (_, i): P2 => [hubAt((i + 1) / 12), top + ((bottom - top) * (i + 1)) / 12]),
  ];
  g.add(turned(contour, FULL, plain(m), 0, 48));
  const blade = bladeGeometry(
    (u, v) => {
      const root = hubAt(u) * 0.97;
      const reach = 0.3 + 0.7 * smooth(Math.min(1, u * 3.2));
      return polar(-wrap * u, root + (tip - root) * reach * v, top - (top - bottom) * u - tip * 0.1 * v * (1 - u));
    },
    (u, v) => thickness * (1 - 0.45 * v) * (0.35 + 0.65 * Math.min(1, u * 5, (1 - u) * 5)),
    44,
    5,
  );
  g.add(mesh(copies(blade, azimuths(blades, FULL)), m));
  return g;
}

interface ImpellerSpec {
  top: number;
  bottom: number;
  hub: number;
  eye: number;
  radius: number;
  /** Outlet passage height. */
  width: number;
  bore: number;
  blades?: number;
  sweepback?: number;
  thickness?: number;
  /** Front shroud. A sector leaves a window, so the passages stay visible. */
  shroud?: Sector;
  shroudLook?: ShellLook;
}
/** Backswept centrifugal impeller with splitter blades. */
export function impeller(s: ImpellerSpec, m: Material): Group {
  const { top, bottom, hub, eye, radius, width, bore, blades = 7, sweepback = 1.5, thickness = radius * 0.028 } = s;
  const g = new Group();
  const plate = radius * 0.045;
  const hubCurve = (u: number): P2 => {
    const a = (u * Math.PI) / 2;
    return [hub + (radius - hub) * (1 - Math.cos(a)), top - (top - bottom - plate) * Math.sin(a)];
  };
  const tipCurve = (u: number): P2 => {
    const a = (u * Math.PI) / 2;
    return [eye + (radius - eye) * (1 - Math.cos(a)), top - (top - bottom - plate - width) * Math.sin(a)];
  };
  const disc: P2[] = [
    ...Array.from({ length: 15 }, (_, i) => hubCurve(i / 14)),
    [radius, bottom],
    [radius * 0.55, bottom],
    [hub * 1.25, bottom - plate * 1.2],
  ];
  g.add(turned(disc, FULL, plain(m), bore, 72));
  const vane = (from: number) =>
    bladeGeometry(
      (t, v) => {
        const u = from + (1 - from) * t;
        const h = hubCurve(u);
        const e = tipCurve(u);
        return polar(-sweepback * Math.pow(u, 1.15), h[0] + (e[0] - h[0]) * v, h[1] - plate * 0.2 * (1 - v) + (e[1] - h[1]) * v);
      },
      (t) => thickness * (0.4 + 0.6 * Math.min(1, t * 6)),
      18,
      3,
    );
  const at = azimuths(blades, FULL);
  g.add(mesh(merge([copies(vane(0.04), at), copies(vane(0.48), at.map((phi) => phi + Math.PI / blades))]), m));
  if (s.shroud) {
    const inner = Array.from({ length: 15 }, (_, i) => tipCurve(i / 14));
    const outer = inner.map(([r, y], i): P2 => [r + plate * (1 - i / 14) * 0.9, y + plate * (0.25 + 0.75 * (i / 14))]);
    const eyeLip: P2 = [eye + plate * 0.9, top + plate * 1.6];
    g.add(shell([eyeLip, ...outer], [[eye, top + plate * 1.6], ...inner], s.shroud, s.shroudLook ?? plain(m), 72));
  }
  return g;
}

interface BladeRowSpec {
  top: number;
  bottom: number;
  root: number;
  tip: number;
  count: number;
  /** Signed bow of the blade, as a share of the chord. */
  camber?: number;
}
export function bladeRow({ top, bottom, root, tip, count, camber = 0.42 }: BladeRowSpec, m: Material, sector = FULL): Group {
  const g = new Group();
  const chord = top - bottom;
  const blade = bladeGeometry(
    (u, v) => {
      const r = root + (tip - root) * v;
      const bow = chord * camber * (4 * u * (1 - u) - 0.5 + 0.5 * (u - 0.5));
      return polar(bow / root, r, top - chord * u);
    },
    (u) => chord * 0.26 * (0.12 + Math.pow(Math.sin(Math.PI * Math.pow(u * 0.96 + 0.02, 0.75)), 1.1)),
    9,
    1,
  );
  const at = azimuths(count, sector, (chord * 0.35) / root);
  if (at.length) g.add(mesh(copies(blade, at), m));
  return g;
}

interface TurbineSpec extends BladeRowSpec {
  bore: number;
  hub: number;
}
/** Bladed disc with a thinned web and a thicker hub and rim. */
export function turbine(s: TurbineSpec, disc: Material, blades: Material): Group {
  const { top, bottom, root, bore, hub } = s;
  const mid = (top + bottom) / 2;
  const h = (top - bottom) / 2;
  const g = new Group();
  g.add(
    turned(
      [
        [hub, mid + h * 1.5],
        [hub, mid + h * 1.1],
        [hub * 1.25, mid + h * 0.55],
        [root * 0.8, mid + h * 0.42],
        [root * 0.9, mid + h * 0.95],
        [root, mid + h * 0.95],
        [root, mid - h * 0.95],
        [root * 0.9, mid - h * 0.95],
        [root * 0.8, mid - h * 0.42],
        [hub * 1.25, mid - h * 0.55],
        [hub, mid - h * 1.1],
        [hub, mid - h * 1.5],
      ],
      FULL,
      plain(disc),
      bore,
      80,
    ),
    bladeRow({ ...s, root: root * 0.995 }, blades),
  );
  return g;
}

interface StatorSpec extends BladeRowSpec {
  bore: number;
  outside: number;
}
export function stator(s: StatorSpec, sector: Sector, look: ShellLook, vanes: Material): Group {
  const g = new Group();
  g.add(
    shell([[s.root, s.top], [s.root, s.bottom]], [[s.bore, s.top], [s.bore, s.bottom]], sector, look, 80),
    shell([[s.outside, s.top], [s.outside, s.bottom]], [[s.tip, s.top], [s.tip, s.bottom]], sector, look, 80),
    bladeRow({ ...s, root: s.root * 0.995, tip: s.tip * 1.002 }, vanes, sector),
  );
  return g;
}

export interface BearingSpec {
  y: number;
  bore: number;
  outside: number;
  width: number;
  balls?: number;
}
export interface Bearing {
  /** Turns with the shaft. */
  inner: Group;
  /** Balls and cage: turns at CAGE_RATIO of shaft speed. */
  orbit: Group;
  outer(sector?: Sector): Group;
}
export const CAGE_RATIO = 0.4;

export function ballBearing({ y, bore, outside, width, balls = 11 }: BearingSpec, race: Material, ball: Material, cage: Material): Bearing {
  const pitch = (bore + outside) / 2;
  const depth = outside - bore;
  const r = Math.min(depth * 0.3, width * 0.42, (Math.PI * pitch) / balls / 1.12);
  const h = width / 2;
  const groove = (sign: 1 | -1): P2[] =>
    Array.from({ length: 9 }, (_, i): P2 => {
      const a = ((i - 4) / 4) * 0.95;
      return [pitch + sign * r * 1.03 * Math.cos(a), y - r * 1.03 * Math.sin(a)];
    });
  const land = r * 0.58;
  const inner = new Group();
  inner.add(shell([[pitch - land, y + h], ...groove(-1), [pitch - land, y - h]], [[bore, y + h], [bore, y - h]], FULL, plain(race), 56));
  const orbit = new Group();
  const at = azimuths(balls, FULL);
  orbit.add(mesh(merge(at.map((phi) => {
    const p = polar(phi, pitch, y);
    return new SphereGeometry(r, 18, 12).translate(p.x, p.y, p.z);
  })), ball));
  const web = land * 0.62;
  const bars = at.map((phi) => {
    const p = polar(phi + Math.PI / balls, pitch, y);
    return new CylinderGeometry(web * 0.8, web * 0.8, r * 2.3, 8).translate(p.x, p.y, p.z);
  });
  const rim = (sign: 1 | -1) =>
    shellGeometry(
      [[pitch + web, y + sign * r * 1.1 + r * 0.1], [pitch + web, y + sign * r * 1.1 - r * 0.1]],
      [[pitch - web, y + sign * r * 1.1 + r * 0.1], [pitch - web, y + sign * r * 1.1 - r * 0.1]],
      FULL,
      48,
    );
  orbit.add(mesh(merge([...bars, rim(1), rim(-1)]), cage));
  return {
    inner,
    orbit,
    outer: (sector = FULL) => {
      const g = new Group();
      g.add(shell([[outside, y + h], [outside, y - h]], [[pitch + land, y + h], ...groove(1), [pitch + land, y - h]], sector, plain(race), 56));
      return g;
    },
  };
}

/** Knife-edge seal teeth as a contour, for a rotor sleeve. */
export function labyrinth(top: number, bottom: number, root: number, tip: number, teeth: number): P2[] {
  const pitch = (top - bottom) / teeth;
  return [
    [root, top],
    ...Array.from({ length: teeth }, (_, i): P2[] => {
      const y = top - pitch * (i + 0.5);
      return [[root, y + pitch * 0.3], [tip, y + pitch * 0.08], [tip, y - pitch * 0.08], [root, y - pitch * 0.3]];
    }).flat(),
    [root, bottom],
  ];
}

/** Castellated nut and shaft end. */
export function shaftNut(y: number, across: number, height: number, bore: number, material: Material): Group {
  const g = new Group();
  g.add(mesh(new CylinderGeometry(across, across, height, 6).translate(0, y, 0), material));
  g.add(turned([[bore * 0.8, y - height * 0.5], [bore * 0.8, y - height * 0.95], [bore * 0.6, y - height * 1.15]], FULL, plain(material), 0, 24));
  return g;
}

/** Coaxial injector elements, given as [ring radius, count]. Tubes are open so the bore reads. */
export function elementField(
  rings: readonly (readonly [number, number])[],
  { top, bottom, outer, inner, radial = 10 }: { top: number; bottom: number; outer: number; inner: number; radial?: number },
  sector: Sector,
  material: Material,
): Group {
  const g = new Group();
  const tube = shellGeometry([[outer, top], [outer, bottom]], [[inner, top], [inner, bottom]], FULL, radial);
  const parts = rings.flatMap(([radius, count], i) => {
    if (radius === 0) return sector.sweep > Math.PI ? [tube] : [];
    return azimuths(count, sector, 0, i * 0.37).map((phi) => {
      const p = polar(phi, radius);
      return tube.clone().translate(p.x, 0, p.z);
    });
  });
  if (parts.length) g.add(mesh(merge(parts), material));
  return g;
}

export function torus(radius: number, tube: number, y: number, material: Material, radial = 14, segments = 72) {
  const g = new TorusGeometry(radius, tube, radial, segments).rotateX(Math.PI / 2);
  return mesh(scaleUv(g, TAU * radius, TAU * tube), material, [0, y, 0]);
}
