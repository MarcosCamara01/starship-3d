import { createContext, use, useCallback, useEffect, useLayoutEffect, useRef, useSyncExternalStore } from "react";
import { BOOSTER_ENGINES, SHIP_ENGINES } from "../dimensions";
import { formatsFor, messagesFor, type Messages } from "../i18n";
import type { Viewer } from "../scene/viewer";
import { RATED, type Simulation } from "../simulation";
import { useArchive, type ArchiveState } from "../store";
import type { EngineGroup, SimFrame } from "../types";
import { resolveView } from "../viewSpec";

export const ViewerContext = createContext<Viewer | null>(null);

export function useViewer(): Viewer {
  const viewer = use(ViewerContext);
  if (!viewer) throw new Error("Interface rendered outside ViewerContext");
  return viewer;
}

export const useText = (): Messages => messagesFor(useArchive((s) => s.locale));

/** Numbers as the visitor's language writes them. `percent` takes a fraction. */
export function useFormats() {
  const { integer, percent, degrees, signedDegrees } = formatsFor(useArchive((s) => s.locale));
  return {
    integer: (v: number) => integer.format(v),
    percent: (v: number) => percent.format(v),
    degrees: (v: number) => `${degrees.format(v)}°`,
    // Intl writes a hyphen, which is narrower than the plus sign.
    signedDegrees: (v: number) => `${signedDegrees.format(v).replace("-", "−")}°`,
  };
}

/** Runs on every rendered frame. Write to refs in it, never to React state. */
export function useFrame(listener: (frame: SimFrame) => void): void {
  const viewer = useViewer();
  const latest = useRef(listener);
  useLayoutEffect(() => {
    latest.current = listener;
  });
  useEffect(() => viewer.onFrame((frame) => latest.current(frame)), [viewer]);
}

const phone = matchMedia("(width <= 760px) and (aspect-ratio <= 4/3)");
const watchPhone = (notify: () => void) => {
  phone.addEventListener("change", notify);
  return () => phone.removeEventListener("change", notify);
};
export const usePhone = (): boolean => useSyncExternalStore(watchPhone, () => phone.matches);

export type Edge = "top" | "bottom" | "left" | "right";

/** Spread on a panel that covers the viewport, so the model is centred in what is left. */
export function useOccluder(edge: Edge | undefined) {
  const viewer = useViewer();
  const ref = useCallback(
    (el: HTMLElement | null) => {
      if (!el) return;
      const observer = new ResizeObserver(() => viewer.invalidateLayout());
      observer.observe(el);
      return () => {
        observer.disconnect();
        viewer.invalidateLayout();
      };
    },
    [viewer],
  );
  useLayoutEffect(() => viewer.invalidateLayout(), [viewer, edge]);
  return { ref, "data-occludes": edge };
}

const GROUP_ENGINES: Record<EngineGroup, number> = {
  all: BOOSTER_ENGINES.center.count + BOOSTER_ENGINES.inner.count + BOOSTER_ENGINES.outer.count,
  center: BOOSTER_ENGINES.center.count,
  inner: BOOSTER_ENGINES.inner.count,
  outer: BOOSTER_ENGINES.outer.count,
};
const VACUUM = RATED.vacuumThrustTf / RATED.thrustTf;
/** A sea-level Raptor above the atmosphere, where the ship burns its three. */
const SEA_LEVEL_IN_VACUUM = RATED.seaLevelVacuumThrustTf / RATED.thrustTf;

/**
 * Engines that burn in the current view, and their thrust in units of one sea-level Raptor.
 * `ship` and `centerOnly` come from the simulation, because hot staging decides who burns.
 */
export function enginesInView(s: ArchiveState, { ship, centerOnly }: ReturnType<Simulation["burning"]>): { count: number; thrust: number } {
  const { stage, pose } = resolveView(s);
  if (stage.kind === "assembly") {
    if (stage.id === "raptor3" || stage.id === "turbopump") return { count: 1, thrust: 1 };
    if (stage.id === "rvac") return { count: 1, thrust: VACUUM };
    if (stage.id === "cluster") return { count: GROUP_ENGINES[s.engineGroup], thrust: GROUP_ENGINES[s.engineGroup] };
    return { count: 0, thrust: 0 };
  }
  const booster = pose.boosterPlume ? GROUP_ENGINES[centerOnly ? "center" : s.engineGroup] : 0;
  const { seaLevel, vacuum } = SHIP_ENGINES;
  if (ship && s.part?.id === "rvac") return { count: vacuum.count, thrust: vacuum.count * VACUUM };
  return {
    count: booster + (ship ? seaLevel.count + vacuum.count : 0),
    thrust: booster + (ship ? seaLevel.count * SEA_LEVEL_IN_VACUUM + vacuum.count * VACUUM : 0),
  };
}
