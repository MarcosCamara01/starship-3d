import type { Locale } from "./i18n";
import type { BenchControls } from "./simulation";
import { useArchive, type ArchiveState, type MechanicsView, type Overlay } from "./store";
import type { Display, InteriorView, PartId, VehicleFocus } from "./types";

/** What the viewport shows outside the inspector. Each tab reports only the selector it has. */
type ViewProperties =
  | { tab: "exterior"; focus: VehicleFocus; thermal: boolean }
  | { tab: "exploded"; focus: Exclude<VehicleFocus, "booster">; thermal: boolean }
  | { tab: "interior"; interior: InteriorView; thermal: boolean }
  | { tab: "mechanics"; assembly: MechanicsView; cutaway: boolean; thermal: boolean }
  | { tab: "controls"; thermal: boolean };

/** Switches, plus the staging slider read as separated or not. Continuous sliders send nothing. */
const SIMULATION_CONTROLS = {
  firing: (bench: BenchControls) => bench.firing,
  slow_motion: (bench: BenchControls) => bench.slowMotion,
  gimbal_sweep: (bench: BenchControls) => bench.gimbalSweep,
  stage_separation: (bench: BenchControls) => bench.stageSep > 0,
};
type SimulationControl = keyof typeof SIMULATION_CONTROLS;

const OVERLAYS = { index: "parts_index", help: "help", info: "info" } as const satisfies Record<Overlay, string>;

type AnalyticsEvents = {
  view_changed: ViewProperties;
  part_inspected: { part_id: PartId; mode: "in_context" | "isolated"; display: Display };
  overlay_opened: { overlay: (typeof OVERLAYS)[Overlay] | "fullscreen" };
  language_changed: { language: Locale; previous_language: Locale };
  simulation_changed: { control: SimulationControl; enabled: boolean };
  satellite_deployed: Record<string, never>;
};

function viewOf(s: ArchiveState): ViewProperties {
  const thermal = s.bench.thermal;
  switch (s.tab) {
    case "exterior":
      return { tab: s.tab, focus: s.focus, thermal };
    case "exploded":
      return { tab: s.tab, focus: s.explodedFocus, thermal };
    case "interior":
      return { tab: s.tab, interior: s.interior, thermal };
    case "mechanics":
      return { tab: s.tab, assembly: s.mechanics.view, cutaway: s.mechanics.cutaway, thermal };
    case "controls":
      return { tab: s.tab, thermal };
  }
}

const controls = Object.keys(SIMULATION_CONTROLS) as SimulationControl[];

export function subscribeEvents(emit: <E extends keyof AnalyticsEvents>(event: E, properties: AnalyticsEvents[E]) => void) {
  const unsubscribe = useArchive.subscribe((s, prev) => {
    if (
      s.tab !== prev.tab ||
      s.bench.thermal !== prev.bench.thermal ||
      (s.tab === "exterior" && s.focus !== prev.focus) ||
      (s.tab === "exploded" && s.explodedFocus !== prev.explodedFocus) ||
      (s.tab === "interior" && s.interior !== prev.interior) ||
      (s.tab === "mechanics" &&
        (s.mechanics.view !== prev.mechanics.view || s.mechanics.cutaway !== prev.mechanics.cutaway))
    ) {
      emit("view_changed", viewOf(s));
    }

    const part = s.part;
    if (part && (part.id !== prev.part?.id || part.placement !== prev.part.placement || part.display !== prev.part.display)) {
      emit("part_inspected", {
        part_id: part.id,
        mode: part.placement === "context" ? "in_context" : "isolated",
        display: part.display,
      });
    }

    if (s.overlay && s.overlay !== prev.overlay) emit("overlay_opened", { overlay: OVERLAYS[s.overlay] });

    if (s.locale !== prev.locale) emit("language_changed", { language: s.locale, previous_language: prev.locale });

    for (const control of controls) {
      const read = SIMULATION_CONTROLS[control];
      const enabled = read(s.bench);
      if (enabled !== read(prev.bench)) emit("simulation_changed", { control, enabled });
    }

    if (s.bench.deployments > prev.bench.deployments) emit("satellite_deployed", {});
  });

  const onFullscreen = () => {
    if (document.fullscreenElement) emit("overlay_opened", { overlay: "fullscreen" });
  };
  document.addEventListener("fullscreenchange", onFullscreen);

  return () => {
    unsubscribe();
    document.removeEventListener("fullscreenchange", onFullscreen);
  };
}
