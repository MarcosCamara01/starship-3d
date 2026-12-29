import { BoxGeometry, BufferGeometry, Group, SphereGeometry, TorusGeometry, Vector3 } from "three";
import { DOWNCOMER_RADIUS, HEADER, LOX_FLOOR as FLOOR, RADIUS, RAPTOR, RVAC, SECTION_SPAN, SHIP_ENGINES, shipOuterRadius, VEHICLE_WEDGE, WALL } from "../../dimensions";
import type { SectionId, SimFrame } from "../../types";
import { domeContour, mesh, pipe, polar, revolve, ring, rod, scaleUv, stage, TAU, type P2 } from "../kit";
import type { Materials } from "../materials";
import { Plume } from "../plume";
import { ch4InletPath, loxInletPath } from "../propulsion/profiles";
import { raptorExterior } from "../raptorExterior";
import { EngineBank, seats } from "./engines";
import { addHingeFairing, AFT_FLAP, Flap, FORWARD_FLAP } from "./flaps";
import { CENTRE_Z, DECK, FIRST, payloadRack } from "./payload";
import { degrees, domePoint, INNER_RADIUS, Section, type CoverStation } from "./section";
import { bar, loft, offsetContour, onHull, perforatedArc, type LoftSection } from "./shapes";
import { LEEWARD, tiledShell, type TileArc } from "./tps";

const LOX_FLOOR = FLOOR.ship;
const PUCK_Y = 76.81;
/** Where the thrust cone meets the skirt. Any higher and the belly of the oxygen tank would touch the cone. */
const CONE_RIM = 77.97;
const TRANSFER = DOWNCOMER_RADIUS.ship;
/** Two covered raceways either side of the quick disconnect, 20 degrees off the leeward line. */
export const RACEWAYS = [160, 200] as const;
/** They swell over the valves at the foot, over the common dome and over the methane dome. */
const RACEWAY_LINE: readonly CoverStation[] = [
  [75.5, 0.5, 0.1], [75.95, 0.96, 0.34], [77.7, 0.96, 0.34], [78.2, 0.6, 0.24],
  [91.2, 0.6, 0.24], [91.8, 0.96, 0.36], [93.9, 0.96, 0.36], [94.5, 0.6, 0.24],
  [99.6, 0.6, 0.24], [100.1, 0.92, 0.34], [104.3, 0.92, 0.34], [105.15, 0.18, 0.06],
];
/** Lower edge of the tiles that wrap the whole nose tip. */
const NOSECAP_Y = 120.55;
/** Attitude thrusters beside the X of the payload bay. */
export const THRUSTERS = { azimuths: [146, 214], y: 111.62 } as const;
/** Ship quick disconnect, between the feet of the raceways. */
export const QUICK_DISCONNECT_Y = 76.65;
/** Leeward sockets that hold two ships together for refuelling: a pair under the payload door, a pair aft. */
export const DOCKING = { bay: { azimuths: [140, 220], y: 106.25 }, aft: { azimuths: [156, 204], y: 74.8 } } as const;
export const TRANSFER_PORT_Y = 74.8;
/** Header lines keep their azimuth and radius from section to section, so they line up when assembled. */
const HEADER_LINE = { r: 3.25, lox: degrees(-44), ch4: degrees(-26) } as const;
export const CATCH_PIN_Y = SECTION_SPAN.shipBay[1] - 1.55;
export const LIFT_POINT_Y = SECTION_SPAN.shipBay[1] - 0.6;
const ENGINE_DROP = 5;
/** Travel of the aft flaps, outboard, in the exploded view. */
const FLAP_REACH = 1.6;
/** Travel of the tiled shell in the exploded view. */
const SHIELD_REACH = 5;

const barrelContour = (id: SectionId): P2[] => {
  const [bottom, top] = SECTION_SPAN[id];
  return [[RADIUS, bottom], [RADIUS, top]];
};

/** Heights at which an upright pipe with its collar ends on a dome of rim `rim`, below its skin or on top of it. */
const underDome = (rim: number, r: number, radius: number) => domePoint(rim, 1, 0, r + radius * 1.32, -0.045).y;
const overDome = (rim: number, r: number, radius: number) => domePoint(rim, 1, 0, r + radius * 1.32, 0.02).y;

