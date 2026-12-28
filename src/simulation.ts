import { GIMBAL_LIMIT, STAGING } from "./dimensions";
import type { EngineGroup, SimFrame } from "./types";

export const SPOOL_UP_SECONDS = 2.3;
export const SPOOL_DOWN_SECONDS = 1.6;
export const SLOW_MOTION = 0.1;

/**
 * Full-throttle values of V3 in flight. SpaceX gives 8,240 tf for the 33 booster engines and 275 tf for a
 * vacuum Raptor. A sea-level engine gains ambient pressure times exit area in vacuum, about 13.7 tf.
 * Pump speeds are not published; these are estimates.
 */
export const RATED = {
  chamberBar: 350,
  thrustTf: 8240 / 33,
  seaLevelVacuumThrustTf: 263.4,
  vacuumThrustTf: 274.6,
  loxPumpRpm: 19_000,
  ch4PumpRpm: 34_000,
} as const;

/** The methane pump turns faster than the oxygen pump, whose shaft is the one the clock integrates. */
export const CH4_SPEED_RATIO = RATED.ch4PumpRpm / RATED.loxPumpRpm;

/** Raptor does not throttle below this. Less thrust means fewer engines, which is why the booster lands on three. */
export const MIN_THROTTLE = 0.4;

/** One satellite through the slot of the dispenser. */
export const DEPLOY_SECONDS = 10;

/** Real shafts alias at 60 Hz, so the drawn shaft turns this many revolutions per second at full speed. */
const DRAWN_REV_PER_SECOND = 1.4;
const TAU = Math.PI * 2;

export interface BenchControls {
  firing: boolean;
  /** MIN_THROTTLE to 1 */
  throttle: number;
  slowMotion: boolean;
  /** degrees */
  gimbal: number;
  gimbalSweep: boolean;
  /** degrees */
  flaps: number;
  /** degrees */
  gridFins: number;
  /** 0 to 1 */
  stageSep: number;
  thermal: boolean;
  /** Satellites asked for since the page opened. The dispenser works through them one at a time. */
  deployments: number;
}

/** Pose requested by the current view; the simulation eases towards it. */
export interface PoseTarget {
  explode: number;
  cut: number;
  /** 0 to 1. The bench value where both stages are in view, else 0. */
  stageSep: number;
  shipPlume: boolean;
  /** The ship stands on the booster, so the engines follow the hot-staging sequence. */
  shipOnBooster: boolean;
  boosterPlume: boolean;
  /** Re-entry heat. Only the ship on its own goes through it. */
  thermal: boolean;
  engineGroup: EngineGroup;
}

export interface Telemetry {
  spool: number;
  throttle: number;
  loxRpm: number;
  ch4Rpm: number;
  chamberBar: number;
  thrustTf: number;
  /** 0 to 360 */
  shaftDegrees: number;
}

const smooth = (p: number) => p * p * (3 - 2 * p);
const approach = (from: number, to: number, rate: number, dt: number) => {
  const next = from + (to - from) * (1 - Math.exp(-rate * dt));
  return Math.abs(next - to) < 1e-4 ? to : next;
};

/** The one clock. Every moving thing and the telemetry read from here. */
export class Simulation {
  /** Set while a hand is on the shaft slider. The burn goes on; only the drawn shaft waits. */
  shaftHeld = false;
  private progress = 0;
  private sweepPhase = 0;
  private sweep = 0;
  private gimbal = 0;
  private plumeShip = 0;
  private plumeBooster = 0;

  readonly frame: SimFrame = {
    time: 0,
    spool: 0,
    throttle: 1,
    power: 0,
    shaftAngle: 0,
    gimbalX: 0,
    gimbalZ: 0,
    flaps: 0,
    gridFins: 0,
    stageSep: 0,
    thermal: 0,
    explode: 0,
    cut: 0,
    shipPlume: 0,
    boosterPlume: 0,
    cutback: 0,
    deploy: 0,
    engineGroup: "all",
  };

