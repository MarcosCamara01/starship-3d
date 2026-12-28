import { BoxGeometry, type BufferGeometry, type Material } from "three";
import { RADIUS } from "../../dimensions";
import { polar, revolve, ring, TAU, type P2 } from "../kit";
import type { Materials } from "../materials";
import { bar } from "./shapes";

/** Black band around the engine bay, below the steel of the oxygen tank. */
export const AFT_BAND = { bottom: 2.75, top: 4.95 } as const;

/** Conduits round the band: [y, radius, distance of the axis from the hull]. */
const CONDUITS = [
  [3.53, 0.07, 0.12],
  [4, 0.022, 0.07],
  [4.1, 0.022, 0.07],
  [4.2, 0.022, 0.07],
  [4.45, 0.04, 0.08],
  [4.68, 0.04, 0.08],
  [4.88, 0.055, 0.1],
] as const;
const BOXES = 40;
const ENGINES = 20;

export interface BandFitting {
  phi: number;
  geometry: BufferGeometry;
  material: Material;
}

const tube = (y: number, radius: number, out: number): P2[] =>
  Array.from({ length: 9 }, (_, i): P2 => {
    const a = (i / 8) * TAU;
    return [RADIUS + out + Math.cos(a) * radius, y + Math.sin(a) * radius];
  });

/** Section outlines of everything that runs right round the band. */
export const bandHoops = (): P2[][] => [
  ...CONDUITS.map(([y, radius, out]) => tube(y, radius, out)),
  ring(RADIUS - 0.005, RADIUS + 0.03, AFT_BAND.bottom, AFT_BAND.bottom + 0.09),
  ring(RADIUS - 0.005, RADIUS + 0.03, 3.36, 3.42),
  ring(RADIUS - 0.005, RADIUS + 0.035, AFT_BAND.top - 0.05, AFT_BAND.top),
];

/** Engine controllers, conduit clamps, inspection windows and the housings over the outer engines. */
export function bandFittings(m: Materials): BandFitting[] {
  const parts: BandFitting[] = [];
  const box = (phi: number, y: number, w: number, h: number, depth: number, material: Material, out = -0.005) =>
    parts.push({ phi, material, geometry: bar(phi, RADIUS + out, y - h / 2, y + h / 2, w, depth) });
  for (let i = 0; i < BOXES; i++) {
    const phi = ((i + 0.5) / BOXES) * TAU;
    box(phi, 4.1, 0.24, 0.44, 0.17, m.blackPaint);
    box(phi, 4.1, 0.17, 0.35, 0.012, m.castDark, 0.163);
    const clamp = (i / BOXES) * TAU;
    for (const [y, , out] of [CONDUITS[0], CONDUITS[4], CONDUITS[5], CONDUITS[6]]) box(clamp, y, 0.07, 0.17, out + 0.05, m.castDark);
  }
  for (let i = 0; i < ENGINES; i++) {
    const phi = (i / ENGINES) * TAU;
    box(phi, 3.02, 0.56, 0.46, 0.16, m.blackPaint);
    box(phi, 3.02, 0.4, 0.3, 0.02, m.castDark, 0.152);
    const between = ((i + 0.5) / ENGINES) * TAU;
    const hole = new BoxGeometry(0.15, 0.24, 0.012);
    const p = polar(between, RADIUS + 0.002, 3.08);
    parts.push({ phi: between, material: m.rubber, geometry: hole.rotateY(between).translate(p.x, p.y, p.z) });
  }
  return parts;
}

/** Solid ring segment for one hoop, start and sweep in radians. */
export const bandHoop = (profile: readonly P2[], start: number, sweep: number) => revolve(profile, { start, sweep, segments: 128 });
