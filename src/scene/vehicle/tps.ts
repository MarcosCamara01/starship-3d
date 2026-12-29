import { Group, Mesh, type BufferGeometry } from "three";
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
/** Joint between tile courses: flush dark groove flanked by a shallow tile chamfer. */
const JOINT = 0.012;
const BEVEL = 0.006;
const DEPTH = 0.003;
const BEVEL_COS = Math.cos(degrees(28));
const BEVEL_SIN = Math.sin(degrees(28));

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
  const nr = mix(a.n[0], b.n[0]);
  const ny = mix(a.n[1], b.n[1]);
  const l = Math.hypot(nr, ny) || 1;
  return { s, r: mix(a.r, b.r), y: mix(a.y, b.y), n: [nr / l, ny / l] };
}

function inset(p: Station, depth: number): P2 {
  return [Math.max(0, p.r - p.n[0] * depth), p.y - p.n[1] * depth];
}

function bevelNormal([nr, ny]: P2, sign: 1 | -1): P2 {
  // Contour tangent pointing upward is [-ny, nr]. Tilt the normal toward the seam.
  return [nr * BEVEL_COS - ny * BEVEL_SIN * sign, ny * BEVEL_COS + nr * BEVEL_SIN * sign];
}

/** Rewrites the UVs of a `patch` around the axis: each ring keeps its distance to the tip, `reach`. */
function layInPlan(tiles: BufferGeometry, reach: readonly number[]): void {
  const position = tiles.getAttribute("position");
  const uv = tiles.getAttribute("uv");
  const perRing = position.count / reach.length;
  for (let i = 0; i < position.count; i++) {
    const [x, z] = [position.getX(i), position.getZ(i)];
    const k = (reach[Math.floor(i / perRing)] ?? 0) / (Math.hypot(x, z) || 1);
    uv.setXY(i, x * k, z * k);
  }
}

/** The part of a contour above height `y`. */
function startingAt(contour: readonly P2[], y: number): P2[] {
  const i = contour.findIndex((p) => p[1] > y);
  const a = contour[i - 1];
  const b = contour[i];
  if (!a || !b) return [...contour];
  return [[a[0] + ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]), y], ...contour.slice(i)];
}

/**
 * How a tiled surface finishes at an azimuth. "lap" runs a strip on past it to cover the joint with the
 * steel, "flush" stops there, and "cut" stops at the section plane and shows a section face.
 */
type TileEnd = "lap" | "flush" | "cut";
/** Azimuth range of a tiled surface. */
export interface TileArc {
  start: number;
  sweep: number;
  /** First and last azimuth. Default: "lap" on both. */
  ends?: readonly [TileEnd, TileEnd];
}
const WINDWARD: TileArc = { start: -TPS_HALF, sweep: TPS_HALF * 2 };
/** What the windward shell leaves open. */
export const LEEWARD: TileArc = { start: TPS_HALF, sweep: Math.PI * 2 - TPS_HALF * 2 };

/**
 * Tiled shell over a steel contour (listed bottom to top). On the nose it is laid in courses, each with
 * its own circumference, because one hexagon grid cannot wrap an ogive without squashing. Courses that
 * begin below `lowest` are left out; the rest keep their places, so shells with different arcs line up.
 */
