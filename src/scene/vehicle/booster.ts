import { BoxGeometry, Group, Matrix4, Quaternion, TorusGeometry, Vector3 } from "three";
import { BOOSTER_ENGINES, DOWNCOMER_NECK, DOWNCOMER_RADIUS, LOX_FLOOR as FLOOR, RADIUS, RAPTOR, SECTION_SPAN } from "../../dimensions";
import type { SectionId, SimFrame } from "../../types";
import { domeContour, Instances, merge, mesh, pipe, polar, revolve, ring, rod, stage, TAU, wall, type P2 } from "../kit";
import { CATCH_DROP, catchPoint, FIN_INSET, gridFinParts } from "../gridFin";
import type { Materials } from "../materials";
import { Plume } from "../plume";
import { raptorExterior } from "../raptorExterior";
import { EngineBank, seats } from "./engines";
import { degrees, domePoint, INNER_RADIUS, Section } from "./section";
import { bar, loft, onHull } from "./shapes";

/** One raceway on the tower side. It leaves the methane tank and joins a tall chine halfway down. */
const RACEWAY = degrees(178);
/** Fairings for bottles, batteries and avionics. The pair beside the raceway is taller and closer together. */
const CHINES = [
  { phi: degrees(160), top: 36.8 },
  { phi: degrees(200), top: 36.8 },
  { phi: degrees(59), top: 28.8 },
  { phi: degrees(301), top: 28.8 },
] as const;
const CHINE_AZIMUTHS = CHINES.map((c) => c.phi);
const CHINE_FOOT = 4.95;
const RACEWAY_FOOT = 34.4;
/** Propellant plates for the launch mount, one per liquid. */
const QUICK_DISCONNECTS = [degrees(79), degrees(101)];
/** Three fins in a T: the rudder windward, the catch pair in line with the tower arms. */
export const FIN_AZIMUTHS = [0, 90, 270].map(degrees);
const CATCH_AZIMUTHS = [90, 270].map(degrees);
export const FIN_Y = 65.4;
export const CATCH_Y = FIN_Y - CATCH_DROP;
/** Truss feet at every multiple of 18 degrees, so one stands above each fin. */
export const TRUSS_BAYS = 20;
const DOWNCOMER = DOWNCOMER_RADIUS.booster;
const LOX_FLOOR = FLOOR.booster;
const PUCK = { bottom: 3.26, top: 3.75 } as const;
/** The bank hangs this far below its puck in the exploded view. */
const ENGINE_DROP = 5;

const near = (phi: number, targets: readonly number[], reach: number) =>
  targets.some((t) => Math.abs(Math.atan2(Math.sin(phi - t), Math.cos(phi - t))) < reach);

function chine(section: Section, phi: number, bottom: number, top: number, tapered: "top" | "bottom"): void {
  const nose = tapered === "top";
  const run = nose ? 4.2 : top - bottom;
  const stations = Array.from({ length: 9 }, (_, i) => {
    const t = i / 8;
    const y = nose ? top - run * (1 - t) : bottom + run * t;
    const k = nose ? 1 - t * t : stage(t, 0, 1);
    const w = 0.62 * (0.45 + 0.55 * k);
    const h = 0.004 + 1.1 * k;
    const polygon: P2[] = [
      [-w, -0.01], [-w, 0.04 * h],
      [-0.74 * w, 0.91 * h], [-0.56 * w, h],
      [0.56 * w, h], [0.74 * w, 0.91 * h],
      [w, 0.04 * h], [w, -0.01],
    ];
    return { polygon, map: onHull(phi, RADIUS, y) };
  });
  if (nose) stations.unshift({ polygon: stations[0].polygon, map: onHull(phi, RADIUS, bottom) });
  const panels = loft(stations);
  // Both halves share the hull's weld stations, even where the sheet slopes into the skirt.
  const uv = panels.getAttribute("uv");
  const positions = panels.getAttribute("position");
  for (let i = 0; i < uv.count; i++) uv.setY(i, positions.getY(i));
  section.at(phi, panels, section.m.steel, "outside");
}

