import { BufferGeometry, ExtrudeGeometry, Group, Path, Shape, Vector2, type Material } from "three";
import { bake, boltCircle, merge, mesh, revolve, ring, type BakedPart } from "./kit";
import type { Materials } from "./materials";
import { prism } from "./mechanisms/solids";

/** Fin frame: the shaft lies on +x from the origin, the lattice is open along y, z is the span. */
export const GRID_FIN = { rootX: 0.75, width: 3.4, height: 3.9, depth: 0.56, shaftRadius: 0.27, hubX: 0.6 } as const;

const RIM = 0.07;
const CELL = 0.41;
const WEB = 0.03;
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

/** Diagonal waffle webs, ground to a blunt knife edge on both faces and clipped to the outline. */
function webs(): BufferGeometry[] {
  const { height, width, depth } = GRID_FIN;
  const parts: BufferGeometry[] = [];
  const inside = (x: number, z: number) => x > 0.04 && x < height - 0.04 && Math.abs(z) < halfWidthAt(x, 0.04);
  const pitch = CELL * Math.SQRT2;
  const reach = Math.ceil((height + width) / pitch);
  for (const dir of [1, -1] as const) {
    // Crossing webs stop a centimetre apart in height, so their edges never share a plane.
    const h = (depth * (dir === 1 ? 0.95 : 0.91)) / 2;
    const t = WEB / 2;
    const section = new Shape(
      [[-t, -h + 0.03], [-t * 0.55, -h], [t * 0.55, -h], [t, -h + 0.03], [t, h - 0.03], [t * 0.55, h], [-t * 0.55, h], [-t, h - 0.03]].map(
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
            const g = new ExtrudeGeometry(section, { depth: length, bevelEnabled: false });
            g.rotateY((dir * Math.PI) / 4 + (dir === 1 ? 0 : Math.PI));
            if (dir === -1) g.translate(from, 0, -from + c);
            else g.translate(from, 0, from + c);
            parts.push(g);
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
  const shape = new Shape(outline(0).map(([x, z]) => new Vector2(x, z)));
  shape.holes.push(new Path(outline(RIM).map(([x, z]) => new Vector2(x, z))));
  const frame = new ExtrudeGeometry(shape, { depth: depth - 0.05, bevelSize: 0.022, bevelThickness: 0.025, bevelOffset: -0.022, bevelSegments: 1 });
  frame.translate(0, 0, -depth / 2 + 0.025);
  frame.rotateX(Math.PI / 2);
  g.add(mesh(frame, material, [rootX, 0, 0]), mesh(merge(webs()), material, [rootX, 0, 0]));

  const hub = new Group();
  hub.rotation.z = -Math.PI / 2;
  hub.add(
    mesh(
      revolve([[0.12, hubX], [0.36, hubX], [0.36, hubX + 0.045], [0.3, hubX + 0.06], [0.255, rootX + 0.012], [0.12, rootX + 0.012]], { segments: 48 }),
      m.castDark,
    ),
    boltCircle(16, 0.33, 0.016, hubX + 0.047, m.bolt),
  );
  g.add(hub);
  // Gussets spread the shaft load along the root edge.
  for (const side of [1, -1]) {
    for (const y of [-0.13, 0.13]) {
      g.add(mesh(prism([[hubX + 0.075, side * 0.24], [rootX + 0.01, side * 0.92], [rootX + 0.01, side * 0.2]], y - 0.018, y + 0.018, { bevel: 0.004 }), material));
    }
  }
  return g;
}

export function gridFinParts(m: Materials, material: Material = m.titanium): BakedPart[] {
  const g = gridFinLattice(m, material);
  const shaft = revolve(ring(0.12, GRID_FIN.shaftRadius, -0.1, GRID_FIN.hubX - 0.01), { segments: 40 });
  shaft.rotateZ(-Math.PI / 2);
  g.add(mesh(shaft, m.machined));
  return bake(g);
}
