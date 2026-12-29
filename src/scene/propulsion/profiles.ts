import { Vector3 } from "three";
import { RAPTOR, RVAC } from "../../dimensions";
import { bellContour, polar, type P2 } from "../kit";
import { fillet, offset } from "./shapes";

/**
 * Outer and inner contours of the engine, shared by the closed exterior and the sectioned assemblies so
 * both read as the same machine. Engine space: gimbal pivot at the origin, nozzle along -y, contours
 * listed top to bottom. CH4 contours are local to the pump axis.
 */

/** Radial build of the regenerative wall: copper skin, milled channel, jacket. Sums to the 24 mm bell wall. */
export const REGEN = { skin: 0.004, channel: 0.012, jacket: 0.008 } as const;
export const REGEN_TOTAL = REGEN.skin + REGEN.channel + REGEN.jacket;

/** Chamber hardware ends and the nozzle begins here. */
export const NOZZLE_JOINT = -1.82;
export const INJECTOR_TOP = -0.985;
const { y, throatRadius, chamberRadius } = RAPTOR;

/** Point on the scroll circle of the CH4 volute. */
const CH4_SCROLL_Y = -0.7;
const TAU = Math.PI * 2;
const DEG = Math.PI / 180;

export const loxPumpOuter = (steps = 5): P2[] =>
  fillet(
    [
      [0.106, -0.18],
      [0.152, -0.19, 0.03],
      [0.152, -0.31, 0.05],
      [0.128, -0.335, 0.05],
      [0.13, -0.385, 0.04],
      [0.244, -0.4, 0.045],
      [0.247, -0.477, 0.012],
      [0.262, -0.482],
      [0.262, -0.5],
    ],
    steps,
  );
export const loxPreburnerOuter = (steps = 5): P2[] =>
  fillet(
    [
      [0.262, -0.5001],
      [0.262, -0.519],
      [0.24, -0.525, 0.012],
      [0.224, -0.575, 0.06],
      [0.224, -0.82, 0.04],
      [0.236, -0.86, 0.04],
      [0.236, -0.955, 0.014],
      [0.262, -0.966],
      [0.262, -0.9849],
    ],
    steps,
  );
export const injectorOuter = (steps = 4): P2[] =>
  fillet(
    [
      [0.262, INJECTOR_TOP],
      [0.262, -1.0],
      [0.24, -1.006, 0.008],
      [0.24, -1.094, 0.008],
      [0.262, -1.1],
      [0.262, -1.12],
    ],
    steps,
  );
export const chamberJacketOuter = (steps = 6): P2[] =>
  fillet(
    [
      [0.262, -1.1201],
      [0.262, -1.141],
      [0.246, -1.147, 0.01],
      [0.25, -1.2, 0.03],
      [0.219, -1.235, 0.03],
      [0.219, -1.46, 0.1],
      [0.176, -1.66, 0.08],
      [0.176, -1.72, 0.05],
      [0.205, -1.796, 0.03],
      [0.236, -1.8],
      [0.236, NOZZLE_JOINT + 0.0001],
    ],
    steps,
  );

/** Hot-gas wall of the chamber and throat, down to the nozzle joint. */
export function chamberWall(kind: Bell, steps = 16): P2[] {
  const converge = Array.from({ length: steps + 1 }, (_, i): P2 => {
    const t = i / steps;
    return [throatRadius + (chamberRadius - throatRadius) * (0.5 + 0.5 * Math.cos(Math.PI * t)), -1.44 + (y.throat + 1.44) * t];
  });
  const joint = bellAt(NOZZLE_JOINT, kind);
  const points: P2[] = [[chamberRadius, -1.1201], [chamberRadius, -1.3], ...converge.slice(0, -1)];
  return [...points, ...fillet([[throatRadius + 0.0005, y.throat + 0.012], [throatRadius, y.throat, 0.06], [joint, NOZZLE_JOINT]], 6)];
}

export type Bell = "seaLevel" | "vacuum";
const bellSpec = (kind: Bell) =>
  kind === "vacuum"
    ? { exit: RVAC.exitRadius - REGEN_TOTAL, exitY: -RVAC.length as number }
    : { exit: RAPTOR.exitRadius - REGEN_TOTAL, exitY: y.exit as number };

