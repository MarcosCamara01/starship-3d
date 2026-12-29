import type { Group, Object3D, Vector3 } from "three";
import type { LabelText } from "./i18n";

export const TABS = ["exterior", "interior", "mechanics", "exploded", "controls"] as const;
export type Tab = (typeof TABS)[number];

export type VehicleFocus = "stack" | "ship" | "booster";
export type InteriorView = "payload" | "tanks" | "engines";
export type Display = "closed" | "cutaway" | "exploded";
export type Placement = "context" | "isolated";
export type EngineGroup = "all" | "center" | "inner" | "outer";

/** Axial slices of the vehicle, bottom to top. Each one slides as a unit in the exploded view. */
export const SECTION_IDS = [
  "boosterAft",
  "boosterLox",
  "boosterCh4",
  "boosterFwd",
  "hotStage",
  "shipAft",
  "shipLox",
  "shipCh4",
  "shipBay",
  "shipNose",
] as const;
export type SectionId = (typeof SECTION_IDS)[number];

export const ASSEMBLY_IDS = [
  "raptor3",
  "rvac",
  "turbopump",
  "cluster",
  "flapDrive",
  "gridFin",
  "tps",
  "hotStage",
  "pez",
] as const;
export type AssemblyId = (typeof ASSEMBLY_IDS)[number];

/** Catalogue order: index 0 is plate 01 / 24. */
export const PART_IDS = [
  "nose",
  "payloadBay",
  "pez",
  "fwdFlaps",
  "aftFlaps",
  "flapDrive",
  "tps",
  "shipCh4",
  "shipCommonDome",
  "shipLox",
  "shipEngineBay",
  "rvac",
  "hotStage",
  "gridFin",
  "catchPins",
  "boosterCh4",
  "boosterLox",
  "cluster",
  "raptor3",
  "turbopump",
  "preburners",
  "chamber",
  "nozzle",
  "tvc",
] as const;
export type PartId = (typeof PART_IDS)[number];

/**
 * Everything a model needs to pose itself for one rendered frame.
 * Models are pure functions of this record: they keep no clocks and no easing of their own.
 */
export interface SimFrame {
  /** Simulation seconds, already scaled by slow motion. */
  time: number;
  /** 0 = stopped, 1 = full spool. */
  spool: number;
  /** Eased throttle, MIN_THROTTLE to 1. */
  throttle: number;
  /** spool x throttle, 0 to 1. Drives glow and plume strength. */
  power: number;
  /** Turbopump shaft angle in radians. Unwrapped, so gear ratios stay continuous. */
  shaftAngle: number;
  /** Engine tilt about the x and z axes, radians. Combined magnitude never exceeds GIMBAL_LIMIT. */
  gimbalX: number;
  gimbalZ: number;
  /** Flap deflection, radians. 0 = fully open, positive folds leeward. */
  flaps: number;
  /** Grid fin steering about the fin shaft, radians. */
  gridFins: number;
  /** Hot-staging sequence, 0 to 1. `stagingTravel` turns it into travel, which starts when the clamps let go. */
  stageSep: number;
  /** Re-entry thermal overlay, 0 to 1. */
  thermal: number;
  /** Eased exploded amount, 0 to 1. */
  explode: number;
  /** Eased cutaway amount, 0 to 1. */
  cut: number;
  /** Plume visibility per stage, 0 to 1, already multiplied by power. */
  shipPlume: number;
  boosterPlume: number;
  /** 1 once the booster burns on its center three for staging, 0 with every engine lit. */
  cutback: number;
  /** Satellites deployed. The fraction is the one on its way out. */
  deploy: number;
  engineGroup: EngineGroup;
}

/** A callout. The leader line follows `object`, so labels track exploded and moving parts. */
export interface LabelAnchor {
  text: LabelText;
  object: Object3D;
  /** Offset in the object's local space. */
  local: Vector3;
  /** Outward direction in world space. When given, the callout hides on the far side. */
  normal?: Vector3;
}

export interface Assembly {
  root: Group;
  labels: LabelAnchor[];
  update(frame: SimFrame): void;
  /** Sub-regions that catalogue parts zoom to, e.g. "chamber" inside raptor3. Framed by bounds. */
  focus: Partial<Record<PartId, Object3D[]>>;
  /** Default viewing direction in degrees. Azimuth 0 looks from +z, 90 from +x. */
  view: { azimuth: number; elevation: number };
  /** Replaces `view` while sectioned, when the cut reads better from elsewhere. */
  cutawayView?: { azimuth: number; elevation: number };
}

/** Where a catalogue part lives on the full vehicle. Position is local to `object`. */
export interface VehicleAnchor {
  part: PartId;
  object: Object3D;
  local: Vector3;
  /** Alternate local position once the leeward hull panel opens (cutaway or exploded). */
  openLocal?: Vector3;
  /** Outward direction in vehicle space, used to hide hotspots on the far side. */
  normal: Vector3;
  /** Metres of vehicle to keep in frame around the anchor. */
  radius: number;
  /** True (default) for internal parts whose cutaway aims at the vehicle axis; false for exterior parts. */
  interior?: boolean;
  /** Optional azimuth and elevation overrides (degrees) when framing this part in context. */
  contextView?: { azimuth?: number; elevation?: number; cutElevation?: number };
}
