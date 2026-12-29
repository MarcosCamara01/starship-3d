import {
  Box3,
  CustomToneMapping,
  InstancedMesh,
  MathUtils,
  Mesh,
  OrthographicCamera,
  PCFShadowMap,
  PerspectiveCamera,
  PointLight,
  Quaternion,
  Scene,
  Sphere,
  Spherical,
  Vector3,
  WebGLRenderer,
  type Object3D,
  type WebGLRenderTarget,
} from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { messagesFor } from "../i18n";
import { Simulation } from "../simulation";
import { useArchive, type ArchiveState, type Theme } from "../store";
import { SECTION_IDS, type Assembly, type AssemblyId, type InteriorView, type SimFrame } from "../types";
import { resolveView, type CameraSpec, type ViewSpec } from "../viewSpec";
import { createFullStack, type FullStack } from "./fullStack";
import { ASSEMBLIES } from "./isolatedAssemblies";
import { HotspotLayer, LabelLayer, type Rect } from "./labels";
import { createMaterials } from "./materials";
import { StudioFloor, studioEnvironment } from "./studio";
import { Warmup } from "./warmup";

const FOV = 26;
const CHASE = 5.5;
/** Camera travel that nobody can see, in pixels. */
const UNSEEN = 0.04;
/** What is left of a camera flight when it lands, as a share of the distance. About half a pixel. */
const SETTLED = 3e-4;
/** The page counts as resting this long after the last change, ms. */
const REST = 250;
/** Longest wait for a model that is still being prepared before it is shown anyway, ms. */
const PATIENCE = 2500;

/** What moves a silhouette. Only these are worth a new shadow map. */
const SHAPE = ["explode", "cut", "stageSep", "flaps", "gridFins", "gimbalX", "gimbalZ", "deploy", "engineGroup"] as const;
/** What changes the picture and leaves every silhouette in place. */
const GLOW = ["power", "shaftAngle", "thermal", "shipPlume", "boosterPlume", "cutback"] as const;

const differs = (a: SimFrame, b: SimFrame, keys: readonly (keyof SimFrame)[]) => keys.some((key) => a[key] !== b[key]);

/** Most visited first. */
const WARMUP: readonly (AssemblyId | "vehicle")[] = [
  "vehicle", "raptor3", "cluster", "flapDrive", "rvac", "turbopump", "pez", "hotStage", "gridFin", "tps",
];

interface CameraGoal {
  target: Vector3;
  azimuth: number;
  elevation: number;
  distance: number;
  fov: number;
}

/** Interior viewpoints, vehicle space. */
const INSIDE: Record<InteriorView, { eye: Vector3; target: Vector3; fov: number }> = {
  payload: { eye: new Vector3(2.4, 110.6, -10), target: new Vector3(0, 108.4, 0), fov: 52 },
  tanks: { eye: new Vector3(1.6, 89.8, -9.5), target: new Vector3(0, 87.2, 0), fov: 58 },
  engines: { eye: new Vector3(3.4, 70.4, -9), target: new Vector3(0, 74.6, 0), fov: 52 },
};

/** Metres of exhaust kept in frame below the nozzles while the engines run. */
function exhaustInFrame({ stage, pose }: ViewSpec): number {
  if (stage.kind === "vehicle") return pose.boosterPlume ? 16 : pose.shipPlume ? 9 : 0;
  if (pose.explode > 0) return 0;
  const lengths: Partial<Record<AssemblyId, number>> = { raptor3: 1.1, rvac: 1.6, cluster: 4 };
  return lengths[stage.id] ?? 0;
}

function goalFromPoints(eye: Vector3, target: Vector3, fov: number): CameraGoal {
  const s = new Spherical().setFromVector3(new Vector3().subVectors(eye, target));
  return { target: target.clone(), azimuth: s.theta, elevation: Math.PI / 2 - s.phi, distance: s.radius, fov };
}

