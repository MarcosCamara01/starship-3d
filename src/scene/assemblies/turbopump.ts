import { BoxGeometry, Group, Vector3, type Object3D } from "three";
import type { Assembly } from "../../types";
import { clamp01, domeContour, merge, mesh, polar, stage, TAU, type P2 } from "../kit";
import type { Materials } from "../materials";
import { Callouts } from "../propulsion/callouts";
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
} from "../propulsion/elements";
import { engineMaterials } from "../propulsion/engineMaterials";
import { Foundry } from "../propulsion/foundry";
import { HotGas } from "../propulsion/hotGas";
import { port, spinAll, type Spinner } from "../propulsion/powerheads";
import {
  azimuths,
  boltRing,
  fillet,
  FULL,
  inSector,
  opening,
  Openings,
  shell,
  Travel,
  turned,
  type Sector,
} from "../propulsion/shapes";

/**
 * A liquid-oxygen turbopump on its own. Built along y with the inlet at the top, then laid down so the
 * inlet faces +x. After that turn local azimuth -90 degrees is up and 0 still faces +z.
 */
const DEG = Math.PI / 180;
const CASE_CUT = opening(-112, 38);
const CORE_CUT = opening(-96, 14);
/** Wedges lift up and slightly forward, clear of the row of parts below them. */
const LIFT = { reach: 0.62, slide: 0.12, along: -55 * DEG };

const SCROLL = { y: 0.2215, exit: 180 * DEG, bore: 0.25, wall: 0.016, min: 0.022, max: 0.06 } as const;
/** Turn over which the full scroll closes down to its tongue, under the root of the discharge pipe. */
const TONGUE = 16 * DEG;
const scrollRadius = (phi: number) => {
  const past = (((phi - SCROLL.exit) % TAU) + TAU) % TAU;
  const turn = past < TONGUE ? 1 - stage(past, 0, TONGUE) : (past - TONGUE) / (TAU - TONGUE);
  return SCROLL.min + (SCROLL.max - SCROLL.min) * turn;
};
const arc = (r: number, y: number, radius: number, from: number, to: number, steps: number): P2[] =>
  Array.from({ length: steps + 1 }, (_, i): P2 => {
    const a = (from + ((to - from) * i) / steps) * DEG;
    return [r + radius * Math.cos(a), y + radius * Math.sin(a)];
  });

const group = (...children: Object3D[]) => {
  const g = new Group();
  g.add(...children);
  return g;
};

