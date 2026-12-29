import {
  DataTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  NoColorSpace,
  RedFormat,
  RepeatWrapping,
  RGFormat,
  SRGBColorSpace,
  Texture,
  type ColorSpace,
} from "three";
import { RADIUS, RING_HEIGHT } from "../dimensions";

/**
 * Procedural PBR maps. Every geometry in the archive carries UVs in METRES (see kit.ts), so each
 * texture states the physical size of one repeat and lands at true scale on any part.
 */

type Rng = () => number;
function rng(seed: number): Rng {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Draw = (ctx: CanvasRenderingContext2D, w: number, h: number) => void;
type Period = readonly [number, number];

/** Largest side of a map. A phone shows a 9 m barrel in 780 device pixels, so half the detail never reaches the glass. */
let limit = Infinity;

function drawn(w: number, h: number, draw: Draw): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("2D canvas is unavailable, so material textures cannot be drawn");
  draw(ctx, w, h);
  if (Math.max(w, h) <= limit) return canvas;
  return drawn(Math.min(w, limit), Math.min(h, limit), (small, sw, sh) => {
    small.imageSmoothingQuality = "high";
    small.drawImage(canvas, 0, 0, sw, sh);
  });
}

/** Paints when three first reads the image, to upload it. A map that is not in view at boot is left to the warm-up. */
function laid<T extends Texture>(tex: T, period: Period, image: () => unknown): T {
  let painted: unknown;
  Object.defineProperty(tex.source, "data", { get: () => (painted ??= image()) });
  tex.wrapS = tex.wrapT = RepeatWrapping;
  tex.repeat.set(1 / period[0], 1 / period[1]);
  tex.anisotropy = 16;
  tex.needsUpdate = true;
  return tex;
}

function paint(w: number, h: number, period: Period, space: ColorSpace, draw: Draw): Texture {
  const tex = laid(new Texture(), period, () => drawn(w, h, draw));
  tex.colorSpace = space;
  return tex;
}

/**
 * Grey maps without the three channels a canvas repeats. Three reads bump from red and roughness from green,
 * so a relief alone takes one byte per texel and a finish with roughness takes two.
 */
function mask(w: number, h: number, period: Period, relief: Draw | null, roughness: Draw | null): DataTexture {
  const channels = roughness ? [relief, roughness] : [relief];
  const image = () => {
    const layers = channels.map((draw) => draw && drawn(w, h, draw));
    const { width, height } = layers.find((layer) => layer)!;
    const data = new Uint8Array(width * height * layers.length);
    layers.forEach((layer, channel) => {
      if (!layer) return;
      const texels = new Uint32Array(layer.getContext("2d")!.getImageData(0, 0, width, height).data.buffer);
      for (let i = 0, to = channel; i < texels.length; i++, to += layers.length) data[to] = texels[i]! & 255;
    });
    return { data, width, height };
  };
  const tex = laid(new DataTexture(null, w, h, roughness ? RGFormat : RedFormat), period, image);
  tex.magFilter = LinearFilter;
  tex.minFilter = LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.flipY = true;
  tex.unpackAlignment = 1;
  return tex;
}

/** Tileable value noise, several octaves, drawn by scaling small random canvases with wrap padding. */
function clouds(ctx: CanvasRenderingContext2D, w: number, h: number, seed: number, cells: number, alpha: number) {
  const random = rng(seed);
  for (let octave = 0; octave < 3; octave++) {
    const nx = cells * 2 ** octave;
    const ny = Math.max(2, Math.round((nx * h) / w));
    const pad = 2;
    const small = document.createElement("canvas");
    small.width = nx + pad * 2;
    small.height = ny + pad * 2;
    const sctx = small.getContext("2d");
    if (!sctx) return;
    const values = Array.from({ length: nx * ny }, () => Math.floor(random() * 255));
    for (let y = 0; y < small.height; y++) {
      for (let x = 0; x < small.width; x++) {
        const v = values[((y - pad + ny) % ny) * nx + ((x - pad + nx) % nx)] ?? 128;
        sctx.fillStyle = `rgb(${v},${v},${v})`;
        sctx.fillRect(x, y, 1, 1);
      }
    }
    ctx.save();
    ctx.globalAlpha = alpha / (octave + 1);
    ctx.globalCompositeOperation = "overlay";
    ctx.imageSmoothingQuality = "high";
    const cw = w / nx;
    const ch = h / ny;
    ctx.drawImage(small, -pad * cw, -pad * ch, small.width * cw, small.height * ch);
    ctx.restore();
  }
}