/**
 * The company X on the hull, `size` metres tall: a straight stroke and a long one that sweeps off to the
 * right. Both are laid as narrow strips, so the paint follows the curve of the steel.
 */
function emblem(s: Section, y: number, size: number, material: Materials["charcoal"] | Materials["whitePaint"]): void {
  const bezier = ([a, b, c, d]: readonly [P2, P2, P2, P2]) => (t: number): P2 => {
    const u = 1 - t;
    const mix = (i: 0 | 1) => u ** 3 * a[i] + 3 * u * u * t * b[i] + 3 * u * t * t * c[i] + t ** 3 * d[i];
    return [mix(0), mix(1)];
  };
  const line = (a: P2, b: P2) => (t: number): P2 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  const strokes = [
    [line([-0.35, 0.5], [0.81, -0.5]), line([-0.81, 0.5], [0.35, -0.5])],
    [bezier([[-0.85, -0.5], [0.1, 0.45], [1.2, 1], [2.79, 1.06]]), bezier([[-0.37, -0.5], [0.35, 0.24], [1.3, 0.86], [2.79, 1.06]])],
  ] as const;
  const steps = 24;
  for (const [upper, lower] of strokes) {
    const at = ([x, h]: P2) => polar(Math.PI + (x * size) / RADIUS, RADIUS + 0.004, y + h * size);
    const points = Array.from({ length: steps }, (_, i) => {
      const [a, b, c, d] = [upper(i / steps), lower(i / steps), upper((i + 1) / steps), lower((i + 1) / steps)].map(at) as [Vector3, Vector3, Vector3, Vector3];
      return [a, b, d, a, d, c];
    }).flat();
    const g = new BufferGeometry().setFromPoints(points);
    g.computeVertexNormals();
    s.at(Math.PI, g, material, "outside");
  }
}

/** Passive docking drogue: a funnel that guides the probe of the other ship into a latch ring. */
function dockingDrogue(s: Section, azimuth: number, y: number): void {
  const { m } = s;
  const phi = degrees(azimuth);
  const g = new Group();
  g.rotation.y = phi;
  const out = (profile: readonly P2[], material = m.machined, x = 0, dy = 0) =>
    g.add(mesh(revolve(profile, { segments: 48 }).rotateX(Math.PI / 2), material, [x, y + dy, RADIUS]));
  out([[0.3, -0.02], [0.52, -0.02], [0.46, 0.13], [0.42, 0.16], [0.4, 0.16], [0.34, 0.1]], m.titanium);
  out([[0.13, 0.012], [0.16, 0.012], [0.41, 0.155], [0.385, 0.165], [0.13, 0.03]], m.machined);
  out(ring(0, 0.135, 0, 0.014), m.castDark);
  out(ring(0.13, 0.165, 0.01, 0.05), m.castDark);
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * TAU;
    out(ring(0, 0.03, 0.02, 0.075), m.stringer, Math.sin(a) * 0.215, Math.cos(a) * 0.215);
  }
  s.at(phi, g, m.stringer, "outside");
}

/** Feed connections for ship-to-ship transfer, between the aft drogues: one socket per propellant. */
function transferPort(s: Section, y: number): void {
  const { m } = s;
  const g = new Group();
  g.rotation.y = Math.PI;
  g.add(mesh(new BoxGeometry(1.3, 0.62, 0.12), m.titanium, [0, y, RADIUS + 0.02]));
  g.add(mesh(new BoxGeometry(1.16, 0.48, 0.03), m.castDark, [0, y, RADIUS + 0.085]));
  for (const [x, material] of [[-0.3, m.loxLine], [0.3, m.ch4Line]] as const) {
    g.add(mesh(revolve([[0.1, 0], [0.19, 0], [0.19, 0.1], [0.16, 0.13], [0.13, 0.13], [0.1, 0.06]], { segments: 36 }).rotateX(Math.PI / 2), m.machined, [x, y, RADIUS + 0.095]));
    g.add(mesh(revolve(ring(0, 0.1, 0, 0.03), { segments: 28 }).rotateX(Math.PI / 2), material, [x, y, RADIUS + 0.095]));
  }
  s.at(Math.PI, g, m.stringer, "outside");
}

