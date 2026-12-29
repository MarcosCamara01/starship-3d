import { BoxGeometry, CylinderGeometry, ExtrudeGeometry, Group, Path, Shape, SphereGeometry, Vector3, type Quaternion } from "three";
import { mesh, polar, rod, TAU, type P2 } from "../kit";
import type { Materials } from "../materials";
import { plain } from "./elements";
import type { EngineMaterials } from "./engineMaterials";
import type { Foundry } from "./foundry";
import { CASING_CUT, type BuildContext } from "./powerheads";
import { TVC_BRACKET, TVC_PHI } from "./profiles";
import { boltRing, fillet, FULL, shell, turned } from "./shapes";

const BALL = 0.066;
const PLATE = { bottom: 0.095, top: 0.125 } as const;
export const CLEVIS = { radius: 0.62, y: 0.03 } as const;
const DOWN = new Vector3(0, -1, 0);

/** Engine half of the gimbal: pedestal and ball. The ball centre is the engine origin. */
export function gimbalPedestal({ m, foundry: f }: BuildContext): Group {
  const g = new Group();
  const contour = fillet([
    [0.05, -0.036],
    [0.054, -0.09, 0.03],
    [0.072, -0.145, 0.03],
    [0.102, -0.158, 0.006],
    [0.102, -0.1795],
  ]);
  g.add(
    mesh(new SphereGeometry(BALL, 48, 32), m.bearing),
    turned(contour, FULL, plain(m.titanium), 0, 64),
    boltRing(12, 0.088, 0.0062, -0.156, m.bolt),
  );
  return f.cast(g);
}

/** Tapered arm in plan, with lightening holes, from the hub to an actuator clevis. */
export function actuatorArm(phi: number, m: Materials, e: EngineMaterials): Group {
  const g = new Group();
  const plan = new Shape();
  const tip = CLEVIS.radius;
  plan.moveTo(0.08, -0.085);
  plan.lineTo(tip, -0.05);
  plan.absarc(tip, 0, 0.05, -Math.PI / 2, Math.PI / 2, false);
  plan.lineTo(0.08, 0.085);
  plan.closePath();
  for (const [x, r] of [[0.265, 0.042], [0.375, 0.034], [0.47, 0.027]] as const) {
    plan.holes.push(new Path().absarc(x, 0, r, 0, TAU, true) as Path);
  }
  const plate = new ExtrudeGeometry(plan, { depth: 0.022, bevelEnabled: true, bevelSize: 0.003, bevelThickness: 0.003, bevelSegments: 2, curveSegments: 24 });
  // Shape x runs outwards and extrusion runs up.
  plate.rotateX(-Math.PI / 2).rotateY(-Math.PI / 2).translate(0, PLATE.bottom + 0.004, 0);
  g.add(mesh(plate, e.ground));
  const web = new Shape();
  web.moveTo(0.126, 0);
  web.lineTo(0.54, 0);
  web.lineTo(0.54, -0.008);
  web.lineTo(0.17, -0.05);
  web.lineTo(0.126, -0.05);
  web.closePath();
  const rib = new ExtrudeGeometry(web, { depth: 0.014, bevelEnabled: false });
  rib.translate(0, 0, -0.007).rotateY(-Math.PI / 2).translate(0, PLATE.bottom + 0.002, 0);
  g.add(mesh(rib, e.ground));
  for (const side of [-1, 1]) {
    const cheek = new Shape();
    cheek.moveTo(-0.042, 0.075);
    cheek.lineTo(-0.028, -0.012);
    cheek.absarc(0, 0, 0.03, Math.PI + 0.4, TAU - 0.4, false);
    cheek.lineTo(0.042, 0.075);
    cheek.closePath();
    const lug = new ExtrudeGeometry(cheek, { depth: 0.012, bevelEnabled: false, curveSegments: 20 });
    lug.rotateY(-Math.PI / 2).translate(side * 0.031 + 0.006, CLEVIS.y, tip);
    g.add(mesh(lug, e.ground));
  }
  g.add(rod(new Vector3(-0.05, CLEVIS.y, tip), new Vector3(0.05, CLEVIS.y, tip), 0.0125, m.bearing));
  const out = new Group();
  g.rotation.y = phi;
  out.add(g);
  return out;
}

/** Vehicle half of the gimbal: socket cup, thrust plate and, on steerable engines, the actuator arms. */
export function gimbalMount({ m, e, foundry: f, openings }: BuildContext, steerable: boolean): Group {
  const g = new Group();
  const cup = 0.0668;
  const inner = Array.from({ length: 13 }, (_, i): P2 => {
    const a = (Math.PI / 2) * (1 - i / 12) + 0.12 * (i / 12);
    return [cup * Math.cos(a), cup * Math.sin(a)];
  });
  const outer = fillet([
    [0.118, PLATE.bottom + 0.001],
    [0.118, 0.082],
    [0.09, 0.076, 0.01],
    [0.086, 0.04, 0.02],
    [0.086, 0.008],
  ]);
  g.add(
    openings.add(CASING_CUT, (s) => {
      const socket = new Group();
      socket.add(shell(outer, inner, s, { skin: e.casing, wet: m.brass, cap: m.cutFace }));
      return socket;
    }),
  );
  const fixed = new Group();
  fixed.add(
    turned(
      fillet([[0.06, PLATE.top + 0.022], [0.066, PLATE.top + 0.018], [0.07, PLATE.top, 0.008], [0.168, PLATE.top, 0.003], [0.168, PLATE.bottom, 0.003], [0.119, PLATE.bottom]]),
      FULL,
      plain(e.ground),
      0.03,
    ),
    boltRing(16, 0.145, 0.0085, PLATE.top, m.bolt),
  );
  if (steerable) for (const phi of TVC_PHI) fixed.add(actuatorArm(phi, m, e));
  g.add(f.cast(fixed));
  return g;
}

