import { useEffect, useRef, useState, type PointerEvent } from "react";
import { partNumber, PARTS, stepPart } from "../partsCatalog";
import { useArchive } from "../store";
import { PART_IDS, type Display, type PartId, type Placement } from "../types";
import {
  BenchSlider,
  BenchSwitch,
  DeployButton,
  EngineGroups,
  FireButton,
  IconButton,
  Segmented,
  type BenchSliderField,
  type BenchSwitchField,
} from "./controls";
import { useOccluder, usePhone, useText } from "./hooks";
import { Icon } from "./icons";
import { HandTurn, PropellantPath, Readouts } from "./telemetry";

const PLACEMENTS: readonly Placement[] = ["context", "isolated"];
const DISPLAYS: readonly Display[] = ["closed", "cutaway", "exploded"];

/** Bench controls that move the open part. */
const PART_BENCH: Partial<Record<PartId, { sliders?: readonly BenchSliderField[]; switches?: readonly BenchSwitchField[] }>> = {
  fwdFlaps: { sliders: ["flaps"] },
  aftFlaps: { sliders: ["flaps"] },
  flapDrive: { sliders: ["flaps"] },
  tps: { switches: ["thermal"] },
  hotStage: { sliders: ["stageSep"] },
  gridFin: { sliders: ["gridFins"] },
  shipEngineBay: { sliders: ["throttle", "gimbal"], switches: ["gimbalSweep"] },
  rvac: { sliders: ["throttle"], switches: ["slowMotion"] },
  cluster: { sliders: ["throttle"], switches: ["gimbalSweep"] },
  raptor3: { sliders: ["throttle", "gimbal"], switches: ["slowMotion"] },
  turbopump: { sliders: ["throttle"], switches: ["slowMotion"] },
  preburners: { sliders: ["throttle"], switches: ["slowMotion"] },
  chamber: { sliders: ["throttle"], switches: ["slowMotion"] },
  nozzle: { sliders: ["throttle"], switches: ["slowMotion"] },
  tvc: { sliders: ["gimbal"], switches: ["gimbalSweep"] },
};

/** Drag the header down to dismiss. Follows the finger 1:1, resists upwards, and closes on distance or a flick. */
function useDragToDismiss(enabled: boolean, onDismiss: () => void) {
  const panel = useRef<HTMLDivElement>(null);
  const drag = useRef<{ pointer: number; start: number; y: number; at: number; velocity: number } | null>(null);

  const release = (e: PointerEvent, cancelled: boolean) => {
    const d = drag.current;
    const el = panel.current;
    if (!d || !el || e.pointerId !== d.pointer) return;
    drag.current = null;
    el.classList.remove("is-dragging");
    el.style.transform = "";
    const travel = d.y - d.start;
    const velocity = e.timeStamp - d.at > 80 ? 0 : d.velocity;
    if (!cancelled && travel > 8 && (velocity > 0.45 || travel > el.offsetHeight * 0.4)) onDismiss();
  };

  const handlers = {
    onPointerDown(e: PointerEvent) {
      const el = panel.current;
      if (!enabled || drag.current || !e.isPrimary || !el || (e.target as Element).closest("button")) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      // Catch a sheet that is still settling where it is now.
      const offset = new DOMMatrix(getComputedStyle(el).transform).m42;
      drag.current = { pointer: e.pointerId, start: e.clientY - offset, y: e.clientY, at: e.timeStamp, velocity: 0 };
      el.style.transform = `translateY(${offset}px)`;
      el.classList.add("is-dragging");
    },
    onPointerMove(e: PointerEvent) {
      const d = drag.current;
      if (!d || e.pointerId !== d.pointer || !panel.current) return;
      const dt = Math.max(1, e.timeStamp - d.at);
      d.velocity = 0.7 * ((e.clientY - d.y) / dt) + 0.3 * d.velocity;
      d.y = e.clientY;
      d.at = e.timeStamp;
      const travel = d.y - d.start;
      panel.current.style.transform = `translateY(${travel > 0 ? travel : -Math.sqrt(-travel)}px)`;
    },
    onPointerUp: (e: PointerEvent) => release(e, false),
    onPointerCancel: (e: PointerEvent) => release(e, true),
  };
  return { panel, handlers };
}

