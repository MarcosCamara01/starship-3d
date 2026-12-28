// Nominal capacity between dome surfaces, including Ship headers. Densities in t/m³.
import { DOME_HEIGHT, DOWNCOMER_RADIUS, HEADER, LOX_FLOOR, RADIUS, SECTION_SPAN, shipOuterRadius, WALL } from "../src/dimensions.ts";

const RHO = { lox: 1.2, ch4: 0.445 };
const area = Math.PI * (RADIUS - WALL) ** 2;
const dome = (2 / 3) * area * DOME_HEIGHT;
/** The cone under the ogive, sliced, and the dome that closes it. */
function noseCone({ baseY, tipY, wallInset, domeRise }) {
  const inner = (y) => Math.max(0, shipOuterRadius(y) - wallInset);
  const slices = 4000;
  const step = (tipY - baseY) / slices;
  let volume = (2 / 3) * Math.PI * inner(baseY) ** 2 * domeRise;
  for (let i = 0; i < slices; i++) volume += Math.PI * inner(baseY + (i + 0.5) * step) ** 2 * step;
  return volume;
}
/** Three sealed grid-fin drives stand in the methane of the booster. */
const FIN_DRIVES = 3 * 1.4;
const ball = ({ r }) => (4 / 3) * Math.PI * r ** 3;

function report(name, lox, ch4, target) {
  const oxygen = lox * RHO.lox;
  const methane = ch4 * RHO.ch4;
  const ratio = oxygen / methane;
  const total = oxygen + methane;
  console.log(`${name}: ${oxygen.toFixed(1)} t LOX + ${methane.toFixed(1)} t CH4 = ${total.toFixed(1)} t (plate ${target} t), O/F ${ratio.toFixed(3)}`);
  if (Math.abs(total / target - 1) > 0.01 || Math.abs(ratio / 3.6 - 1) > 0.01) process.exitCode = 1;
}

const headers = { lox: noseCone(HEADER.loxCone), ch4: ball(HEADER.ch4) };
report("Headers", headers.lox, headers.ch4, 36.4);
for (const stage of ["ship", "booster"]) {
  const [, common] = SECTION_SPAN[stage + "Lox"];
  const [, ceiling] = SECTION_SPAN[stage === "ship" ? "shipCh4" : "boosterFwd"];
  const barrel = common - LOX_FLOOR[stage];
  const r = DOWNCOMER_RADIUS[stage];
  // Integrate the pipe through both ellipsoidal caps up to their intersection with the pipe.
  const capFraction = 1 - (1 - (r / (RADIUS - WALL)) ** 2) ** 1.5;
  const lox = (area - Math.PI * r ** 2) * barrel + 2 * dome * (1 - capFraction);
  const ch4 = (ceiling - common) * area;
  if (stage === "ship") report(stage, lox + headers.lox, ch4 + headers.ch4, 1600);
  else {
    // The wide methane tube is full too, from the sump to the common dome.
    const tube = Math.PI * (r - 0.04) ** 2 * (barrel + 1.9);
    report(stage, lox, ch4 + tube - FIN_DRIVES, 3650);
  }
}
