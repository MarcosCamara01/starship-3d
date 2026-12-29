import { Vector3, type Object3D } from "three";
import { BOOSTER_ENGINES, DOWNCOMER_RADIUS, HEADER, LOX_FLOOR, RADIUS, SECTION_SPAN, SHIP_ENGINES, shipOuterRadius } from "../../dimensions";
import type { LabelText } from "../../i18n";
import type { LabelAnchor, PartId, SectionId, VehicleAnchor } from "../../types";
import { polar } from "../kit";
import { CATCH_Y, FIN_Y, type Booster } from "./booster";
import { AFT_FLAP, flapCentre, FORWARD_FLAP } from "./flaps";
import { degrees, INNER_RADIUS, type Section } from "./section";
import { DECK, FIRST } from "./payload";
import { CATCH_PIN_Y, DOCKING, LIFT_POINT_Y, QUICK_DISCONNECT_Y, RACEWAYS, THRUSTERS, TRANSFER_PORT_Y, type Ship } from "./ship";

export function createAnchors(find: (id: SectionId) => Section, ship: Ship, booster: Booster): VehicleAnchor[] {
  const hull = (
    part: PartId,
    object: Object3D,
    at: number,
    y: number,
    radius: number,
    options: {
      r?: number;
      openLocal?: Vector3;
      interior?: boolean;
      contextView?: VehicleAnchor["contextView"];
    } = {},
  ): VehicleAnchor => ({
    part,
    object,
    local: polar(degrees(at), options.r ?? shipOuterRadius(y), y),
    normal: polar(degrees(at), 1),
    radius,
    ...(options.openLocal ? { openLocal: options.openLocal } : {}),
    ...(options.interior !== undefined ? { interior: options.interior } : {}),
    ...(options.contextView ? { contextView: options.contextView } : {}),
  });
  const outer = (id: SectionId) => find(id).group;
  const bOuter = BOOSTER_ENGINES.outer.radius;
  const bGimbal = BOOSTER_ENGINES.gimbalY;
  const sVac = SHIP_ENGINES.vacuum.radius;
  const sGimbal = SHIP_ENGINES.gimbalY;

  /**
   * In catalogue order. Internal parts sit beside the wedge that opens, at 126° or 234°, so they stay on the hull.
   * The rest spread around the vehicle, because markers closer than a fingertip hide each other.
   */
  return [
    hull("nose", outer("shipNose"), 20, 121.2, 6.6),
    hull("payloadBay", outer("shipBay"), 126, 109.2, 6.4, { r: RADIUS }),
    hull("pez", outer("shipBay"), 180, FIRST, 4.6, {
      r: RADIUS,
      openLocal: polar(degrees(176), 2.12, 109.2),
    }),
    {
      part: "fwdFlaps",
      object: ship.forwardFlap,
      local: flapCentre(FORWARD_FLAP),
      normal: polar(degrees(112), 1),
      radius: 4.6,
      interior: false,
      contextView: { azimuth: 56, elevation: 10 },
    },
    {
      part: "aftFlaps",
      object: ship.aftFlap,
      local: flapCentre(AFT_FLAP),
      normal: polar(degrees(90), 1),
      radius: 6.6,
      interior: false,
      contextView: { azimuth: 56, elevation: 10 },
    },
    hull("flapDrive", outer("shipAft"), 270, 74.2, 4, {
      r: RADIUS + 0.56,
      interior: false,
      contextView: { azimuth: 236, elevation: 10 },
    }),
    hull("tps", ship.shields[2] ?? outer("shipCh4"), 22, 102.4, 4, {
      r: RADIUS + 0.05,
      interior: false,
      contextView: { azimuth: 38, elevation: 10 },
    }),
    hull("shipCh4", outer("shipCh4"), 126, 98.8, 7.6, { r: RADIUS }),
    hull("shipCommonDome", outer("shipLox"), 234, SECTION_SPAN.shipLox[1], 5.4, { r: RADIUS }),
    hull("shipLox", outer("shipLox"), 126, 85.4, 8, { r: RADIUS }),
    hull("shipEngineBay", outer("shipAft"), 234, 77.6, 5.4, {
      r: RADIUS,
      contextView: { azimuth: 204, elevation: -26, cutElevation: 10 },
    }),
    hull("rvac", ship.engines, 120, sGimbal - 3.6, 5, {
      r: sVac + 0.95,
      contextView: { azimuth: 156, elevation: -32, cutElevation: -14 },
    }),
    hull("hotStage", outer("hotStage"), 324, 71.1, 5.4, { r: RADIUS }),
    hull("gridFin", outer("boosterFwd"), 90, FIN_Y, 5, {
      r: RADIUS + 3.6,
      interior: false,
      contextView: { azimuth: 66, elevation: 18 },
    }),
    hull("catchPins", outer("boosterFwd"), 270, CATCH_Y, 3, {
      r: RADIUS + 0.72,
      interior: false,
      contextView: { azimuth: 246, elevation: -12 },
    }),
    hull("boosterCh4", outer("boosterCh4"), 126, 55.5, 12, { r: RADIUS }),
    hull("boosterLox", outer("boosterLox"), 126, 25, 20, { r: RADIUS }),
    hull("cluster", outer("boosterAft"), 72, 5.1, 6, { r: RADIUS + 0.06 }),
    hull("raptor3", booster.engines, 36, bGimbal - 2.4, 3, { r: bOuter + 0.55 }),
    hull("turbopump", booster.engines, 108, bGimbal - 0.55, 3, { r: bOuter + 0.25 }),
    hull("preburners", booster.engines, 162, bGimbal - 0.85, 3, { r: bOuter + 0.25 }),
    hull("chamber", booster.engines, 216, bGimbal - 1.45, 3, { r: bOuter + 0.3 }),
    hull("nozzle", booster.engines, 288, bGimbal - 2.65, 3, { r: bOuter + 0.62 }),
    hull("tvc", booster.engines, 342, bGimbal - 0.25, 3, { r: bOuter + 0.2 }),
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
    skin("Heat-Shield Tiles", shield(4), 78, shipOuterRadius(121.6), 121.6),

    on("Starlink V3 Satellites", inner("shipBay"), 176, 2.15, 109.6),
    on("Pez Rack & Chain Drive", inner("shipBay"), 238, 3.83, 110.6),
    on("Payload Bay Deck", inner("shipBay"), 232, 4, DECK),
    on("Avionics Cabinets", inner("shipBay"), 300, 3.95, 111.4),
    skin("Slot Door", find("shipBay").leeward, 180, RADIUS, FIRST + 0.1),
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
    { text: "Flap Hinge Barrel", object: ship.aftFlap, local: new Vector3(0, 7.2, -0.24), normal: polar(degrees(165), 1) },
    on("Thrust Cone", inner("shipAft"), 210, 3.9, 77.78),
    on("COPV Bottles", inner("shipAft"), 291, 3.8, 75.5),
    { text: "Sea-Level Raptor", object: ship.engineNotes, local: polar(Math.PI, 1.3, 74.1) },
    { text: "Raptor Vacuum", object: ship.engineNotes, local: polar(degrees(230), 3.5, 73.2) },
    on("Propellant Ring Mains", inner("shipAft"), 190, 2.1, 77.05),

    skin("Vented Truss", outer("hotStage"), 121.6, 4.47, 71.1),
    skin("Blast Dome", outer("hotStage"), 122, 3.4, 71.4),

    skin("Grid Fin", outer("boosterFwd"), 90, RADIUS + 3.2, FIN_Y),
    on("Internal Fin Drive", inner("boosterFwd"), 270, 3.2, FIN_Y + 0.5),
    skin("Integrated Catch Point", outer("boosterFwd"), 90, RADIUS + 0.72, CATCH_Y - 0.12),
    skin("Integrated Catch Point", outer("boosterFwd"), 270, RADIUS + 0.72, CATCH_Y - 0.12),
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
    { text: "Inner 13, Gimballed", object: booster.engineNotes, local: polar(Math.PI, middleRing.radius + 0.46, gimbalY - 2.3) },
  ];
}
