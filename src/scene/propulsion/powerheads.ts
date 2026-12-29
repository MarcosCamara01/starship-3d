import { BufferGeometry, CircleGeometry, Group, TorusGeometry, Vector3, type Material, type Object3D } from "three";
import { RAPTOR } from "../../dimensions";
import { mesh, pipe, polar, rod, type P2 } from "../kit";
import type { Materials } from "../materials";
import {
  ballBearing,
  bladeRow,
  CAGE_RATIO,
  elementField,
  impeller,
  inducer,
  labyrinth,
  plain,
  shaftNut,
  stator,
  turbine,
} from "./elements";
import type { EngineMaterials } from "./engineMaterials";
import type { Foundry } from "./foundry";
import {
  ch4EndOuter,
  ch4InletPath,
  ch4PreburnerOuter,
  ch4PumpInner,
  ch4PumpOuter,
  LOX_INLET_PHI,
  loxInletPath,
  loxPreburnerOuter,
  loxPumpOuter,
  TVC_BRACKET,
  TVC_PHI,
} from "./profiles";
import { weld, boltRing, fillet, FULL, inSector, opening, shell, turned, type Openings } from "./shapes";

/** Section openings in degrees. Static internals are cut narrower than the casings, so the section steps back. */
export const CASING_CUT = opening(-64, 74);
/** Added to CASING_CUT when exploded: 176 degrees in all, so contents pass out of either half. */
export const HALF_STRIP = (38 * Math.PI) / 180;
export const INNER_CUT = opening(-48, 54);

export interface Spinner {
  object: Object3D;
  ratio: number;
}

/** Named parts in assembly order. The owner places them and decides how far each travels. */
export interface Powerhead<Name extends string> {
  parts: Record<Name, Group>;
  spinners: Spinner[];
}

export interface BuildContext {
  m: Materials;
  e: EngineMaterials;
  foundry: Foundry;
  openings: Openings;
  /** 1 parts the powerhead casings in the exploded view, 0 keeps each powerhead whole. */
  spread: number;
  /** Actuator brackets exist only on engines that gimbal. */
  steerable: boolean;
}

const group = (...children: Object3D[]) => {
  const g = new Group();
  g.add(...children);
  return g;
};

/** Mouth of a side pipe seen from inside a casing, bent to the casing wall. */
export function port(phi: number, at: number, y: number, radius: number, rim: Material, dark: Material): Group {
  const g = new Group();
  const project = (geometry: BufferGeometry, inset = 0) => {
    const pos = geometry.getAttribute("position");
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const dz = at - Math.sqrt(Math.max(1e-6, at * at - x * x));
      pos.setZ(i, z + dz + inset);
    }
    pos.needsUpdate = true;
    geometry.computeVertexNormals();
    return geometry;
  };
  const ringMesh = mesh(project(new TorusGeometry(radius, radius * 0.09, 8, 36)), rim);
  const hole = mesh(project(new CircleGeometry(radius, 36), 0.0008), dark);
  g.add(ringMesh, hole);
  g.position.copy(polar(phi, at, y));
  g.lookAt(0, y, 0);
  return g;
}

/** Inside of an open pipe. The casts are single-sided, so the triangles are turned inwards. */
function pipeBore(points: readonly Vector3[], radius: number, material: Material, segments = 48, radial = 24) {
  const inner = pipe(points, radius, material, segments, radial);
  const { index } = inner.geometry;
  if (index) {
    for (let i = 0; i < index.count; i += 3) {
      const b = index.getX(i + 1);
      index.setX(i + 1, index.getX(i + 2));
      index.setX(i + 2, b);
    }
    index.needsUpdate = true;
  }
  const normal = inner.geometry.getAttribute("normal");
  for (let i = 0; i < normal.count; i++) normal.setXYZ(i, -normal.getX(i), -normal.getY(i), -normal.getZ(i));
  normal.needsUpdate = true;
  return inner;
}

const elementRings = (from: number, to: number, pitch: number) =>
  Array.from({ length: Math.round((to - from) / pitch) + 1 }, (_, i): [number, number] => {
    const r = from + pitch * i;
    return [r, Math.round((Math.PI * 2 * r) / pitch)];
  });

