import { Color, Group, Shape, ShapeGeometry, Vector2, Vector3, type BufferGeometry, type Material, type MeshStandardMaterial } from "three";
import type { Assembly } from "../../types";
import { baked, merge, mesh, polar, revolve, skipBounds, stage, TAU, type P2 } from "../kit";
import type { Materials } from "../materials";
import { Callouts } from "../mechanisms/callouts";
import { Removable } from "../mechanisms/section";
import { circle, clip, hexagon, lengthwise, loft, plate, prism, sectioned, type XZ } from "../mechanisms/solids";

const PITCH = 0.3;
const GAP = 0.005;
const ROW = (PITCH * Math.sqrt(3)) / 2;

/** Heights through the stack, metres. The hull's outer face is y = 0. */
const Y = {
  skin: -0.004,
  ablator: 0.005,
  tile: 0.0052,
  skirt: 0.017,
  pocket: 0.0168,
  body: 0.0424,
  top: 0.0432,
} as const;
const GLASS = 0.0006;

const PLATE = { x0: -0.86, x1: 1.12, z: 0.61 } as const;
const STUD_CIRCLE = 0.085;
const POCKET = 0.02;

/** Where each layer stops in the cutaway, stepping back along +x like a dig. */
const STEP = { glass: -0.2, silica: 0.2, ablator: 0.5, skin: 0.8 } as const;

interface Cell {
  x: number;
  z: number;
  tone: 0 | 1 | 2;
}

const CELLS: Cell[] = [5, 4, 5, 4].flatMap((count, row) =>
  Array.from({ length: count }, (_, i): Cell => ({
    x: (i - (count - 1) / 2) * PITCH,
    z: (row - 1.5) * ROW,
    tone: ([0, 2, 1, 1, 0, 1, 2, 0, 0, 1, 0, 2, 1, 2, 0, 1, 0, 1] as const)[(row * 5 + i) % 18] ?? 0,
  })),
);
/** Bare studs along the right edge, waiting for the next course. */
const OPEN_STUDS: XZ[] = [-1.5, 0.5].map((r) => [0.9, r * ROW]);

const studsAt = (x: number, z: number): XZ[] =>
  [0, 1, 2].map((i) => {
    const p = polar((i / 3) * TAU, STUD_CIRCLE);
    return [x + p.x, z + p.z];
  });
/** Section plane through the front course, on the line of two studs. */
const SLICE = STUD_CIRCLE * Math.cos(TAU / 3);

/** Temperature in degC against height, drawn as colour in every layer of the stack. */
function heated(source: MeshStandardMaterial, amount: { value: number }, offset = 0): MeshStandardMaterial {
  const copy = source.clone();
  copy.onBeforeCompile = (shader) => {
    shader.uniforms.uHeat = amount;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vLayer;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvLayer = position;");
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
         uniform float uHeat;
         varying vec3 vLayer;
         float celsius(float y) {
           float t = mix(60.0, 105.0, smoothstep(-0.08, 0.0, y));
           t = mix(t, 330.0, smoothstep(0.0, ${Y.tile}, y));
           t = mix(t, 1290.0, pow(clamp((y - ${Y.tile}) / ${Y.body - Y.tile}, 0.0, 1.0), 1.25));
           return mix(t, 1400.0, smoothstep(${Y.body - 0.002}, ${Y.top}, y));
         }
         vec3 glow(float c) {
           vec3 k = mix(vec3(0.20, 0.09, 0.07), vec3(0.55, 0.05, 0.03), smoothstep(250.0, 560.0, c));
           k = mix(k, vec3(0.90, 0.16, 0.02), smoothstep(520.0, 880.0, c));
           k = mix(k, vec3(1.0, 0.42, 0.06), smoothstep(840.0, 1150.0, c));
           return mix(k, vec3(1.0, 0.72, 0.34), smoothstep(1190.0, 1480.0, c));
         }`,
      )
      .replace(
        "#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>
         {
           float drift = sin(vLayer.x * 5.1 + 0.6) * sin(vLayer.z * 6.3) * 55.0;
           float c = celsius(vLayer.y) + (${offset.toFixed(1)} + drift) * smoothstep(${Y.tile}, ${Y.top}, vLayer.y);
           vec3 k = glow(c);
           float share = uHeat * smoothstep(180.0, 620.0, c);
           diffuseColor.rgb = mix(diffuseColor.rgb, k * 0.55, share);
           totalEmissiveRadiance += k * share * mix(0.12, 0.72, smoothstep(300.0, 1300.0, c));
         }`,
      );
  };
  return copy;
}

