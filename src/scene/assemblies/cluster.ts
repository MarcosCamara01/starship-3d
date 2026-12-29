import { Box3, BoxGeometry, ExtrudeGeometry, Group, Matrix4, MeshStandardMaterial, Path, Quaternion, Shape, Vector2, Vector3, type Object3D } from "three";
import { BOOSTER_ENGINES, DOWNCOMER_NECK, RADIUS, RAPTOR, WALL } from "../../dimensions";
import type { Assembly, EngineGroup } from "../../types";
import { clamp01, engineMatrix, Instances, merge, mesh, pipe, polar, revolve, ringPlacements, TAU, type P2 } from "../kit";
import type { Materials } from "../materials";
import { Callouts, type Point } from "../mechanisms/callouts";
import { Plume } from "../plume";
import { plain, torus } from "../propulsion/elements";
import { engineMaterials } from "../propulsion/engineMaterials";
import { Foundry } from "../propulsion/foundry";
import { actuatorArm, actuatorBody, actuatorRod, CLEVIS } from "../propulsion/thrustVector";
import { ch4InletPath, loxInletPath, TVC_BRACKET, TVC_PHI } from "../propulsion/profiles";
import {
  azimuths,
  boltRing,
  type Corner,
  fillet,
  FULL,
  inSector,
  opening,
  Openings,
  shell,
  Travel,
  type Sector,
} from "../propulsion/shapes";
import { raptorExterior } from "../raptorExterior";

/** Engine exit plane at y = 0, gimbal pivots at GIMBAL_Y, as on the vehicle. */
const DEG = Math.PI / 180;
const GIMBAL_Y = BOOSTER_ENGINES.gimbalY;
const PLATE = { bottom: GIMBAL_Y + 0.2, top: GIMBAL_Y + 0.31, hub: 1.35, rim: RADIUS - WALL - 0.085 } as const;
const SKIRT = { bottom: 2.45, top: 5.05 } as const;
/** Both edges fall midway between engines, so no port or feed line is cut. */
const CUT = opening(-45, 63);
const LOX_RING = { radius: 3.12, y: 3.98, tube: 0.2 } as const;
/** Outside of the methane tube at height `y`, from the same neck the vehicle draws. */
function neckRadius(y: number): number {
  const at = DOWNCOMER_NECK.findIndex(([, low]) => y >= low);
  const [r1, y1] = DOWNCOMER_NECK[Math.max(0, at)] ?? DOWNCOMER_NECK[3];
  const [r0, y0] = DOWNCOMER_NECK[Math.max(0, at - 1)] ?? DOWNCOMER_NECK[0];
  return y0 === y1 ? r1 : r1 + ((r0 - r1) * (y - y1)) / (y0 - y1);
}
const CH4_Y = 4.55;
/** Top face of the inlet flanges on an engine at rest, in engine space. */
const FLANGE_Y = -0.013;
/** Fixed engines are piped straight to the flange. The others get a hose that bends with the gimbal. */
const FEED_END = { rigid: GIMBAL_Y + FLANGE_Y - 0.004, hose: PLATE.bottom - 0.03 } as const;

type Ring = Exclude<EngineGroup, "all">;
const RINGS: readonly { id: Ring; gimbals: boolean; drop: number; phase: number }[] = [
  { id: "outer", gimbals: false, drop: -1.75, phase: 0 },
  { id: "inner", gimbals: true, drop: -3.2, phase: 0 },
  // Turned a little so the oxygen lines of the centre three pass between the inner ten.
  { id: "center", gimbals: true, drop: -4.7, phase: 5 * DEG },
];

interface EngineSpot {
  ring: Ring;
  phi: number;
  position: Vector3;
}
const SPOTS: readonly EngineSpot[] = RINGS.flatMap(({ id, phase }) =>
  ringPlacements(BOOSTER_ENGINES[id].count, BOOSTER_ENGINES[id].radius, GIMBAL_Y, phase).map((p) => ({ ring: id, ...p })),
);
/** A point given in engine space, carried to its place in the cluster. */
const atEngine = ({ phi, position }: EngineSpot, local: Vector3) => local.clone().applyAxisAngle(new Vector3(0, 1, 0), phi).add(position);
const lastOf = (path: Vector3[]) => path[path.length - 1] ?? new Vector3();
const LOX_PORT = lastOf(loxInletPath());
const CH4_PORT = lastOf(ch4InletPath());