export function tiledShell(m: Materials, whole: readonly P2[], bottomV: number, { start, sweep, ends = ["lap", "lap"] }: TileArc = WINDWARD, lowest = -Infinity): Group {
  const g = new Group();
  const steps = Math.ceil((sweep / WINDWARD.sweep) * 72);
  const stations = measure(offsetContour(whole, FACE));
  const total = stations.at(-1)?.s ?? 0;
  const straight = (whole[0]?.[0] ?? 0) === (whole.at(-1)?.[0] ?? 0);
  let steel = whole;

  if (straight) {
    g.add(mesh(patch(offsetContour(steel, FACE), { start, sweep, steps }), m.hullTps));
  } else {
    // Each course is whole rows of tiles whose first and last points are trimmed flat at the joint.
    const trim = ROW / 3;
    let from = 0;
    let row = Math.ceil(bottomV / ROW);
    while (from < total) {
      const { r: here, y: foot } = interpolate(stations, from);
      const first = from === 0;
      const endArc = (n: number) => (first ? (row + n - 1) * ROW + trim - bottomV : from + n * ROW - trim);
      const limit = first ? 0.12 : 0.16;
      let rows = here > 1.25 ? 4 : 2;
      if (here > 1.25) {
        while (endArc(rows + 1) < total - ROW * 1.1 && 1 - interpolate(stations, endArc(rows + 1)).r / here <= limit) {
          rows++;
        }
      }
      let to = here < 0.5 ? total : endArc(rows);
      if (to > total - ROW * 0.7) to = total;

      const trimBottom = !first;
      const trimTop = to < total;
      const a = trimBottom ? from + JOINT / 2 : 0;
      const b = trimTop ? to - JOINT / 2 : total;
      const left = foot < lowest;
      if (left) {
        steel = startingAt(whole, interpolate(stations, Math.min(total, to + JOINT / 2)).y);
      } else {
        const aFlat = trimBottom ? a + BEVEL : a;
        const bFlat = trimTop ? b - BEVEL : b;
        const count = Math.max(3, rows * 2);
        const course = Array.from({ length: count + 1 }, (_, i) =>
          interpolate(stations, aFlat + ((bFlat - aFlat) * i) / count),
        );
        const v = first ? bottomV : row * ROW - trim - from;
        const uRadius = first ? here : to === total ? here * 0.65 : (here + interpolate(stations, to).r) / 2;

        if (trimBottom) {
          const p0 = interpolate(stations, a);
          const p1 = course[0]!;
          g.add(
            mesh(
              patch([inset(p0, DEPTH), [p1.r, p1.y]], {
                start,
                sweep,
                steps,
                normals: [bevelNormal(p0.n, -1), bevelNormal(p1.n, -1)],
                v: [v + a, v + aFlat],
                uRadius,
              }),
              m.hullTps,
            ),
          );
        }

        const tiles = patch(course.map((p): P2 => [p.r, p.y]), {
          start,
          sweep,
          steps,
          normals: course.map((p) => p.n),
          v: course.map((p) => v + p.s),
          uRadius,
        });
        // The blunt tip is nearly flat. Its tiles are laid out in plan, or they would close up into a star.
        if (to === total && here < 0.6) layInPlan(tiles, course.map((p) => total - p.s));
        g.add(mesh(tiles, m.hullTps));

        if (trimTop) {
          const p0 = course.at(-1)!;
          const p1 = interpolate(stations, b);
          const j1 = interpolate(stations, to + JOINT / 2);
          g.add(
            mesh(
              patch([[p0.r, p0.y], inset(p1, DEPTH)], {
                start,
                sweep,
                steps,
                normals: [bevelNormal(p0.n, 1), bevelNormal(p1.n, 1)],
                v: [v + bFlat, v + b],
                uRadius,
              }),
              m.hullTps,
            ),
            // Flush dark joint between courses: UV (0, ROW) lands on the matte #020202 tile gap channel.
            mesh(
              patch([inset(p1, DEPTH), inset(j1, DEPTH)], {
                start,
                sweep,
                steps,
                normals: [p1.n, j1.n],
                v: [ROW, ROW],
                uRadius: 0,
              }),
              m.hullTps,
            ),
          );
        }
      }
      from = to;
      row += rows;
    }
  }
  const face = offsetContour(steel, FACE);
  const back = offsetContour(steel, BACK);
  g.add(mesh(patch(back, { start, sweep, steps, inward: true }), m.ablator));

  // Trim: a tile-black strip along both sides and a closing face at each end.
  const profile: P2[] = [...offsetContour(steel, FACE - 0.004), ...offsetContour(steel, BACK).reverse()];
  const strip = degrees(0.45);
  const edges = [[ends[0], start, -1], [ends[1], start + sweep, 1]] as const;
  for (const [end, at, out] of edges) {
    const outside = end === "lap" ? out > 0 : out < 0;
    const edge = revolve(profile, { start: outside ? at : at - strip, sweep: strip, segments: 1440 });
    g.add(end === "cut" ? new Mesh(edge, [m.hullTps, m.cutFace]) : mesh(edge, m.hullTps));
  }
  const [b0, f0, b1, f1] = [back[0], steel !== whole ? offsetContour(steel, FACE - DEPTH)[0] : face[0], back.at(-1), face.at(-1)];
  if (b0 && f0) g.add(mesh(patch([b0, f0], { start, sweep, steps }), m.hullTps));
  if (b1 && f1) g.add(mesh(patch([f1, b1], { start, sweep, steps }), m.hullTps));
  return g;
}
