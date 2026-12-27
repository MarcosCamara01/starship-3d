import { Vector3, type Object3D } from "three";
import { BOOSTER_ENGINES, DOWNCOMER_RADIUS, HEADER, LOX_FLOOR, RADIUS, SECTION_SPAN, shipOuterRadius } from "../../dimensions";
import type { LabelText } from "../../i18n";
import type { LabelAnchor, PartId, SectionId, VehicleAnchor } from "../../types";
import { polar } from "../kit";
import { FIN_AZIMUTHS, FIN_Y, PIN_Y, type Booster } from "./booster";
import { AFT_FLAP, flapCentre, FORWARD_FLAP } from "./flaps";
import { degrees, INNER_RADIUS, type Section } from "./section";
import { DECK, FIRST } from "./payload";
import type { Ship } from "./ship";

interface SkinSpot {
  section: SectionId;
  /** Azimuth in degrees from windward. */
  at: number;
  y: number;
  /** Default: on the hull. */
  r?: number;
  radius: number;
}

/** Internal parts sit near the edge of the leeward opening, where both the closed and the cut view see them. */
const SPOTS: Record<Exclude<PartId, "fwdFlaps" | "aftFlaps">, SkinSpot> = {
  nose: { section: "shipNose", at: 74, y: (HEADER.lox.y + HEADER.ch4.y) / 2, radius: 6.6 },
  payloadBay: { section: "shipBay", at: 134, y: 107.6, radius: 6.4 },
  pez: { section: "shipBay", at: 172, y: FIRST, radius: 4.6 },
  flapDrive: { section: "shipLox", at: 103, y: 80.4, r: RADIUS + 0.75, radius: 4 },
  tps: { section: "shipCh4", at: 22, y: 100.4, r: RADIUS + 0.05, radius: 4 },
  shipCh4: { section: "shipCh4", at: 132, y: 96.6, radius: 7.6 },
  shipCommonDome: { section: "shipLox", at: 118, y: SECTION_SPAN.shipLox[1], radius: 5.4 },
  shipLox: { section: "shipLox", at: 136, y: 85.2, radius: 8 },
  shipEngineBay: { section: "shipAft", at: 140, y: 75, radius: 5.4 },
  rvac: { section: "shipAft", at: 10, y: 72.2, r: RADIUS + 0.05, radius: 5 },
  hotStage: { section: "hotStage", at: 48, y: 70.1, radius: 5.4 },
  gridFin: { section: "boosterFwd", at: 60, y: FIN_Y, r: RADIUS + 2.9, radius: 4.4 },
  catchPins: { section: "boosterFwd", at: 90, y: PIN_Y, r: RADIUS + 0.75, radius: 2.6 },
  boosterCh4: { section: "boosterCh4", at: 138, y: 51, radius: 13.5 },
  boosterLox: { section: "boosterLox", at: 130, y: 22, radius: 16.5 },
  cluster: { section: "boosterAft", at: 78, y: 4.6, r: RADIUS + 0.06, radius: 6 },
  raptor3: { section: "boosterAft", at: 54, y: 0.5, radius: 3 },
  turbopump: { section: "boosterAft", at: 18, y: 2.3, r: RADIUS + 0.06, radius: 3 },
  preburners: { section: "boosterAft", at: 36, y: 2.9, r: RADIUS + 0.06, radius: 3 },
  chamber: { section: "boosterAft", at: 108, y: 1.7, r: RADIUS + 0.06, radius: 3 },
  nozzle: { section: "boosterAft", at: 162, y: 0.4, radius: 3 },
  tvc: { section: "boosterAft", at: 126, y: 3.1, r: RADIUS + 0.06, radius: 3 },
};

export function createAnchors(find: (id: SectionId) => Section, ship: Ship): VehicleAnchor[] {
  const skin = Object.entries(SPOTS).map(([part, { section, at, y, r, radius }]): VehicleAnchor => ({
    part: part as PartId,
    object: find(section).group,
    local: polar(degrees(at), r ?? shipOuterRadius(y), y),
    normal: polar(degrees(at), 1),
    radius,
  }));
  return [
    ...skin,
    { part: "fwdFlaps", object: ship.forwardFlap, local: flapCentre(FORWARD_FLAP), normal: polar(degrees(90), 1), radius: 4.6 },
    { part: "aftFlaps", object: ship.aftFlap, local: flapCentre(AFT_FLAP), normal: polar(degrees(90), 1), radius: 6.6 },
  ];
}

