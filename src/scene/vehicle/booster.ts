import { BoxGeometry, CylinderGeometry, Group, Matrix4, Path, Quaternion, Shape, ShapeGeometry, TorusGeometry, Vector3, type Material } from "three";
import { BOOSTER_ENGINES, DOME_HEIGHT, DOWNCOMER_NECK, DOWNCOMER_RADIUS, LOX_FLOOR as FLOOR, RADIUS, RAPTOR, RING_HEIGHT, SECTION_SPAN, VEHICLE_WEDGE } from "../../dimensions";
import type { EngineGroup, SectionId, SimFrame } from "../../types";
import { boltCircle, domeContour, engineMatrix, Instances, merge, mesh, pipe, polar, revolve, ring, rod, TAU, wall, type P2 } from "../kit";
import { CATCH_DROP, catchPoint, FIN_INSET, gridFinParts } from "../gridFin";
import type { Materials } from "../materials";
import { Plume } from "../plume";
import { ch4InletPath, loxInletPath, TVC_BRACKET, TVC_PHI } from "../propulsion/profiles";
import { CLEVIS } from "../propulsion/thrustVector";
import { raptorExterior } from "../raptorExterior";
import { DOME_PLAN } from "../textures";
import { seats } from "./engines";
import { degrees, domePoint, INNER_RADIUS, Section, type CoverStation } from "./section";
import { bar, loft, onHull } from "./shapes";

/** One raceway on the tower side, between the tall chines, from the fins to the skirt. */
const RACEWAY = degrees(179);
/** Pressurisation line beside it. Two long covers swell over the valves and over the common dome. */
const CONDUIT = {
  phi: degrees(171.8),
  line: [
    [4.1, 0.2, 0.12], [41, 0.2, 0.12], [41.8, 0.56, 0.3], [48.7, 0.56, 0.3], [49.5, 0.2, 0.12],
    [62.4, 0.2, 0.12], [63.2, 0.56, 0.3], [67.3, 0.56, 0.3], [68.5, 0.06, 0.05],
  ],
} as const satisfies { phi: number; line: readonly CoverStation[] };
/** Fairings for bottles, batteries and avionics. The pair beside the raceway is taller and closer together. */
const CHINES = [
  { phi: degrees(160), top: 34.6 },
  { phi: degrees(200), top: 34.6 },
  { phi: degrees(59), top: 26 },
  { phi: degrees(301), top: 26 },
] as const;
/**
 * Section of a chine, metres: half widths at the hull and at the spine, and how far the spine stands out.
 * A plane cuts the prism off at the top over `ramp`, another trims its lower corner back to `heel`.
 */
const CHINE = { foot: 4.1, base: 0.7, spine: 0.24, depth: 1, ramp: 3.6, chamfer: 0.75, heel: 0.42 } as const;
/** Propellant plates for the launch mount, one per liquid. */
const QUICK_DISCONNECTS = [degrees(79), degrees(101)];
/** Three fins in a T: the rudder windward, the catch pair in line with the tower arms. */
export const FIN_AZIMUTHS = [0, 90, 270].map(degrees);
const CATCH_AZIMUTHS = [90, 270].map(degrees);
export const FIN_Y = 65.4;
export const CATCH_Y = FIN_Y - CATCH_DROP;
/** Truss feet at every multiple of 18 degrees, so one stands above each fin. */
export const TRUSS_BAYS = 20;
/** Brackets under the skirt rim, one between every two outer engines. */
const HOLD_DOWNS = BOOSTER_ENGINES.outer.count;
const DOWNCOMER = DOWNCOMER_RADIUS.booster;
const LOX_FLOOR = FLOOR.booster;
const PUCK = { bottom: 3.26, top: 3.75 } as const;
/** The bank hangs this far below its puck in the exploded view. */
const ENGINE_DROP = 5;

const near = (phi: number, targets: readonly number[], reach: number) =>
  targets.some((t) => Math.abs(Math.atan2(Math.sin(phi - t), Math.cos(phi - t))) < reach);

/** Trapezoid cut down to `h`, with the stitch-welded flange along both edges. */
const chineSection = (h: number): P2[] => {
  const { base, spine, depth } = CHINE;
  const w = base + ((spine - base) * h) / depth;
  const lip = base + 0.07;
  return [[-lip, -0.01], [-lip, 0.014], [-base, 0.016], [-w, h], [w, h], [base, 0.016], [lip, 0.014], [lip, -0.01]];
};

