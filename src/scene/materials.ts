import { Color, DoubleSide, MeshPhysicalMaterial, MeshStandardMaterial, Vector2, type MeshStandardMaterialParameters, type Texture } from "three";
import { SECTION_SPAN } from "../dimensions";
import { CAST_RELIEF, CHANNEL_RELIEF, createTextures, SHEET_RELIEF, STEEL_RELIEF, TPS_RELIEF } from "./textures";

const metal = (p: MeshStandardMaterialParameters) => new MeshStandardMaterial({ metalness: 1, ...p });

/** `gain` is how much too steep the map stores its slopes, `depth` exaggerates the true relief. */
const relief = (normalMap: Texture, gain: number, depth = 1) => ({ normalMap, normalScale: new Vector2(depth / gain, depth / gain) });

// The baked hull uses vehicle stations. A moving plate uses its own hinge as the origin.
function heatedTiles(tiles: MeshStandardMaterial, amount: { value: number }, surface: "hull" | "flap" | "fairing") {
  const material = tiles.clone();
  const [base, tip] = SECTION_SPAN.shipNose;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uThermal = amount;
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
             heat = mix(heat, 0.94, 0.92);
           } else {
             heat += 0.33 * smoothstep(${base.toFixed(2)}, ${tip.toFixed(2)}, vHeatPos.y);
           }
           heat = clamp(heat, 0.0, 1.0);
           float joints = mix(0.55, 1.0, smoothstep(0.004, 0.02, diffuseColor.r));
           vec3 ramp = heatRamp(heat) * joints;
           diffuseColor.rgb = mix(diffuseColor.rgb, ramp * 0.35, uThermal);
           totalEmissiveRadiance += ramp * uThermal * 0.75;
         }`,
      );
  };
  return material;
}

export function createMaterials() {
  const t = createTextures();
  const thermal = { value: 0 };

  const steel = metal({
    color: "#dededd",
    map: t.steel.color,
    roughnessMap: t.steel.roughness,
    ...relief(t.steel.normal, STEEL_RELIEF),
  });
  const tps = new MeshStandardMaterial({
    map: t.tps.color,
    roughnessMap: t.tps.roughness,
    metalness: 0,
    ...relief(t.tps.normal, TPS_RELIEF),
  });
  const cast = relief(t.cast.normal, CAST_RELIEF);

  return {
    /** Shared by the ship and the isolated TPS stack. */
    thermal,
    textures: t,

    // Vehicle
    steel,
    /** Inside of tanks and bays: duller, seen at close range. */
    steelInner: metal({
      color: "#b9b7b2",
      map: t.steel.color,
      roughnessMap: t.steel.roughness,
      roughness: 1.3,
      ...relief(t.steel.normal, STEEL_RELIEF, 0.7),
      side: DoubleSide,
    }),
    tps,
    hullTps: heatedTiles(tps, thermal, "hull"),
    flapTps: heatedTiles(tps, thermal, "flap"),
    fairingTps: heatedTiles(tps, thermal, "fairing"),
    stringer: metal({ color: "#aaa9a5", roughness: 0.5 }),
    /** Thin ribbed sheet of the chines. */
    sheet: metal({ color: "#d2d1ce", map: t.sheet.color, roughness: 0.52, ...relief(t.sheet.normal, SHEET_RELIEF) }),
    /** Closing weld of a ring: scrubbed and heat-tinted. */
    seam: metal({ color: "#8a8680", roughness: 0.6 }),
    /** Matte black paint of the booster's aft end, its grid fins and the flight engines. */
    blackPaint: new MeshStandardMaterial({ color: "#222326", roughness: 0.58, metalness: 0 }),

    // Machined and cast engine metals
    machined: metal({ color: "#cfcecb", map: t.brushed.color, roughnessMap: t.brushed.roughness, roughness: 0.82 }),
    titanium: metal({ color: "#98938b", map: t.brushed.color, roughnessMap: t.brushed.roughness, roughness: 0.98 }),
    inconel: metal({ color: "#7d7770", roughnessMap: t.cast.roughness, roughness: 0.88, ...cast }),
    castDark: metal({ color: "#4c4c4e", roughnessMap: t.cast.roughness, roughness: 1, ...cast }),
    copper: metal({ color: "#c9855a", roughness: 0.42 }),
    /** Copper with milled channels running along v. */
    copperChannels: metal({ map: t.channels.color, roughness: 0.46, ...relief(t.channels.normal, CHANNEL_RELIEF) }),
    bolt: metal({ color: "#8b8a87", roughness: 0.46 }),
    bearing: metal({ color: "#dddbd7", roughness: 0.24 }),
    brass: metal({ color: "#b2955b", roughness: 0.44 }),

    // Propellant wetted parts, tinted so the two circuits stay legible in section
    loxLine: metal({ color: "#9aafbd", roughness: 0.46 }),
    ch4Line: metal({ color: "#b3a38c", roughness: 0.46 }),

    // Non-metals
    rubber: new MeshStandardMaterial({ color: "#1d1d1f", roughness: 0.82 }),
    ceramic: new MeshStandardMaterial({ color: "#ebe8e1", roughness: 0.96, bumpMap: t.fibre.bump, bumpScale: 0.5 }),
    ablator: new MeshStandardMaterial({ color: "#695852", roughness: 1, bumpMap: t.fibre.bump, bumpScale: 2.2 }),
    blackGlaze: new MeshPhysicalMaterial({ color: "#19191b", roughness: 0.6, clearcoat: 0.12, clearcoatRoughness: 0.55 }),
    whitePaint: new MeshStandardMaterial({ color: "#e9e7e2", roughness: 0.6 }),
    solar: new MeshPhysicalMaterial({ color: "#1a2136", roughness: 0.4, metalness: 0.3, clearcoat: 0.45, clearcoatRoughness: 0.2 }),
    windingCopper: metal({ color: "#c4713a", roughness: 0.48 }),

    /** Section faces. One flat tone across the archive, so a cut always reads as a cut. */
    cutFace: new MeshStandardMaterial({ color: new Color("#d9381e"), roughness: 0.62, metalness: 0 }),
    /** For thin or crowded sections where red would swamp the part. */
    cutFaceMetal: metal({ color: "#e4e2dd", roughness: 0.42 }),
  };
}
export type Materials = ReturnType<typeof createMaterials>;