const onSlice = (z: number) => (a: XZ, b: XZ) => Math.abs(a[1] - z) < 1e-6 && Math.abs(b[1] - z) < 1e-6;

/** Glass over the top and down the sides, like a lid. A cut tile gets the band its section exposes. */
function glassShell(contour: readonly XZ[], slice?: { z: number; facing: 1 | -1 }): BufferGeometry {
  const lid = loft(
    contour,
    [
      [GLASS, Y.body + 0.0002],
      [GLASS, Y.skirt],
      [0, Y.skirt],
      [0, Y.top - 0.00045],
      [0.00045, Y.top],
    ],
    slice && { flush: onSlice(slice.z), open: true },
  );
  if (!slice) return lid;
  const xs = contour.filter((p) => Math.abs(p[1] - slice.z) < 1e-6).map((p) => p[0]);
  const [x0, x1] = [Math.min(...xs), Math.max(...xs)];
  const band: XZ[] = [
    [x0, Y.skirt],
    [x0, Y.top - 0.00045],
    [x0 + 0.00045, Y.top],
    [x1 - 0.00045, Y.top],
    [x1, Y.top - 0.00045],
    [x1, Y.skirt],
    [x1 - GLASS, Y.skirt],
    [x1 - GLASS, Y.body],
    [x0 + GLASS, Y.body],
    [x0 + GLASS, Y.skirt],
  ];
  const face = new ShapeGeometry(new Shape(band.map(([x, y]) => new Vector2(x, y))));
  if (slice.facing === -1) face.scale(1, 1, -1).setIndex([...(face.index?.array ?? [])].reverse()).computeVertexNormals();
  return merge([lid, face.translate(0, 0, slice.z)]);
}

/** Back or front part of a tile on the section plane, with the two stud pockets halved. */
function halved(cell: Cell, side: 1 | -1): { outline: XZ[]; notched: XZ[] } {
  const z = cell.z + SLICE;
  const outline = clip(hexagon(PITCH - GAP, cell.x, cell.z), 0, side, side * z);
  const notched = outline.flatMap((a, i): XZ[] => {
    const b = outline[(i + 1) % outline.length] ?? a;
    if (Math.abs(a[1] - z) > 1e-6 || Math.abs(b[1] - z) > 1e-6) return [a];
    const dir = Math.sign(b[0] - a[0]);
    const reach = STUD_CIRCLE * Math.sin(TAU / 3) * dir;
    const bite = [cell.x - reach, cell.x + reach].flatMap((cx) =>
      Array.from({ length: 13 }, (_, k): XZ => {
        const t = (k / 12) * Math.PI;
        return [cx - Math.cos(t) * POCKET * dir, z - Math.sin(t) * POCKET * side];
      }),
    );
    return [a, ...bite];
  });
  return { outline, notched };
}

function buildStud(m: Materials): Group {
  const g = new Group();
  const lathe = (p: P2[], material: Material) => g.add(mesh(revolve(p, { segments: 20 }), material));
  lathe([[0, 0.00012], [0.017, 0.00012], [0.0145, 0.0012], [0.007, 0.0018], [0.006, 0.0024], [0.006, 0.0108], [0.0098, 0.0114], [0.0098, 0.0126], [0.0055, 0.015], [0, 0.015]], m.stringer);
  return g;
}

/** Spring cup bonded into the tile. It snaps over the head of the stud. */
function buildClip(m: Materials): Group {
  const g = new Group();
  g.add(
    mesh(
      revolve(
        [[0.0112, 0.0098], [0.0128, 0.00928], [0.0188, 0.00928], [0.0188, 0.00992], [0.0142, 0.01008], [0.0142, 0.01568], [0.0128, 0.01568], [0.0128, 0.0114], [0.0112, 0.0108]],
        { segments: 20 },
      ),
      m.brass,
    ),
  );
  return g;
}

