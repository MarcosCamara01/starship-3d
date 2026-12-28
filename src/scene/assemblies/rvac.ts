import { Group, Vector3 } from "three";
import { RVAC } from "../../dimensions";
import type { Assembly } from "../../types";
import { polar } from "../kit";
import type { Materials } from "../materials";
import { Callouts } from "../propulsion/callouts";
import { buildEngine, type EngineLayout } from "../propulsion/engine";
import { engineMaterials } from "../propulsion/engineMaterials";
import { CASING_CUT } from "../propulsion/powerheads";
import { bellAt, MANIFOLD_Y, manifoldRadius, REGEN_TOTAL } from "../propulsion/profiles";
import { fillet, shell } from "../propulsion/shapes";
import { RVAC_RING_Y } from "../raptorExterior";

const HEAD = [0, 0.55] as const;
const SIDE = [0.55, 0.55] as const;
/** The powerheads leave as two whole units; the vacuum bell and its rings are the subject here. */
const LAYOUT: EngineLayout = {
  mount: [0, 0.85],
  pedestal: [0, 0.7],
  lox: { pump: HEAD, rotor: HEAD, core: HEAD, preburner: HEAD, stator: HEAD, turbine: HEAD },
  ch4: {
    inlet: SIDE,
    pump: SIDE,
    firstStage: SIDE,
    interstage: SIDE,
    secondStage: SIDE,
    core: SIDE,
    preburner: SIDE,
    stator: SIDE,
    turbine: SIDE,
    end: SIDE,
  },
  injector: [0, 0.4],
  chamberLiner: [0, 0.25],
  chamberJacket: [0, 0.25],
  nozzleJacket: [0, -0.92],
  nozzleLiner: [0, -0.92],
  duct: [0.26, 0.55],
  coolant: SIDE,
  tap: [0.55, 0.55, -0.35],
  spread: 0,
  nozzleHalves: { reach: 1.9, back: 1.35, from: 0.4 },
};

export function createRvac(m: Materials): Assembly {
  const x = buildEngine("vacuum", m, LAYOUT, false);
  const { context, travel, lox, ch4 } = x;
  const e = engineMaterials(m);

  // Rings slide off towards the throat, where the bell is narrower, and gather above it.
  const rings = RVAC_RING_Y.map((y, i) => {
    const r = bellAt(y, "vacuum") + REGEN_TOTAL;
    const slope = (bellAt(y - 0.02, "vacuum") - bellAt(y + 0.02, "vacuum")) / 0.04;
    const foot = (dy: number) => r + 0.0006 - dy * slope;
    const ring = context.openings.add(CASING_CUT, (s) => {
      const outer = fillet([
        [foot(0.034), y + 0.034],
        [foot(0.034) + 0.007, y + 0.034],
        [foot(0.016) + 0.008, y + 0.016, 0.006],
        [r + 0.036, y + 0.014, 0.006],
        [r + 0.036, y - 0.014, 0.006],
        [foot(-0.016) + 0.008, y - 0.016, 0.006],
        [foot(-0.034) + 0.007, y - 0.034],
        [foot(-0.034), y - 0.034],
      ]);
      const g = new Group();
      g.add(shell(outer, [[foot(0.0339), y + 0.0339], [foot(-0.0339), y - 0.0339]], s, { skin: e.ground, wet: e.ground, cap: m.cutFace }, 160));
      return g;
    });
    x.engine.add(ring);
    return travel.add(ring, new Vector3(0, -2 - i * 0.13 - y, 0), 0, 0.55);
  });

  const callouts = new Callouts()
    .add("Fixed Thrust Mount", x.mount, [0, 0.11, 0.168])
    .add("LOX Powerhead", lox.pump, [0.15, -0.43, 0.2])
    .add("CH4 Powerhead", ch4.pump, [0.08, -0.7, 0.15])
    .add("Coaxial Injector", x.injector, [-0.03, -1.05, 0.13], "open")
    .add("Coolant Return", x.coolantReturn, [0.323, -1.01, 0.158])
    .add("Main Injector", x.injector, [-0.03, -1.05, 0.24], "closed")
    .add("Combustion Chamber", x.chamber.liner, [-0.15, -1.33, 0.1])
    .add("Coolant Manifold", x.nozzle.jacket.children[0] ?? x.nozzle.jacket, polar((100 * Math.PI) / 180, manifoldRadius("vacuum"), MANIFOLD_Y.vacuum))
    .add("Cooling Channels", x.nozzle.liner, [0.62, -3.3, 0.62], "open")
    .add("Nickel-Alloy Bell", x.nozzle.liner, [-0.48, -3.76, 0.88], "open")
    .add("Vacuum Bell Exit", x.nozzle.liner, [0.98, -RVAC.length + 0.05, 0.56]);
  const ring = rings[2];
  if (ring) callouts.add("Stiffening Rings", ring, [-0.85, RVAC_RING_Y[2], 0.38]);
  return {
    root: x.root,
    labels: callouts.labels,
    flames: x.flames,
    focus: { rvac: [x.root] },
    view: { azimuth: 28, elevation: 10 },
    update(frame) {
      x.update(frame);
      callouts.update(frame.cut, frame.explode);
    },
  };
}