function aft(m: Materials): Section {
  const s = new Section("boosterAft", m);
  const [bottom, top] = SECTION_SPAN.boosterAft;
  s.barrel();
  s.stringers(96, bottom + 0.34, top - 0.16, "outside", (phi) => near(phi, CHINE_AZIMUTHS, 0.15) || near(phi, QUICK_DISCONNECTS, 0.12));
  s.arc(ring(RADIUS - 0.005, RADIUS + 0.075, bottom + 0.02, bottom + 0.2), m.stringer, "outside", 128);
  s.arc(ring(RADIUS - 0.005, RADIUS + 0.045, top - 0.14, top - 0.05), m.stringer, "outside", 128);
  for (const { phi } of CHINES) chine(s, phi, CHINE_FOOT, top, "bottom");
  s.frames(bottom + 0.3, 3.1, 0.035, 0.61);
  s.frames(3.9, top - 0.2, 0.15, 0.915);

  // Quick disconnects for the launch mount. V3 loads oxygen and methane through separate plates.
  QUICK_DISCONNECTS.forEach((plate, i) => {
    s.at(plate, bar(plate, RADIUS - 0.005, 2.5, 4.1, 0.95, 0.09), m.titanium, "outside");
    s.at(plate, bar(plate, RADIUS + 0.08, 2.58, 4.02, 0.8, 0.02), m.castDark, "outside");
    const core = revolve(ring(0, 0.14, 0, 0.03), { segments: 28 }).rotateX(Math.PI / 2).translate(0, 3.55, RADIUS + 0.098).rotateY(plate);
    s.at(plate, core, i === 0 ? m.loxLine : m.ch4Line, "outside");
    for (const [x, y, r] of [[0, 3.55, 0.21], [-0.22, 2.92, 0.09], [0.22, 2.92, 0.09]] as const) {
      const port = revolve(ring(r * 0.66, r, 0, 0.1), { segments: 32 }).rotateX(Math.PI / 2).translate(x, y, RADIUS + 0.094).rotateY(plate);
      s.at(plate, port, m.machined, "outside");
    }
  });

  // Thrust puck: a flat plate, ring beams and radial webs that carry 33 gimbal mounts.
  const out = s.outside;
  const beam = (profile: readonly P2[], material = m.stringer) => out.add(mesh(revolve(profile, { segments: 96 }), material));
  beam(ring(0, INNER_RADIUS - 0.02, PUCK.bottom, PUCK.bottom + 0.06), m.titanium);
  beam(ring(INNER_RADIUS - 0.16, INNER_RADIUS - 0.02, PUCK.bottom + 0.06, PUCK.top), m.machined);
  beam(ring(3.2, 3.28, PUCK.bottom + 0.06, PUCK.top), m.machined);
  beam(ring(1.5, 1.58, PUCK.bottom + 0.06, PUCK.top), m.machined);
  for (let i = 0; i < 20; i++) {
    const phi = ((i + 0.5) / 20) * TAU;
    out.add(mesh(bar(phi, 1.6, PUCK.bottom + 0.05, PUCK.top - 0.04, 0.05, 1.59), m.stringer));
    out.add(mesh(bar(phi, 3.29, PUCK.bottom + 0.05, PUCK.top - 0.04, 0.05, INNER_RADIUS - 0.17 - 3.29), m.stringer));
  }
  for (const r of [0.45, 1.55, 3.15]) beam(ring(r - 0.03, r + 0.03, PUCK.bottom - 0.05, PUCK.bottom + 0.002), m.machined);

  // CH4 manifold: downcomer sump, ring main and one leg per engine.
  const { center, inner, outer, gimbalY } = BOOSTER_ENGINES;
  const mainY = 4.02;
  beam([[0, 3.86], [0.5, 3.86], [0.6, 3.96], [0.6, 4.14], [0, 4.14]], m.ch4Line);
  const torus = (r: number, tube: number, y: number) =>
    out.add(mesh(new TorusGeometry(r, tube, 14, 96).rotateX(Math.PI / 2), m.ch4Line, [0, y, 0]));
  torus(2.3, 0.1, mainY);
  torus(3.68, 0.12, mainY + 0.16);
  const leg = (points: Vector3[], radius: number) => out.add(pipe(points, radius, m.ch4Line, 14, 12));
  for (let i = 0; i < inner.count; i++) {
    const phi = (i / inner.count) * TAU;
    leg([polar(phi, 0.55, mainY), polar(phi, 1.4, mainY), polar(phi, 2.25, mainY)], 0.075);
    leg([polar(phi, 1.98, PUCK.bottom + 0.05), polar(phi, 1.98, 3.86), polar(phi, 2.2, mainY)], 0.065);
    leg([polar(phi, 2.36, mainY), polar(phi, 3, mainY + 0.06), polar(phi, 3.6, mainY + 0.16)], 0.075);
  }
  for (let i = 0; i < outer.count; i++) {
    const phi = (i / outer.count) * TAU;
    leg([polar(phi, 3.68, mainY + 0.1), polar(phi, 3.67, 3.95), polar(phi, 3.67, PUCK.bottom + 0.05)], 0.065);
    // LOX comes straight down from the tank floor above.
    out.add(rod(polar(phi, 4.02, PUCK.bottom + 0.05), polar(phi, 4.02, 5.12), 0.085, m.loxLine, 16));
    out.add(mesh(revolve(ring(0.08, 0.13, 0, 0.06), { segments: 20 }), m.machined, polar(phi, 4.02, 4.9)));
  }

  for (const { count, radius } of [center, inner, outer]) {
    for (let i = 0; i < count; i++) {
      const phi = (i / count) * TAU;
      const mount = revolve([[0, gimbalY + 0.012], [0.09, gimbalY + 0.012], [0.21, PUCK.bottom + 0.004], [0, PUCK.bottom + 0.004]], { segments: 24 });
      out.add(mesh(mount, m.machined, polar(phi, radius)));
      const bellows = revolve(ring(0.05, 0.082, gimbalY + 0.12, PUCK.bottom + 0.004), { segments: 18 });
      out.add(mesh(bellows, m.ch4Line, polar(phi, radius - 0.33)));
    }
  }
  return s;
}

