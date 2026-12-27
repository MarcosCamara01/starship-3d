import { BoxGeometry, Group, SphereGeometry, TorusGeometry, Vector3 } from "three";
import { DOWNCOMER_RADIUS, HEADER, LOX_FLOOR as FLOOR, RADIUS, RAPTOR, RVAC, SECTION_SPAN, SHIP_ENGINES, shipOuterRadius, WALL } from "../../dimensions";
import type { SectionId, SimFrame } from "../../types";
import { baked, mesh, pipe, polar, revolve, ring, rod, scaleUv, stage, TAU, type P2 } from "../kit";
import type { Materials } from "../materials";
import { Plume } from "../plume";
import { raptorExterior } from "../raptorExterior";
import { EngineBank, seats } from "./engines";
import { addHingeFairing, AFT_FLAP, Flap, FORWARD_FLAP } from "./flaps";
import { DECK, FIRST, payloadRack } from "./payload";
import { degrees, INNER_RADIUS, Section } from "./section";
import { bar, loft, offsetContour, perforatedArc, type LoftSection } from "./shapes";
import { tiledShell } from "./tps";

const LOX_FLOOR = FLOOR.ship;
const PUCK_Y = 75.86;
const TRANSFER = DOWNCOMER_RADIUS.ship;
const RACEWAY = degrees(214);
/** Header lines keep their azimuth and radius from section to section, so they line up when assembled. */
const HEADER_LINE = { r: 3.25, lox: degrees(-44), ch4: degrees(-26) } as const;
const ENGINE_DROP = 5;
/** Travel of the tiled shell in the exploded view. */
const SHIELD_REACH = 5;

const barrelContour = (id: SectionId): P2[] => {
  const [bottom, top] = SECTION_SPAN[id];
  return [[RADIUS, bottom + 0.0005], [RADIUS, top - 0.0005]];
};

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
  s.frames(bottom + 0.3, 75, 0.03, 0.61);
  s.frames(75.2, top - 0.1, 0.12, 0.915);
  s.stringers(48, 74.6, top - 0.3, "inside");
  s.raceway(RACEWAY, bottom + 0.3, top);

  const surface = (profile: readonly P2[], material = m.stringer, segments = 96) => out.add(mesh(revolve(profile, { segments }), material));
  servicePorts(s, bottom + 5.75);
  const panel = new Group();
  panel.rotation.y = Math.PI;
  const panelY = bottom + 2.35;
  panel.add(mesh(new BoxGeometry(1.48, 1.18, 0.16), m.machined, [0, panelY, RADIUS + 0.015]));
  panel.add(mesh(new BoxGeometry(1.34, 1.04, 0.04), m.castDark, [0, panelY, RADIUS + 0.106]));
  for (const [x, h, r] of [[-0.31, 0.12, 0.245], [0.29, 0.12, 0.205], [-0.38, -0.31, 0.09], [0, -0.31, 0.09], [0.38, -0.31, 0.09]] as const) {
    const socket = revolve([[r, 0], [r, 0.12], [r * 0.76, 0.12], [r * 0.76, 0]], { segments: 32 });
    panel.add(mesh(socket.rotateX(Math.PI / 2), m.machined, [x, panelY + h, RADIUS + 0.125]));
  }
  s.at(Math.PI, panel, m.stringer, "outside");

  // Thrust cone from the puck out to the skirt.
  surface([[1.42, PUCK_Y + 0.24], [4.4, 77.6], [4.4, 77.66], [1.42, PUCK_Y + 0.3]], m.steel);
  surface(ring(0, 1.5, PUCK_Y, PUCK_Y + 0.07), m.titanium);
  surface(ring(1.42, 1.5, PUCK_Y + 0.07, PUCK_Y + 0.34), m.machined);
  surface(ring(0.3, 0.36, PUCK_Y - 0.04, PUCK_Y + 0.004), m.machined);
  surface(ring(4.3, 4.42, 77.5, 77.72), m.machined);
  const coneY = (r: number) => PUCK_Y + 0.24 + ((r - 1.42) / 2.98) * (77.6 - PUCK_Y - 0.24);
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
  const loxMain = 76.12;
  const ch4Main = 75.98;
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
    for (const da of [-13, -4.4, 4.4, 13]) s.bottle(degrees(base + da), 3.86, 74.2, 2.5, 0.25);
    const phi = degrees(base);
    for (const [da, y, w, h, material] of [[-0.12, 72.25, 0.62, 0.46, m.whitePaint], [0.09, 72.25, 0.5, 0.46, m.castDark]] as const) {
      const cabinet = new Group();
      cabinet.rotation.y = phi + da;
      cabinet.add(mesh(new BoxGeometry(w, h, 0.2), material, [0, y, INNER_RADIUS - 0.17]));
      cabinet.add(mesh(new BoxGeometry(w * 0.84, h * 0.76, 0.02), m.machined, [0, y, INNER_RADIUS - 0.278]));
      s.at(phi + da, cabinet);
    }
  }
  for (const deg of [32, 88, 97, 263, 272, 328]) {
    s.at(degrees(deg), bar(degrees(deg), INNER_RADIUS - 0.05, 71.4, 76.6, 0.1, -0.04), m.castDark);
  }
  return s;
}

