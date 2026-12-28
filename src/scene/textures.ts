import { CanvasTexture, RepeatWrapping, SRGBColorSpace, NoColorSpace, type ColorSpace } from "three";
import { RADIUS, RING_HEIGHT, RING_WELD } from "../dimensions";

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

/** Smooth periodic noise from -1 to 1. `nx` by `ny` cells fill one repeat, so the result always tiles. */
function field(seed: number, nx: number, ny: number): (u: number, v: number) => number {
  const random = rng(seed);
  const values = Float32Array.from({ length: nx * ny }, () => random() * 2 - 1);
  const fade = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
  return (u, v) => {
    const x = (((u % 1) + 1) % 1) * nx;
    const y = (((v % 1) + 1) % 1) * ny;
    const [i, j] = [Math.floor(x), Math.floor(y)];
    const [fx, fy] = [fade(x - i), fade(y - j)];
    const at = (a: number, b: number) => values[(b % ny) * nx + (a % nx)] ?? 0;
    const low = at(i, j) + (at(i + 1, j) - at(i, j)) * fx;
    const high = at(i, j + 1) + (at(i + 1, j + 1) - at(i, j + 1)) * fx;
    return low + (high - low) * fy;
  };
}

/** Paint every pixel. `visit` gets the pixel centre in metres, y down the canvas, and returns 0 to 255. */
function pixels(
  w: number,
  h: number,
  period: readonly [number, number],
  space: ColorSpace,
  visit: (x: number, y: number) => readonly [number, number, number],
): CanvasTexture {
  return paint(w, h, period, space, (ctx) => {
    const image = ctx.createImageData(w, h);
    for (let j = 0, k = 0; j < h; j++) {
      for (let i = 0; i < w; i++, k += 4) {
        const [r, g, b] = visit(((i + 0.5) / w) * period[0], ((j + 0.5) / h) * period[1]);
        image.data[k] = r;
        image.data[k + 1] = g;
        image.data[k + 2] = b;
        image.data[k + 3] = 255;
      }
    }
    ctx.putImageData(image, 0, 0);
  });
}

/**
 * Tangent-space normal map from a relief in metres. Rolled sheet is out of true by a degree or so, which
 * is one or two steps of an 8-bit normal. The slopes are therefore stored `gain` times too steep, and the
 * material divides them back with `normalScale`.
 */
function relief(
  w: number,
  h: number,
  period: readonly [number, number],
  gain: number,
  height: (x: number, y: number) => number,
): CanvasTexture {
  const z = new Float32Array(w * h);
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) z[j * w + i] = height(((i + 0.5) / w) * period[0], ((j + 0.5) / h) * period[1]);
  }
  // three scales both tangents by the longer one, so the coarser axis of an oblong repeat needs a lift.
  const [du, dv] = [Math.max(1, period[0] / period[1]), Math.max(1, period[1] / period[0])];
  const across = (gain * du * w) / (2 * period[0]);
  const along = (gain * dv * h) / (2 * period[1]);
  const byte = (slope: number) => 127.5 + 127.5 * Math.max(-1, Math.min(1, slope));
  return paint(w, h, period, NoColorSpace, (ctx) => {
    const image = ctx.createImageData(w, h);
    for (let j = 0, k = 0; j < h; j++) {
      const up = ((j + h - 1) % h) * w;
      const down = ((j + 1) % h) * w;
      for (let i = 0; i < w; i++, k += 4) {
        const sx = (z[j * w + ((i + 1) % w)] ?? 0) - (z[j * w + ((i + w - 1) % w)] ?? 0);
        // The canvas runs down while v runs up.
        const sy = (z[up + i] ?? 0) - (z[down + i] ?? 0);
        image.data[k] = byte(-sx * across);
        image.data[k + 1] = byte(-sy * along);
        image.data[k + 2] = 255;
        image.data[k + 3] = 255;
      }
    }
    ctx.putImageData(image, 0, 0);
  });
}

