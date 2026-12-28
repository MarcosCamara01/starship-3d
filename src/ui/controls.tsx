import type { CSSProperties, ReactNode, Ref } from "react";
import { MIN_THROTTLE, type BenchControls } from "../simulation";
import { useArchive } from "../store";
import type { EngineGroup } from "../types";
import { useFormats, useText } from "./hooks";
import { Icon, type IconName } from "./icons";

export function IconButton(props: {
  label: string;
  icon: IconName;
  onClick(): void;
  /** Set for toggles only. */
  pressed?: boolean;
  tip?: "below" | "right" | "left";
  shortcut?: string;
  className?: string;
}) {
  const { label, icon, onClick, pressed, tip, shortcut, className = "" } = props;
  return (
    <button type="button" className={`icon-button ${className}`} aria-label={label} aria-pressed={pressed} onClick={onClick}>
      <Icon name={icon} />
      {tip && (
        <span className={`tip tip-${tip}`} aria-hidden="true">
          {label}
          {shortcut && <kbd>{shortcut}</kbd>}
        </span>
      )}
    </button>
  );
}

export function Switch({ label, checked, onChange }: { label: string; checked: boolean; onChange(next: boolean): void }) {
  return (
    <button type="button" role="switch" aria-checked={checked} className="switch" onClick={() => onChange(!checked)}>
      <span>{label}</span>
      <span className="switch-track" aria-hidden="true">
        <span className="switch-knob" />
      </span>
    </button>
  );
}

export function Segmented<T extends string>(props: {
  label: string;
  options: readonly T[];
  names: Readonly<Record<T, string>>;
  value: T;
  onChange(value: T): void;
}) {
  return (
    <div className="segmented" role="group" aria-label={props.label}>
      {props.options.map((value) => (
        <button key={value} type="button" aria-pressed={value === props.value} onClick={() => props.onChange(value)}>
          {props.names[value]}
        </button>
      ))}
    </div>
  );
}

/** Where the red fill starts and ends, as fractions of the track. It grows from zero, so ± ranges fill from the middle. */
function sliderFill(value: number, min: number, max: number): CSSProperties {
  const at = (v: number) => (v - min) / (max - min);
  const zero = at(Math.min(max, Math.max(min, 0)));
  const from = Math.min(zero, at(value));
  return { "--from": from, "--length": Math.max(zero, at(value)) - from, "--cap": min < 0 ? 0 : 1 } as CSSProperties;
}

export function Slider(props: {
  label: string;
  min: number;
  max: number;
  step: number;
  value: number;
  format(value: number): string;
  onChange(value: number): void;
}) {
  const { label, min, max, step, value, format, onChange } = props;
  return (
    <label className="slider">
      <span className="slider-label">{label}</span>
      <SliderTrack style={sliderFill(value, min, max)}>
        <input
          type="range"
          min={min}
          max={max}
          step={step}
          value={value}
          aria-valuetext={format(value)}
          onChange={(e) => onChange(e.currentTarget.valueAsNumber)}
        />
      </SliderTrack>
      <output className="slider-value">{format(value)}</output>
    </label>
  );
}

/** A slider that moves on every frame takes `fill` and scales it directly, which skips the style pass of a variable. */
export function SliderTrack({ style, children, fill }: { style?: CSSProperties; children: ReactNode; fill?: Ref<HTMLSpanElement> }) {
  return (
    <span className="slider-track" style={style}>
      <span className="slider-rail">
        <span className="slider-fill" ref={fill} />
      </span>
      {children}
    </span>
  );
}

/** `scale` turns stored fractions into whole percents, so the thumb moves in steps of one. */
const BENCH_SLIDERS = {
  throttle: { min: MIN_THROTTLE * 100, max: 100, step: 1, scale: 100, format: "percent" },
  gimbal: { min: -8, max: 8, step: 0.5, scale: 1, format: "signedDegrees" },
  flaps: { min: 0, max: 90, step: 1, scale: 1, format: "degrees" },
  gridFins: { min: -25, max: 25, step: 1, scale: 1, format: "signedDegrees" },
  stageSep: { min: 0, max: 100, step: 1, scale: 100, format: "percent" },
} as const satisfies Partial<Record<keyof BenchControls, object>>;
export type BenchSliderField = keyof typeof BENCH_SLIDERS;

export function BenchSlider({ field }: { field: BenchSliderField }) {
  const { scale, format, ...range } = BENCH_SLIDERS[field];
  const label = useText().ui.bench[field];
  const write = useFormats()[format];
  const value = useArchive((s) => s.bench[field]);
  const setBench = useArchive((s) => s.setBench);
  return (
    <Slider
      {...range}
      label={label}
      format={(v) => write(v / scale)}
      value={Math.round(value * scale * 100) / 100}
      onChange={(next) =>
        // The sweep overrides a held angle, so taking the slider hands control back to it.
        setBench(field === "gimbal" ? { gimbal: next, gimbalSweep: false } : { [field]: next / scale })
      }
    />
  );
}

export type BenchSwitchField = Extract<keyof BenchControls, "slowMotion" | "gimbalSweep" | "thermal">;

export function BenchSwitch({ field, label }: { field: BenchSwitchField; label?: string }) {
  const { bench } = useText().ui;
  const checked = useArchive((s) => s.bench[field]);
  const setBench = useArchive((s) => s.setBench);
  return <Switch label={label ?? bench[field]} checked={checked} onChange={(next) => setBench({ [field]: next })} />;
}

export function FireButton() {
  const { ui } = useText();
  const firing = useArchive((s) => s.bench.firing);
  const setBench = useArchive((s) => s.setBench);
  return (
    <button type="button" className="fire" data-firing={firing || undefined} onClick={() => setBench({ firing: !firing })}>
      <Icon name={firing ? "stop" : "play"} />
      {firing ? ui.cutOff : ui.fire}
    </button>
  );
}

/** Each press sends one satellite out. A second press while one is leaving waits its turn. */
export function DeployButton() {
  const { ui } = useText();
  const deploy = useArchive((s) => s.deploy);
  return (
    <button type="button" className="fire" onClick={deploy}>
      <Icon name="play" />
      {ui.deploy}
    </button>
  );
}

const ENGINE_GROUPS: readonly EngineGroup[] = ["all", "center", "inner", "outer"];

export function EngineGroups() {
  const { ui } = useText();
  const value = useArchive((s) => s.engineGroup);
  return (
    <Segmented
      label={ui.groups.engineGroup}
      options={ENGINE_GROUPS}
      names={ui.engineGroups}
      value={value}
      onChange={(engineGroup) => useArchive.setState({ engineGroup })}
    />
  );
}

export function HotspotSwitch() {
  const { ui } = useText();
  const hotspots = useArchive((s) => s.hotspots);
  return <Switch label={ui.hotspots} checked={hotspots} onChange={(next) => useArchive.setState({ hotspots: next })} />;
}