/**
 * Ship quick disconnect, where the tower arm loads both propellants: a recessed pocket behind a bevelled
 * armour lip, two large cryogenic sockets, purge and pressurant couplings and the avionics umbilical.
 */
function quickDisconnect(s: Section, y: number): void {
  const { m } = s;
  const g = new Group();
  g.rotation.y = Math.PI;
  g.position.y = y;
  // Lofted upwards, so that its back follows the skin and never shows inside the skirt.
  const seat = RADIUS - WALL + 0.005;
  const course = (at: number, w: number, proud: number): LoftSection => ({
    polygon: [
      ...Array.from({ length: 9 }, (_, i): P2 => {
        const x = w * (i / 4 - 1);
        return [x, Math.sqrt(seat ** 2 - x ** 2)];
      }),
      [w, RADIUS + 0.03],
      [w * 0.93, RADIUS + proud],
      [-w * 0.93, RADIUS + proud],
      [-w, RADIUS + 0.03],
    ],
    map: (x, z) => new Vector3(x, at, z),
  });
  const rows = [[0.68, 0.7, 0.031], [0.63, 0.75, 0.1], [0.52, 0.86, 0.1]] as const;
  g.add(
    mesh(
      loft([...rows.map(([at, w, proud]) => course(-at, w, proud)), ...[...rows].reverse().map(([at, w, proud]) => course(at, w, proud))]),
      m.castDark,
    ),
  );
  const face = RADIUS + 0.1;
  // Frame bars stand proud of the plate, so the sockets sit in a pocket.
  for (const side of [-1, 1]) {
    g.add(mesh(new BoxGeometry(1.5, 0.09, 0.13), m.titanium, [0, side * 0.56, face + 0.06]));
    g.add(mesh(new BoxGeometry(0.09, 1.21, 0.13), m.titanium, [side * 0.75, 0, face + 0.06]));
  }
  const socket = (x: number, dy: number, r: number, core: typeof m.steel) => {
    g.add(mesh(revolve([[r * 0.72, 0], [r * 1.12, 0], [r * 1.12, 0.03], [r, 0.05], [r, 0.12], [r * 0.9, 0.14], [r * 0.72, 0.14]], { segments: 40 }).rotateX(Math.PI / 2), m.machined, [x, dy, face]));
    g.add(mesh(revolve(ring(0, r * 0.72, 0, 0.05), { segments: 32 }).rotateX(Math.PI / 2), core, [x, dy, face]));
  };
  // Warm seal rings mark the two main sockets.
  for (const [x, core] of [[-0.34, m.loxLine], [0.34, m.ch4Line]] as const) {
    socket(x, 0.14, 0.26, core);
    g.add(mesh(revolve(ring(0.292, 0.33, 0, 0.034), { segments: 40 }).rotateX(Math.PI / 2), m.copper, [x, 0.14, face]));
  }
  for (const x of [-0.56, -0.3, -0.04]) socket(x, -0.34, 0.075, m.castDark);
  g.add(mesh(new BoxGeometry(0.44, 0.2, 0.1), m.machined, [0.4, -0.34, face + 0.04]));
  g.add(mesh(new BoxGeometry(0.36, 0.13, 0.02), m.castDark, [0.4, -0.34, face + 0.095]));
  s.at(Math.PI, g, m.stringer, "outside");
}

/** Attitude thrusters: two bores behind a dark plate that lies flush with the hull. */
function thrusters(s: Section): void {
  const { m } = s;
  const [w, h] = [0.32, 0.43];
  for (const azimuth of THRUSTERS.azimuths) {
    const phi = degrees(azimuth);
    const plate = (half: number, tall: number, proud: number) =>
      loft([-tall, 0.09 - tall, tall - 0.09, tall].map((dy, i) => {
        const x = i === 0 || i === 3 ? half - 0.09 : half;
        return { polygon: [[-x, -0.01], [-x, proud], [0, proud], [x, proud], [x, -0.01]] satisfies P2[], map: onHull(phi, RADIUS, THRUSTERS.y + dy) };
      }));
    s.at(phi, plate(w + 0.035, h + 0.035, 0.012), m.stringer, "outside");
    s.at(phi, plate(w, h, 0.024), m.charcoal, "outside");
    for (const dy of [-0.19, 0.19]) {
      const at = (profile: readonly P2[], material = m.castDark) =>
        s.at(phi, mesh(revolve(profile, { segments: 28 }).rotateX(Math.PI / 2).translate(0, THRUSTERS.y + dy, RADIUS + 0.02).rotateY(phi), material), material, "outside");
      at(ring(0.115, 0.14, 0, 0.022), m.gridFin);
      at(ring(0, 0.115, 0, 0.008));
    }
  }
}

