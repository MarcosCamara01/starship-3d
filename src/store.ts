import { create } from "zustand";
import { initialLocale, rememberLocale, type Locale } from "./i18n";
import { PARTS } from "./partsCatalog";
import type { BenchControls } from "./simulation";
import type {
  AssemblyId,
  Display,
  EngineGroup,
  InteriorView,
  PartId,
  Placement,
  Tab,
  VehicleFocus,
} from "./types";

export type MechanicsView = Extract<AssemblyId, "raptor3" | "cluster" | "flapDrive">;
export type Theme = "dark" | "light";
export type Overlay = "index" | "help" | "info";

export interface OpenPart {
  id: PartId;
  placement: Placement;
  display: Display;
}

export interface ArchiveState {
  theme: Theme;
  locale: Locale;
  tab: Tab;
  /** Exterior pills. */
  focus: VehicleFocus;
  /** Exploded selector. */
  explodedFocus: Exclude<VehicleFocus, "booster">;
  /** 0 to 1 */
  separation: number;
  interior: InteriorView;
  interiorLight: boolean;
  mechanics: { view: MechanicsView; cutaway: boolean };
  /** The inspector sheet. While open it decides what the viewport shows. */
  part: OpenPart | null;
  overlay: Overlay | null;
  hotspots: boolean;
  labels: boolean;
  engineGroup: EngineGroup;
  bench: BenchControls;

  setTheme(theme: Theme): void;
  setLocale(locale: Locale): void;
  setTab(tab: Tab): void;
  setFocus(focus: VehicleFocus): void;
  setExplodedFocus(focus: ArchiveState["explodedFocus"]): void;
  openPart(id: PartId): void;
  closePart(): void;
  setPart(patch: Partial<Omit<OpenPart, "id">>): void;
  setMechanics(patch: Partial<ArchiveState["mechanics"]>): void;
  setOverlay(overlay: Overlay | null): void;
  setBench(patch: Partial<BenchControls>): void;
  resetBench(): void;
  /** Queue one satellite, and show the dispenser that throws it. */
  deploy(): void;
}

const REST: BenchControls = {
  firing: false,
  throttle: 1,
  slowMotion: false,
  gimbal: 0,
  gimbalSweep: false,
  flaps: 0,
  gridFins: 0,
  stageSep: 0,
  thermal: false,
  deployments: 0,
};

/** Plain values are set with `useArchive.setState({ focus: "ship" })`; actions exist where a rule applies. */
export const useArchive = create<ArchiveState>()((set) => ({
  theme: document.documentElement.dataset.theme === "light" ? "light" : "dark",
  locale: initialLocale(),
  tab: "exterior",
  focus: "stack",
  explodedFocus: "stack",
  separation: 0.8,
  interior: "payload",
  interiorLight: true,
  mechanics: { view: "raptor3", cutaway: true },
  part: null,
  overlay: null,
  hotspots: true,
  labels: false,
  engineGroup: "all",
  bench: REST,

  setTheme: (theme) => {
    const root = document.documentElement;
    root.dataset.theme = theme;
    const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    if (meta) meta.content = getComputedStyle(root).getPropertyValue("--page").trim();
    try {
      localStorage.setItem("starship.theme", theme);
    } catch {
      // Keep the choice for this visit when storage is blocked.
    }
    set({ theme });
  },
  setLocale: (locale) => {
    rememberLocale(locale);
    set({ locale });
  },
  setTab: (tab) => set({ tab, part: null, overlay: null }),
  // Only a ship on its own re-enters, so the heat and a view with the booster exclude each other.
  setFocus: (focus) => set((s) => ({ focus, bench: focus === "ship" ? s.bench : { ...s.bench, thermal: false } })),
  setExplodedFocus: (explodedFocus) =>
    set((s) => ({ explodedFocus, bench: explodedFocus === "ship" ? s.bench : { ...s.bench, thermal: false } })),
  openPart: (id) => set({ part: { id, ...PARTS[id].open }, overlay: null }),
  closePart: () => set({ part: null }),
  setPart: (patch) => set((s) => (s.part ? { part: { ...s.part, ...patch } } : {})),
  setMechanics: (patch) => set((s) => ({ mechanics: { ...s.mechanics, ...patch } })),
  setOverlay: (overlay) => set({ overlay }),
  setBench: (patch) =>
    set((s) => ({
      ...(patch.thermal ? { focus: "ship", explodedFocus: "ship" } : {}),
      // Staging needs both stages in view.
      bench: { ...s.bench, ...(patch.stageSep ? { thermal: false } : {}), ...patch },
    })),
  resetBench: () => set((s) => ({ bench: { ...REST, firing: s.bench.firing, deployments: s.bench.deployments } })),
  deploy: () =>
    set((s) => ({
      ...(s.part?.id === "pez" ? { part: { ...s.part, placement: "isolated" } } : {}),
      bench: { ...s.bench, deployments: s.bench.deployments + 1 },
    })),
}));
