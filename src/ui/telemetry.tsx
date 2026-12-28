import { useEffect, useRef, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { CH4_SPEED_RATIO } from "../simulation";
import type { PoseTarget } from "../simulation";
import { useArchive, type ArchiveState } from "../store";
import { resolveView } from "../viewSpec";
import { SliderTrack } from "./controls";
import { enginesInView, useFormats, useFrame, useText, useViewer } from "./hooks";

function write(el: HTMLElement | null, text: string): void {
  if (el && el.textContent !== text) el.textContent = text;
}

/** Four live values. Writes straight to the DOM, so a burn costs no React renders. */
export function Readouts({ live }: { live: boolean }) {
  const { ui } = useText();
  const { integer } = useFormats();
  const viewer = useViewer();
  const [ship, setShip] = useState(false);
  const [centerOnly, setCenterOnly] = useState(false);
  const { count, thrust } = useArchive(useShallow((s) => enginesInView(s, { ship, centerOnly })));
  const chamber = useRef<HTMLSpanElement>(null);
  const force = useRef<HTMLSpanElement>(null);
  const lox = useRef<HTMLSpanElement>(null);
  const ch4 = useRef<HTMLSpanElement>(null);

  const seen = useRef<{ state?: ArchiveState; pose?: PoseTarget; readings: readonly unknown[] }>({ readings: [] });

  useFrame(({ power, stageSep }) => {
    if (!live) return;
    const last = seen.current;
    const state = useArchive.getState();
    if (state !== last.state || !last.pose) {
      last.state = state;
      last.pose = resolveView(state).pose;
    }
    // Everything the readouts say follows from these. At rest none of them moves.
    const readings = [last.pose, power, viewer.simulation.frame.spool, stageSep, count, thrust, ui];
    if (readings.every((value, i) => value === last.readings[i])) return;
    last.readings = readings;
    const burning = viewer.simulation.burning(last.pose);
    setShip(burning.ship);
    setCenterOnly(burning.centerOnly);
    const t = viewer.simulation.telemetry();
    write(chamber.current, integer(t.chamberBar));
    write(force.current, integer(t.thrustTf * thrust));
    write(lox.current, integer(Math.round(t.loxRpm / 10) * 10));
    write(ch4.current, integer(Math.round(t.ch4Rpm / 10) * 10));
  });

  const cells = [
    { label: ui.chamber, ref: chamber, unit: "bar" },
    { label: count > 1 ? `${ui.thrust} ×${count}` : ui.thrust, ref: force, unit: "tf" },
    { label: ui.loxPump, ref: lox, unit: ui.rpm },
    { label: ui.ch4Pump, ref: ch4, unit: ui.rpm },
  ];
  return (
    <dl className="readouts">
      {cells.map(({ label, ref, unit }) => (
        <div key={unit + label}>
          <dt>{label}</dt>
          <dd>
            <span ref={ref}>0</span> <small>{unit}</small>
          </dd>
        </div>
      ))}
    </dl>
  );
}

export function HandTurn({ live }: { live: boolean }) {
  const { ui } = useText();
  const format = useFormats();
  const viewer = useViewer();
  const input = useRef<HTMLInputElement>(null);
  const fill = useRef<HTMLSpanElement>(null);
  const output = useRef<HTMLOutputElement>(null);
  const shown = useRef(-1);
  const held = useRef(false);

  const hold = (on: boolean) => {
    held.current = on;
    viewer.simulation.shaftHeld = on;
  };
  // The plate can change under a finger that is still down.
  useEffect(() => () => void (viewer.simulation.shaftHeld = false), [viewer]);

  const show = (degrees: number) => {
    shown.current = degrees;
    if (fill.current) fill.current.style.transform = `scaleX(${degrees / 360})`;
    write(output.current, format.degrees(degrees));
  };

  useFrame(() => {
    if (!live || held.current || !input.current) return;
    const degrees = Math.floor(viewer.simulation.telemetry().shaftDegrees + 0.01);
    // At rest a full turn reads 0, so keep the 360 that the visitor just set.
    if (degrees === shown.current % 360) return;
    input.current.value = String(degrees);
    show(degrees);
  });

  return (
    <label className="slider slider-stacked">
      <span className="slider-label">{ui.handTurn}</span>
      <SliderTrack fill={fill}>
        <input
          ref={input}
          type="range"
          min={0}
          max={360}
          step={1}
          defaultValue={0}
          onPointerDown={() => hold(true)}
          onPointerUp={() => hold(false)}
          onPointerCancel={() => hold(false)}
          onInput={(e) => {
            const degrees = e.currentTarget.valueAsNumber;
            show(degrees);
            viewer.simulation.setShaftDegrees(Math.min(degrees, 359.999));
          }}
        />
      </SliderTrack>
      <output ref={output} className="slider-value">
        0°
      </output>
    </label>
  );
}

const CIRCUITS = [
  { y: 51, speed: 1, feed: "M31 51H39M52 38V31Q52 25 58 25H163Q169 25 169 31V41",
    gas: "M145 51H114M102 63V83Q102 91 110 91H220" },
  { y: 151, speed: CH4_SPEED_RATIO, feed: "M31 151H39M52 164V179Q52 185 58 185H315Q321 185 321 179V146",
    gas: "M145 151H114M102 139V119Q102 111 110 111H220" },
];
const COOLING = "M321 146Q321 142 316 140C291 132 278 119 263 116Q258 123 248 123H175Q169 123 169 129V141";
const CROSSFEED = "M135 25V45M135 57V85M135 97V105M135 117V129Q135 135 141 135H153V141" +
  "M123 185V157M123 145V117M123 105V97M123 85V73Q123 67 129 67H132M139 67H153V61";
const EXHAUST = "M275 101H326M280 94 326 83M280 108 326 119";
const STREAMS = CIRCUITS.map(({ feed, gas }) => feed + gas).join("");

export function PropellantPath({ live }: { live: boolean }) {
  const { path } = useText().ui;
  const flow = useRef<SVGGElement>(null);
  const impellers = useRef<(SVGGElement | null)[]>([]);
  const travelled = useRef(0);
  const lastTime = useRef(0);

  useFrame(({ time, power, shaftAngle }) => {
    travelled.current += (time - lastTime.current) * power;
    lastTime.current = time;
    const g = flow.current;
    if (!live || !g) return;
    g.style.strokeDashoffset = String(-((travelled.current * 34) % 9));
    g.style.opacity = String(Math.min(1, power * 1.4));
    const degrees = (shaftAngle * 180) / Math.PI;
    impellers.current.forEach((impeller, i) =>
      impeller?.setAttribute("transform", `rotate(${((degrees * CIRCUITS[i % CIRCUITS.length]!.speed) % 360).toFixed(1)})`),
    );
  });

  return (
    <figure className="path">
      <figcaption>
        <span className="eyebrow">{path.title}</span>
        <abbr title={path.fullFlow}>350 bar · FFSC</abbr>
      </figcaption>
      <svg viewBox="0 0 332 208" role="img" aria-label={path.description}>
        <path className="path-pipes" d={STREAMS} />
        <path stroke="var(--signal)" strokeWidth="4" strokeOpacity="0.65" d={COOLING} />
        <path className="path-cross" d={CROSSFEED} />
        <g ref={flow} className="path-flow">
          <path d={STREAMS + COOLING + EXHAUST} />
        </g>
        <g className="path-parts">
          {CIRCUITS.map(({ y }) => (
            <path key={y} d={`M63 ${y - 2}h30v4H63zM145 ${y}q0-10 10-10h24v20h-24q-10 0-10-10zM173 ${y - 10}v20`} />
          ))}
          {[52, 102].flatMap((x, rotor) => CIRCUITS.map(({ y }, i) => (
            <g key={`${x}-${y}`} transform={`translate(${x} ${y})`}>
              <circle r={rotor ? 12 : 13} />
              <g ref={(el) => { impellers.current[rotor * CIRCUITS.length + i] = el; }}>
                <path d={rotor
                  ? "M0-3L4-9M3 0L9 4M0 3L-4 9M-3 0L-9-4"
                  : "M0-3Q6-6 5-10M2.6 1.5Q8.2 5.2 11 1.2M-2.6 1.5Q-2.2 8.2-7 9"} />
              </g>
              <circle r="3" />
            </g>
          )))}
          <path d="M220 85H248Q257 85 263 93V109Q257 117 248 117H220ZM226 85V117" />
          <path className="path-bell" d="M263 93C281 90 300 76 315 66M263 109C281 112 300 126 315 136M315 66V136" />
        </g>
        <g fill="var(--ink)">
          <path d="M93 21l7 4-7 4zM130 47l-7 4 7 4zM130 147l-7 4 7 4zM201 87l7 4-7 4zM201 107l7 4-7 4zM93 181l7 4-7 4z" />
          <path fill="var(--signal)" d="M206 119l-7 4 7 4z" />
        </g>
        <g className="path-text">
          <text x="1" y="55">LOX</text>
          <text x="1" y="155">CH₄</text>
          <text x="52" y="13" textAnchor="middle">{path.turbopumps}</text>
          <text x="163" y="13" textAnchor="middle">{path.preburners}</text>
          <text x="94" y="78" textAnchor="end">{path.turbine}</text>
          <text x="94" y="131" textAnchor="end">{path.turbine}</text>
          <text x="238" y="76" textAnchor="middle">{path.chamber}</text>
          <text x="307" y="55" textAnchor="middle">{path.nozzle}</text>
          <text className="path-note" x="187" y="155">{path.fuelRich}</text>
          <text className="path-note" x="187" y="55">{path.loxRich}</text>
          <text x="321" y="203" textAnchor="end">{path.cooling}</text>
        </g>
      </svg>
    </figure>
  );
}
