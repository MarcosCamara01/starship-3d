import { BoxGeometry, BufferGeometry, Float32BufferAttribute, Group, Mesh, Vector3, type Material, type Object3D } from "three";
import { DOME_HEIGHT, RADIUS, RING_HEIGHT, RING_WELD, SECTION_SPAN, SHIP_SECTIONS, sectionLift, VEHICLE_WEDGE, WALL } from "../../dimensions";
import type { SectionId, SimFrame } from "../../types";
import { baked, domeContour, mesh, pipe, polar, revolve, ring, SplitSolid, TAU, wall, type P2 } from "../kit";
import type { Materials } from "../materials";
import { bar, cover, loft, offsetContour, onHull, patch, perforatedArc } from "./shapes";

const WEDGE_START = VEHICLE_WEDGE.center - VEHICLE_WEDGE.width / 2;
const WEDGE_END = VEHICLE_WEDGE.center + VEHICLE_WEDGE.width / 2;
/** Fixed 260 degrees of the hull, then the removable leeward panel. */
const BODY = { start: WEDGE_END, sweep: TAU - VEHICLE_WEDGE.width };
const PANEL = { start: WEDGE_START, sweep: VEHICLE_WEDGE.width };
/**
 * Travel of the leeward panels, metres. Exploded, they stand far enough out that the default viewpoint
 * (viewSpec EXPLODED_AZIMUTH) sees past them into the hull. In the cutaway they fade after a short slide.
 */
const PANEL_TRAVEL = { exploded: 13, cutaway: 3.6 } as const;

/** Radius of the lining, 1 cm clear of the hull so the two never fight. */
export const INNER_RADIUS = RADIUS - WALL - 0.01;
const DOME_WALL = 0.06;
const DOME_RADIUS = INNER_RADIUS - 0.01;

export const degrees = (d: number) => (d * Math.PI) / 180;
/** Azimuths of the closing welds, which alternate from ring to ring. Read off photographs of S43 and B23. */
const BOOSTER_SEAMS = [degrees(289), degrees(110)] as const;
const SHIP_SEAMS = [degrees(238), degrees(122)] as const;
const onPanel = (phi: number) => {
  const a = ((phi % TAU) + TAU) % TAU;
  return a > WEDGE_START && a < WEDGE_END;
};

type Where = "outside" | "inside";

/**
 * One axial slice of the vehicle. Static detail is collected as trees and baked by `finish`:
 * `outside` always shows, `inside` only when something can see it, and whatever stands on the leeward
 * panel leaves with the panel.
 */
export class Section {
  readonly group = new Group();
  readonly outside = new Group();
  readonly inside = new Group();
  /** Parent for callouts of internal parts, so a closed vehicle does not name what it hides. */
  readonly interior = new Group();
  /** Travels with the leeward panel and vanishes with it. */
  readonly leeward = new Group();
  private readonly panel = new Group();
  private readonly domeCut = new Group();
  private readonly fading: Material[] = [];
  /** Section faces lie inside the metal until something opens. */
  private readonly faces: Mesh[] = [];
  private baked: { inside: Group; panel: Group; domeCut: Group } | null = null;

  constructor(
    readonly id: SectionId,
    readonly m: Materials,
  ) {
    this.group.add(this.interior, this.leeward);
  }

  /** Outer skin, listed bottom to top, with its duller lining. */
  hull(contour: readonly P2[], material: Material = this.m.steel, segments = 128): void {
    this.solid(wall(contour, WALL), material);
    const lining = offsetContour(contour, -WALL - 0.01);
    for (const [part, into] of [[BODY, this.inside], [PANEL, this.panel]] as const) {
      const steps = Math.round((segments * part.sweep) / TAU);
      into.add(mesh(patch(lining, { ...part, inward: true, steps }), this.m.steelInner));
    }
  }

  /** Steel rings from `bottom` to the top of the section. The closing weld changes sides from ring to ring. */
  barrel(bottom: number = SECTION_SPAN[this.id][0]): void {
    const top = SECTION_SPAN[this.id][1];
    this.hull([[RADIUS, bottom], [RADIUS, top]]);
    const seams = SHIP_SECTIONS.includes(this.id) ? SHIP_SEAMS : BOOSTER_SEAMS;
    for (let ring = Math.floor((bottom - RING_WELD) / RING_HEIGHT); ring * RING_HEIGHT + RING_WELD < top; ring++) {
      const y = ring * RING_HEIGHT + RING_WELD;
      const [from, to] = [Math.max(bottom, y + 0.03), Math.min(top, y + RING_HEIGHT - 0.03)];
      if (to - from > 0.2) this.decal(seams[ring % 2 === 0 ? 0 : 1], [[from, 0.09], [to, 0.09]], this.m.seam, 0.004);
    }
  }

