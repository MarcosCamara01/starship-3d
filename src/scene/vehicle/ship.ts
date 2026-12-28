import { BoxGeometry, Group, SphereGeometry, TorusGeometry, Vector3, type Material } from "three";
import { DOWNCOMER_RADIUS, HEADER, LOX_FLOOR as FLOOR, RADIUS, RAPTOR, RVAC, SECTION_SPAN, SHIP_ENGINES, shipOuterRadius, WALL } from "../../dimensions";
import type { Flame, SectionId, SimFrame } from "../../types";
import { baked, domeContour, mesh, pipe, polar, revolve, ring, rod, scaleUv, stage, TAU, type P2 } from "../kit";
import type { Materials } from "../materials";
import { Plume } from "../plume";
import { raptorExterior } from "../raptorExterior";
import { EngineBank, seats } from "./engines";
import { addHingeFairing, AFT_FLAP, Flap, FORWARD_FLAP } from "./flaps";
import { hullMark } from "./hullMark";
import { hullPort } from "./hullPort";
import { DECK, FIRST, payloadRack } from "./payload";
import { degrees, domePoint, INNER_RADIUS, Section } from "./section";
import { bar, cover, loft, offsetContour, onHull, perforatedArc, type LoftSection } from "./shapes";
import { tiledShell } from "./tps";

const LOX_FLOOR = FLOOR.ship;
const PUCK_Y = 76.81;
/** Where the thrust cone meets the skirt. */
const CONE_RIM = 78.5;
const TRANSFER = DOWNCOMER_RADIUS.ship;
/** Cable and pipe covers either side of the leeward centreline, from the vent hoods up to the payload door. */
const RACEWAYS = [degrees(165), degrees(195)] as const;
const RACEWAY = { width: 0.62, height: 0.15, hood: 74.7, top: 107.25, collars: [93.8, 101.6] } as const;
/** Bands of short outside ribs between the tile edges, clear of the raceways. */
const RIBS = { count: 132, from: degrees(108), to: degrees(252) } as const;
/** Leeward sockets that hold two ships together for refuelling: a pair under the payload door, a pair aft. */
export const DOCKING = { bay: { azimuths: [140, 220], y: 106.8 }, aft: { azimuths: [156, 204], y: 74.85 } } as const;
/** The tower arm loads the ship here, and a tanker docks to the same plate. */
export const DISCONNECT_Y = 75.35;
/** Header lines keep their azimuth and radius from section to section, so they line up when assembled. */
const HEADER_LINE = { r: 3.25, lox: degrees(-44), ch4: degrees(-26) } as const;
/** Level underside of the catch fittings. */
export const CATCH_PIN_Y = 111.3;
const MARK = { phi: degrees(224), y: 79.35, height: 0.5 } as const;
const ENGINE_DROP = 5;
/** Travel of the tiled shell in the exploded view. */
const SHIELD_REACH = 6.2;

const barrelContour = (id: SectionId): P2[] => {
  const [bottom, top] = SECTION_SPAN[id];
  return [[RADIUS, bottom + 0.0005], [RADIUS, top - 0.0005]];
};

/**
 * Passive docking drogue: a steel tube with a dark funnel in its mouth. All four point straight out to
 * leeward, so each tube is cut where it meets the curve of the hull.
 */
function dockingDrogue(s: Section, azimuth: number, y: number): void {
  const { m } = s;
  const phi = degrees(azimuth);
  const x0 = RADIUS * Math.sin(phi);
  const outer = 0.4;
  const hull = (x: number) => Math.sqrt(RADIUS ** 2 - x ** 2);
  const mouth = hull(Math.abs(x0) - outer) + 0.06;
  const swept = (profile: (x: number) => P2[]) =>
    loft(
      Array.from({ length: 49 }, (_, i) => {
        const a = (i / 48) * TAU;
        return { polygon: profile(x0 + Math.cos(a) * outer), map: (r, out) => new Vector3(x0 + Math.cos(a) * r, y + Math.sin(a) * r, -out) };
      }),
    );
  const g = new Group();
  g.add(
    mesh(swept((x) => [[outer, hull(x) - 0.03], [outer, mouth - 0.015], [outer - 0.015, mouth], [0.32, mouth], [0.32, mouth - 0.06], [0.3, mouth - 0.06], [0.3, hull(x) - 0.03]]), m.stringer),
    mesh(swept(() => [[0.32, mouth - 0.03], [0.3, mouth - 0.012], [0.035, mouth - 0.2], [0.035, mouth - 0.23], [0.32, mouth - 0.08]]), m.castDark),
  );
  const facing = (profile: readonly P2[], x: number, dy: number, material = m.machined) =>
    g.add(mesh(revolve(profile, { segments: 14 }).rotateX(-Math.PI / 2), material, [x0 + x, y + dy, -mouth]));
  for (let i = 0; i < 8; i++) {
    const a = ((i + 0.5) / 8) * TAU;
    facing(ring(0, 0.018, -0.05, -0.022), Math.cos(a) * 0.275, Math.sin(a) * 0.275);
  }
  facing(ring(0, 0.036, -0.215, -0.2), 0, 0, m.rubber);
  s.at(phi, g, m.stringer, "outside");
}