export function PartSheet() {
  const { ui, parts } = useText();
  const phone = usePhone();
  const part = useArchive((s) => s.part);
  const { openPart, closePart, setPart, setOverlay } = useArchive.getState();
  // Keeps the last plate on screen while the sheet slides away.
  const [shown, setShown] = useState(part);
  if (part && part !== shown) setShown(part);

  const open = part !== null;
  const title = useRef<HTMLHeadingElement>(null);
  const { panel, handlers } = useDragToDismiss(phone && open, closePart);
  const occluder = useOccluder(open ? (phone ? "bottom" : "right") : undefined);

  useEffect(() => {
    if (!open) return;
    const opener = document.activeElement;
    title.current?.focus({ preventScroll: true });
    return () => {
      const within = document.activeElement === document.body || panel.current?.contains(document.activeElement);
      // The opener may be a hotspot, which the viewer shows again on its next frames.
      if (within && opener instanceof HTMLElement) setTimeout(() => opener.focus({ preventScroll: true }), 60);
    };
  }, [open, panel]);

  // A new plate replaces the scroll area, and focus that was inside it falls back to the body.
  const plateId = shown?.id;
  useEffect(() => {
    if (open && document.activeElement === document.body) title.current?.focus({ preventScroll: true });
  }, [open, plateId]);

  if (!shown) return null;
  const { id, placement, display } = shown;
  const plate = PARTS[id];
  const text = parts[id];
  const bench = PART_BENCH[id];
  return (
    <aside className={`sheet${open ? " is-open" : ""}`} aria-label={text.title} {...occluder}>
      <div className="card sheet-panel" ref={panel}>
        <div className={`sheet-head${plate.propellantPath ? " has-fire" : ""}`} {...handlers}>
          <button type="button" className="quiet sheet-index" onClick={() => setOverlay("index")}>
            <Icon name="index" />
            <span>{ui.partsIndex}</span>
          </button>
          <div className="sheet-nav">
            <IconButton label={ui.previousPart} icon="previous" onClick={() => openPart(stepPart(id, -1))} />
            <IconButton label={ui.nextPart} icon="next" onClick={() => openPart(stepPart(id, 1))} />
            <IconButton label={ui.close} icon="close" onClick={closePart} />
          </div>
        </div>
        {plate.propellantPath && (
          <div className="sheet-fire">
            <FireButton />
          </div>
        )}

        <div className="sheet-scroll" key={id}>
          <p className="sheet-plate">
            <span>
              <b>{partNumber(id)}</b> / {PART_IDS.length}
            </span>
            <span className="eyebrow">{ui.categories[plate.category]}</span>
          </p>
          <h2 ref={title} tabIndex={-1}>
            {text.title}
          </h2>
          <p className="sheet-summary">{text.summary}</p>

          <div className="sheet-views">
            <Segmented
              label={ui.groups.placement}
              options={PLACEMENTS}
              names={ui.placements}
              value={placement}
              onChange={(next) => setPart({ placement: next })}
            />
            <Segmented
              label={ui.groups.display}
              options={DISPLAYS}
              names={ui.displays}
              value={display}
              onChange={(next) => setPart({ display: next })}
            />
          </div>

          {plate.propellantPath && <Readouts live={open} />}
          {id === "cluster" && <EngineGroups />}
          {id === "pez" && (
            <div className="sheet-fire">
              <DeployButton />
            </div>
          )}
          {(bench || plate.handTurn) && (
            <div className="sheet-bench">
              {plate.handTurn && <HandTurn live={open} />}
              {bench?.sliders?.map((field) => <BenchSlider key={field} field={field} />)}
              {bench?.switches?.map((field) => <BenchSwitch key={field} field={field} />)}
            </div>
          )}
          {plate.propellantPath && <PropellantPath live={open} />}

          <div className="sheet-body">
            {text.body.map((paragraph) => (
              <p key={paragraph}>{paragraph}</p>
            ))}
          </div>

          <h3 className="heading">{ui.specifications}</h3>
          <dl className="specs">
            {text.specs.map(([label, value]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>

          <h3 className="heading">{ui.relatedParts}</h3>
          <div className="related">
            {plate.related.map((other) => (
              <button key={other} type="button" className="part-row" onClick={() => openPart(other)}>
                <span className="row-body">
                  <span className="mono">{partNumber(other)}</span>
                  {parts[other].title}
                </span>
                <Icon name="next" />
              </button>
            ))}
          </div>
          <p className="sheet-note">{ui.illustrative}</p>
        </div>
      </div>
    </aside>
  );
}
