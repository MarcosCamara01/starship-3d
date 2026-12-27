import { BoxGeometry, Group, Matrix4, Quaternion, TorusGeometry, Vector3 } from "three";
import { BOOSTER_ENGINES, DOWNCOMER_RADIUS, LOX_FLOOR as FLOOR, RADIUS, RAPTOR, SECTION_SPAN } from "../../dimensions";
import type { SectionId, SimFrame } from "../../types";
import { domeContour, Instances, mesh, pipe, polar, revolve, ring, rod, TAU, wall, type P2 } from "../kit";
import { GRID_FIN, gridFinParts } from "../gridFin";
import type { Materials } from "../materials";
import { Plume } from "../plume";
import { raptorExterior } from "../raptorExterior";
import { EngineBank, seats } from "./engines";
import { degrees, domePoint, INNER_RADIUS, Section } from "./section";
import { bar, loft, onHull } from "./shapes";

const RACEWAYS = [degrees(28), degrees(332)];
/** COPV fairings share the grid-fin azimuths, clear of the opening panel. */
const CHINES = [60, 120, 240, 300].map(degrees);
export const FIN_AZIMUTHS = CHINES;
export const FIN_Y = 66.5;
export const PIN_Y = 64.95;
/** Fin frame origin: the lattice root ends up 20 cm off the hull. */
const FIN_ORIGIN = RADIUS + 0.2 - GRID_FIN.rootX;
const DOWNCOMER = DOWNCOMER_RADIUS.booster;
const LOX_FLOOR = FLOOR.booster;
const PUCK = { bottom: 3.26, top: 3.75 } as const;
/** The bank hangs this far below its puck in the exploded view. */
const ENGINE_DROP = 5;

const near = (phi: number, targets: readonly number[], reach: number) =>
  targets.some((t) => Math.abs(Math.atan2(Math.sin(phi - t), Math.cos(phi - t))) < reach);

function chine(section: Section, phi: number, bottom: number, top: number, tapered: "top" | "bottom"): void {
  const count = 16;
  const run = tapered === "top" ? 3.4 : 0.7;
  const stations = Array.from({ length: count + 1 }, (_, i) => {
    // Stations crowd into the tapered end, where the section changes.
    const along = tapered === "top" ? 1 - (1 - i / count) ** 2 : (i / count) ** 2;
    const y = bottom + (top - bottom) * along;
    const left = Math.min(1, (tapered === "top" ? top - y : y - bottom) / run);
    const k = Math.max(0.04, Math.sqrt(1 - (1 - left) ** 2));
    const w = 0.42 * (0.45 + 0.55 * k);
    const h = 0.4 * k;
    const polygon: P2[] = [
      [-w, -0.01],
      ...Array.from({ length: 13 }, (_, j): P2 => {
        const a = Math.PI * (1 - j / 12);
        return [Math.sign(Math.cos(a)) * Math.abs(Math.cos(a)) ** 0.62 * w, 0.004 + h * Math.sin(a) ** 0.62];
      }),
      [w, -0.01],
    ];
    return { polygon, map: onHull(phi, RADIUS, y) };
  });
  section.at(phi, loft(stations), section.m.stringer, "outside");
}