/**
 * Ship quick disconnect: two narrow plates between guide rails, one for each propellant. The tower arm
 * loads the ship through it, and another ship docks to it to transfer propellant.
 */
function quickDisconnect(s: Section, y: number): void {
  const { m } = s;
  const g = new Group();
  g.rotation.y = Math.PI;
  g.position.y = y;
  const block = (w: number, h: number, d: number, material: Material, x: number, dy: number, out: number) =>
    g.add(mesh(new BoxGeometry(w, h, d), material, [x, dy, RADIUS + out]));
  const round = (profile: readonly P2[], material: Material, x: number, dy: number) =>
    g.add(mesh(revolve(profile, { segments: 36 }).rotateX(Math.PI / 2), material, [x, dy, RADIUS + 0.095]));
  block(0.86, 1, 0.09, m.castDark, 0, 0, 0.005);
  for (const side of [-1, 1]) {
    block(0.05, 1.04, 0.2, m.stringer, side * 0.41, 0, 0.07);
    block(0.27, 0.87, 0.05, m.titanium, side * 0.17, 0, 0.07);
    const core = side < 0 ? m.loxLine : m.ch4Line;
    round([[0.085, 0], [0.128, 0], [0.128, 0.05], [0.115, 0.075], [0.085, 0.075]], m.machined, side * 0.17, -0.02);
    round(ring(0, 0.085, 0, 0.02), core, side * 0.17, -0.02);
    round(ring(0.022, 0.045, 0, 0.05), m.machined, side * 0.17, -0.27);
  }
  // Pressurant and purge couplings share the methane side.
  for (let i = 0; i < 8; i++) round(ring(0.012, 0.024, 0, 0.04), m.machined, 0.17 + ((i % 2) - 0.5) * 0.09, 0.18 + Math.floor(i / 2) * 0.062);
  s.at(Math.PI, g, m.stringer, "outside");
}

/** The two leeward raceways, over whatever part of their run lies in this section. */
function raceways(s: Section): void {
  const { m } = s;
  const [bottom, top] = SECTION_SPAN[s.id];
  const { width, height, hood, collars } = RACEWAY;
  const from = Math.max(bottom, hood + 1.1);
  const to = Math.min(top, RACEWAY.top);
  for (const phi of RACEWAYS) {
    s.raceway(phi, from, to, width, height);
    for (const y of collars) {
      if (y < bottom || y > top) continue;
      const band = [y - 0.26, y + 0.26].map((at) => ({ polygon: cover(width + 0.16, height + 0.06), map: onHull(phi, RADIUS, at) }));
      s.at(phi, loft(band), m.titanium, "outside");
    }
    if (to === RACEWAY.top) {
      const cap = Array.from({ length: 8 }, (_, i) => {
        const k = Math.sqrt(1 - (i / 7.2) ** 2);
        return { polygon: cover(width * (0.4 + 0.6 * k), height * k), map: onHull(phi, RADIUS, to + i * 0.045) };
      });
      s.at(phi, loft(cap), m.stringer, "outside");
    }
    if (s.id !== "shipAft") continue;
    // The lower end flares into a hood, open at the bottom, that vents the engine bay.
    const inward = phi + Math.sign(Math.PI - phi) * degrees(2);
    const flare = [[hood, inward, 0.74, 0.3], [hood + 0.55, inward, 0.74, 0.3], [hood + 0.554, inward, 0.74, 0.3], [hood + 1.1, phi, width, height]] as const;
    s.at(phi, loft(flare.map(([y, at, w, h]) => ({ polygon: cover(w, h), map: onHull(at, RADIUS, y) }))), m.stringer, "outside");
    s.at(phi, bar(inward, RADIUS - 0.004, hood - 0.006, hood + 0.01, 0.64, 0.25), m.rubber, "outside");
  }
}

/** A band of short ribs across the bare leeward steel. */
function ribBand(s: Section, bottom: number, top: number): void {
  const clear = (phi: number) => phi > RIBS.from && phi < RIBS.to && RACEWAYS.every((r) => Math.abs(phi - r) > 0.11);
  s.stringers(RIBS.count, bottom, top, "outside", (phi) => !clear(phi));
}

