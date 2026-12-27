import { Group } from "three";
import { bake, mesh, revolve, ring, type BakedPart } from "../kit";
import type { Finishes } from "./finishes";
import { block, circle, prism, rect, roundRect } from "./solids";

/** Flat-pack Starlink V3: x is the long side, y = 0 the underside. */
const SATELLITE = { width: 7, depth: 3, height: 0.24 } as const;

/** Folded solar wing: a stack of thin panels, the top one showing its cells. */
function solarStack(g: Group, m: Finishes, cx: number, width: number, depth: number): void {
  const leaves = 4;
  for (let i = 0; i < leaves; i++) {
    const y = 0.058 + i * 0.036;
    const inset = (leaves - 1 - i) * 0.006;
    g.add(block([width - inset, 0.026, depth - inset], m.solar, [cx, y, 0], 0.002));
  }
  const top = 0.058 + (leaves - 1) * 0.036 + 0.013;
  const columns = 9;
  const rows = 9;
  const line = (w: number, d: number, x: number, z: number) => g.add(mesh(prism(rect(-w / 2, w / 2, -d / 2, d / 2), top, top + 0.0016), m.sheet, [x, 0, z]));
  for (let i = 0; i <= columns; i++) line(i % 3 === 0 ? 0.02 : 0.007, depth - 0.03, cx + (i / columns - 0.5) * (width - 0.03), 0);
  for (let i = 0; i <= rows; i++) line(width - 0.03, 0.007, cx, (i / rows - 0.5) * (depth - 0.03));
  for (const z of [-0.36, 0, 0.36]) g.add(block([0.07, 0.15, 0.14], m.sheet, [cx + width / 2 + 0.045, 0.115, z * depth], 0.006));
}

function phasedArray(g: Group, m: Finishes, cx: number, cz: number, width: number, depth: number): void {
  g.add(block([width, 0.05, depth], m.antennaBack, [cx, 0.155, cz], 0.006));
  const nx = 8;
  const nz = 9;
  const [px, pz] = [(width - 0.08) / nx, (depth - 0.08) / nz];
  for (let i = 0; i < nx; i++) {
    for (let k = 0; k < nz; k++) {
      const x = cx + (i - (nx - 1) / 2) * px;
      const z = cz + (k - (nz - 1) / 2) * pz;
      g.add(mesh(prism(rect(-px * 0.41, px * 0.41, -pz * 0.41, pz * 0.41), 0.1802, 0.186), m.antenna, [x, 0, z]));
    }
  }
}

function laserTerminal(g: Group, m: Finishes, x: number, z: number, yaw: number): void {
  const o = new Group();
  o.position.set(x, 0, z);
  o.rotation.y = yaw;
  o.add(
    mesh(revolve([[0, 0.05], [0.125, 0.05], [0.125, 0.09], [0.1, 0.1], [0, 0.1]], { segments: 36 }), m.antennaBack),
    mesh(revolve([[0, 0.1], [0.085, 0.1], [0.085, 0.13], [0.06, 0.15], [0, 0.15]], { segments: 32 }), m.machined),
  );
  const tube = mesh(revolve([[0, -0.08], [0.045, -0.08], [0.052, -0.07], [0.052, 0.1], [0.044, 0.1], [0.04, 0.07], [0, 0.07]], { segments: 28 }), m.antenna, [0, 0.172, 0]);
  tube.rotation.x = Math.PI / 2;
  g.add(o.add(tube));
}

export function satelliteParts(m: Finishes): BakedPart[] {
  const g = new Group();
  const { width, depth } = SATELLITE;
  // Stiffened tray that carries the stacking loads round its edge.
  g.add(mesh(prism(roundRect(width, depth, 0.08), 0.001, 0.22, { holes: [roundRect(width - 0.09, depth - 0.09, 0.05)], bevel: 0.006 }), m.sheet));
  g.add(mesh(prism(rect(-width / 2 + 0.04, width / 2 - 0.04, -depth / 2 + 0.04, depth / 2 - 0.04), 0.02, 0.036), m.sheet));
  for (const x of [-0.62, 0.86]) g.add(block([0.035, 0.17, depth - 0.1], m.sheet, [x, 0.122, 0], 0.003));
  // Stacking pads at the corners and mid-sides, proud of the edge by a hair.
  for (const x of [-3.3, 0.12, 3.3]) for (const z of [-1, 1]) g.add(block([0.2, 0.236, 0.075], m.machined, [x, 0.1195, z * (depth / 2 - 0.038)], 0.006));

  solarStack(g, m, -2.05, 2.62, 2.78);
  for (const x of [1.52, 2.8]) for (const z of [-0.7, 0.7]) phasedArray(g, m, x, z, 1.2, 1.34);

  // Bus: avionics boxes, wheels, tank, star trackers and argon thrusters between the two decks.
  g.add(block([0.52, 0.13, 0.62], m.antennaBack, [-0.24, 0.102, 0.92], 0.008));
  for (let i = 0; i < 9; i++) g.add(block([0.46, 0.03, 0.012], m.antennaBack, [-0.24, 0.182, 0.68 + i * 0.06], 0.001));
  g.add(block([0.5, 0.11, 0.5], m.brass, [0.45, 0.092, 0.98], 0.01));
  g.add(block([0.42, 0.012, 0.42], m.machined, [0.45, 0.155, 0.98], 0.002));
  for (const [x, z] of [[-0.36, 0.33], [-0.06, 0.33], [-0.36, 0.05], [-0.06, 0.05]] as const) {
    g.add(mesh(revolve([[0, 0.04], [0.12, 0.04], [0.12, 0.1], [0.1, 0.115], [0.03, 0.115], [0.03, 0.128], [0, 0.128]], { segments: 36 }), m.machined, [x, 0, z]));
  }
  const tank = mesh(revolve([[0, -0.36], [0.05, -0.352], [0.082, -0.31], [0.088, -0.27], [0.088, 0.27], [0.082, 0.31], [0.05, 0.352], [0, 0.36]], { segments: 32 }), m.machined, [0.5, 0.128, 0.24]);
  tank.rotation.x = Math.PI / 2;
  g.add(tank);
  laserTerminal(g, m, -0.3, -0.42, 0.5);
  laserTerminal(g, m, 0.12, -0.42, -0.4);
  laserTerminal(g, m, 0.54, -0.42, 0.9);
  for (const x of [-0.36, 0.1, 0.56]) {
    const thruster = new Group();
    thruster.position.set(x, 0.125, -1.12);
    thruster.rotation.x = -Math.PI / 2;
    thruster.add(
      mesh(prism(circle(0.085, 32), -0.16, 0.02, { bevel: 0.006 }), m.antennaBack),
      mesh(revolve([[0.03, 0.021], [0.062, 0.021], [0.078, 0.1], [0.072, 0.1], [0.05, 0.03], [0.03, 0.03]], { segments: 32 }), m.antenna),
      mesh(revolve(ring(0, 0.026, 0.021, 0.07), { segments: 20 }), m.machined),
    );
    g.add(thruster);
  }
  return bake(g);
}