function lox(m: Materials): Section {
  const s = new Section("boosterLox", m);
  const [bottom, top] = SECTION_SPAN.boosterLox;
  s.barrel();
  s.dome(LOX_FLOOR, -1);
  s.dome(top, 1);
  s.frames(LOX_FLOOR + 0.4, top - 0.4);
  s.stringers(48, LOX_FLOOR + 0.25, top - 0.25, "inside");
  for (let y = 11.5; y < top - 2; y += 3.66) s.baffle(y, 0.8);

  s.arc(ring(RADIUS - 0.005, RADIUS + 0.045, bottom + 0.05, bottom + 0.14), m.stringer, "outside", 128);
  s.stringers(96, bottom + 0.16, 8.9, "outside", (phi) => near(phi, CHINE_AZIMUTHS, 0.15));
  for (const { phi, top: end } of CHINES) chine(s, phi, bottom, end, "top");
  s.raceway(RACEWAY, RACEWAY_FOOT, top);
  // The raceway turns aside here and runs into the nearest tall chine.
  const branch = degrees(166);
  s.at(RACEWAY, revolve(ring(RADIUS - 0.005, RADIUS + 0.15, RACEWAY_FOOT - 0.34, RACEWAY_FOOT), { start: branch, sweep: RACEWAY + 0.038 - branch }), m.stringer, "outside");

  // CH4 downcomer: from the common dome straight through the oxygen to the engine manifold.
  const neck = [...DOWNCOMER_NECK].reverse();
  const [mouth, foot] = DOWNCOMER_NECK[3];
  const { inside } = s;
  const tube = (profile: readonly P2[], material = m.ch4Line) => inside.add(mesh(revolve(profile, { segments: 56 }), material));
  tube(wall([...neck.map(([r, y]): P2 => [r, y]), [DOWNCOMER, top + 1.86]], 0.04));
  const collar = domePoint(top, 1, 0, DOWNCOMER + 0.42, -0.07).y;
  tube([[DOWNCOMER, collar - 0.42], [DOWNCOMER + 0.02, collar - 0.42], [DOWNCOMER + 0.42, collar], [DOWNCOMER + 0.36, collar + 0.03], [DOWNCOMER, collar - 0.3]], m.machined);
  tube(ring(mouth, mouth + 0.12, foot + 0.02, foot + 0.08), m.machined);
  for (let y = 10.6; y < top + 1; y += 3.66) {
    tube(ring(DOWNCOMER - 0.01, DOWNCOMER + 0.09, y, y + 0.05), m.machined);
    tube(ring(DOWNCOMER - 0.01, DOWNCOMER + 0.09, y + 0.055, y + 0.105), m.machined);
  }
  for (let y = 13.33; y < top - 1; y += 3.66) {
    tube(ring(DOWNCOMER - 0.01, DOWNCOMER + 0.05, y - 0.09, y + 0.09), m.stringer);
    for (const phi of [0, 63, 118, 242, 297].map(degrees)) {
      inside.add(rod(polar(phi, DOWNCOMER + 0.03, y), polar(phi, INNER_RADIUS - 0.05, y + 0.32), 0.032, m.stringer, 10));
    }
  }
  // The landing reservoir shares the aft dome and surrounds the methane downcomer.
  const skirt = domePoint(LOX_FLOOR, -1, 0, 2.45).y;
  const roof = LOX_FLOOR + 2.7;
  s.internalShell([
    [2.45, skirt], [2.45, roof - 0.45], [2.38, roof - 0.26], [2.16, roof - 0.13],
    [1.75, roof - 0.05], [DOWNCOMER, roof], [DOWNCOMER, roof - 0.04],
    [1.75, roof - 0.09], [2.14, roof - 0.17], [2.34, roof - 0.29], [2.41, roof - 0.46], [2.41, skirt],
  ], m.loxLine);
  for (const y of [LOX_FLOOR, roof - 0.6]) s.internalShell(ring(2.45, 2.49, y, y + 0.065), m.machined);
  s.internalShell(ring(DOWNCOMER, DOWNCOMER + 0.16, roof, roof + 0.07), m.machined);
  // Their inner edge follows the neck of the methane tube, their outer edge the wall of the reservoir.
  s.vanes(LOX_FLOOR, mouth - 0.01, 2.42, [[2.42, 4.86], [2.2, 5.06], [DOWNCOMER - 0.01, 5.06], ...DOWNCOMER_NECK.map(([r, y]): P2 => [r - 0.01, y])]);
  s.line(degrees(20), 3.23, domePoint(LOX_FLOOR, -1, 0, 3.23).y, top + 1.2, 0.06, m.loxLine, false);
  s.line(degrees(250), 3.2, domePoint(LOX_FLOOR, -1, 0, 3.2).y, top + 1.2, 0.045, m.machined, false);
  return s;
}