  /**
   * Paint or thin plate that follows the hull. `outline` lists [y, half width] from the bottom up. The part
   * over the leeward panel leaves with the panel. UVs fill the unit square of the widest row.
   */
  decal(phi: number, outline: readonly P2[], material: Material, proud = 0.008): void {
    const r = RADIUS + proud;
    const widest = Math.max(...outline.map(([, half]) => half));
    const [low, high] = [outline[0]?.[0] ?? 0, outline.at(-1)?.[0] ?? 1];
    // Rows close enough together that no cell of a slanted edge spans a chord of the hull.
    const rows = outline.flatMap(([y, half], i): P2[] => {
      const [y0, half0] = outline[i - 1] ?? [y, half];
      const cuts = Math.max(1, Math.ceil(Math.abs(half - half0) / 0.06));
      return Array.from({ length: i === 0 ? 1 : cuts }, (_, k): P2 => {
        const t = i === 0 ? 1 : (k + 1) / cuts;
        return [y0 + (y - y0) * t, half0 + (half - half0) * t];
      });
    });
    for (const [part, into] of [[BODY, this.outside], [PANEL, this.panel]] as const) {
      const contour = rows.map(([y, half]) => {
        const clip = (a: number) => {
          // Angles measured from the middle of this part, so neither range wraps.
          const middle = part.start + part.sweep / 2;
          const turn = Math.atan2(Math.sin(phi - middle), Math.cos(phi - middle)) + a / RADIUS;
          return middle + Math.max(-part.sweep / 2, Math.min(part.sweep / 2, turn));
        };
        return { y, from: clip(-half), to: clip(half) };
      });
      if (contour.every(({ from, to }) => to - from < 1e-6)) continue;
      const steps = Math.max(2, Math.ceil(widest / 0.12));
      const position: number[] = [];
      const normal: number[] = [];
      const uv: number[] = [];
      const index: number[] = [];
      contour.forEach(({ y, from, to }, j) => {
        for (let i = 0; i <= steps; i++) {
          const at = from + ((to - from) * i) / steps;
          const off = Math.atan2(Math.sin(at - phi), Math.cos(at - phi)) * RADIUS;
          position.push(Math.sin(at) * r, y, Math.cos(at) * r);
          normal.push(Math.sin(at), 0, Math.cos(at));
          uv.push(0.5 + off / (2 * widest), (y - low) / (high - low));
          if (j === 0 || i === steps) continue;
          const b = j * (steps + 1) + i;
          const a = b - steps - 1;
          index.push(a, a + 1, b, b, a + 1, b + 1);
        }
      });
      const g = new BufferGeometry();
      g.setAttribute("position", new Float32BufferAttribute(position, 3));
      g.setAttribute("normal", new Float32BufferAttribute(normal, 3));
      g.setAttribute("uv", new Float32BufferAttribute(uv, 2));
      g.setIndex(index);
      into.add(mesh(g, material));
    }
  }

  /** Another ring of the casing that opens together with the hull. */
  solid(profile: readonly P2[], material: Material = this.m.steel): void {
    this.split(profile, material, 128, this.outside, this.panel);
  }

  /** Tank dome with its weld ring. It is sectioned by the cutaway but stays whole when exploded. */
  dome(rim: number, direction: 1 | -1): void {
    const outer = direction > 0 ? DOME_RADIUS : DOME_RADIUS - DOME_WALL;
    const profile = wall(domeContour(outer, rim, direction * DOME_HEIGHT, 26), DOME_WALL);
    this.internalShell(profile, this.m.steel);
    const y = rim - direction * 0.09;
    this.arc(ring(DOME_RADIUS - 0.12, DOME_RADIUS, y - 0.08, y + 0.08), this.m.stringer);
  }

  internalShell(profile: readonly P2[], material: Material): void {
    this.split(profile, material, 96, this.inside, this.domeCut);
  }

  /** The two halves join the baked trees, which keeps a section to one draw call per material. */
  private split(profile: readonly P2[], material: Material, segments: number, body: Group, wedge: Group): void {
    const s = new SplitSolid({ profile, material, cap: this.m.cutFace, wedge: VEHICLE_WEDGE, segments });
    s.wedge.material = [material, this.m.cutFace];
    body.add(s.body);
    wedge.add(s.wedge);
  }

  /** Solid of revolution fixed to the hull, split at the panel with sectioned ends. */
  arc(profile: readonly P2[], material: Material, where: Where = "inside", segments = 96): void {
    for (const [part, into] of [[BODY, this[where]], [PANEL, this.panel]] as const) {
      into.add(new Mesh(revolve(profile, { ...part, segments }), [material, this.m.cutFace]));
    }
  }

