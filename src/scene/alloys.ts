import { FrontSide, MeshStandardMaterial, type Material, type Texture } from "three";
import { Foundry } from "./propulsion/foundry";
import { byte, type Finish } from "./pack";

export interface AlloyMaps {
  /** Relief in red, roughness in green. */
  cast: Texture;
  brushed: { color: Texture; roughness: Texture };
}

/** Relief depth that fills the byte which says how a surface is textured. */
const DEEPEST = 0.25;

/**
 * The foundry for the whole vehicle. Flat, cast and brushed metals share one material, so a section draws
 * its plumbing, frames and brackets in one call. The textures stay: each vertex says which set it reads.
 */
export class Alloys extends Foundry {
  /** 1 while something is open. Section faces lie inside the metal until then, and are left out. */
  readonly open = { value: 0 };

  constructor(
    private readonly maps: AlloyMaps,
    private readonly cutFace: Material,
  ) {
    super(maps.cast);
  }

  protected override takes(source: Material): boolean {
    if (!(source instanceof MeshStandardMaterial) || "isMeshPhysicalMaterial" in source) return false;
    if (source.side !== FrontSide || source.normalMap || Object.hasOwn(source, "onBeforeCompile")) return false;
    return this.isBrushed(source) || this.isCast(source) || (!source.map && !source.roughnessMap && !source.bumpMap);
  }

  private isBrushed(m: MeshStandardMaterial): boolean {
    return m.map === this.maps.brushed.color && m.roughnessMap === this.maps.brushed.roughness && !m.bumpMap;
  }

  private isCast(m: MeshStandardMaterial): boolean {
    return !m.map && m.roughnessMap === this.maps.cast && m.bumpMap === this.maps.cast;
  }

  protected override finish(source: MeshStandardMaterial): Finish {
    const { color, roughness, metalness, bumpScale } = source;
    const texture = this.isBrushed(source) ? 1 : this.isCast(source) ? bumpScale / DEEPEST : 0;
    return {
      colour: [byte(color.r), byte(color.g), byte(color.b), 255],
      surface: [byte(roughness), byte(metalness), byte(texture), source === this.cutFace ? 255 : 0],
    };
  }

  protected override create(): MeshStandardMaterial {
    const made = new MeshStandardMaterial({ vertexColors: true, metalness: 1, roughness: 1 });
    const { cast, brushed } = this.maps;
    made.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, {
        uOpen: this.open,
        uCast: { value: cast },
        uBrushed: { value: brushed.color },
        uBrushedRoughness: { value: brushed.roughness },
      });
      shader.vertexShader = shader.vertexShader
        .replace(
          "#include <common>",
          "#include <common>\nattribute vec4 aSurface;\nvarying vec4 vSurface;\nvarying vec2 vMetres;\nuniform float uOpen;",
        )
        .replace("#include <begin_vertex>", "#include <begin_vertex>\nvSurface = aSurface;\nvMetres = uv;")
        .replace(
          "#include <project_vertex>",
          "#include <project_vertex>\nif (aSurface.w > 0.5 && uOpen == 0.0) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);",
        );
      const repeat = (t: Texture) => `vec2(${t.repeat.x.toFixed(6)}, ${t.repeat.y.toFixed(6)})`;
      // Gradients are taken outside the branches, where they are still defined.
      const read = (map: string, scale: string, shift = "") => `textureGrad(${map}, (vMetres${shift}) * ${scale}, alongX * ${scale}, alongY * ${scale})`;
      shader.fragmentShader = shader.fragmentShader
        .replace(
          "#include <common>",
          `#include <common>
           varying vec4 vSurface;
           varying vec2 vMetres;
           uniform sampler2D uCast;
           uniform sampler2D uBrushed;
           uniform sampler2D uBrushedRoughness;`,
        )
        .replace(
          "#include <map_fragment>",
          `vec2 alongX = dFdx(vMetres);
           vec2 alongY = dFdy(vMetres);
           bool isBrushed = vSurface.z > 0.99;
           bool isCast = vSurface.z > 0.002 && !isBrushed;
           if (isBrushed) diffuseColor.rgb *= ${read("uBrushed", repeat(brushed.color))}.rgb;`,
        )
        .replace(
          "#include <roughnessmap_fragment>",
          `float roughnessFactor = vSurface.x;
           if (isBrushed) roughnessFactor *= ${read("uBrushedRoughness", repeat(brushed.roughness))}.g;
           if (isCast) roughnessFactor *= ${read("uCast", repeat(cast))}.g;`,
        )
        .replace("#include <metalnessmap_fragment>", "float metalnessFactor = vSurface.y;")
        // The bump mapping of three, with the depth of each finish.
        .replace(
          "#include <normal_fragment_maps>",
          `vec3 sigmaX = normalize(dFdx(-vViewPosition));
           vec3 sigmaY = normalize(dFdy(-vViewPosition));
           if (isCast) {
             float here = ${read("uCast", repeat(cast))}.r;
             vec2 rise = vSurface.z * ${DEEPEST} * vec2(
               ${read("uCast", repeat(cast), " + alongX")}.r - here,
               ${read("uCast", repeat(cast), " + alongY")}.r - here
             );
             vec3 r1 = cross(sigmaY, normal);
             vec3 r2 = cross(normal, sigmaX);
             float det = dot(sigmaX, r1) * faceDirection;
             normal = normalize(abs(det) * normal - sign(det) * (rise.x * r1 + rise.y * r2));
           }`,
        );
    };
    made.customProgramCacheKey = () => "alloys";
    return made;
  }
}