/** Fine directional scratches. Vertical wrap is hidden by the low alpha. */
function brushed(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  seed: number,
  count: number,
  alpha: number,
  axis: "x" | "y",
) {
  const random = rng(seed);
  for (let i = 0; i < count; i++) {
    const v = random() > 0.5 ? 255 : 0;
    ctx.fillStyle = `rgba(${v},${v},${v},${alpha * random()})`;
    const length = (0.1 + random() * 0.6) * (axis === "x" ? w : h);
    const x = random() * w;
    const y = random() * h;
    if (axis === "x") {
      ctx.fillRect(x, y, length, 1);
      ctx.fillRect(x - w, y, length, 1);
    } else {
      ctx.fillRect(x, y, 1, length);
      ctx.fillRect(x, y - h, 1, length);
    }
  }
}

const grey = (v: number, a = 1) => `rgba(${v},${v},${v},${a})`;

/* ---------- 304L barrel: eight ring courses high, a quarter of the circumference wide ---------- */

const STEEL_RINGS = 8;
const STEEL_PERIOD = [(2 * Math.PI * RADIUS) / 4, RING_HEIGHT * STEEL_RINGS] as const;

/** Each course is one coil of strip with a single vertical closing weld. */
function steelCourses(h: number, w: number, seed: number) {
  const random = rng(seed);
  return Array.from({ length: STEEL_RINGS }, (_, i) => ({
    y: (i * h) / STEEL_RINGS,
    height: h / STEEL_RINGS,
    tone: random(),
    seamX: (0.12 + random() * 0.76) * w,
  }));
}

function steelMaps() {
  const [W, H] = [2048, 2048];
  const color = paint(W, H, STEEL_PERIOD, SRGBColorSpace, (ctx, w, h) => {
    ctx.fillStyle = "#c6c5c2";
    ctx.fillRect(0, 0, w, h);
    for (const c of steelCourses(h, w, 11)) {
      ctx.fillStyle = grey(c.tone > 0.5 ? 255 : 70, 0.03 + Math.abs(c.tone - 0.5) * 0.1);
      ctx.fillRect(0, c.y, w, c.height);
      // Heat tint either side of the girth weld: straw, then a faint blue.
      const tint = ctx.createLinearGradient(0, c.y - 26, 0, c.y + 26);
      tint.addColorStop(0, "rgba(120,130,150,0)");
      tint.addColorStop(0.3, "rgba(112,120,140,0.16)");
      tint.addColorStop(0.45, "rgba(150,122,84,0.30)");
      tint.addColorStop(0.55, "rgba(150,122,84,0.30)");
      tint.addColorStop(0.7, "rgba(112,120,140,0.16)");
      tint.addColorStop(1, "rgba(120,130,150,0)");
      for (const y of [0, h]) {
        ctx.save();
        ctx.translate(0, c.y === 0 ? y : 0);
        ctx.fillStyle = tint;
        ctx.fillRect(0, c.y - 26, w, 52);
        ctx.fillStyle = "rgba(60,58,56,0.55)";
        ctx.fillRect(0, c.y - 2, w, 4);
        ctx.restore();
      }
      ctx.fillStyle = "rgba(120,104,84,0.18)";
      ctx.fillRect(c.seamX - 9, c.y, 18, c.height);
      ctx.fillStyle = "rgba(60,58,56,0.4)";
      ctx.fillRect(c.seamX - 1.5, c.y, 3, c.height);
    }
    clouds(ctx, w, h, 5, 6, 0.05);
    brushed(ctx, w, h, 9, 2600, 0.05, "x");
  });
  const roughness: Draw = (ctx, w, h) => {
    ctx.fillStyle = grey(92);
    ctx.fillRect(0, 0, w, h);
    for (const c of steelCourses(h, w, 11)) {
      ctx.fillStyle = grey(c.tone > 0.5 ? 150 : 40, 0.02 + Math.abs(c.tone - 0.5) * 0.2);
      ctx.fillRect(0, c.y, w, c.height);
      ctx.fillStyle = grey(190, 0.6);
      ctx.fillRect(0, c.y - 5, w, 10);
      if (c.y === 0) ctx.fillRect(0, h - 5, w, 5);
      ctx.fillRect(c.seamX - 3, c.y, 6, c.height);
    }
    clouds(ctx, w, h, 21, 8, 0.14);
    brushed(ctx, w, h, 23, 1800, 0.12, "x");
  };
  // Oil-canning between welds is what makes real Starship reflections ripple.
  const bump: Draw = (ctx, w, h) => {
    ctx.fillStyle = grey(128);
    ctx.fillRect(0, 0, w, h);
    clouds(ctx, w, h, 31, 5, 0.1);
    for (const c of steelCourses(h, w, 11)) {
      for (const y of c.y === 0 ? [0, h] : [c.y]) {
        ctx.fillStyle = grey(215, 0.85);
        ctx.fillRect(0, y - 3, w, 6);
      }
      ctx.fillStyle = grey(200, 0.7);
      ctx.fillRect(c.seamX - 2, c.y, 4, c.height);
    }
  };
  return { color, surface: mask(1024, 1024, STEEL_PERIOD, bump, roughness) };
}