/** Lines through both halves of the methane tank. They pass between the fin drives. */
const TANK_LINES = [
  { phi: degrees(20), r: 3.23, radius: 0.06, material: "loxLine" },
  { phi: degrees(250), r: 3.2, radius: 0.045, material: "machined" },
  { phi: degrees(300), r: 3.2, radius: 0.09, material: "ch4Line" },
] as const;

function ch4(m: Materials): Section {
  const s = new Section("boosterCh4", m);
  const [bottom, top] = SECTION_SPAN.boosterCh4;
  s.barrel();
  s.frames(bottom + 0.4, top - 0.4);
  s.stringers(48, bottom + 0.25, top, "inside");
  for (let y = 49.5; y < top; y += 4) s.baffle(y, 0.8);
  s.raceway(RACEWAY, bottom, top);
  s.stringers(96, top - 3.2, top - 0.16, "outside", (phi) => near(phi, [RACEWAY], 0.062));
  s.arc(ring(RADIUS - 0.005, RADIUS + 0.045, top - 0.14, top - 0.05), m.stringer, "outside", 128);
  for (const { phi, r, radius, material } of TANK_LINES) s.line(phi, r, bottom + 1.6, top, radius, m[material], false);
  return s;
}

/** Sealed drum with the motor and gears of one fin, standing in the methane. +x is the fin shaft. */
function finDrive(m: Materials): Group {
  const g = new Group();
  const along = (profile: readonly P2[], material = m.castDark, segments = 44) =>
    g.add(mesh(revolve(profile, { segments }).rotateZ(-Math.PI / 2), material));
  // Pressure shell: domed inboard end, waist and a flange welded round the hull port.
  along([[0, 2.65], [0.3, 2.68], [0.46, 2.78], [0.53, 2.94], [0.53, 3.72], [0.46, 3.84], [0.46, 4.16], [0.62, 4.3], [0.62, 4.42], [0, 4.42]]);
  for (const x of [2.98, 3.34, 3.68]) along(ring(0.52, 0.57, x, x + 0.06), m.machined);
  along(ring(0.44, 0.66, 4.27, 4.35), m.titanium);
  g.add(boltRing(m));
  // Servo housing beside the gears, and its cable gland.
  g.add(mesh(revolve([[0, 0.3], [0.2, 0.3], [0.2, 0.98], [0.15, 1.06], [0, 1.06]], { segments: 32 }), m.machined, [3.16, 0, 0]));
  g.add(mesh(revolve(ring(0.19, 0.23, 0.6, 0.66), { segments: 32 }), m.stringer, [3.16, 0, 0]));
  // Radial V braces take the load of the fin into the wall, above and below the drum.
  for (const z of [-1, 1]) {
    for (const y of [-1, 1]) {
      const node = new Vector3(3.05, y * 0.4, z * 0.4);
      g.add(rod(node, new Vector3(4.18, y * 1.5, z * 0.95), 0.065, m.stringer, 14));
      g.add(rod(new Vector3(3.62, y * 0.42, z * 0.4), new Vector3(4.18, y * 1.5, z * 0.95), 0.055, m.stringer, 14));
      g.add(mesh(new BoxGeometry(0.1, 0.36, 0.3), m.titanium, [4.23, y * 1.5, z * 0.95]));
    }
    g.add(mesh(new BoxGeometry(0.72, 0.1, 0.1), m.stringer, [3.34, 0, z * 0.57]));
  }
  return g;
}

