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

const world = new Vector3();
const facing = new Vector3();
/** Moves smaller than this stay undrawn, pixels. */
const STILL = 0.15;
/** Seconds a leader line takes to appear or leave, like the CSS transition of its label. */
const FADE = 0.14;

const isShown = (o: Object3D): boolean => {
  for (let n: Object3D | null = o; n; n = n.parent) if (!n.visible) return false;
  return true;
};

const isFacing = (camera: Camera, point: Vector3, normal: Vector3): boolean =>
  facing.setFromMatrixPosition(camera.matrixWorld).sub(point).normalize().dot(normal) > 0.12;

interface Callout {
  anchor: LabelAnchor;
  element: HTMLDivElement;
  side: -1 | 1 | 0;
  x: number;
  y: number;
  width: number;
  height: number;
  shown: boolean;
  /** Where the label should sit, clear of the others. */
  row: number;
  /** Current label position, eased, so re-sorting never teleports. */
  at: number | null;
  /** Leader line as drawn: the end at the label, its height, then the anchor. */
  line: [end: number, y: number, x: number, anchorY: number];
  /** Left edge of the label as written to the page. */
  left: number;
  /** 0 to 1, opacity of the leader line. */
  ink: number;
}

/**
 * 3D callouts with leader lines, stacked in two margins so they never cover each other.
 * The lines are drawn on a canvas, because moving an SVG shape lays the page out again on every frame.
 */
export class LabelLayer {
  private readonly root = document.createElement("div");
  private readonly canvas = document.createElement("canvas");
  private readonly ink = this.canvas.getContext("2d");
  private callouts: Callout[] = [];
  private source: readonly LabelAnchor[] | null = null;
  private text: Messages["labels"] | null = null;
  /** Viewport width the labels were measured at. The type shrinks on a phone. */
  private measured = 0;
  private lastMiddle = NaN;
  private stale = false;
  private repaint = false;
  private colours = { line: "", dot: "" };

  constructor(container: HTMLElement) {
    this.root.className = "callouts";
    this.root.setAttribute("aria-hidden", "true");
    this.root.append(this.canvas);
    container.append(this.root);
    // The names are wider or narrower once the real typeface arrives.
    void document.fonts.ready.then(() => (this.stale = true));
  }

  show(labels: readonly LabelAnchor[] | null, text: Messages["labels"]): void {
    if (labels === this.source && text === this.text) return;
    if (labels !== this.source) this.rebuild(labels);
    this.text = text;
    for (const c of this.callouts) c.element.textContent = text[c.anchor.text];
    this.stale = true;
  }

  refreshColours(): void {
    const style = getComputedStyle(this.root);
    this.colours = { line: style.getPropertyValue("--ink"), dot: style.getPropertyValue("--signal") };
    this.repaint = true;
  }

  private rebuild(labels: readonly LabelAnchor[] | null): void {
    this.source = labels;
    for (const c of this.callouts) c.element.remove();
    this.root.classList.toggle("is-on", labels !== null);
    // A canvas without a size holds no memory.
    this.canvas.width = this.canvas.height = 0;
    this.lastMiddle = NaN;
    this.callouts = (labels ?? []).map((anchor) => {
      const element = document.createElement("div");
      element.className = "callout";
      element.style.opacity = "0";
      this.root.append(element);
      return { anchor, element, side: 0, x: 0, y: 0, width: 0, height: 20, shown: false, row: 0, at: null, line: [0, 0, 0, 0], left: NaN, ink: 0 };
    });
  }

