import { Vector3, type Camera, type Object3D } from "three";
import type { Messages } from "../i18n";
import { partNumber } from "../partsCatalog";
import type { LabelAnchor, PartId, VehicleAnchor } from "../types";

export interface Rect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

const SVG = "http://www.w3.org/2000/svg";
const world = new Vector3();
const facing = new Vector3();

const isShown = (o: Object3D): boolean => {
  for (let n: Object3D | null = o; n; n = n.parent) if (!n.visible) return false;
  return true;
};

const isFacing = (camera: Camera, point: Vector3, normal: Vector3): boolean =>
  facing.setFromMatrixPosition(camera.matrixWorld).sub(point).normalize().dot(normal) > 0.12;

interface Callout {
  anchor: LabelAnchor;
  element: HTMLDivElement;
  line: SVGPolylineElement;
  dot: SVGRectElement;
  side: -1 | 1 | 0;
  x: number;
  y: number;
  width: number;
  /** Where the label should sit, clear of the others. */
  row: number;
  /** Current label position, eased, so re-sorting never teleports. */
  at: number | null;
}

/** 3D callouts with leader lines, stacked in two margins so they never cover each other. */
export class LabelLayer {
  private readonly root = document.createElement("div");
  private readonly svg = document.createElementNS(SVG, "svg");
  private callouts: Callout[] = [];
  private source: readonly LabelAnchor[] | null = null;
  private text: Messages["labels"] | null = null;

  constructor(container: HTMLElement) {
    this.root.className = "callouts";
    this.root.setAttribute("aria-hidden", "true");
    this.root.append(this.svg);
    container.append(this.root);
  }

  show(labels: readonly LabelAnchor[] | null, text: Messages["labels"]): void {
    if (labels === this.source && text === this.text) return;
    if (labels !== this.source) this.rebuild(labels);
    this.text = text;
    for (const c of this.callouts) c.element.textContent = text[c.anchor.text];
  }

  private rebuild(labels: readonly LabelAnchor[] | null): void {
    this.source = labels;
    this.svg.replaceChildren();
    for (const c of this.callouts) c.element.remove();
    this.root.classList.toggle("is-on", labels !== null);
    this.callouts = (labels ?? []).map((anchor) => {
      const element = document.createElement("div");
      element.className = "callout";
      const line = document.createElementNS(SVG, "polyline");
      const dot = document.createElementNS(SVG, "rect");
      dot.setAttribute("width", "5");
      dot.setAttribute("height", "5");
      this.svg.append(line, dot);
      this.root.append(element);
      return { anchor, element, line, dot, side: 0, x: 0, y: 0, width: 0, row: 0, at: null };
    });
  }