function servicePorts(s: Section, y: number): void {
  const { m } = s;
  for (const azimuth of [137, 223]) {
    const phi = degrees(azimuth);
    const pod = new Group();
    pod.rotation.y = phi;
    pod.add(mesh(new BoxGeometry(0.82, 0.42, 0.13), m.titanium, [0, y, RADIUS + 0.04]));
    for (const side of [-1, 1]) {
      const bell = new Group();
      bell.position.set(side * 0.18, y, RADIUS + 0.09);
      bell.rotation.set(-0.4, side * 0.52, 0);
      const port = revolve([[0.08, 0], [0.128, 0.19], [0.116, 0.19], [0.053, 0.03], [0, 0.03], [0, 0]], { segments: 24 });
      bell.add(mesh(port.rotateX(Math.PI / 2), m.castDark));
      bell.add(mesh(revolve(ring(0.116, 0.132, 0.17, 0.195), { segments: 24 }).rotateX(Math.PI / 2), m.machined));
      pod.add(bell);
    }
    s.at(phi, pod, m.stringer, "outside");
  }
}

function aft(m: Materials): Section {
  const s = new Section("shipAft", m);
  const [bottom, top] = SECTION_SPAN.shipAft;
  const out = s.outside;
  s.barrel();
  s.arc(ring(INNER_RADIUS - 0.045, INNER_RADIUS - 0.002, bottom + 0.02, bottom + 0.2), m.machined, "outside");
  s.frames(bottom + 0.3, 75.95, 0.03, 0.61);
  s.frames(76.15, top - 0.1, 0.12, 0.915);
  s.stringers(48, 75.55, top - 0.3, "inside");
  raceways(s);
  ribBand(s, 77.55, 78.45);

  const surface = (profile: readonly P2[], material = m.stringer, segments = 96) => out.add(mesh(revolve(profile, { segments }), material));
  servicePorts(s, top - 1.75);
  quickDisconnect(s, DISCONNECT_Y);
  for (const azimuth of DOCKING.aft.azimuths) dockingDrogue(s, azimuth, DOCKING.aft.y);

  // Thrust cone from the puck out to the skirt.
  surface([[1.42, PUCK_Y + 0.24], [4.4, CONE_RIM], [4.4, CONE_RIM + 0.06], [1.42, PUCK_Y + 0.3]], m.steel);
  surface(ring(0, 1.5, PUCK_Y, PUCK_Y + 0.07), m.titanium);
  surface(ring(1.42, 1.5, PUCK_Y + 0.07, PUCK_Y + 0.34), m.machined);
  surface(ring(0.3, 0.36, PUCK_Y - 0.04, PUCK_Y + 0.004), m.machined);
  surface(ring(4.3, 4.42, CONE_RIM - 0.1, CONE_RIM + 0.09), m.machined);
  const coneY = (r: number) => PUCK_Y + 0.24 + ((r - 1.42) / 2.98) * (CONE_RIM - PUCK_Y - 0.24);
  for (let i = 0; i < 36; i++) {
    const phi = ((i + 0.5) / 36) * TAU;
    const web = loft(
      [-0.018, 0.018].map((at) => ({
        polygon: [[1.52, coneY(1.52) + 0.004], [1.52, coneY(1.52) - 0.15], [4.28, coneY(4.28) - 0.09], [4.28, coneY(4.28) + 0.004]] satisfies P2[],
        map: (r: number, y: number) => new Vector3(at, y, r),
      })),
    );
    out.add(mesh(web.rotateY(phi), m.stringer));
  }
  for (const r of [2.35, 3.55]) surface([[r - 0.05, coneY(r) - 0.2], [r + 0.05, coneY(r) - 0.2], [r + 0.05, coneY(r) + 0.01], [r - 0.05, coneY(r) + 0.01]], m.machined);

  // Engine mounts, propellant drops and the ring mains that feed them.
  const loxMain = 77.07;
  const ch4Main = 76.93;
  const { seaLevel, vacuum, gimbalY } = SHIP_ENGINES;
  const mount = (p: Vector3, y: number, foot: number) =>
    out.add(mesh(revolve([[0, gimbalY + 0.012], [0.085, gimbalY + 0.012], [foot, y], [0, y]], { segments: 28 }), m.machined, p));
  for (let i = 0; i < seaLevel.count; i++) {
    const phi = seaLevel.phase + (i / seaLevel.count) * TAU;
    mount(polar(phi, seaLevel.radius), PUCK_Y + 0.004, 0.2);
    const drop = polar(phi, seaLevel.radius - 0.33);
    out.add(mesh(revolve(ring(0.05, 0.082, gimbalY + 0.115, PUCK_Y + 0.004), { segments: 18 }), m.ch4Line, drop));
    // Branch from the ring main, hugging the puck past the gimbal mount.
    const under = PUCK_Y - 0.055;
    out.add(
      pipe(
        [polar(phi + 0.6, 1.67, ch4Main), polar(phi + 0.6, 1.56, ch4Main - 0.08), polar(phi + 0.58, 1.42, under), polar(phi + 0.5, 1, under), polar(phi + 0.35, 0.66, under), polar(phi + 0.1, 0.55, under)],
        0.045,
        m.ch4Line,
        36,
        12,
      ),
    );
  }
  const torus = (r: number, tube: number, y: number, material = m.loxLine) =>
    out.add(mesh(scaleUv(new TorusGeometry(r, tube, 14, 96), TAU * r, TAU * tube).rotateX(Math.PI / 2), material, [0, y, 0]));
  torus(2.02, 0.085, loxMain);
  torus(1.72, 0.06, ch4Main, m.ch4Line);
  for (let i = 0; i < vacuum.count; i++) {
    const phi = vacuum.phase + (i / vacuum.count) * TAU;
    const seat = polar(phi, vacuum.radius);
    // Fixed engines hang from a tripod under the cone.
    mount(seat, gimbalY + 0.22, 0.2);
    out.add(mesh(revolve(ring(0, 0.24, gimbalY + 0.22, gimbalY + 0.28), { segments: 28 }), m.machined, seat));
    for (const [da, r] of [[-0.24, 3.55], [0.24, 3.55], [-0.3, 2.35], [0.3, 2.35]] as const) {
      const top = polar(phi + da, r, coneY(r) - 0.14);
      const from = polar(phi, vacuum.radius, gimbalY + 0.27).lerp(new Vector3(top.x, gimbalY + 0.27, top.z), 0.16);
      out.add(rod(from, top, 0.055, m.stringer, 14));
    }
    const feed = vacuum.radius - 0.33;
    out.add(
      pipe([polar(phi, feed, gimbalY + 0.05), polar(phi, feed, gimbalY + 0.2), polar(phi + 0.1, feed - 0.35, ch4Main + 0.03), polar(phi + 0.2, 1.74, ch4Main)], 0.062, m.ch4Line, 30, 14),
      rod(polar(phi + 0.42, 2.02, loxMain), polar(phi + 0.42, 2.02, coneY(2.02) + 0.02), 0.075, m.loxLine, 16),
    );
    out.add(pipe([polar(phi - 0.13, 2.08, loxMain), polar(phi - 0.11, 2.6, loxMain - 0.02), polar(phi - 0.075, 2.95, gimbalY - 0.02), polar(phi - 0.06, 3.02, gimbalY - 0.24)], 0.05, m.loxLine, 30, 12));
  }

  // Bottles and avionics between the vacuum bells.
  for (const base of [60, 300]) {
    for (const da of [-13, -4.4, 4.4, 13]) s.bottle(degrees(base + da), 3.86, 75.15, 2.5, 0.25);
    const phi = degrees(base);
    for (const [da, y, w, h, material] of [[-0.12, 73.35, 0.62, 0.46, m.whitePaint], [0.09, 73.35, 0.5, 0.46, m.castDark]] as const) {
      const cabinet = new Group();
      cabinet.rotation.y = phi + da;
      cabinet.add(mesh(new BoxGeometry(w, h, 0.2), material, [0, y, INNER_RADIUS - 0.17]));
      cabinet.add(mesh(new BoxGeometry(w * 0.84, h * 0.76, 0.02), m.machined, [0, y, INNER_RADIUS - 0.278]));
      s.at(phi + da, cabinet);
    }
  }
  for (const deg of [32, 88, 97, 263, 272, 328]) {
    s.at(degrees(deg), bar(degrees(deg), INNER_RADIUS - 0.05, 72.6, 77.5, 0.1, -0.04), m.castDark);
  }
  return s;
}