  /** Returns whether a label is still on its way, so the caller keeps the clock running. */
  update(dt: number, camera: Camera, width: number, height: number, free: Rect): boolean {
    if (this.callouts.length === 0) return false;
    if (this.stale || this.measured !== width) {
      this.stale = false;
      this.measured = width;
      for (const c of this.callouts) {
        c.width = c.element.offsetWidth;
        c.height = c.element.offsetHeight || 20;
      }
    }
    const middle = (free.left + free.right) / 2;
    if (Number.isFinite(this.lastMiddle) && Math.abs(middle - this.lastMiddle) > 2) {
      for (const c of this.callouts) c.side = 0;
    }
    this.lastMiddle = middle;
    const inView = this.callouts.filter((c) => {
      let on = isShown(c.anchor.object);
      if (on) {
        world.copy(c.anchor.local).applyMatrix4(c.anchor.object.matrixWorld);
        if (c.anchor.normal) on = isFacing(camera, world, c.anchor.normal);
        world.project(camera);
        c.x = ((world.x + 1) / 2) * width;
        c.y = ((1 - world.y) / 2) * height;
      }
      on &&= world.z < 1 && c.x > free.left && c.x < free.right && c.y > free.top - 10 && c.y < free.bottom + 10;
      if (!on) c.at = null;
      return on;
    });
    // Hysteresis: a label changes margin only after its anchor clearly crosses the middle.
    for (const c of inView) {
      if (c.side === 0) c.side = c.x < middle ? -1 : 1;
      else if (c.side === -1 && c.x > middle + 40) c.side = 1;
      else if (c.side === 1 && c.x < middle - 40) c.side = -1;
    }
    // A phone has no margin to spare, so its columns hug the edges.
    const freeW = free.right - free.left;
    const freeH = free.bottom - free.top;
    const narrow = freeW < 520;
    const maxHeight = Math.max(19, ...this.callouts.map((c) => c.height));
    const pitch = maxHeight + 4;
    const capacity = Math.max(1, Math.floor(Math.max(0, freeH - 24) / pitch) + 1);
    const lefts = inView.filter((c) => c.side === -1);
    const rights = inView.filter((c) => c.side === 1);
    const oppositeCollide = lefts.some((a) => rights.some((b) => a.width + b.width + 4 > freeW));
    const rows =
      oppositeCollide || freeW < 260
        ? [...inView]
            .sort((a, b) => a.y - b.y)
            .slice(0, freeW < 260 ? Math.min(capacity, 6) : capacity)
        : ([-1, 1] as const).flatMap((side) =>
            inView
              .filter((c) => c.side === side)
              .sort((a, b) => a.y - b.y)
              .slice(0, capacity),
          );
    for (const c of this.callouts) {
      const shown = rows.includes(c);
      if (shown === c.shown) continue;
      c.shown = shown;
      c.element.style.opacity = shown ? "1" : "0";
    }
    rows.sort((a, b) => a.y - b.y);
    // Two long names on opposite sides also need a row each when they cannot share the width.
    const collide = (a: Callout, b: Callout) => a.side === b.side || a.width + b.width + 4 > freeW;
    rows.forEach((c, i) => {
      const room = c.side === -1 ? c.x - free.left : free.right - c.x;
      const offset = narrow && room < c.width + 12 ? (c.y < (free.top + free.bottom) / 2 ? -32 : 32) : 0;
      c.row = Math.max(c.y + offset, free.top + 12, ...rows.slice(0, i).filter((o) => collide(o, c)).map((o) => o.row + pitch));
    });
    rows.reduceRight<Callout[]>((below, c) => {
      c.row = Math.min(c.row, free.bottom - 12, ...below.filter((o) => collide(o, c)).map((o) => o.row - pitch));
      return [...below, c];
    }, []);

    let travelling = false;
    let redraw = this.repaint;
    this.repaint = false;
    const ease = 1 - 0.75 ** Math.min(dt * 60, 10);
    for (const c of rows) {
      c.at = c.at === null || Math.abs(c.row - c.at) < STILL ? c.row : c.at + (c.row - c.at) * ease;
    }
    // Keep eased positions clear of newly-snapped or swapped neighbours on every frame.
    rows.forEach((c, i) => {
      c.at = Math.max(c.at!, free.top + 12, ...rows.slice(0, i).filter((o) => collide(o, c)).map((o) => o.at! + pitch));
    });
    rows.reduceRight<Callout[]>((below, c) => {
      c.at = Math.min(c.at!, free.bottom - 12, ...below.filter((o) => collide(o, c)).map((o) => o.at! - pitch));
      return [...below, c];
    }, []);
    for (const side of [-1, 1] as const) {
      const column = rows.filter((c) => c.side === side);
      if (column.length === 0) continue;
      const widest = Math.max(0, ...column.map((c) => c.width));
      const xs = column.map((c) => c.x);
      // Pull the column towards the model instead of pinning it to a distant screen edge.
      const shared =
        side === -1 ? Math.max(free.left + widest, Math.min(...xs) - 110) : Math.min(free.right - widest, Math.max(...xs) + 110);
      for (const c of column) {
        travelling ||= Math.abs(c.at! - c.row) >= STILL;
        // The end of the label that faces the model.
        const edge = narrow ? (side === -1 ? free.left + c.width : free.right - c.width) : shared;
        const left = side === -1 ? edge - c.width : edge;
        const [end, y, x, anchorY] = c.line;
        const moved = Math.max(Math.abs(edge - end), Math.abs(c.at! - y), Math.abs(c.x - x), Math.abs(c.y - anchorY), Math.abs(left - c.left));
        // NaN, for a label that was never placed, must count as a move.
        if (moved < STILL) continue;
        c.line = [edge, c.at!, c.x, c.y];
        c.left = left;
        c.element.style.transform = `translate(${left.toFixed(1)}px, ${(c.at! - c.height / 2).toFixed(1)}px)`;
        redraw = true;
      }
    }
    for (const c of this.callouts) {
      const goal = c.shown ? 1 : 0;
      if (c.ink === goal) continue;
      c.ink = goal ? Math.min(1, c.ink + dt / FADE) : Math.max(0, c.ink - dt / FADE);
      redraw = true;
      travelling ||= c.ink !== goal;
    }
    if (redraw || this.canvas.width === 0) this.draw(width, height);
    return travelling;
  }