function lox(m: Materials): Section {
  const s = new Section("shipLox", m);
  const [bottom, top] = SECTION_SPAN.shipLox;
  const { inside } = s;
  s.barrel();
  s.dome(LOX_FLOOR, -1);
  s.dome(top, 1);
  s.frames(LOX_FLOOR + 0.4, top - 0.4);
  s.stringers(48, LOX_FLOOR + 0.25, top - 0.25, "inside");
  for (const y of [81.35, 83.2, 85.05, 86.9, 88.75]) s.baffle(y);
  s.raceway(RACEWAY, bottom, top);

  const tube = (profile: readonly P2[], material = m.ch4Line) => inside.add(mesh(revolve(profile, { segments: 48 }), material));
  tube(ring(TRANSFER - 0.03, TRANSFER, 76.42, top + 1.92));
  tube([[TRANSFER, top + 1.5], [TRANSFER + 0.02, top + 1.5], [0.7, top + 1.86], [0.66, top + 1.89], [TRANSFER, top + 1.62]], m.machined);
  for (let y = 79.4; y < top + 0.6; y += 1.85) {
    tube(ring(TRANSFER - 0.01, TRANSFER + 0.08, y, y + 0.045), m.machined);
    tube(ring(TRANSFER - 0.01, TRANSFER + 0.08, y + 0.05, y + 0.095), m.machined);
  }
  for (const y of [82.3, 86, 89.7]) {
    tube(ring(TRANSFER - 0.01, TRANSFER + 0.045, y - 0.08, y + 0.08), m.stringer);
    for (const phi of [0, 62, 116, 244, 298].map(degrees)) {
      inside.add(rod(polar(phi, TRANSFER + 0.03, y), polar(phi, INNER_RADIUS - 0.05, y + 0.28), 0.03, m.stringer, 10));
    }
  }
  s.vanes(TRANSFER + 0.1, 76.82, 0.95, 1.1);
  // Level probe and vent line stand against the windward wall.
  s.line(degrees(8), 3.42, 77.7, top + 1.1, 0.035, m.machined);
  s.line(degrees(-9), 3.35, 77.7, top + 1.1, 0.07, m.loxLine);
  s.line(HEADER_LINE.lox, HEADER_LINE.r, 77.45, top + 1.2, 0.085, m.loxLine);
  return s;
}

