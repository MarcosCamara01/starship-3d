import { Group } from "three";
import { TILE_PITCH } from "../textures";
import { mesh, revolve, type P2 } from "../kit";
import type { Materials } from "../materials";
import { contourNormals, offsetContour, patch } from "./shapes";
import { degrees } from "./section";

/** Tiles cover the windward side and stop just short of the flap hinges. */
const TPS_HALF = degrees(91.5);
const FACE = 0.043;
const BACK = 0.005;
const ROW = TILE_PITCH * (Math.sqrt(3) / 2);
/** Expansion joint between tile courses. */
const JOINT = 0.012;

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

/**
 * Tiled shell over a steel contour (listed bottom to top). On the nose it is laid in courses, each with
 * its own circumference, because one hexagon grid cannot wrap an ogive without squashing.
 */
export function tiledShell(m: Materials, steel: readonly P2[], bottomV: number): Group {
  const g = new Group();
  const start = -TPS_HALF;
  const sweep = TPS_HALF * 2;
  const steps = 72;
  const face = offsetContour(steel, FACE);
  const back = offsetContour(steel, BACK);
  const stations = measure(face);
  const total = stations.at(-1)?.s ?? 0;
  const straight = (steel[0]?.[0] ?? 0) === (steel.at(-1)?.[0] ?? 0);

  if (straight) {
    g.add(mesh(patch(face, { start, sweep, steps }), m.hullTps));
  } else {
    // Each course is whole rows of tiles whose first and last points are trimmed flat at the joint.
    const trim = ROW / 3;
    let from = 0;
    let row = Math.ceil(bottomV / ROW);
    while (from < total) {
      const here = interpolate(stations, from).r;
      const rows = here > 2.8 ? 4 : here > 1.5 ? 3 : here > 0.6 ? 2 : 1;
      let to = from + rows * ROW - trim;
      if (to > total - ROW * 0.6) to = total;
      const count = Math.max(3, rows * 2);
      const a = from === 0 ? 0 : from + JOINT / 2;
      const b = to === total ? total : to - JOINT / 2;
      const course = Array.from({ length: count + 1 }, (_, i) => interpolate(stations, a + ((b - a) * i) / count));
      const v = row * ROW - trim - from;
      g.add(
        mesh(
          patch(course.map((p): P2 => [p.r, p.y]), {
            start,
            sweep,
            steps,
            normals: course.map((p) => p.n),
            v: course.map((p) => v + p.s),
            uRadius: (here + interpolate(stations, to).r) / 2,
          }),
          m.hullTps,
        ),
      );
      from = to;
      row += rows;
    }
    g.add(mesh(patch(offsetContour(steel, FACE - 0.012), { start, sweep, steps }), m.hullTps));
  }
  g.add(mesh(patch(back, { start, sweep, steps, inward: true }), m.ablator));

  // Trim: a tile-black strip along both sides and a closing face at each end.
  const profile: P2[] = [...offsetContour(steel, FACE - 0.004), ...offsetContour(steel, BACK).reverse()];
  const strip = degrees(0.45);
  g.add(
    mesh(revolve(profile, { start: start - strip, sweep: strip, segments: 1440 }), m.hullTps),
    mesh(revolve(profile, { start: start + sweep, sweep: strip, segments: 1440 }), m.hullTps),
  );
  const [b0, f0, b1, f1] = [back[0], face[0], back.at(-1), face.at(-1)];
  if (b0 && f0) g.add(mesh(patch([b0, f0], { start, sweep, steps }), m.hullTps));
  if (b1 && f1) g.add(mesh(patch([f1, b1], { start, sweep, steps }), m.hullTps));
  return g;
}