/** A flight-size patch of windward heat shield, laid flat. */
export function createTps(m: Materials): Assembly {
  const root = new Group();
  const { thermal } = m;
  const glass = (["#141416", "#1c1c1e", "#262628"] as const).map((colour, i) => {
    const tinted = heated(m.blackGlaze, thermal, (i - 1) * 60);
    tinted.color = new Color(colour);
    tinted.roughness = 0.54 + i * 0.055;
    tinted.normalMap = m.textures.cast.normal;
    tinted.normalScale.setScalar(0.18);
    return tinted;
  });
  const silica = heated(m.ceramic, thermal);
  silica.color = new Color("#d3d0ca");
  const backup = heated(m.ablator, thermal);
  backup.color = new Color("#695852");
  // Lying flat, polished plate would mirror the white ceiling.
  const hull = m.steel.clone();
  hull.color = new Color("#9d9d9d");

  const trees = {
    glass: new Group(),
    glassOff: new Group(),
    silica: new Group(),
    silicaOff: new Group(),
    clips: new Group(),
    clipsOff: new Group(),
    ablator: new Group(),
    ablatorOff: new Group(),
    skin: new Group(),
    skinOff: new Group(),
    frame: new Group(),
  };

  const addSilica = (into: Group, foot: readonly XZ[], outline: readonly XZ[], holes: readonly (readonly XZ[])[], z = Infinity) => {
    into.add(mesh(prism(foot, Y.tile, Y.pocket, { holes }), silica));
    into.add(mesh(loft(outline, [[GLASS + 0.0004, Y.pocket], [GLASS + 0.0004, Y.body]], { flush: onSlice(z) }), silica));
  };
  const addPart = (into: Group, make: (m: Materials) => Group, [x, z]: XZ) => {
    const o = make(m);
    o.position.set(x, 0, z);
    into.add(o);
  };

  const front = Math.max(...CELLS.map((c) => c.z));
  for (const cell of CELLS) {
    const coat = glass[cell.tone] ?? m.blackGlaze;
    const outline = hexagon(PITCH - GAP, cell.x, cell.z);
    const studs = studsAt(cell.x, cell.z);
    const pockets = studs.map(([x, z]) => circle(POCKET, 20, x, z));
    const sliced = cell.z === front && cell.x < STEP.silica;
    const bareGlass = cell.x > STEP.glass;
    const bareSilica = cell.x > STEP.silica;
    if (sliced) {
      for (const side of [1, -1] as const) {
        const half = halved(cell, side);
        const kept = side === 1;
        (kept && !bareGlass ? trees.glass : trees.glassOff).add(mesh(glassShell(half.outline, { z: cell.z + SLICE, facing: side }), coat));
        addSilica(kept ? trees.silica : trees.silicaOff, half.notched, half.outline, kept ? [] : pockets.slice(0, 1), cell.z + SLICE);
      }
    } else {
      (bareGlass ? trees.glassOff : trees.glass).add(mesh(glassShell(outline), coat));
      addSilica(bareSilica ? trees.silicaOff : trees.silica, outline, outline, pockets);
    }
    studs.forEach((s, i) => {
      addPart(bareSilica || (sliced && i === 0) ? trees.clipsOff : trees.clips, buildClip, s);
      addPart(cell.x > STEP.skin ? trees.skinOff : trees.skin, buildStud, s);
    });
    (cell.x > STEP.ablator ? trees.ablatorOff : trees.ablator).add(
      mesh(prism(hexagon(PITCH, cell.x, cell.z), 0, Y.ablator, { holes: pockets }), backup),
    );
  }
  for (const [x, z] of OPEN_STUDS) for (const s of studsAt(x, z)) addPart(trees.skinOff, buildStud, s);

  const sheet = (x0: number, x1: number) => {
    // Built between two ring welds of the hull texture, then centred.
    const g = plate([[x0, 0], [x1, 0]], -Y.skin, 0.3, 0.3 + PLATE.z * 2);
    const uv = g.getAttribute("uv");
    for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) + x0);
    return sectioned(g.translate(0, -0.3 - PLATE.z, 0).rotateX(-Math.PI / 2), hull, m.cutFace);
  };
  trees.skin.add(sheet(PLATE.x0, STEP.skin));
  trees.skinOff.add(sheet(STEP.skin, PLATE.x1));

  const hat: XZ[] = [[-0.056, 0], [-0.029, 0], [-0.018, -0.046], [0.018, -0.046], [0.029, 0], [0.056, 0]];
  for (const z of [-0.45, -0.15, 0.15, 0.45]) {
    const stringer = sectioned(plate(hat, 0.003, PLATE.x0, PLATE.x1), m.stringer, m.cutFace);
    lengthwise(stringer.geometry);
    stringer.position.set(0, Y.skin - 0.0006, z);
    trees.frame.add(stringer);
  }
  const channel: XZ[] = [[0.05, -0.061], [0, -0.061], [0, -0.15], [0.05, -0.15]];
  for (const x of [-0.52, 0.38]) {
    const frame = sectioned(plate(channel, 0.005, -PLATE.z, PLATE.z).rotateX(-Math.PI / 2), m.stringer, m.cutFace);
    frame.position.x = x;
    trees.frame.add(frame);
  }

  const layers = {
    glass: { group: baked(trees.glass), lift: 0.72 },
    silica: { group: baked(trees.silica), lift: 0.47 },
    clips: { group: baked(trees.clips), lift: 0.32 },
    ablator: { group: baked(trees.ablator), lift: 0.17 },
    skin: { group: baked(trees.skin), lift: 0 },
    frame: { group: baked(trees.frame), lift: -0.16 },
  };
  const up = (d: number) => new Vector3(0, d, 0);
  const taken = [
    { part: new Removable(trees.glassOff, up(0.3)), into: layers.glass },
    { part: new Removable(trees.silicaOff, up(0.24)), into: layers.silica },
    { part: new Removable(trees.clipsOff, up(0.24)), into: layers.clips },
    { part: new Removable(trees.ablatorOff, up(0.16)), into: layers.ablator },
    { part: new Removable(trees.skinOff, up(0.1)), into: layers.skin },
  ];
  for (const { part, into } of taken) into.group.add(part.group);
  const all = Object.values(layers);
  for (const { group } of all) root.add(group);

  // Centre lines through three stud circles, from the hull up to the glass.
  const axes = new Group();
  const marked = CELLS.filter((c) => c.z === front);
  for (const cell of marked) {
    for (const [x, z] of studsAt(cell.x, cell.z).slice(0, 1)) {
      axes.add(mesh(revolve([[0, 0.015], [0.0012, 0.015], [0.0012, 1], [0, 1]], { segments: 6 }), m.cutFace, [x, 0, z]));
    }
  }
  const lines = skipBounds(baked(axes));
  root.add(lines);

  const back = -1.5 * ROW;
  const lip = front + PITCH / Math.sqrt(3) - 0.004;
  const callouts = new Callouts()
    .add("RCG Borosilicate Glass", layers.glass.group, [-0.6, Y.top, back])
    .add("Expansion Gap", layers.glass.group, [-0.45, Y.top, back])
    .add("Silica Fibre Tile", layers.silica.group, [0, Y.body, 0.5 * ROW + 0.04], { exploded: [-0.15, 0.028, lip], closed: [-0.15, 0.011, lip] })
    .add("Retainer Clip", layers.clips.group, [-0.45 + STUD_CIRCLE * 0.866, 0.0136, front + SLICE + 0.012], { closed: null })
    .add("Ablative Backup Layer", layers.ablator.group, [0.45, Y.ablator, front + 0.02], { exploded: [0.45, 0.0025, lip], closed: [0.15, 0.0025, lip] })
    .add("Welded Steel Stud", layers.skin.group, [0.6, 0.0144, 0.5 * ROW + STUD_CIRCLE], { exploded: [0.9, 0.0144, 0.5 * ROW + STUD_CIRCLE], closed: [0.9, 0.0144, 0.5 * ROW + STUD_CIRCLE] })
    .add("304L Hull Skin", layers.skin.group, [0.72, 0, -0.55], { closed: [0.85, 0, -0.13] })
    .add("Hat Stringer", layers.frame.group, [1.0, -0.03, 0.45], { exploded: [1.11, -0.03, 0.47], closed: null })
    .add("Ring Frame", layers.frame.group, [0.4, -0.11, PLATE.z]);

  return {
    root,
    labels: callouts.labels,
    focus: {},
    view: { azimuth: 28, elevation: 34 },
    update(frame) {
      const { cut, explode } = frame;
      for (const { group, lift } of all) group.position.y = lift * stage(explode, 0, 1);
      for (const { part } of taken) part.open(cut);
      callouts.update(cut, explode);
      lines.visible = explode > 0.02;
      lines.scale.y = Math.max(0.05, layers.glass.lift * stage(explode, 0, 1));
    },
  };
}