/**
 * One electromechanical actuator. The body hangs from a fixed clevis and the rod end rides on the engine
 * bracket; both are aimed along the line between those points, so the stroke is real.
 */
export class Actuator {
  readonly body: Group;
  readonly rod: Group;
  private readonly base: Vector3;
  private readonly bracket: Vector3;
  private readonly outwards: Vector3;
  private readonly tip = new Vector3();
  private readonly aim = new Vector3();

  constructor(phi: number, { m, e, foundry }: BuildContext) {
    this.base = polar(phi, CLEVIS.radius, CLEVIS.y);
    this.bracket = polar(phi, TVC_BRACKET.radius, TVC_BRACKET.y);
    this.outwards = polar(phi, 1);
    this.body = this.turn(phi, actuatorBody(m, e), foundry);
    this.rod = this.turn(phi, actuatorRod(m, e), foundry);
  }

  private turn(phi: number, part: Group, f: Foundry): Group {
    const g = new Group();
    part.rotation.y = phi;
    g.add(part);
    return f.cast(g);
  }

  /** `tilt` is the engine attitude. `apart` moves the whole actuator away from the engine. */
  update(tilt: Quaternion, apart: number, lift: number): void {
    this.tip.copy(this.bracket).applyQuaternion(tilt);
    this.aim.subVectors(this.tip, this.base).normalize();
    this.body.quaternion.setFromUnitVectors(DOWN, this.aim);
    this.rod.quaternion.copy(this.body.quaternion);
    this.body.position.copy(this.base).addScaledVector(this.outwards, apart);
    this.rod.position.copy(this.tip).addScaledVector(this.outwards, apart);
    this.body.position.y += lift;
    this.rod.position.y += lift;
  }
}

const eye = (radius: number, bore: number, width: number, m: Materials, e: EngineMaterials) => {
  const g = new Group();
  const collar = bore + 0.0055;
  const race = width + 0.005;
  g.add(
    shell([[radius, width / 2], [radius, -width / 2]], [[collar, width / 2], [collar, -width / 2]], FULL, plain(e.ground), 40),
    shell([[collar, race / 2], [collar, -race / 2]], [[bore, race / 2], [bore, -race / 2]], FULL, plain(m.bearing), 32),
  );
  g.rotation.z = Math.PI / 2;
  return g;
};

export function actuatorBody(m: Materials, e: EngineMaterials): Group {
  const g = new Group();
  const outer = fillet([
    [0.024, -0.03],
    [0.026, -0.05, 0.008],
    [0.048, -0.062, 0.008],
    [0.048, -0.135],
    [0.041, -0.142, 0.006],
    [0.041, -0.42, 0.01],
    [0.049, -0.43, 0.004],
    [0.049, -0.452, 0.004],
    [0.038, -0.458, 0.004],
    [0.038, -0.492, 0.004],
    [0.031, -0.5],
  ]);
  g.add(
    eye(0.028, 0.013, 0.02, m, e),
    shell(outer, [[0, -0.03], [0, -0.1], [0.032, -0.1], [0.032, -0.47], [0.0212, -0.472], [0.0212, -0.5]], FULL, plain(e.casing), 48),
    boltRing(10, 0.0435, 0.0036, -0.452, m.bolt, FULL, { up: -1 }),
  );
  // Motor on the outboard side, geared to the screw at the top.
  const motor = shell(
    fillet([[0.022, -0.085], [0.034, -0.091, 0.005], [0.034, -0.3, 0.005], [0.03, -0.306], [0.014, -0.312]]),
    [[0, -0.085], [0, -0.312]],
    FULL,
    plain(m.blackGlaze),
    40,
  );
  motor.position.z = 0.088;
  const gearbox = new CylinderGeometry(0.041, 0.041, 0.05, 40);
  const casing = mesh(gearbox, e.casing, [0, -0.1, 0.088]);
  const bridge = mesh(new BoxGeometry(0.056, 0.046, 0.088), e.casing, [0, -0.1, 0.044]);
  const fins = Array.from({ length: 7 }, (_, i) => {
    const y = -0.16 - i * 0.018;
    const fin = shell([[0.0385, y], [0.0385, y - 0.006]], [[0.033, y], [0.033, y - 0.006]], FULL, plain(m.castDark), 32);
    fin.position.z = 0.088;
    return fin;
  });
  g.add(motor, casing, bridge, ...fins);
  return g;
}

export function actuatorRod(m: Materials, e: EngineMaterials): Group {
  const g = new Group();
  g.add(
    eye(0.026, 0.0115, 0.02, m, e),
    turned([[0.0205, 0.44], [0.0205, 0.075], [0.016, 0.07], [0.016, 0.024]], FULL, plain(m.bearing), 0, 36),
    mesh(new CylinderGeometry(0.0255, 0.0255, 0.016, 6), m.bolt, [0, 0.052, 0]),
  );
  return g;
}
