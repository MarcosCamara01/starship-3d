import { PART_IDS, type AssemblyId, type Display, type PartId, type Placement, type SectionId } from "./types";

export const CATEGORIES = [
  "structure",
  "payload",
  "aerodynamics",
  "thermal",
  "propellant",
  "propulsion",
  "recovery",
] as const;
export type Category = (typeof CATEGORIES)[number];

/** What `Isolated` shows: a dedicated mechanical assembly, or slices lifted out of the vehicle. */
export type IsolatedView =
  | { kind: "assembly"; id: AssemblyId }
  | { kind: "sections"; ids: readonly [SectionId, ...SectionId[]] };

/** Structure only. The text of each plate lives in src/i18n. */
export interface Part {
  category: Category;
  related: readonly PartId[];
  isolated: IsolatedView;
  open: { placement: Placement; display: Display };
  /** Shows the PROPELLANT PATH diagram. */
  propellantPath: boolean;
  /** Shows the "Turn turbopump by hand" slider. */
  handTurn: boolean;
}

const asm = (id: AssemblyId): IsolatedView => ({ kind: "assembly", id });
const slices = (...ids: [SectionId, ...SectionId[]]): IsolatedView => ({ kind: "sections", ids });
const isolatedCut = { placement: "isolated", display: "cutaway" } as const;
const isolatedClosed = { placement: "isolated", display: "closed" } as const;
const contextClosed = { placement: "context", display: "closed" } as const;
const contextCut = { placement: "context", display: "cutaway" } as const;

export const PARTS: Record<PartId, Part> = {
  nose: {
    category: "structure",
    related: ["fwdFlaps", "payloadBay", "tps", "shipCh4"],
    isolated: slices("shipNose"),
    open: contextCut,
    propellantPath: false,
    handTurn: false,
  },
  payloadBay: {
    category: "payload",
    related: ["pez", "nose", "shipCh4"],
    isolated: slices("shipBay"),
    open: contextCut,
    propellantPath: false,
    handTurn: false,
  },
  pez: {
    category: "payload",
    related: ["payloadBay", "nose", "shipCh4"],
    isolated: asm("pez"),
    open: isolatedCut,
    propellantPath: false,
    handTurn: false,
  },
  fwdFlaps: {
    category: "aerodynamics",
    related: ["aftFlaps", "flapDrive", "tps", "nose"],
    isolated: slices("shipNose"),
    open: contextClosed,
    propellantPath: false,
    handTurn: false,
  },
  aftFlaps: {
    category: "aerodynamics",
    related: ["fwdFlaps", "flapDrive", "shipEngineBay", "tps"],
    isolated: slices("shipAft", "shipLox"),
    open: contextClosed,
    propellantPath: false,
    handTurn: false,
  },
  flapDrive: {
    category: "aerodynamics",
    related: ["fwdFlaps", "aftFlaps", "gridFin"],
    isolated: asm("flapDrive"),
    open: isolatedCut,
    propellantPath: false,
    handTurn: false,
  },
  tps: {
    category: "thermal",
    related: ["nose", "fwdFlaps", "aftFlaps", "shipLox"],
    isolated: asm("tps"),
    open: isolatedCut,
    propellantPath: false,
    handTurn: false,
  },
  shipCh4: {
    category: "propellant",
    related: ["shipCommonDome", "shipLox", "payloadBay", "boosterCh4"],
    isolated: slices("shipCh4"),
    open: contextCut,
    propellantPath: false,
    handTurn: false,
  },
  shipCommonDome: {
    category: "propellant",
    related: ["shipCh4", "shipLox", "boosterCh4"],
    isolated: slices("shipLox", "shipCh4"),
    open: isolatedCut,
    propellantPath: false,
    handTurn: false,
  },
  shipLox: {
    category: "propellant",
    related: ["shipCommonDome", "shipCh4", "shipEngineBay", "boosterLox"],
    isolated: slices("shipLox"),
    open: contextCut,
    propellantPath: false,
    handTurn: false,
  },
  shipEngineBay: {
    category: "propulsion",
    related: ["rvac", "raptor3", "shipLox", "aftFlaps"],
    isolated: slices("shipAft"),
    open: isolatedCut,
    propellantPath: true,
    handTurn: false,
  },
  rvac: {
    category: "propulsion",
    related: ["raptor3", "shipEngineBay", "nozzle", "chamber"],
    isolated: asm("rvac"),
    open: isolatedClosed,
    propellantPath: true,
    handTurn: true,
  },
  hotStage: {
    category: "structure",
    related: ["shipEngineBay", "boosterCh4", "catchPins", "gridFin"],
    isolated: asm("hotStage"),
    open: isolatedClosed,
    propellantPath: false,
    handTurn: false,
  },
  gridFin: {
    category: "recovery",
    related: ["catchPins", "boosterCh4", "hotStage", "flapDrive"],
    isolated: asm("gridFin"),
    open: isolatedClosed,
    propellantPath: false,
    handTurn: false,
  },
  catchPins: {
    category: "recovery",
    related: ["gridFin", "hotStage", "boosterCh4"],
    isolated: slices("boosterFwd"),
    open: contextClosed,
    propellantPath: false,
    handTurn: false,
  },
  boosterCh4: {
    category: "propellant",
    related: ["boosterLox", "gridFin", "shipCh4", "hotStage"],
    isolated: slices("boosterCh4", "boosterFwd"),
    open: contextCut,
    propellantPath: false,
    handTurn: false,
  },
  boosterLox: {
    category: "propellant",
    related: ["boosterCh4", "cluster", "shipLox"],
    isolated: slices("boosterLox"),
    open: contextCut,
    propellantPath: false,
    handTurn: false,
  },
  cluster: {
    category: "propulsion",
    related: ["raptor3", "tvc", "boosterLox", "shipEngineBay"],
    isolated: asm("cluster"),
    open: isolatedClosed,
    propellantPath: true,
    handTurn: false,
  },
  raptor3: {
    category: "propulsion",
    related: ["turbopump", "preburners", "chamber", "cluster"],
    isolated: asm("raptor3"),
    open: isolatedCut,
    propellantPath: true,
    handTurn: true,
  },
  turbopump: {
    category: "propulsion",
    related: ["preburners", "raptor3", "chamber"],
    isolated: asm("turbopump"),
    open: isolatedCut,
    propellantPath: true,
    handTurn: true,
  },
  preburners: {
    category: "propulsion",
    related: ["turbopump", "chamber", "raptor3"],
    isolated: asm("raptor3"),
    open: isolatedCut,
    propellantPath: true,
    handTurn: true,
  },
  chamber: {
    category: "propulsion",
    related: ["preburners", "nozzle", "raptor3", "turbopump"],
    isolated: asm("raptor3"),
    open: isolatedCut,
    propellantPath: true,
    handTurn: true,
  },
  nozzle: {
    category: "propulsion",
    related: ["chamber", "rvac", "raptor3", "tvc"],
    isolated: asm("raptor3"),
    open: isolatedCut,
    propellantPath: true,
    handTurn: true,
  },
  tvc: {
    category: "propulsion",
    related: ["raptor3", "cluster", "shipEngineBay", "nozzle"],
    isolated: asm("raptor3"),
    open: isolatedClosed,
    propellantPath: true,
    handTurn: true,
  },
};

export const partNumber = (id: PartId): string => String(PART_IDS.indexOf(id) + 1).padStart(2, "0");

export function stepPart(id: PartId, delta: 1 | -1): PartId {
  const next = (PART_IDS.indexOf(id) + delta + PART_IDS.length) % PART_IDS.length;
  return PART_IDS[next] ?? id;
}
