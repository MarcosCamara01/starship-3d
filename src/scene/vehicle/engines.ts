import { Group, Matrix4, type Vector3 } from "three";
import type { EngineGroup, Flame, SimFrame } from "../../types";
import { engineMatrix, Instances, polar, TAU, type BakedPart } from "../kit";
import type { Plume } from "../plume";

interface Seat {
  position: Vector3;
  yaw: number;
  gimbals: boolean;
  group: EngineGroup;
}

interface SeatRing {
  count: number;
  radius: number;
  y: number;
  phase?: number;
  gimbals: boolean;
  group: EngineGroup;
}

/** Engines on a ring, each with its side pump (+x local) turned towards the vehicle axis. */
export function seats({ count, radius, y, phase = 0, gimbals, group }: SeatRing): Seat[] {
  return Array.from({ length: count }, (_, i) => {
    const phi = phase + (i / count) * TAU;
    return { position: polar(phi, radius, y), yaw: phi + Math.PI / 2, gimbals, group };
  });
}

/** Identical engines with their exhaust, posed from one gimbal command. */
export class EngineBank {
  readonly group = new Group();
  readonly flame: Flame;
  private readonly engines: Instances;
  private readonly matrix = new Matrix4();
  private readonly stretch = new Matrix4();
  private signature = [NaN, NaN, NaN, NaN];
  private firing: EngineGroup | null = null;

  constructor(
    parts: readonly BakedPart[],
    private readonly seats: readonly Seat[],
    private readonly plume: Plume,
    private readonly exitY: number,
  ) {
    this.engines = new Instances(parts, seats.length);
    this.group.add(this.engines.group, plume.group);
    this.flame = plume.flame;
    // The jets are posed one by one, at the height of their seats.
    this.flame.y = (seats[0]?.position.y ?? 0) + exitY;
  }

  /** `drop` lowers the bank in the exploded view; `reach` shortens the exhaust when something is below it. */
  update(f: SimFrame, power: number, drop: number, reach: number): void {
    this.plume.update(power, f.time);
    this.group.position.y = -drop;
    const [x, z, r, cutback] = this.signature;
    if (x === f.gimbalX && z === f.gimbalZ && r === reach && cutback === f.cutback && this.firing === f.engineGroup) return;
    this.signature[0] = f.gimbalX;
    this.signature[1] = f.gimbalZ;
    this.signature[2] = reach;
    this.signature[3] = f.cutback;
    this.firing = f.engineGroup;
    for (let i = 0; i < this.seats.length; i++) {
      const seat = this.seats[i];
      if (!seat) continue;
      const tilt = seat.gimbals ? 1 : 0;
      engineMatrix(this.matrix, seat.position, seat.yaw, f.gimbalX * tilt, f.gimbalZ * tilt);
      this.engines.place(i, this.matrix);
      const lit = f.engineGroup === "all" || seat.group === "all" || seat.group === f.engineGroup;
      const powerScale = seat.group === "outer" || seat.group === "inner" ? 1 - f.cutback : 1;
      const width = lit ? Math.sqrt(powerScale) : 0;
      const length = lit ? reach * powerScale : 0;
      // Scaled about the nozzle exit, so a shortened plume still starts at the lip.
      this.stretch.makeScale(width, length, width).setPosition(0, this.exitY * (1 - length), 0);
      this.plume.place(i, this.matrix.multiply(this.stretch));
    }
    this.engines.commit();
  }
}