export type LoxPart = "pump" | "rotor" | "core" | "preburner" | "stator" | "turbine";

/** Coaxial oxygen powerhead: inducer, impeller, oxygen-rich preburner around the shaft tunnel, turbine. */
export function loxPowerhead({ m, e, foundry: f, openings, spread, steerable }: BuildContext): Powerhead<LoxPart> {
  const halves = { reach: 0.8 * spread, back: 0.55 * spread, strip: HALF_STRIP };
  const pumpInner = fillet([
    [0, -0.2],
    [0.112, -0.2, 0.02],
    [0.122, -0.222, 0.02],
    [0.122, -0.285, 0.02],
    [0.1015, -0.302, 0.02],
    [0.1015, -0.392, 0.02],
    [0.113, -0.424, 0.02],
    [0.168, -0.43, 0.01],
    [0.172, -0.416, 0.008],
    [0.212, -0.416, 0.02],
    [0.219, -0.436, 0.015],
    [0.219, -0.5],
  ]);
  const pump = openings.add(
    CASING_CUT,
    (s) => {
      const g = group(
        shell(loxPumpOuter(), pumpInner, s, { skin: e.casing, wet: m.loxLine, cap: m.cutFace }),
        weld(0.262, -0.5005, e.ground, s),
      );
      if (inSector(LOX_INLET_PHI, s, 0.2)) {
        const path = loxInletPath();
        const end = path[4] ?? new Vector3();
        g.add(
          pipe(path, 0.062, e.casing, 48, 28),
          pipeBore(path, 0.05, e.shadowGap, 48, 24),
          port(LOX_INLET_PHI, 0.1215, -0.247, 0.046, m.loxLine, e.shadowGap),
        );
        const flange = shell([[0.082, -0.013], [0.082, -0.031]], [[0.05, -0.013], [0.05, -0.031]], FULL, plain(e.ground), 48);
        flange.position.set(end.x, 0, end.z);
        const bolts = boltRing(12, 0.073, 0.0048, -0.031, m.bolt, FULL, { up: -1 });
        bolts.position.copy(flange.position);
        g.add(flange, bolts);
      }
      return g;
    },
    halves,
  );

  const front = ballBearing({ y: -0.4955, bore: 0.0335, outside: 0.0618, width: 0.03 }, m.bearing, m.bearing, m.brass);
  const shaft: P2[] = [
    [0.036, -0.46],
    [0.036, -0.4795],
    [0.0335, -0.4795],
    [0.0335, -0.5115],
    [0.0375, -0.5115],
    [0.0375, -0.52],
    ...labyrinth(-0.524, -0.6, 0.0345, 0.0408, 7),
    [0.031, -0.604],
    [0.031, -0.788],
    [0.03, -0.789],
    [0.03, -0.898],
  ];
  const spin = f.cast(
    group(
      inducer({ top: -0.29, bottom: -0.384, hub: [0.03, 0.05], tip: 0.0985, blades: 3 }, e.ground),
      impeller({ top: -0.384, bottom: -0.468, hub: 0.05, eye: 0.0985, radius: 0.16, width: 0.023, bore: 0.02 }, e.ground),
      turned(shaft, FULL, plain(m.bearing), 0, 48),
      front.inner,
    ),
  );
  const frontOrbit = f.cast(front.orbit);
  const rotor = group(spin, frontOrbit, openings.add(INNER_CUT, (s) => front.outer(s)));

  const rear = ballBearing({ y: -0.805, bore: 0.0302, outside: 0.0525, width: 0.026 }, m.bearing, m.bearing, m.brass);
  const rearInner = f.cast(rear.inner);
  const rearOrbit = f.cast(rear.orbit);
  const coreOuter = fillet([
    [0.0625, -0.476],
    [0.2, -0.476],
    [0.202, -0.492, 0.006],
    [0.15, -0.515, 0.03],
    [0.095, -0.54, 0.03],
    [0.064, -0.578, 0.02],
    [0.064, -0.8199],
  ]);
  const coreInner: P2[] = [
    [0.0625, -0.476],
    [0.0625, -0.5118],
    [0.0418, -0.5118],
    [0.0418, -0.7905],
    [0.053, -0.7905],
    [0.053, -0.8199],
  ];
  const core = group(
    openings.add(INNER_CUT, (s) => {
      const vanes = bladeRow({ top: -0.432, bottom: -0.4765, root: 0.166, tip: 0.207, count: 23, camber: 0.3 }, m.loxLine, s);
      return group(
        shell(coreOuter, coreInner, s, { skin: e.ground, wet: m.titanium, cap: m.cutFaceMetal }, 80),
        vanes,
        shell([[0.187, -0.595], [0.187, -0.612]], [[0.0645, -0.595], [0.0645, -0.612]], s, { skin: m.copper, wet: m.copper, cap: m.cutFaceMetal }, 80),
        elementField(elementRings(0.078, 0.177, 0.0165), { top: -0.576, bottom: -0.6165, outer: 0.0056, inner: 0.0034 }, s, e.ground),
        rear.outer(s),
      );
    }),
    rearInner,
    rearOrbit,
  );

  const preburner = openings.add(
    CASING_CUT,
    (s) => {
      const inner = fillet([
        [0.219, -0.5001],
        [0.21, -0.53, 0.02],
        [0.2, -0.57, 0.02],
        [0.189, -0.592, 0.01],
        [0.189, -0.9849],
      ]);
      const g = group(
        shell(loxPreburnerOuter(), inner, s, { skin: e.casing, wet: e.hotWall, cap: m.cutFace }),
        weld(0.262, -0.9845, e.ground, s),
      );
      for (const phi of TVC_PHI) {
        if (!steerable || !inSector(phi, s)) continue;
        const { radius, y } = TVC_BRACKET;
        for (const side of [-1, 1]) {
          const offset = polar(phi + Math.PI / 2, side * 0.037);
          g.add(rod(polar(phi, 0.215, y - 0.03).add(offset), polar(phi, radius - 0.012, y).add(offset), 0.021, m.titanium, 24, 0.017));
        }
        g.add(rod(polar(phi, radius, y).add(polar(phi + Math.PI / 2, -0.058)), polar(phi, radius, y).add(polar(phi + Math.PI / 2, 0.058)), 0.011, m.bearing));
        g.add(rod(polar(phi, 0.214, y - 0.015), polar(phi, 0.238, y - 0.015), 0.062, e.casing, 32, 0.05));
      }
      return g;
    },
    halves,
  );

  const guide = openings.add(INNER_CUT, (s) =>
    stator(
      { top: -0.8245, bottom: -0.8495, root: 0.115, tip: 0.1835, bore: 0.034, outside: 0.188, count: 31, camber: -0.45 },
      s,
      { skin: e.blisk, wet: e.blisk, cap: m.cutFaceMetal },
      e.blisk,
    ),
  );
  const wheel = f.cast(
    group(
      turbine({ top: -0.858, bottom: -0.888, root: 0.119, tip: 0.1855, bore: 0.0302, hub: 0.046, count: 47 }, e.blisk, e.blisk),
      shaftNut(-0.907, 0.041, 0.016, 0.03, m.bearing),
      boltRing(10, 0.076, 0.0055, -0.8665, m.bearing),
    ),
  );
  return {
    parts: { pump, rotor, core, preburner, stator: guide, turbine: group(wheel) },
    spinners: [
      { object: spin, ratio: 1 },
      { object: wheel, ratio: 1 },
      { object: rearInner, ratio: 1 },
      { object: frontOrbit, ratio: CAGE_RATIO },
      { object: rearOrbit, ratio: CAGE_RATIO },
    ],
  };
}