export function createCluster(m: Materials): Assembly {
  const e = engineMaterials(m);
  const f = new Foundry(e.casing.roughnessMap, [], [e.hotCopper, m.steel]);
  const openings = new Openings(f);
  const travel = new Travel();
  const root = new Group();
  const place = <T extends Object3D>(object: T, y: number): T => {
    root.add(object);
    return travel.add(object, new Vector3(0, y, 0));
  };

  /* ---------- Engines ---------- */

  // Engines outside the selected ring turn to plaster: present, but out of the discussion.
  const plaster = new MeshStandardMaterial({ color: "#dedbd4", roughness: 0.8, metalness: 0 });
  const model = (steerable: boolean) => {
    const real = f.parts(raptorExterior("seaLevel", "mid", m, steerable));
    return { real, pale: real.map(({ geometry }) => ({ geometry, material: plaster })) };
  };
  const steered = model(true);
  const fixed = model(false);

  // Bridge the higher puck above the clevis without moving the fixed end of the actuator.
  const arm = actuatorArm(0, m, e);
  const seat = new Box3().setFromObject(arm).max.y;
  const underside = PLATE.bottom - GIMBAL_Y;
  const support = shell(
    [[0.052, underside], [0.052, underside - 0.012], [0.033, underside - 0.021], [0.033, seat + 0.012], [0.045, seat]],
    [[0.019, underside], [0.019, seat]], FULL, plain(e.ground), 32,
  );
  support.position.z = CLEVIS.radius;
  arm.add(support);
  const armParts = f.parts(arm);
  const bodyParts = f.parts(actuatorBody(m, e));
  const rodParts = f.parts(actuatorRod(m, e));
  const hoseParts = { lox: f.parts(hose(0.068, m.loxLine)), ch4: f.parts(hose(0.072, m.ch4Line)) };
  const bracket = TVC_PHI.map((phi) => polar(phi, TVC_BRACKET.radius, TVC_BRACKET.y));
  const down = new Vector3(0, -1, 0);
  const localAxis = new Vector3(0, 1, 0);
  const base = new Vector3();
  const tip = new Vector3();
  const aim = new Vector3();
  const rotation = new Quaternion();
  const twist = new Quaternion();
  const actuator = new Matrix4();
  const scale = new Vector3(1, 1, 1);
  const sideways = new Vector3(1, 0, 0);
  const forwards = new Vector3(0, 0, 1);

  const puck = place(new Group(), -1.62);
  const engines = RINGS.map((ring) => {
    const spots = SPOTS.filter((s) => s.ring === ring.id);
    const looks = ring.gimbals ? steered : fixed;
    const real = new Instances(looks.real, spots.length);
    const pale = new Instances(looks.pale, spots.length);
    root.add(real.group, pale.group);
    const count = spots.length * TVC_PHI.length;
    const drives = ring.gimbals ? {
      arms: new Instances(armParts, count),
      bodies: new Instances(bodyParts, count),
      rods: new Instances(rodParts, count),
      hoses: [
        { port: LOX_PORT, instances: new Instances(hoseParts.lox, spots.length), leaves: spots.map(() => false) },
        // The methane lines over the opening leave with it, and so do their hoses.
        { port: CH4_PORT, instances: new Instances(hoseParts.ch4, spots.length), leaves: spots.map((s) => inSector(azimuthOf(atEngine(s, CH4_PORT)), CUT)) },
      ],
    } : null;
    const anchor = place(new Group(), ring.drop);
    if (drives) {
      drives.arms.group.name = "TVC arms";
      drives.bodies.group.name = "TVC bodies";
      drives.rods.group.name = "TVC rods";
      spots.forEach(({ phi, position }, i) => TVC_PHI.forEach((angle, j) => {
        actuator.makeRotationY(phi + angle).setPosition(position);
        drives.arms.place(i * TVC_PHI.length + j, actuator);
      }));
      drives.arms.commit();
      puck.add(drives.arms.group);
      anchor.add(drives.bodies.group, drives.rods.group, ...drives.hoses.map((h) => h.instances.group));
    }
    return { ...ring, spots, real, pale, anchor, drives };
  });
  const plume = new Plume(m.darkStudio, { exitRadius: RAPTOR.exitRadius - 0.03, length: 3.2, exitY: RAPTOR.y.exit, count: SPOTS.length });
  root.add(plume.group);

  /* ---------- Puck ---------- */

  puck.add(f.cast(hubPlate(m, e.plate)));
  puck.add(
    openings.add(
      CUT,
      (s) => {
        const g = new Group();
        g.add(annulus(s, m, e.plate), ...radialRibs(s, e.ground), ...ringWebs(s, m, e.ground));
        g.add(boltRing(80, PLATE.rim - 0.045, 0.014, PLATE.top, m.bolt, s, { phase: 0.02 }));
        return g;
      },
      { slide: 0.6 },
    ),
  );
  const boss = new Instances(f.parts(mount(m, e.ground)), SPOTS.length);
  SPOTS.forEach(({ position }, i) => boss.place(i, new Matrix4().makeTranslation(position)));
  boss.commit();
  puck.add(boss.group);

  /* ---------- Skirt ---------- */

  const skirt = place(
    openings.add(
      CUT,
      (s) => {
        const g = new Group();
        g.add(
          shell(
            [[RADIUS, SKIRT.top], [RADIUS, SKIRT.bottom]],
            [[RADIUS - WALL, SKIRT.top], [RADIUS - WALL, SKIRT.bottom]],
            s,
            { skin: m.steel, wet: m.stringer, cap: m.cutFace },
            160,
          ),
        );
        for (const y of [SKIRT.bottom + 0.05, 3.9, SKIRT.top - 0.05]) g.add(frameRing(y, s, m, e.ground));
        const stringers = azimuths(60, s, 0.012, 0.02).map((phi) => {
          const p = polar(phi, RADIUS - WALL - 0.035, (4.0 + SKIRT.top - 0.1) / 2);
          return new BoxGeometry(0.02, SKIRT.top - 0.1 - 4.0, 0.068).rotateY(phi).translate(p.x, p.y, p.z);
        });
        g.add(mesh(merge(stringers), m.stringer));
        return g;
      },
      { slide: 0.9 },
    ),
    0,
  );

  /* ---------- Feed manifold ---------- */

  const feeds = place(new Group(), 2.15);
  const lines = new Group();
  lines.add(...oxygenLines(m));
  feeds.add(f.cast(lines));
  feeds.add(
    openings.add(CUT, (s) => {
      const hub = new Group();
      const [full] = DOWNCOMER_NECK[0];
      const [, mouthY] = DOWNCOMER_NECK[3];
      const outer = fillet([
        [full + 0.1, 5.62],
        [full + 0.1, 5.56],
        [full, 5.545, 0.02],
        ...DOWNCOMER_NECK.map(([r, y]): Corner => [r, y, 0.06]),
        [0, mouthY],
      ]);
      const inner = fillet([
        [full - 0.035, 5.62],
        ...DOWNCOMER_NECK.map(([r, y], i): Corner => (i === 3 ? [r - 0.05, y + 0.035, 0.05] : [r - 0.035, y + 0.012, 0.06])),
        [0, mouthY + 0.035],
      ]);
      hub.add(
        shell(outer, inner, s, { skin: m.ch4Line, wet: m.ch4Line, cap: m.cutFace }),
        boltRing(72, full + 0.055, 0.013, 5.56, m.bolt, s, { up: -1 }),
        ...methaneLines(m, s),
      );
      return hub;
    }),
  );

  const spot = (ring: Ring, i: number) => SPOTS.filter((s) => s.ring === ring)[i]?.position ?? new Vector3();
  const [outer, inner, center] = engines;
  const exit = (ring: Ring, i: number): Point => [spot(ring, i).x, 0.25, spot(ring, i).z];
  const at = (degrees: number, r: number, y: number): Point => polar(degrees * DEG, r, y).toArray();
  const callouts = new Callouts()
    .add("Thrust Puck", puck, at(-79, 3.46, 3.46), { closed: at(-60, 4.013, PLATE.bottom), exploded: at(-12, 4.364, 3.29) })
    .add("Radial Rib", puck, at(-61.5, 3.8, PLATE.top + 0.3), { exploded: at(19, 4.247, 3.212), closed: null })
    .add("Aft Skirt Ring", skirt, at(95, RADIUS, 3.2))
    .add("LOX Ring Manifold", feeds, [2.914, 4.087, 1.52], { exploded: [1.613, 3.848, 2.84], closed: null })
    .add("CH4 Feed Lines", feeds, [3.316, 4.712, -0.313], { exploded: [2.224, 4.599, 2.543], closed: null });
  if (center) callouts.add("Center 3, Gimballed", center.anchor, [0.203, 2.261, 1.005], { exploded: exit("center", 0), closed: exit("center", 0) });
  if (inner) {
    callouts.add("Inner 10, Gimballed", inner.anchor, [1.15, 2.354, 1.955], { exploded: exit("inner", 8), closed: exit("inner", 8) });
    callouts.add("TVC Actuator", inner.drives?.bodies.group ?? inner.anchor, spot("inner", 1).clone().add(polar(36 * DEG + TVC_PHI[1], 0.53, -0.22)).toArray(), { exploded: null });
  }
  if (outer) callouts.add("Outer 20, Fixed", outer.anchor, [2.838, 0.625, 3.697], { exploded: exit("outer", 3), closed: exit("outer", 3) });
  const matrix = new Matrix4();
  const moved = new Vector3();

  return {
    root,
    labels: callouts.labels,
    focus: { cluster: [root] },
    view: { azimuth: 22, elevation: -30 },
    cutawayView: { azimuth: 22, elevation: 24 },
    update(frame) {
      travel.update(frame.explode);
      openings.update(frame.cut, frame.explode);
      const lit = frame.power * clamp01(1 - frame.explode * 2.4);
      let n = 0;
      for (const { id, gimbals, spots, real, pale, anchor, drives } of engines) {
        const chosen = frame.engineGroup === "all" || frame.engineGroup === id;
        const shown = chosen ? real : pale;
        real.group.visible = chosen;
        pale.group.visible = !chosen;
        if (drives) drives.arms.group.visible = drives.bodies.group.visible = drives.rods.group.visible = chosen;
        for (const h of drives?.hoses ?? []) h.instances.group.visible = chosen;
        for (let i = 0; i < spots.length; i++) {
          const s = spots[i];
          if (!s) continue;
          moved.copy(s.position);
          moved.y += anchor.position.y;
          engineMatrix(matrix, moved, s.phi, gimbals ? frame.gimbalX : 0, gimbals ? frame.gimbalZ : 0);
          shown.place(i, matrix);
          if (drives && chosen) {
            for (let j = 0; j < TVC_PHI.length; j++) {
              const index = i * TVC_PHI.length + j;
              const yaw = s.phi + TVC_PHI[j]!;
              base.set(Math.sin(yaw) * CLEVIS.radius, CLEVIS.y, Math.cos(yaw) * CLEVIS.radius).add(s.position);
              tip.copy(bracket[j]!).applyMatrix4(matrix);
              tip.y -= anchor.position.y;
              aim.subVectors(tip, base).normalize();
              rotation.setFromUnitVectors(down, aim).multiply(twist.setFromAxisAngle(localAxis, yaw));
              drives.bodies.place(index, actuator.compose(base, rotation, scale));
              drives.rods.place(index, actuator.setPosition(tip));
            }
            for (const { port, instances, leaves } of drives.hoses) {
              tip.copy(port).setY(FLANGE_Y - 0.006).applyMatrix4(matrix);
              tip.y -= anchor.position.y;
              base.copy(port).applyAxisAngle(localAxis, s.phi).add(s.position).setY(FEED_END.hose);
              // The hose is one unit tall. Shearing it keeps both ends level with their flanges.
              actuator.makeBasis(sideways, aim.subVectors(base, tip), forwards).setPosition(tip);
              if (leaves[i] && frame.cut > 0.5) actuator.makeScale(0, 0, 0);
              instances.place(i, actuator);
            }
          }
          if (!chosen) matrix.makeScale(0, 0, 0);
          plume.place(n++, matrix);
        }
        shown.commit();
        if (drives && chosen) {
          drives.bodies.commit();
          drives.rods.commit();
          for (const { instances } of drives.hoses) instances.commit();
        }
      }
      plume.update(lit, frame.time);
      callouts.update(frame.cut, frame.explode);
    },
  };
}

