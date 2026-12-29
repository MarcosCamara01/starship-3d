import { BoxGeometry, Group, Vector3, type Material } from "three";
import { DOME_HEIGHT, SECTION_SPAN } from "../../dimensions";
import { boltCircle, mesh, revolve, ring, rod } from "../kit";
import type { Materials } from "../materials";

export const DECK = SECTION_SPAN.shipBay[0] + DOME_HEIGHT + 0.08;
/** The load of Flight 16. */
const LEVELS = 24;
const PITCH = 0.17;
/** Underside of the lowest satellite, vehicle space. */
export const FIRST = DECK + 0.462;
const SIZE = { x: 6.2, z: 3 } as const;
export const CENTRE_Z = -0.62;
const RAIL_X = SIZE.x / 2 + 0.17;

/** Starlink V3 rack: a chain-driven elevator that lowers flat satellites to the leeward slot. */
export function payloadRack(m: Materials): Group {
  const g = new Group();
  g.position.z = CENTRE_Z;
  const box = (x: number, y: number, z: number, w: number, h: number, d: number, material: Material) =>
    g.add(mesh(new BoxGeometry(w, h, d), material, [x, y, z]));

  for (let i = 0; i < LEVELS; i++) {
    const y = FIRST + i * PITCH;
    // Phased arrays below, bus frame, folded solar wing on top.
    box(0, y + 0.018, 0, SIZE.x, 0.028, SIZE.z, m.whitePaint);
    for (const x of [-2.32, -0.78, 0.78, 2.32]) box(x, y - 0.002, 0, 1.38, 0.014, SIZE.z - 0.34, m.blackGlaze);
    box(0, y + 0.064, 0, SIZE.x - 0.12, 0.062, SIZE.z - 0.12, m.machined);
    for (const x of [-1.55, 1.55]) box(x, y + 0.112, 0, 2.94, 0.03, SIZE.z - 0.2, m.solar);
    // Leeward edge: thrusters, laser terminals and harness covers.
    for (const x of [-2.6, 2.6]) box(x, y + 0.064, -SIZE.z / 2 + 0.03, 0.42, 0.05, 0.08, m.castDark);
    for (const x of [-1.45, 1.45]) {
      const lens = revolve(ring(0, 0.026, 0, 0.06), { segments: 20 });
      lens.rotateX(-Math.PI / 2);
      g.add(mesh(lens, m.brass, [x, y + 0.064, -SIZE.z / 2 + 0.058]));
    }
    box(0, y + 0.064, -SIZE.z / 2 + 0.035, 1.5, 0.034, 0.07, m.stringer);
    // Carrier shelves on both sides.
    for (const side of [-1, 1]) {
      for (const z of [-1.15, 0, 1.15]) {
        box(side * (SIZE.x / 2 + 0.03), y + 0.064, z, 0.1, 0.05, 0.24, m.brass);
      }
    }
  }

  const bottom = FIRST - 0.3;
  const top = FIRST + LEVELS * PITCH + 0.06;
  const middle = (bottom + top) / 2;
  for (const side of [-1, 1]) {
    const x = side * RAIL_X;
    for (const z of [-1.38, -0.46, 0.46, 1.38]) box(x, middle, z, 0.12, top - bottom, 0.12, m.whitePaint);
    for (const y of [bottom + 0.06, middle, top - 0.06]) box(x + side * 0.002, y, 0, 0.1, 0.12, 2.64, m.whitePaint);
    // Braces lie outboard of the rails.
    for (const [z0, z1] of [[-1.38, 0.46], [1.38, -0.46]] as const) {
      const out = x + side * 0.1;
      g.add(rod(new Vector3(out, bottom + 0.1, z0), new Vector3(out, middle - 0.08, z1), 0.028, m.stringer, 10));
      g.add(rod(new Vector3(out, middle + 0.08, z1), new Vector3(out, top - 0.1, z0), 0.028, m.stringer, 10));
    }
    for (const z of [-0.92, 0.92]) {
      g.add(rod(new Vector3(x, bottom, z), new Vector3(x, top, z), 0.035, m.machined, 14));
      const motor = revolve(ring(0, 0.11, 0, 0.3), { segments: 28 });
      g.add(mesh(motor, m.castDark, [x, top + 0.005, z]));
      const bolts = boltCircle(8, 0.085, 0.01, top + 0.305, m.machined);
      bolts.position.x = x;
      bolts.position.z = z;
      g.add(bolts);
    }
  }
  for (const z of [-1.38, 1.38]) {
    box(0, top - 0.06, z, RAIL_X * 2 - 0.14, 0.1, 0.1, m.whitePaint);
    box(0, bottom + 0.06, z, RAIL_X * 2 - 0.14, 0.1, 0.1, m.whitePaint);
  }
  // Loading table and the push rail that feeds the slot.
  box(0, bottom - 0.07, 0, RAIL_X * 2, 0.1, 2.9, m.stringer);
  for (const x of [-2.1, 0, 2.1]) box(x, bottom + 0.02, -0.3, 0.16, 0.07, 2.3, m.machined);
  return g;
}
