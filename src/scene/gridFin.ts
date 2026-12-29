import { BufferAttribute, BufferGeometry, ExtrudeGeometry, Group, Path, Shape, Vector2, type Material } from "three";
import { RADIUS } from "../dimensions";
import { boltCircle, merge, mesh, revolve, ring, type BakedPart, type P2 } from "./kit";
import type { Materials } from "./materials";
import { prism } from "./mechanisms/solids";

/** Fin frame: the shaft lies on +x from the origin, the lattice is open along y, z is the span. */
export const GRID_FIN = { rootX: 0.85, width: 4.15, height: 4.8, depth: 0.66, shaftRadius: 0.32, hubX: 0.68 } as const;
/** How far inside the hull the fin frame starts, so that the lattice root clears the skin by 20 cm. */
export const FIN_INSET = GRID_FIN.rootX - 0.2;

const RIM = 0.085;
const CELL = 0.46;
const WEB = 0.036;
const KNEE = 0.24;
const ROOT = 0.62;
const TIP_CUT = 0.6;
/** Height and pitch of the saw teeth ground into the lower edge of every web and of the frame. */
const TOOTH = { height: 0.19, pitch: CELL } as const;
/** Radius of the rounded corners of the outline. */
const CORNER = 0.16;

/** Swept outline in the x-z plane, relative to rootX. */
function outline(inset: number): [number, number][] {
  const { width, height } = GRID_FIN;
  const w = width / 2 - inset;
  const h = height - inset;
  const cut = TIP_CUT - inset * (2 - Math.SQRT2);
  return [
    [inset, -w * ROOT],
    [height * KNEE, -w],
    [h - cut, -w],
    [h, -w + cut],
    [h, w - cut],
    [h - cut, w],
    [height * KNEE, w],
    [inset, w * ROOT],
  ];
}

const halfWidthAt = (x: number, inset: number) => {
  const w = GRID_FIN.width / 2 - inset;
  const knee = GRID_FIN.height * KNEE;
  if (x < knee) return w * (ROOT + (1 - ROOT) * Math.max(0, (x - inset) / (knee - inset)));
  const corner = GRID_FIN.height - TIP_CUT - inset;
  return x > corner ? w - (x - corner) : w;
};

/** The outline with a short curve in place of every corner. */
function softened(corners: readonly [number, number][], radius: number): Vector2[] {
  const points = corners.map(([x, z]) => new Vector2(x, z));
  return points.flatMap((p, i) => {
    const before = points.at(i - 1) ?? p;
    const after = points[(i + 1) % points.length] ?? p;
    const from = p.clone().add(before.clone().sub(p).setLength(radius));
    const to = p.clone().add(after.clone().sub(p).setLength(radius));
    return [0, 0.25, 0.5, 0.75, 1].map((t) => from.clone().lerp(p, t).lerp(p.clone().lerp(to, t), t));
  });
}

/**
 * Row of wedge teeth along +z from the origin, hanging from y = `top`. Each narrows to a blunt edge at its
 * point, so the row catches light along the bevels.
 */
function sawTeeth(length: number, top: number, thickness: number): BufferGeometry {
  const count = Math.max(1, Math.round(length / TOOTH.pitch));
  const step = length / count;
  const root = thickness / 2;
  const tip = root * 0.45;
  const position: number[] = [];
  for (let i = 0; i < count; i++) {
    const [z0, z1, z2] = [i * step, (i + 0.5) * step, (i + 1) * step];
    const y = top - TOOTH.height;
    const [a, b] = [[-root, top, z0], [root, top, z0]];
    const [c, d] = [[-root, top, z2], [root, top, z2]];
    const [e, f] = [[-tip, y, z1], [tip, y, z1]];
    for (const corner of [a, e, c, b, d, f, a, b, f, a, f, e, c, e, f, c, f, d]) position.push(...corner);
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array(position), 3));
  g.computeVertexNormals();
  return g;
}

type Corner = readonly [number, number, number];