function aft(m: Materials): Section {
  const s = new Section("boosterAft", m);
  const [bottom, top] = SECTION_SPAN.boosterAft;
  s.barrel();
  s.stringers(96, bottom + 0.34, top - 0.16, "outside", (phi) => near(phi, CHINES, 0.12) || near(phi, RACEWAYS, 0.062) || near(phi, [degrees(90)], 0.13));
  s.arc(ring(RADIUS - 0.005, RADIUS + 0.075, bottom + 0.02, bottom + 0.2), m.stringer, "outside", 128);
  s.arc(ring(RADIUS - 0.005, RADIUS + 0.045, top - 0.14, top - 0.05), m.stringer, "outside", 128);
  for (const phi of CHINES) chine(s, phi, bottom + 0.24, top, "bottom");
  for (const phi of RACEWAYS) s.raceway(phi, bottom + 0.24, top);
  s.frames(bottom + 0.3, 3.1, 0.035, 0.61);
  s.frames(3.9, top - 0.2, 0.15, 0.915);

  // Quick-disconnect plate for the launch mount.
  const plate = degrees(90);
  s.at(plate, bar(plate, RADIUS - 0.005, 2.5, 4.1, 0.95, 0.09), m.titanium, "outside");
  for (const [x, y, r] of [[-0.24, 3.65, 0.13], [0.22, 3.65, 0.13], [-0.24, 3, 0.1], [0.05, 2.98, 0.07], [0.28, 3.02, 0.07]] as const) {
    const port = revolve(ring(r * 0.62, r, 0, 0.09), { segments: 28 }).rotateX(Math.PI / 2).translate(x, y, RADIUS + 0.084).rotateY(plate);
    s.at(plate, port, m.castDark, "outside");
  }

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
    out.add(rod(polar(phi, 4.02, PUCK.bottom + 0.05), polar(phi, 4.02, 5.42), 0.085, m.loxLine, 16));
    out.add(mesh(revolve(ring(0.08, 0.13, 0, 0.06), { segments: 20 }), m.machined, polar(phi, 4.02, 5.1)));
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
  for (let y = 11.8; y < top - 2; y += 3.66) s.baffle(y, 0.8);

  s.arc(ring(RADIUS - 0.005, RADIUS + 0.045, bottom + 0.05, bottom + 0.14), m.stringer, "outside", 128);
  s.stringers(96, bottom + 0.16, 8.9, "outside", (phi) => near(phi, CHINES, 0.12) || near(phi, RACEWAYS, 0.062));
  for (const phi of CHINES) chine(s, phi, bottom, 15.4, "top");
  for (const phi of RACEWAYS) s.raceway(phi, bottom, top);

  // CH4 downcomer: from the common dome straight through the oxygen to the engine manifold.
  const foot = 4.19;
  const { inside } = s;
  const tube = (profile: readonly P2[], material = m.ch4Line) => inside.add(mesh(revolve(profile, { segments: 56 }), material));
  tube(ring(DOWNCOMER - 0.04, DOWNCOMER, foot, top + 1.9));
  tube([[DOWNCOMER, top + 1.3], [DOWNCOMER + 0.02, top + 1.3], [1.05, top + 1.76], [1, top + 1.8], [DOWNCOMER, top + 1.45]], m.machined);
  tube(ring(DOWNCOMER, DOWNCOMER + 0.13, foot + 0.02, foot + 0.09), m.machined);
  for (let y = 7.6; y < top + 1; y += 3.66) {
    tube(ring(DOWNCOMER - 0.01, DOWNCOMER + 0.09, y, y + 0.05), m.machined);
    tube(ring(DOWNCOMER - 0.01, DOWNCOMER + 0.09, y + 0.055, y + 0.105), m.machined);
  }
  for (let y = 9.9; y < top - 1; y += 3.66) {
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
  s.vanes(DOWNCOMER + 0.14, 4.62, 1.05, 0.95);
  s.line(degrees(20), 3.23, LOX_FLOOR - 0.6, top + 1.2, 0.06, m.loxLine, false);
  s.line(degrees(262), 3.2, LOX_FLOOR - 0.6, top + 1.2, 0.045, m.machined, false);
  return s;
}

function ch4(m: Materials): Section {
  const s = new Section("boosterCh4", m);
  const [bottom, top] = SECTION_SPAN.boosterCh4;
  s.barrel();
  s.dome(top, 1);
  s.frames(bottom + 0.4, top - 0.4);
  s.stringers(48, bottom + 0.25, top - 0.25, "inside");
  for (let y = 42.6; y < top - 2; y += 5.49) s.baffle(y, 0.8);
  for (const phi of RACEWAYS) s.raceway(phi, bottom, top);
  s.stringers(96, top - 3.2, top - 0.16, "outside", (phi) => near(phi, RACEWAYS, 0.062));
  s.arc(ring(RADIUS - 0.005, RADIUS + 0.045, top - 0.14, top - 0.05), m.stringer, "outside", 128);
  s.line(degrees(20), 3.23, bottom + 1.55, top + 1.2, 0.06, m.loxLine, false);
  s.line(degrees(262), 3.2, bottom + 1.6, top + 1.2, 0.045, m.machined, false);
  const vent = domePoint(top, 1, 0, 1.2, 0.02);
  s.inside.add(mesh(revolve([[0, 0], [0.42, 0], [0.42, 0.08], [0.3, 0.1], [0.3, 0.34], [0, 0.34]], { segments: 36 }), m.machined, vent));
  s.line(degrees(300), 3.2, bottom + 1.6, top + 1.2, 0.09, m.ch4Line, false);
  return s;
}

function forward(m: Materials): Section {
  const s = new Section("boosterFwd", m);
  const [bottom, top] = SECTION_SPAN.boosterFwd;
  s.barrel();
  s.frames(bottom + 0.4, top - 0.3, 0.14, 0.915);
  s.stringers(48, bottom + 0.2, top - 0.2, "inside", (phi) => near(phi, FIN_AZIMUTHS, 0.13));
  const pins = [degrees(90), degrees(270)];
  const covered = (phi: number) => near(phi, RACEWAYS, 0.062);
  const busy = (phi: number) => near(phi, FIN_AZIMUTHS, 0.17) || near(phi, pins, 0.17);
  s.stringers(96, bottom + 0.16, FIN_Y + 1.05, "outside", (phi) => busy(phi) || covered(phi));
  s.stringers(96, FIN_Y + 1.06, top - 0.22, "outside", covered);
  s.stringers(96, bottom + 0.16, bottom + 0.56, "outside", (phi) => !busy(phi) || covered(phi));
  s.arc(ring(RADIUS - 0.005, RADIUS + 0.045, bottom + 0.05, bottom + 0.14), m.stringer, "outside", 128);
  s.arc(ring(RADIUS - 0.005, RADIUS + 0.075, top - 0.2, top - 0.02), m.stringer, "outside", 128);
  for (const phi of RACEWAYS) s.raceway(phi, bottom, top - 0.24);

  for (const phi of FIN_AZIMUTHS) {
    const doubler = degrees(17);
    s.at(phi, revolve(ring(RADIUS - 0.005, RADIUS + 0.032, FIN_Y - 0.95, FIN_Y + 0.95), { start: phi - doubler / 2, sweep: doubler }), m.stringer, "outside");
    // Fin drive: gearbox on the shaft, motor above, frame back to the hull.
    const drive = new Group();
    drive.rotation.y = phi - Math.PI / 2;
    const along = (profile: readonly P2[]) => revolve(profile, { segments: 36 }).rotateZ(-Math.PI / 2);
    drive.add(
      mesh(along([[0, 2.95], [0.3, 2.95], [0.42, 3.06], [0.42, 3.62], [0.34, 3.7], [0.34, 3.82], [0, 3.82]]), m.castDark, [0, FIN_Y, 0]),
      mesh(along(ring(0.3, 0.47, 3.3, 3.38)), m.machined, [0, FIN_Y, 0]),
      mesh(revolve([[0, 0.4], [0.17, 0.4], [0.17, 1], [0.13, 1.06], [0, 1.06]], { segments: 32 }), m.machined, [3.32, FIN_Y, 0]),
    );
    for (const z of [-0.36, 0.36]) {
      drive.add(mesh(new BoxGeometry(1, 0.1, 0.1), m.stringer, [3.88, FIN_Y - 0.5, z]));
      drive.add(rod(new Vector3(3.44, FIN_Y - 0.52, z), new Vector3(4.34, FIN_Y - 1.5, z), 0.045, m.stringer, 12));
    }
    s.at(phi, drive);
  }

  // Catch pins: what the tower arms hold. Pad, gussets, pin and end stop.
  for (const phi of pins) {
    const pad = degrees(16);
    s.at(phi, revolve(ring(RADIUS - 0.005, RADIUS + 0.04, PIN_Y - 0.8, PIN_Y + 0.55), { start: phi - pad / 2, sweep: pad }), m.stringer, "outside");
    const pin = new Group();
    pin.rotation.y = phi - Math.PI / 2;
    const along = (profile: readonly P2[]) => revolve(profile, { segments: 40 }).rotateZ(-Math.PI / 2);
    pin.add(
      mesh(along([[0, 4.5], [0.3, 4.5], [0.3, 4.6], [0.17, 4.66], [0.17, 5.06], [0.24, 5.09], [0.24, 5.2], [0.2, 5.24], [0, 5.24]]), m.machined, [0, PIN_Y, 0]),
    );
    for (const z of [-0.2, 0, 0.2]) {
      const gusset = loft(
        [z - 0.02, z + 0.02].map((at) => ({
          polygon: [[4.5, -0.74], [4.6, -0.74], [4.94, -0.26], [4.94, -0.16], [4.5, -0.16]] satisfies P2[],
          map: (a: number, b: number) => new Vector3(a, PIN_Y + b, at),
        })),
      );
      pin.add(mesh(gusset, m.stringer));
    }
    s.at(phi, pin, m.stringer, "outside");
  }

  // Pressurant bottles around the methane dome.
  for (const phi of [0, 18, 36, 144, 162, 180, 198, 216, 324, 342].map(degrees)) s.bottle(phi, 3.72, 65.75, 1.9, 0.24);
  return s;
}

function hotStage(m: Materials): Section {
  const s = new Section("hotStage", m);
  const [bottom, top] = SECTION_SPAN.hotStage;
  s.solid(ring(4.2, RADIUS, bottom, bottom + 0.26));
  s.solid(ring(4.28, RADIUS, top - 0.24, top));
  // Heat shield that takes the blast of six ship engines.
  const shield: P2[] = domeContour(4.19, bottom + 0.2, 1.28, 26);
  s.solid(wall(shield, 0.07), m.inconel);

  const nodes = 36;
  const low = bottom + 0.27;
  const high = top - 0.25;
  const r = 4.38;
  for (let i = 0; i < nodes; i++) {
    const phi = degrees(10) * i;
    const next = phi + degrees(10);
    const lean = degrees(0.75);
    const middle = (phi + next) / 2;
    s.at(middle, rod(polar(phi + lean, r, low), polar(middle - lean * 0.6, r, high), 0.052, m.stringer, 12), m.stringer, "outside");
    s.at(middle, rod(polar(next - lean, r, low), polar(middle + lean * 0.6, r, high), 0.052, m.stringer, 12), m.stringer, "outside");
    for (const [at, y] of [[phi + lean, low], [next - lean, low]] as const) {
      const shoe = revolve(ring(0, 0.085, 0, 0.06), { segments: 14 }).translate(...polar(at, r, y - 0.005).toArray());
      s.at(middle, shoe, m.machined, "outside");
    }
    const crown = revolve(ring(0, 0.12, -0.06, 0), { segments: 16 }).translate(...polar(middle, r, high + 0.005).toArray());
    s.at(middle, crown, m.machined, "outside");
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
    position: polar(phi, FIN_ORIGIN, FIN_Y),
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