const boltRing = (m: Materials) => {
  const heads = Array.from({ length: 20 }, (_, i) => {
    const p = polar((i / 20) * TAU, 0.6);
    return revolve(ring(0, 0.022, 4.235, 4.272), { segments: 8 }).translate(p.x, 0, p.z);
  });
  return mesh(merge(heads).rotateZ(-Math.PI / 2), m.machined);
};

function forward(m: Materials): Section {
  const s = new Section("boosterFwd", m);
  const [bottom, top] = SECTION_SPAN.boosterFwd;
  s.barrel();
  s.dome(top, 1);
  // Frames stop short of the drives, whose braces stiffen the wall there.
  s.frames(bottom + 0.2, FIN_Y - 1.75, 0.14, 0.915);
  s.frames(FIN_Y + 1.75, top - 0.3, 0.14, 0.915);
  s.stringers(48, bottom, top - 0.25, "inside", (phi) => near(phi, FIN_AZIMUTHS, 0.28));
  const lane = [RACEWAY];
  const busy = (phi: number) => near(phi, FIN_AZIMUTHS, 0.17);
  s.stringers(96, bottom + 0.16, top - 0.86, "outside", (phi) => busy(phi) || near(phi, lane, 0.062));
  s.stringers(96, FIN_Y + 1.06, top - 0.86, "outside", (phi) => !busy(phi));
  s.arc(ring(RADIUS - 0.005, RADIUS + 0.045, bottom + 0.05, bottom + 0.14), m.stringer, "outside", 128);
  s.raceway(RACEWAY, bottom, top - 0.86);

  for (const phi of FIN_AZIMUTHS) {
    const pad = degrees(20);
    const caught = CATCH_AZIMUTHS.includes(phi);
    s.at(phi, revolve(ring(RADIUS - 0.005, RADIUS + 0.032, FIN_Y - (caught ? 1.95 : 1), FIN_Y + 1), { start: phi - pad / 2, sweep: pad }), m.stringer, "outside");
    // Forged port, flush with the hull: nothing of the drive stands outside.
    const port = new Group();
    port.rotation.y = phi - Math.PI / 2;
    port.position.y = FIN_Y;
    port.add(mesh(revolve([[0.44, 4.4], [0.7, 4.4], [0.7, 4.56], [0.64, 4.6], [0.44, 4.6]], { segments: 56 }).rotateZ(-Math.PI / 2), m.titanium));
    if (caught) {
      const shoulder = catchPoint(m);
      shoulder.position.x = RADIUS;
      port.add(shoulder);
    }
    s.at(phi, port, m.stringer, "outside");
    const drive = finDrive(m);
    drive.rotation.y = phi - Math.PI / 2;
    drive.position.y = FIN_Y;
    s.at(phi, drive);
  }

  // Forged pads under the truss feet.
  for (let i = 0; i < TRUSS_BAYS; i++) {
    const phi = (i / TRUSS_BAYS) * TAU;
    s.at(phi, bar(phi, RADIUS - 0.005, top - 0.8, top - 0.01, 0.34, 0.075), m.machined, "outside");
  }
  for (const { phi, r, radius, material } of TANK_LINES) s.line(phi, r, bottom, top + 1.2, radius, m[material], false);
  const vent = domePoint(top, 1, 0, 1.2, 0.02);
  s.inside.add(mesh(revolve([[0, -0.3], [0.42, -0.3], [0.42, -0.02], [0, -0.02]], { segments: 36 }), m.machined, vent));
  return s;
}

