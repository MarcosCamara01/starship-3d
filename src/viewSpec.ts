import { BOOSTER_SECTIONS, SHIP_SECTIONS } from "./dimensions";
import { PARTS } from "./partsCatalog";
import type { PoseTarget } from "./simulation";
import type { ArchiveState } from "./store";
import { PART_IDS, SECTION_IDS, type AssemblyId, type Display, type InteriorView, type PartId, type SectionId } from "./types";

export type CameraSpec =
  /** Frame everything visible. */
  | { kind: "fit"; azimuth: number; elevation: number }
  /** Frame a part's anchor on the vehicle, or its focus group inside an assembly. */
  | { kind: "part"; part: PartId; cut: boolean }
  /** Use the assembly's own preferred direction. */
  | { kind: "assembly" }
  | { kind: "inside"; view: InteriorView };

export type StageSpec =
  | { kind: "vehicle"; sections: readonly SectionId[] }
  | { kind: "assembly"; id: AssemblyId };

/** Everything the viewport needs, derived from UI state in one place. */
export interface ViewSpec {
  stage: StageSpec;
  pose: PoseTarget;
  camera: CameraSpec;
  /** A new key flies the camera; the same key leaves the visitor's viewpoint alone. */
  key: string;
}

const displayPose = (display: Display) => ({
  cut: display === "cutaway" ? 1 : 0,
  explode: display === "exploded" ? 1 : 0,
});

const FOCUS_SECTIONS = { stack: SECTION_IDS, ship: SHIP_SECTIONS, booster: BOOSTER_SECTIONS } as const;

/** Three-quarter view: the shield, both flap pairs and the grid fins, with bare steel on the far edge. */
const EXTERIOR_AZIMUTH = 42;
/** Looks past the lifted leeward panels into the open side. */
const EXPLODED_AZIMUTH = 139;

/** The interstage and the booster would hide these engines and keep them from firing. */
const SHIP_ENGINE_PARTS: readonly PartId[] = ["shipEngineBay", "rvac"];

/** Parts that go through re-entry. With the heat on, the ship shows alone. */
const ON_SHIP: readonly PartId[] = PART_IDS.slice(0, PART_IDS.indexOf("rvac") + 1);

type Scene = Omit<ViewSpec, "pose"> & { cut: number; explode: number };

function resolveScene(s: ArchiveState): Scene {
  if (s.part) {
    const { id, placement, display } = s.part;
    const { isolated } = PARTS[id];
    const key = `part:${id}:${placement}:${display}`;
    if (placement === "context") {
      const alone = (s.bench.thermal && ON_SHIP.includes(id)) || SHIP_ENGINE_PARTS.includes(id);
      return {
        stage: { kind: "vehicle", sections: alone ? SHIP_SECTIONS : SECTION_IDS },
        camera: { kind: "part", part: id, cut: display === "cutaway" },
        key: alone ? `${key}:ship` : key,
        ...displayPose(display),
      };
    }
    if (isolated.kind === "sections") {
      const closedAzimuth = id === "aftFlaps" || id === "fwdFlaps" ? EXTERIOR_AZIMUTH : 128;
      const azimuth = { closed: closedAzimuth, cutaway: 160, exploded: EXPLODED_AZIMUTH }[display];
      return {
        stage: { kind: "vehicle", sections: isolated.ids },
        camera: { kind: "fit", azimuth, elevation: 12 },
        key,
        ...displayPose(display),
      };
    }
    return {
      stage: { kind: "assembly", id: isolated.id },
      camera: { kind: "part", part: id, cut: display === "cutaway" },
      key,
      ...displayPose(display),
    };
  }

  switch (s.tab) {
    case "exterior":
      return {
        stage: { kind: "vehicle", sections: FOCUS_SECTIONS[s.focus] },
        camera: { kind: "fit", azimuth: EXTERIOR_AZIMUTH, elevation: 6 },
        key: `exterior:${s.focus}`,
        cut: 0,
        explode: 0,
      };
    case "interior":
      return {
        stage: { kind: "vehicle", sections: SHIP_SECTIONS },
        camera: { kind: "inside", view: s.interior },
        key: `interior:${s.interior}`,
        cut: 1,
        explode: 0,
      };
    case "mechanics":
      return {
        stage: { kind: "assembly", id: s.mechanics.view },
        camera: { kind: "assembly" },
        key: `mechanics:${s.mechanics.view}:${s.mechanics.cutaway ? "cutaway" : "closed"}`,
        cut: s.mechanics.cutaway ? 1 : 0,
        explode: 0,
      };
    case "exploded":
      return {
        stage: { kind: "vehicle", sections: FOCUS_SECTIONS[s.explodedFocus] },
        camera: { kind: "fit", azimuth: EXPLODED_AZIMUTH, elevation: 9 },
        key: `exploded:${s.explodedFocus}`,
        cut: 0,
        explode: s.separation,
      };
    case "controls":
      return {
        stage: { kind: "vehicle", sections: s.bench.thermal ? SHIP_SECTIONS : SECTION_IDS },
        camera: { kind: "fit", azimuth: EXTERIOR_AZIMUTH, elevation: 6 },
        key: s.bench.thermal ? "controls:ship" : "controls",
        cut: 0,
        explode: 0,
      };
    default: {
      const unreachable: never = s.tab;
      return unreachable;
    }
  }
}

export function resolveView(s: ArchiveState): ViewSpec {
  const { cut, explode, ...scene } = resolveScene(s);
  const { stage } = scene;
  const sections = stage.kind === "vehicle" ? stage.sections : [];
  const shipOnBooster = sections.includes("hotStage") && sections.includes("shipAft");
  const separates = shipOnBooster || (stage.kind === "assembly" && stage.id === "hotStage");
  return {
    ...scene,
    pose: {
      cut,
      explode,
      stageSep: separates ? s.bench.stageSep : 0,
      boosterPlume: sections.includes("boosterAft"),
      shipPlume: sections.includes("shipAft"),
      shipOnBooster,
      thermal: s.bench.thermal && (stage.kind === "assembly"
        ? stage.id === "tps"
        : !sections.some((id) => BOOSTER_SECTIONS.includes(id))),
      engineGroup: s.engineGroup,
    },
  };
}