/* ---------- Puck parts ---------- */

const azimuthOf = (p: Vector3) => Math.atan2(p.x, p.z);

/** Convoluted metal hose, one unit tall. */
function hose(radius: number, material: MeshStandardMaterial): Group {
  const WAVES = 8;
  const outer = Array.from({ length: WAVES * 6 + 1 }, (_, i): P2 => [radius - 0.007 * (0.5 + 0.5 * Math.cos((i / 6) * TAU)), i / (WAVES * 6)]);
  return new Group().add(mesh(revolve([[radius - 0.02, 0], ...outer, [radius - 0.02, 1]], { segments: 28 }), material));
}

/** Points on a plan arc, for shapes whose rim needs more segments than their holes. */
const planArc = (radius: number, from: number, to: number) => {
  const steps = Math.ceil((Math.abs(to - from) / TAU) * 160);
  return Array.from({ length: steps + 1 }, (_, i) => {
    const a = from + ((to - from) * i) / steps;
    return new Vector2(Math.cos(a) * radius, Math.sin(a) * radius);
  });
};

/** Port positions that pass through the plate. */
function ports(filter: (p: Vector3) => boolean): { x: number; z: number; r: number }[] {
  return SPOTS.flatMap((s) => [
    { p: atEngine(s, LOX_PORT), r: 0.088 },
    { p: atEngine(s, CH4_PORT), r: 0.092 },
  ])
    .filter(({ p }) => filter(p))
    .map(({ p, r }) => ({ x: p.x, z: p.z, r }));
}

