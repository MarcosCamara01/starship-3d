import { Group, Matrix4, Mesh, MeshStandardMaterial, type Texture } from "three";
import { RING_HEIGHT, SECTION_SPAN, sectionLift } from "../dimensions";
import { SECTION_IDS, type LabelAnchor, type SectionId, type SimFrame, type VehicleAnchor } from "../types";
import { polar, stage, TAU } from "./kit";
import { Plume } from "./plume";
import type { Materials } from "./materials";
import { createAnchors, createLabels } from "./vehicle/anchors";
import { createBooster, TRUSS_BAYS } from "./vehicle/booster";
import { createShip } from "./vehicle/ship";

export interface FullStack {
  root: Group;
  anchors: VehicleAnchor[];
  labels: LabelAnchor[];
  setSteelEnvironment(environment: Texture | null): void;
  setSections(visible: readonly SectionId[]): void;
  update(frame: SimFrame): void;
}

/** Sections with a view into them even when both neighbours are in place: engine bays and the open truss. */
const OPEN_ENDED: readonly SectionId[] = ["boosterAft", "hotStage", "shipAft"];
export function createFullStack(materials: Materials): FullStack {
  const steel = materials.steel.clone();
  steel.name = "Vehicle steel";
  const ringsPerRepeat = 1 / (materials.textures.steel.surface.repeat.y * RING_HEIGHT);
  steel.onBeforeCompile = (shader) => {
    shader.uniforms.uDarkStudio = materials.darkStudio;
    // Broad ripples in the rolled sheet flatten at each circumferential weld.
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform bool uDarkStudio;")
      .replace(
        "#include <normal_fragment_maps>",
        `#include <normal_fragment_maps>
         if (uDarkStudio) {
           float ring = vBumpMapUv.y * ${ringsPerRepeat.toFixed(1)};
           float span = sin(ring * PI);
           vec2 ripple = vec2(
             texture2D(bumpMap, vec2(vBumpMapUv.x * 2.0, ring * 0.21), 3.5).r,
             texture2D(bumpMap, vec2(vBumpMapUv.x + 0.35, ring * 0.31), 3.5).r
           );
           ripple = clamp(ripple - 0.5, -0.06, 0.06) * (0.65 * span * span);
           vec3 tangent = cross(viewMatrix[1].xyz, normal);
           normal = normalize(normal + tangent * ripple.x + cross(normal, tangent) * ripple.y);
         }`,
      );
  };
  const m = { ...materials, steel };
  const root = new Group();
  const booster = createBooster(m);
  const ship = createShip(m);
  const sections = [...booster.sections, ...ship.sections];
  const enclosed = new Map<SectionId, boolean>();
  for (const s of sections) {
    s.finish();
    root.add(s.group);
  }
  // Cutaway panels have their own copies so they can fade independently.
  const skins = new Set<MeshStandardMaterial>();
  root.traverse((object) => {
    if (object instanceof Mesh && object.material instanceof MeshStandardMaterial && object.material.name === steel.name) {
      skins.add(object.material);
    }
  });
  const find = (id: SectionId) => {
    const found = sections.find((s) => s.id === id);
    if (!found) throw new Error(`No vehicle section named ${id}`);
    return found;
  };
  const ring = find("hotStage").group;
  const vents = new Plume(m.darkStudio, { exitRadius: 0.26, exitY: 0, length: 5.2, vacuum: true, count: TRUSS_BAYS });
  const outward = new Matrix4().makeRotationX(-Math.PI / 2 + 0.08);
  for (let i = 0; i < TRUSS_BAYS; i++) {
    const phi = (i * TAU) / TRUSS_BAYS;
    const origin = polar(phi, 4.5, SECTION_SPAN.hotStage[0] + 1.5);
    vents.place(i, new Matrix4().makeRotationY(phi).multiply(outward).setPosition(origin));
  }
  ring.add(vents.group);
  let stacked = true;

  return {
    root,
    anchors: createAnchors(find, ship, booster),
    labels: createLabels(find, ship, booster),
    setSteelEnvironment(environment) {
      for (const skin of skins) {
        skin.envMap = environment;
        skin.envMapIntensity = environment ? 0.32 : 1;
        skin.needsUpdate = true;
      }
    },
    setSections(visible) {
      stacked = visible.includes("hotStage") && visible.includes("shipAft");
      SECTION_IDS.forEach((id, i) => {
        find(id).group.visible = visible.includes(id);
        const below = SECTION_IDS[i - 1];
        const above = SECTION_IDS[i + 1];
        const capped = above === undefined || visible.includes(above);
        enclosed.set(id, !OPEN_ENDED.includes(id) && capped && below !== undefined && visible.includes(below));
      });
    },
    update(f) {
      m.alloys.open.value = f.cut > 0 || f.explode > 0 ? 1 : 0;
      for (const s of sections) s.update(f, enclosed.get(s.id) ?? false);
      booster.update(f);
      const gap = sectionLift("shipAft", f.explode, f.stageSep) - sectionLift("hotStage", f.explode, f.stageSep);
      vents.update(stacked ? f.shipPlume * (1 - stage(gap, 0, 3.5)) : 0, f.time);
      ship.update(f, stacked ? gap : Infinity);
    },
  };
}