/** Flat-shaded geometry, one triangle at a time. Triangles without area are left out. */
function facets() {
  const position: number[] = [];
  return {
    tri(a: Corner, b: Corner, c: Corner): void {
      const [abx, aby, abz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
      const [acx, acy, acz] = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
      const area2 = (aby * acz - abz * acy) ** 2 + (abz * acx - abx * acz) ** 2 + (abx * acy - aby * acx) ** 2;
      if (area2 > 1e-12) position.push(...a, ...b, ...c);
    },
    build(): BufferGeometry {
      const g = new BufferGeometry();
      g.setAttribute("position", new BufferAttribute(new Float32Array(position), 3));
      g.computeVertexNormals();
      return g;
    },
  };
}

/**
 * Row of wedge teeth along +z over lattice interval `[u0, u1]` (mapped to `z = u - u0`), hanging from
 * `y = top`. Peaks sit on exact integer multiples of `TOOTH.pitch` so crossing webs meet peak-to-peak.
 */
function syncedSawTeeth(u0: number, u1: number, top: number, thickness: number): BufferGeometry {
  const halfPitch = TOOTH.pitch / 2;
  const root = thickness / 2;
  const tip = root * 0.45;
  const knots: number[] = [u0];
  const first = Math.floor(u0 / halfPitch + 1e-6) + 1;
  const last = Math.ceil(u1 / halfPitch - 1e-6) - 1;
  for (let k = first; k <= last; k++) knots.push(k * halfPitch);
  knots.push(u1);

  const profileAt = (u: number): readonly [number, number] => {
    const phase = ((u / TOOTH.pitch) % 1 + 1) % 1;
    const frac = 1 - 2 * Math.min(phase, 1 - phase);
    return [top - TOOTH.height * frac, root + (tip - root) * frac];
  };
  const { tri, build } = facets();
  for (let i = 0; i < knots.length - 1; i++) {
    const ua = knots[i]!;
    const ub = knots[i + 1]!;
    if (ub - ua < 1e-5) continue;
    const [ya, wa] = profileAt(ua);
    const [yb, wb] = profileAt(ub);
    const [za, zb] = [ua - u0, ub - u0];
    const a0: Corner = [-root, top, za];
    const a1: Corner = [-root, top, zb];
    const b0: Corner = [-wa, ya, za];
    const b1: Corner = [-wb, yb, zb];
    const c0: Corner = [root, top, za];
    const c1: Corner = [root, top, zb];
    const d0: Corner = [wa, ya, za];
    const d1: Corner = [wb, yb, zb];
    tri(a0, b0, b1);
    tri(a0, b1, a1);
    tri(c0, c1, d1);
    tri(c0, d1, d0);
    tri(b0, d0, d1);
    tri(b0, d1, b1);
  }
  return build();
}

/**
 * Teeth under the middle of the frame, trimmed back from every rounded corner so nothing overhangs
 * the outer fillet, plus one corner-hugging wedge tooth along each softened corner arc.
 */
function frameTeeth(top: number): BufferGeometry[] {
  const radius = CORNER - RIM / 4;
  const corners = outline(RIM / 2).map(([x, z]) => new Vector2(x, z));
  const n = corners.length;
  const parts: BufferGeometry[] = [];
  const straightThick = RIM * 0.88;
  const cornerThick = RIM * 0.82;

  for (let i = 0; i < n; i++) {
    const p = corners[i]!;
    const before = corners[(i - 1 + n) % n]!;
    const after = corners[(i + 1) % n]!;
    const from = p.clone().add(before.clone().sub(p).setLength(radius));
    const to = p.clone().add(after.clone().sub(p).setLength(radius));

    const nextBefore = p;
    const nextFrom = after.clone().add(nextBefore.clone().sub(after).setLength(radius));
    const len = nextFrom.distanceTo(to);
    if (len > 0.05) {
      const dx = nextFrom.x - to.x;
      const dz = nextFrom.y - to.y;
      parts.push(sawTeeth(len, top, straightThick).rotateY(Math.atan2(dx, dz)).translate(to.x, 0, to.y));
    }

    // One tooth bends around the corner, deepest at its middle.
    const arc = [0, 0.25, 0.5, 0.75, 1].map((t) => from.clone().lerp(p, t).lerp(p.clone().lerp(to, t), t));
    const root = cornerThick / 2;
    const tip = root * 0.45;
    const { tri, build } = facets();
    const tangent = (k: number) => {
      const a = arc[Math.max(0, k - 1)]!;
      const b = arc[Math.min(arc.length - 1, k + 1)]!;
      return b.clone().sub(a).normalize();
    };
    const stations = arc.map((pt, k) => {
      const t = k / (arc.length - 1);
      const frac = 1 - Math.abs(2 * t - 1);
      const dir = tangent(k);
      const nx = dir.y;
      const nz = -dir.x;
      const y = top - TOOTH.height * frac;
      const w = root + (tip - root) * frac;
      return {
        a: [pt.x - nx * root, top, pt.y - nz * root] as const,
        b: [pt.x - nx * w, y, pt.y - nz * w] as const,
        c: [pt.x + nx * root, top, pt.y + nz * root] as const,
        d: [pt.x + nx * w, y, pt.y + nz * w] as const,
      };
    });
    for (let k = 0; k < stations.length - 1; k++) {
      const s0 = stations[k]!;
      const s1 = stations[k + 1]!;
      tri(s0.a, s0.b, s1.b);
      tri(s0.a, s1.b, s1.a);
      tri(s0.c, s1.c, s1.d);
      tri(s0.c, s1.d, s0.d);
      tri(s0.b, s0.d, s1.d);
      tri(s0.b, s1.d, s1.b);
    }
    parts.push(build());
  }
  return parts;
}

/** Diagonal waffle webs, ground to a blunt knife edge above, toothed below and clipped to the outline. */
function webs(): BufferGeometry[] {
  const { height, width, depth } = GRID_FIN;
  const parts: BufferGeometry[] = [];
  const inside = (x: number, z: number) => x > 0.045 && x < height - 0.045 && Math.abs(z) < halfWidthAt(x, 0.045);
  const pitch = CELL * Math.SQRT2;
  const reach = Math.ceil((height + width) / pitch);
  const h = (depth * 0.95) / 2;
  const foot = TOOTH.height - h;
  const t = WEB / 2;
  for (const dir of [1, -1] as const) {
    // The upper edges of crossing webs must not share a plane, or they flicker.
    const hTop = dir === 1 ? h : h - 0.001;
    const section = new Shape(
      [[-t, foot], [t, foot], [t, hTop - 0.03], [t * 0.55, hTop], [-t * 0.55, hTop], [-t, hTop - 0.03]].map(
        ([x, y]) => new Vector2(x, y),
      ),
    );
    for (let k = -reach; k <= reach; k++) {
      const c = k * pitch - (dir * height) / 2;
      let from: number | null = null;
      const step = 0.01;
      for (let x = 0; x <= height + step; x += step) {
        if (inside(x, dir * x + c)) {
          from ??= x;
        } else if (from !== null) {
          const length = (x - step - from) * Math.SQRT2;
          if (length > 0.12) {
            const u0 = (from - height / 2) * Math.SQRT2;
            const teeth = syncedSawTeeth(u0, u0 + length, foot, WEB);
            for (const g of [new ExtrudeGeometry(section, { depth: length, bevelEnabled: false }), teeth]) {
              g.rotateY((dir * Math.PI) / 4 + (dir === 1 ? 0 : Math.PI));
              parts.push(g.translate(from, 0, dir * from + c));
            }
          }
          from = null;
        }
      }
    }
  }
  return parts;
}

/** The welded fin with the hub that bolts to its shaft. */
export function gridFinLattice(m: Materials, material: Material): Group {
  const g = new Group();
  const { rootX, depth, hubX } = GRID_FIN;
  const shape = new Shape(softened(outline(0), CORNER));
  shape.holes.push(new Path(softened(outline(RIM), CORNER - RIM / 2)));
  const frame = new ExtrudeGeometry(shape, { depth: depth - TOOTH.height - 0.05, bevelSize: 0.022, bevelThickness: 0.025, bevelOffset: -0.022, bevelSegments: 1 });
  frame.translate(0, 0, -depth / 2 + 0.025);
  frame.rotateX(Math.PI / 2);
  const teeth = frameTeeth(TOOTH.height - depth / 2 + 0.01);
  g.add(mesh(frame, material, [rootX, 0, 0]), mesh(merge([...webs(), ...teeth]), material, [rootX, 0, 0]));

  const hub = new Group();
  hub.rotation.z = -Math.PI / 2;
  hub.add(
    mesh(
      revolve([[0.142, hubX], [0.427, hubX], [0.427, hubX + 0.053], [0.356, hubX + 0.071], [0.302, rootX + 0.012], [0.142, rootX + 0.012]], { segments: 48 }),
      m.castDark,
    ),
    boltCircle(16, 0.391, 0.019, hubX + 0.055, m.bolt),
  );
  g.add(hub);
  // Gussets spread the shaft load along the root edge.
  for (const side of [1, -1]) {
    for (const y of [-0.154, 0.154]) {
      g.add(mesh(prism([[hubX + 0.08, side * 0.285], [rootX + 0.01, side * 1.1], [rootX + 0.01, side * 0.24]], y - 0.018, y + 0.018, { bevel: 0.004 }), material));
    }
  }
  return g;
}

export function gridFinParts(m: Materials, material: Material = m.gridFin): BakedPart[] {
  const g = gridFinLattice(m, material);
  const shaft = revolve(ring(0.142, GRID_FIN.shaftRadius, -0.1, GRID_FIN.hubX - 0.01), { segments: 40 });
  shaft.rotateZ(-Math.PI / 2);
  g.add(mesh(shaft, m.machined));
  return m.alloys.parts(g);
}

/** How far below the fin shaft the tower arm bears on the catch point. */
export const CATCH_DROP = 0.87;

/** Back of a fitting that sits 8 mm deep in the skin, which is 14 mm thick. */
const hullBack = (z: number) => Math.sqrt((RADIUS - 0.008) ** 2 - z * z) - RADIUS;

/**
 * Forged A-frame under the root of a catch fin. x = 0 is the outer face of the hull and y = 0 the fin
 * shaft. Its top sits below y = -0.715 so it clears the 0.70 m forged port flange, bolts, and fin sweep.
 */
export function catchPoint(m: Pick<Materials, "machined" | "titanium">): Group {
  const g = new Group();
  const across = (contour: readonly P2[], z: number, half: number) =>
    prism(contour.map(([x, y]): P2 => [x, -y]), z - half, z + half, { bevel: Math.min(0.02, half * 0.3) }).rotateX(Math.PI / 2);
  for (const side of [-1, 1]) {
    const legBack: P2[] = [0.36, 0.43, 0.51, 0.58].map((a) => [hullBack(a), side * a]);
    const leg: P2[] = [...legBack, [0.05, side * 0.58], [0.68, side * 0.17], [0.68, 0], [0.5, 0]];
    g.add(mesh(prism(side === 1 ? leg : [...leg].reverse(), -0.95, -0.73, { bevel: 0.016 }), m.titanium));
  }
  const tieBack: P2[] = Array.from({ length: 9 }, (_, i) => {
    const z = 0.5 - (i / 8) * 1.0;
    return [hullBack(z), z];
  });
  g.add(
    mesh(prism([[0.07, -0.5], [0.07, 0.5], ...tieBack], -0.97, -0.72, { bevel: 0.016 }), m.titanium),
    // Load block with a raised end stop.
    mesh(across([[0.4, -0.72], [0.66, -0.72], [0.66, -0.7], [0.76, -0.7], [0.76, -0.95], [0.7, -1.02], [0.4, -1.02]], 0, 0.21), m.machined),
  );
  // Gussets under the legs carry the weight down into the barrel.
  for (const z of [-0.14, 0.14]) {
    g.add(mesh(across([[-0.008, -0.94], [0.62, -0.94], [0.6, -1.04], [0.06, -1.48], [-0.008, -1.48]], z, 0.035), m.titanium));
  }
  return g;
}