const boxPart = new Box3();
function boundsOf(roots: readonly Object3D[]): Box3 {
  const out = new Box3();
  const visit = (o: Object3D) => {
    if (!o.visible || o.userData.skipBounds) return;
    if (o instanceof Mesh) {
      // InstancedMesh keeps an aggregate box; plain meshes keep it on the geometry.
      const own = o instanceof InstancedMesh ? o.boundingBox : null;
      if (!own && !o.geometry.boundingBox) o.geometry.computeBoundingBox();
      const local = own ?? o.geometry.boundingBox;
      if (local && !local.isEmpty()) out.union(boxPart.copy(local).applyMatrix4(o.matrixWorld));
    }
    o.children.forEach(visit);
  };
  roots.forEach(visit);
  return out;
}

export class Viewer {
  readonly simulation = new Simulation();
  private readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly camera = new PerspectiveCamera(FOV, 1, 0.1, 2000);
  private readonly controls: OrbitControls;
  private readonly small = Math.min(innerWidth, innerHeight) < 600;
  private readonly materials = createMaterials(this.small);
  private readonly vehicle = createFullStack(this.materials);
  private readonly assemblies = new Map<AssemblyId, Assembly>();
  private readonly floor: StudioFloor;
  private readonly environments = new Map<Theme, WebGLRenderTarget>();
  private readonly labels: LabelLayer;
  private readonly hotspots: HotspotLayer;
  private readonly cabinLights: PointLight[];
  private readonly reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
  private readonly listeners = new Set<(frame: SimFrame) => void>();
  private readonly resizer: ResizeObserver;
  private readonly unsubscribe: () => void;

  private state = useArchive.getState();
  private view: ViewSpec = resolveView(this.state);
  private stageRoot: Object3D = this.vehicle.root;
  private bounds = new Box3();
  private goal: CameraGoal;
  private chasing = true;
  /** True until the visitor takes the camera; while true, layout and separation changes reframe. */
  private framed = true;
  private offset = { x: 0, y: 0 };
  private size = { width: 1, height: 1 };
  private free: Rect = { left: 0, top: 0, right: 1, bottom: 1 };
  /** Timestamp of the previous animation frame. Never mixed with performance.now(), which can run ahead of it. */
  private last: number | null = null;
  private raf = 0;
  private layoutDirty = true;
  /** The next frame must be drawn, whatever the clock and the camera say. */
  private dirty = true;
  private shadowDirty = true;
  /** Labels are still on their way to their places. */
  private easing = false;
  private readonly drawn: SimFrame;
  private readonly shadowed: SimFrame;
  private readonly seen = { position: new Vector3(), quaternion: new Quaternion(), fov: 0, x: 0, y: 0 };
  private lens: readonly number[] = [];
  /** When the picture or the state last changed. */
  private activeAt = 0;
  private pressed = false;
  private readonly warmup: Warmup<AssemblyId | "vehicle">;
  /** A state whose model is still being prepared. The old view stays up meanwhile. */
  private waiting: { state: ArchiveState; id: AssemblyId; since: number } | null = null;