const BEVEL = 0.003;
/** Plan drawings use shape x = world x and shape y = -world z, then stand up along y. */
function plate(shape: Shape, holes: { x: number; z: number; r: number }[], material: MeshStandardMaterial) {
  for (const { x, z, r } of holes) {
    const hole = new Path();
    hole.absarc(x, -z, r, 0, TAU, true);
    shape.holes.push(hole);
  }
  const g = new ExtrudeGeometry(shape, {
    depth: PLATE.top - PLATE.bottom - BEVEL * 2,
    bevelEnabled: true,
    bevelSize: BEVEL,
    bevelThickness: BEVEL,
    bevelSegments: 1,
    curveSegments: 20,
  });
  g.rotateX(-Math.PI / 2).translate(0, PLATE.bottom + BEVEL, 0);
  // Extruded sides come out faceted. The rims are true circles about the axis, so light them as such.
  const p = g.getAttribute("position");
  const n = g.getAttribute("normal");
  for (let i = 0; i < p.count; i++) {
    const r = Math.hypot(p.getX(i), p.getZ(i));
    const facing = (n.getX(i) * p.getX(i) + n.getZ(i) * p.getZ(i)) / r;
    if (Math.abs(n.getY(i)) < 0.1 && Math.abs(facing) > 0.999) n.setXYZ(i, (p.getX(i) / r) * Math.sign(facing), 0, (p.getZ(i) / r) * Math.sign(facing));
  }
  return mesh(g, material);
}