/** One section's length of a chine. Ramp, prism and heel are separate solids, so their edges stay crisp. */
function chine(section: Section, phi: number, crest: number): void {
  const { foot, depth, ramp, chamfer, heel } = CHINE;
  const [bottom, top] = SECTION_SPAN[section.id];
  const stations: P2[] = [[foot, heel], [foot + chamfer, depth], [crest - ramp, depth], [crest, 0.02]];
  for (let i = 1; i < stations.length; i++) {
    const [y0, h0] = stations[i - 1] ?? [0, 0];
    const [y1, h1] = stations[i] ?? [0, 0];
    if (y1 <= bottom || y0 >= top) continue;
    const ends = [Math.max(y0, bottom), Math.min(y1, top)].map((y) => {
      const h = h0 + ((h1 - h0) * (y - y0)) / (y1 - y0);
      return { polygon: chineSection(h), map: onHull(phi, RADIUS, y) };
    });
    const g = loft(ends);
    // Panel joints fall on the girth welds of the hull.
    const position = g.getAttribute("position");
    const uv = g.getAttribute("uv");
    for (let k = 0; k < uv.count; k++) uv.setY(k, position.getY(k));
    section.at(phi, g, section.m.chineSteel, "outside");
  }
  if (crest > top) return;
  // Vent hatch on the ramp at the top of the chine.
  const rampH = (t: number) => 0.02 + (depth - 0.02) * t;
  const bezel = [0.34, 0.1].map((t) => {
    const h = rampH(t);
    return {
      polygon: [[-0.21, h - 0.008], [-0.21, h + 0.008], [0.21, h + 0.008], [0.21, h - 0.008]] satisfies P2[],
      map: onHull(phi, RADIUS, crest - ramp * t),
    };
  });
  const ventFace = [0.31, 0.13].map((t) => {
    const h = rampH(t);
    return {
      polygon: [[-0.17, h - 0.004], [-0.17, h + 0.011], [0.17, h + 0.011], [0.17, h - 0.004]] satisfies P2[],
      map: onHull(phi, RADIUS, crest - ramp * t),
    };
  });
  section.at(phi, loft(bezel), section.m.machined, "outside");
  section.at(phi, loft(ventFace), section.m.castDark, "outside");
}

/** Stencil letters, one unit tall. */
function glyphShape(letter: string): Shape | null {
  const s = new Shape();
  if (letter === "B") {
    s.moveTo(0.04, 0);
    s.lineTo(0.165, 0);
    s.lineTo(0.29, 0);
    s.absarc(0.29, 0.295, 0.295, -Math.PI / 2, degrees(51.55), false);
    s.absarc(0.29, 0.7275, 0.2725, degrees(-47.69), Math.PI / 2, false);
    s.lineTo(0.165, 1);
    s.lineTo(0.04, 1);
    s.closePath();
    const upper = new Path();
    upper.moveTo(0.175, 0.865);
    upper.lineTo(0.29, 0.865);
    upper.absarc(0.29, 0.7275, 0.1375, Math.PI / 2, -Math.PI / 2, true);
    upper.lineTo(0.175, 0.59);
    upper.closePath();
    const lower = new Path();
    lower.moveTo(0.175, 0.455);
    lower.lineTo(0.29, 0.455);
    lower.absarc(0.29, 0.295, 0.16, Math.PI / 2, -Math.PI / 2, true);
    lower.lineTo(0.175, 0.135);
    lower.closePath();
    s.holes.push(upper, lower);
    return s;
  }
  if (letter === "2") {
    const tanAngle = degrees(-36.11);
    const leftOut = degrees(185);
    const leftIn = degrees(190);
    s.moveTo(0.03, 0);
    s.lineTo(0.305, 0);
    s.lineTo(0.58, 0);
    s.lineTo(0.58, 0.135);
    s.lineTo(0.395, 0.135);
    s.lineTo(0.215, 0.135);
    s.lineTo(0.305 + 0.275 * Math.cos(tanAngle), 0.725 + 0.275 * Math.sin(tanAngle));
    s.absarc(0.305, 0.725, 0.275, tanAngle, leftOut, false);
    s.lineTo(0.305 + 0.14 * Math.cos(leftIn), 0.725 + 0.14 * Math.sin(leftIn));
    s.absarc(0.305, 0.725, 0.14, leftIn, tanAngle, true);
    s.lineTo(0.03, 0.1105);
    s.closePath();
    return s;
  }
  if (letter === "3") {
    const lowerStart = degrees(-175);
    const upperEnd = degrees(175);
    s.absarc(0.3, 0.295, 0.295, lowerStart, degrees(51.55), false);
    s.absarc(0.3, 0.7275, 0.2725, degrees(-47.69), upperEnd, false);
    s.lineTo(0.3 + 0.1375 * Math.cos(upperEnd), 0.7275 + 0.1375 * Math.sin(upperEnd));
    s.absarc(0.3, 0.7275, 0.1375, upperEnd, -Math.PI / 2, true);
    s.lineTo(0.22, 0.59);
    s.lineTo(0.22, 0.455);
    s.lineTo(0.3, 0.455);
    s.absarc(0.3, 0.295, 0.16, Math.PI / 2, lowerStart, true);
    s.closePath();
    return s;
  }
  return null;
}