export type Ch4Part =
  | "inlet"
  | "pump"
  | "firstStage"
  | "interstage"
  | "secondStage"
  | "core"
  | "preburner"
  | "stator"
  | "turbine"
  | "end";

const CH4_CASING_CUT = opening(-66, 84);
const CH4_INNER_CUT = opening(-44, 64);

/** Two-stage methane powerhead, built about its own axis. Same order as the LOX side, at a higher speed. */
export function ch4Powerhead({ m, e, foundry: f, openings, spread }: BuildContext, ratio: number): Powerhead<Ch4Part> {
  const halves = { reach: 1.2 * spread, back: 0.45 * spread };
  const pump = openings.add(
    CH4_CASING_CUT,
    (s) =>
      group(
        shell(ch4PumpOuter(), ch4PumpInner(), s, { skin: e.casing, wet: m.ch4Line, cap: m.cutFace }, 120),
        weld(0.148, -0.7655, e.ground, s),
        boltRing(14, 0.0865, 0.0036, -0.436, m.bolt, s, { up: -1 }),
      ),
    halves,
  );
  const feed = ch4InletPath().map((p) => p.setX(p.x - RAPTOR.ch4Pump.x));
  const lip = feed[feed.length - 1] ?? new Vector3();
  const lipFlange = group(
    shell([[0.086, -0.013], [0.086, -0.031]], [[0.056, -0.013], [0.056, -0.031]], FULL, plain(e.ground), 48),
    boltRing(12, 0.0775, 0.0048, -0.031, m.bolt, FULL, { up: -1 }),
  );
  lipFlange.position.set(lip.x, 0, lip.z);
  const inlet = f.cast(
    group(
      shell([[0.092, -0.402], [0.092, -0.4195]], [[0.066, -0.402], [0.066, -0.4195]], FULL, plain(e.ground), 56),
      pipe(feed, 0.066, e.casing, 48, 28),
      pipeBore(feed, 0.056, e.shadowGap, 48, 24),
      lipFlange,
    ),
  );

  const metal = e.titanium;
  const first = f.cast(
    group(
      inducer({ top: -0.465, bottom: -0.545, hub: [0.02, 0.034], tip: 0.066, blades: 3 }, metal),
      impeller({ top: -0.545, bottom: -0.603, hub: 0.034, eye: 0.066, radius: 0.101, width: 0.015, bore: 0.0225 }, metal),
    ),
  );
  const interstage = openings.add(CH4_INNER_CUT, (s) =>
    group(
      shell(fillet([[0.107, -0.607], [0.107, -0.622, 0.006], [0.072, -0.634]]), [[0.037, -0.607], [0.037, -0.634]], s, { skin: e.ground, wet: e.ground, cap: m.cutFaceMetal }, 64),
      shell([[0.1212, -0.65], [0.1212, -0.659]], [[0.068, -0.65], [0.068, -0.659]], s, { skin: e.ground, wet: e.ground, cap: m.cutFaceMetal }, 64),
      bladeRow({ top: -0.629, bottom: -0.6505, root: 0.084, tip: 0.104, count: 17, camber: -0.5 }, m.ch4Line, s),
    ),
  );

  const front = ballBearing({ y: -0.738, bore: 0.0245, outside: 0.0458, width: 0.022, balls: 10 }, m.bearing, m.bearing, m.brass);
  const shaft: P2[] = [
    [0.018, -0.5],
    [0.0215, -0.505],
    [0.0215, -0.606],
    [0.0275, -0.607],
    [0.0275, -0.655],
    [0.027, -0.727],
    [0.0245, -0.727],
    [0.0245, -0.7495],
    [0.0265, -0.7495],
    [0.0265, -0.754],
    ...labyrinth(-0.758, -0.812, 0.0235, 0.0298, 6),
    [0.0215, -0.815],
    [0.0215, -0.95],
    [0.0205, -0.951],
    [0.0205, -1.05],
    [0.019, -1.051],
    [0.019, -1.094],
  ];
  const second = f.cast(
    group(
      turned(shaft, FULL, plain(m.bearing), 0, 40),
      impeller({ top: -0.655, bottom: -0.7115, hub: 0.0335, eye: 0.066, radius: 0.101, width: 0.015, bore: 0.02 }, metal),
      front.inner,
    ),
  );
  const frontOrbit = f.cast(front.orbit);
  const secondStage = group(second, frontOrbit, openings.add(CH4_INNER_CUT, (s) => front.outer(s)));

  const coreOuter = fillet([
    [0.0464, -0.72],
    [0.118, -0.72],
    [0.118, -0.734, 0.006],
    [0.088, -0.754, 0.02],
    [0.047, -0.785, 0.02],
    [0.047, -0.9299],
  ]);
  const core = openings.add(CH4_INNER_CUT, (s) =>
    group(
      shell(coreOuter, [[0.0464, -0.72], [0.0464, -0.7498], [0.0308, -0.7498], [0.0308, -0.9299]], s, { skin: e.ground, wet: m.titanium, cap: m.cutFaceMetal }, 64),
      shell([[0.1095, -0.809], [0.1095, -0.821]], [[0.0474, -0.809], [0.0474, -0.821]], s, { skin: m.copper, wet: m.copper, cap: m.cutFaceMetal }, 64),
      elementField(elementRings(0.0565, 0.103, 0.0115), { top: -0.796, bottom: -0.8245, outer: 0.0039, inner: 0.0023, radial: 8 }, s, e.ground),
    ),
  );
  const preburner = openings.add(
    CH4_CASING_CUT,
    (s) => {
      const inner = fillet([[0.122, -0.7651], [0.119, -0.785, 0.01], [0.1105, -0.803, 0.01], [0.1105, -1.126]]);
      const g = group(
        shell(ch4PreburnerOuter(), inner, s, { skin: e.casing, wet: e.hotWall, cap: m.cutFace }, 80),
        weld(0.148, -1.1265, e.ground, s),
      );
      if (inSector(Math.PI * 1.5, s)) g.add(port(Math.PI * 1.5, 0.11, -1.05, 0.037, e.casing, e.shadowGap));
      return g;
    },
    halves,
  );
  const guide = openings.add(CH4_INNER_CUT, (s) =>
    stator(
      { top: -0.934, bottom: -0.953, root: 0.066, tip: 0.1065, bore: 0.0245, outside: 0.1097, count: 27, camber: -0.45 },
      s,
      { skin: e.blisk, wet: e.blisk, cap: m.cutFaceMetal },
      e.blisk,
    ),
  );
  const wheel = f.cast(
    group(
      turbine({ top: -0.96, bottom: -0.983, root: 0.069, tip: 0.108, bore: 0.0207, hub: 0.032, count: 41 }, e.blisk, e.blisk),
      shaftNut(-0.999, 0.029, 0.013, 0.0001, m.bearing),
    ),
  );
  const rear = ballBearing({ y: -1.072, bore: 0.0192, outside: 0.0442, width: 0.024, balls: 9 }, m.bearing, m.bearing, m.brass);
  const rearInner = f.cast(rear.inner);
  const rearOrbit = f.cast(rear.orbit);
  const endInner = fillet([
    [0.148, -1.1261],
    [0.1095, -1.1261],
    [0.066, -1.108, 0.02],
    [0.054, -1.058],
    [0.0447, -1.058],
    [0.0447, -1.0845],
    [0.034, -1.0845],
    [0.034, -1.118, 0.008],
    [0.09, -1.15, 0.02],
    [0.09, -1.205, 0.05],
    [0.034, -1.262, 0.03],
    [0, -1.264],
  ]);
  const end = group(
    openings.add(
      CH4_CASING_CUT,
      (s) =>
        group(
          shell(ch4EndOuter(), endInner, s, { skin: e.casing, wet: e.hotWall, cap: m.cutFace }, 80),
          rear.outer(s),
        ),
    ),
    rearInner,
    rearOrbit,
  );
  return {
    parts: {
      inlet: group(inlet),
      pump,
      firstStage: group(first),
      interstage,
      secondStage,
      core,
      preburner,
      stator: guide,
      turbine: group(wheel),
      end,
    },
    spinners: [
      { object: first, ratio },
      { object: second, ratio },
      { object: wheel, ratio },
      { object: rearInner, ratio },
      { object: frontOrbit, ratio: ratio * CAGE_RATIO },
      { object: rearOrbit, ratio: ratio * CAGE_RATIO },
    ],
  };
}

export function spinAll(spinners: readonly Spinner[], shaftAngle: number): void {
  for (const { object, ratio } of spinners) object.rotation.y = shaftAngle * ratio;
}
