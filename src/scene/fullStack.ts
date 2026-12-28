import { Group } from "three";
import { SECTION_SPAN, sectionLift } from "../dimensions";
import { SECTION_IDS, type Flame, type LabelAnchor, type SectionId, type SimFrame, type VehicleAnchor } from "../types";
import { stage, TAU } from "./kit";
import { ventRing } from "./plume";
import type { Materials } from "./materials";
import { createAnchors, createLabels } from "./vehicle/anchors";
import { createBooster, TRUSS_BAYS } from "./vehicle/booster";
import { createShip } from "./vehicle/ship";

export interface FullStack {
  root: Group;
  anchors: VehicleAnchor[];
  labels: LabelAnchor[];
  flames: readonly Flame[];
  setSections(visible: readonly SectionId[]): void;
  update(frame: SimFrame): void;
}

/** Sections with a view into them even when both neighbours are in place: engine bays and the open truss. */
const OPEN_ENDED: readonly SectionId[] = ["boosterAft", "hotStage", "shipAft"];
export function createFullStack(m: Materials): FullStack {
  const root = new Group();
  const booster = createBooster(m);
  const ship = createShip(m);
  const sections = [...booster.sections, ...ship.sections];
  const enclosed = new Map<SectionId, boolean>();
  for (const s of sections) {
    s.finish();
    root.add(s.group);
  }
  const find = (id: SectionId) => {
    const found = sections.find((s) => s.id === id);
    if (!found) throw new Error(`No vehicle section named ${id}`);
    return found;
  };
  const ring = find("hotStage").group;
  const vents = ventRing(TRUSS_BAYS, SECTION_SPAN.hotStage[0] + 1.05, TAU / TRUSS_BAYS / 2);
  ring.add(vents.group);
  let stacked = true;

  return {
    root,
    anchors: createAnchors(find, ship),
    labels: createLabels(find, ship, booster),
    flames: [booster.flame, ship.flame],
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
      for (const s of sections) s.update(f, enclosed.get(s.id) ?? false);
      booster.update(f);
      const gap = sectionLift("shipAft", f.explode, f.stageSep) - sectionLift("hotStage", f.explode, f.stageSep);
      vents.update(stacked ? f.shipPlume * (1 - stage(gap, 0, 3.5)) : 0, f.time);
      ship.update(f, stacked ? gap : Infinity);
    },
  };
}
