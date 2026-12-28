import { MeshStandardMaterial, type Material } from "three";
import type { Materials } from "../materials";

/** The clustered bells need a wider pitch to keep the channels stable at a distance. */
function calmCopper(m: Materials): MeshStandardMaterial {
  const copy = m.copperChannels.clone();
  for (const key of ["map", "normalMap", "roughnessMap"] as const) {
    const texture = copy[key]?.clone();
    if (!texture) continue;
    texture.repeat.x /= 3;
    copy[key] = texture;
  }
  copy.normalScale.multiplyScalar(0.45);
  return copy;
}

/** Finishes specific to the engines. Cached, because several assemblies and every vehicle bay ask for them. */
function create(m: Materials) {
  const metal = (color: string, roughness: number, extra: ConstructorParameters<typeof MeshStandardMaterial>[0] = {}) =>
    new MeshStandardMaterial({ color, roughness, metalness: 1, ...extra });
  const { cast, brushed } = m.textures;
  const turned = { normalMap: brushed.normal, roughnessMap: brushed.roughness };
  return {
    /** Printed and hot-pressed powerhead casings: satin silver grey. */
    casing: metal("#b3b1ac", 0.76, { roughnessMap: cast.roughness, normalMap: cast.normal }),
    /** Nozzle and chamber jackets, one tone warmer than the powerhead. */
    jacket: metal("#999596", 0.86, turned),
    /** Hot-gas wetted walls. */
    hotWall: metal("#666476", 0.92, { roughnessMap: cast.roughness, normalMap: cast.normal }),
    /** Small ground and polished parts, too small for a brushed texture to land at true scale. */
    ground: metal("#bdbbb6", 0.32),
    /** Methane rotors: titanium, a shade darker than the oxygen side. */
    titanium: metal("#999ead", 0.84, turned),
    /** Turbine blisks and stators. */
    blisk: metal("#827e88", 0.66, turned),
    /** Floor of a milled channel, where little light gets in. */
    channelFloor: metal("#8a5031", 0.62),
    hotCopper: calmCopper(m),
    /** Hot-gas side of the copper liners. */
    linerWall: metal("#c4804f", 0.85, turned),
    shadowGap: new MeshStandardMaterial({ color: "#17171a", roughness: 0.9 }),
  } satisfies Record<string, Material>;
}
export type EngineMaterials = ReturnType<typeof create>;

const cache = new WeakMap<Materials, EngineMaterials>();
export function engineMaterials(m: Materials): EngineMaterials {
  const known = cache.get(m);
  if (known) return known;
  const made = create(m);
  cache.set(m, made);
  return made;
}
