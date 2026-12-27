import { useEffect } from "react";
import { stepPart } from "../partsCatalog";
import type { Viewer } from "../scene/viewer";
import { useArchive } from "../store";
import { TABS } from "../types";
import { resolveView } from "../viewSpec";
import { CameraControls } from "./CameraControls";
import { BenchPanel, Dock } from "./Dock";
import { Header } from "./Header";
import { usePhone, ViewerContext } from "./hooks";
import { Overlays } from "./Overlays";
import { PartSheet } from "./PartSheet";
import { ThermalLegend } from "./ThermalLegend";

function runShortcut(key: string, viewer: Viewer): boolean {
  const s = useArchive.getState();
  const tab = TABS[Number(key) - 1];
  if (tab) {
    s.setTab(tab);
    return true;
  }
  switch (key) {
    case "f":
      s.setBench({ firing: !s.bench.firing });
      return true;
    case "h":
      useArchive.setState({ hotspots: !s.hotspots });
      return true;
    case "l":
      useArchive.setState({ labels: !s.labels });
      return true;
    case "i":
      s.setOverlay("index");
      return true;
    case "?":
      s.setOverlay("help");
      return true;
    case "0":
      viewer.frame();
      return true;
    case "arrowleft":
    case "arrowright":
      if (s.part) s.openPart(stepPart(s.part.id, key === "arrowleft" ? -1 : 1));
      return s.part !== null;
    case "escape":
      s.closePart();
      return true;
    default:
      return false;
  }
}

const isOpen = (select: HTMLSelectElement) => CSS.supports("selector(:open)") && select.matches(":open");

function useShortcuts(viewer: Viewer): void {
  useEffect(() => {
    // CSS drops transitions while the keyboard drives, so shortcuts respond at once.
    const root = document.documentElement;
    const onPointer = () => (root.dataset.input = "pointer");
    const onKey = (e: KeyboardEvent) => {
      root.dataset.input = "keyboard";
      if (e.repeat || e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || useArchive.getState().overlay) return;
      if (e.target instanceof HTMLSelectElement) {
        if (e.key === "Tab" || e.target.dataset.focusedBy !== "pointer" || isOpen(e.target)) return;
        // Clicked open and closed again without a choice. The next key is a shortcut, not a language.
        e.target.blur();
        e.preventDefault();
      }
      const input = e.target instanceof HTMLInputElement ? e.target : null;
      if (input && (input.type !== "range" || e.key.startsWith("Arrow"))) return;
      if (runShortcut(e.key.toLowerCase(), viewer)) e.preventDefault();
    };
    addEventListener("pointerdown", onPointer, true);
    addEventListener("keydown", onKey);
    return () => {
      removeEventListener("pointerdown", onPointer, true);
      removeEventListener("keydown", onKey);
    };
  }, [viewer]);
}

/** The group selector exists only for the cluster. Elsewhere every engine burns. */
function useEngineGroupReset(): void {
  const hasSelector = useArchive((s) => {
    const { stage } = resolveView(s);
    return s.part ? s.part.id === "cluster" : stage.kind === "assembly" && stage.id === "cluster";
  });
  useEffect(() => {
    if (!hasSelector) useArchive.setState({ engineGroup: "all" });
  }, [hasSelector]);
}

export function Interface({ viewer }: { viewer: Viewer }) {
  const phone = usePhone();
  const bench = useArchive((s) => s.tab === "controls" && !s.part);
  useShortcuts(viewer);
  useEngineGroupReset();
  return (
    <ViewerContext value={viewer}>
      <Header />
      <CameraControls />
      <ThermalLegend />
      {bench && !phone && <BenchPanel />}
      <Dock />
      <Overlays />
      <PartSheet />
    </ViewerContext>
  );
}