export function createLabels(find: (id: SectionId) => Section, ship: Ship, booster: Booster): LabelAnchor[] {
  const on = (text: LabelText, object: Object3D, at: number, r: number, y: number): LabelAnchor => ({
    text,
    object,
    local: polar(degrees(at), r, y),
  });
  /** On the outer skin, so it hides when the hull turns away. */
  const skin = (text: LabelText, object: Object3D, at: number, r: number, y: number): LabelAnchor => ({
    ...on(text, object, at, r, y),
    normal: polar(degrees(at), 1),
  });
  const outer = (id: SectionId) => find(id).group;
  const inner = (id: SectionId) => find(id).interior;
  const wall = INNER_RADIUS - 0.1;
  const shield = (i: number) => ship.shields[i] ?? ship.engineNotes;
  const finAt = ((FIN_AZIMUTHS[1] ?? 0) * 180) / Math.PI;
  const { inner: middleRing, gimbalY } = BOOSTER_ENGINES;
  return [
    on("LOX Header Tank", inner("shipNose"), 152, HEADER.lox.r, HEADER.lox.y),
    on("CH4 Header Tank", inner("shipNose"), 196, HEADER.ch4.r, HEADER.ch4.y),
    on("Header Tank Struts", inner("shipNose"), 238, 1.98, 119.2),
    on("Header Feed Lines", inner("shipNose"), 316, 3.25, 111.4),
    on("Nose Ring Frames", inner("shipNose"), 252, 3.98, 113.65),
    skin("Ogive Steel Shell", outer("shipNose"), 124, shipOuterRadius(118), 118),
    { text: "Forward Flap", object: ship.forwardFlap, local: flapCentre(FORWARD_FLAP) },
    skin("Heat-Shield Tiles", shield(4), 86, shipOuterRadius(116), 116),

    on("Starlink V3 Satellites", inner("shipBay"), 176, 2.15, 107.4),
    on("Pez Rack & Chain Drive", inner("shipBay"), 238, 3.83, 108.6),
    on("Payload Bay Deck", inner("shipBay"), 232, 4, DECK),
    on("Avionics Cabinets", inner("shipBay"), 300, 3.95, 109.7),
    on("Slot Door", find("shipBay").leeward, 180, RADIUS, FIRST + 0.1),
    skin("Ship Catch Fitting", outer("shipBay"), 112, RADIUS + 0.78, SECTION_SPAN.shipBay[1] - 1.75),
    skin("Attitude Thrusters", find("shipBay").leeward, 137, RADIUS + 0.23, SECTION_SPAN.shipBay[1] - 2.55),
    skin("Ship Quick Disconnect", find("shipAft").leeward, 180, RADIUS + 0.24, SECTION_SPAN.shipAft[0] + 2.35),
    skin("Lift Point", outer("shipBay"), 112, RADIUS + 0.4, 109.7),

    on("Slosh Baffles", inner("shipCh4"), 236, 3.6, 97.95),
    on("Ring Frames & Stringers", inner("shipCh4"), 252, wall, 95.2),
    on("Methane Tank Dome", inner("shipCh4"), 130, 3.2, 103.4),
    skin("Tiled Windward Side", shield(2), 86, RADIUS + 0.05, 97),

    on("Common Dome", inner("shipLox"), 129, 3.6, 92.2),
    on("CH4 Transfer Tube", inner("shipLox"), 180, DOWNCOMER_RADIUS.ship, 84.1),
    on("Slosh Baffles", inner("shipLox"), 236, 3.6, 85.1),
    on("LOX Header Line", inner("shipLox"), 316, 3.25, 88),
    on("LOX Sump & Vortex Vanes", inner("shipLox"), 200, 1, 77.75),
    on("Cable Raceway", find("shipLox").leeward, 214, RADIUS + 0.15, 87.6),

    { text: "Aft Flap", object: ship.aftFlap, local: flapCentre(AFT_FLAP) },
    { text: "Flap Hinge Barrel", object: ship.aftFlap, local: new Vector3(0, 7.2, 0) },
    on("Thrust Cone", inner("shipAft"), 210, 3.9, 77.2),
    on("COPV Bottles", inner("shipAft"), 291, 3.8, 74.6),
    { text: "Sea-Level Raptor", object: ship.engineNotes, local: polar(Math.PI, 1.3, 73.1) },
    { text: "Raptor Vacuum", object: ship.engineNotes, local: polar(degrees(230), 3.5, 72.2) },
    on("Propellant Ring Mains", inner("shipAft"), 190, 2.1, 76.1),

    skin("Vented Truss", outer("hotStage"), 130, RADIUS, 70.1),
    skin("Blast Dome", outer("hotStage"), 146, 3.4, 70.17),

    skin("Grid Fin", outer("boosterFwd"), finAt, RADIUS + 2.4, FIN_Y),
    on("Fin Gearbox", inner("boosterFwd"), 240, 3.3, FIN_Y),
    skin("Catch Pin", outer("boosterFwd"), 90, RADIUS + 0.6, PIN_Y),
    skin("External Stringers", outer("boosterFwd"), 127, RADIUS + 0.06, 68.4),
    on("Pressurant Bottles", inner("boosterFwd"), 324, 3.5, 65.9),

    on("Methane Tank Dome", inner("boosterCh4"), 129, 3.4, 64.8),
    on("Ring Frames & Stringers", inner("boosterCh4"), 252, wall, 54.4),
    on("Slosh Baffles", inner("boosterCh4"), 234, 3.65, 48.1),

    on("Common Dome", inner("boosterLox"), 129, 3.5, 38.7),
    on("CH4 Downcomer", inner("boosterLox"), 180, DOWNCOMER_RADIUS.booster, 24.6),
    on("Downcomer Braces", inner("boosterLox"), 242, 2.4, 28.35),
    on("Slosh Baffles", inner("boosterLox"), 234, 3.65, 19.2),
    on("Landing LOX Tank", inner("boosterLox"), 126, 2.45, LOX_FLOOR.booster + 1.4),
    on("LOX Sump", inner("boosterLox"), 180, 1.3, 4.62),

    on("CH4 Manifold", inner("boosterAft"), 180, 2.3, 4.05),
    skin("COPV Chine", outer("boosterAft"), 120, RADIUS + 0.4, 5),
    { text: "Outer Ring, 20 Fixed", object: booster.engines, local: polar(degrees(126), BOOSTER_ENGINES.outer.radius + 0.5, 0.5) },
    { text: "Inner 13, Gimballed", object: booster.engineNotes, local: polar(Math.PI, middleRing.radius, gimbalY - 2.6) },
  ];
}
