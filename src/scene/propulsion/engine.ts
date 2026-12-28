import { Group, PointLight, Quaternion, Vector3, type Object3D } from "three";
import { RAPTOR, RVAC } from "../../dimensions";
import { CH4_SPEED_RATIO } from "../../simulation";
import type { SimFrame } from "../../types";
import { clamp01, pipe, rod, type P2 } from "../kit";
import type { Materials } from "../materials";
import { Plume } from "../plume";
import { engineMaterials } from "./engineMaterials";
import { Foundry } from "./foundry";
import { HotGas } from "./hotGas";
import { ch4Powerhead, loxPowerhead, spinAll, type BuildContext, type Ch4Part, type LoxPart } from "./powerheads";
import { chamberWall, coolantPath, coolantReturnPath, DUCT, loxTapPath, NOZZLE_JOINT, nozzleWall, TVC_PHI, type Bell } from "./profiles";
import { offset, Openings, Travel, type OpeningOptions } from "./shapes";
import { combustionChamber, mainInjector, nozzle } from "./thrustChamber";
import { Actuator, gimbalMount, gimbalPedestal } from "./thrustVector";

type Move = readonly [x: number, y: number, z?: number];
export interface EngineLayout {
  mount: Move;
  pedestal: Move;
  lox: Record<LoxPart, Move>;
  ch4: Record<Ch4Part, Move>;
  injector: Move;
  chamberLiner: Move;
  chamberJacket: Move;
  nozzleJacket: Move;
  nozzleLiner: Move;
  duct: Move;
  coolant: Move;
  tap: Move;
  actuator?: { apart: number; lift: number };
  spread: number;
  nozzleHalves: OpeningOptions;
}

interface EngineModel {
  root: Group;
  /** For parts one version adds, so they open and travel with the rest. */
  context: BuildContext;
  travel: Travel;
  /** Tilts with the gimbal. */
  engine: Group;
  mount: Group;
  pedestal: Group;
  lox: Record<LoxPart, Group>;
  ch4: Record<Ch4Part, Group>;
  injector: Group;
  chamber: { jacket: Group; liner: Group };
  nozzle: { jacket: Group; liner: Group };
  coolant: Object3D;
  coolantReturn: Object3D;
  actuators: Actuator[];
  update(frame: SimFrame): void;
}