  /** Something standing at one azimuth. It rides on the panel when it lies within it. */
  at(phi: number, part: BufferGeometry | Object3D, material: Material = this.m.stringer, where: Where = "inside"): void {
    const into = onPanel(phi) ? this.panel : this[where];
    into.add("isObject3D" in part ? part : mesh(part, material));
  }

  /** T-section ring frames on the weld pitch. */
  frames(from: number, to: number, depth = 0.15, pitch = RING_HEIGHT): void {
    for (let y = Math.ceil(from / pitch) * pitch; y <= to; y += pitch) {
      const r = INNER_RADIUS - 0.003;
      this.arc(
        [
          [r, y - 0.012],
          [r, y + 0.012],
          [r - depth, y + 0.012],
          [r - depth, y + 0.05],
          [r - depth - 0.018, y + 0.05],
          [r - depth - 0.018, y - 0.05],
          [r - depth, y - 0.05],
          [r - depth, y - 0.012],
        ],
        this.m.stringer,
      );
    }
  }

  /** Evenly spaced upright stiffeners. */
  stringers(count: number, bottom: number, top: number, where: Where, skip: (phi: number) => boolean = () => false): void {
    const outside = where === "outside";
    for (let i = 0; i < count; i++) {
      const phi = ((i + 0.5) / count) * TAU;
      if (skip(phi)) continue;
      const g = outside
        ? bar(phi, RADIUS - 0.005, bottom, top, 0.055, 0.062)
        : bar(phi, INNER_RADIUS - 0.002, bottom, top, 0.045, -0.07);
      this.at(phi, g, this.m.stringer, where);
    }
  }

  /** Slosh baffle: a perforated shelf with a stiffened lip. */
  baffle(y: number, depth = 0.85): void {
    const inner = INNER_RADIUS - depth;
    const outer = INNER_RADIUS - 0.004;
    for (const [part, into] of [[BODY, this.inside], [PANEL, this.panel]] as const) {
      const plate = perforatedArc(inner, outer, part.start, part.sweep, y, 0.03, { pitch: depth * 0.72, radius: depth * 0.24 });
      into.add(mesh(plate, this.m.stringer));
      // Section faces, a hair proud of the plate ends.
      for (const [phi, out] of [[part.start, -1], [part.start + part.sweep, 1]] as const) {
        const face = new BoxGeometry(0.004, 0.032, depth - 0.02).translate(out * 0.0005, y + 0.015, inner + depth / 2).rotateY(phi);
        into.add(mesh(face, this.m.cutFace));
      }
    }
    this.arc(ring(inner - 0.02, inner, y - 0.05, y + 0.08), this.m.machined);
  }

  /** Cable or pipe cover running up the hull, with straps. */
  raceway(phi: number, bottom: number, top: number, width = 0.34, height = 0.15): void {
    const stations = [bottom, top].map((y) => ({ polygon: cover(width, height), map: onHull(phi, RADIUS, y) }));
    this.at(phi, loft(stations), this.m.stringer, "outside");
    for (let y = Math.ceil(bottom / RING_HEIGHT) * RING_HEIGHT + 0.45; y < top - 0.1; y += RING_HEIGHT) {
      const strap = [y, y + 0.07].map((at) => ({ polygon: cover(width + 0.09, height + 0.018), map: onHull(phi, RADIUS, at) }));
      this.at(phi, loft(strap), this.m.steel, "outside");
    }
  }

  /**
   * Swirl-breaking vanes standing on the aft dome of rim `floor`, from radius `from` to `to`. `upper` runs
   * back from the outer edge to the pipe. The hoop ties their tops together at its second point.
   */
  vanes(floor: number, from: number, to: number, upper: readonly [P2, P2, ...P2[]]): void {
    const foot = Array.from({ length: 9 }, (_, i): P2 => {
      const r = from + ((to - from) * i) / 8;
      return [r, domePoint(floor, -1, 0, r, -0.02).y];
    });
    const outline: P2[] = [...foot, ...upper];
    for (let i = 0; i < 12; i++) {
      const phi = ((i + 0.5) / 12) * TAU;
      const plate = loft([-0.012, 0.012].map((x) => ({ polygon: outline, map: (a: number, b: number) => new Vector3(x, b, a) })));
      this.inside.add(mesh(plate.rotateY(phi), this.m.machined));
    }
    const [hoop, top] = upper[1];
    this.inside.add(mesh(revolve(ring(hoop - 0.05, hoop + 0.01, top, top + 0.05), { segments: 64 }), this.m.stringer));
  }