/** Painted text, wrapped onto the hull. */
function stencil(section: Section, text: string, phi: number, y: number, height: number, material: Material): void {
  const pitch = 0.72;
  const r = RADIUS + 0.005;
  const g = new Group();
  [...text].forEach((letter, n) => {
    const shape = glyphShape(letter);
    if (!shape) return;
    const left = (n - text.length / 2) * pitch + 0.06;
    const geo = new ShapeGeometry(shape, 24);
    const pos = geo.getAttribute("position");
    const norm = geo.getAttribute("normal");
    for (let i = 0; i < pos.count; i++) {
      const a = phi + ((left + pos.getX(i)) * height) / r;
      const py = y + (pos.getY(i) - 0.5) * height;
      const p = polar(a, r, py);
      pos.setXYZ(i, p.x, p.y, p.z);
      norm.setXYZ(i, Math.sin(a), 0, Math.cos(a));
    }
    pos.needsUpdate = true;
    norm.needsUpdate = true;
    g.add(mesh(geo, material));
  });
  section.at(phi, g, material, "outside");
}

/** Side of the booster that carries its number, midway between a tall and a short chine. */
const NUMBER = { phi: degrees(250), text: "B23" } as const;

/** Plumbing round the skirt: two trunk lines, a bundle between junction boxes and a drain main below. */
const MANIFOLD = {
  lines: [[2.96, 0.055], [3.27, 0.02], [3.35, 0.02], [3.43, 0.02], [3.74, 0.042], [3.93, 0.036]],
  boxes: { count: 40, bottom: 3.12, top: 3.58 },
} as const;

function skirtPlumbing(s: Section): void {
  const { m } = s;
  const [rim] = SECTION_SPAN.boosterAft;
  for (const [y, r] of MANIFOLD.lines) {
    const round = Array.from({ length: 10 }, (_, i): P2 => [RADIUS + 0.03 + r + Math.cos((i / 10) * TAU) * r, y + Math.sin((i / 10) * TAU) * r]);
    s.arc(round, m.inconel, "outside", 128);
  }
  const { count, bottom, top } = MANIFOLD.boxes;
  for (let i = 0; i < count; i++) {
    const phi = ((i + 0.5) / count) * TAU;
    if (near(phi, QUICK_DISCONNECTS, 0.13)) continue;
    s.at(phi, bar(phi, RADIUS - 0.005, bottom, top, 0.21, 0.14), m.machined, "outside");
    // Clamps that hold the trunk lines and the drain main.
    if (i % 2) for (const y of [2.96, 3.84]) s.at(phi, bar(phi, RADIUS - 0.005, y - 0.1, y + 0.1, 0.05, 0.15), m.castDark, "outside");
  }
  for (let i = 0; i < HOLD_DOWNS; i++) {
    const phi = ((i + 0.5) / HOLD_DOWNS) * TAU;
    // Drain port in the skin, framed.
    s.at(phi, bar(phi, RADIUS - 0.005, rim + 0.2, rim + 0.5, 0.2, 0.012), m.machined, "outside");
    s.at(phi, bar(phi, RADIUS - 0.005, rim + 0.23, rim + 0.47, 0.14, 0.016), m.castDark, "outside");
    // Hold-down bracket under the rim, between two engines: side plates, sole and crossed webs.
    const bracket = new Group();
    bracket.rotation.y = phi;
    const [r, low] = [RADIUS - 0.2, rim - 0.46];
    for (const x of [-0.15, 0.15]) bracket.add(mesh(new BoxGeometry(0.03, 0.46, 0.3), m.stringer, [x, rim - 0.23, r]));
    bracket.add(mesh(new BoxGeometry(0.36, 0.04, 0.34), m.machined, [0, low, r]), mesh(new BoxGeometry(0.4, 0.05, 0.36), m.machined, [0, rim - 0.02, r]));
    for (const side of [-1, 1]) bracket.add(rod(new Vector3(-0.14 * side, low, r + 0.12), new Vector3(0.14 * side, rim - 0.04, r + 0.12), 0.016, m.machined, 8));
    s.at(phi, bracket, m.stringer, "outside");
  }
}