function raceways(s: Section): void {
  for (const azimuth of RACEWAYS) s.cover(degrees(azimuth), RACEWAY_LINE);
}

/** Band of upright stringers round the bare side. It stops at the tiles, the raceways and the flap fairings. */
function stringerBand(s: Section, bottom: number, top: number, skip: (azimuth: number) => boolean = () => false): void {
  s.stringers(112, bottom, top, "outside", (phi) => {
    const azimuth = (phi * 180) / Math.PI;
    return Math.abs(azimuth - 180) > 78 || RACEWAYS.some((r) => Math.abs(azimuth - r) < 7) || skip(azimuth);
  });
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

  const surface = (profile: readonly P2[], material = m.stringer, segments = 96) => out.add(mesh(revolve(profile, { segments }), material));
  const beside = (azimuth: number) => Math.abs(azimuth - 180) < 12;
  stringerBand(s, 75.95, 77.2, beside);
  stringerBand(s, 77.32, 78.45, beside);
  // Finer than the bands above, they run on to the foot of the skirt and make room for the sockets and the X.
  stringerBand(s, 75.42, 75.85);
  stringerBand(s, 74.2, 75.32, (azimuth) => Math.abs(azimuth - 180) < 9.5 || DOCKING.aft.azimuths.some((a) => Math.abs(azimuth - a) < 8));
  stringerBand(s, bottom + 0.35, 74.1, (azimuth) => azimuth > 172 && azimuth < 202);
  emblem(s, 73.1, 0.55, m.whitePaint);
  quickDisconnect(s, QUICK_DISCONNECT_Y);
  for (const azimuth of DOCKING.aft.azimuths) dockingDrogue(s, azimuth, DOCKING.aft.y);
  transferPort(s, TRANSFER_PORT_Y);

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
  const loxMain = 76.98;
  const ch4Main = 76.9;
  const { seaLevel, vacuum, gimbalY } = SHIP_ENGINES;
  const mount = (p: Vector3, y: number, foot: number) =>
    out.add(mesh(revolve([[0, gimbalY + 0.012], [0.085, gimbalY + 0.012], [foot, y], [0, y]], { segments: 28 }), m.machined, p));
  /** Mouth of an engine inlet on the vehicle, at the height of the gimbal. */
  const mouth = (path: Vector3[], seat: { position: Vector3; yaw: number }) =>
    (path.at(-1) ?? new Vector3()).setY(0).applyAxisAngle(UP, seat.yaw).add(seat.position);
  const raised = (p: Vector3, y: number) => new Vector3(p.x, y, p.z);
  const foot = gimbalY - 0.015;
  const under = PUCK_Y - 0.055;
  const places = (ring: typeof seaLevel | typeof vacuum) => seats({ ...ring, y: gimbalY, gimbals: false, group: "all" });
  places(seaLevel).forEach((seat, i) => {
    const phi = seaLevel.phase + (i / seaLevel.count) * TAU;
    mount(polar(phi, seaLevel.radius), PUCK_Y + 0.004, 0.2);
    const ch4 = mouth(ch4InletPath(), seat);
    const lox = mouth(loxInletPath(), seat);
    out.add(mesh(revolve(ring(0.052, 0.078, foot, PUCK_Y + 0.004), { segments: 18 }), m.ch4Line, raised(ch4, 0)));
    out.add(mesh(revolve(ring(0.048, 0.074, foot, PUCK_Y + 0.004), { segments: 18 }), m.loxLine, raised(lox, 0)));
    // Branches from the ring mains, hugging the puck past the gimbal mount.
    out.add(
      pipe(
        [polar(phi + 0.6, 1.67, ch4Main), polar(phi + 0.6, 1.56, ch4Main - 0.08), polar(phi + 0.58, 1.42, under), polar(phi + 0.5, 1, under), polar(phi + 0.35, 0.62, under), polar(phi + 0.12, 0.47, under), raised(ch4, under)],
        0.045,
        m.ch4Line,
        36,
        12,
      ),
      pipe(
        [polar(phi - 0.42, 2.02, loxMain), polar(phi - 0.42, 1.88, 76.86), polar(phi - 0.41, 1.72, 76.79), polar(phi - 0.38, 1.45, under), raised(lox, under)],
        0.045,
        m.loxLine,
        36,
        12,
      ),
    );
  });
  const torus = (r: number, tube: number, y: number, material = m.loxLine) =>
    out.add(mesh(scaleUv(new TorusGeometry(r, tube, 14, 96), TAU * r, TAU * tube).rotateX(Math.PI / 2), material, [0, y, 0]));
  torus(2.02, 0.085, loxMain);
  torus(1.72, 0.06, ch4Main, m.ch4Line);
  places(vacuum).forEach((place, i) => {
    const phi = vacuum.phase + (i / vacuum.count) * TAU;
    const seat = polar(phi, vacuum.radius);
    // Fixed engines hang from a tripod under the cone.
    mount(seat, gimbalY + 0.22, 0.2);
    out.add(mesh(revolve(ring(0, 0.24, gimbalY + 0.22, gimbalY + 0.28), { segments: 28 }), m.machined, seat));
    for (const [da, r] of [[-0.24, 3.55], [0.24, 3.55], [-0.3, 2.35], [0.3, 2.35]] as const) {
      const top = polar(phi + da, r, coneY(r) - 0.08);
      const from = polar(phi, vacuum.radius, gimbalY + 0.27).lerp(new Vector3(top.x, gimbalY + 0.27, top.z), 0.16);
      out.add(rod(from, top, 0.055, m.stringer, 14));
    }
    // Both feeds rise out of their inlet and pass under the struts and the oxygen main.
    const ch4 = mouth(ch4InletPath(), place);
    const lox = mouth(loxInletPath(), place);
    out.add(
      pipe([raised(ch4, foot), raised(ch4, 76.72), polar(phi, 2.6, 76.8), polar(phi, 2.3, 76.82), polar(phi, 2.02, 76.82), polar(phi, 1.76, ch4Main)], 0.062, m.ch4Line, 40, 14),
      pipe([raised(lox, foot), raised(lox, 76.72), polar(phi - 0.135, 3.1, 76.79), polar(phi - 0.18, 2.6, 76.8), polar(phi - 0.2, 2.25, 76.88), polar(phi - 0.2, 2.03, loxMain)], 0.055, m.loxLine, 40, 14),
      rod(polar(phi + 0.42, 2.02, loxMain), polar(phi + 0.42, 2.02, coneY(2.02) + 0.02), 0.075, m.loxLine, 16),
    );
  });

  // Bottles and avionics between the vacuum bells.
  for (const base of [60, 300]) {
    for (const da of [-13, -4.4, 4.4, 13]) s.bottle(degrees(base + da), 3.86, 75.15, 2.5, 0.25);
    const phi = degrees(base);
    for (const [da, y, w, h, material] of [[-0.12, 73.35, 0.62, 0.46, m.whitePaint], [0.09, 73.35, 0.5, 0.46, m.castDark]] as const) {
      const cabinet = new Group();
      cabinet.rotation.y = phi + da;
      cabinet.add(mesh(new BoxGeometry(w, h, 0.2), material, [0, y, INNER_RADIUS - 0.104]));
      cabinet.add(mesh(new BoxGeometry(w * 0.84, h * 0.76, 0.02), m.machined, [0, y, INNER_RADIUS - 0.212]));
      s.at(phi + da, cabinet);
    }
  }
  for (const deg of [32, 88, 97, 263, 272, 328]) {
    s.at(degrees(deg), bar(degrees(deg), INNER_RADIUS + 0.003, 72.6, 77.5, 0.1, -0.05), m.castDark);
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
      inside.add(rod(polar(phi, TRANSFER + 0.03, y), polar(phi, INNER_RADIUS - 0.004, y + 0.28), 0.03, m.stringer, 10));
    }
  }
  s.vanes(LOX_FLOOR, TRANSFER - 0.01, 1.4, [[1.4, 77.42], [0.95, 78.37], [TRANSFER - 0.01, 78.37]]);
  // Level probe and vent line stand against the windward wall.
  s.line(degrees(8), 3.42, domePoint(LOX_FLOOR, -1, 0, 3.42).y, underDome(top, 3.42, 0.035), 0.035, m.machined);
  s.line(degrees(-9), 3.35, domePoint(LOX_FLOOR, -1, 0, 3.35).y, underDome(top, 3.35, 0.07), 0.07, m.loxLine);
  s.line(HEADER_LINE.lox, HEADER_LINE.r, domePoint(LOX_FLOOR, -1, 0, HEADER_LINE.r).y, underDome(top, HEADER_LINE.r, 0.085), 0.085, m.loxLine);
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
  // Outside, only the two domes show, as bands that carry the load past them.
  stringerBand(s, bottom + 0.1, bottom + 0.85);
  stringerBand(s, top - 1.35, top - 0.2);
  for (const [phi, r, radius, material] of [
    [HEADER_LINE.lox, HEADER_LINE.r, 0.085, m.loxLine],
    [HEADER_LINE.ch4, HEADER_LINE.r, 0.085, m.ch4Line],
    [degrees(6), 3.42, 0.035, m.machined],
    [degrees(-7), 3.35, 0.06, m.ch4Line],
  ] as const) {
    s.line(phi, r, overDome(bottom, r, radius), underDome(top, r, radius), radius, material);
  }
  return s;
}