  /** Upright line inside the section, with brackets back to the hull. */
  line(phi: number, r: number, bottom: number, top: number, radius: number, material: Material, brackets = true): void {
    this.inside.add(pipe([polar(phi, r, bottom), polar(phi, r, (bottom + top) / 2), polar(phi, r, top)], radius, material, 2, 18));
    for (const y of [bottom, top]) this.collar(phi, r, y, radius);
    if (!brackets) return;
    for (let y = Math.ceil(bottom / RING_HEIGHT) * RING_HEIGHT + 0.6; y < top; y += RING_HEIGHT * 2) {
      this.collar(phi, r, y, radius);
      this.inside.add(mesh(bar(phi, INNER_RADIUS - 0.002, y - 0.03, y + 0.03, 0.05, -(INNER_RADIUS - r - radius)), this.m.stringer));
    }
  }

  collar(phi: number, r: number, y: number, radius: number): void {
    const g = revolve(ring(radius * 0.96, radius * 1.32, -0.035, 0.035), { segments: 24 });
    const p = polar(phi, r, y);
    this.inside.add(mesh(g.translate(p.x, p.y, p.z), this.m.machined));
  }

  /** Composite pressure bottle on two straps. */
  bottle(phi: number, r: number, y: number, length: number, radius: number): void {
    const { m } = this;
    const half = length / 2;
    const g = new Group();
    g.position.copy(polar(phi, r, y));
    g.rotation.y = phi;
    const body: P2[] = [
      ...domeContour(radius, -half + radius * 0.8, -radius * 0.8, 8).reverse(),
      ...domeContour(radius, half - radius * 0.8, radius * 0.8, 8),
    ];
    g.add(mesh(revolve(body, { segments: 28 }), m.blackGlaze));
    for (const at of [-half * 0.45, half * 0.45]) {
      g.add(mesh(revolve(ring(radius - 0.004, radius + 0.014, at - 0.04, at + 0.04), { segments: 28 }), m.machined));
      const gap = INNER_RADIUS - r - radius;
      if (gap > 0.05) g.add(mesh(new BoxGeometry(0.12, 0.08, gap), m.stringer, [0, at, radius + gap / 2 + 0.006]));
    }
    g.add(mesh(revolve(ring(0, 0.035, half - 0.01, half + 0.09), { segments: 14 }), m.machined));
    this.at(phi, g);
  }

  /** Call once, after the last part. */
  finish(): void {
    // One metal on the moving panel saves a draw call per section, and nobody sees it up close.
    this.panel.traverse((o) => {
      if (o instanceof Mesh && o.material === this.m.machined) o.material = this.m.stringer;
    });
    const parts = { inside: baked(this.inside), panel: baked(this.panel), domeCut: baked(this.domeCut) };
    const outside = baked(this.outside);
    this.group.add(outside, parts.inside, parts.panel, parts.domeCut);
    this.baked = parts;
    for (const tree of [outside, ...Object.values(parts)]) {
      for (const child of tree.children) if (child instanceof Mesh && child.material === this.m.cutFace) this.faces.push(child);
    }
    for (const child of [...parts.panel.children, ...parts.domeCut.children]) {
      if (!(child instanceof Mesh)) continue;
      const own: Material = child.material.clone();
      child.material = own;
      this.fading.push(own);
    }
  }

  /** `enclosed` says that the neighbouring sections close off the view of the interior. */
  update(f: SimFrame, enclosed: boolean): void {
    this.group.position.y = sectionLift(this.id, f.explode, f.stageSep);
    this.interior.visible = f.cut > 0.5 || f.explode > 0.4;
    if (!this.baked) return;
    const { inside, panel, domeCut } = this.baked;
    const closed = f.cut < 0.985;
    // The panel faces -z. It slides out while it fades, and holds its distance when exploded.
    panel.position.z = -(PANEL_TRAVEL.exploded * f.explode + PANEL_TRAVEL.cutaway * f.cut);
    panel.visible = closed;
    this.leeward.position.z = panel.position.z;
    this.leeward.visible = closed;
    inside.visible = !enclosed || f.cut > 0 || f.explode > 0;
    domeCut.visible = closed && inside.visible;
    for (const face of this.faces) face.visible = f.cut > 0 || f.explode > 0;
    const transparent = f.cut > 0.01;
    for (const material of this.fading) {
      if (material.transparent !== transparent) {
        material.transparent = transparent;
        material.needsUpdate = true;
      }
      material.opacity = 1 - f.cut;
    }
  }
}

/** Point on the skin of a dome built by `Section.dome`, `lift` metres off its convex side. */
export function domePoint(rim: number, direction: 1 | -1, phi: number, r: number, lift = 0): Vector3 {
  const y = rim + direction * (DOME_HEIGHT * Math.sqrt(1 - (r / DOME_RADIUS) ** 2) + lift);
  return polar(phi, r, y);
}