function lox(m: Materials): Section {
  const s = new Section("shipLox", m);
  const [, top] = SECTION_SPAN.shipLox;
  const { inside } = s;
  s.barrel();
  s.dome(LOX_FLOOR, -1);
  s.dome(top, 1);
  s.frames(LOX_FLOOR + 0.4, top - 0.4);
  s.stringers(48, LOX_FLOOR + 0.25, top - 0.25, "inside");
  for (const y of [81.8, 83.8, 85.8, 87.8, 89.8]) s.baffle(y);
  raceways(s);
  hullPort(s, MARK.phi, 81.3, 0.33, 48);
  s.at(MARK.phi, hullMark("S43", MARK.phi, MARK.y, MARK.height), m.blackPaint, "outside");

  const tube = (profile: readonly P2[], material = m.ch4Line) => inside.add(mesh(revolve(profile, { segments: 48 }), material));
  tube(ring(TRANSFER - 0.03, TRANSFER, 77.15, top + 1.92));
  tube([[TRANSFER, top + 1.5], [TRANSFER + 0.02, top + 1.5], [0.7, top + 1.86], [0.66, top + 1.89], [TRANSFER, top + 1.62]], m.machined);
  for (let y = 80.2; y < top + 0.6; y += 1.85) {
    tube(ring(TRANSFER - 0.01, TRANSFER + 0.08, y, y + 0.045), m.machined);
    tube(ring(TRANSFER - 0.01, TRANSFER + 0.08, y + 0.05, y + 0.095), m.machined);
  }
  for (const y of [82.8, 86.6, 90.4]) {
    tube(ring(TRANSFER - 0.01, TRANSFER + 0.045, y - 0.08, y + 0.08), m.stringer);
    for (const phi of [0, 62, 116, 244, 298].map(degrees)) {
      inside.add(rod(polar(phi, TRANSFER + 0.03, y), polar(phi, INNER_RADIUS - 0.05, y + 0.28), 0.03, m.stringer, 10));
    }
  }
  s.vanes(LOX_FLOOR, TRANSFER - 0.01, 1.4, [[1.4, 77.42], [0.95, 78.37], [TRANSFER - 0.01, 78.37]]);
  // Level probe and vent line stand against the windward wall.
  s.line(degrees(8), 3.42, domePoint(LOX_FLOOR, -1, 0, 3.42).y, top + 1.1, 0.035, m.machined);
  s.line(degrees(-9), 3.35, domePoint(LOX_FLOOR, -1, 0, 3.35).y, top + 1.1, 0.07, m.loxLine);
  s.line(HEADER_LINE.lox, HEADER_LINE.r, domePoint(LOX_FLOOR, -1, 0, HEADER_LINE.r).y, top + 1.2, 0.085, m.loxLine);
  return s;
}

