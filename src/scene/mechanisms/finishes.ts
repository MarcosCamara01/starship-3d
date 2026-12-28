import { MeshStandardMaterial, type MeshStandardMaterialParameters } from "three";
import type { Materials } from "../materials";

const matte = (color: string) => new MeshStandardMaterial({ color, roughness: 0.75, metalness: 0 });
const metal = (color: string, roughness: number, rest: MeshStandardMaterialParameters = {}) =>
  new MeshStandardMaterial({ color, roughness, metalness: 1, ...rest });

/**
 * The shared set with quieter metals for gear teeth, brackets and flat plate. The brushed maps are sized
 * for engine castings; at this distance they read as wood grain, and polished plate mirrors the ceiling.
 */
export function finishes(m: Materials) {
  const skin = m.steel.clone();
  skin.color.set("#8f8e8c");
  return {
    ...m,
    machined: metal("#c6c4bf", 0.43, { normalMap: m.machined.normalMap }),
    titanium: metal("#898e9c", 0.48, { normalMap: m.titanium.normalMap }),
    skin,
    sheet: metal("#8e8c88", 0.5),
    forged: metal("#77726b", 0.46),
    antenna: matte("#a9a8a4"),
    antennaBack: matte("#4a4b4e"),
  };
}
export type Finishes = ReturnType<typeof finishes>;
