// Nominal capacity between dome surfaces, including Ship headers. Densities in t/m³.
import { DOME_HEIGHT, DOWNCOMER_RADIUS, HEADER, LOX_FLOOR, RADIUS, SECTION_SPAN, WALL } from "../src/dimensions.ts";

const RHO = { lox: 1.2, ch4: 0.445 };
const area = Math.PI * (RADIUS - WALL) ** 2;
const dome = (2 / 3) * area * DOME_HEIGHT;
const ball = ({ r }) => (4 / 3) * Math.PI * r ** 3;

function report(name, lox, ch4, target) {
  const oxygen = lox * RHO.lox;
  const methane = ch4 * RHO.ch4;
  const ratio = oxygen / methane;
  const total = oxygen + methane;
  console.log(`${name}: ${oxygen.toFixed(1)} t LOX + ${methane.toFixed(1)} t CH4 = ${total.toFixed(1)} t (plate ${target} t), O/F ${ratio.toFixed(3)}`);
  if (Math.abs(total / target - 1) > 0.01 || Math.abs(ratio / 3.6 - 1) > 0.01) process.exitCode = 1;
}

const headers = { lox: ball(HEADER.lox), ch4: ball(HEADER.ch4) };
report("Headers", headers.lox, headers.ch4, 34.5);
for (const stage of ["ship", "booster"]) {
  const [, common] = SECTION_SPAN[stage + "Lox"];
  const [, ceiling] = SECTION_SPAN[stage + "Ch4"];
  const barrel = common - LOX_FLOOR[stage];
  const r = DOWNCOMER_RADIUS[stage];
  // Integrate the pipe through both ellipsoidal caps up to their intersection with the pipe.
  const capFraction = 1 - (1 - (r / (RADIUS - WALL)) ** 2) ** 1.5;
  const lox = (area - Math.PI * r ** 2) * barrel + 2 * dome * (1 - capFraction);
  const ch4 = (ceiling - common) * area;
  if (stage === "ship") report(stage, lox + headers.lox, ch4 + headers.ch4, 1500);
  else report(stage, lox, ch4, 3250);
}
