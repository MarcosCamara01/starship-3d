import { BufferAttribute, BufferGeometry, Group, type Material } from "three";
import { mesh, TAU, type P2 } from "../kit";
import { elementField, plain } from "./elements";
import type { BuildContext } from "./powerheads";
import { CASING_CUT, HALF_STRIP, INNER_CUT } from "./powerheads";
import {
  bellAt,
  chamberJacketOuter,
  chamberWall,
  injectorOuter,
  INJECTOR_TOP,
  MANIFOLD_Y,
  NOZZLE_JOINT,
  nozzleOuter,
  nozzleSkin,
  nozzleWall,
  REGEN,
  RVAC_RING_Y,
  splitAt,
  type Bell,
} from "./profiles";
import { azimuths, weld, offset, opening, shell, type OpeningOptions, type Sector } from "./shapes";

/** The liner is cut narrower than its jacket, which leaves a band of milled channels in view. */
const LINER_CUT = opening(-40, 47);
const CHAMBER_HALVES = { reach: 0.8, back: 0.55, strip: HALF_STRIP };

/** Ribs between the milled coolant channels, standing on the cold side of a hot-gas wall. */
function ribs(wall: readonly P2[], count: number, sector: Sector, material: Material, duty = 0.5): Group {
  const g = new Group();
  const low = offset(wall, REGEN.skin * 0.8);
  const high = offset(wall, REGEN.skin + REGEN.channel - 0.0006);
  const position: number[] = [];
  const normal: number[] = [];
  const index: number[] = [];
  const pitch = TAU / count;
  const half = (pitch * duty) / 2;
  const push = (p: P2, phi: number, n: readonly [number, number, number]) => {
    const sin = Math.sin(phi);
    const cos = Math.cos(phi);
    position.push(p[0] * sin, p[1], p[0] * cos);
    // n is radial, axial, tangential
    normal.push(n[0] * sin + n[2] * cos, n[1], n[0] * cos - n[2] * sin);
  };
  for (const phi of azimuths(count, sector, half * 1.1, pitch / 2)) {
    for (let i = 0; i < wall.length - 1; i++) {
      const l0 = low[i]!;
      const l1 = low[i + 1]!;
      const h0 = high[i]!;
      const h1 = high[i + 1]!;
      const length = Math.hypot(h1[0] - h0[0], h1[1] - h0[1]) || 1;
      const n: [number, number, number] = [-(h1[1] - h0[1]) / length, (h1[0] - h0[0]) / length, 0];
      const faces: [P2, number, P2, number, P2, number, P2, number, [number, number, number]][] = [
        [h0, phi - half, h1, phi - half, h1, phi + half, h0, phi + half, n],
        [l0, phi - half, l1, phi - half, h1, phi - half, h0, phi - half, [0, 0, -1]],
        [h0, phi + half, h1, phi + half, l1, phi + half, l0, phi + half, [0, 0, 1]],
      ];
      for (const [a, pa, b, pb, c, pc, d, pd, face] of faces) {
        const k = position.length / 3;
        push(a, pa, face);
        push(b, pb, face);
        push(c, pc, face);
        push(d, pd, face);
        index.push(k, k + 1, k + 2, k, k + 2, k + 3);
      }
    }
  }
  if (!index.length) return g;
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(new Float32Array(position), 3));
  geometry.setAttribute("normal", new BufferAttribute(new Float32Array(normal), 3));
  geometry.setAttribute("uv", new BufferAttribute(new Float32Array((position.length / 3) * 2), 2));
  geometry.setIndex(index);
  g.add(mesh(geometry, material));
  return g;
}

/**
 * The hot-gas side of a liner, faintly fluted along the channels behind it. The flutes die out
 * towards the throat, where they would be finer than a pixel.
 */
const fluted = (wall: readonly P2[], count: number) => {
  const widest = Math.max(...wall.map(([r]) => r));
  return (phi: number) => {
    const wave = 0.0015 * (1 - Math.cos(phi * count));
    return wall.map(([r, y]): P2 => [r + wave * (r / widest) ** 2, y]);
  };
};

/** Band that closes the channels at the end of a liner. `at` is the index of the end point. */
function closeout(wall: readonly P2[], end: "top" | "bottom", height: number, sector: Sector, material: Material) {
  const cold = offset(wall, REGEN.skin + REGEN.channel - 0.0004);
  const [r, y] = end === "top" ? cold[0]! : cold[cold.length - 1]!;
  const inside = (end === "top" ? wall[0] : wall[wall.length - 1])![0] + REGEN.skin * 0.95;
  const top = end === "top" ? y - 0.0002 : y + height;
  const bottom = end === "top" ? y - height : y + 0.0002;
  return shell([[r, top], [r, bottom]], [[inside, top], [inside, bottom]], sector, plain(material), 128);
}

