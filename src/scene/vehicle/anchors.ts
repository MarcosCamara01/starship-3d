import { Vector3, type Object3D } from "three";
import { BOOSTER_ENGINES, DOWNCOMER_RADIUS, HEADER, LOX_FLOOR, RADIUS, SECTION_SPAN, shipOuterRadius } from "../../dimensions";
import type { LabelText } from "../../i18n";
import type { LabelAnchor, PartId, SectionId, VehicleAnchor } from "../../types";
import { polar } from "../kit";
import { CATCH_Y, FIN_Y, type Booster } from "./booster";
import { AFT_FLAP, flapCentre, FORWARD_FLAP } from "./flaps";
import { degrees, INNER_RADIUS, type Section } from "./section";
import { DECK, FIRST } from "./payload";
import { CATCH_PIN_Y, DOCKING, LIFT_POINT_Y, QUICK_DISCONNECT_Y, RACEWAYS, THRUSTERS, TRANSFER_PORT_Y, type Ship } from "./ship";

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
  nose: { section: "shipNose", at: 74, y: (HEADER.loxCone.baseY + HEADER.ch4.y) / 2, radius: 6.6 },
  payloadBay: { section: "shipBay", at: 134, y: 109.2, radius: 6.4 },
  pez: { section: "shipBay", at: 172, y: FIRST, radius: 4.6 },
  flapDrive: { section: "shipLox", at: 90, y: 81.6, r: RADIUS + 0.75, radius: 4 },
  tps: { section: "shipCh4", at: 22, y: 102.4, r: RADIUS + 0.05, radius: 4 },
  shipCh4: { section: "shipCh4", at: 132, y: 98.8, radius: 7.6 },
  shipCommonDome: { section: "shipLox", at: 118, y: SECTION_SPAN.shipLox[1], radius: 5.4 },
  shipLox: { section: "shipLox", at: 136, y: 86.6, radius: 8 },
  shipEngineBay: { section: "shipAft", at: 140, y: 76, radius: 5.4 },
  rvac: { section: "shipAft", at: 10, y: 73.4, r: RADIUS + 0.05, radius: 5 },
  hotStage: { section: "hotStage", at: 48, y: 71.1, radius: 5.4 },
  gridFin: { section: "boosterFwd", at: 90, y: FIN_Y, r: RADIUS + 3.6, radius: 5 },
  catchPins: { section: "boosterFwd", at: 90, y: CATCH_Y, r: RADIUS + 0.72, radius: 3 },
  boosterCh4: { section: "boosterCh4", at: 138, y: 55.5, radius: 12 },
  boosterLox: { section: "boosterLox", at: 130, y: 25, radius: 20 },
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
  const { inner: middleRing, gimbalY } = BOOSTER_ENGINES;
  return [
    on("LOX Header Tank", inner("shipNose"), 152, 1.8, 122.6),
    on("CH4 Header Tank", inner("shipNose"), 196, HEADER.ch4.r, HEADER.ch4.y),
    on("Header Tank Struts", inner("shipNose"), 238, 2.4, 118.55),
    on("Header Feed Lines", inner("shipNose"), 316, 3.25, 113.2),
    on("Nose Ring Frames", inner("shipNose"), 252, 3.98, 115.3),
    skin("Ogive Steel Shell", outer("shipNose"), 124, shipOuterRadius(119.4), 119.4),
    { text: "Forward Flap", object: ship.forwardFlap, local: flapCentre(FORWARD_FLAP) },
    skin("Heat-Shield Tiles", shield(4), 86, shipOuterRadius(117.4), 117.4),

    on("Starlink V3 Satellites", inner("shipBay"), 176, 2.15, 109.6),
    on("Pez Rack & Chain Drive", inner("shipBay"), 238, 3.83, 110.6),
    on("Payload Bay Deck", inner("shipBay"), 232, 4, DECK),
    on("Avionics Cabinets", inner("shipBay"), 300, 3.95, 111.4),
    on("Slot Door", find("shipBay").leeward, 180, RADIUS, FIRST + 0.1),
    skin("Ship Catch Fitting", outer("shipBay"), 112, RADIUS + 0.68, CATCH_PIN_Y),
    skin("Attitude Thrusters", find("shipBay").leeward, THRUSTERS.azimuths[0], RADIUS + 0.04, THRUSTERS.y),
    skin("Ship Quick Disconnect", find("shipAft").leeward, 180, RADIUS + 0.24, QUICK_DISCONNECT_Y),
    skin("Docking Drogue", find("shipAft").leeward, DOCKING.aft.azimuths[0], RADIUS + 0.16, DOCKING.aft.y),
    skin("Docking Drogue", find("shipBay").leeward, DOCKING.bay.azimuths[1], RADIUS + 0.16, DOCKING.bay.y),
    skin("Propellant Transfer Port", find("shipAft").leeward, 180, RADIUS + 0.2, TRANSFER_PORT_Y),
    skin("Lift Point", outer("shipBay"), 112, RADIUS + 0.4, LIFT_POINT_Y),

    on("Slosh Baffles", inner("shipCh4"), 236, 3.6, 97.75),
    on("Ring Frames & Stringers", inner("shipCh4"), 252, wall, 96.9),
    on("Methane Tank Dome", inner("shipCh4"), 130, 3.2, 106.6),
    skin("Tiled Windward Side", shield(2), 86, RADIUS + 0.05, 99),

    on("Common Dome", inner("shipLox"), 129, 3.6, 94.1),
    on("CH4 Transfer Tube", inner("shipLox"), 180, DOWNCOMER_RADIUS.ship, 84.9),
    on("Slosh Baffles", inner("shipLox"), 236, 3.6, 85.85),
    on("LOX Header Line", inner("shipLox"), 316, 3.25, 89.2),
    on("LOX Sump & Vortex Vanes", inner("shipLox"), 200, 1, 78.35),
    on("Cable Raceway", find("shipLox").leeward, RACEWAYS[1], RADIUS + 0.24, 89),

    { text: "Aft Flap", object: ship.aftFlap, local: flapCentre(AFT_FLAP) },
    { text: "Flap Hinge Barrel", object: ship.aftFlap, local: new Vector3(0, 7.2, 0) },
    on("Thrust Cone", inner("shipAft"), 210, 3.9, 78.15),
    on("COPV Bottles", inner("shipAft"), 291, 3.8, 75.5),
    { text: "Sea-Level Raptor", object: ship.engineNotes, local: polar(Math.PI, 1.3, 74.1) },
    { text: "Raptor Vacuum", object: ship.engineNotes, local: polar(degrees(230), 3.5, 73.2) },
    on("Propellant Ring Mains", inner("shipAft"), 190, 2.1, 77.05),

    skin("Vented Truss", outer("hotStage"), 130, RADIUS, 71.1),
    skin("Blast Dome", outer("hotStage"), 122, 3.4, 71.4),

    skin("Grid Fin", outer("boosterFwd"), 90, RADIUS + 3.2, FIN_Y),
    on("Internal Fin Drive", inner("boosterFwd"), 270, 3.2, FIN_Y + 0.5),
    skin("Integrated Catch Point", outer("boosterFwd"), 90, RADIUS + 0.65, CATCH_Y),
    skin("External Stringers", outer("boosterLox"), 127, RADIUS + 0.1, SECTION_SPAN.boosterLox[1] - 0.8),
    on("Methane Tank Dome", inner("boosterFwd"), 129, 3.4, 71.3),

    on("Ring Frames & Stringers", inner("boosterCh4"), 252, wall, 58.6),
    on("Slosh Baffles", inner("boosterCh4"), 234, 3.65, 53.5),

    on("Common Dome", inner("boosterLox"), 129, 3.5, 47.5),
    on("CH4 Downcomer", inner("boosterLox"), 180, DOWNCOMER_RADIUS.booster, 26.6),
    on("Downcomer Braces", inner("boosterLox"), 242, 2.7, 31.77),
    on("Slosh Baffles", inner("boosterLox"), 234, 3.65, 18.8),
    on("Landing LOX Tank", inner("boosterLox"), 126, 2.45, LOX_FLOOR.booster + 1.4),
    on("LOX Sump", inner("boosterLox"), 135, 2, 4.6),

    on("CH4 Manifold", inner("boosterAft"), 180, 2.3, 4.05),
    skin("COPV Chine", outer("boosterLox"), 59, RADIUS + 1, 14),
    { text: "Outer Ring, 20 Fixed", object: booster.engines, local: polar(degrees(126), BOOSTER_ENGINES.outer.radius + 0.5, 0.5) },
    { text: "Inner 13, Gimballed", object: booster.engineNotes, local: polar(Math.PI, middleRing.radius, gimbalY - 2.6) },
  ];
}