function aft(m: Materials): Section {
  const s = new Section("boosterAft", m);
  const [bottom, top] = SECTION_SPAN.boosterAft;
  s.barrel();
  s.arc(ring(RADIUS - 0.005, RADIUS + 0.03, bottom, bottom + 0.09), m.machined, "outside", 128);
  skirtPlumbing(s);
  for (const { phi, top: crest } of CHINES) chine(s, phi, crest);
  s.raceway(RACEWAY, CHINE.foot, top);
  s.cover(CONDUIT.phi, CONDUIT.line);
  // Thermal apron under the number: a trapezoid of coated plate with its upper corners rounded off,
  // split at the cutaway wedge edge so the leeward corner travels with the removable panel.
  const [low, high] = [CHINE.foot, top - 0.06];
  const round = 0.22;
  const apronW = (up: number) => {
    const corner = Math.max(0, up - (high - low - round));
    return 2.22 - 0.38 * up - (round - Math.sqrt(Math.max(0, round ** 2 - corner ** 2)));
  };
  const apronSplit = (VEHICLE_WEDGE.center + VEHICLE_WEDGE.width / 2 - NUMBER.phi) * RADIUS;
  let [crossLo, crossHi] = [0, high - low];
  for (let i = 0; i < 24; i++) {
    const mid = (crossLo + crossHi) / 2;
    if (apronW(mid) > -apronSplit) crossLo = mid;
    else crossHi = mid;
  }
  const upCross = (crossLo + crossHi) / 2;
  const baseRows = [0, 0.4, 0.8, 1.2, ...Array.from({ length: 7 }, (_, i) => high - low - round * (1 - Math.sin((i / 6) * (Math.PI / 2))))];
  const apronSlice = (ys: number[], from: number, to: number, steps: number) =>
    ys.map((up) => {
      const w = apronW(up);
      const lo = Math.max(-w, from);
      const hi = Math.min(w, to);
      const across = Array.from({ length: steps + 1 }, (_, i) => lo + ((hi - lo) * i) / steps);
      return {
        polygon: [...across.map((a): P2 => [a, 0.014]), ...[...across].reverse().map((a): P2 => [a, -0.01])],
        map: onHull(NUMBER.phi, RADIUS, low + up),
      };
    });
  const bodyRows = [...baseRows, upCross].sort((a, b) => a - b).filter((y, i, arr) => i === 0 || y - arr[i - 1]! > 1e-4);
  s.at(NUMBER.phi, loft(apronSlice(bodyRows, apronSplit, Infinity, 12)), m.charcoal, "outside");
  const panelRows = [...baseRows.filter((y) => y < upCross - 0.01), Math.max(0.01, upCross - 0.0005)];
  if (panelRows.length >= 2) {
    s.at(VEHICLE_WEDGE.center, loft(apronSlice(panelRows, -Infinity, apronSplit, 4)), m.charcoal, "outside");
  }
  // The lowest frame clears the powerheads and the oxygen collars.
  s.frames(2.85, 3.05, 0.035, 0.59);
  s.frames(3.9, top - 0.2, 0.15, 0.915);

  // Quick disconnects for the launch mount. V3 loads oxygen and methane through separate plates.
  QUICK_DISCONNECTS.forEach((plate, i) => {
    // Deep enough to bridge the lines round the skirt.
    const face = RADIUS + 0.17;
    s.at(plate, bar(plate, RADIUS - 0.03, 2.7, 4.3, 0.95, face - RADIUS + 0.01), m.titanium, "outside");
    s.at(plate, bar(plate, face - 0.02, 2.78, 4.22, 0.8, 0.02), m.castDark, "outside");
    const core = revolve(ring(0, 0.14, 0, 0.03), { segments: 28 }).rotateX(Math.PI / 2).translate(0, 3.75, face - 0.002).rotateY(plate);
    s.at(plate, core, i === 0 ? m.loxLine : m.ch4Line, "outside");
    for (const [x, y, r] of [[0, 3.75, 0.21], [-0.22, 3.12, 0.09], [0.22, 3.12, 0.09]] as const) {
      const port = revolve(ring(r * 0.66, r, 0, 0.1), { segments: 32 }).rotateX(Math.PI / 2).translate(x, y, face - 0.006).rotateY(plate);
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
  for (let i = 0; i < center.count; i++) {
    const phi = (i / center.count) * TAU;
    leg([polar(phi, 0.56, mainY), polar(phi, 0.68, 3.86), polar(phi, 0.46, 3.6), polar(phi, center.radius - 0.4, PUCK.bottom + 0.05)], 0.062);
  }
  for (let i = 0; i < inner.count; i++) {
    const phi = (i / inner.count) * TAU;
    leg([polar(phi, 0.55, mainY), polar(phi, 1.4, mainY), polar(phi, 2.25, mainY)], 0.075);
    leg([polar(phi, inner.radius - 0.4, PUCK.bottom + 0.05), polar(phi, inner.radius - 0.4, 3.86), polar(phi, 2.2, mainY)], 0.065);
    leg([polar(phi, 2.36, mainY), polar(phi, 3, mainY + 0.06), polar(phi, 3.6, mainY + 0.16)], 0.075);
  }
  for (let i = 0; i < outer.count; i++) {
    const phi = (i / outer.count) * TAU;
    leg([polar(phi, 3.68, mainY + 0.1), polar(phi, outer.radius - 0.4, 3.95), polar(phi, outer.radius - 0.4, PUCK.bottom + 0.05)], 0.065);
    // LOX comes straight down from the tank floor above.
    out.add(rod(polar(phi, 4.02, PUCK.bottom + 0.05), polar(phi, 4.02, 5.12), 0.085, m.loxLine, 16));
    out.add(mesh(revolve(ring(0.08, 0.13, 0, 0.06), { segments: 20 }), m.machined, polar(phi, 4.02, 4.9)));
  }

  const yAxis = new Vector3(0, 1, 0);
  const ch4Port = (ch4InletPath().at(-1) ?? new Vector3()).clone().setY(0);
  const loxPort = (loxInletPath().at(-1) ?? new Vector3()).clone().setY(0);
  for (const { count, radius } of [center, inner, outer]) {
    for (let i = 0; i < count; i++) {
      const phi = (i / count) * TAU;
      const yaw = phi + Math.PI / 2;
      const enginePos = polar(phi, radius);
      const mount = revolve([[0, gimbalY + 0.012], [0.09, gimbalY + 0.012], [0.21, PUCK.bottom + 0.004], [0, PUCK.bottom + 0.004]], { segments: 24 });
      out.add(mesh(mount, m.machined, enginePos));
      const ch4World = ch4Port.clone().applyAxisAngle(yAxis, yaw).add(enginePos);
      const ch4Bellows = revolve(ring(0.052, 0.078, gimbalY - 0.015, PUCK.bottom + 0.005), { segments: 18 });
      out.add(mesh(ch4Bellows, m.ch4Line, ch4World));
      const loxWorld = loxPort.clone().applyAxisAngle(yAxis, yaw).add(enginePos);
      const loxBellows = revolve(ring(0.048, 0.074, gimbalY - 0.015, PUCK.bottom + 0.005), { segments: 18 });
      out.add(mesh(loxBellows, m.loxLine, loxWorld));
    }
  }
  return s;
}

function lox(m: Materials): Section {
  const s = new Section("boosterLox", m);
  const [bottom, top] = SECTION_SPAN.boosterLox;
  s.barrel();
  s.dome(LOX_FLOOR, -1);
  // The common dome is open in the middle, where the downcomer drains the methane tank.
  const domeR = INNER_RADIUS - 0.01;
  const openAngle = Math.acos(DOWNCOMER / domeR);
  const commonDome: P2[] = Array.from({ length: 24 }, (_, i): P2 => {
    const a = (i / 23) * openAngle;
    return [domeR * Math.cos(a), top + DOME_HEIGHT * Math.sin(a)];
  });
  s.internalShell(wall(commonDome, 0.06), m.steel);
  s.arc(ring(domeR - 0.12, domeR, top - 0.17, top - 0.01), m.stringer);
  s.frames(LOX_FLOOR + 0.4, top - 0.4);
  s.stringers(48, LOX_FLOOR + 0.25, top - 0.25, "inside");
  for (let y = 11.5; y < top - 2; y += 3.66) s.baffle(y, 0.8);

  for (const { phi, top: crest } of CHINES) chine(s, phi, crest);
  s.raceway(RACEWAY, bottom, top);
  s.cover(CONDUIT.phi, CONDUIT.line);
  stencil(s, NUMBER.text, NUMBER.phi, 6.42, 0.54, m.charcoal);
  // The one band of stringers outside the hull carries the load past the common dome.
  s.stringers(96, top - 1.55, top - 0.05, "outside", (phi) => near(phi, [RACEWAY], 0.062) || near(phi, [CONDUIT.phi], 0.09), true);
  // Fill ports and two vent horns below it.
  for (const deg of [52, 128, 142]) s.port(degrees(deg), top - 2.35, 0.24);
  for (const deg of [92, 112]) {
    const phi = degrees(deg);
    const horn = new Group();
    horn.rotation.y = phi;
    // Welded hull collar and downward curved vent elbow seated flush into the skin.
    const collar = revolve(ring(0.145, 0.23, -0.02, 0.045), { segments: 28 }).rotateX(Math.PI / 2);
    horn.add(mesh(collar, m.machined, [0, top - 1.92, RADIUS]));
    const elbow = [
      new Vector3(0, top - 1.92, RADIUS - 0.015),
      new Vector3(0, top - 1.95, RADIUS + 0.12),
      new Vector3(0, top - 2.2, RADIUS + 0.23),
      new Vector3(0, top - 2.66, RADIUS + 0.33),
    ];
    horn.add(pipe(elbow, 0.165, m.machined, 20, 24));
    const mouthTilt = Math.PI - Math.atan2(0.1, 0.46);
    const lip = revolve([[0.13, 0], [0.172, 0], [0.172, 0.07], [0.15, 0.085], [0.13, 0.07]], { segments: 28 }).rotateX(mouthTilt);
    horn.add(mesh(lip, m.machined, [0, top - 2.66, RADIUS + 0.33]));
    const bore = revolve(ring(0, 0.132, 0.01, 0.03), { segments: 24 }).rotateX(mouthTilt);
    horn.add(mesh(bore, m.castDark, [0, top - 2.66, RADIUS + 0.33]));
    s.at(phi, horn, m.machined, "outside");
  }

  // CH4 downcomer: from the common dome straight through the oxygen to the engine manifold.
  const neck = [...DOWNCOMER_NECK].reverse();
  const [mouth, foot] = DOWNCOMER_NECK[3];
  const { inside } = s;
  const tube = (profile: readonly P2[], material = m.ch4Line) => inside.add(mesh(revolve(profile, { segments: 56 }), material));
  tube(wall([...neck.map(([r, y]): P2 => [r, y]), [DOWNCOMER, domePoint(top, 1, 0, DOWNCOMER).y]], 0.04));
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
  s.line(degrees(20), 3.23, domePoint(LOX_FLOOR, -1, 0, 3.23).y, domePoint(top, 1, 0, 3.23, -0.03).y, 0.06, m.loxLine, false);
  s.line(degrees(250), 3.2, domePoint(LOX_FLOOR, -1, 0, 3.2).y, domePoint(top, 1, 0, 3.2, -0.03).y, 0.045, m.machined, false);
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
  const topFrame = Math.floor((top - 0.4) / RING_HEIGHT) * RING_HEIGHT;
  // Stringers under the fin drives end at the top frame. The others run on into the section above.
  s.stringers(48, bottom + 0.25, top, "inside", (phi) => near(phi, FIN_AZIMUTHS, 0.28));
  s.stringers(48, bottom + 0.25, topFrame, "inside", (phi) => !near(phi, FIN_AZIMUTHS, 0.28));
  for (let y = 49.5; y < top; y += 4) s.baffle(y, 0.8);
  s.raceway(RACEWAY, bottom, top);
  s.cover(CONDUIT.phi, CONDUIT.line);
  for (const { phi, r, radius, material } of TANK_LINES) s.line(phi, r, domePoint(bottom, 1, 0, r, -0.01).y, top, radius, m[material], false);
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
  const padR = INNER_RADIUS - 0.03;
  const rodR = INNER_RADIUS - 0.045;
  for (const side of [-1, 1]) {
    const alpha = Math.atan2(side * 0.95, INNER_RADIUS);
    const [cosA, sinA] = [Math.cos(alpha), Math.sin(alpha)];
    for (const y of [-1, 1]) {
      const node = new Vector3(3.05, y * 0.4, side * 0.4);
      const seat = new Vector3(cosA * rodR, y * 1.5, sinA * rodR);
      g.add(rod(node, seat, 0.065, m.stringer, 14));
      g.add(rod(new Vector3(3.62, y * 0.42, side * 0.4), seat, 0.055, m.stringer, 14));
      const pad = mesh(new BoxGeometry(0.08, 0.36, 0.3), m.titanium, [cosA * padR, y * 1.5, sinA * padR]);
      pad.rotation.y = -alpha;
      g.add(pad);
    }
    g.add(mesh(new BoxGeometry(0.72, 0.1, 0.1), m.stringer, [3.34, 0, side * 0.57]));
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
  s.raceway(RACEWAY, bottom, 68.5);
  s.cover(CONDUIT.phi, CONDUIT.line);
  for (const deg of [46, 134, 198, 314]) s.port(degrees(deg), 68.3, 0.24);

  for (const phi of FIN_AZIMUTHS) {
    // Forged port, flush with the hull: nothing of the drive stands outside.
    const port = new Group();
    port.rotation.y = phi - Math.PI / 2;
    port.position.y = FIN_Y;
    port.add(mesh(revolve([[0.44, 4.4], [0.7, 4.4], [0.7, 4.56], [0.64, 4.6], [0.44, 4.6]], { segments: 56 }).rotateZ(-Math.PI / 2), m.titanium));
    port.add(boltCircle(24, 0.62, 0.019, 4.595, m.castDark).rotateZ(-Math.PI / 2));
    if (CATCH_AZIMUTHS.includes(phi)) {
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

  // Forged lugs of the truss feet: a dark block with two prongs down the barrel.
  for (let i = 0; i < TRUSS_BAYS; i++) {
    const phi = (i / TRUSS_BAYS) * TAU;
    s.at(phi, bar(phi, RADIUS - 0.005, top - 0.42, top, 0.3, 0.095), m.gridFin, "outside");
    for (const x of [-0.11, 0.11]) {
      const prong = loft([[top - 0.98, 0.03], [top - 0.42, 0.09]].map(([y = 0, h = 0]) => ({ polygon: [[x - 0.04, -0.01], [x - 0.04, h], [x + 0.04, h], [x + 0.04, -0.01]] satisfies P2[], map: onHull(phi, RADIUS, y) })));
      s.at(phi, prong, m.gridFin, "outside");
    }
  }
  for (const { phi, r, radius, material } of TANK_LINES) {
    s.line(phi, r, bottom, domePoint(top, 1, 0, r + radius * 1.32, -0.035).y, radius, m[material], false);
  }
  const ventTop = domePoint(top, 1, 0, 1.2 + 0.42, -0.08).y;
  const ventNeckTop = domePoint(top, 1, 0, 1.2 + 0.14, -0.025).y;
  const ventProfile: P2[] = [
    [0, ventTop - 0.28], [0.42, ventTop - 0.28], [0.42, ventTop],
    [0.14, ventTop], [0.14, ventNeckTop], [0, ventNeckTop],
  ];
  s.inside.add(mesh(revolve(ventProfile, { segments: 36 }), m.machined, polar(0, 1.2, 0)));
  return s;
}

function hotStage(m: Materials): Section {
  const s = new Section("hotStage", m);
  const [bottom, top] = SECTION_SPAN.hotStage;
  s.solid(ring(4.452, RADIUS, bottom, bottom + 0.1));
  s.solid(ring(4.3, RADIUS, top - 0.24, top));
  // Loose steel cover over the methane dome, with an air gap between them.
  const shield: P2[] = domeContour(4.49, bottom + 0.1, 2.0, 30);
  const cover = s.solid(wall(shield, 0.03), m.blastDome);
  for (const { geometry } of [cover.body, cover.wedge]) {
    const position = geometry.getAttribute("position");
    const uv = geometry.getAttribute("uv");
    for (let i = 0; i < uv.count; i++) uv.setXY(i, position.getX(i) + DOME_PLAN / 2, position.getZ(i) + DOME_PLAN / 2);
  }

  // Twenty feet and twenty heads half a bay apart, two swaged tubes to each.
  const low = bottom + 0.16;
  const high = top - 0.25;
  const pitch = TAU / TRUSS_BAYS;
  for (let i = 0; i < TRUSS_BAYS; i++) {
    const foot = i * pitch;
    const clevis = new Group();
    clevis.rotation.y = foot;
    for (const x of [-0.125, 0.125]) clevis.add(mesh(new BoxGeometry(0.05, 0.28, 0.13), m.gridFin, [x, bottom + 0.14, RADIUS + 0.025]));
    clevis.add(mesh(revolve(ring(0, 0.04, -0.175, 0.175), { segments: 16 }).rotateZ(Math.PI / 2), m.machined, [0, low, RADIUS + 0.04]));
    s.at(foot, clevis, m.gridFin, "outside");
    for (const side of [-1, 1]) {
      const from = polar(foot + side * 0.012, RADIUS + 0.04, low);
      const to = polar(foot + side * (pitch / 2 - 0.016), 4.4, high);
      const along = (t: number) => from.clone().lerp(to, t);
      const strut = new Group();
      strut.add(
        rod(from, along(0.2), 0.042, m.machined, 18, 0.11),
        rod(along(0.2), along(0.8), 0.11, m.machined, 18),
        rod(along(0.8), to, 0.11, m.machined, 18, 0.042),
      );
      // Both struts leave with their foot, so neither parts from its lug.
      s.at(foot, strut, m.machined, "outside");
    }
    const head = foot + pitch / 2;
    s.at(head, bar(head, 4.31, top - 0.33, top - 0.23, 0.3, 0.17), m.machined, "outside");
  }
  // Clamp blocks at the separation plane.
  for (let i = 0; i < 24; i++) {
    const phi = ((i + 0.5) / 24) * TAU;
    s.at(phi, bar(phi, RADIUS - 0.005, top - 0.17, top - 0.07, 0.16, 0.03), m.machined, "outside");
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
  const steerableSeats = [
    ...seats({ ...center, y: gimbalY, gimbals: true, group: "center" }),
    ...seats({ ...inner, y: gimbalY, gimbals: true, group: "inner" }),
  ];
  const fixedSeats = seats({ ...outer, y: gimbalY, gimbals: false, group: "outer" });
  const allSeats = [...steerableSeats, ...fixedSeats];

  const engines = new Group();
  const steerableEngines = new Instances(m.alloys.parts(raptorExterior("seaLevel", "low", m, true)), steerableSeats.length);
  const fixedEngines = new Instances(m.alloys.parts(raptorExterior("seaLevel", "low", m, false)), fixedSeats.length);
  const tvcUnit = new Group().add(mesh(new CylinderGeometry(0.032, 0.028, 1, 10), m.titanium));
  const tvc = new Instances(m.alloys.parts(tvcUnit), steerableSeats.length * TVC_PHI.length);
  const plume = new Plume(m.darkStudio, { exitRadius: RAPTOR.exitRadius, length: 26, exitY: RAPTOR.y.exit, count: allSeats.length });
  const engineNotes = new Group();
  engines.add(steerableEngines.group, fixedEngines.group, tvc.group, plume.group, engineNotes);
  section("boosterAft").group.add(engines);

  const fins = new Instances(gridFinParts(m), FIN_AZIMUTHS.length);
  section("boosterFwd").group.add(fins.group);
  const poses = FIN_AZIMUTHS.map((phi) => ({
    position: polar(phi, RADIUS - FIN_INSET, FIN_Y),
    yaw: new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), phi - Math.PI / 2),
  }));
  const matrix = new Matrix4();
  const stretch = new Matrix4();
  const tvcMatrix = new Matrix4();
  const tvcQuat = new Quaternion();
  const tvcScale = new Vector3(1, 1, 1);
  const tvcBase = new Vector3();
  const tvcTip = new Vector3();
  const tvcDelta = new Vector3();
  const tvcMid = new Vector3();
  const upAxis = new Vector3(0, 1, 0);
  const tvcBracket = TVC_PHI.map((phi) => polar(phi, TVC_BRACKET.radius, TVC_BRACKET.y));
  const turn = new Quaternion();
  const shaft = new Vector3(1, 0, 0);
  const one = new Vector3(1, 1, 1);
  let steered = NaN;
  const sig = [NaN, NaN, NaN];
  let firing: EngineGroup | null = null;

  return {
    sections,
    engines,
    engineNotes,
    update(f) {
      plume.update(f.boosterPlume, f.time);
      engines.position.y = -ENGINE_DROP * f.explode;
      if (sig[0] !== f.gimbalX || sig[1] !== f.gimbalZ || sig[2] !== f.cutback || firing !== f.engineGroup) {
        sig[0] = f.gimbalX;
        sig[1] = f.gimbalZ;
        sig[2] = f.cutback;
        firing = f.engineGroup;
        const placePlume = (index: number, group: EngineGroup) => {
          const lit = f.engineGroup === "all" || group === "all" || group === f.engineGroup;
          const powerScale = group === "outer" || group === "inner" ? 1 - f.cutback : 1;
          const width = lit ? Math.sqrt(powerScale) : 0;
          const length = lit ? powerScale : 0;
          stretch.makeScale(width, length, width).setPosition(0, RAPTOR.y.exit * (1 - length), 0);
          plume.place(index, matrix.multiply(stretch));
        };
        for (let i = 0; i < steerableSeats.length; i++) {
          const seat = steerableSeats[i]!;
          engineMatrix(matrix, seat.position, seat.yaw, f.gimbalX, f.gimbalZ);
          steerableEngines.place(i, matrix);
          for (let j = 0; j < TVC_PHI.length; j++) {
            const yaw = seat.yaw + TVC_PHI[j]!;
            tvcBase.set(Math.sin(yaw) * CLEVIS.radius, PUCK.bottom - gimbalY, Math.cos(yaw) * CLEVIS.radius).add(seat.position);
            tvcTip.copy(tvcBracket[j]!).applyMatrix4(matrix);
            tvcDelta.subVectors(tvcBase, tvcTip);
            const len = tvcDelta.length();
            tvcMid.copy(tvcTip).addScaledVector(tvcDelta, 0.5);
            tvcQuat.setFromUnitVectors(upAxis, tvcDelta.divideScalar(len));
            tvcScale.set(1, len, 1);
            tvc.place(i * TVC_PHI.length + j, tvcMatrix.compose(tvcMid, tvcQuat, tvcScale));
          }
          placePlume(i, seat.group);
        }
        for (let i = 0; i < fixedSeats.length; i++) {
          const seat = fixedSeats[i]!;
          engineMatrix(matrix, seat.position, seat.yaw, 0, 0);
          fixedEngines.place(i, matrix);
          placePlume(steerableSeats.length + i, seat.group);
        }
        steerableEngines.commit();
        fixedEngines.commit();
        tvc.commit();
      }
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
