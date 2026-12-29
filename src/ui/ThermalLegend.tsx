import { SHIP_SECTIONS } from "../dimensions";
import { useArchive } from "../store";
import { resolveView } from "../viewSpec";
import { useFormats, useOccluder, usePhone, useText } from "./hooks";

const TICKS = [1400, 1050, 700, 350, 20];

/** Colour key for the re-entry overlay. Shown only while something on stage wears it. */
export function ThermalLegend() {
  const { ui } = useText();
  const { integer } = useFormats();
  const shown = useArchive((s) => {
    const { stage, pose } = resolveView(s);
    if (!pose.thermal) return false;
    return stage.kind === "assembly" ? stage.id === "tps" : stage.sections.some((id) => SHIP_SECTIONS.includes(id));
  });
  // The vehicle is slender and clears the card; the wide tile stack has to make room.
  const beside = usePhone() ? "top" : "left";
  const occluder = useOccluder(useArchive((s) => s.part !== null) ? beside : undefined);
  if (!shown) return null;
  return (
    <figure className="card legend" aria-label={ui.surfaceTemperatureRange} {...occluder}>
      <figcaption>{ui.surfaceTemperature}</figcaption>
      <span className="legend-ramp" />
      <ol>
        {TICKS.map((t) => (
          <li key={t}>{integer(t)}</li>
        ))}
      </ol>
    </figure>
  );
}