function bay(m: Materials): Section {
  const s = new Section("shipBay", m);
  const [bottom, top] = SECTION_SPAN.shipBay;
  s.barrel();
  s.frames(bottom + 0.4, top - 0.2, 0.13, 0.915);
  s.stringers(72, bottom + 0.25, top - 0.15, "inside");
  s.inside.add(payloadRack(m));

  // Deck over the methane dome. It carries the rack.
  const deck = DECK;
  const [shelf, rim] = [1.6, INNER_RADIUS - 0.16];
  const opening = VEHICLE_WEDGE.center + VEHICLE_WEDGE.width / 2;
  s.inside.add(mesh(perforatedArc(shelf, rim, opening, TAU - VEHICLE_WEDGE.width, deck, 0.04, { pitch: 0.62, radius: 0.2 }), m.stringer));
  for (const [phi, out] of [[opening, -1], [opening - VEHICLE_WEDGE.width, 1]] as const) {
    s.inside.add(mesh(new BoxGeometry(0.004, 0.042, rim - shelf - 0.02).translate(out * 0.0005, deck + 0.02, (shelf + rim) / 2).rotateY(phi), m.cutFace));
  }
  // The rack overhangs the opening, so a beam under its edge hands the load to the wall on both sides.
  const edge = CENTRE_Z - 1.38;
  s.inside.add(mesh(new BoxGeometry(6.2, 0.1, 0.12), m.machined, [0, deck - 0.05, edge]));
  for (const side of [-1, 1]) {
    for (const [x, azimuth, y] of [[1.1, 126.5, deck - 0.62], [2.3, 121, deck - 0.5]] as const) {
      s.inside.add(rod(new Vector3(side * x, deck - 0.06, edge), polar(degrees(side * azimuth), INNER_RADIUS - 0.03, y), 0.045, m.machined, 12));
    }
  }
  s.arc(ring(INNER_RADIUS - 0.3, INNER_RADIUS - 0.005, deck - 0.09, deck - 0.004), m.machined);
  const lineFoot = overDome(bottom, HEADER_LINE.r, 0.085);
  s.line(HEADER_LINE.lox, HEADER_LINE.r, lineFoot, top - 0.02, 0.085, m.loxLine);
  s.line(HEADER_LINE.ch4, HEADER_LINE.r, lineFoot, top - 0.02, 0.085, m.ch4Line);
  // Harness ladders on the windward wall, avionics beside them.
  for (const phi of [-12, 0, 12].map(degrees)) {
    for (const da of [-0.045, 0.045]) s.at(phi, bar(phi + da, INNER_RADIUS - 0.16, bottom + 1.4, top - 0.1, 0.03, -0.03), m.whitePaint);
    for (let y = bottom + 1.6; y < top - 0.2; y += 0.3) s.at(phi, bar(phi, INNER_RADIUS - 0.165, y, y + 0.025, 0.36, -0.02), m.whitePaint);
  }
  for (const [deg, y] of [[42, 107.9], [42, 109.2], [55, 107.9], [-42, 107.9], [-42, 109.2], [-55, 107.9], [-60, 111.4]] as const) {
    const phi = degrees(deg);
    const cabinet = new Group();
    cabinet.rotation.y = phi;
    cabinet.add(mesh(new BoxGeometry(0.72, 0.95, 0.3), m.whitePaint, [0, y, INNER_RADIUS - 0.298]));
    cabinet.add(mesh(new BoxGeometry(0.6, 0.8, 0.02), m.machined, [0, y, INNER_RADIUS - 0.456]));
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
  thrusters(s);
  emblem(s, THRUSTERS.y - 0.12, 0.55, m.charcoal);
  for (const azimuth of DOCKING.bay.azimuths) dockingDrogue(s, azimuth, DOCKING.bay.y);
  // Catch pins below the forward hinges: forged base, load gussets, thermal collar and the pin itself.
  for (const side of [-1, 1]) {
    const phi = side * FORWARD_FLAP.azimuth;
    const pin = new Group();
    pin.rotation.y = phi;
    pin.position.set(0, CATCH_PIN_Y, 0);
    pin.add(mesh(new BoxGeometry(0.64, 0.66, 0.14), m.gridFin, [0, 0, RADIUS + 0.03]));
    pin.add(mesh(new BoxGeometry(0.48, 0.5, 0.07), m.gridFin, [0, 0, RADIUS + 0.12]));
    const boss = revolve([[0, 0], [0.23, 0], [0.18, 0.12], [0.13, 0.16], [0.13, 0.46], [0.18, 0.49], [0.18, 0.56], [0, 0.56]], { segments: 40 });
    pin.add(mesh(boss.rotateX(Math.PI / 2), m.machined, [0, 0, RADIUS + 0.12]));
    for (const x of [-0.26, 0, 0.26]) {
      const gusset = loft([x - 0.022, x + 0.022].map((at) => ({
        polygon: [[RADIUS, -0.72], [RADIUS + 0.06, -0.72], [RADIUS + 0.24, -0.3], [RADIUS + 0.24, -0.2], [RADIUS, -0.2]] satisfies P2[],
        map: (z: number, y: number) => new Vector3(at, y, z),
      })));
      pin.add(mesh(gusset, m.gridFin));
    }
    s.at(phi, pin, m.stringer, "outside");
  }
  // Lift points and purge vents.
  for (const deg of [112, 248]) {
    const phi = degrees(deg);
    const lug = new Group();
    lug.rotation.y = phi;
    lug.position.y = LIFT_POINT_Y;
    lug.add(mesh(new BoxGeometry(0.5, 0.56, 0.05), m.steel, [0, 0, RADIUS + 0.014]));
    lug.add(mesh(revolve([[0, 0], [0.16, 0], [0.16, 0.07], [0.09, 0.1], [0.09, 0.3], [0.14, 0.32], [0.14, 0.4], [0, 0.4]], { segments: 32 }).rotateX(Math.PI / 2), m.machined, [0, 0, RADIUS + 0.036]));
    s.at(phi, lug, m.stringer, "outside");
  }
  for (const deg of [140, 145, 150, 155]) {
    const phi = degrees(deg);
    const vent = (profile: readonly P2[]) => revolve(profile, { segments: 24 }).rotateX(Math.PI / 2).translate(0, 110.6, RADIUS - 0.01).rotateY(phi);
    s.at(phi, vent(ring(0.1, 0.17, 0, 0.05)), m.machined, "outside");
    s.at(phi, vent(ring(0, 0.1, 0, 0.018)), m.castDark, "outside");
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
  // Tiles wrap the whole tip. The part over the leeward panel opens with it.
  const cap = (start: number, end: number, ends: TileArc["ends"]) => tiledShell(m, contour, bottom, { start, sweep: end - start, ends }, NOSECAP_Y);
  const [from, to] = [VEHICLE_WEDGE.center - VEHICLE_WEDGE.width / 2, VEHICLE_WEDGE.center + VEHICLE_WEDGE.width / 2];
  s.at(Math.PI, cap(from, to, ["cut", "cut"]), m.hullTps, "outside");
  s.outside.add(cap(LEEWARD.start, from, ["flush", "cut"]), cap(to, LEEWARD.start + LEEWARD.sweep, ["cut", "flush"]));
  const skin = (y: number) => {
    const slope = (shipOuterRadius(y + 0.05) - shipOuterRadius(y - 0.05)) / 0.1;
    return shipOuterRadius(y) - (WALL + 0.012) * Math.hypot(1, slope);
  };
  // The oxygen cone lies against the skin, so frames and stringers end below its weld flange.
  const frames: number[] = [];
  for (let y = bottom + 0.35; y < HEADER.loxCone.baseY - 0.2; y += y < 119.7 ? 0.915 : 0.7) {
    frames.push(y);
    const r = Math.min(skin(y - 0.014), skin(y + 0.014));
    s.arc([[r, y - 0.014], [r, y + 0.014], [r - 0.1, y + 0.014], [r - 0.1, y + 0.05], [r - 0.12, y + 0.05], [r - 0.12, y - 0.05], [r - 0.1, y - 0.05], [r - 0.1, y - 0.014]], m.stringer);
  }
  /** The ring frame nearest to `y`, as the point on its inner lip that takes a strut. */
  const onFrame = (phi: number, y: number) => {
    const at = frames.reduce((best, f) => (Math.abs(f - y) < Math.abs(best - y) ? f : best));
    return polar(phi, skin(at) - 0.1, at);
  };
  const inner = offsetContour(contour, -WALL - 0.012);
  for (let i = 0; i < 36; i++) {
    const phi = ((i + 0.5) / 36) * TAU;
    const limit = i % 2 === 0 ? HEADER.loxCone.baseY - 0.08 : 119.9;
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
    inside.add(rod(polar(phi, rim - 0.03, baseY - 0.05), onFrame(phi, baseY), 0.03, m.machined, 10));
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
      inside.add(rod(polar(phi, ballR + 0.02, ballY + from), onFrame(phi, ballY + to), 0.034, m.machined, 12));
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
  for (const phi of [-60, 60, 100, 260].map(degrees)) s.bottle(phi, 3.5, 113.8, 1.7, 0.22, (y) => skin(y + 0.04));
  return s;
}

const UP = new Vector3(0, 1, 0);

export interface Ship {
  sections: Section[];
  /** Moving plates on the +x side, for anchors. */
  aftFlap: Group;
  forwardFlap: Group;
  /** The vacuum engines, which drop in the exploded view. */
  engines: Group;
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
    const shell = m.alloys.cast(tiledShell(m, steel, SECTION_SPAN[s.id][0]));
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
    m.alloys.parts(raptorExterior("seaLevel", "low", m)),
    seats({ ...seaLevel, y: gimbalY, gimbals: true, group: "all" }),
    new Plume(m.darkStudio, { exitRadius: RAPTOR.exitRadius, length: seaLength, exitY: RAPTOR.y.exit, count: 3 }),
    RAPTOR.y.exit,
  );
  const vacuumBank = new EngineBank(
    m.alloys.parts(raptorExterior("vacuum", "low", m)),
    seats({ ...vacuum, y: gimbalY, gimbals: false, group: "all" }),
    new Plume(m.darkStudio, { exitRadius: RVAC.exitRadius, length: vacuumLength, exitY: -RVAC.length, vacuum: true, count: 3 }),
    -RVAC.length,
  );
  const engineNotes = new Group();
  seaBank.group.add(engineNotes);
  section("shipAft").group.add(seaBank.group, vacuumBank.group);

  return {
    sections,
    aftFlap: aftFlap.pivot,
    forwardFlap: forwardFlap.pivot,
    engines: vacuumBank.group,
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
      // The aft flaps reach past their section, so they step aside before the tank above is lifted off.
      const aside = FLAP_REACH * stage(f.explode, 0.02, 0.5);
      for (const flap of aftPair) flap.stepAside(aside);
      for (const flap of flaps) flap.update(f.flaps);
    },
  };
}