  update(camera: Camera, width: number, height: number, free: Rect): void {
    if (this.callouts.length === 0) return;
    const middle = (free.left + free.right) / 2;
    const shown = this.callouts.filter((c) => {
      let on = isShown(c.anchor.object);
      if (on) {
        world.copy(c.anchor.local).applyMatrix4(c.anchor.object.matrixWorld);
        if (c.anchor.normal) on = isFacing(camera, world, c.anchor.normal);
        world.project(camera);
        c.x = ((world.x + 1) / 2) * width;
        c.y = ((1 - world.y) / 2) * height;
      }
      const inView =
        on && world.z < 1 && c.x > free.left && c.x < free.right && c.y > free.top - 10 && c.y < free.bottom + 10;
      c.element.style.opacity = c.line.style.opacity = c.dot.style.opacity = inView ? "1" : "0";
      if (!inView) c.at = null;
      return inView;
    });
    // Hysteresis: a label changes margin only after its anchor clearly crosses the middle.
    for (const c of shown) {
      if (c.side === 0) c.side = c.x < middle ? -1 : 1;
      else if (c.side === -1 && c.x > middle + 40) c.side = 1;
      else if (c.side === 1 && c.x < middle - 40) c.side = -1;
    }
    // A phone has no margin to spare, so its columns hug the edges.
    const narrow = free.right - free.left < 520;
    const pitch = narrow ? 22 : 26;
    const capacity = Math.max(1, Math.floor((free.bottom - free.top) / pitch));
    const rows = ([-1, 1] as const).flatMap((side) => {
      const column = shown.filter((c) => c.side === side).sort((a, b) => a.y - b.y);
      column.slice(capacity).forEach((c) => {
        c.element.style.opacity = c.line.style.opacity = c.dot.style.opacity = "0";
      });
      return column.slice(0, capacity);
    });
    rows.sort((a, b) => a.y - b.y);
    for (const c of rows) c.width = c.element.offsetWidth;
    // Two long names on opposite sides of a phone also need a row each.
    const collide = (a: Callout, b: Callout) => a.side === b.side || (narrow && a.width + b.width + 4 > free.right - free.left);
    rows.forEach((c, i) => {
      const room = c.side === -1 ? c.x - free.left : free.right - c.x;
      const offset = narrow && room < c.width + 12 ? (c.y < (free.top + free.bottom) / 2 ? -32 : 32) : 0;
      c.row = Math.max(c.y + offset, free.top + 12, ...rows.slice(0, i).filter((o) => collide(o, c)).map((o) => o.row + pitch));
    });
    rows.reduceRight<Callout[]>((below, c) => {
      c.row = Math.min(c.row, free.bottom - 12, ...below.filter((o) => collide(o, c)).map((o) => o.row - pitch));
      return [...below, c];
    }, []);

    for (const side of [-1, 1] as const) {
      const column = rows.filter((c) => c.side === side);
      const widest = Math.max(0, ...column.map((c) => c.width));
      const xs = column.map((c) => c.x);
      // Pull the column towards the model instead of pinning it to a distant screen edge.
      const shared =
        side === -1 ? Math.max(free.left + widest, Math.min(...xs) - 90) : Math.min(free.right - widest, Math.max(...xs) + 90);
      for (const c of column) {
        c.at = c.at === null ? c.row : c.at + (c.row - c.at) * 0.25;
        // The end of the label that faces the model.
        const edge = narrow ? (side === -1 ? free.left + c.width : free.right - c.width) : shared;
        const x = side === -1 ? edge - c.width : edge;
        c.element.style.transform = `translate(${x.toFixed(1)}px, ${(c.at - 11).toFixed(1)}px)`;
        const elbow = side === -1 ? edge + 18 : edge - 18;
        const from = side === -1 ? edge + 4 : edge - 4;
        c.line.setAttribute("points", `${from},${c.at} ${elbow},${c.at} ${c.x},${c.y}`);
        c.dot.setAttribute("x", (c.x - 2.5).toFixed(1));
        c.dot.setAttribute("y", (c.y - 2.5).toFixed(1));
      }
    }
  }
}

/** Numbered catalogue markers on the vehicle. */
export class HotspotLayer {
  private readonly root = document.createElement("div");
  private readonly spots: { anchor: VehicleAnchor; button: HTMLButtonElement; title: HTMLSpanElement; shown: boolean }[];

  constructor(container: HTMLElement, anchors: readonly VehicleAnchor[], open: (id: PartId) => void) {
    this.root.className = "hotspots";
    this.spots = anchors.map((anchor) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "hotspot";
      const n = document.createElement("span");
      n.className = "hotspot-number";
      n.textContent = partNumber(anchor.part);
      const title = document.createElement("span");
      title.className = "hotspot-title";
      button.append(n, title);
      button.addEventListener("click", () => open(anchor.part));
      this.root.append(button);
      return { anchor, button, title, shown: false };
    });
    container.append(this.root);
  }

  translate({ ui, parts }: Messages): void {
    for (const { anchor, button, title } of this.spots) {
      title.textContent = parts[anchor.part].title;
      button.setAttribute("aria-label", ui.openPlateTitled(partNumber(anchor.part), parts[anchor.part].title));
    }
  }

  update(on: boolean, camera: Camera, width: number, height: number, free: Rect): void {
    this.root.classList.toggle("is-on", on);
    if (!on) return;
    const taken: { x: number; y: number }[] = [];
    for (const s of this.spots) {
      let shown = isShown(s.anchor.object);
      if (shown) {
        world.copy(s.anchor.local).applyMatrix4(s.anchor.object.matrixWorld);
        shown = isFacing(camera, world, s.anchor.normal);
        world.project(camera);
        const x = ((world.x + 1) / 2) * width;
        const y = ((1 - world.y) / 2) * height;
        shown &&= world.z < 1 && x > free.left + 14 && x < free.right - 14 && y > free.top + 6 && y < free.bottom - 6;
        // Markers closer than a fingertip would steal each other's taps; the earlier plate wins.
        shown &&= !taken.some((o) => Math.hypot(o.x - x, o.y - y) < 27);
        if (shown) {
          taken.push({ x, y });
          s.button.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
        }
      }
      if (shown !== s.shown) {
        s.shown = shown;
        s.button.classList.toggle("is-shown", shown);
      }
    }
  }
}
