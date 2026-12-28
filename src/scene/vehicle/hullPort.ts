import { Group, Vector3, type Material } from "three";
import { RADIUS } from "../../dimensions";
import { mesh, pipe, revolve, ring, type P2 } from "../kit";
import type { Section } from "./section";

/** Round service port on a doubler with `sides` sides. A vent carries a short pipe that turns down. */
export function hullPort(s: Section, phi: number, y: number, radius: number, sides: number, vent = false): void {
  const { m } = s;
  const g = new Group();
  g.rotation.y = phi;
  const out = (profile: readonly P2[], material: Material, segments = 32) =>
    g.add(mesh(revolve(profile, { segments }).rotateX(Math.PI / 2), material, [0, y, RADIUS]));
  out(ring(0, radius * 1.5, -0.06, 0.012), m.stringer, sides);
  out(ring(radius * 0.78, radius, 0.012, 0.05), m.machined);
  out(ring(0, radius * 0.78, 0.012, 0.022), m.castDark);
  if (vent) {
    const elbow = [[0, 0, 0], [0, 0, 0.16], [0, -0.06, 0.24], [0, -0.3, 0.26]].map(([x = 0, dy = 0, z = 0]) => new Vector3(x, y + dy, RADIUS + z));
    g.add(pipe(elbow, radius * 0.55, m.stringer, 16, 14));
  }
  s.at(phi, g, m.stringer, "outside");
}