function hubPlate(m: Materials, bright: MeshStandardMaterial): Group {
  const g = new Group();
  const disc = new Shape(planArc(PLATE.hub - 0.018, 0, TAU).slice(0, -1));
  g.add(plate(disc, ports((p) => Math.hypot(p.x, p.z) < PLATE.hub - 0.05), bright));
  g.add(boltRing(36, PLATE.hub - 0.07, 0.013, PLATE.bottom, m.bolt, FULL, { up: -1 }));
  const spokes = [65, 185, 305].map((deg) => {
    const p = polar(deg * DEG, 0.62, 0);
    return [
      new BoxGeometry(0.035, 0.3, 1.1).rotateY(deg * DEG).translate(p.x, PLATE.top + 0.15, p.z),
      new BoxGeometry(0.035, 0.07, 1.1).rotateY(deg * DEG).translate(p.x, PLATE.bottom - 0.035, p.z),
    ];
  });
  g.add(mesh(merge(spokes.flat()), bright));
  return g;
}

function annulus(s: Sector, m: Materials, material: MeshStandardMaterial) {
  // Azimuth runs from +z towards +x, so in plan it is the shape angle phi - 90 degrees.
  const a = s.start - Math.PI / 2;
  const b = a + s.sweep;
  const inset = BEVEL + 0.0005;
  const shape = new Shape([
    ...planArc(PLATE.rim, a + inset / PLATE.rim, b - inset / PLATE.rim),
    ...planArc(PLATE.hub, b - inset / PLATE.hub, a + inset / PLATE.hub),
  ]);
  const inside = ports((p) => Math.hypot(p.x, p.z) > PLATE.hub && inSector(azimuthOf(p), s));
  const part = plate(shape, inside, material);
  const g = new Group();
  g.add(part);
  // Section faces, laid over the bevelled plate ends and shown only once opened.
  for (const [phi, side] of [[s.start, 1], [s.start + s.sweep, -1]] as const) {
    const p = polar(phi, (PLATE.rim + PLATE.hub) / 2, (PLATE.bottom + PLATE.top) / 2);
    const face = mesh(new BoxGeometry(0.002, PLATE.top - PLATE.bottom, PLATE.rim - PLATE.hub).rotateY(phi), m.cutFace, p);
    face.position.addScaledVector(polar(phi + Math.PI / 2, 1), side * 0.001);
    face.userData.sectionCap = true;
    g.add(face);
  }
  return g;
}