const fine = {
  seaLevel: bellContour(throatRadius, bellSpec("seaLevel").exit, y.throat, bellSpec("seaLevel").exitY, 400),
  vacuum: bellContour(throatRadius, bellSpec("vacuum").exit, y.throat, bellSpec("vacuum").exitY, 400),
};
/** Hot-gas wall radius of a bell at a height. */
export function bellAt(at: number, kind: Bell): number {
  const { exitY } = bellSpec(kind);
  const list = fine[kind];
  const t = Math.min(1, Math.max(0, (at - y.throat) / (exitY - y.throat))) * (list.length - 1);
  const i = Math.min(list.length - 2, Math.floor(t));
  const a = list[i]?.[0] ?? 0;
  const b = list[i + 1]?.[0] ?? a;
  return a + (b - a) * (t - i);
}
/** Hot-gas wall of the nozzle, joint to exit, with more points where it curves most. */
export function nozzleWall(kind: Bell, steps = 34, from = NOZZLE_JOINT, to = bellSpec(kind).exitY): P2[] {
  return Array.from({ length: steps + 1 }, (_, i): P2 => {
    const t = Math.pow(i / steps, 1.25);
    const at = from + (to - from) * t;
    return [bellAt(at, kind), at];
  });
}
export const MANIFOLD_Y = { seaLevel: -2.12, vacuum: -2.3 } as const;
const MANIFOLD_BULGE = 0.05;
/** The coolant inlet manifold is part of the jacket: a hollow bulge that blends back into the bell. */
const bulge = (at: number, kind: Bell, height: number) => height * Math.exp(-Math.pow((at - MANIFOLD_Y[kind]) / 0.043, 4));
/** Radius of the manifold crown. */
export const manifoldRadius = (kind: Bell) => bellAt(MANIFOLD_Y[kind], kind) + REGEN_TOTAL + MANIFOLD_BULGE;

/** Contour outside the hot-gas wall by `distance`, swollen by `height` at the manifold. */
export function nozzleSkin(kind: Bell, distance: number, steps = 34, height = 0, from = NOZZLE_JOINT, to = bellSpec(kind).exitY): P2[] {
  const middle = MANIFOLD_Y[kind];
  const around = height > 0 ? (steps > 20 ? 30 : 6) : 0;
  const plain = nozzleWall(kind, steps, from, to).filter(([, at]) => around === 0 || Math.abs(at - middle) > 0.075);
  const dense = Array.from({ length: around + 1 }, (_, i): P2 => {
    const at = middle + 0.072 - (0.144 * i) / Math.max(1, around);
    return [bellAt(at, kind), at];
  });
  const wallLine = around ? [...plain, ...dense].sort((a, b) => b[1] - a[1]) : plain;
  return offset(wallLine, distance).map(([r, at]): P2 => [r + (height > 0 ? bulge(at, kind, height) : 0), at]);
}
export const nozzleOuter = (kind: Bell, steps?: number) => nozzleSkin(kind, REGEN_TOTAL, steps, MANIFOLD_BULGE);

/** Stiffening rings on the vacuum bell. The first covers the joint between the milled bell and its tube extension. */
export const RVAC_RING_Y = [-2.72, -3.7, -4.18] as const;

/** Cut a contour listed top to bottom at height `at`. Both parts share the point on the cut. */
export function splitAt(contour: readonly P2[], at: number): [P2[], P2[]] {
  const i = contour.findIndex(([, y]) => y < at);
  const a = contour[i - 1];
  const b = contour[i];
  if (!a || !b) throw new Error("The cut lies outside the contour");
  const t = (at - a[1]) / (b[1] - a[1]);
  const cut: P2 = [a[0] + (b[0] - a[0]) * t, at];
  return [[...contour.slice(0, i), cut], [cut, ...contour.slice(i)]];
}

/** Volute radius grows with the turn and leaves at local azimuth 90 degrees, heading -z. */
const scrollRadius = (phi: number) => {
  const turn = ((((phi - 91 * DEG) % TAU) + TAU) % TAU) / TAU;
  return 0.012 + 0.018 * turn;
};
export function ch4PumpOuter(steps = 5): (phi: number) => P2[] {
  const neck = fillet(
    [
      [0.092, -0.42],
      [0.092, -0.436],
      [0.082, -0.441, 0.006],
      [0.082, -0.53, 0.03],
      [0.137, -0.572, 0.03],
      [0.137, -0.652],
    ],
    steps,
  );
  const arc = Math.max(5, steps * 2);
  return (phi) => {
    const t = scrollRadius(phi);
    const c = 0.118 + t;
    const wall = t + 0.012;
    return [
      ...neck,
      ...Array.from({ length: arc + 1 }, (_, i): P2 => {
        const a = (78 - (156 * i) / arc) * DEG;
        return [c + wall * Math.cos(a), CH4_SCROLL_Y + wall * Math.sin(a)];
      }),
      [0.136, -0.7485],
      [0.148, -0.75],
      [0.148, -0.765],
    ];
  };
}
export function ch4PumpInner(): (phi: number) => P2[] {
  const bore = fillet(
    [
      [0.068, -0.42],
      [0.068, -0.548],
      [0.074, -0.566, 0.01],
      [0.104, -0.583],
      [0.122, -0.585, 0.01],
      [0.122, -0.668],
    ],
    4,
  );
  return (phi) => {
    const t = scrollRadius(phi);
    const c = 0.118 + t;
    return [
      ...bore,
      ...Array.from({ length: 13 }, (_, i): P2 => {
        const a = (128 - (256 * i) / 12) * DEG;
        return [c + t * Math.cos(a), CH4_SCROLL_Y + t * Math.sin(a)];
      }),
      [0.122, -0.734],
      [0.122, -0.765],
    ];
  };
}
export const ch4PreburnerOuter = (steps = 5): P2[] =>
  fillet(
    [
      [0.148, -0.7651],
      [0.148, -0.781],
      [0.132, -0.787, 0.01],
      [0.128, -0.83, 0.03],
      [0.128, -0.95, 0.02],
      [0.136, -0.975, 0.02],
      [0.136, -1.1, 0.012],
      [0.148, -1.11],
      [0.148, -1.126],
    ],
    steps,
  );
