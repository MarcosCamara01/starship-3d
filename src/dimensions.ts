import type { SectionId } from "./types";

/**
 * All lengths in metres. The vehicle axis is +y and the booster engine exit plane is y = 0.
 * Azimuth phi follows three.js LatheGeometry: 0 = +z (windward, tiled), PI = -z (leeward, bare steel),
 * PI/2 = +x. Flaps sit near +x and -x.
 */
export const RADIUS = 4.5;
export const WALL = 0.05;
export const RING_HEIGHT = 1.83;
/** Height of a girth weld, modulo RING_HEIGHT. On Booster 23 one lies 1.6 m above the black band. */
export const RING_WELD = 1.06;
export const DOME_HEIGHT = 2;

export const BOOSTER_HEIGHT = 72.3;
export const SHIP_HEIGHT = 52.1;
export const STACK_HEIGHT = BOOSTER_HEIGHT + SHIP_HEIGHT;

/** Shell extents in vehicle space, [bottom, top]. */
export const SECTION_SPAN: Record<SectionId, readonly [number, number]> = {
  boosterAft: [2.75, 5.75],
  boosterLox: [5.75, 46.25],
  boosterCh4: [46.25, 62.6],
  /** Upper end of the methane tank, with the grid-fin drives inside it. */
  boosterFwd: [62.6, 70],
  /** Truss over the methane dome, welded to the booster. */
  hotStage: [70, 72.3],
  shipAft: [72.3, 78.6],
  shipLox: [78.6, 93],
  shipCh4: [93, 105.2],
  shipBay: [105.2, 112.2],
  shipNose: [112.2, 124.4],
};

/**
 * Rims of the aft domes, which close the oxygen tanks at the bottom. `scripts/volumes.mjs` integrates
 * the tanks between these domes and holds them to the propellant masses on the plates.
 */
export const LOX_FLOOR = { booster: 5.95, ship: 79.2 } as const;
/**
 * Methane pipes through the oxygen tanks, outer radius. SpaceX compares the V3 booster tube with a
 * Falcon 9 first stage, and about 3 m is the reported width.
 */
export const DOWNCOMER_RADIUS = { booster: 1.5, ship: 0.3 } as const;
/** [radius, y] down the outside of the booster tube, where it narrows from full width to the engine manifold. */
export const DOWNCOMER_NECK = [[DOWNCOMER_RADIUS.booster, 5], [1.34, 4.82], [0.78, 4.3], [0.62, 4.14]] as const;
/**
 * Landing propellant in the nose, in the same 3.6 to 1 mass ratio as the main tanks. The oxygen fills a
 * cone that follows the ogive `wallInset` inside the outer skin, closed below by a shallow dome.
 */
export const HEADER = {
  loxCone: { baseY: 121.67, tipY: 124.25, wallInset: 0.14, domeRise: 0.45 },
  ch4: { y: 118.2, r: 1.62 },
} as const;

export const SHIP_SECTIONS: readonly SectionId[] = ["shipAft", "shipLox", "shipCh4", "shipBay", "shipNose"];
export const BOOSTER_SECTIONS: readonly SectionId[] = [
  "boosterAft",
  "boosterLox",
  "boosterCh4",
  "boosterFwd",
  "hotStage",
];

/** Vertical travel of each section at 100 % separation, metres. Monotonic, so slices never cross. */
const EXPLODE_LIFT: Record<SectionId, number> = {
  boosterAft: 0,
  boosterLox: 7,
  boosterCh4: 13,
  boosterFwd: 19,
  hotStage: 25,
  shipAft: 34,
  shipLox: 42,
  shipCh4: 48,
  shipBay: 54,
  shipNose: 60,
};
const STAGE_SEP_LIFT = 16;

/**
 * Hot staging along the separation slider, 0 to 1. The booster drops to its center engines, the ship
 * lights while it is still clamped and vents through the truss, and only then do the clamps let go.
 */
export const STAGING = { cutback: 0.01, ignition: 0.06, release: 0.15 } as const;
/** Share of the stage travel done, 0 while the clamps hold. */
export const stagingTravel = (stageSep: number): number =>
  Math.max(0, (stageSep - STAGING.release) / (1 - STAGING.release));

export function sectionLift(id: SectionId, explode: number, stageSep: number): number {
  const sep = SHIP_SECTIONS.includes(id) ? STAGE_SEP_LIFT * stagingTravel(stageSep) : 0;
  return EXPLODE_LIFT[id] * explode + sep;
}

/** Ogive outer radius. `y` is vehicle space; constant below the nose section. */
export function shipOuterRadius(y: number): number {
  const [base, tip] = SECTION_SPAN.shipNose;
  const t = Math.min(1, Math.max(0, (y - base) / (tip - base)));
  return RADIUS * Math.pow(1 - Math.pow(t, 1.75), 0.62);
}

/** The cutaway opening on the vehicle: leeward, between the flaps and between the grid fins. */
export const VEHICLE_WEDGE = { center: Math.PI, width: (100 * Math.PI) / 180 } as const;

/** Gimbal pivot is the engine origin and the nozzle points along -y. */
export const RAPTOR = {
  length: 3.1,
  exitRadius: 0.65,
  throatRadius: 0.115,
  chamberRadius: 0.175,
  /** Local y stations, top to bottom. */
  y: { gimbal: 0, powerheadTop: -0.18, injector: -1.12, chamberBottom: -1.5, throat: -1.72, exit: -3.1 },
  /** LOX powerhead is coaxial with the chamber; the CH4 powerhead hangs beside it on +x. */
  loxPump: { radius: 0.25 },
  ch4Pump: { x: 0.43, top: -0.42, bottom: -1.42, radius: 0.15 },
} as const;

export const RVAC = {
  length: 4.3,
  exitRadius: 1.15,
} as const;

/** 8 degrees is the largest tilt that keeps the inner ten bells clear of the fixed outer twenty. */
export const GIMBAL_LIMIT = (8 * Math.PI) / 180;

export const BOOSTER_ENGINES = {
  gimbalY: 3.1,
  center: { count: 3, radius: 0.82 },
  inner: { count: 10, radius: 2.3 },
  /** Twenty 1.3 m bells need this circle to clear each other, so they reach past the 9 m hull below the skirt. */
  outer: { count: 20, radius: 4.17 },
} as const;

export const SHIP_ENGINES = {
  /** Vehicle-space y of every ship engine pivot. */
  gimbalY: 76.65,
  seaLevel: { count: 3, radius: 0.85, phase: Math.PI / 3 },
  vacuum: { count: 3, radius: 3.2, phase: 0 },
} as const;