/** One sectioned engine. Sea-level and vacuum versions share everything above the nozzle joint. */
export function buildEngine(kind: Bell, m: Materials, layout: EngineLayout, steerable: boolean): EngineModel {
  const e = engineMaterials(m);
  const foundry = new Foundry(m.textures, [e.hotWall]);
  const openings = new Openings(foundry);
  const context: BuildContext = { m, e, foundry, openings, spread: layout.spread, steerable };

  const root = new Group();
  const engine = new Group();
  const side = new Group();
  side.position.x = RAPTOR.ch4Pump.x;
  engine.add(side);
  root.add(engine);

  const travel = new Travel();
  const move = <T extends Object3D>(parent: Group, object: T, [x, y, z = 0]: Move): T => {
    parent.add(object);
    return travel.add(object, new Vector3(x, y, z));
  };

  const mount = move(root, gimbalMount(context, steerable), layout.mount);
  const pedestal = move(engine, gimbalPedestal(context), layout.pedestal);
  const lox = loxPowerhead(context);
  const ch4 = ch4Powerhead(context, CH4_SPEED_RATIO);
  for (const key of Object.keys(lox.parts) as LoxPart[]) move(engine, lox.parts[key], layout.lox[key]);
  for (const key of Object.keys(ch4.parts) as Ch4Part[]) move(side, ch4.parts[key], layout.ch4[key]);
  const injector = move(engine, mainInjector(context), layout.injector);
  const chamber = combustionChamber(context, kind);
  move(engine, chamber.liner, layout.chamberLiner);
  move(engine, chamber.jacket, layout.chamberJacket);
  const bell = nozzle(context, kind, layout.nozzleHalves);
  move(engine, bell.jacket, layout.nozzleJacket);
  move(engine, bell.liner, layout.nozzleLiner);

  const duct = new Group();
  duct.add(
    rod(new Vector3(0.2405, DUCT.y, 0), new Vector3(0.297, DUCT.y, 0), DUCT.radius, e.casing, 36),
    rod(new Vector3(0.2412, DUCT.y, 0), new Vector3(0.25, DUCT.y, 0), DUCT.radius + 0.005, m.machined, 36),
  );
  move(engine, foundry.cast(duct), layout.duct);
  const feed = new Group();
  feed.add(pipe(coolantPath(kind), 0.034, e.casing, 80, 26));
  const coolant = move(engine, foundry.cast(feed), layout.coolant);
  const returnLine = pipe(coolantReturnPath(), 0.027, m.ch4Line, 48, 20);
  const coolantReturn = move(engine, returnLine, [layout.duct[0], layout.duct[1], 0.31]);
  const tapLine = new Group();
  tapLine.add(pipe(loxTapPath(), 0.014, m.loxLine, 60, 16));
  move(engine, foundry.cast(tapLine), layout.tap);

  const actuators = steerable ? TVC_PHI.map((phi) => new Actuator(phi, context)) : [];
  for (const a of actuators) root.add(a.body, a.rod);

  const gas = new HotGas(gasVolumes(kind), { from: -1.85, to: kind === "vacuum" ? -2.9 : -2.6 });
  engine.add(gas.group);
  const vacuum = kind === "vacuum";
  const plume = new Plume({
    exitRadius: (vacuum ? RVAC.exitRadius : RAPTOR.exitRadius) - 0.03,
    length: vacuum ? 4.4 : 3.4,
    exitY: vacuum ? -RVAC.length : RAPTOR.y.exit,
    vacuum,
  });
  plume.place(0, engine.matrix.identity());
  const ignition = new PointLight("#ffcf9c", 0, vacuum ? 3.2 : 1.9);
  ignition.position.y = vacuum ? -RVAC.length + 0.8 : RAPTOR.y.exit + 0.42;
  engine.add(plume.group, ignition);

  const tilt = new Quaternion();
  return {
    root,
    context,
    travel,
    engine,
    mount,
    pedestal,
    lox: lox.parts,
    ch4: ch4.parts,
    injector,
    chamber,
    nozzle: bell,
    coolant,
    coolantReturn,
    actuators,
    update(f) {
      travel.update(f.explode);
      foundry.heat.value = f.power * (0.16 - 0.08 * f.explode);
      openings.update(f.cut, f.explode);
      spinAll(lox.spinners, f.shaftAngle);
      spinAll(ch4.spinners, f.shaftAngle);
      if (steerable) engine.rotation.set(f.gimbalX, 0, f.gimbalZ);
      tilt.copy(engine.quaternion);
      const apart = clamp01(f.explode * 1.1);
      for (const a of actuators) a.update(tilt, (layout.actuator?.apart ?? 0) * apart, (layout.actuator?.lift ?? 0) * apart);
      const together = clamp01(1 - f.explode * 2.4);
      ignition.intensity = f.power * together * (vacuum ? 0.95 : 0.23);
      gas.update(f.power * together, f.time);
      plume.update(f.power * together, f.time);
    },
  };
}

/** Burning regions, a few millimetres clear of every wall. */
function gasVolumes(kind: Bell) {
  const lox: P2[] = [
    [0.07, -0.622],
    [0.183, -0.622],
    [0.183, -0.819],
    [0.07, -0.819],
  ];
  const ch4: P2[] = [
    [0.05, -0.829],
    [0.106, -0.829],
    [0.106, -0.929],
    [0.05, -0.929],
  ];
  const rim = kind === "vacuum" ? -RVAC.length : RAPTOR.y.exit;
  const wall = [...chamberWall(kind), ...nozzleWall(kind, 24, NOZZLE_JOINT - 0.02, rim + 0.03)];
  const jet = offset(wall, -0.007).filter(([, y]) => y < -1.13);
  const main: P2[] = [[0, -1.126], [0.168, -1.126], ...jet, [0, rim + 0.03]];
  return [
    { profile: lox, heat: 0.75 },
    { profile: ch4, heat: 0.15, x: RAPTOR.ch4Pump.x },
    { profile: main, heat: 1 },
  ];
}
