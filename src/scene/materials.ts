import { Color, DoubleSide, MeshPhysicalMaterial, MeshStandardMaterial, type MeshStandardMaterialParameters } from "three";
import { SECTION_SPAN } from "../dimensions";
import { Alloys } from "./alloys";
import { createTextures } from "./textures";

const metal = (p: MeshStandardMaterialParameters) => new MeshStandardMaterial({ metalness: 1, ...p });

// The baked hull uses vehicle stations. A moving plate uses its own hinge as the origin.
function heatedTiles(
  tiles: MeshStandardMaterial,
  amount: { value: number },
  darkStudio: { value: boolean },
  surface: "hull" | "flap" | "fairing",
) {
  const material = tiles.clone();
  const [base, tip] = SECTION_SPAN.shipNose;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uThermal = amount;
    shader.uniforms.uDarkStudio = darkStudio;
    shader.uniforms.uFlap = { value: surface === "flap" };
    shader.uniforms.uFairing = { value: surface === "fairing" };
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vHeatNormal;\nvarying vec3 vHeatPos;")
      .replace(
        "#include <beginnormal_vertex>",
        `#include <beginnormal_vertex>
         vHeatNormal = normalize(mat3(modelMatrix) * objectNormal);
         vHeatPos = position;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
         uniform float uThermal;
         uniform bool uDarkStudio;
         uniform bool uFlap;
         uniform bool uFairing;
         varying vec3 vHeatNormal;
         varying vec3 vHeatPos;
         vec3 heatRamp(float t) {
           vec3 c = mix(vec3(0.045, 0.04, 0.04), vec3(0.26, 0.05, 0.035), smoothstep(0.0, 0.34, t));
           c = mix(c, vec3(0.74, 0.11, 0.03), smoothstep(0.28, 0.58, t));
           c = mix(c, vec3(1.0, 0.38, 0.06), smoothstep(0.52, 0.80, t));
           return mix(c, vec3(1.0, 0.78, 0.40), smoothstep(0.78, 1.0, t));
         }`,
      )
      .replace(
        "#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>
         {
           vec3 n = normalize(vHeatNormal);
           float facing = clamp(n.z * 0.5 + 0.5, 0.0, 1.0);
           float edge = pow(1.0 - abs(n.z), 3.0) * step(0.0, n.z);
           float heat = pow(facing, 2.2) * 0.74 + edge * 0.10;
           if (uFlap) {
             float hinge = 1.0 - smoothstep(0.10, 0.62, vHeatPos.x);
             float leading = smoothstep(0.08, 0.52, n.y);
             heat = mix(heat, 0.99, max(leading, hinge * 0.92));
           } else if (uFairing) {
             heat = mix(heat, 0.94, 0.92 * smoothstep(-0.15, 0.55, n.z));
           } else {
             heat += 0.33 * smoothstep(${base.toFixed(2)}, ${tip.toFixed(2)}, vHeatPos.y);
           }
           heat = clamp(heat, 0.0, 1.0);
           float joints = mix(0.55, 1.0, smoothstep(0.004, 0.02, diffuseColor.r));
           vec3 ramp = heatRamp(heat) * joints;
           diffuseColor.rgb = mix(diffuseColor.rgb, ramp * 0.35, uThermal);
           totalEmissiveRadiance += ramp * uThermal * 0.75;
         }`,
      )
      .replace(
        "#include <opaque_fragment>",
        `if (uDarkStudio) outgoingLight *= mix(0.65, 1.0, uThermal);
         #include <opaque_fragment>`,
      );
  };
  // Hull, flaps and fairings differ in uniforms only.
  material.customProgramCacheKey = () => "heated-tiles";
  return material;
}

