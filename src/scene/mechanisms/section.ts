import { Group, type Material, type Mesh, type Object3D, type Vector3 } from "three";
import { bake, baked, mesh, polar, revolve, TAU, type P2 } from "../kit";
import { sectioned } from "./solids";

/** Private copies of shared materials, so one group can fade while the rest of the archive stays solid. */
export class Fader {
  private readonly copies = new Map<Material, Material>();

  of(source: Material): Material {
    const known = this.copies.get(source);
    if (known) return known;
    const copy = source.clone();
    // Material.clone drops shader hooks, and the thermal overlays live in one.
    copy.onBeforeCompile = source.onBeforeCompile;
    this.copies.set(source, copy);
    return copy;
  }

  set(opacity: number): void {
    const transparent = opacity < 0.99;
    for (const m of this.copies.values()) {
      if (m.transparent !== transparent) {
        m.transparent = transparent;
        m.needsUpdate = true;
      }
      m.opacity = opacity;
    }
  }
}

/** A piece the cutaway takes away: it slides along `travel` while it fades. */
export class Removable {
  readonly group = new Group();
  private readonly fader = new Fader();
  private readonly meshes: Mesh[];

  constructor(tree: Object3D, private readonly travel: Vector3) {
    this.meshes = bake(tree).map(({ geometry, material }) => mesh(geometry, this.fader.of(material)));
    this.group.add(...this.meshes);
  }

  open(cut: number): void {
    this.group.position.copy(this.travel).multiplyScalar(cut);
    this.group.visible = cut < 0.985;
    this.fader.set(1 - cut);
    for (const m of this.meshes) m.castShadow = cut < 0.5;
  }
}

export interface Wedge {
  center: number;
  width: number;
}

/** Collects the parts of a machine that share one section plane pair. */
export class SectionBuilder {
  readonly kept = new Group();
  readonly removed = new Group();

  constructor(readonly wedge: Wedge) {}

  /** Parts that depend on the sweep they cover, such as rings of teeth. */
  split(make: (from: number, sweep: number) => Object3D): void {
    const from = this.wedge.center - this.wedge.width / 2;
    this.kept.add(make(from + this.wedge.width, TAU - this.wedge.width));
    this.removed.add(make(from, this.wedge.width));
  }

  solid(profile: readonly P2[], material: Material, cap: Material, segments = 96): void {
    this.split((start, sweep) => sectioned(revolve(profile, { start, sweep, segments }), material, cap));
  }

  /** Copies on a circle. `make` builds one at azimuth 0; whole copies go to whichever side holds them. */
  around(count: number, phase: number, make: () => Object3D): void {
    for (let i = 0; i < count; i++) {
      const phi = phase + (i / count) * TAU;
      const o = new Group();
      o.add(make());
      o.rotation.y = phi;
      const off = Math.abs(((((phi - this.wedge.center) % TAU) + TAU * 1.5) % TAU) - TAU / 2);
      (off < this.wedge.width / 2 ? this.removed : this.kept).add(o);
    }
  }
}

/** Casings, stators and ring gears that open together. Closed, both halves meet and read as one part. */
export class Section {
  readonly group = new Group();
  private readonly wedge: Removable;

  constructor(wedge: Wedge, slide: number, build: (b: SectionBuilder) => void) {
    const b = new SectionBuilder(wedge);
    build(b);
    this.wedge = new Removable(b.removed, polar(wedge.center, slide));
    this.group.add(baked(b.kept), this.wedge.group);
  }

  open(cut: number): void {
    this.wedge.open(cut);
  }
}