function radialRibs(s: Sector, material: MeshStandardMaterial): Object3D[] {
  const rib = (phi: number, from: number, to: number) => {
    const p = polar(phi, (from + to) / 2, 0);
    return [
      new BoxGeometry(0.03, 0.36, to - from).rotateY(phi).translate(p.x, PLATE.top + 0.18, p.z),
      new BoxGeometry(0.03, 0.09, to - from).rotateY(phi).translate(p.x, PLATE.bottom - 0.045, p.z),
    ];
  };
  const long = azimuths(10, s, 0, 18 * DEG).flatMap((phi) => rib(phi, PLATE.hub + 0.06, 3.02));
  const short = azimuths(20, s, 0, 10.5 * DEG).flatMap((phi) => rib(phi, 3.06, PLATE.rim - 0.03));
  return [mesh(merge([...long, ...short]), material)];
}

function ringWebs(s: Sector, m: Materials, material: MeshStandardMaterial): Object3D[] {
  return [
    [PLATE.hub + 0.045, 0.34, 0.09],
    [3.04, 0.36, 0.1],
    [PLATE.rim - 0.012, 0.36, 0.12],
  ].flatMap(([r = 0, up = 0, down = 0]) => [
    shell([[r + 0.012, PLATE.top + up], [r + 0.012, PLATE.top + 0.0005]], [[r - 0.018, PLATE.top + up], [r - 0.018, PLATE.top + 0.0005]], s, { skin: material, wet: material, cap: m.cutFace }, 160),
    shell([[r + 0.012, PLATE.bottom - 0.0005], [r + 0.012, PLATE.bottom - down]], [[r - 0.018, PLATE.bottom - 0.0005], [r - 0.018, PLATE.bottom - down]], s, { skin: material, wet: material, cap: m.cutFace }, 160),
  ]);
}

/** Gimbal socket under the plate, in engine space. */
function mount(m: Materials, bright: MeshStandardMaterial): Group {
  const g = new Group();
  const cup = 0.0675;
  const inner = Array.from({ length: 7 }, (_, i): P2 => {
    const a = (Math.PI / 2) * (1 - i / 6) + 0.12 * (i / 6);
    return [cup * Math.cos(a), cup * Math.sin(a)];
  });
  g.add(
    shell(fillet([[0.19, 0.199], [0.19, 0.176], [0.14, 0.168, 0.01], [0.094, 0.09, 0.03], [0.09, 0.01]], 3), inner, FULL, plain(bright), 32),
    boltRing(12, 0.166, 0.009, 0.174, m.bolt, FULL, { up: -1 }),
  );
  return g;
}