/* ---------- Corrugated cladding of the booster chines: one ring course high ---------- */

const CHINE_RIBS = 10;
const CHINE_PERIOD = [1.2, RING_HEIGHT] as const;
/** Share of a course taken by the flat, stitch-welded joint between two panels. */
const CHINE_SEAM = 0.045;

function chineMaps() {
  const inSeam = (t: number) => t < CHINE_SEAM / 2 || t > 1 - CHINE_SEAM / 2;
  const color = paint(512, 1024, CHINE_PERIOD, SRGBColorSpace, (ctx, w, h) => {
    ctx.fillStyle = "#c6c5c2";
    ctx.fillRect(0, 0, w, h);
    const rib = h / CHINE_RIBS;
    for (let i = 0; i < CHINE_RIBS; i++) {
      const g = ctx.createLinearGradient(0, i * rib, 0, (i + 1) * rib);
      g.addColorStop(0, "rgba(52,50,48,0.24)");
      g.addColorStop(0.16, "rgba(52,50,48,0)");
      g.addColorStop(0.84, "rgba(52,50,48,0)");
      g.addColorStop(1, "rgba(52,50,48,0.24)");
      ctx.fillStyle = g;
      ctx.fillRect(0, i * rib, w, rib);
    }
    const seam = (h * CHINE_SEAM) / 2;
    for (const y of [0, h]) {
      ctx.fillStyle = "#d2d1ce";
      ctx.fillRect(0, y - seam, w, seam * 2);
      ctx.fillStyle = "rgba(60,58,56,0.5)";
      for (let x = 0; x < w; x += w / 24) ctx.fillRect(x, y - 5, w / 60, 10);
    }
    clouds(ctx, w, h, 91, 5, 0.06);
    brushed(ctx, w, h, 93, 700, 0.05, "x");
  });
  // A normal map keeps the ribs at any distance: far away it averages out instead of sparkling.
  const normal = paint(8, 1024, CHINE_PERIOD, NoColorSpace, (ctx, w, h) => {
    for (let y = 0; y < h; y++) {
      const t = (y + 0.5) / h;
      const slope = inSeam(t) ? 0 : 0.24 * Math.sin(t * CHINE_RIBS * Math.PI * 2);
      const l = Math.hypot(1, slope);
      const channel = (v: number) => Math.round((v / l) * 127.5 + 127.5);
      ctx.fillStyle = `rgb(128,${channel(slope)},${channel(1)})`;
      ctx.fillRect(0, y, w, 1);
    }
  });
  return { color, normal };
}

/* ---------- Blast dome over the methane tank, drawn in plan ---------- */

/** Side of the square the dome plan covers. The dome is laid flat onto it, axis in the middle. */
export const DOME_PLAN = 9.2;