/** `small` is for phones, which show half as many pixels and have less memory to spare. */
export function createMaterials(small = false) {
  const t = createTextures(small ? 1024 : undefined);
  const thermal = { value: 0 };
  const darkStudio = { value: false };

  const steel = metal({
    color: "#ffffff",
    map: t.steel.color,
    roughnessMap: t.steel.surface,
    roughness: 0.87,
    bumpMap: t.steel.surface,
    bumpScale: 0.55,
  });
  const tps = new MeshStandardMaterial({
    map: t.tps.color,
    roughnessMap: t.tps.roughness,
    roughness: 1,
    metalness: 0,
    bumpMap: t.tps.bump,
    bumpScale: 2.2,
  });

  /** Section faces. One flat tone across the archive, so a cut always reads as a cut. */
  const cutFace = new MeshStandardMaterial({ color: new Color("#d9381e"), roughness: 0.62, metalness: 0 });

  return {
    /** Casts the metals of the vehicle into one draw call per section. */
    alloys: new Alloys({ cast: t.cast.surface, brushed: t.brushed }, cutFace),
    /** Shared by the ship and the isolated TPS stack. */
    thermal,
    darkStudio,
    textures: t,

    // Vehicle
    steel,
    /** Inside of tanks and bays: duller, seen at close range. */
    steelInner: metal({
      color: "#b9b7b2",
      map: t.steel.color,
      roughnessMap: t.steel.surface,
      roughness: 1.15,
      bumpMap: t.steel.surface,
      bumpScale: 1,
      side: DoubleSide,
    }),
    tps,
    hullTps: heatedTiles(tps, thermal, darkStudio, "hull"),
    flapTps: heatedTiles(tps, thermal, darkStudio, "flap"),
    fairingTps: heatedTiles(tps, thermal, darkStudio, "fairing"),
    stringer: metal({ color: "#a9a7a2", roughness: 0.42 }),
    /** Corrugated 304L cladding, the same steel as the hull. */
    chineSteel: metal({ map: t.chine.color, normalMap: t.chine.normal, roughness: 0.4 }),
    blastDome: metal({ map: t.blastDome.color, metalness: 0.92, roughness: 0.42 }),
    /** Heat-darkened grid fins. Dark, but light enough that every cell keeps its shading. */
    gridFin: metal({ color: "#58595e", metalness: 0.9, roughness: 0.44 }),
    /** Thermal apron, thruster ports and stencils. */
    charcoal: new MeshStandardMaterial({ color: "#4b4d52", roughness: 0.78, metalness: 0.15 }),

    // Machined and cast engine metals
    machined: metal({ color: "#d6d5d1", map: t.brushed.color, roughnessMap: t.brushed.roughness, roughness: 0.55 }),
    titanium: metal({ color: "#9b958c", map: t.brushed.color, roughnessMap: t.brushed.roughness, roughness: 0.8 }),
    inconel: metal({ color: "#7d7770", roughnessMap: t.cast.surface, roughness: 0.72, bumpMap: t.cast.surface, bumpScale: 0.05 }),
    castDark: metal({ color: "#535257", roughnessMap: t.cast.surface, roughness: 0.9, bumpMap: t.cast.surface, bumpScale: 0.14 }),
    copper: metal({ color: "#d08a5c", roughness: 0.34 }),
    /** Copper with milled channels running along v. */
    copperChannels: metal({ map: t.channels.color, bumpMap: t.channels.bump, bumpScale: 3, roughness: 0.42 }),
    bolt: metal({ color: "#8b8a87", roughness: 0.38 }),
    bearing: metal({ color: "#eceae6", roughness: 0.14 }),
    brass: metal({ color: "#b99a5b", roughness: 0.36 }),

    // Propellant wetted parts, tinted so the two circuits stay legible in section
    loxLine: metal({ color: "#9db4c4", roughness: 0.34 }),
    ch4Line: metal({ color: "#b7a58c", roughness: 0.36 }),

    // Non-metals
    rubber: new MeshStandardMaterial({ color: "#1d1d1f", roughness: 0.82 }),
    ceramic: new MeshStandardMaterial({ color: "#ebe8e1", roughness: 0.96, bumpMap: t.fibre.bump, bumpScale: 0.5 }),
    ablator: new MeshStandardMaterial({ color: "#695852", roughness: 1, bumpMap: t.fibre.bump, bumpScale: 2.2 }),
    blackGlaze: new MeshPhysicalMaterial({ color: "#19191b", roughness: 0.5, clearcoat: 0.35, clearcoatRoughness: 0.45 }),
    whitePaint: new MeshStandardMaterial({ color: "#e9e7e2", roughness: 0.6 }),
    solar: new MeshPhysicalMaterial({ color: "#1a2136", roughness: 0.28, metalness: 0.35, clearcoat: 0.8 }),
    windingCopper: metal({ color: "#c4713a", roughness: 0.48 }),

    cutFace,
    /** For thin or crowded sections where red would swamp the part. */
    cutFaceMetal: metal({ color: "#e4e2dd", roughness: 0.42 }),
  };
}
export type Materials = ReturnType<typeof createMaterials>;
