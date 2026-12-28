import { BufferGeometry, Float32BufferAttribute, Path, Vector2 } from "three";
import { RADIUS } from "../../dimensions";
import { polar } from "../kit";

/** Strokes in a box 57 wide and 100 high, y down, after the stencil on the flight vehicles. */
const GLYPHS: Record<string, string> = {
  B: "M0 0 H28 Q50 0 50 25 Q50 47 28 47 H0 M28 47 Q55 47 55 74 Q55 100 28 100 H0 V0",
  S: "M53 27 Q52 0 28 0 Q3 0 3 25 Q3 44 28 49 Q55 54 55 75 Q55 100 28 100 Q3 100 1 73",
  "2": "M2 28 Q2 0 28 0 Q54 0 54 28 Q54 42 44 54 L4 100 H57",
  "3": "M2 27 Q4 0 28 0 Q53 0 53 25 Q53 47 26 47 M26 47 Q55 47 55 74 Q55 100 28 100 Q2 100 1 73",
  "4": "M40 100 V0 L0 72 H57",
};
const ADVANCE = 78;
const HALF_STROKE = 8;
/** Strokes that turn more sharply than this are cut and lapped, which squares the corner. */
const CORNER = Math.cos((40 * Math.PI) / 180);

function strokes(glyph: string): Vector2[][] {
  const paths: Path[] = [];
  let [x, y] = [0, 0];
  for (const [, command, args = ""] of (GLYPHS[glyph] ?? "").matchAll(/([MHVLQ])([^MHVLQ]*)/g)) {
    const n = args.trim().split(/\s+/).map(Number);
    const path = paths.at(-1);
    const [a = 0, b = 0, c = 0, d = 0] = n;
    if (command === "M") {
      [x, y] = [a, b];
      paths.push(new Path().moveTo(x, y));
    } else if (command === "Q") {
      [x, y] = [c, d];
      path?.quadraticCurveTo(a, b, x, y);
    } else {
      [x, y] = command === "H" ? [a, y] : command === "V" ? [x, a] : [a, b];
      path?.lineTo(x, y);
    }
  }
  return paths.map((path) => path.getPoints(10));
}

/** A number painted on the hull, centred on azimuth `phi`, with its lower edge at `bottom`. */
export function hullMark(text: string, phi: number, bottom: number, height: number): BufferGeometry {
  const scale = height / 100;
  const left = -(text.length * ADVANCE - (ADVANCE - 57)) / 2;
  const position: number[] = [];
  const normal: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  const put = (p: Vector2) => {
    const at = phi + (p.x * scale) / RADIUS;
    const v = polar(at, RADIUS + 0.008, bottom + (100 - p.y) * scale);
    position.push(v.x, v.y, v.z);
    normal.push(Math.sin(at), 0, Math.cos(at));
    uv.push(p.x * scale, -p.y * scale);
  };
  const ribbon = (points: readonly Vector2[], startLap: number, endLap: number) => {
    const base = position.length / 3;
    points.forEach((p, i) => {
      const before = points[i - 1] ?? p;
      const after = points[i + 1] ?? p;
      const along = after.clone().sub(before).normalize();
      const lap = i === 0 ? -startLap : i === points.length - 1 ? endLap : 0;
      const across = new Vector2(-along.y, along.x).multiplyScalar(HALF_STROKE);
      const centre = p.clone().addScaledVector(along, lap);
      put(centre.clone().add(across));
      put(centre.sub(across));
      if (i === 0) return;
      const k = base + i * 2;
      index.push(k - 2, k, k - 1, k - 1, k, k + 1);
    });
  };
  [...text].forEach((glyph, i) => {
    for (const line of strokes(glyph)) {
      const points = line.map((p) => new Vector2(p.x + left + i * ADVANCE, p.y)).filter((p, j, all) => j === 0 || p.distanceTo(all[j - 1] ?? p) > 1e-3);
      let from = 0;
      let startLap = 0;
      for (let j = 1; j < points.length; j++) {
        const [a, b, c] = [points[j - 1], points[j], points[j + 1]];
        if (!a || !b) continue;
        const turn = c ? b.clone().sub(a).normalize().dot(c.clone().sub(b).normalize()) : 1;
        if (c && turn >= CORNER) continue;
        // A full lap fills a square corner. In a tighter one it would stick out on the far side.
        const lap = c ? HALF_STROKE * (turn > -0.2 ? 1 : 0.3) : 0;
        ribbon(points.slice(from, j + 1), startLap, lap);
        from = j;
        startLap = lap;
      }
    }
  });
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute(position, 3));
  g.setAttribute("normal", new Float32BufferAttribute(normal, 3));
  g.setAttribute("uv", new Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  return g;
}
