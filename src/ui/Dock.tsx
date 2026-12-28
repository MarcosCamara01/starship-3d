import { partNumber } from "../partsCatalog";
import { useArchive, type ArchiveState, type MechanicsView } from "../store";
import { TABS, type InteriorView, type PartId, type VehicleFocus } from "../types";
import { BenchSlider, BenchSwitch, EngineGroups, FireButton, HotspotSwitch, Segmented, Slider, Switch } from "./controls";
import { useFormats, useOccluder, usePhone, useText } from "./hooks";
import { Icon } from "./icons";

const VEHICLES: readonly VehicleFocus[] = ["stack", "ship", "booster"];
const EXPLODED: readonly ArchiveState["explodedFocus"][] = ["stack", "ship"];
const INTERIORS: readonly InteriorView[] = ["payload", "tanks", "engines"];
const ASSEMBLIES: readonly MechanicsView[] = ["raptor3", "cluster", "flapDrive"];

function MechanicsControls() {
  const { ui } = useText();
  const { view, cutaway } = useArchive((s) => s.mechanics);
  const setMechanics = useArchive((s) => s.setMechanics);
  const openPart = useArchive((s) => s.openPart);
  const firing = useArchive((s) => s.bench.firing);
  const plate: PartId = view;
  return (
    <>
      {view === "cluster" && (
        <div className="card bar">
          <EngineGroups />
          <i className="rule" />
          <BenchSwitch field="gimbalSweep" label={ui.gimbalTest} />
        </div>
      )}
      <div className="card bar">
        {/* The flap drive has no engine, so its own motion takes the place of the fire button. */}
        {view !== "flapDrive" || firing ? <FireButton /> : <BenchSlider field="flaps" />}
        <Switch label={ui.displays.cutaway} checked={cutaway} onChange={(next) => setMechanics({ cutaway: next })} />
        <button type="button" className="quiet" aria-label={ui.openPlate(partNumber(plate))} onClick={() => openPart(plate)}>
          <span>{ui.plate(partNumber(plate))}</span>
          <Icon name="next" />
        </button>
        <i className="rule bar-break" />
        <Segmented label={ui.groups.assembly} options={ASSEMBLIES} names={ui.assemblies} value={view} onChange={(next) => setMechanics({ view: next })} />
      </div>
    </>
  );
}

function ContextControls() {
  const { ui } = useText();
  const { percent } = useFormats();
  const tab = useArchive((s) => s.tab);
  const focus = useArchive((s) => s.focus);
  const explodedFocus = useArchive((s) => s.explodedFocus);
  const separation = useArchive((s) => s.separation);
  const interior = useArchive((s) => s.interior);
  const { setFocus, setExplodedFocus } = useArchive.getState();
  if (tab === "controls") return null;
  if (tab === "mechanics") return <MechanicsControls />;
  return (
    <div className="card bar">
      <FireButton />
      <HotspotSwitch />
      <i className="rule bar-break" />
      {tab === "exterior" && (
        <Segmented
          label={ui.groups.vehicle}
          options={VEHICLES}
          names={ui.vehicles}
          value={focus}
          onChange={setFocus}
        />
      )}
      {tab === "interior" && (
        <Segmented
          label={ui.groups.compartment}
          options={INTERIORS}
          names={ui.compartments}
          value={interior}
          onChange={(next) => useArchive.setState({ interior: next })}
        />
      )}
      {tab === "exploded" && (
        <>
          <Slider
            label={ui.separation}
            min={0}
            max={100}
            step={1}
            value={Math.round(separation * 100)}
            format={(v) => percent(v / 100)}
            onChange={(next) => useArchive.setState({ separation: next / 100 })}
          />
          <Segmented
            label={ui.groups.vehicle}
            options={EXPLODED}
            names={ui.vehicles}
            value={explodedFocus}
            onChange={setExplodedFocus}
          />
        </>
      )}
    </div>
  );
}

function BenchControlsList() {
  const { ui } = useText();
  const resetBench = useArchive((s) => s.resetBench);
  return (
    <>
      <div className="bench-head">
        <h2>{ui.testBench}</h2>
        <button type="button" className="quiet" onClick={resetBench}>
          <span>{ui.reset}</span>
        </button>
      </div>
      <FireButton />
      <section>
        <h3 className="heading">{ui.benchEngines}</h3>
        <BenchSlider field="throttle" />
        <BenchSwitch field="slowMotion" />
        <BenchSlider field="gimbal" />
        <BenchSwitch field="gimbalSweep" />
      </section>
      <section>
        <h3 className="heading">{ui.benchSurfaces}</h3>
        <BenchSlider field="flaps" />
        <BenchSlider field="gridFins" />
      </section>
      <section>
        <h3 className="heading">{ui.benchStaging}</h3>
        <BenchSlider field="stageSep" />
        <BenchSwitch field="thermal" />
        <HotspotSwitch />
      </section>
    </>
  );
}

/** Desktop only. The stack is tall, so the bench takes width and leaves it the full height. */
export function BenchPanel() {
  const { ui } = useText();
  return (
    <aside className="card bench bench-side" aria-label={ui.testBench} {...useOccluder("right")}>
      <BenchControlsList />
    </aside>
  );
}

export function Dock() {
  const { ui } = useText();
  const phone = usePhone();
  const tab = useArchive((s) => s.tab);
  const partOpen = useArchive((s) => s.part !== null);
  const setTab = useArchive((s) => s.setTab);
  const hidden = phone && partOpen;
  const beside = !phone && (partOpen || tab === "controls");
  return (
    <div className={`dock${hidden ? " is-hidden" : ""}${beside ? " is-beside" : ""}`} {...useOccluder(hidden ? undefined : "bottom")}>
      {!partOpen && <ContextControls />}
      {phone && !partOpen && tab === "controls" && (
        <div className="card bench bench-dock" role="group" aria-label={ui.testBench}>
          <BenchControlsList />
        </div>
      )}
      <nav className="card tabs" aria-label={ui.groups.views}>
        {TABS.map((id) => (
          <button key={id} type="button" aria-current={id === tab ? "page" : undefined} onClick={() => setTab(id)}>
            {ui.tabs[id]}
          </button>
        ))}
      </nav>
    </div>
  );
}