  private draw(width: number, height: number): void {
    const { ink, canvas } = this;
    if (!ink) return;
    const scale = Math.min(devicePixelRatio, 2);
    const [w, h] = [Math.round(width * scale), Math.round(height * scale)];
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    ink.setTransform(scale, 0, 0, scale, 0, 0);
    ink.clearRect(0, 0, width, height);
    ink.strokeStyle = this.colours.line;
    ink.fillStyle = this.colours.dot;
    for (const { line: [end, y, x, anchorY], side, ink: amount } of this.callouts) {
      if (amount === 0) continue;
      const eased = amount * amount * (3 - 2 * amount);
      ink.globalAlpha = eased * 0.5;
      // Positive when the anchor lies on the model side of the label edge.
      const gap = (x - end) * -side;
      ink.beginPath();
      if (gap >= 18) {
        ink.moveTo(end - side * 4, y);
        ink.lineTo(end - side * 18, y);
        ink.lineTo(x, anchorY);
      } else if (gap >= 4) {
        ink.moveTo(end - side * 4, y);
        ink.lineTo(x, anchorY);
      } else {
        ink.moveTo(end, y);
        ink.lineTo(x, anchorY);
      }
      ink.stroke();
      ink.globalAlpha = eased;
      ink.fillRect(x - 2.5, anchorY - 2.5, 5, 5);
    }
  }
}

/** Numbered catalogue markers on the vehicle. */
export class HotspotLayer {
  private readonly root = document.createElement("div");
  private readonly spots: { anchor: VehicleAnchor; button: HTMLButtonElement; title: HTMLSpanElement; shown: boolean; x: number; y: number }[];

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
      return { anchor, button, title, shown: false, x: NaN, y: NaN };
    });
    container.append(this.root);
  }

  translate({ ui, parts }: Messages): void {
    for (const { anchor, button, title } of this.spots) {
      title.textContent = parts[anchor.part].title;
      button.setAttribute("aria-label", ui.openPlateTitled(partNumber(anchor.part), parts[anchor.part].title));
    }
  }

  update(on: boolean, camera: Camera, width: number, height: number, free: Rect, open = false): void {
    this.root.classList.toggle("is-on", on);
    if (!on) return;
    const taken: { x: number; y: number }[] = [];
    for (const s of this.spots) {
      let shown = isShown(s.anchor.object);
      if (shown) {
        const local = open && s.anchor.openLocal ? s.anchor.openLocal : s.anchor.local;
        world.copy(local).applyMatrix4(s.anchor.object.matrixWorld);
        shown = isFacing(camera, world, s.anchor.normal);
        world.project(camera);
        const x = ((world.x + 1) / 2) * width;
        const y = ((1 - world.y) / 2) * height;
        shown &&= world.z < 1 && x > free.left + 14 && x < free.right - 14 && y > free.top + 6 && y < free.bottom - 6;
        // Markers closer than a fingertip would steal each other's taps; the earlier plate wins.
        shown &&= !taken.some((o) => Math.hypot(o.x - x, o.y - y) < 27);
        if (shown) {
          taken.push({ x, y });
          if (!(Math.abs(x - s.x) < STILL && Math.abs(y - s.y) < STILL)) {
            s.x = x;
            s.y = y;
            s.button.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
          }
        }
      }
      if (shown !== s.shown) {
        s.shown = shown;
        s.button.classList.toggle("is-shown", shown);
      }
    }
  }
}