const bell = (distance: number, width: number) => Math.exp(-((distance / width) ** 2));
const smooth = (from: number, to: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - from) / (to - from)));
  return t * t * (3 - 2 * t);
};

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
/** Internal stiffeners behind one repeat. Their stitch welds show as columns of dots. */
const STITCH_COLUMNS = 12;
export const STEEL_RELIEF = 12;

/**
 * Cold-rolled 304L as the photographs of Booster 23 show it: one even satin tone, hairline girth welds,
 * and the dotted stitch welds of the stiffeners. The closing weld of each ring is geometry, see `Section.barrel`.
 */
function steelMaps() {
  const random = rng(11);
  const courses = Array.from({ length: STEEL_RINGS }, () => random() - 0.5);
  const color = paint(2048, 2048, STEEL_PERIOD, SRGBColorSpace, (ctx, w, h) => {
    ctx.fillStyle = "#cbcac8";
    ctx.fillRect(0, 0, w, h);
    courses.forEach((tone, i) => {
      ctx.fillStyle = grey(tone > 0 ? 255 : 60, Math.abs(tone) * 0.055);
      ctx.fillRect(0, (i * h) / STEEL_RINGS, w, h / STEEL_RINGS);
    });
    clouds(ctx, w, h, 5, 5, 0.035);
    brushed(ctx, w, h, 9, 1500, 0.02, "x");
    for (let i = 0; i <= STEEL_RINGS; i++) {
      const y = (i * h) / STEEL_RINGS;
      // Heat tint: a breath of straw either side of the weld, gone within ten centimetres.
      const tint = ctx.createLinearGradient(0, y - 15, 0, y + 15);
      tint.addColorStop(0, "rgba(140,122,98,0)");
      tint.addColorStop(0.5, "rgba(140,122,98,0.17)");
      tint.addColorStop(1, "rgba(140,122,98,0)");
      ctx.fillStyle = tint;
      ctx.fillRect(0, y - 15, w, 30);
      ctx.fillStyle = "rgba(74,68,62,0.42)";
      ctx.fillRect(0, y - 1, w, 2);
    }
    ctx.fillStyle = "rgba(70,64,58,0.34)";
    for (let c = 0; c < STITCH_COLUMNS; c++) {
      const x = ((c + 0.5) * w) / STITCH_COLUMNS;
      for (let y = 8; y < h; y += 16) {
        // Closer together where a stiffener crosses the ring weld.
        const toWeld = Math.abs(((y / (h / STEEL_RINGS)) % 1) - 0.5) * 2;
        for (const dx of toWeld > 0.72 ? [-22, -7, 7, 22] : [0]) ctx.fillRect(x + dx - 1.5, y, 3, 2);
      }
    }
  });
  const grain = field(21, 7, 9);
  const roughness = pixels(512, 512, STEEL_PERIOD, NoColorSpace, (x, y) => {
    const [u, v] = [x / STEEL_PERIOD[0], y / STEEL_PERIOD[1]];
    const course = courses[Math.floor(v * STEEL_RINGS)] ?? 0;
    const off = Math.abs(((v * STEEL_RINGS + 0.5) % 1) - 0.5) * RING_HEIGHT;
    const value = 255 * (0.325 + 0.03 * grain(u, v) + 0.035 * course + 0.2 * bell(off, 0.03));
    return [value, value, value];
  });
  // Oil-canning. Sheet is held at the ring welds and at the stiffeners and bulges a few millimetres between.
  const swell = field(31, 5, 13);
  const pocket = field(33, STITCH_COLUMNS * 2, 27);
  const normal = relief(1024, 1024, STEEL_PERIOD, STEEL_RELIEF, (x, y) => {
    const [u, v] = [x / STEEL_PERIOD[0], y / STEEL_PERIOD[1]];
    const inRing = (v * STEEL_RINGS) % 1;
    const held = Math.sqrt(Math.sin(Math.PI * inRing));
    const off = Math.abs(((v * STEEL_RINGS + 0.5) % 1) - 0.5) * RING_HEIGHT;
    return held * (0.0021 * swell(u, v) + 0.00055 * pocket(u, v)) - 0.0011 * bell(off, 0.05) + 0.0007 * bell(off, 0.014);
  });
  for (const map of [color, roughness, normal]) map.offset.y = -RING_WELD / STEEL_PERIOD[1];
  return { color, roughness, normal };
}

