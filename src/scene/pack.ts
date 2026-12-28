import { BufferAttribute, BufferGeometry, Matrix3, Matrix4, type TypedArray } from "three";

/** Colour and surface of a finish, as four bytes each. */
export interface Finish {
  colour: readonly [number, number, number, number];
  surface: readonly [number, number, number, number];
}

/** A run of a geometry's triangles and where it goes. */
export interface Piece {
  geometry: BufferGeometry;
  start?: number;
  count?: number;
  matrix?: Matrix4;
  finish?: Finish;
}

const POSITION = 0;
const UV = 3;
const FINISH = 5;
const NORMAL = 7;
/** Words per vertex: position 3, uv 2, finish 2, normal 2. */
const STRIDE = 9;
const UNIT = 32767;
const IDENTITY = new Matrix4();
const turn = new Matrix3();

/** 0 to 1 as one byte. */
export const byte = (v: number) => Math.round(Math.min(1, Math.max(0, v)) * 255);
const word = ([a, b, c, d]: readonly [number, number, number, number]) => (a | (b << 8) | (c << 16) | (d << 24)) >>> 0;

/**
 * Joins pieces into one indexed geometry and keeps each distinct vertex once. Nothing visible is lost:
 * two vertices are one only when every value that reaches the GPU is the same.
 */
export function pack(pieces: readonly Piece[], { uv: withUv = true } = {}): BufferGeometry {
  let indices = 0;
  let room = 0;
  for (const { geometry, count } of pieces) {
    const points = geometry.getAttribute("position").count;
    const own = count ?? geometry.index?.count ?? points;
    indices += own;
    room += Math.min(own, points);
  }
  const words = new Uint32Array(room * STRIDE);
  const floats = new Float32Array(words.buffer);
  const shorts = new Int16Array(words.buffer);
  const index = new Uint32Array(indices);
  const slots = 2 ** Math.ceil(Math.log2(Math.max(8, room * 2)));
  const table = new Int32Array(slots);
  let vertices = 0;
  let written = 0;

  for (const { geometry, start = 0, count, matrix = IDENTITY, finish } of pieces) {
    // Straight from the arrays: this runs for every vertex of the vehicle at boot.
    const { array: position, count: points } = geometry.getAttribute("position");
    const { array: normal, itemSize: normalSize } = geometry.getAttribute("normal");
    const uv = withUv ? geometry.getAttribute("uv")?.array : undefined;
    const order = geometry.index?.array;
    const end = start + (count ?? order?.length ?? points);
    const moved = new Int32Array(points).fill(-1);
    const m = matrix.elements;
    const n = turn.getNormalMatrix(matrix).elements;
    const colour = finish ? word(finish.colour) : 0;
    const surface = finish ? word(finish.surface) : 0;

    for (let i = start; i < end; i++) {
      const from = order ? order[i]! : i;
      let to = moved[from]!;
      if (to < 0) {
        const at = vertices * STRIDE;
        const x = position[from * 3]!;
        const y = position[from * 3 + 1]!;
        const z = position[from * 3 + 2]!;
        // Adding zero turns -0 into 0, which would otherwise keep twins apart.
        floats[at + POSITION] = m[0]! * x + m[4]! * y + m[8]! * z + m[12]! + 0;
        floats[at + POSITION + 1] = m[1]! * x + m[5]! * y + m[9]! * z + m[13]! + 0;
        floats[at + POSITION + 2] = m[2]! * x + m[6]! * y + m[10]! * z + m[14]! + 0;
        floats[at + UV] = uv ? uv[from * 2]! + 0 : 0;
        floats[at + UV + 1] = uv ? uv[from * 2 + 1]! + 0 : 0;
        words[at + FINISH] = colour;
        words[at + FINISH + 1] = surface;
        const a = normal[from * normalSize]!;
        const b = normal[from * normalSize + 1]!;
        const c = normal[from * normalSize + 2]!;
        const nx = n[0]! * a + n[3]! * b + n[6]! * c;
        const ny = n[1]! * a + n[4]! * b + n[7]! * c;
        const nz = n[2]! * a + n[5]! * b + n[8]! * c;
        const scale = UNIT / (Math.sqrt(nx * nx + ny * ny + nz * nz) || 1);
        const half = (at + NORMAL) * 2;
        shorts[half] = Math.round(nx * scale);
        shorts[half + 1] = Math.round(ny * scale);
        shorts[half + 2] = Math.round(nz * scale);
        shorts[half + 3] = 0;

        let hash = 2166136261;
        for (let k = at; k < at + STRIDE; k++) hash = Math.imul(hash ^ words[k]!, 16777619) ^ (hash >>> 15);
        let slot = (hash ^ (hash >>> 13)) & (slots - 1);
        for (;;) {
          const known = table[slot]! - 1;
          if (known < 0) {
            table[slot] = vertices + 1;
            to = vertices++;
            break;
          }
          if (same(words, known * STRIDE, at)) {
            to = known;
            break;
          }
          slot = (slot + 1) & (slots - 1);
        }
        moved[from] = to;
      }
      index[written++] = to;
    }
  }

  const out = new BufferGeometry();
  const floatsAt = (from: number, size: number) => {
    const array = new Float32Array(vertices * size);
    for (let v = 0; v < vertices; v++) for (let k = 0; k < size; k++) array[v * size + k] = floats[v * STRIDE + from + k]!;
    return array;
  };
  out.setAttribute("position", new BufferAttribute(floatsAt(POSITION, 3), 3));
  const normals = new Int16Array(vertices * 4);
  for (let v = 0; v < vertices; v++) for (let k = 0; k < 3; k++) normals[v * 4 + k] = shorts[(v * STRIDE + NORMAL) * 2 + k]!;
  // Sixteen bits per axis turn a normal by 0.002 degrees at most. The fourth keeps the data aligned.
  out.setAttribute("normal", new BufferAttribute(normals, 4, true));
  if (withUv) out.setAttribute("uv", new BufferAttribute(floatsAt(UV, 2), 2));
  if (pieces.some((p) => p.finish)) {
    for (const [name, at] of [["color", FINISH], ["aSurface", FINISH + 1]] as const) {
      const array = new Uint32Array(vertices);
      for (let v = 0; v < vertices; v++) array[v] = words[v * STRIDE + at]!;
      out.setAttribute(name, new BufferAttribute(new Uint8Array(array.buffer), 4, true));
    }
  }
  out.setIndex(new BufferAttribute(vertices < 65535 ? Uint16Array.from(index) : index, 1));
  return out;
}