function blastDomeMaps() {
  const petals = 6;
  const color = paint(2048, 2048, [DOME_PLAN, DOME_PLAN], SRGBColorSpace, (ctx, w, h) => {
    const m = w / DOME_PLAN;
    ctx.fillStyle = "#bfc0be";
    ctx.fillRect(0, 0, w, h);
    clouds(ctx, w, h, 95, 7, 0.12);
    ctx.translate(w / 2, h / 2);
    const turn = (Math.PI * 2) / petals;
    /** Outline of one petal doubler, as on B24: narrow at the crown, broad near the rim. */
    const drop = (grow: number) => {
      ctx.beginPath();
      ctx.moveTo(0, (1.0 - grow) * m);
      ctx.bezierCurveTo((0.68 + grow) * m, 1.48 * m, (1.42 + grow) * m, 2.25 * m, (1.52 + grow) * m, 2.98 * m);
      ctx.bezierCurveTo((1.44 + grow) * m, (3.72 + grow) * m, (-1.44 - grow) * m, (3.72 + grow) * m, (-1.52 - grow) * m, 2.98 * m);
      ctx.bezierCurveTo((-1.42 - grow) * m, 2.25 * m, (-0.68 - grow) * m, 1.48 * m, 0, (1.0 - grow) * m);
      ctx.closePath();
    };
    const slot = (x: number, y: number, angle: number, len = 0.08, wide = 0.03) => {
      ctx.save();
      ctx.translate(x * m, y * m);
      ctx.rotate(angle);
      ctx.fillRect((-len / 2) * m, (-wide / 2) * m, len * m, wide * m);
      ctx.restore();
    };
    const plug = (x: number, y: number, r: number) => {
      ctx.beginPath();
      ctx.arc(x * m, y * m, r * m, 0, Math.PI * 2);
      ctx.fillStyle = "#3b3c3f";
      ctx.fill();
      ctx.strokeStyle = "rgba(222,223,220,0.75)";
      ctx.lineWidth = 0.022 * m;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(x * m, y * m, r * 0.58 * m, 0, Math.PI * 2);
      ctx.fillStyle = "#262729";
      ctx.fill();
    };
    for (let i = 0; i < petals; i++) {
      ctx.save();
      ctx.rotate(i * turn);
      // Weld between two doublers.
      ctx.save();
      ctx.rotate(turn / 2);
      ctx.fillStyle = "rgba(62,58,54,0.68)";
      ctx.fillRect(-0.015 * m, 0.96 * m, 0.03 * m, 3.45 * m);
      ctx.fillStyle = "rgba(44,40,38,0.88)";
      for (let r = 1.12; r < 3.74; r += 0.13) for (const x of [-0.11, 0.11]) slot(x, r, Math.PI / 2);
      plug(0, 3.92, 0.145);
      ctx.restore();
      drop(0);
      ctx.fillStyle = "rgba(216,217,214,0.48)";
      ctx.fill();
      ctx.strokeStyle = "rgba(56,52,48,0.8)";
      ctx.lineWidth = 0.024 * m;
      ctx.stroke();
      ctx.strokeStyle = "rgba(46,42,40,0.84)";
      ctx.lineWidth = 0.056 * m;
      ctx.setLineDash([0.036 * m, 0.058 * m]);
      drop(-0.075);
      ctx.stroke();
      ctx.setLineDash([]);
      drop(-0.155);
      ctx.save();
      ctx.clip();
      ctx.fillStyle = "rgba(44,40,38,0.88)";
      for (let r = 1.24; r < 3.56; r += 0.16) {
        const count = Math.max(3, Math.round((r * turn * 0.95) / 0.135));
        for (let k = -Math.ceil(count / 2); k <= Math.ceil(count / 2); k++) {
          const a = (k / Math.max(1, count)) * turn * 0.92;
          slot(Math.sin(a) * r, Math.cos(a) * r, -a);
        }
      }
      ctx.restore();
      plug(0, 4.02, 0.095);
      ctx.restore();
    }
    // Crown.
    ctx.beginPath();
    ctx.arc(0, 0, 0.96 * m, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(214,215,212,0.42)";
    ctx.fill();
    ctx.fillStyle = "rgba(44,40,38,0.88)";
    for (const r of [0.18, 0.32, 0.46, 0.6, 0.74, 0.87]) {
      const count = Math.round((Math.PI * 2 * r) / 0.115);
      for (let i = 0; i < count; i++) {
        const a = (i / count) * Math.PI * 2;
        slot(Math.sin(a) * r, Math.cos(a) * r, Math.PI / 2 - a, 0.072, 0.028);
      }
    }
    ctx.strokeStyle = "rgba(56,52,48,0.78)";
    ctx.lineWidth = 0.024 * m;
    for (const r of [0.96, 3.76]) {
      ctx.beginPath();
      ctx.arc(0, 0, r * m, 0, Math.PI * 2);
      ctx.stroke();
    }
  });
  return { color };
}

/* ---------- Hexagonal heat-shield tiles ---------- */

/** Flat-to-flat pitch of a flight tile. */
export const TILE_PITCH = 0.3;
const HEX_COLS = 12;
const HEX_ROWS = 14;
const TPS_PERIOD = [TILE_PITCH * HEX_COLS, TILE_PITCH * (Math.sqrt(3) / 2) * HEX_ROWS] as const;

function hexGrid(w: number, h: number, visit: (x: number, y: number, side: number, index: number) => void) {
  const pitch = w / HEX_COLS;
  const row = h / HEX_ROWS;
  const side = pitch / Math.sqrt(3);
  for (let r = -1; r <= HEX_ROWS; r++) {
    for (let c = -1; c <= HEX_COLS; c++) {
      const x = (c + (Math.abs(r) % 2 === 1 ? 0.5 : 0)) * pitch;
      const wrapped = ((r + HEX_ROWS) % HEX_ROWS) * HEX_COLS + ((c + HEX_COLS) % HEX_COLS);
      visit(x, r * row, side, wrapped);
    }
  }
}

function hexPath(ctx: CanvasRenderingContext2D, x: number, y: number, r: number) {
  ctx.beginPath();
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI) / 3 + Math.PI / 6;
    ctx.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
  }
  ctx.closePath();
}