/* ---------- Ribbed sheet of the chines: one ring course high ---------- */

const SHEET_PERIOD = [2.2, RING_HEIGHT] as const;
const SHEET_RIBS = 13;
export const SHEET_RELIEF = 2.4;

/** Thin sheet pressed with ribs across the chine and lapped at every ring. The flats between them buckle. */
function sheetMaps() {
  const pitch = RING_HEIGHT / SHEET_RIBS;
  const buckle = field(91, 9, SHEET_RIBS * 2);
  const wave = field(93, 6, SHEET_RIBS);
  const lap = (y: number) => Math.min(y, RING_HEIGHT - y);
  const color = pixels(256, 1024, SHEET_PERIOD, SRGBColorSpace, (x, y) => {
    const [u, v] = [x / SHEET_PERIOD[0], y / SHEET_PERIOD[1]];
    const rib = Math.abs(((y / pitch) % 1) - 0.5) * pitch;
    const value = 212 + 5 * buckle(u, v) - 22 * bell(rib - 0.012, 0.006) - 105 * bell(lap(y), 0.012);
    return [value, value, value - 2];
  });
  const normal = relief(512, 1024, SHEET_PERIOD, SHEET_RELIEF, (x, y) => {
    const [u, v] = [x / SHEET_PERIOD[0], y / SHEET_PERIOD[1]];
    const at = (y + 0.004 * wave(u, v)) / pitch;
    const rib = Math.abs((((at % 1) + 1) % 1) - 0.5) * pitch;
    return 0.0045 * (1 - smooth(0.004, 0.026, rib)) + 0.003 * buckle(u, v) + 0.006 * smooth(0.004, 0.012, lap(y));
  });
  for (const map of [color, normal]) map.offset.y = -RING_WELD / SHEET_PERIOD[1];
  return { color, normal };
}

/* ---------- Hexagonal heat-shield tiles ---------- */

/** Flat-to-flat pitch of a flight tile. */
export const TILE_PITCH = 0.3;
const HEX_COLS = 12;
const HEX_ROWS = 14;
const TPS_PERIOD = [TILE_PITCH * HEX_COLS, TILE_PITCH * (Math.sqrt(3) / 2) * HEX_ROWS] as const;

export const TPS_RELIEF = 2;

/**
 * One tile per hexagon with a gap wide enough to expand into, a rounded edge, and its own slight tilt.
 * The tilt is what breaks up the reflection on the real shield; the coating itself is almost one black.
 */
