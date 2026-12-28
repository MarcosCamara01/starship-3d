import type { Assembly } from "../../types";
import type { Materials } from "../materials";
import { Callouts } from "../propulsion/callouts";
import { buildEngine, type EngineLayout } from "../propulsion/engine";

/** Travel of every part at full separation, metres. The injector is the reference and stays put. */
const LAYOUT: EngineLayout = {
  mount: [0, 0.8],
  pedestal: [0, 0.68],
  lox: {
    pump: [0, 0.67],
    rotor: [0, 0.67],
    core: [0, 0.14],
    preburner: [0, 0.2],
    stator: [0, 0.085],
    turbine: [0, 0.03],
  },
  ch4: {
    inlet: [1.1, 0.75],
    pump: [1.1, 0.5],
    firstStage: [1.1, 0.705],
    interstage: [1.1, 0.67],
    secondStage: [1.1, 0.465],
    core: [1.1, 0.045],
    preburner: [1.1, 0.02],
    stator: [1.1, 0],
    turbine: [1.1, -0.045],
    end: [1.1, -0.07],
  },
  injector: [0, 0],
  chamberLiner: [0, -0.08],
  chamberJacket: [0, -0.08],
  nozzleJacket: [0, -0.16],
  nozzleLiner: [0, -0.16],
  duct: [0.62, 0],
  coolant: [0.95, -0.75, -0.2],
  tap: [1.75, 0.2, -0.1],
  actuator: { apart: 0.85, lift: 0.4 },
  spread: 1,
  nozzleHalves: { reach: 1.25, back: 0.9 },
};

export function createRaptor3(m: Materials): Assembly {
  const x = buildEngine("seaLevel", m, LAYOUT, true);
  const { lox, ch4 } = x;
  const [back, left] = x.actuators;
  const callouts = new Callouts()
    .add("Gimbal Bearing", x.pedestal, [0, 0, 0.066])
    .add("LOX Powerhead", lox.preburner, [-0.12, -0.66, 0.19], "closed")
    .add("CH4 Powerhead", ch4.pump, [0.06, -0.7, 0.16], "closed")
    .add("CH4 Inlet", ch4.inlet, [0.02, -0.2, 0.066], "closed")
    .add("Coolant Return", x.coolantReturn, [0.323, -1.01, 0.158])
    .add("Main Injector", x.injector, [-0.1, -1.05, 0.21], "closed")
    .add("Welded Joint", x.injector, [-0.171, -1.12, 0.20], "closed")
    .add("Chamber Jacket", x.chamber.jacket, [-0.1, -1.36, 0.19], "closed")
    .add("Coolant Feed", x.coolant, [0.47, -1.5, -0.15], "closed")
    .add("LOX Inducer", lox.rotor, [-0.06, -0.33, 0.07], "open")
    .add("LOX Impeller", lox.rotor, [0.13, -0.44, 0.09], "open")
    .add("Oxygen-Rich Preburner", lox.core, [-0.13, -0.6, 0.12], "open")
    .add("LOX Turbine", lox.turbine, [0.02, -0.87, 0.185], "open")
    .add("CH4 Impellers", ch4.secondStage, [0.02, -0.7, 0.1], "open")
    .add("Fuel-Rich Preburner", ch4.core, [0.04, -0.815, 0.1], "open")
    .add("Coaxial Injector", x.injector, [0.03, -1.05, 0.13], "open")
    .add("Copper Chamber Liner", x.chamber.liner, [-0.15, -1.33, 0.1], "open")
    .add("Regenerative Nozzle", x.nozzle.liner, [-0.33, -2.5, 0.35]);
  if (left) callouts.add("TVC Actuator", left.body, [0, -0.25, 0]);
  return {
    root: x.root,
    labels: callouts.labels,
    flames: x.flames,
    focus: {
      turbopump: [lox.pump, lox.rotor, lox.turbine, ch4.pump, ch4.firstStage, ch4.secondStage, ch4.turbine],
      preburners: [lox.core, lox.preburner, lox.stator, ch4.core, ch4.preburner, ch4.stator],
      chamber: [x.injector, x.chamber.jacket, x.chamber.liner],
      nozzle: [x.nozzle.jacket, x.nozzle.liner],
      tvc: [x.mount, x.pedestal, ...[back, left].flatMap((a) => (a ? [a.body, a.rod] : []))],
      raptor3: [x.root],
    },
    view: { azimuth: 28, elevation: 12 },
    update(frame) {
      x.update(frame);
      callouts.update(frame.cut, frame.explode);
    },
  };
}