function ch4(m: Materials): Section {
  const s = new Section("shipCh4", m);
  const [bottom, top] = SECTION_SPAN.shipCh4;
  s.barrel();
  s.dome(top, 1);
  s.frames(bottom + 0.4, top - 0.4);
  s.stringers(48, bottom + 0.25, top - 0.25, "inside");
  for (const y of [95.8, 97.7, 99.6, 101.5, 103.4]) s.baffle(y);
  raceways(s);
  ribBand(s, 93.1, 93.7);
  ribBand(s, 104.35, 105.1);
  s.line(HEADER_LINE.lox, HEADER_LINE.r, bottom + 1.55, top + 1.2, 0.085, m.loxLine);
  s.line(HEADER_LINE.ch4, HEADER_LINE.r, bottom + 1.7, top + 1.2, 0.085, m.ch4Line);
  s.line(degrees(6), 3.42, bottom + 1.6, top + 1.1, 0.035, m.machined);
  s.line(degrees(-7), 3.35, bottom + 1.6, top + 1.1, 0.06, m.ch4Line);
  return s;
}

function bay(m: Materials): Section {
  const s = new Section("shipBay", m);
  const [bottom, top] = SECTION_SPAN.shipBay;
  s.barrel();
  s.frames(bottom + 0.4, top - 0.2, 0.13, 0.915);
  s.stringers(72, bottom + 0.25, top - 0.15, "inside");
  raceways(s);
  s.inside.add(payloadRack(m));

  // Deck over the methane dome. It carries the rack.
  const deck = DECK;
  s.inside.add(mesh(perforatedArc(1.6, INNER_RADIUS - 0.16, degrees(231), degrees(258), deck, 0.04, { pitch: 0.62, radius: 0.2 }), m.stringer));
  s.arc(ring(INNER_RADIUS - 0.3, INNER_RADIUS - 0.005, deck - 0.09, deck - 0.004), m.machined);
  s.line(HEADER_LINE.lox, HEADER_LINE.r, bottom + 1.55, top - 0.02, 0.085, m.loxLine);
  s.line(HEADER_LINE.ch4, HEADER_LINE.r, bottom + 1.55, top - 0.02, 0.085, m.ch4Line);
  // Harness ladders on the windward wall, avionics beside them.
  for (const phi of [-12, 0, 12].map(degrees)) {
    for (const da of [-0.045, 0.045]) s.at(phi, bar(phi + da, INNER_RADIUS - 0.16, bottom + 1.4, top - 0.1, 0.03, -0.03), m.whitePaint);
    for (let y = bottom + 1.6; y < top - 0.2; y += 0.3) s.at(phi, bar(phi, INNER_RADIUS - 0.165, y, y + 0.025, 0.36, -0.02), m.whitePaint);
  }
  for (const [deg, y] of [[42, 107.9], [42, 109.2], [55, 107.9], [-42, 107.9], [-42, 109.2], [-55, 107.9], [-60, 111.4]] as const) {
    const phi = degrees(deg);
    const cabinet = new Group();
    cabinet.rotation.y = phi;
    cabinet.add(mesh(new BoxGeometry(0.72, 0.95, 0.3), m.whitePaint, [0, y, INNER_RADIUS - 0.33]));
    cabinet.add(mesh(new BoxGeometry(0.6, 0.8, 0.02), m.machined, [0, y, INNER_RADIUS - 0.488]));
    s.at(phi, cabinet);
  }

  // Slot door on the leeward panel: frame, leaf and guide rails.
  const [y0, y1] = [FIRST - 0.37, FIRST + 0.58];
  const half = degrees(46);
  const slot = (from: number, to: number, y: number, h: number, proud: number, material = m.stringer) =>
    s.at(Math.PI, revolve(ring(RADIUS - 0.004, RADIUS + proud, y, y + h), { start: Math.PI + from, sweep: to - from, segments: 160 }), material, "outside");
  slot(-half, half, y1, 0.1, 0.05);
  slot(-half, half, y0 - 0.1, 0.1, 0.05);
  slot(-half, -half + degrees(1.3), y0, y1 - y0, 0.05);
  slot(half - degrees(1.3), half, y0, y1 - y0, 0.05);
  slot(-half + degrees(1.6), half - degrees(1.6), y0 + 0.03, y1 - y0 - 0.06, 0.014, m.titanium);
  for (const deg of [150, 165, 180, 195, 210]) {
    const phi = degrees(deg);
    s.at(phi, bar(phi, RADIUS + 0.012, y0 + 0.06, y1 - 0.06, 0.05, 0.03), m.stringer, "outside");
  }
  servicePorts(s, top - 2.55);
  for (const azimuth of DOCKING.bay.azimuths) dockingDrogue(s, azimuth, DOCKING.bay.y);
  // Catch fittings where the tile line steps out: a tiled wedge with a level underside over a steel pad.
  for (const phi of [degrees(90), degrees(-90)]) {
    const out = 0.44;
    // Rows from the hull to the outer end: [distance from the hull, half width, underside, top].
    const rows = [[-0.03, 0.78, 0, 0.9], [0.05, 0.7, 0, 0.8], [out - 0.004, 0.275, 0, 0.15], [out, 0.27, 0.005, 0.145]] as const;
    const body = loft(
      rows.map(([d, half, low, high]) => ({
        polygon: [[-half, low], [half, low], [Math.min(half, 0.275), high], [-Math.min(half, 0.275), high]] satisfies P2[],
        map: (x: number, y: number) => new Vector3(x, CATCH_PIN_Y + y, RADIUS + d - (x * x) / (2 * RADIUS) * Math.max(0, 1 - d / out)),
      })),
    );
    s.at(phi, body.rotateY(phi), m.fairingTps, "outside");
    s.at(phi, bar(phi, RADIUS + out - 0.3, CATCH_PIN_Y - 0.1, CATCH_PIN_Y + 0.02, 0.33, 0.27), m.machined, "outside");
  }
  for (const deg of [140, 145, 150, 155]) {
    const phi = degrees(deg);
    s.at(phi, revolve(ring(0.1, 0.17, 0, 0.05), { segments: 24 }).rotateX(Math.PI / 2).translate(0, 110.6, RADIUS - 0.01).rotateY(phi), m.machined, "outside");
  }
  return s;
}