function tpsMaps() {
  const [W, H] = [1536, 1552];
  const row = TPS_PERIOD[1] / HEX_ROWS;
  const random = rng(77);
  const tiles = Array.from({ length: HEX_COLS * HEX_ROWS }, () => ({
    tone: random(),
    tiltX: (random() - 0.5) * 0.034,
    tiltY: (random() - 0.5) * 0.034,
  }));
  const GAP = 0.0032;
  const EDGE = 0.014;
  /** Nearest tile, the offset from its centre and the distance to its edge. */
  const find = (x: number, y: number) => {
    let best = { dx: 0, dy: 0, edge: -1, tile: 0 };
    const near = Math.floor(y / row);
    for (const r of [near, near + 1]) {
      const shift = r % 2 === 0 ? 0 : 0.5;
      const c = Math.round(x / TILE_PITCH - shift);
      const dx = x - (c + shift) * TILE_PITCH;
      const dy = y - r * row;
      const slope = (Math.abs(dy) * Math.sqrt(3)) / 2 + Math.abs(dx) / 2;
      const edge = TILE_PITCH / 2 - Math.max(Math.abs(dx), slope);
      if (edge > best.edge) best = { dx, dy, edge, tile: (r % HEX_ROWS) * HEX_COLS + ((c + HEX_COLS) % HEX_COLS) };
    }
    return best;
  };
  const stain = field(41, 7, 7);
  const color = pixels(W, H, TPS_PERIOD, SRGBColorSpace, (x, y) => {
    const { edge, tile } = find(x, y);
    const tone = tiles[tile]?.tone ?? 0.5;
    const face = 36 + tone * 13 + (tone > 0.97 ? 9 : 0) + 3 * stain(x / TPS_PERIOD[0], y / TPS_PERIOD[1]);
    const v = 6 + (face - 6) * smooth(GAP * 0.6, GAP + 0.005, edge);
    return [v, v, v + 1];
  });
  const roughness = pixels(512, 518, TPS_PERIOD, NoColorSpace, (x, y) => {
    const { edge, tile } = find(x, y);
    const face = 0.48 + 0.1 * (tiles[tile]?.tone ?? 0.5);
    const v = 255 * (1 + (face - 1) * smooth(0, GAP + 0.006, edge));
    return [v, v, v];
  });
  const normal = relief(W, H, TPS_PERIOD, TPS_RELIEF, (x, y) => {
    const { dx, dy, edge, tile } = find(x, y);
    const { tiltX, tiltY } = tiles[tile] ?? { tiltX: 0, tiltY: 0 };
    const shoulder = Math.min(1, Math.max(0, (edge - GAP) / EDGE));
    const top = 0.009 * Math.sqrt(1 - (1 - shoulder) ** 2);
    return edge < GAP ? 0 : top + (dx * tiltX + dy * tiltY) * shoulder;
  });
  return { color, roughness, normal };
}

/* ---------- Engine metals and insulation ---------- */

export const CHANNEL_RELIEF = 1;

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
      g.addColorStop(0.28, "rgba(110,56,30,0.3)");
      g.addColorStop(0.5, "rgba(236,176,132,0.18)");
      g.addColorStop(0.8, "rgba(170,96,58,0.1)");
      g.addColorStop(1, "rgba(58,26,12,0.85)");
      ctx.fillStyle = g;
      ctx.fillRect(i * p, 0, p, h);
    }
    clouds(ctx, w, h, 51, 4, 0.2);
  });
  const pitch = period[0] / RIBS;
  const normal = relief(512, 32, period, CHANNEL_RELIEF, (x) => {
    const across = (x / pitch) % 1;
    return 0.0024 * smooth(0.12, 0.3, across) * (1 - smooth(0.82, 0.98, across));
  });
  return { color, normal };
}

export const CAST_RELIEF = 5;

function castMaps() {
  const period = [0.5, 0.5] as const;
  const roughness = paint(512, 512, period, NoColorSpace, (ctx, w, h) => {
    ctx.fillStyle = grey(140);
    ctx.fillRect(0, 0, w, h);
    clouds(ctx, w, h, 61, 12, 0.25);
  });
  // The skin of a printed or cast part: a tenth of a millimetre at the scale of a fingertip.
  const [coarse, fine] = [field(63, 34, 34), field(65, 90, 90)];
  const normal = relief(512, 512, period, CAST_RELIEF, (x, y) => {
    const [u, v] = [x / period[0], y / period[1]];
    return 0.00016 * coarse(u, v) + 0.00006 * fine(u, v);
  });
  return { roughness, normal };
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
  return { color, roughness };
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
    sheet: sheetMaps(),
    tps: tpsMaps(),
    channels: channelMaps(),
    cast: castMaps(),
    brushed: brushedMaps(),
    fibre: fibreMaps(),
  };
}
export type Textures = ReturnType<typeof createTextures>;