function tpsMaps() {
  const [W, H] = [1536, 1552];
  const random = rng(77);
  const tones = Array.from({ length: HEX_COLS * HEX_ROWS }, () => random());
  const toneOf = (i: number) => tones[i] ?? 0.5;
  const color = paint(W, H, TPS_PERIOD, SRGBColorSpace, (ctx, w, h) => {
    // Black, wide gaps: the thermal overlay finds the joints by their darkness, also from far away.
    ctx.fillStyle = "#020202";
    ctx.fillRect(0, 0, w, h);
    hexGrid(w, h, (x, y, side, i) => {
      const t = toneOf(i);
      const v = 36 + t * 18 + (t > 0.95 ? 14 : 0);
      ctx.fillStyle = `rgb(${v},${v},${v + 1.5})`;
      hexPath(ctx, x, y, side * 0.93);
      ctx.fill();
      ctx.strokeStyle = grey(110, 0.16);
      ctx.lineWidth = 1.5;
      hexPath(ctx, x, y, side * 0.905);
      ctx.stroke();
    });
    clouds(ctx, w, h, 41, 7, 0.18);
  });
  const roughness = mask(768, 776, TPS_PERIOD, null, (ctx, w, h) => {
    ctx.fillStyle = grey(250);
    ctx.fillRect(0, 0, w, h);
    hexGrid(w, h, (x, y, side, i) => {
      ctx.fillStyle = grey(148 + toneOf(i) * 41);
      hexPath(ctx, x, y, side * 0.95);
      ctx.fill();
    });
  });
  const bump = mask(W, H, TPS_PERIOD, (ctx, w, h) => {
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, w, h);
    hexGrid(w, h, (x, y, side, i) => {
      for (const [k, v] of [[0.965, 90], [0.945, 160], [0.92, 205 + toneOf(i) * 40]] as const) {
        ctx.fillStyle = grey(v);
        hexPath(ctx, x, y, side * k);
        ctx.fill();
      }
    });
  }, null);
  return { color, roughness, bump };
}

/* ---------- Engine metals and insulation ---------- */