/** Nose contour with points crowded towards the blunt tip. */
function noseContour(): P2[] {
  const [bottom, top] = SECTION_SPAN.shipNose;
  return Array.from({ length: 73 }, (_, i): P2 => {
    const y = bottom + (top - bottom) * (1 - (1 - i / 72) ** 2.4);
    return [i === 72 ? 0 : shipOuterRadius(y), y];
  });
}

function nose(m: Materials): Section {
  const s = new Section("shipNose", m);
  const { inside } = s;
  const contour = noseContour();
  const [bottom] = SECTION_SPAN.shipNose;
  s.hull(contour);
  const skin = (y: number) => {
    const slope = (shipOuterRadius(y + 0.05) - shipOuterRadius(y - 0.05)) / 0.1;
    return shipOuterRadius(y) - (WALL + 0.012) * Math.hypot(1, slope);
  };
  // The oxygen cone lies against the stringers, so the frames end below it.
  for (let y = bottom + 0.35; y < HEADER.loxCone.baseY - 0.2; y += y < 119.7 ? 0.915 : 0.7) {
    const r = Math.min(skin(y - 0.014), skin(y + 0.014));
    s.arc([[r, y - 0.014], [r, y + 0.014], [r - 0.1, y + 0.014], [r - 0.1, y + 0.05], [r - 0.12, y + 0.05], [r - 0.12, y - 0.05], [r - 0.1, y - 0.05], [r - 0.1, y - 0.014]], m.stringer);
  }
  const inner = offsetContour(contour, -WALL - 0.012);
  for (let i = 0; i < 36; i++) {
    const phi = ((i + 0.5) / 36) * TAU;
    const limit = i % 2 === 0 ? 122.9 : 119.9;
    const stations: LoftSection[] = inner
      .filter(([, y], j) => y < limit && j % 2 === 0)
      .map(([r, y]) => ({
        polygon: [[-0.022, 0], [0.022, 0], [0.022, -0.06], [-0.022, -0.06]],
        map: (a, b) => new Vector3(a, y, r + b).applyAxisAngle(UP, phi),
      }));
    s.at(phi, loft(stations));
  }

  // Oxygen header: a cone that shares the shape of the nose tip, closed by a shallow dome.
  const { baseY, tipY, wallInset, domeRise } = HEADER.loxCone;
  const flank = Array.from({ length: 41 }, (_, i): P2 => {
    const y = baseY + (tipY - baseY) * (1 - (1 - i / 40) ** 1.8);
    return [Math.min(shipOuterRadius(y) - wallInset, skin(y) - 0.005), y];
  });
  const rim = flank[0]?.[0] ?? 0;
  const floor = domeContour(rim, baseY, -domeRise, 20).reverse();
  inside.add(mesh(revolve([...floor, ...flank.slice(1), [0, tipY]], { segments: 96 }), m.steel));
  inside.add(mesh(revolve(ring(rim - 0.06, rim + 0.035, baseY - 0.07, baseY + 0.07), { segments: 96 }), m.machined));
  for (const at of [0.35, 0.66]) {
    const y = baseY + (tipY - baseY) * at;
    const r = shipOuterRadius(y) - wallInset;
    inside.add(mesh(revolve([[r - 0.05, y - 0.03], [r + 0.014, y - 0.03], [shipOuterRadius(y + 0.06) - wallInset + 0.014, y + 0.03], [r - 0.05, y + 0.03]], { segments: 96 }), m.stringer));
  }
  const sump = baseY - domeRise;
  inside.add(mesh(revolve([[0, sump - 0.1], [0.17, sump - 0.1], [0.17, sump - 0.08], [0.34, sump - 0.05], [0.34, sump + 0.05], [0, sump + 0.05]], { segments: 40 }), m.loxLine));
  // The weld flange hangs off the last ring frame.
  for (const phi of [10, 35, 60, 90, 122, 238, 270, 300, 325, 350].map(degrees)) {
    const wallY = baseY - 0.62;
    inside.add(rod(polar(phi, rim - 0.03, baseY - 0.05), polar(phi, skin(wallY) - 0.07, wallY), 0.03, m.machined, 10));
  }

  // Methane header: a sphere below it, on struts off the ring frames.
  const { y: ballY, r: ballR } = HEADER.ch4;
  const ball = new Group();
  ball.position.y = ballY;
  ball.add(mesh(scaleUv(new SphereGeometry(ballR, 72, 48), TAU * ballR, Math.PI * ballR), m.steel));
  for (const [at, half] of [[0, 0.07], [0.62, 0.02], [-0.62, 0.02]] as const) {
    const girth = Math.sqrt(1 - at * at) * ballR;
    ball.add(mesh(revolve(ring(girth - 0.04, girth + (at === 0 ? 0.05 : 0.012), at * ballR - half, at * ballR + half), { segments: 72 }), at === 0 ? m.machined : m.stringer));
  }
  for (const sign of [1, -1]) {
    const boss = revolve([[0, 0], [0.3, 0], [0.3, 0.06], [0.16, 0.08], [0.16, 0.1], [0, 0.1]], { segments: 36 });
    if (sign < 0) boss.rotateX(Math.PI);
    ball.add(mesh(boss, m.ch4Line, [0, sign * (ballR - 0.035), 0]));
  }
  inside.add(ball);
  for (const phi of [10, 60, 90, 122, 238, 270, 300, 350].map(degrees)) {
    for (const [from, to] of [[-0.03, -0.95], [0.03, 0.62]] as const) {
      const wallY = ballY + to;
      inside.add(rod(polar(phi, ballR + 0.02, ballY + from), polar(phi, skin(wallY) - 0.07, wallY), 0.034, m.machined, 12));
    }
  }
  const { r: lineR } = HEADER_LINE;
  // The LOX line drops from the sump and swings round the methane sphere.
  const l = HEADER_LINE.lox;
  const c = HEADER_LINE.ch4;
  inside.add(
    pipe([new Vector3(0, sump - 0.06, 0), new Vector3(0, sump - 0.3, 0), polar(l, 0.5, 120.55), polar(l, 1.4, 120), polar(l, 1.98, 119.1), polar(l, 2.14, 118.2), polar(l, 2.3, 116.9), polar(l, 2.75, 115.5), polar(l, lineR, 114.2), polar(l, lineR, 113.2), polar(l, lineR, bottom + 0.02)], 0.085, m.loxLine, 96, 18),
    pipe([new Vector3(0, ballY - ballR - 0.05, 0), new Vector3(0, 115.4, 0), polar(c, 0.8, 114.7), polar(c, 2.5, 114.1), polar(c, lineR, 113.4), polar(c, lineR, bottom + 0.02)], 0.085, m.ch4Line, 64, 18),
  );
  s.collar(HEADER_LINE.lox, lineR, bottom + 0.08, 0.085);
  s.collar(HEADER_LINE.ch4, lineR, bottom + 0.08, 0.085);
  for (const phi of [-60, 60, 100, 260].map(degrees)) s.bottle(phi, 3.5, 113.8, 1.7, 0.22);
  return s;
}

