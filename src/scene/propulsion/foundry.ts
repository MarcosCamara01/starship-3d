import {
  BufferAttribute,
  BufferGeometry,
  Group,
  Matrix3,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  Vector3,
  type Material,
  type Object3D,
} from "three";
import type { Textures } from "../textures";
import { mesh, type BakedPart } from "../kit";

interface Batch {
  position: number[];
  normal: number[];
  uv: number[];
  colour: number[];
  surface: number[];
  index: number[];
}
const emptyBatch = (): Batch => ({ position: [], normal: [], uv: [], colour: [], surface: [], index: [] });
const byte = (v: number) => Math.round(Math.min(1, Math.max(0, v)) * 255);

/**
 * A powerhead has some forty moving parts in ten finishes, which would be a few hundred draw calls.
 * The foundry writes each finish (colour, roughness, metalness, cast texture, heat) into the vertices
 * instead, so one moving part is one draw call.
 */
export class Foundry {
  /** Emissive strength of the hot-gas walls. */
  readonly heat = { value: 0 };
  readonly material: MeshStandardMaterial;

  /**
   * @param hot materials that glow with engine power
   * @param own materials that need their own textures, and so keep their own draw call
   */
  constructor(
    private readonly textures: Textures,
    private readonly hot: readonly Material[] = [],
    private readonly own: readonly Material[] = [],
  ) {
    this.material = this.create();
  }

  private create(): MeshStandardMaterial {
    const { cast, brushed } = this.textures;
    const made = new MeshStandardMaterial({
      vertexColors: true, metalness: 1, roughness: 1,
      roughnessMap: cast.roughness, normalMap: cast.normal,
    });
    made.onBeforeCompile = (shader) => {
      shader.uniforms.uHeat = this.heat;
      shader.uniforms.uTurnedNormal = { value: brushed.normal };
      shader.uniforms.uTurnedRoughness = { value: brushed.roughness };
      shader.uniforms.uTurnedScale = { value: brushed.normal.repeat.clone().divide(cast.normal.repeat) };
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", "#include <common>\nattribute vec4 aSurface;\nvarying vec4 vSurface;")
        .replace("#include <begin_vertex>", "#include <begin_vertex>\nvSurface = aSurface;");
      shader.fragmentShader = shader.fragmentShader
        .replace("#include <common>", `#include <common>
          varying vec4 vSurface;
          uniform float uHeat;
          uniform sampler2D uTurnedNormal, uTurnedRoughness;
          uniform vec2 uTurnedScale;`)
        .replace("#include <roughnessmap_fragment>", `
          bool turned = vSurface.z > 0.75;
          bool textured = vSurface.z > 0.25;
          vec2 turnedUV = vNormalMapUv * uTurnedScale;
          float grain = turned ? texture2D(uTurnedRoughness, turnedUV).g
                               : texture2D(roughnessMap, vRoughnessMapUv).g;
          float roughnessFactor = vSurface.x * (textured ? grain : 1.0);`)
        .replace("#include <normal_fragment_maps>", `
          vec3 relief = turned ? texture2D(uTurnedNormal, turnedUV).xyz
                               : texture2D(normalMap, vNormalMapUv).xyz;
          if (textured) normal = normalize(tbn * (relief * 2.0 - 1.0));`)
        .replace("#include <metalnessmap_fragment>", "float metalnessFactor = vSurface.y;")
        .replace(
          "#include <emissivemap_fragment>",
          "totalEmissiveRadiance += vec3(1.0, 0.13, 0.02) * vSurface.w * uHeat;",
        );
    };
    return made;
  }

  /** A second material that can fade without touching the first. */
  fading(source: Material): Material {
    if (source === this.material) return this.create();
    const copy = source.clone();
    copy.onBeforeCompile = source.onBeforeCompile;
    return copy;
  }

  /** Flatten a static tree. */
  parts(root: Object3D): BakedPart[] {
    root.updateMatrixWorld(true);
    const inverse = new Matrix4().copy(root.matrixWorld).invert();
    const batches = new Map<Material, Batch>();
    const matrix = new Matrix4();
    const turn = new Matrix3();
    const p = new Vector3();
    root.traverse((o) => {
      if (!(o instanceof Mesh)) return;
      const g: BufferGeometry = o.geometry;
      const materials: Material[] = Array.isArray(o.material) ? o.material : [o.material];
      const position = g.getAttribute("position");
      const normal = g.getAttribute("normal");
      const uv = g.getAttribute("uv");
      const order = g.index ? g.index.array : Array.from({ length: position.count }, (_, i) => i);
      const groups = materials.length > 1 ? g.groups : [{ start: 0, count: order.length, materialIndex: 0 }];
      matrix.multiplyMatrices(inverse, o.matrixWorld);
      turn.getNormalMatrix(matrix);
      for (const { start, count, materialIndex = 0 } of groups) {
        const source = materials[materialIndex];
        if (!source || count === 0) continue;
        const target = this.own.includes(source) ? source : this.material;
        const batch = batches.get(target) ?? emptyBatch();
        batches.set(target, batch);
        const finish = this.finish(source);
        const moved = new Map<number, number>();
        for (let i = start; i < start + count; i++) {
          const from = order[i] ?? 0;
          let to = moved.get(from);
          if (to === undefined) {
            to = batch.position.length / 3;
            moved.set(from, to);
            p.fromBufferAttribute(position, from).applyMatrix4(matrix);
            batch.position.push(p.x, p.y, p.z);
            p.fromBufferAttribute(normal, from).applyMatrix3(turn).normalize();
            batch.normal.push(p.x, p.y, p.z);
            batch.uv.push(uv ? uv.getX(from) : 0, uv ? uv.getY(from) : 0);
            batch.colour.push(...finish.colour);
            batch.surface.push(...finish.surface);
          }
          batch.index.push(to);
        }
      }
    });
    return [...batches].map(([material, b]) => {
      const geometry = new BufferGeometry();
      geometry.setAttribute("position", new BufferAttribute(new Float32Array(b.position), 3));
      geometry.setAttribute("normal", new BufferAttribute(new Float32Array(b.normal), 3));
      geometry.setAttribute("uv", new BufferAttribute(new Float32Array(b.uv), 2));
      if (material === this.material) {
        geometry.setAttribute("color", new BufferAttribute(new Uint8Array(b.colour), 4, true));
        geometry.setAttribute("aSurface", new BufferAttribute(new Uint8Array(b.surface), 4, true));
      }
      geometry.setIndex(b.index);
      return { geometry, material };
    });
  }

  cast(root: Object3D): Group {
    const g = new Group();
    for (const { geometry, material } of this.parts(root)) g.add(mesh(geometry, material));
    return g;
  }

  private finish(source: Material): { colour: number[]; surface: number[] } {
    if (!(source instanceof MeshStandardMaterial)) throw new Error("The foundry only takes standard materials");
    const { color, roughness, metalness, normalMap } = source;
    const { cast, brushed } = this.textures;
    const finish = normalMap === cast.normal ? 128 : normalMap === brushed.normal ? 255 : 0;
    return {
      colour: [byte(color.r), byte(color.g), byte(color.b), 255],
      surface: [
        byte(roughness),
        byte(metalness),
        finish,
        this.hot.includes(source) ? 255 : 0,
      ],
    };
  }
}