function hotStage(m: Materials): Section {
  const s = new Section("hotStage", m);
  const [bottom, top] = SECTION_SPAN.hotStage;
  s.solid(ring(4.452, RADIUS, bottom, bottom + 0.2));
  s.solid(ring(4.24, RADIUS, top - 0.26, top));
  // Loose steel cover over the methane dome. It takes the blast of six ship engines.
  const shield: P2[] = domeContour(4.448, bottom + 0.03, 2.13, 30);
  s.solid(wall(shield, 0.05), m.inconel);
  for (const [a, b] of [[7, 8], [14, 15], [20, 21]] as const) {
    const [r0 = 0, y0 = 0] = shield[a] ?? [];
    const [r1 = 0, y1 = 0] = shield[b] ?? [];
    const t = 0.16;
    s.arc([[r0, y0 - 0.02], [r0 + 0.02, y0 + 0.012], [r0 + (r1 - r0) * t + 0.02, y0 + (y1 - y0) * t + 0.012], [r0 + (r1 - r0) * t, y0 + (y1 - y0) * t - 0.02]], m.machined, "outside", 128);
  }

  // Twenty feet and twenty heads half a bay apart, two tubes to each.
  const low = bottom + 0.32;
  const high = top - 0.26;
  const pitch = TAU / TRUSS_BAYS;
  for (let i = 0; i < TRUSS_BAYS; i++) {
    const foot = i * pitch;
    const clevis = new Group();
    clevis.rotation.y = foot;
    for (const x of [-0.13, 0.13]) {
      clevis.add(mesh(new BoxGeometry(0.05, 0.5, 0.2), m.castDark, [x, bottom + 0.26, RADIUS + 0.075]));
    }
    clevis.add(mesh(new BoxGeometry(0.31, 0.1, 0.2), m.castDark, [0, bottom + 0.06, RADIUS + 0.075]));
    clevis.add(mesh(revolve(ring(0, 0.045, -0.2, 0.2), { segments: 16 }).rotateZ(Math.PI / 2), m.machined, [0, low + 0.04, RADIUS + 0.09]));
    s.at(foot, clevis, m.castDark, "outside");
    for (const side of [-1, 1]) {
      const head = foot + (side * pitch) / 2;
      const middle = foot + (side * pitch) / 4;
      s.at(middle, rod(polar(foot + side * 0.013, RADIUS + 0.08, low), polar(head - side * 0.045, 4.37, high + 0.02), 0.1, m.stringer, 18), m.stringer, "outside");
    }
    const head = foot + pitch / 2;
    s.at(head, bar(head, 4.24, top - 0.42, top - 0.25, 0.68, 0.24), m.machined, "outside");
  }
  // Clamp blocks at the separation plane.
  for (let i = 0; i < 24; i++) {
    const phi = ((i + 0.5) / 24) * TAU;
    s.at(phi, bar(phi, RADIUS - 0.005, top - 0.2, top - 0.04, 0.2, 0.06), m.machined, "outside");
  }
  return s;
}

