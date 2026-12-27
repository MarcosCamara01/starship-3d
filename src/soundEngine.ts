import type { Viewer } from "./scene/viewer";
import { RATED } from "./simulation";
import { useArchive } from "./store";

const LEVEL = 0.8;
/** Seconds. Long enough to hide steps between updates, short enough to follow the throttle. */
const GLIDE = 0.09;
const UPDATE_EVERY = 0.05;
/** Slow motion runs at a tenth of the speed, but the roar would fall below hearing at that ratio. */
const SLOW_PITCH = 0.42;

interface Graph {
  context: AudioContext;
  master: GainNode;
  rumble: GainNode;
  rumbleFilter: BiquadFilterNode;
  roar: GainNode;
  roarFilter: BiquadFilterNode;
  crackle: GainNode;
  whine: GainNode;
  beds: AudioBufferSourceNode[];
  partials: { node: OscillatorNode; pump: "loxRpm" | "ch4Rpm"; ratio: number }[];
}

function noiseBuffer(context: AudioContext, seconds: number, fill: (out: Float32Array, rate: number) => void): AudioBuffer {
  const buffer = context.createBuffer(1, Math.floor(seconds * context.sampleRate), context.sampleRate);
  fill(buffer.getChannelData(0), context.sampleRate);
  return buffer;
}

function white(out: Float32Array): void {
  for (let i = 0; i < out.length; i++) out[i] = Math.random() * 2 - 1;
}

/** Sparse decaying pops, the tearing sound of a large exhaust. */
function pops(out: Float32Array, rate: number): void {
  let level = 0;
  for (let i = 0; i < out.length; i++) {
    if (Math.random() < 34 / rate) level = 0.25 + Math.random() * 0.75;
    out[i] = (Math.random() * 2 - 1) * level;
    level *= 1 - 260 / rate;
  }
}

function buildGraph(): Graph {
  const context = new AudioContext();
  const gain = (value: number, to: AudioNode): GainNode => {
    const node = context.createGain();
    node.gain.value = value;
    node.connect(to);
    return node;
  };
  const filter = (type: BiquadFilterType, frequency: number, q: number, to: AudioNode): BiquadFilterNode => {
    const node = context.createBiquadFilter();
    node.type = type;
    node.frequency.value = frequency;
    node.Q.value = q;
    node.connect(to);
    return node;
  };
  const loop = (buffer: AudioBuffer, ...to: AudioNode[]): AudioBufferSourceNode => {
    const node = context.createBufferSource();
    node.buffer = buffer;
    node.loop = true;
    to.forEach((target) => node.connect(target));
    node.start();
    return node;
  };

  const limiter = context.createDynamicsCompressor();
  limiter.threshold.value = -14;
  limiter.ratio.value = 8;
  limiter.connect(context.destination);
  const master = gain(0, limiter);

  const rumble = gain(0, master);
  const rumbleFilter = filter("lowpass", 90, 0.8, rumble);
  const roar = gain(0, master);
  const roarFilter = filter("bandpass", 380, 0.5, roar);
  const crackle = gain(0, master);
  const crackleFilter = filter("highpass", 900, 0.4, crackle);
  const whine = gain(0, master);
  const whineFilter = filter("lowpass", 3200, 0.3, whine);

  const beds = [
    loop(noiseBuffer(context, 3.7, white), rumbleFilter, roarFilter),
    loop(noiseBuffer(context, 5.3, pops), crackleFilter),
  ];
  const partials = (
    [
      ["loxRpm", 3, 0.5],
      ["ch4Rpm", 3, 0.34],
      ["ch4Rpm", 3.021, 0.26],
    ] as const
  ).map(([pump, ratio, level]) => {
    const node = context.createOscillator();
    node.type = "sine";
    node.frequency.value = 20;
    node.connect(gain(level, whineFilter));
    node.start();
    return { node, pump, ratio };
  });

  return { context, master, rumble, rumbleFilter, roar, roarFilter, crackle, whine, beds, partials };
}

/** Engine sound, synthesised from the same simulation frame that moves the models. */
export class SoundEngine {
  private graph: Graph | null = null;
  private lastUpdate = 0;
  private quietSince = 0;
  private readonly stops: (() => void)[];

  constructor(private readonly viewer: Viewer) {
    const onVisibility = () => {
      if (document.hidden) void this.graph?.context.suspend();
    };
    document.addEventListener("visibilitychange", onVisibility);
    this.stops = [
      // The store notifies synchronously, so the context is created inside the click that asked for it.
      useArchive.subscribe((s, before) => {
        if (!s.audio || before.audio) return;
        this.graph ??= buildGraph();
        void this.graph.context.resume();
      }),
      viewer.onFrame(() => this.update()),
      () => document.removeEventListener("visibilitychange", onVisibility),
    ];
  }

  dispose(): void {
    this.stops.forEach((stop) => stop());
    void this.graph?.context.close();
    this.graph = null;
  }

  private update(): void {
    const g = this.graph;
    if (!g || document.hidden) return;
    const seconds = performance.now() / 1000;
    if (seconds - this.lastUpdate < UPDATE_EVERY) return;
    this.lastUpdate = seconds;

    const { audio, bench } = useArchive.getState();
    const { power } = this.viewer.simulation.frame;
    const telemetry = this.viewer.simulation.telemetry();
    const wanted = audio && (bench.firing || telemetry.spool > 0);
    if (wanted) this.quietSince = seconds;
    if (seconds - this.quietSince > 0.6) {
      if (g.context.state === "running") void g.context.suspend();
      return;
    }
    if (g.context.state === "suspended") void g.context.resume();

    const now = g.context.currentTime;
    const glide = (param: AudioParam, value: number) => param.setTargetAtTime(value, now, GLIDE);
    const pitch = bench.slowMotion ? SLOW_PITCH : 1;
    const { spool } = telemetry;
    glide(g.master.gain, wanted ? LEVEL : 0);
    glide(g.rumble.gain, 1.5 * Math.sqrt(power));
    glide(g.rumbleFilter.frequency, (55 + 95 * power) * pitch);
    glide(g.roar.gain, 0.55 * power);
    glide(g.roarFilter.frequency, (220 + 380 * power) * pitch);
    glide(g.crackle.gain, 0.5 * power * power);
    glide(g.whine.gain, 0.03 * spool + 0.035 * power);
    for (const bed of g.beds) glide(bed.playbackRate, pitch);
    for (const { node, pump, ratio } of g.partials) {
      const rated = pump === "loxRpm" ? RATED.loxPumpRpm : RATED.ch4PumpRpm;
      const revolutions = Math.max(0.02 * rated, telemetry[pump]) / 60;
      glide(node.frequency, revolutions * ratio * pitch);
    }
  }
}