export const ch4EndOuter = (steps = 6): P2[] =>
  fillet(
    [
      [0.148, -1.1261],
      [0.148, -1.142],
      [0.126, -1.148, 0.012],
      [0.118, -1.21, 0.05],
      [0.052, -1.275, 0.04],
      [0.045, -1.3, 0.01],
      [0, -1.3],
    ],
    steps,
  );

/* ---------- Lines ---------- */

const CH4_X = RAPTOR.ch4Pump.x;
export const DUCT = { y: -1.05, radius: 0.044 } as const;
/** LOX enters between the two actuators, so neither ever sweeps across it. */
export const LOX_INLET_PHI = 205 * DEG;
export const loxInletPath = () => [
  polar(LOX_INLET_PHI, 0.14, -0.25),
  polar(LOX_INLET_PHI, 0.21, -0.246),
  polar(LOX_INLET_PHI, 0.285, -0.2),
  polar(LOX_INLET_PHI, 0.31, -0.11),
  polar(LOX_INLET_PHI, 0.31, -0.03),
];
export const ch4InletPath = () => [
  new Vector3(CH4_X, -0.404, 0),
  new Vector3(CH4_X, -0.33, 0),
  new Vector3(CH4_X - 0.02, -0.22, 0),
  new Vector3(CH4_X - 0.03, -0.12, 0),
  new Vector3(CH4_X - 0.03, -0.03, 0),
];
/** CH4 volute to nozzle manifold: the coolant feed, kept behind the section plane. */
export function coolantPath(kind: Bell): Vector3[] {
  const my = MANIFOLD_Y[kind];
  const end = polar(114 * DEG, manifoldRadius(kind) - 0.028, my + 0.02);
  return [
    new Vector3(CH4_X + 0.148, CH4_SCROLL_Y, 0),
    new Vector3(CH4_X + 0.147, CH4_SCROLL_Y - 0.002, -0.05),
    new Vector3(CH4_X + 0.128, CH4_SCROLL_Y - 0.045, -0.12),
    new Vector3(CH4_X + 0.09, CH4_SCROLL_Y - 0.2, -0.175),
    new Vector3(CH4_X + 0.05, -1.35, -0.19),
    new Vector3(end.x + 0.035, my + 0.3, end.z - 0.02),
    new Vector3(end.x + 0.006, my + 0.12, end.z - 0.003),
    end,
  ];
}
/** The two ports sit on the retained walls. The bend clears the hot-gas duct between them. */
export const coolantReturnPath = () => [
  new Vector3(0.232, -1.19, 0.01),
  new Vector3(0.258, -1.19, 0.014),
  new Vector3(0.277, -1.19, 0.028),
  new Vector3(0.286, -1.19, 0.059),
  new Vector3(0.309, -1.15, 0.147),
  new Vector3(0.323, -1.01, 0.158),
  new Vector3(0.295, -0.90, 0.112),
  new Vector3(0.275, -0.86, 0.064),
  new Vector3(0.271, -0.852, 0.034),
  new Vector3(0.284, -0.85, 0.008),
  new Vector3(CH4_X - 0.115, -0.85, -0.005),
];
/** LOX tap for the fuel-rich preburner. */
export const loxTapPath = () => [
  polar(112 * DEG, 0.236, -0.44),
  polar(120 * DEG, 0.285, -0.452),
  new Vector3(0.315, -0.52, -0.2),
  new Vector3(0.33, -0.7, -0.225),
  new Vector3(0.335, -0.8, -0.2),
  new Vector3(CH4_X - 0.068, -0.842, -0.1),
];
export const TVC_PHI = [160 * DEG, 250 * DEG] as const;
export const TVC_BRACKET = { radius: 0.3, y: -0.74 } as const;
