import { Group } from "three";
import { TILE_PITCH } from "../textures";
import { mesh, revolve, type P2 } from "../kit";
import type { Materials } from "../materials";
import { contourNormals, patch } from "./shapes";
import { degrees } from "./section";

/** Half angle of the shield: past the aft hinges on the barrel, wider on the nose, right round at the tip. */
const BARREL_HALF = degrees(105);
const NOSE_HALF = degrees(128);
const TIP_Y = 122.9;
const FACE = 0.043;
const BACK = 0.005;
const ROW = TILE_PITCH * (Math.sqrt(3) / 2);
/** Expansion joint between tile courses. */
const JOINT = 0.012;
const JOINT_FLOOR = 0.022;

interface Station {
  s: number;
  r: number;
  y: number;
  n: P2;
}

function measure(contour: readonly P2[]): Station[] {
  const normals = contourNormals(contour);
  let s = 0;
  return contour.map(([r, y], i) => {
    const [r0, y0] = contour[i - 1] ?? [r, y];
    s += Math.hypot(r - r0, y - y0);
    return { s, r, y, n: normals[i] ?? [1, 0] };
  });
}

function interpolate(stations: readonly Station[], s: number): Station {
  const found = stations.findIndex((p) => p.s >= s);
  const i = found < 0 ? stations.length - 1 : Math.max(1, found);
  const a = stations[i - 1];
  const b = stations[i];
  if (!a || !b) throw new Error("Tile course lies outside the hull contour");
  const t = Math.min(1, Math.max(0, (s - a.s) / (b.s - a.s || 1)));
  const mix = (p: number, q: number) => p + (q - p) * t;
  return { s, r: mix(a.r, b.r), y: mix(a.y, b.y), n: [mix(a.n[0], b.n[0]), mix(a.n[1], b.n[1])] };
}

/** One stretch of the shield: tiles, backing and the closed edges all round. `contour` is the steel below it. */
function stretch(m: Materials, steel: readonly P2[], normals: readonly P2[], half: number, map: { v?: number[]; uRadius?: number }): Group {
  const g = new Group();
  const whole = half >= Math.PI;
  const area = { start: -half, sweep: half * 2, steps: Math.round((half / Math.PI) * 144) };
  const lift = (d: number) => steel.map(([r, y], i): P2 => [Math.max(0, r + (normals[i]?.[0] ?? 1) * d), y + (normals[i]?.[1] ?? 0) * d]);
  const [face, back] = [lift(FACE), lift(BACK)];
  g.add(mesh(patch(face, { ...area, ...map, normals }), m.hullTps), mesh(patch(back, { ...area, inward: true }), m.ablator));
  if (!whole) {
    const strip = degrees(0.45);
    const profile = [...lift(FACE - 0.004), ...back.toReversed()];
    for (const start of [-half - strip, half]) g.add(mesh(revolve(profile, { start, sweep: strip, segments: 1440 }), m.hullTps));
  }
  const [b0, f0, b1, f1] = [back[0], face[0], back.at(-1), face.at(-1)];
  if (b0 && f0) g.add(mesh(patch([b0, f0], area), m.hullTps));
  if (b1 && f1 && f1[0] > 0.01) g.add(mesh(patch([f1, b1], area), m.hullTps));
  return g;
}

/**
 * Tiled shell over a steel contour (listed bottom to top). On the nose it is laid in courses, each with
 * its own circumference, because one hexagon grid cannot wrap an ogive without squashing.
 */
export function tiledShell(m: Materials, steel: readonly P2[], bottomV: number): Group {
  const g = new Group();
  const straight = (steel[0]?.[0] ?? 0) === (steel.at(-1)?.[0] ?? 0);
  if (straight) return g.add(stretch(m, steel, contourNormals(steel), BARREL_HALF, {}));

  // Each course is whole rows of tiles whose first and last points are trimmed flat at the joint.
  const stations = measure(steel);
  const total = stations.at(-1)?.s ?? 0;
  const trim = ROW / 3;
  let from = 0;
  let row = Math.ceil(bottomV / ROW);
  while (from < total) {
    const here = interpolate(stations, from);
    const rows = here.r > 2.8 ? 4 : here.r > 1.5 ? 3 : here.r > 0.6 ? 2 : 1;
    let to = from + rows * ROW - trim;
    if (to > total - ROW * 0.6) to = total;
    const count = Math.max(3, rows * 2);
    const a = from === 0 ? 0 : from + JOINT / 2;
    const b = to === total ? total : to - JOINT / 2;
    const course = Array.from({ length: count + 1 }, (_, i) => interpolate(stations, a + ((b - a) * i) / count));
    const v = row * ROW - trim - from;
    g.add(
      stretch(m, course.map((p): P2 => [p.r, p.y]), course.map((p) => p.n), here.y > TIP_Y ? Math.PI : NOSE_HALF, {
        v: course.map((p) => v + p.s),
        uRadius: (here.r + interpolate(stations, to).r) / 2,
      }),
    );
    // The joint shows a deeper layer of tile, not steel.
    const under = [from, (from + to) / 2, to].map((at) => interpolate(stations, at));
    const half = here.y > TIP_Y ? Math.PI : NOSE_HALF;
    g.add(mesh(patch(under.map((p): P2 => [Math.max(0, p.r + p.n[0] * JOINT_FLOOR), p.y + p.n[1] * JOINT_FLOOR]), { start: -half, sweep: half * 2, steps: 96 }), m.rubber));
    from = to;
    row += rows;
  }
  return g;
}