/** Injector body with its fuel manifold, top plate, faceplate and 271 coaxial elements. */
export function mainInjector({ m, e, openings }: BuildContext): Group {
  const g = new Group();
  g.add(
    openings.add(CASING_CUT, (s) => {
      const body = new Group();
      const inner: P2[] = [
        [0.192, INJECTOR_TOP],
        [0.192, -1.008],
        [0.212, -1.016],
        [0.212, -1.088],
        [0.192, -1.096],
        [0.192, -1.12],
      ];
      body.add(
        shell(injectorOuter(), inner, s, { skin: e.ground, wet: m.ch4Line, cap: m.cutFace }),
        weld(0.262, -1.1205, e.ground, s),
      );
      return body;
    }),
    openings.add(INNER_CUT, (s) => {
      const plates = new Group();
      const rings = Array.from({ length: 10 }, (_, i): [number, number] => [i * 0.0188, Math.max(1, i * 6)]);
      plates.add(
        shell([[0.1912, -0.987], [0.1912, -1.004]], [[0, -0.987], [0, -1.004]], s, { skin: e.blisk, wet: e.blisk, cap: m.cutFaceMetal }),
        shell([[0.1912, -1.101], [0.1912, -1.1185]], [[0, -1.101], [0, -1.1185]], s, { skin: m.copper, wet: e.hotWall, cap: m.copper }),
        elementField(rings, { top: -0.98, bottom: -1.1205, outer: 0.0062, inner: 0.004 }, s, e.ground),
        elementField(rings, { top: -1.089, bottom: -1.1212, outer: 0.0082, inner: 0.007 }, s, m.copper),
      );
      return plates;
    }),
  );
  return g;
}

interface WallParts {
  jacket: Group;
  liner: Group;
}

export function combustionChamber({ m, e, openings }: BuildContext, kind: Bell): WallParts {
  const wall = chamberWall(kind);
  const inner = offset(wall, REGEN.skin + REGEN.channel + 0.0004);
  inner[0] = [inner[0]![0], -1.1201];
  inner[inner.length - 1] = [inner[inner.length - 1]![0], NOZZLE_JOINT + 0.0001];
  return {
    jacket: openings.add(
      CASING_CUT,
      (s) => {
        const g = new Group();
        g.add(
          shell(chamberJacketOuter(), inner, s, { skin: e.jacket, wet: e.ground, cap: m.cutFace }),
          weld(0.236, NOZZLE_JOINT, e.ground, s),
        );
        return g;
      },
      CHAMBER_HALVES,
    ),
    liner: openings.add(LINER_CUT, (s) => {
      const g = new Group();
      const cold = offset(wall, REGEN.skin);
      g.add(
        shell(cold, fluted(wall, 50), s, { skin: e.channelFloor, wet: e.linerWall, cap: m.copper }, 400),
        ribs(wall, 100, s, m.copper),
        closeout(wall, "top", 0.012, s, m.copper),
        closeout(wall, "bottom", 0.01, s, m.copper),
      );
      return g;
    }),
  };
}

export function nozzle({ m, e, openings }: BuildContext, kind: Bell, halves: OpeningOptions): WallParts {
  const middle = MANIFOLD_Y[kind];
  const rib = kind === "vacuum" ? e.ground : m.copper;
  const lining = kind === "vacuum"
    ? { skin: m.castDark, wet: m.inconel, cap: e.ground }
    : { skin: e.channelFloor, wet: e.linerWall, cap: m.copper };
  const channels = kind === "vacuum" ? 84 : 100;
  const rim = nozzleWall(kind)[34]![1] + 0.016;
  const top = NOZZLE_JOINT - 0.0001;
  const upper = nozzleWall(kind, 14, top, middle);
  const lower = nozzleWall(kind, 22, middle, rim);
  const whole = [...upper, ...lower.slice(1)];
  const outer = nozzleOuter(kind, 40).filter(([, y]) => y > rim);
  const exit = bellAt(rim, kind);
  const jacketOuter: P2[] = [
    [0.236, top],
    [0.236, top - 0.018],
    ...outer.filter(([, y]) => y < top - 0.02),
    [bellAt(rim, kind) + 0.024, rim],
  ];
  const channelTop = REGEN.skin + REGEN.channel + 0.0004;
  const inner = nozzleSkin(kind, channelTop, 40, 0.036, top, rim);
  inner[0] = [inner[0]![0], top];
  inner[inner.length - 1] = [inner[inner.length - 1]![0], rim];
  const walls: [P2[], P2[], Material][] = [[jacketOuter, inner, e.jacket]];
  if (kind === "vacuum") {
    const [outerTop, outerEnd] = splitAt(jacketOuter, RVAC_RING_Y[0]);
    const [innerTop, innerEnd] = splitAt(inner, RVAC_RING_Y[0]);
    walls.splice(0, 1, [outerTop, innerTop, e.jacket], [outerEnd, innerEnd, e.extension]);
  }
  return {
    jacket: openings.add(
      CASING_CUT,
      (s) => {
        const g = new Group();
        for (const [outside, inside, skin] of walls) g.add(shell(outside, inside, s, { skin, wet: e.ground, cap: m.cutFace }, 160));
        g.add(
          shell(
            [[exit + 0.0242, rim - 0.0005], [exit + 0.0275, rim - 0.004], [exit + 0.0275, rim - 0.013], [exit + 0.024, rim - 0.016]],
            [[exit - 0.0005, rim - 0.0005], [exit + 0.003, rim - 0.016]],
            s,
            { skin: e.ground, wet: e.ground, cap: m.cutFace },
            160,
          ),
        );
        return g;
      },
      { ...halves, strip: HALF_STRIP },
    ),
    liner: openings.add(LINER_CUT, (s) => {
      const g = new Group();
      g.add(
        shell(offset(whole, REGEN.skin), fluted(whole, channels), s, lining, channels * 6),
        ribs(upper, channels, s, rib),
        ribs(lower, channels * 2, s, rib),
        closeout(whole, "top", 0.01, s, rib),
        closeout(whole, "bottom", 0.012, s, rib),
      );
      return g;
    }),
  };
}