export interface Booster {
  sections: Section[];
  /** Hangs under boosterAft and drops away from it in the exploded view. */
  engines: Group;
  /** Parent for callouts of the engines that the outer ring and the skirt cover. */
  engineNotes: Group;
  update(f: SimFrame): void;
}

export function createBooster(m: Materials): Booster {
  const sections = [aft(m), lox(m), ch4(m), forward(m), hotStage(m)];
  const section = (id: SectionId) => {
    const found = sections.find((s) => s.id === id);
    if (!found) throw new Error(`${id} is not a booster section`);
    return found;
  };

  const { center, inner, outer, gimbalY } = BOOSTER_ENGINES;
  const bank = new EngineBank(
    raptorExterior("seaLevel", "low", m),
    [
      ...seats({ ...center, y: gimbalY, gimbals: true, group: "center" }),
      ...seats({ ...inner, y: gimbalY, gimbals: true, group: "inner" }),
      ...seats({ ...outer, y: gimbalY, gimbals: false, group: "outer" }),
    ],
    new Plume({ exitRadius: RAPTOR.exitRadius, length: 26, exitY: RAPTOR.y.exit, count: 33 }),
    RAPTOR.y.exit,
  );
  const engineNotes = new Group();
  bank.group.add(engineNotes);
  section("boosterAft").group.add(bank.group);

  const fins = new Instances(gridFinParts(m), FIN_AZIMUTHS.length);
  section("boosterFwd").group.add(fins.group);
  const poses = FIN_AZIMUTHS.map((phi) => ({
    position: polar(phi, RADIUS - FIN_INSET, FIN_Y),
    yaw: new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), phi - Math.PI / 2),
  }));
  const matrix = new Matrix4();
  const turn = new Quaternion();
  const shaft = new Vector3(1, 0, 0);
  const one = new Vector3(1, 1, 1);
  let steered = NaN;

  return {
    sections,
    engines: bank.group,
    engineNotes,
    update(f) {
      bank.update(f, f.boosterPlume, ENGINE_DROP * f.explode, 1);
      engineNotes.visible = section("boosterAft").interior.visible;
      if (steered === f.gridFins) return;
      steered = f.gridFins;
      for (let i = 0; i < poses.length; i++) {
        const pose = poses[i];
        if (!pose) continue;
        turn.setFromAxisAngle(shaft, f.gridFins).premultiply(pose.yaw);
        fins.place(i, matrix.compose(pose.position, turn, one));
      }
      fins.commit();
    },
  };
}
