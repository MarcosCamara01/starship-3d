import { CanvasTexture, RepeatWrapping, SRGBColorSpace, NoColorSpace, type ColorSpace } from "three";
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

function paint(w: number, h: number, period: readonly [number, number], space: ColorSpace, draw: Draw): CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("2D canvas is unavailable, so material textures cannot be drawn");
  draw(ctx, w, h);
  const tex = new CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = RepeatWrapping;
  tex.repeat.set(1 / period[0], 1 / period[1]);
  tex.colorSpace = space;
  tex.anisotropy = 16;
  return tex;
}

/** Wrapped Sobel in metres. Canvas rows run opposite to texture v. */
function normalFromHeight(height: CanvasTexture<HTMLCanvasElement>, depth: number) {
  const canvas = height.image;
  const { width: w, height: h } = canvas;
  const ctx = canvas.getContext("2d")!;
  const image = ctx.getImageData(0, 0, w, h);
  const pixels = image.data;
  const z = new Uint8Array(w * h);
  for (let i = 0; i < z.length; i++) z[i] = pixels[4 * i];
  const sx = depth * w * height.repeat.x / (8 * 255);
  const sy = depth * h * height.repeat.y / (8 * 255);
  for (let y = 0; y < h; y++) {
    const top = ((y + h - 1) % h) * w;
    const mid = y * w;
    const bottom = ((y + 1) % h) * w;
    for (let x = 0; x < w; x++) {
      const l = x ? x - 1 : w - 1;
      const r = x + 1 === w ? 0 : x + 1;
      const a = z[top + l], b = z[top + r], c = z[bottom + l], d = z[bottom + r];
      const nx = sx * (a + c - b - d + 2 * (z[mid + l] - z[mid + r]));
      const ny = sy * (c + d - a - b + 2 * (z[bottom + x] - z[top + x]));
      const scale = 127.5 / Math.sqrt(1 + nx * nx + ny * ny);
      const i = 4 * (mid + x);
      pixels[i] = 127.5 + nx * scale;
      pixels[i + 1] = 127.5 + ny * scale;
      pixels[i + 2] = 127.5 + scale;
    }
  }
  ctx.putImageData(image, 0, 0);
  return height;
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
    const values = Uint8Array.from({ length: nx * ny }, () => random() * 255);
    const noise = sctx.createImageData(small.width, small.height);
    for (let y = 0; y < small.height; y++) {
      for (let x = 0; x < small.width; x++) {
        const v = values[((y - pad + ny) % ny) * nx + ((x - pad + nx) % nx)];
        const i = 4 * (y * small.width + x);
        noise.data[i] = noise.data[i + 1] = noise.data[i + 2] = v;
        noise.data[i + 3] = 255;
      }
    }
    sctx.putImageData(noise, 0, 0);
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
      tint.addColorStop(0.3, "rgba(88,109,153,0.24)");
      tint.addColorStop(0.45, "rgba(171,122,63,0.38)");
      tint.addColorStop(0.55, "rgba(171,122,63,0.38)");
      tint.addColorStop(0.7, "rgba(88,109,153,0.24)");
      tint.addColorStop(1, "rgba(120,130,150,0)");
      for (const y of c.y === 0 ? [0, h] : [0]) {
        ctx.save();
        ctx.translate(0, y);
        ctx.fillStyle = tint;
        ctx.fillRect(0, c.y - 26, w, 52);
        ctx.fillStyle = "rgba(74,73,71,0.42)";
        ctx.fillRect(0, c.y - 2, w, 4);
        ctx.restore();
      }
      ctx.fillStyle = "rgba(108,116,151,0.22)";
      ctx.fillRect(c.seamX - 9, c.y, 18, c.height);
      ctx.fillStyle = "rgba(171,122,63,0.35)";
      ctx.fillRect(c.seamX - 4, c.y, 8, c.height);
      ctx.fillStyle = "rgba(60,58,56,0.4)";
      ctx.fillRect(c.seamX - 1.5, c.y, 3, c.height);
    }
    clouds(ctx, w, h, 5, 6, 0.05);
    brushed(ctx, w, h, 9, 2600, 0.05, "x");
  });
  const roughness = paint(1024, 1024, STEEL_PERIOD, NoColorSpace, (ctx, w, h) => {
    ctx.fillStyle = grey(116);
    ctx.fillRect(0, 0, w, h);
    for (const c of steelCourses(h, w, 11)) {
      ctx.fillStyle = grey(c.tone > 0.5 ? 150 : 40, 0.02 + Math.abs(c.tone - 0.5) * 0.2);
      ctx.fillRect(0, c.y, w, c.height);
      ctx.fillStyle = grey(190, 0.6);
      ctx.fillRect(0, c.y - 5, w, 10);
      if (c.y === 0) ctx.fillRect(0, h - 5, w, 5);
      ctx.fillRect(c.seamX - 3, c.y, 6, c.height);
    }
    clouds(ctx, w, h, 21, 8, 0.23);
    brushed(ctx, w, h, 23, 1800, 0.12, "x");
  });
  // Oil-canning between welds is what makes real Starship reflections ripple.
  const bump = paint(1024, 1024, STEEL_PERIOD, NoColorSpace, (ctx, w, h) => {
    ctx.fillStyle = grey(128);
    ctx.fillRect(0, 0, w, h);
    clouds(ctx, w, h, 31, 7, 0.53);
    brushed(ctx, w, h, 32, 1500, 0.018, "x");
    for (const c of steelCourses(h, w, 11)) {
      for (const y of c.y === 0 ? [0, h] : [c.y]) {
        ctx.fillStyle = grey(208, 0.78);
        ctx.fillRect(0, y - 1.5, w, 3);
      }
      ctx.fillStyle = grey(200, 0.7);
      ctx.fillRect(c.seamX - 2, c.y, 4, c.height);
    }
  });
  return { color, roughness, normal: normalFromHeight(bump, 0.048) };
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
    ctx.fillStyle = "#0b0b0c";
    ctx.fillRect(0, 0, w, h);
    hexGrid(w, h, (x, y, side, i) => {
      const t = toneOf(i);
      const v = 28 + t * 13 + (t > 0.98 ? 12 : 0);
      ctx.fillStyle = `rgb(${v},${v},${v + 1.5})`;
      hexPath(ctx, x, y, side * 0.955);
      ctx.fill();
    });
    clouds(ctx, w, h, 41, 7, 0.18);
  });
  const roughness = paint(768, 776, TPS_PERIOD, NoColorSpace, (ctx, w, h) => {
    ctx.fillStyle = "rgb(68,250,0)";
    ctx.fillRect(0, 0, w, h);
    hexGrid(w, h, (x, y, side, i) => {
      ctx.fillStyle = `rgb(255,${129 + toneOf(i) * 57},0)`;
      hexPath(ctx, x, y, side * 0.956);
      ctx.fill();
    });
  });
  const bump = paint(768, 776, TPS_PERIOD, NoColorSpace, (ctx, w, h) => {
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, w, h);
    hexGrid(w, h, (x, y, side, i) => {
      for (const [k, v] of [[0.965, 90], [0.945, 160], [0.92, 205 + toneOf(i) * 40]] as const) {
        ctx.fillStyle = grey(v);
        hexPath(ctx, x, y, side * k);
        ctx.fill();
      }
    });
  });
  return { color, roughness, normal: normalFromHeight(bump, 0.0065) };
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
  const bump = paint(512, 64, period, NoColorSpace, (ctx, w, h) => {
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
  });
  const roughness = paint(256, 64, period, NoColorSpace, (ctx, w, h) => {
    ctx.fillStyle = grey(156);
    ctx.fillRect(0, 0, w, h);
    brushed(ctx, w, h, 53, 620, 0.22, "y");
  });
  return { color, roughness, normal: normalFromHeight(bump, 0.0016) };
}