function same(words: Uint32Array, a: number, b: number): boolean {
  for (let k = 0; k < STRIDE; k++) if (words[a + k] !== words[b + k]) return false;
  return true;
}

const shelf = new Map<number, BufferGeometry[]>();
const arraysOf = (g: BufferGeometry): TypedArray[] => [...Object.values(g.attributes).map((a) => a.array), ...(g.index ? [g.index.array] : [])];
const equal = (a: TypedArray, b: TypedArray) => {
  if (a.length !== b.length || a.constructor !== b.constructor) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
};

/**
 * Returns the first geometry with exactly this content. Both Raptors carry the same powerheads and every
 * motor the same bearings, so one copy serves them all. Treat what comes back as read-only.
 */
export function shared(geometry: BufferGeometry): BufferGeometry {
  const arrays = arraysOf(geometry);
  let key = 17;
  for (const array of arrays) {
    const step = Math.max(1, array.length >> 8);
    key = Math.imul(key, 31) + array.length;
    for (let i = 0; i < array.length; i += step) key = (Math.imul(key, 31) + Math.round(array[i]! * 4096)) | 0;
  }
  const row = shelf.get(key) ?? [];
  const twin = row.find((other) => {
    const theirs = arraysOf(other);
    return theirs.length === arrays.length && theirs.every((array, i) => equal(array, arrays[i]!));
  });
  if (twin) return twin;
  shelf.set(key, [...row, geometry]);
  return geometry;
}