const UP = new Vector3(0, 1, 0);

export interface Ship {
  sections: Section[];
  /** Moving plates on the +x side, for anchors. */
  aftFlap: Group;
  forwardFlap: Group;
  /** Parent for engine callouts. It drops with the engines and hides while the skirt covers them. */
  engineNotes: Group;
  /** Tiled shells, bottom to top. */
  shields: Group[];
  flame: Flame;
  update(f: SimFrame, stageGap: number): void;
}

export function createShip(m: Materials): Ship {
  const sections = [aft(m), lox(m), ch4(m), bay(m), nose(m)];
  const section = (id: SectionId) => {
    const found = sections.find((s) => s.id === id);
    if (!found) throw new Error(`${id} is not a ship section`);
    return found;
  };

  const shields = sections.map((s) => {
    const steel = s.id === "shipNose" ? noseContour() : barrelContour(s.id);
    const shell = baked(tiledShell(m, steel, SECTION_SPAN[s.id][0]));
    s.group.add(shell);
    return shell;
  });

  for (const side of [1, -1] as const) {
    // The aft flap reaches past its section, so each section carries its own length of fairing.
    addHingeFairing(section("shipAft"), AFT_FLAP, side, 0, SECTION_SPAN.shipAft[1] - 0.0005);
    addHingeFairing(section("shipLox"), AFT_FLAP, side, SECTION_SPAN.shipLox[0] + 0.0005, Infinity);
    addHingeFairing(section("shipNose"), FORWARD_FLAP, side, 0, Infinity);
  }
  const aftFlap = new Flap(m, AFT_FLAP, 1);
  const forwardFlap = new Flap(m, FORWARD_FLAP, 1);
  const aftPair = [aftFlap, new Flap(m, AFT_FLAP, -1)];
  const forwardPair = [forwardFlap, new Flap(m, FORWARD_FLAP, -1)];
  for (const flap of aftPair) section("shipAft").group.add(flap.pivot);
  for (const flap of forwardPair) section("shipNose").group.add(flap.pivot);
  const flaps = [...aftPair, ...forwardPair];

  const { seaLevel, vacuum, gimbalY } = SHIP_ENGINES;
  const seaLength = 17;
  const vacuumLength = 15;
  const seaBank = new EngineBank(
    raptorExterior("seaLevel", "low", m),
    seats({ ...seaLevel, y: gimbalY, gimbals: true, group: "all" }),
    new Plume({ exitRadius: RAPTOR.exitRadius, length: seaLength, exitY: RAPTOR.y.exit, count: 3 }),
    RAPTOR.y.exit,
  );
  const vacuumBank = new EngineBank(
    raptorExterior("vacuum", "low", m),
    seats({ ...vacuum, y: gimbalY, gimbals: false, group: "all" }),
    new Plume({ exitRadius: RVAC.exitRadius, length: vacuumLength, exitY: -RVAC.length, kind: "vacuum", count: 3, spread: 3.6 }),
    -RVAC.length,
  );
  const engineNotes = new Group();
  seaBank.group.add(engineNotes);
  section("shipAft").group.add(seaBank.group, vacuumBank.group);

  return {
    sections,
    aftFlap: aftFlap.pivot,
    forwardFlap: forwardFlap.pivot,
    engineNotes,
    shields,
    flame: vacuumBank.flame,
    update(f, stageGap) {
      const drop = ENGINE_DROP * f.explode;
      const clearance = stageGap - drop + gimbalY - SECTION_SPAN.shipAft[0];
      seaBank.update(f, f.shipPlume, drop, Math.min(1, (clearance - RAPTOR.length) / seaLength));
      vacuumBank.update(f, f.shipPlume, drop, Math.min(1, (clearance - RVAC.length) / vacuumLength));
      engineNotes.visible = section("shipAft").interior.visible;
      const slide = SHIELD_REACH * stage(f.explode, 0.15, 1);
      for (const shield of shields) shield.position.z = slide;
      for (const flap of flaps) flap.update(f.flaps);
    },
  };
}