  constructor(
    private readonly container: HTMLElement,
    private readonly hooks?: { onContextLost?: () => void; onContextRestored?: () => void },
  ) {
    this.renderer = new WebGLRenderer({ antialias: true, alpha: true, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.toneMapping = CustomToneMapping;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFShadowMap;
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.domElement.setAttribute("role", "img");
    container.append(this.renderer.domElement);

    this.floor = new StudioFloor(this.small ? 1024 : 2048);
    this.scene.add(this.floor.group, this.vehicle.root);
    this.scene.fog = this.floor.falloff;
    this.cabinLights = [
      [0, 111.3, -2.5],
      [0, 102, -1],
      [0, 90, -1.5],
      [2.6, 74, -3],
    ].map(([x = 0, y = 0, z = 0]) => {
      const light = new PointLight("#fff1dc", 0, 26, 1.6);
      light.position.set(x, y, z);
      this.vehicle.root.add(light);
      return light;
    });

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.07;
    this.controls.rotateSpeed = 0.75;
    this.controls.zoomSpeed = 0.8;
    this.controls.maxPolarAngle = Math.PI * 0.94;
    this.controls.addEventListener("start", () => {
      this.chasing = false;
      this.framed = false;
      this.pressed = true;
    });
    this.controls.addEventListener("end", () => (this.pressed = false));
    this.drawn = { ...this.simulation.frame };
    this.shadowed = { ...this.simulation.frame };

    this.labels = new LabelLayer(container);
    this.setTheme(this.state.theme);
    this.hotspots = new HotspotLayer(container, this.vehicle.anchors, (id) => useArchive.getState().openPart(id));
    this.translate();

    this.goal = goalFromPoints(new Vector3(0, 60, 300), new Vector3(0, 60, 0), FOV);
    this.applyStage(true);
    this.resizer = new ResizeObserver(() => {
      this.layoutDirty = true;
    });
    this.resizer.observe(container);
    this.renderer.domElement.addEventListener("webglcontextlost", this.onContextLost);
    this.renderer.domElement.addEventListener("webglcontextrestored", this.onContextRestored);
    this.unsubscribe = useArchive.subscribe((s, previous) => {
      if (s.theme !== previous.theme) this.setTheme(s.theme);
      this.receive(s);
    });
    this.raf = requestAnimationFrame(this.tick);
    this.warmup = new Warmup(
      WARMUP,
      [(id) => void this.model(id), (id) => this.compile(id), (id) => this.upload(id)],
      () => !this.pressed && this.activeAt > 0 && performance.now() - this.activeAt > REST,
    );
  }

  /* ---------- Camera commands ---------- */

  zoom(factor: number): void {
    this.takeGoalFromCamera();
    this.goal.distance = MathUtils.clamp(this.goal.distance * factor, this.controls.minDistance, this.controls.maxDistance);
  }

  rotate(degrees: number): void {
    this.takeGoalFromCamera();
    this.goal.azimuth += MathUtils.degToRad(degrees);
  }

  frame(): void {
    this.framed = true;
    this.chasing = true;
    this.goal = this.solveGoal();
  }

  onFrame(listener: (frame: SimFrame) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  dispose(): void {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.renderer.domElement.removeEventListener("webglcontextlost", this.onContextLost);
    this.renderer.domElement.removeEventListener("webglcontextrestored", this.onContextRestored);
    this.warmup.stop();
    this.unsubscribe();
    this.resizer.disconnect();
    this.controls.dispose();
    this.releaseTargets();
    this.renderer.dispose();
    this.container.replaceChildren();
  }

  private readonly onContextLost = (event: Event) => {
    event.preventDefault();
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.warmup.stop();
    this.releaseTargets();
    this.hooks?.onContextLost?.();
  };

  private readonly onContextRestored = () => {
    this.setTheme(useArchive.getState().theme);
    this.shadowDirty = true;
    this.last = null;
    if (!this.raf) this.raf = requestAnimationFrame(this.tick);
    this.hooks?.onContextRestored?.();
  };

  /* ---------- State ---------- */

  private releaseTargets(): void {
    this.scene.environment = null;
    for (const target of this.environments.values()) target.dispose();
    this.environments.clear();
    this.floor.hall.dispose();
  }

  private setTheme(theme: Theme): void {
    if (this.renderer.getContext().isContextLost()) return;
    let target = this.environments.get(theme);
    if (!target) {
      target = studioEnvironment(this.renderer, theme);
      this.environments.set(theme, target);
    }
    this.scene.environment = target.texture;
    this.renderer.toneMappingExposure = theme === "dark" ? -1 : 1;
    this.materials.darkStudio.value = theme === "dark";
    this.relight();
    // The key light stands elsewhere in the dark studio.
    if (!this.bounds.isEmpty()) this.floor.fit(this.bounds);
    this.shadowDirty = true;
    this.labels.refreshColours();
    this.dirty = true;
  }

  /** The lights depend on the theme and, in the dark, on whether a part or the whole vehicle is on stage. */
  private relight(): void {
    const { theme } = useArchive.getState();
    const bench = this.view.stage.kind === "assembly";
    this.floor.setTheme(theme, bench);
    this.scene.environmentIntensity = theme === "dark" && bench ? 1.6 : 1;
  }

  /** Callouts follow by themselves, because every frame passes them the current texts. */
  private translate(): void {
    const messages = messagesFor(this.state.locale);
    this.renderer.domElement.setAttribute("aria-label", messages.ui.model);
    this.hotspots.translate(messages);
  }

  private receive(next: ArchiveState): void {
    this.activeAt = performance.now();
    const { stage } = resolveView(next);
    if (stage.kind === "assembly" && !this.warmup.has(stage.id)) {
      this.warmup.hurry(stage.id);
      this.waiting = { state: next, id: stage.id, since: this.waiting?.since ?? performance.now() };
    } else {
      this.waiting = null;
      this.onState(next);
    }
  }

  private admit(): void {
    const next = this.waiting?.state;
    this.waiting = null;
    if (next) this.onState(next);
  }

  private onState(next: ArchiveState): void {
    const before = this.view;
    const ignited = this.state.bench.firing !== next.bench.firing;
    const layoutMoved =
      this.state.part !== next.part || this.state.tab !== next.tab || this.state.labels !== next.labels;
    const translated = this.state.locale !== next.locale;
    this.state = next;
    if (translated) this.translate();
    this.view = resolveView(next);
    if (layoutMoved) this.layoutDirty = true;
    const { stage, pose, key } = this.view;
    if (key !== before.key) {
      const sameStage =
        stage.kind === before.stage.kind &&
        (stage.kind === "vehicle" || (before.stage.kind === "assembly" && before.stage.id === stage.id));
      this.applyStage(!sameStage);
      this.framed = true;
      this.chasing = true;
      this.goal = this.solveGoal();
      if (!sameStage) this.cutTo();
    } else if (pose.explode !== before.pose.explode || pose.stageSep !== before.pose.stageSep) {
      this.measure();
      if (this.framed) this.chasing = true;
    }
    if (ignited && this.framed) {
      this.goal = this.solveGoal();
      this.chasing = true;
    }
    if (this.reducedMotion.matches) this.simulation.settle(pose);
    this.dirty = true;
  }

  private assembly(id: AssemblyId): Assembly {
    const existing = this.assemblies.get(id);
    if (existing) return existing;
    const made = ASSEMBLIES[id](this.materials);
    made.root.visible = false;
    this.scene.add(made.root);
    this.assemblies.set(id, made);
    return made;
  }

  /* ---------- Warm-up ---------- */

  private model(id: AssemblyId | "vehicle"): FullStack | Assembly {
    return id === "vehicle" ? this.vehicle : this.assembly(id);
  }

  /**
   * Hands `use` one model with everything in it switched on and half cut, which is when its materials need
   * every program they will ever need. The live stage is back in place when this returns.
   */
  private rehearse<T>(id: AssemblyId | "vehicle", use: (root: Object3D) => T): T {
    const model = this.model(id);
    const roots = [this.vehicle.root, ...[...this.assemblies.values()].map((a) => a.root)];
    const shown = roots.map((root) => root.visible);
    if ("setSections" in model) model.setSections(SECTION_IDS);
    model.update({ ...this.simulation.frame, cut: 0.5, explode: 0, power: 1, shipPlume: 1, boosterPlume: 1 });
    const hidden: Object3D[] = [];
    model.root.traverse((o) => {
      if (!o.visible) hidden.push(o);
      o.visible = true;
    });
    for (const root of roots) root.visible = root === model.root;
    try {
      return use(model.root);
    } finally {
      for (const o of hidden) o.visible = false;
      roots.forEach((root, i) => (root.visible = shown[i] ?? false));
      const { stage } = this.view;
      if (stage.kind === "vehicle") this.vehicle.setSections(stage.sections);
      this.pose(this.simulation.frame);
    }
  }

  private compile(id: AssemblyId | "vehicle"): Promise<unknown> {
    // Lights are counted twice when they hang inside the compiled root, as in the vehicle.
    return this.rehearse(id, (root) => this.renderer.compileAsync(id === "vehicle" ? this.scene : root, this.camera, this.scene));
  }

  /** Draws the model into one pixel, which sends its buffers and textures to the GPU, then repairs the picture. */
  private upload(id: AssemblyId | "vehicle"): void {
    const { renderer, scene } = this;
    this.rehearse(id, (root) => {
      root.updateMatrixWorld(true);
      const bounds = boundsOf([root]);
      const { center, radius } = bounds.getBoundingSphere(new Sphere());
      const eye = new OrthographicCamera(-radius, radius, radius, -radius, 0, radius * 4);
      eye.position.copy(center).setZ(center.z + radius * 2);
      this.floor.fit(bounds);
      renderer.shadowMap.needsUpdate = true;
      renderer.setScissorTest(true);
      renderer.setScissor(0, 0, 1, 1);
      renderer.render(scene, eye);
      renderer.setScissorTest(false);
    });
    if (id !== "vehicle" && this.stageRoot !== this.model(id).root) this.release(this.assembly(id));
    this.floor.fit(this.bounds);
    renderer.shadowMap.needsUpdate = true;
    renderer.render(scene, this.camera);
  }

  /** Frees the GPU copy of a model that leaves the stage. Three sends it again when it returns, within a frame. */
  private release({ root }: Assembly): void {
    root.traverse((o) => {
      if (o instanceof Mesh) o.geometry.dispose();
    });
  }

  private applyStage(changed: boolean): void {
    const { stage, pose } = this.view;
    if (changed) {
      for (const a of this.assemblies.values()) if (a.root === this.stageRoot) this.release(a);
      this.vehicle.root.visible = stage.kind === "vehicle";
      for (const a of this.assemblies.values()) a.root.visible = false;
      if (stage.kind === "assembly") {
        const a = this.assembly(stage.id);
        a.root.visible = true;
        this.stageRoot = a.root;
      } else {
        this.stageRoot = this.vehicle.root;
      }
      this.simulation.settle(pose);
    }
    if (stage.kind === "vehicle") this.vehicle.setSections(stage.sections);
    this.relight();
    this.measure();
  }

  /** Pose the stage as it will end up, read its size, then hand it back to the live frame. */
  private measure(): void {
    const f = this.simulation.frame;
    const { pose } = this.view;
    this.pose({
      ...f,
      explode: pose.explode,
      cut: pose.cut,
      stageSep: pose.stageSep,
      gimbalX: 0,
      gimbalZ: 0,
      shipPlume: 0,
      boosterPlume: 0,
    });
    this.stageRoot.updateMatrixWorld(true);
    this.bounds = boundsOf([this.stageRoot]);
    if (this.bounds.isEmpty()) this.bounds.set(new Vector3(-1, -1, -1), new Vector3(1, 1, 1));
    this.floor.fit(this.bounds);
    this.shadowDirty = true;
    this.goal = this.framed ? this.solveGoal() : this.goal;
    this.pose(f);
  }

  private pose(frame: SimFrame): void {
    if (this.view.stage.kind === "vehicle") this.vehicle.update(frame);
    else this.assembly(this.view.stage.id).update(frame);
  }

  /* ---------- Camera ---------- */

  private solveGoal(): CameraGoal {
    const { camera } = this.view;
    if (camera.kind === "inside") {
      const { eye, target, fov } = INSIDE[camera.view];
      const goal = goalFromPoints(eye, target, fov);
      // Portrait screens see a narrower slice, so step back rather than widen the lens.
      const aspect = (this.free.right - this.free.left) / Math.max(1, this.free.bottom - this.free.top);
      goal.distance *= Math.max(1, Math.min(1.7, 1.15 / aspect));
      return goal;
    }
    const { box, azimuth, elevation } = this.subject(camera);
    return this.fit(box, MathUtils.degToRad(azimuth), MathUtils.degToRad(elevation));
  }

  private subject(camera: Exclude<CameraSpec, { kind: "inside" }>): { box: Box3; azimuth: number; elevation: number } {
    const whole = this.bounds.clone();
    if (this.state.bench.firing) whole.min.y -= exhaustInFrame(this.view);
    if (camera.kind === "fit") return { box: whole, ...camera };
    const { stage } = this.view;
    if (stage.kind === "assembly") {
      const a = this.assembly(stage.id);
      const focus = camera.kind === "part" && this.view.pose.explode === 0 ? a.focus[camera.part] : undefined;
      const box = focus ? boundsOf(focus) : whole;
      return { box: box.isEmpty() ? whole : box, ...((this.view.pose.cut > 0 && a.cutawayView) || a.view) };
    }
    const anchor = camera.kind === "part" ? this.vehicle.anchors.find((a) => a.part === camera.part) : undefined;
    if (!anchor || camera.kind !== "part") return { box: whole, azimuth: 76, elevation: 6 };
    const open = camera.cut || this.view.pose.explode > 0.4;
    const local = open && anchor.openLocal ? anchor.openLocal : anchor.local;
    const centre = local.clone().applyMatrix4(anchor.object.matrixWorld);
    const interior = anchor.interior !== false;
    // A section is about what lies behind the skin, so aim at the vehicle axis.
    if (camera.cut && interior) centre.setX(0).setZ(0);
    const reach = new Vector3().setScalar(anchor.radius);
    const natural = MathUtils.radToDeg(Math.atan2(anchor.normal.x, anchor.normal.z));
    return {
      box: new Box3(centre.clone().sub(reach), centre.add(reach)),
      azimuth: camera.cut && interior ? 180 - 24 : (anchor.contextView?.azimuth ?? natural + 24),
      elevation:
        open && anchor.contextView?.cutElevation !== undefined
          ? anchor.contextView.cutElevation
          : (anchor.contextView?.elevation ?? 10),
    };
  }

  /** Smallest distance at which every corner of the box lands inside the unobstructed part of the screen. */
  private fit(box: Box3, azimuth: number, elevation: number): CameraGoal {
    const target = box.getCenter(new Vector3());
    const { width, height } = this.size;
    // Callout columns need a margin of their own.
    const gutter = this.state.labels && this.state.part ? (width < 760 ? 56 : 130) : 0;
    const across = Math.max(120, this.free.right - this.free.left - gutter * 2);
    const tanV = Math.tan(MathUtils.degToRad(FOV / 2));
    const usableV = (tanV * (this.free.bottom - this.free.top)) / height;
    const usableH = (tanV * across) / height;
    const back = new Vector3().setFromSphericalCoords(1, Math.PI / 2 - elevation, azimuth);
    const right = new Vector3(Math.cos(azimuth), 0, -Math.sin(azimuth));
    const up = new Vector3().crossVectors(back, right);
    let distance = 0;
    const p = new Vector3();
    for (let i = 0; i < 8; i++) {
      p.set(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z).sub(target);
      const depth = p.dot(back);
      distance = Math.max(
        distance,
        depth + Math.abs(p.dot(right)) / usableH,
        depth + Math.abs(p.dot(up)) / usableV,
      );
    }
    return { target, azimuth, elevation, distance: distance * 1.04, fov: FOV };
  }

  private takeGoalFromCamera(): void {
    if (!this.chasing) this.goal = goalFromPoints(this.camera.position, this.controls.target, this.camera.fov);
    this.chasing = true;
    this.framed = false;
  }

  /** New stage: start a little further out and settle in. */
  private cutTo(): void {
    const start = { ...this.goal, distance: this.goal.distance * (this.reducedMotion.matches ? 1 : 1.12) };
    this.place(start);
    const canvas = this.renderer.domElement;
    canvas.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 260, easing: "cubic-bezier(0.23, 1, 0.32, 1)" });
  }

  private place(g: CameraGoal): void {
    this.controls.target.copy(g.target);
    this.camera.position.setFromSphericalCoords(g.distance, Math.PI / 2 - g.elevation, g.azimuth).add(g.target);
    this.camera.fov = g.fov;
    this.camera.lookAt(g.target);
  }

  private chase(dt: number): void {
    const k = this.reducedMotion.matches ? 1 : 1 - Math.exp(-CHASE * dt);
    const now = goalFromPoints(this.camera.position, this.controls.target, this.camera.fov);
    const turn = Math.atan2(Math.sin(this.goal.azimuth - now.azimuth), Math.cos(this.goal.azimuth - now.azimuth));
    this.place({
      target: now.target.lerp(this.goal.target, k),
      azimuth: now.azimuth + turn * k,
      elevation: MathUtils.lerp(now.elevation, this.goal.elevation, k),
      // Geometric, so a dive from 300 m to 3 m eases evenly.
      distance: now.distance * Math.pow(this.goal.distance / now.distance, k),
      fov: MathUtils.lerp(now.fov, this.goal.fov, k),
    });
    const left = Math.max(
      Math.abs(turn),
      Math.abs(this.goal.elevation - now.elevation),
      Math.abs(this.goal.distance / now.distance - 1),
      now.target.distanceTo(this.goal.target) / this.goal.distance,
    );
    if (left > SETTLED) return;
    this.place(this.goal);
    this.chasing = false;
  }

  /** UI panels mark themselves with data-occludes; the subject is centred in what they leave free. */
  private layout(): void {
    const { width, height } = this.container.getBoundingClientRect();
    if (width === 0 || height === 0) return;
    this.layoutDirty = false;
    this.dirty = true;
    if (width !== this.size.width || height !== this.size.height) {
      this.size = { width, height };
      this.renderer.setSize(width, height, false);
      this.camera.aspect = width / height;
    }
    const free: Rect = { left: 12, top: 12, right: width - 12, bottom: height - 12 };
    const { stage, camera } = this.view;
    const standing = stage.kind === "vehicle" && stage.sections.length > 1 && camera.kind === "fit";
    for (const el of document.querySelectorAll<HTMLElement>("[data-occludes]")) {
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      const side = el.dataset.occludes;
      // A standing vehicle is narrow enough to rise between the header cards.
      const besideSubject = standing && (r.right < width * 0.32 || r.left > width * 0.68);
      if (side === "top" && !besideSubject) free.top = Math.max(free.top, r.bottom + 8);
      if (side === "bottom") free.bottom = Math.min(free.bottom, r.top - 8);
      if (side === "right") free.right = Math.min(free.right, r.left - 12);
      if (side === "left") free.left = Math.max(free.left, r.right + 12);
    }
    if (free.bottom - free.top < 80) free.bottom = free.top + 80;
    this.free = free;
    if (this.framed) {
      this.goal = this.solveGoal();
      this.chasing = true;
    }
  }

  /** Call when a data-occludes panel mounts, unmounts or changes size. */
  invalidateLayout(): void {
    this.layoutDirty = true;
  }

  /** Slides the picture so its centre lands in the free part of the screen, and keeps the depth range tight. */
  private aim(dt: number): void {
    const { camera, offset, free } = this;
    const { width, height } = this.size;
    const wantX = width / 2 - (free.left + free.right) / 2;
    const wantY = height / 2 - (free.top + free.bottom) / 2;
    const k = this.reducedMotion.matches ? 1 : 1 - Math.exp(-7 * dt);
    offset.x = Math.abs(wantX - offset.x) < UNSEEN ? wantX : offset.x + (wantX - offset.x) * k;
    offset.y = Math.abs(wantY - offset.y) < UNSEEN ? wantY : offset.y + (wantY - offset.y) * k;
    const reach = camera.position.distanceTo(this.controls.target);
    const near = Math.max(0.01, reach * 0.02);
    const hall = this.floor.hall.group.visible ? this.floor.hall.side : 0;
    const far = reach * 6 + this.bounds.getSize(boxSize).length() * 3 + hall;
    const lens = [near, far, camera.fov, width, height, offset.x, offset.y] as const;
    if (lens.every((value, i) => value === this.lens[i])) return;
    this.lens = lens;
    camera.near = near;
    camera.far = far;
    camera.setViewOffset(width, height, offset.x, offset.y, width, height);
  }

  /** How far the picture has slid since it was last drawn, in pixels at the depth of the target. */
  private drift(): number {
    const { camera, seen, offset } = this;
    const focal = this.size.height / (2 * Math.tan(MathUtils.degToRad(camera.fov / 2)));
    const travel = camera.position.distanceTo(seen.position) / camera.position.distanceTo(this.controls.target);
    const turn = camera.quaternion.angleTo(seen.quaternion);
    const zoom = MathUtils.degToRad(Math.abs(camera.fov - seen.fov));
    return (travel + turn + zoom) * focal + Math.abs(offset.x - seen.x) + Math.abs(offset.y - seen.y);
  }

  /* ---------- Loop ---------- */

  private readonly tick = (now: number) => {
    this.raf = requestAnimationFrame(this.tick);
    const elapsed = this.last === null ? 0 : now - this.last;
    this.last = now;
    const { waiting } = this;
    if (waiting && (this.warmup.has(waiting.id) || performance.now() - waiting.since > PATIENCE)) this.admit();
    this.step(Math.min(0.05, elapsed / 1000));
  };

  /** One frame, now, with whatever the visitor last asked for. For scripts that cannot wait for the clock. */
  advance(dt: number): void {
    this.admit();
    this.step(dt);
  }

  private step(dt: number): void {
    const first = this.size.width === 1;
    // A panel that opens for the next view must not push the present one aside.
    if (this.layoutDirty && !this.waiting) this.layout();
    const frame = this.simulation.step(dt, this.state.bench, this.view.pose);
    if (first) {
      this.simulation.settle(this.view.pose);
      this.offset.x = this.size.width / 2 - (this.free.left + this.free.right) / 2;
      this.offset.y = this.size.height / 2 - (this.free.top + this.free.bottom) / 2;
      this.place(this.goal);
    }
    for (const listener of this.listeners) listener(frame);

    this.controls.minDistance = this.goal.distance * 0.06;
    this.controls.maxDistance = Math.max(this.goal.distance, this.bounds.getSize(boxSize).length()) * 4;
    if (this.chasing) this.chase(dt);
    this.controls.update();
    this.aim(dt);

    if (this.floor.hall.light(dt, this.reducedMotion.matches)) this.dirty = true;
    const posed = this.dirty || differs(frame, this.drawn, SHAPE) || differs(frame, this.drawn, GLOW);
    const redraw = posed || this.drift() > UNSEEN;
    if (redraw) this.draw(frame, posed);
    if (redraw || this.easing) this.annotate(dt);
  }

  private draw(frame: SimFrame, posed: boolean): void {
    const { interiorLight, tab, part } = this.state;
    const inside = tab === "interior" && !part;
    if (posed) {
      for (const light of this.cabinLights) light.intensity = inside && interiorLight ? 36 : 0;
      this.materials.thermal.value = frame.thermal;
      this.pose(frame);
      Object.assign(this.drawn, frame);
      this.dirty = false;
      // A shaft under power is a blur, and its shadow lies inside the housing. By hand it turns slowly enough to watch.
      const turned = frame.power === 0 && frame.shaftAngle !== this.shadowed.shaftAngle;
      if (this.shadowDirty || turned || differs(frame, this.shadowed, SHAPE)) {
        this.renderer.shadowMap.needsUpdate = true;
        this.shadowDirty = false;
        Object.assign(this.shadowed, frame);
      }
    }
    const hasAssemblyPlume =
      this.view.stage.kind === "assembly" &&
      (this.view.stage.id === "raptor3" || this.view.stage.id === "rvac" || this.view.stage.id === "cluster");
    const plume = Math.max(frame.shipPlume, frame.boosterPlume, hasAssemblyPlume ? frame.power : 0);
    this.floor.fade((inside ? 0 : 1) * (1 - Math.min(1, plume * 1.6)), frame.thermal);
    const dimmed = this.materials.darkStudio.value && !inside && this.view.stage.kind === "vehicle" ? 1 - frame.thermal : 0;
    this.floor.falloff.color.setScalar(1 - 0.42 * dimmed);
    this.renderer.render(this.scene, this.camera);

    const { seen, camera, offset } = this;
    seen.position.copy(camera.position);
    seen.quaternion.copy(camera.quaternion);
    seen.fov = camera.fov;
    seen.x = offset.x;
    seen.y = offset.y;
    this.activeAt = performance.now();
  }

  private annotate(dt: number): void {
    const { hotspots, labels, part, locale } = this.state;
    const { stage } = this.view;
    const { camera, free } = this;
    const { width, height } = this.size;
    const live = stage.kind === "assembly" ? this.assembly(stage.id) : this.vehicle;
    this.labels.show(labels && part ? live.labels : null, messagesFor(locale).labels);
    this.easing = this.labels.update(dt, camera, width, height, free);
    const open = this.simulation.frame.cut > 0.5 || this.simulation.frame.explode > 0.4;
    this.hotspots.update(hotspots && !part && stage.kind === "vehicle", camera, width, height, free, open);
  }
}

const boxSize = new Vector3();