  step(wallDt: number, controls: BenchControls, pose: PoseTarget): SimFrame {
    const f = this.frame;
    const dt = wallDt * (controls.slowMotion ? SLOW_MOTION : 1);
    f.time += dt;

    const ramp = controls.firing ? dt / SPOOL_UP_SECONDS : -dt / SPOOL_DOWN_SECONDS;
    this.progress = Math.min(1, Math.max(0, this.progress + ramp));
    f.spool = smooth(this.progress);
    f.throttle = approach(f.throttle, controls.throttle, 5, dt);
    f.power = f.spool * f.throttle;
    if (!this.shaftHeld) f.shaftAngle += this.speedFraction() * DRAWN_REV_PER_SECOND * TAU * dt;

    this.sweep = approach(this.sweep, controls.gimbalSweep ? 1 : 0, 3, dt);
    this.sweepPhase += dt * 1.5;
    this.gimbal = approach(this.gimbal, (controls.gimbal * Math.PI) / 180, 7, dt);
    const orbit = this.sweep * GIMBAL_LIMIT * 0.85;
    const held = this.gimbal * (1 - this.sweep);
    f.gimbalZ = held + Math.cos(this.sweepPhase) * orbit;
    f.gimbalX = Math.sin(this.sweepPhase) * orbit;

    f.flaps = approach(f.flaps, (controls.flaps * Math.PI) / 180, 6, dt);
    f.gridFins = approach(f.gridFins, (controls.gridFins * Math.PI) / 180, 6, dt);

    // View transitions answer the visitor, not the engine clock, so slow motion leaves them alone.
    f.thermal = approach(f.thermal, pose.thermal ? 1 : 0, 4, wallDt);
    f.explode = approach(f.explode, pose.explode, 5, wallDt);
    f.stageSep = approach(f.stageSep, pose.stageSep, 5, pose.stageSep === controls.stageSep ? dt : wallDt);
    f.cut = approach(f.cut, pose.cut, 6, wallDt);
    this.plumeShip = approach(this.plumeShip, this.burning(pose).ship ? 1 : 0, 6, wallDt);
    this.plumeBooster = approach(this.plumeBooster, pose.boosterPlume ? 1 : 0, 6, wallDt);
    f.cutback = approach(f.cutback, this.burning(pose).centerOnly ? 1 : 0, 6, wallDt);
    f.deploy = Math.min(controls.deployments, f.deploy + dt / DEPLOY_SECONDS);
    f.shipPlume = this.plumeShip * f.power;
    f.boosterPlume = this.plumeBooster * f.power;
    f.engineGroup = pose.engineGroup;
    return f;
  }

  /** Jump the eased view values to their targets, for first paint and reduced motion. */
  settle(pose: PoseTarget): void {
    this.frame.explode = pose.explode;
    this.frame.cut = pose.cut;
    this.frame.stageSep = pose.stageSep;
  }

  /** Which engines the staging sequence lets burn. Reads the separation reached so far, not the one asked for. */
  burning(pose: PoseTarget): { ship: boolean; centerOnly: boolean } {
    const { stageSep } = this.frame;
    return {
      ship: pose.shipPlume && (!pose.shipOnBooster || stageSep > STAGING.ignition),
      centerOnly: pose.shipOnBooster && stageSep > STAGING.cutback,
    };
  }

  /** Turn the shaft by hand. Keeps whole revolutions, so geared parts do not jump. */
  setShaftDegrees(degrees: number): void {
    const turns = Math.floor(this.frame.shaftAngle / TAU);
    this.frame.shaftAngle = turns * TAU + (degrees * Math.PI) / 180;
  }

  telemetry(): Telemetry {
    const { spool, throttle, power, shaftAngle } = this.frame;
    const speed = this.speedFraction();
    return {
      spool,
      throttle,
      loxRpm: RATED.loxPumpRpm * speed,
      ch4Rpm: RATED.ch4PumpRpm * speed,
      chamberBar: RATED.chamberBar * power,
      thrustTf: RATED.thrustTf * power,
      shaftDegrees: (((shaftAngle % TAU) + TAU) % TAU) * (180 / Math.PI),
    };
  }

  /** Pump speed falls more slowly than flow when throttling. */
  private speedFraction(): number {
    return this.frame.spool * Math.pow(this.frame.throttle, 0.6);
  }
}