/** Milled coolant channels: ribs run along v, one rib every 12 mm. */
function channelMaps() {
  const period = [0.096, 0.4] as const;
  const RIBS = 8;
  const color = paint(512, 512, period, SRGBColorSpace, (ctx, w, h) => {
    ctx.fillStyle = "#c07a4c";
    ctx.fillRect(0, 0, w, h);
    const p = w / RIBS;
    for (let i = 0; i < RIBS; i++) {
      const g = ctx.createLinearGradient(i * p, 0, (i + 1) * p, 0);
      g.addColorStop(0, "rgba(58,26,12,0.85)");
      g.addColorStop(0.28, "rgba(110,56,30,0.35)");
      g.addColorStop(0.5, "rgba(255,206,164,0.35)");
      g.addColorStop(0.8, "rgba(170,96,58,0.1)");
      g.addColorStop(1, "rgba(58,26,12,0.85)");
      ctx.fillStyle = g;
      ctx.fillRect(i * p, 0, p, h);
    }
    clouds(ctx, w, h, 51, 4, 0.2);
  });
  const bump = mask(512, 64, period, (ctx, w, h) => {
    const p = w / RIBS;
    for (let i = 0; i < RIBS; i++) {
      const g = ctx.createLinearGradient(i * p, 0, (i + 1) * p, 0);
      g.addColorStop(0, "#000");
      g.addColorStop(0.24, "#111");
      g.addColorStop(0.38, "#fff");
      g.addColorStop(0.78, "#fff");
      g.addColorStop(1, "#000");
      ctx.fillStyle = g;
      ctx.fillRect(i * p, 0, p, h);
    }
  }, null);
  return { color, bump };
}

/** Brazed tubes of the vacuum bell extension, running from throat to exit. */
function bellRibMaps() {
  const period = [0.36, 1] as const;
  const TUBES = 12;
  const random = rng(97);
  const tones = Array.from({ length: TUBES }, () => random());
  const color = paint(512, 16, period, SRGBColorSpace, (ctx, w, h) => {
    const p = w / TUBES;
    tones.forEach((tone, i) => {
      const v = 214 + tone * 34;
      const g = ctx.createLinearGradient(i * p, 0, (i + 1) * p, 0);
      g.addColorStop(0, grey(v * 0.62));
      g.addColorStop(0.3, grey(v));
      g.addColorStop(0.7, grey(v));
      g.addColorStop(1, grey(v * 0.62));
      ctx.fillStyle = g;
      ctx.fillRect(i * p, 0, p + 1, h);
    });
  });
  return { color };
}

function castMaps() {
  const period = [0.5, 0.5] as const;
  const roughness: Draw = (ctx, w, h) => {
    ctx.fillStyle = grey(140);
    ctx.fillRect(0, 0, w, h);
    clouds(ctx, w, h, 61, 12, 0.25);
  };
  const bump: Draw = (ctx, w, h) => {
    ctx.fillStyle = grey(128);
    ctx.fillRect(0, 0, w, h);
    clouds(ctx, w, h, 63, 60, 0.5);
  };
  return { surface: mask(512, 512, period, bump, roughness) };
}

function brushedMaps() {
  const period = [0.6, 0.6] as const;
  const color = paint(512, 512, period, SRGBColorSpace, (ctx, w, h) => {
    ctx.fillStyle = grey(236);
    ctx.fillRect(0, 0, w, h);
    brushed(ctx, w, h, 71, 2600, 0.12, "x");
  });
  const roughness = mask(512, 512, period, null, (ctx, w, h) => {
    ctx.fillStyle = grey(128);
    ctx.fillRect(0, 0, w, h);
    brushed(ctx, w, h, 73, 4200, 0.35, "x");
  });
  return { color, roughness };
}

function fibreMaps() {
  const period = [0.25, 0.25] as const;
  const bump = mask(512, 512, period, (ctx, w, h) => {
    ctx.fillStyle = grey(120);
    ctx.fillRect(0, 0, w, h);
    const random = rng(81);
    ctx.lineWidth = 1;
    for (let i = 0; i < 5200; i++) {
      const x = random() * w;
      const y = random() * h;
      const a = random() * Math.PI * 2;
      const l = 6 + random() * 22;
      ctx.strokeStyle = grey(random() > 0.5 ? 235 : 30, 0.35);
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l);
      ctx.stroke();
    }
  }, null);
  return { bump };
}

/** `largest` caps the side of every map, in texels. */
export function createTextures(largest = Infinity) {
  limit = largest;
  return {
    steel: steelMaps(),
    chine: chineMaps(),
    blastDome: blastDomeMaps(),
    bellRibs: bellRibMaps(),
    tps: tpsMaps(),
    channels: channelMaps(),
    cast: castMaps(),
    brushed: brushedMaps(),
    fibre: fibreMaps(),
  };
}
export type Textures = ReturnType<typeof createTextures>;