export function createTurbopump(m: Materials): Assembly {
  const e = engineMaterials(m);
  const f = new Foundry(e.casing.roughnessMap, [e.hotWall]);
  const openings = new Openings(f);
  const travel = new Travel();
  const spinners: Spinner[] = [];
  const root = new Group();
  const axis = new Group();
  axis.rotation.z = -Math.PI / 2;
  root.add(axis);

  const cold = { skin: e.casing, wet: m.loxLine, cap: m.cutFace };
  const warm = { skin: e.casing, wet: e.hotWall, cap: m.cutFace };
  const inside = { skin: e.ground, wet: e.titanium, cap: m.cutFaceMetal };
  const nozzleLook = { skin: e.blisk, wet: e.blisk, cap: m.cutFaceMetal };

  const place = <T extends Object3D>(object: T, along: number): T => {
    axis.add(object);
    return travel.add(object, new Vector3(0, along, 0));
  };
  const rotor = (part: Object3D, along: number, ratio = 1): Group => {
    const spin = f.cast(part);
    spinners.push({ object: spin, ratio });
    return place(group(spin), along);
  };

  /* ---------- Pump end ---------- */

  const inlet = place(
    openings.add(
      CASE_CUT,
      (s) =>
        group(
          shell(
            fillet([[0.166, 0.5], [0.166, 0.476], [0.13, 0.468, 0.014], [0.124, 0.39, 0.05], [0.136, 0.356, 0.02], [0.18, 0.35], [0.18, 0.331]]),
            fillet([[0.114, 0.5], [0.1055, 0.462, 0.06], [0.1055, 0.331]]),
            s,
            cold,
          ),
          boltRing(16, 0.149, 0.0082, 0.476, m.bolt, s, { up: -1 }),
          boltRing(24, 0.166, 0.006, 0.35, m.bolt, s),
        ),
      LIFT,
    ),
    0.77,
  );

  const shroudGap: P2[] = Array.from({ length: 13 }, (_, i) => {
    const a = ((i / 12) * Math.PI) / 2;
    return [0.1145 + 0.0805 * (1 - Math.cos(a)), 0.306 - 0.059 * Math.sin(a)];
  });
  const voluteFront = fillet([[0.18, 0.33], [0.18, 0.312], [0.152, 0.307, 0.01], [0.158, 0.297, 0.02]]);
  const volute = place(
    openings.add(
      CASE_CUT,
      (s) => {
        const g = group(
          shell(
            (phi) => {
              const t = scrollRadius(phi);
              return [
                ...voluteFront,
                ...arc(SCROLL.bore + t, SCROLL.y, t + SCROLL.wall, 116, -98, 22),
                [0.262, 0.142],
                [0.29, 0.138],
                [0.29, 0.12],
              ];
            },
            (phi) => {
              const t = scrollRadius(phi);
              return [
                [0.1145, 0.33],
                ...shroudGap,
                [0.247, 0.247],
                ...arc(SCROLL.bore + t, SCROLL.y, t, 140, -140, 20),
                [0.247, 0.1965],
                [0.247, 0.12],
              ];
            },
            s,
            cold,
            180,
          ),
          boltRing(24, 0.166, 0.006, 0.312, m.bolt, s, { up: -1 }),
          boltRing(32, 0.278, 0.0062, 0.138, m.bolt, s),
        );
        if (inSector(SCROLL.exit, s)) g.add(discharge(m, cold));
        return g;
      },
      LIFT,
    ),
    0.67,
  );

  const inducerPart = rotor(
    group(
      inducer({ top: 0.42, bottom: 0.3025, hub: [0.03, 0.05], tip: 0.1025, blades: 3, wrap: 5, thickness: 0.0042 }, e.ground),
    ),
    0.29,
  );
  // The front shroud has a window, so the backswept passages stay in view as it turns.
  const window: Sector = { start: 62 * DEG, sweep: TAU - 124 * DEG };
  const impellerPart = rotor(
    group(
      impeller(
        {
          top: 0.3,
          bottom: 0.2,
          hub: 0.05,
          eye: 0.102,
          radius: 0.19,
          width: 0.026,
          bore: 0.0265,
          blades: 7,
          sweepback: 1.7,
          thickness: 0.0045,
          shroud: window,
          shroudLook: { skin: e.ground, wet: e.ground, cap: m.cutFace },
        },
        e.ground,
      ),
      shell(labyrinth(0.3134, 0.3015, 0.1092, 0.1128, 3), [[0.107, 0.3134], [0.107, 0.3015]], window, plain(m.bearing), 72),
    ),
    0.231,
  );

  const diffuser = place(
    openings.add(CORE_CUT, (s) =>
      group(
        shell([[0.2455, 0.1995], [0.2455, 0.1865]], [[0.1945, 0.1995], [0.1945, 0.1865]], s, { skin: e.titanium, wet: e.titanium, cap: m.cutFaceMetal }, 120),
        diffuserVanes(s, m),
      ),
    ),
    0.133,
  );

  /* ---------- Shaft, bearings, seals ---------- */

  const makeBearing = (y: number, bore: number, outside: number, width: number, balls: number, along: number) => {
    const b = ballBearing({ y, bore, outside, width, balls }, m.bearing, m.bearing, m.brass);
    const inner = f.cast(b.inner);
    const orbit = f.cast(b.orbit);
    spinners.push({ object: inner, ratio: 1 }, { object: orbit, ratio: CAGE_RATIO });
    return place(group(inner, orbit, openings.add(CORE_CUT, (s) => b.outer(s))), along);
  };
  const frontBearing = makeBearing(0.1655, 0.0365, 0.0758, 0.035, 12, 0.088);
  const rearBearing = makeBearing(-0.15, 0.034, 0.07, 0.034, 12, -1);

  const core = place(
    openings.add(CORE_CUT, (s) =>
      group(
        shell(
          fillet([
            [0.0765, 0.1855],
            [0.2455, 0.1855],
            [0.2455, 0.119],
            [0.29, 0.119],
            [0.29, 0.1015],
            [0.226, 0.1015],
            [0.226, 0.156, 0.015],
            [0.118, 0.162, 0.03],
            [0.0985, 0.1, 0.06],
            [0.0985, -0.18, 0.008],
            [0.086, -0.19],
            [0.0708, -0.19],
          ]),
          [
            [0.0765, 0.1855],
            [0.0765, 0.1465],
            [0.0458, 0.1465],
            [0.0458, 0.005],
            [0.062, -0.005],
            [0.062, -0.085],
            [0.0458, -0.095],
            [0.0458, -0.1315],
            [0.0708, -0.1315],
            [0.0708, -0.19],
          ],
          s,
          inside,
        ),
        ...supportRibs(s, e.ground),
      ),
    ),
    0,
  );

  const shaft = rotor(
    group(
      turned(
        [
          [0.02, 0.408],
          [0.026, 0.402],
          [0.026, 0.1845],
          [0.0362, 0.1843],
          [0.0362, 0.1465],
          [0.0425, 0.1465],
          [0.0425, 0.138],
          ...labyrinth(0.132, 0.012, 0.0365, 0.0445, 10),
          [0.034, 0.004],
          [0.034, -0.088],
          ...labyrinth(-0.094, -0.128, 0.0355, 0.0445, 3),
          [0.0338, -0.1315],
          [0.0338, -0.21],
          [0.03, -0.212],
          [0.03, -0.378],
          [0.024, -0.38],
          [0.024, -0.425],
          [0.02, -0.43],
        ],
        FULL,
        plain(m.bearing),
        0,
        64,
      ),
      splines(0.03, -0.262, -0.372, e.ground),
      splines(0.026, 0.38, 0.215, e.ground),
    ),
    -0.65,
  );
  const lockNut = rotor(shaftNut(-0.186, 0.05, 0.018, 0.0001, m.brass), -1.035);

  /* ---------- Turbine end ---------- */

  const housing = place(
    openings.add(
      CASE_CUT,
      (s) => {
        const g = group(
          shell(
            fillet([
              [0.29, 0.1005],
              [0.29, 0.082],
              [0.24, 0.077, 0.015],
              [0.15, 0.052, 0.05],
              [0.14, 0.01, 0.03],
              [0.2, -0.035, 0.03],
              [0.262, -0.075, 0.05],
              [0.262, -0.195, 0.05],
              [0.216, -0.236, 0.012],
              [0.255, -0.241],
              [0.255, -0.26],
            ]),
            fillet([
              [0.224, 0.1005],
              [0.218, 0.074, 0.02],
              [0.112, 0.036, 0.03],
              [0.1, 0.02],
              [0.1, -0.012],
              [0.16, -0.035, 0.05],
              [0.24, -0.08, 0.05],
              [0.24, -0.19, 0.05],
              [0.1925, -0.232, 0.012],
              [0.1925, -0.26],
            ]),
            s,
            warm,
          ),
          boltRing(32, 0.278, 0.0062, 0.082, m.bolt, s, { up: -1 }),
          boltRing(30, 0.2445, 0.0058, -0.241, m.bolt, s),
        );
        if (inSector(EXHAUST_PHI, s)) g.add(exhaust(m, warm), port(EXHAUST_PHI, 0.239, EXHAUST_Y, 0.058, e.ground, e.shadowGap));
        return g;
      },
      LIFT,
    ),
    -1.32,
  );

  const wheel = (top: number, along: number) =>
    rotor(
      group(
        turbine({ top, bottom: top - 0.03, root: 0.13, tip: 0.1885, bore: 0.0305, hub: 0.05, count: 53, camber: 0.42 }, e.blisk, e.blisk),
        boltRing(12, 0.088, 0.006, top - 0.0088, m.bearing),
      ),
      along,
    );
  const guide = (top: number, bore: number, along: number) =>
    place(
      openings.add(CORE_CUT, (s) =>
        stator({ top, bottom: top - 0.027, root: 0.13, tip: 0.182, bore, outside: 0.192, count: 37, camber: -0.45 }, s, nozzleLook, e.blisk),
      ),
      along,
    );
  const secondWheel = wheel(-0.272, -1.38);
  const secondStator = guide(-0.3085, 0.062, -1.45);
  const firstWheel = wheel(-0.342, -1.52);
  const endNut = rotor(shaftNut(-0.396, 0.044, 0.022, 0.0275, m.brass), -1.57);
  const firstStator = guide(-0.3785, 0.064, -1.67);

  const turbineCase = place(
    openings.add(
      CASE_CUT,
      (s) =>
        group(
          shell(
            fillet([[0.255, -0.261], [0.255, -0.279], [0.224, -0.284, 0.008], [0.224, -0.4, 0.008], [0.255, -0.405], [0.255, -0.423]]),
            [[0.1925, -0.261], [0.1925, -0.423]],
            s,
            warm,
          ),
          boltRing(30, 0.2445, 0.0058, -0.279, m.bolt, s, { up: -1 }),
          boltRing(30, 0.2445, 0.0058, -0.405, m.bolt, s),
        ),
      LIFT,
    ),
    -1.87,
  );

  const plate = { top: -0.572, bottom: -0.594 };
  const dome = place(
    group(
      openings.add(
        CASE_CUT,
        (s) => {
          const outer = domeContour(0.224, -0.6, -0.125, 18).filter(([r]) => r > 0.052);
          const inner = domeContour(0.2, -0.6, -0.106, 18);
          return group(
            shell(
              [
                ...fillet([[0.255, -0.424], [0.255, -0.442], [0.224, -0.449, 0.01], [0.224, -0.59]]),
                ...outer,
                [0.05, -0.735],
                [0.074, -0.738],
                [0.074, -0.754],
                [0, -0.754],
              ],
              [[0.1925, -0.424], [0.1925, -0.594], ...inner],
              s,
              warm,
            ),
            boltRing(30, 0.2445, 0.0058, -0.442, m.bolt, s, { up: -1 }),
            boltRing(10, 0.063, 0.0052, -0.738, m.bolt, s),
          );
        },
        LIFT,
      ),
      openings.add(
        CORE_CUT,
        (s) => {
          const rings = Array.from({ length: 10 }, (_, i): [number, number] => [i * 0.0188, Math.max(1, i * 6)]);
          return group(
            shell([[0.192, plate.top], [0.192, plate.bottom]], [[0, plate.top], [0, plate.bottom]], s, { skin: m.copper, wet: m.copper, cap: m.cutFaceMetal }, 96),
            elementField(rings, { top: -0.566, bottom: -0.618, outer: 0.0062, inner: 0.0042 }, s, e.ground),
          );
        },
      ),
    ),
    -1.96,
  );

  const gas = new HotGas(
    [{ profile: [[0, -0.412], [0.186, -0.412], [0.186, -0.564], [0, -0.564]], heat: 0.8 }],
    { from: -9, to: -10 },
  );
  axis.add(gas.group);

  const on = (r: number, degrees: number, y: number) => polar(degrees * DEG, r, y);
  const callouts = new Callouts()
    .add("LOX Inlet", inlet, on(0.166, 60, 0.488))
    .add("Helical Inducer", inducerPart, on(0.05, -40, 0.34), "open")
    .add("Shrouded Impeller", impellerPart, on(0.17, -50, 0.245), "open")
    .add("Vaned Diffuser", diffuser, on(0.22, 60, 0.21), "open")
    .add("Volute", volute, on(0.35, 48, 0.251))
    .add("LOX Discharge", volute, new Vector3(-0.36, 0.2215, -0.22), "closed")
    .add("Bearing Housing", core, on(0.29, -30, 0.11), "closed")
    .add("Ball Bearing", frontBearing, on(0.073, 14, 0.152), "open")
    .add("Labyrinth Seal", shaft, on(0.044, -45, 0.07), "open")
    .add("Rear Bearing", rearBearing, on(0.056, -45, -0.133), "open")
    .add("Exhaust Collector", housing, on(0.262, 43, -0.14))
    .add("Turbine Case", turbineCase, on(0.224, 10, -0.34), "closed")
    .add("Turbine Rotor", firstWheel, on(0.186, -30, -0.356), "open")
    .add("Stator Nozzle Ring", firstStator, on(0.192, 22, -0.38), "open")
    .add("Preburner Dome", dome, on(0.224, 60, -0.52));
  return {
    root,
    labels: callouts.labels,
    focus: {
      turbopump: [
        inlet, volute, inducerPart, impellerPart, diffuser, frontBearing, rearBearing, core, shaft, lockNut,
        housing, secondWheel, secondStator, firstWheel, endNut, firstStator, turbineCase, dome,
      ],
    },
    view: { azimuth: 24, elevation: 16 },
    update(frame) {
      travel.update(frame.explode);
      openings.update(frame.cut, frame.explode);
      spinAll(spinners, frame.shaftAngle);
      const lit = frame.power * clamp01(1 - frame.explode * 2.4);
      f.heat.value = frame.power * 0.16;
      gas.update(lit, frame.time);
      callouts.update(frame.cut, frame.explode);
    },
  };
}

