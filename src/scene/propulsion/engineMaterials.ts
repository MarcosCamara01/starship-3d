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
  copy.bumpMap = null;
  return copy;
}

/** Finishes specific to the engines. Cached, because several assemblies and every vehicle bay ask for them. */
function create(m: Materials) {
  const metal = (color: string, roughness: number, extra: ConstructorParameters<typeof MeshStandardMaterial>[0] = {}) =>
    new MeshStandardMaterial({ color, roughness, metalness: 1, ...extra });
  const { cast, bellRibs } = m.textures;
  return {
    /** Printed and hot-pressed powerhead casings: satin titanium grey. */
    casing: metal("#85888d", 0.6, { roughnessMap: cast.surface, bumpMap: cast.surface, bumpScale: 0.05 }),
    /** Nozzle and chamber jackets: oxidised gunmetal, darker than the powerhead. */
    jacket: metal("#535458", 0.44, { metalness: 0.88 }),
    /** Brazed tubes of the vacuum bell below the regenerative section. */
    extension: metal("#d6d1c6", 0.34, { metalness: 0.92, map: bellRibs.color }),
    /** Machined plates of the thrust structure. */
    plate: metal("#9a958e", 0.4),
    /** Hot-gas wetted walls. */
    hotWall: metal("#6e645c", 0.7),
    /** Small ground and polished parts, too small for a brushed texture to land at true scale. */
    ground: metal("#bdbbb6", 0.32),
    /** Methane rotors: titanium, a shade darker than the oxygen side. */
    titanium: metal("#aaa39a", 0.36),
    /** Turbine blisks and stators. */
    blisk: metal("#8c847b", 0.36),
    /** Floor of a milled channel, where little light gets in. */
    channelFloor: metal("#8a5031", 0.62),
    hotCopper: calmCopper(m),
    /** Hot-gas side of the copper liners. */
    linerWall: metal("#c4804f", 0.4),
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