function castMaps() {
  const period = [0.5, 0.5] as const;
  const roughness = paint(512, 512, period, NoColorSpace, (ctx, w, h) => {
    ctx.fillStyle = grey(140);
    ctx.fillRect(0, 0, w, h);
    clouds(ctx, w, h, 61, 12, 0.25);
  });
  const bump = paint(512, 512, period, NoColorSpace, (ctx, w, h) => {
    ctx.fillStyle = grey(128);
    ctx.fillRect(0, 0, w, h);
    clouds(ctx, w, h, 63, 60, 0.5);
  });
  return { roughness, normal: normalFromHeight(bump, 0.0011) };
}

function brushedMaps() {
  const period = [0.6, 0.6] as const;
  const color = paint(512, 512, period, SRGBColorSpace, (ctx, w, h) => {
    ctx.fillStyle = grey(236);
    ctx.fillRect(0, 0, w, h);
    brushed(ctx, w, h, 71, 2600, 0.12, "x");
  });
  const roughness = paint(512, 512, period, NoColorSpace, (ctx, w, h) => {
    ctx.fillStyle = grey(128);
    ctx.fillRect(0, 0, w, h);
    brushed(ctx, w, h, 73, 4200, 0.35, "x");
  });
  const grain = paint(512, 512, period, NoColorSpace, (ctx, w, h) => {
    ctx.fillStyle = grey(128);
    ctx.fillRect(0, 0, w, h);
    brushed(ctx, w, h, 75, 3400, 0.32, "x");
  });
  return { color, roughness, normal: normalFromHeight(grain, 0.00052) };
}

function fibreMaps() {
  const period = [0.25, 0.25] as const;
  const bump = paint(512, 512, period, NoColorSpace, (ctx, w, h) => {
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
  });
  return { bump };
}

export function createTextures() {
  return {
    steel: steelMaps(),
    tps: tpsMaps(),
    channels: channelMaps(),
    cast: castMaps(),
    brushed: brushedMaps(),
    fibre: fibreMaps(),
  };
}
export type Textures = ReturnType<typeof createTextures>;
