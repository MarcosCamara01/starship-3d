import { MeshStandardMaterial, type Material } from "three";
import type { Materials } from "../materials";

/** The archive's milled copper, drawn three channels wide and without relief so it does not shimmer. */
function calmCopper(m: Materials): MeshStandardMaterial {
  const copy = m.copperChannels.clone();
  const map = m.copperChannels.map?.clone() ?? null;
  if (map) {
    map.repeat.x /= 3;
    map.anisotropy = 16;
    map.needsUpdate = true;
  }
  copy.map = map;
  copy.normalMap = null;
  return copy;
}

/** Finishes specific to the engines. Cached, because several assemblies and every vehicle bay ask for them. */
function create(m: Materials) {
  const metal = (color: string, roughness: number, extra: ConstructorParameters<typeof MeshStandardMaterial>[0] = {}) =>
    new MeshStandardMaterial({ color, roughness, metalness: 1, ...extra });
  const { cast } = m.textures;
  return {
    /** Printed and hot-pressed powerhead casings: satin silver grey. */
    casing: metal("#bab8b4", 0.84, { roughnessMap: cast.roughness, normalMap: m.inconel.normalMap, normalScale: m.inconel.normalScale }),
    /** Nozzle and chamber jackets, one tone warmer than the powerhead. */
    jacket: metal("#a8a5a0", 0.44),
    /** Hot-gas wetted walls. */
    hotWall: metal("#6a615a", 0.72),
    /** Small ground and polished parts, too small for a brushed texture to land at true scale. */
    ground: metal("#b8b6b2", 0.41),
    /** Methane rotors: titanium, a shade darker than the oxygen side. */
    titanium: metal("#a39d95", 0.45),
    /** Turbine blisks and stators. */
    blisk: metal("#878078", 0.43),
    /** Floor of a milled channel, where little light gets in. */
    channelFloor: metal("#8a5031", 0.62),
    hotCopper: calmCopper(m),
    /** Hot-gas side of the copper liners. */
    linerWall: metal("#bd7d50", 0.47),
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