/** Axis along local y at the origin, turned to leave the scroll tangentially, which is straight up once laid down. */
function discharge(m: Materials, look: { skin: Materials["bolt"]; wet: Materials["bolt"]; cap: Materials["bolt"] }): Group {
  const outer = SCROLL.max + SCROLL.wall;
  const g = group(
    shell(
      fillet([[0.122, 0.47], [0.122, 0.446], [0.09, 0.44, 0.012], [outer, 0.36, 0.06], [outer, 0]]),
      fillet([[0.072, 0.47], [0.068, 0.42, 0.04], [SCROLL.max, 0.34, 0.06], [SCROLL.max, 0]]),
      FULL,
      look,
      64,
    ),
    boltRing(14, 0.107, 0.0072, 0.446, m.bolt, FULL, { up: -1 }),
  );
  g.rotation.z = Math.PI / 2;
  const p = polar(SCROLL.exit, SCROLL.bore + SCROLL.max, SCROLL.y);
  g.position.copy(p);
  return g;
}

const EXHAUST_PHI = 138 * DEG;
const EXHAUST_Y = -0.13;
function exhaust(m: Materials, look: { skin: Materials["bolt"]; wet: Materials["bolt"]; cap: Materials["bolt"] }): Group {
  const g = group(
    shell(
      fillet([[0.106, 0.4], [0.106, 0.382], [0.078, 0.377, 0.01], [0.07, 0.31, 0.04], [0.074, 0.245]]),
      [[0.058, 0.4], [0.058, 0.245]],
      FULL,
      look,
      56,
    ),
    boltRing(14, 0.093, 0.0062, 0.382, m.bolt, FULL, { up: -1 }),
  );
  // Local y becomes the outward radial.
  g.rotation.set(Math.PI / 2, EXHAUST_PHI, 0, "YXZ");
  g.position.y = EXHAUST_Y;
  return g;
}

/** Backswept guide vanes standing on the diffuser ring. */
function diffuserVanes(sector: Sector, m: Materials): Group {
  const vanes = bladeRow({ top: 0.2445, bottom: 0.1985, root: 0.1985, tip: 0.2425, count: 23, camber: 0.32 }, m.loxLine, sector);
  return vanes;
}

/** Gussets between the bearing tube and its mounting flange. */
function supportRibs(sector: Sector, material: Materials["bolt"]): Object3D[] {
  const at = azimuths(12, sector, 0.06, 0.13);
  if (!at.length) return [];
  const ribs = at.map((phi) => {
    const p = polar(phi, 0.15, 0.142);
    return new BoxGeometry(0.008, 0.034, 0.1).rotateY(phi).translate(p.x, p.y, p.z);
  });
  return [mesh(merge(ribs), material)];
}

function splines(radius: number, from: number, to: number, material: Materials["bolt"]) {
  const teeth = azimuths(20, FULL).map((phi) => {
    const p = polar(phi, radius + 0.0002, (from + to) / 2);
    return new BoxGeometry(0.0038, Math.abs(from - to), 0.0026).rotateY(phi).translate(p.x, p.y, p.z);
  });
  return mesh(merge(teeth), material);
}
