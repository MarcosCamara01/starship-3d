import { ExtrudeGeometry, Group, Path, Shape, Vector2, Vector3, type BufferGeometry, type Material } from "three";
import { bake, boltCircle, merge, mesh, revolve, ring, type BakedPart, type P2 } from "./kit";
import type { Materials } from "./materials";
import { prism } from "./mechanisms/solids";
import { loft } from "./vehicle/shapes";

/** Fin frame: the shaft lies on +x from the origin, the lattice is open along y, z is the span. */
export const GRID_FIN = { rootX: 0.85, width: 4.15, height: 4.8, depth: 0.6, shaftRadius: 0.32, hubX: 0.68 } as const;
/** How far inside the hull the fin frame starts, so that the lattice root clears the skin by 20 cm. */
export const FIN_INSET = GRID_FIN.rootX - 0.2;

const RIM = 0.085;
const CELL = 0.367;
/** How far the lower edge of a web rises between two crossings. The frame stops at the same height. */
const TOOTH = 0.13;
const WEB = 0.036;
const KNEE = 0.24;
const ROOT = 0.62;
const TIP_CUT = 0.3;

/** Swept outline in the x-z plane, relative to rootX. */
function outline(inset: number): [number, number][] {
  const { width, height } = GRID_FIN;
  const w = width / 2 - inset;
  const h = height - inset;
  const cut = TIP_CUT + inset * 0.41;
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

/** Diagonal waffle webs clipped to the outline. Their lower edges are cut into teeth, one at every crossing. */
function webs(): BufferGeometry[] {
  const { height, width, depth } = GRID_FIN;
  const parts: BufferGeometry[] = [];
  const inside = (x: number, z: number) => x > 0.04 && x < height - 0.04 && Math.abs(z) < halfWidthAt(x, 0.04);
  const pitch = CELL * Math.SQRT2;
  const reach = Math.ceil((height + width) / pitch);
  const t = WEB / 2;
  for (const dir of [1, -1] as const) {
    // Crossing webs stop a centimetre apart in height, so their edges never share a plane.
    const h = (depth * (dir === 1 ? 0.97 : 0.94)) / 2;
    const side = new Vector3(dir, 0, -1).multiplyScalar(Math.SQRT1_2);
    for (let k = -reach; k <= reach; k++) {
      const c = k * pitch - (dir * height) / 2;
      const at = (x: number) => dir * x + c;
      // Along a web, the crossings with the other family are half a pitch of x apart.
      const crossing = pitch / 2;
      const phase = (x: number) => (dir === 1 ? x + at(x) - height / 2 : x - at(x) - height / 2) / pitch;
      const samples = Array.from({ length: 481 }, (_, i) => (i / 480) * height).filter((x) => inside(x, at(x)));
      const [from, to] = [samples[0], samples.at(-1)];
      if (from === undefined || to === undefined || to - from < 0.09) continue;
      const first = Math.ceil(phase(from) * 4 + 1e-6);
      const last = Math.floor(phase(to) * 4 - 1e-6);
      const quarters = Array.from({ length: Math.max(0, last - first + 1) }, (_, i) => from + ((first + i) / 4 - phase(from)) * crossing);
      parts.push(
        loft(
          [from, ...quarters, to].map((x) => {
            const low = -h + TOOTH * Math.abs(Math.sin(Math.PI * phase(x)));
            const polygon: P2[] = [[-t, low + 0.03], [-t * 0.55, low], [t * 0.55, low], [t, low + 0.03], [t, h - 0.03], [t * 0.55, h], [-t * 0.55, h], [-t, h - 0.03]];
            return { polygon, map: (a: number, y: number) => new Vector3(x + side.x * a, y, at(x) + side.z * a) };
          }),
        ),
      );
    }
  }
  return parts;
}

/** The welded fin with the hub that bolts to its shaft. */
export function gridFinLattice(m: Materials, material: Material): Group {
  const g = new Group();
  const { rootX, depth, hubX } = GRID_FIN;
  const shape = new Shape(outline(0).map(([x, z]) => new Vector2(x, z)));
  shape.holes.push(new Path(outline(RIM).map(([x, z]) => new Vector2(x, z))));
  const frame = new ExtrudeGeometry(shape, { depth: depth - TOOTH - 0.05, bevelSize: 0.022, bevelThickness: 0.025, bevelOffset: -0.022, bevelSegments: 1 });
  // Extruded along z and turned over, so its far end becomes the lower edge.
  frame.translate(0, 0, -depth / 2 + 0.025);
  frame.rotateX(Math.PI / 2);
  g.add(mesh(frame, material, [rootX, 0, 0]), mesh(merge(webs()), material, [rootX, 0, 0]));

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

export function gridFinParts(m: Materials, material: Material = m.blackPaint): BakedPart[] {
  const g = gridFinLattice(m, material);
  const shaft = revolve(ring(0.142, GRID_FIN.shaftRadius, -0.1, GRID_FIN.hubX - 0.01), { segments: 40 });
  shaft.rotateZ(-Math.PI / 2);
  g.add(mesh(shaft, m.machined));
  return bake(g);
}

/** How far below the fin shaft the tower arm bears on the catch point. */
export const CATCH_DROP = 0.74;

/**
 * Forged shoulder under the root of a catch fin. x = 0 is the outer face of the hull and y = 0 the fin
 * shaft. Its top stays 5 cm below the fin at full steering.
 */
export function catchPoint(m: Pick<Materials, "machined" | "titanium">): Group {
  const g = new Group();
  const across = (contour: readonly P2[], z: number, half: number) =>
    prism(contour.map(([x, y]): P2 => [x, -y]), z - half, z + half, { bevel: Math.min(0.02, half * 0.3) }).rotateX(Math.PI / 2);
  // Load block with a raised end stop, on a backing plate that follows the hull.
  g.add(
    mesh(across([[-0.02, -0.57], [0.6, -0.57], [0.6, -0.55], [0.72, -0.55], [0.72, -0.86], [0.62, -0.91], [-0.02, -0.91]], 0, 0.29), m.machined),
    mesh(across([[-0.1, -0.5], [0.05, -0.5], [0.05, -1.72], [-0.1, -1.72]], 0, 0.44), m.titanium),
  );
  // Gussets carry the weight down into the doubler.
  for (const z of [-0.22, 0, 0.22]) {
    g.add(mesh(across([[0, -0.9], [0.6, -0.9], [0.5, -1.05], [0.06, -1.66], [0, -1.66]], z, 0.03), m.titanium));
  }
  return g;
}