function ch4(m: Materials): Section {
  const s = new Section("shipCh4", m);
  const [bottom, top] = SECTION_SPAN.shipCh4;
  s.barrel();
  s.dome(top, 1);
  s.frames(bottom + 0.4, top - 0.4);
  s.stringers(48, bottom + 0.25, top - 0.25, "inside");
  for (const y of [94.2, 96.05, 97.9, 99.75]) s.baffle(y);
  s.raceway(RACEWAY, bottom, top);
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
  s.raceway(RACEWAY, bottom, 104);
  s.inside.add(payloadRack(m));

  // Deck over the methane dome. It carries the rack.
  const deck = DECK;
  s.inside.add(mesh(perforatedArc(1.6, INNER_RADIUS - 0.16, degrees(231), degrees(258), deck, 0.04, { pitch: 0.62, radius: 0.2 }), m.stringer));
  s.arc(ring(INNER_RADIUS - 0.3, INNER_RADIUS - 0.005, deck - 0.09, deck - 0.004), m.machined);
  s.line(HEADER_LINE.lox, HEADER_LINE.r, bottom + 1.55, top - 0.02, 0.085, m.loxLine);
  s.line(HEADER_LINE.ch4, HEADER_LINE.r, bottom + 1.55, top - 0.02, 0.085, m.ch4Line);
  // Harness ladders on the windward wall, avionics beside them.
  for (const phi of [-12, 0, 12].map(degrees)) {
    for (const da of [-0.045, 0.045]) s.at(phi, bar(phi + da, INNER_RADIUS - 0.16, 104.3, top - 0.1, 0.03, -0.03), m.whitePaint);
    for (let y = 104.5; y < top - 0.2; y += 0.3) s.at(phi, bar(phi, INNER_RADIUS - 0.165, y, y + 0.025, 0.36, -0.02), m.whitePaint);
  }
  for (const [deg, y] of [[42, 105.2], [42, 106.5], [55, 105.2], [-42, 105.2], [-42, 106.5], [-55, 105.2], [-60, 109.7]] as const) {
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
  // Catch fittings below the forward hinges, separate from the lifting lugs.
  for (const side of [-1, 1]) {
    const phi = side * FORWARD_FLAP.azimuth;
    const pin = new Group();
    pin.rotation.y = phi;
    pin.add(mesh(new BoxGeometry(0.72, 0.73, 0.14), m.titanium, [0, top - 1.75, RADIUS + 0.04]));
    const boss = revolve([[0, 0], [0.29, 0], [0.22, 0.19], [0.15, 0.23], [0.15, 0.56], [0.22, 0.6], [0.22, 0.68], [0, 0.68]], { segments: 32 });
    pin.add(mesh(boss.rotateX(Math.PI / 2), m.machined, [0, top - 1.75, RADIUS + 0.1]));
    s.at(phi, pin, m.stringer, "outside");
  }
  // Lift points and purge vents.
  for (const deg of [112, 248]) {
    const phi = degrees(deg);
    const lug = new Group();
    lug.rotation.y = phi;
    lug.add(mesh(new BoxGeometry(0.5, 0.62, 0.05), m.steel, [0, 109.7, RADIUS + 0.014]));
    lug.add(mesh(revolve([[0, 0], [0.16, 0], [0.16, 0.07], [0.09, 0.1], [0.09, 0.3], [0.14, 0.32], [0.14, 0.4], [0, 0.4]], { segments: 32 }).rotateX(Math.PI / 2), m.machined, [0, 109.7, RADIUS + 0.036]));
    s.at(phi, lug, m.stringer, "outside");
  }
  for (const deg of [140, 145, 150, 155]) {
    const phi = degrees(deg);
    s.at(phi, revolve(ring(0.1, 0.17, 0, 0.05), { segments: 24 }).rotateX(Math.PI / 2).translate(0, 108.9, RADIUS - 0.01).rotateY(phi), m.machined, "outside");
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
  for (let y = bottom + 0.35; y < 121.4; y += y < 118 ? 0.915 : 0.7) {
    const r = Math.min(skin(y - 0.014), skin(y + 0.014));
    s.arc([[r, y - 0.014], [r, y + 0.014], [r - 0.1, y + 0.014], [r - 0.1, y + 0.05], [r - 0.12, y + 0.05], [r - 0.12, y - 0.05], [r - 0.1, y - 0.05], [r - 0.1, y - 0.014]], m.stringer);
  }
  const inner = offsetContour(contour, -WALL - 0.012);
  for (let i = 0; i < 36; i++) {
    const phi = ((i + 0.5) / 36) * TAU;
    const limit = i % 2 === 0 ? 121.6 : 118.6;
    const stations: LoftSection[] = inner
      .filter(([, y], j) => y < limit && j % 2 === 0)
      .map(([r, y]) => ({
        polygon: [[-0.022, 0], [0.022, 0], [0.022, -0.06], [-0.022, -0.06]],
        map: (a, b) => new Vector3(a, y, r + b).applyAxisAngle(UP, phi),
      }));
    s.at(phi, loft(stations));
  }

  // Header tanks: landing propellant, held on struts off the ring frames.
  for (const [key, { y, r }] of Object.entries(HEADER)) {
    const material = key === "lox" ? m.loxLine : m.ch4Line;
    const ball = new Group();
    ball.position.y = y;
    ball.add(mesh(scaleUv(new SphereGeometry(r, 72, 48), TAU * r, Math.PI * r), m.steel));
    for (const [at, half] of [[0, 0.07], [0.62, 0.02], [-0.62, 0.02]] as const) {
      const girth = Math.sqrt(1 - at * at) * r;
      ball.add(mesh(revolve(ring(girth - 0.04, girth + (at === 0 ? 0.05 : 0.012), at * r - half, at * r + half), { segments: 72 }), at === 0 ? m.machined : m.stringer));
    }
    for (const sign of [1, -1]) {
      const boss = revolve([[0, 0], [0.3, 0], [0.3, 0.06], [0.16, 0.08], [0.16, 0.1], [0, 0.1]], { segments: 36 });
      if (sign < 0) boss.rotateX(Math.PI);
      ball.add(mesh(boss, material, [0, sign * (r - 0.035), 0]));
    }
    inside.add(ball);
    for (const phi of [10, 60, 90, 122, 238, 270, 300, 350].map(degrees)) {
      for (const [from, to] of [[-0.03, -0.95], [0.03, 0.62]] as const) {
        const wallY = y + to;
        inside.add(rod(polar(phi, r + 0.02, y + from), polar(phi, skin(wallY) - 0.07, wallY), 0.034, m.machined, 12));
      }
    }
  }
  const { r: lineR } = HEADER_LINE;
  // The LOX line leaves the tip tank sideways and passes outside the CH4 tank.
  const l = HEADER_LINE.lox;
  inside.add(
    pipe([polar(l, HEADER.lox.r * 0.85, HEADER.lox.y - 0.85), polar(l, 1.95, 118.2), polar(l, 2.42, 117.4), polar(l, 2.72, 116.2), polar(l, 2.95, 114.6), polar(l, lineR, 112.8), polar(l, lineR, 111.6), polar(l, lineR, bottom + 0.02)], 0.085, m.loxLine, 80, 18),
    pipe([new Vector3(0, HEADER.ch4.y - HEADER.ch4.r - 0.05, 0), new Vector3(0, 113.5, 0), polar(HEADER_LINE.ch4, 0.8, 112.9), polar(HEADER_LINE.ch4, 2.5, 112.3), polar(HEADER_LINE.ch4, lineR, 111.6), polar(HEADER_LINE.ch4, lineR, bottom + 0.02)], 0.085, m.ch4Line, 64, 18),
  );
  s.collar(HEADER_LINE.lox, lineR, bottom + 0.08, 0.085);
  s.collar(HEADER_LINE.ch4, lineR, bottom + 0.08, 0.085);
  for (const phi of [-60, 60, 100, 260].map(degrees)) s.bottle(phi, 3.5, 112.15, 1.7, 0.22);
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
    new Plume({ exitRadius: RVAC.exitRadius, length: vacuumLength, exitY: -RVAC.length, vacuum: true, count: 3 }),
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
