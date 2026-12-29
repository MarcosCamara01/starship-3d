import { Group, MeshStandardMaterial, type Material, type Object3D, type Texture } from "three";
import { cloneMaterial, fixed, isTextured, pieces, type BakedPart } from "../kit";
import { byte, pack, shared, type Finish, type Piece } from "../pack";

/**
 * A powerhead has some forty moving parts in ten finishes, which would be a few hundred draw calls.
 * The foundry writes each finish (colour, roughness, metalness, cast texture, heat) into the vertices
 * instead, so one moving part is one draw call.
 */
export class Foundry {
  /** Emissive strength of the hot-gas walls. */
  readonly heat = { value: 0 };
  private made: MeshStandardMaterial | null = null;

  /**
   * @param castMap the roughness map that marks cast surfaces
   * @param hot materials that glow with engine power
   * @param own materials that need their own textures, and so keep their own draw call
   */
  constructor(
    private readonly castMap: Texture | null,
    private readonly hot: readonly Material[] = [],
    private readonly own: readonly Material[] = [],
  ) {}

  get material(): MeshStandardMaterial {
    return (this.made ??= this.create());
  }

  protected create(): MeshStandardMaterial {
    const made = new MeshStandardMaterial({ vertexColors: true, metalness: 1, roughness: 1, roughnessMap: this.castMap });
    made.onBeforeCompile = (shader) => {
      shader.uniforms.uHeat = this.heat;
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", "#include <common>\nattribute vec4 aSurface;\nvarying vec4 vSurface;")
        .replace("#include <begin_vertex>", "#include <begin_vertex>\nvSurface = aSurface;");
      shader.fragmentShader = shader.fragmentShader
        .replace("#include <common>", "#include <common>\nvarying vec4 vSurface;\nuniform float uHeat;")
        .replace(
          "#include <roughnessmap_fragment>",
          "float roughnessFactor = vSurface.x * mix(1.0, texture2D(roughnessMap, vRoughnessMapUv).g, vSurface.z);",
        )
        .replace("#include <metalnessmap_fragment>", "float metalnessFactor = vSurface.y;")
        .replace(
          "#include <emissivemap_fragment>",
          "totalEmissiveRadiance += vec3(1.0, 0.13, 0.02) * vSurface.w * uHeat;",
        );
    };
    made.customProgramCacheKey = () => "foundry";
    return made;
  }

  /** A second material that can change without touching the first. */
  copy(source: Material): Material {
    return source === this.material ? this.create() : cloneMaterial(source);
  }

  /** Flatten a static tree. */
  parts(root: Object3D): BakedPart[] {
    const batches = new Map<Material, Piece[]>();
    pieces(root, (source, piece) => {
      const melted = this.takes(source);
      const target = melted ? this.material : source;
      const batch = batches.get(target) ?? [];
      batches.set(target, batch);
      batch.push(melted ? { ...piece, finish: this.finish(source as MeshStandardMaterial) } : piece);
    });
    return [...batches].map(([material, list]) => {
      const uv = isTextured(material) || material === this.material;
      return { geometry: shared(pack(list, { uv })), material };
    });
  }

  cast(root: Object3D): Group {
    const g = new Group();
    for (const { geometry, material } of this.parts(root)) g.add(fixed(geometry, material));
    return g;
  }

  /** Whether a finish can be written into the vertices. */
  protected takes(source: Material): boolean {
    if (this.own.includes(source)) return false;
    if (!(source instanceof MeshStandardMaterial)) throw new Error("The foundry only takes standard materials");
    if (source.map !== null) return false;
    return true;
  }

  protected finish(source: MeshStandardMaterial): Finish {
    const { color, roughness, metalness, roughnessMap } = source;
    return {
      colour: [byte(color.r), byte(color.g), byte(color.b), 255],
      surface: [
        byte(roughness),
        byte(metalness),
        roughnessMap && roughnessMap === this.castMap ? 255 : 0,
        this.hot.includes(source) ? 255 : 0,
      ],
    };
  }
}