function frameRing(y: number, s: Sector, m: Materials, material: MeshStandardMaterial) {
  const r = RADIUS - WALL - 0.001;
  return shell(
    [[r, y + 0.03], [r, y - 0.03]],
    [[r - 0.06, y + 0.03], [r - 0.06, y + 0.02], [r - 0.012, y + 0.02], [r - 0.012, y - 0.02], [r - 0.06, y - 0.02], [r - 0.06, y - 0.03]],
    s,
    { skin: material, wet: material, cap: m.cutFace },
    160,
  );
}

/* ---------- Feed lines ---------- */

const feedEnd = (ring: Ring) => (ring === "outer" ? FEED_END.rigid : FEED_END.hose);
/** Straight down onto an engine port, or onto the hose above it. */
const drop = (p: Vector3, from: number, end: number) => [new Vector3(p.x, from, p.z), new Vector3(p.x, (from + end) / 2, p.z), new Vector3(p.x, end, p.z)];

function collar(p: Vector3, y: number, radius: number, material: MeshStandardMaterial) {
  const c = shell([[radius, 0.016], [radius, -0.016]], [[radius * 0.6, 0.016], [radius * 0.6, -0.016]], FULL, plain(material), 24);
  c.position.set(p.x, y, p.z);
  return c;
}

function oxygenLines(m: Materials): Object3D[] {
  const { radius, y, tube } = LOX_RING;
  const out: Object3D[] = [torus(radius, tube, y, m.loxLine, 20, 128)];
  for (const s of SPOTS) {
    const p = atEngine(s, LOX_PORT);
    const phi = azimuthOf(p);
    const r = Math.hypot(p.x, p.z);
    const start = s.ring === "outer" ? polar(phi, radius + tube * 0.6, y - tube * 0.5) : polar(phi, radius - tube * 0.75, s.ring === "center" ? y + 0.02 : y - 0.05);
    const knee = s.ring === "outer" ? polar(phi, r - 0.06, y - 0.2) : polar(phi, r + 0.16, s.ring === "center" ? y : y - 0.08);
    out.push(pipe([start, knee, ...drop(p, s.ring === "outer" ? y - 0.36 : y - 0.26, feedEnd(s.ring))], 0.058, m.loxLine, 22, 10));
    out.push(collar(p, feedEnd(s.ring) + 0.016, 0.082, m.bolt));
  }
  for (const phi of azimuths(4, FULL, 0, 14.7 * DEG)) {
    const p = polar(phi, radius, 0);
    const riser = shell([[0.15, 1.24], [0.15, 1.19], [0.115, 1.18], [0.115, 0.12]], [[0.095, 1.24], [0.095, 0.12]], FULL, plain(m.loxLine), 28);
    riser.position.set(p.x, y, p.z);
    out.push(riser);
  }
  return out;
}

function methaneLines(m: Materials, sector: Sector): Object3D[] {
  const heights = { outer: CH4_Y + 0.1, inner: CH4_Y - 0.1, center: CH4_Y - 0.33 } as const;
  return SPOTS.flatMap((s) => {
    const p = atEngine(s, CH4_PORT);
    const phi = azimuthOf(p);
    if (!inSector(phi, sector)) return [];
    const r = Math.hypot(p.x, p.z);
    const h = heights[s.ring];
    const wall = neckRadius(h);
    // Leave square to the cone, so the open end stays inside its wall.
    const mouth = [polar(phi, wall - 0.012, h + 0.012), polar(phi, wall + 0.09, h - 0.09)];
    const line =
      s.ring === "center"
        ? [...mouth, ...drop(p, h - 0.24, feedEnd(s.ring))]
        : [...mouth, polar(phi, wall + (r - wall) * 0.5, h - 0.05), polar(phi, r - 0.16, h - 0.02), ...drop(p, h - 0.26, feedEnd(s.ring))];
    return [pipe(line, 0.062, m.ch4Line, 30, 10), collar(p, feedEnd(s.ring) + 0.016, 0.086, m.bolt)];
  });
}
