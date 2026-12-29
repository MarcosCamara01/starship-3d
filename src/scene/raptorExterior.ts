import { CylinderGeometry, Group, SphereGeometry, Vector3, type Material } from "three";
import { RAPTOR, RVAC } from "../dimensions";
import { mesh, pipe, polar, rod, scaleUv, TAU, type P2 } from "./kit";
import type { Materials } from "./materials";
import { plain, torus } from "./propulsion/elements";
import { engineMaterials } from "./propulsion/engineMaterials";
import {
  ch4EndOuter,
  ch4InletPath,
  ch4PreburnerOuter,
  ch4PumpOuter,
  chamberJacketOuter,
  coolantPath,
  coolantReturnPath,
  DUCT,
  injectorOuter,
  loxInletPath,
  loxPreburnerOuter,
  loxPumpOuter,
  loxTapPath,
  nozzleOuter,
  nozzleWall,
  RVAC_RING_Y,
  splitAt,
  TVC_BRACKET,
  TVC_PHI,
  bellAt,
  REGEN_TOTAL,
} from "./propulsion/profiles";
import { weld, FULL, shell, type ContourSource } from "./propulsion/shapes";

export type EngineKind = "seaLevel" | "vacuum";
/** "mid" is for clusters seen close up: rounder than "low", without its bolts and small lines. */
export type EngineDetail = "low" | "mid" | "high";

/**
 * Closed Raptor 3, ready to be cast and drawn many times. Origin is the gimbal pivot, nozzle along -y.
 * It shares its contours with the isolated Raptor assembly, so both read as the same engine.
 */
export function raptorExterior(kind: EngineKind, detail: EngineDetail, m: Materials, steerable = true): Group {
  const g = new Group();
  const e = engineMaterials(m);
  const high = detail === "high";
  const mid = detail === "mid";
  const pick = (low: number, middle: number, fine: number) => (high ? fine : mid ? middle : low);
  const round = pick(24, 34, 72);
  const steps = pick(2, 3, 5);
  const radial = pick(8, 10, 18);

  /** Casings are hidden inside, so a closed lid on the axis is enough. */
  const casing = (outer: ContourSource, top: number, bottom: number, material: Material, segments = round) =>
    shell(outer, [[0, top], [0, bottom]], FULL, plain(material), segments);
  const tube = (points: readonly Vector3[], radius: number, material: Material, lowSegments = 8) =>
    g.add(pipe(points, radius, material, high ? 48 : mid ? lowSegments + 4 : lowSegments, radial));
  const collar = (at: Vector3, radius: number, height: number, material: Material, parent: Group = g) =>
    parent.add(mesh(scaleUv(new CylinderGeometry(radius, radius, height, high ? 40 : 14), TAU * radius, height), material, at));

  // Bell: hot-gas wall inside, jacket outside, one closed solid.
  const bellSteps = pick(10, 15, 36);
  const inside = nozzleWall(kind, bellSteps);
  const outside = nozzleOuter(kind, bellSteps);
  const bell = (outer: readonly P2[], inner: readonly P2[], skin: Material) =>
    g.add(shell(outer, inner, FULL, { skin, wet: kind === "vacuum" ? m.inconel : e.hotCopper, cap: skin }, pick(28, 40, 84)));
  if (kind === "vacuum") {
    const [outerTop, outerEnd] = splitAt(outside, RVAC_RING_Y[0]);
    const [innerTop, innerEnd] = splitAt(inside, RVAC_RING_Y[0]);
    bell(outerTop, innerTop, e.jacket);
    bell(outerEnd, innerEnd, e.extension);
  } else {
    bell(outside, inside, e.jacket);
  }
  const exitRadius = kind === "vacuum" ? RVAC.exitRadius : RAPTOR.exitRadius;
  const exitY = kind === "vacuum" ? -RVAC.length : RAPTOR.y.exit;
  g.add(torus(exitRadius - 0.013, 0.013, exitY + 0.013, m.machined, high ? 12 : 4, pick(24, 40, 84)));
  if (kind === "vacuum") {
    for (const at of RVAC_RING_Y) {
      g.add(torus(bellAt(at, kind) + REGEN_TOTAL + 0.008, 0.016, at, m.machined, high ? 12 : 4, pick(24, 40, 84)));
    }
  }

  // Coaxial stack: gimbal, LOX pump, oxygen-rich preburner, injector, chamber.
  g.add(casing(loxPumpOuter(steps), -0.18, -0.5, e.casing));
  g.add(casing(loxPreburnerOuter(steps), -0.501, -0.984, e.casing));
  g.add(casing(injectorOuter(high ? 4 : 1), -0.985, -1.12, m.machined));
  // Seen from below, the throat opens into the dark of the chamber.
  const throat: P2[] = [[0, -1.121], [0, -1.62], [RAPTOR.throatRadius, RAPTOR.y.throat], [bellAt(-1.819, kind) + 0.002, -1.819]];
  g.add(shell(chamberJacketOuter(high ? 6 : 2), throat, FULL, { skin: e.jacket, wet: e.shadowGap, cap: e.jacket }, round));
  const pedestal: P2[] = [[0.05, -0.03], [0.058, -0.1], [0.1, -0.15], [0.1, -0.179]];
  g.add(casing(pedestal, -0.03, -0.179, m.titanium, high ? 48 : 14));
  g.add(mesh(new SphereGeometry(0.066, high ? 32 : 12, high ? 20 : 6), m.bearing));

  // CH4 powerhead beside it.
  const side = new Group();
  side.position.x = RAPTOR.ch4Pump.x;
  const sideRound = pick(20, 26, 64);
  side.add(casing(ch4PumpOuter(steps), -0.42, -0.765, e.casing, sideRound));
  side.add(casing(ch4PreburnerOuter(steps), -0.766, -1.126, e.casing, sideRound));
  side.add(casing(ch4EndOuter(high ? 6 : 2), -1.127, -1.3, e.casing, sideRound));
  collar(new Vector3(0, -0.412, 0), 0.092, 0.015, m.machined, side);
  g.add(side);

  // Lines: two feeds, the hot-gas duct, the coolant feed and one preburner tap.
  const duct = (x: number) => new Vector3(x, DUCT.y, 0);
  g.add(rod(duct(0.225), duct(0.31), DUCT.radius, e.casing, high ? 32 : 10));
  tube(loxInletPath(), 0.062, e.casing);
  const loxEnd = loxInletPath()[4];
  if (loxEnd) collar(loxEnd.setY(-0.022), 0.082, 0.018, m.machined);
  tube(ch4InletPath(), 0.066, e.casing, 6);
  const ch4End = ch4InletPath()[4];
  if (ch4End) collar(ch4End.setY(-0.022), 0.086, 0.018, m.machined);
  tube(coolantPath(kind), 0.034, e.casing, 14);
  tube(coolantReturnPath(), 0.027, m.ch4Line);
  if (high) tube(loxTapPath(), 0.014, m.machined);

  if (steerable) {
    for (const phi of TVC_PHI) {
      g.add(rod(polar(phi, 0.2, TVC_BRACKET.y), polar(phi, TVC_BRACKET.radius, TVC_BRACKET.y), 0.03, m.titanium, high ? 20 : 8));
    }
  }

  if (detail !== "low") {
    for (const y of [-0.5005, -0.9845, -1.1205]) g.add(weld(0.262, y, e.ground));
    g.add(weld(0.236, -1.82, e.ground));
    for (const y of [-0.7655, -1.1265]) side.add(weld(0.148, y, e.ground));
  }
  return g;
}
