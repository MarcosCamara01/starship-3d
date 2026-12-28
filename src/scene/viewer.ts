import {
  Box3,
  InstancedMesh,
  MathUtils,
  Mesh,
  NeutralToneMapping,
  PCFShadowMap,
  PerspectiveCamera,
  PointLight,
  Scene,
  Spherical,
  Vector3,
  WebGLRenderer,
  type Object3D,
} from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { SECTION_SPAN, sectionLift, STAGING, stagingTravel } from "../dimensions";
import { messagesFor } from "../i18n";
import { Simulation } from "../simulation";
import { useArchive, type ArchiveState } from "../store";
import type { Assembly, AssemblyId, InteriorView, SimFrame } from "../types";
import { resolveView, type CameraSpec, type ViewSpec } from "../viewSpec";
import { createFullStack } from "./fullStack";
import { ASSEMBLIES } from "./isolatedAssemblies";
import { HotspotLayer, LabelLayer, type Rect } from "./labels";
import { createMaterials } from "./materials";
import { StudioFloor, studioEnvironment } from "./studio";

const FOV = 26;
const CHASE = 5.5;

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
  private readonly materials = createMaterials();
  private readonly vehicle = createFullStack(this.materials);
  private readonly assemblies = new Map<AssemblyId, Assembly>();
  private readonly environment: ReturnType<typeof studioEnvironment>;
  private readonly exhaust = new PointLight("#b5caff", 0, 7);
  private readonly ignition = new PointLight("#ffd6ae", 0, 7);
  private readonly floor: StudioFloor;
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
  private poseSignature = "";
  private cameraSignature = "";
  private layoutDirty = true;

  constructor(private readonly container: HTMLElement) {
    const small = Math.min(innerWidth, innerHeight) < 600;
    this.renderer = new WebGLRenderer({ antialias: true, alpha: true, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.toneMapping = NeutralToneMapping;
    this.renderer.toneMappingExposure = 0.94;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFShadowMap;
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.domElement.setAttribute("role", "img");
    container.append(this.renderer.domElement);

    this.environment = studioEnvironment(this.renderer);
    this.scene.environment = this.environment.texture;
    this.scene.add(this.exhaust, this.ignition);
    this.floor = new StudioFloor(small ? 1024 : 2048);
    this.scene.add(this.floor.group, this.vehicle.root);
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
    });

    this.labels = new LabelLayer(container);
    this.hotspots = new HotspotLayer(container, this.vehicle.anchors, (id) => useArchive.getState().openPart(id));
    this.translate();

    this.goal = goalFromPoints(new Vector3(0, 60, 300), new Vector3(0, 60, 0), FOV);
    this.applyStage(true);
    this.resizer = new ResizeObserver(() => {
      this.layoutDirty = true;
    });
    this.resizer.observe(container);
    this.unsubscribe = useArchive.subscribe((s) => this.onState(s));
    this.raf = requestAnimationFrame(this.tick);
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
    this.unsubscribe();
    this.resizer.disconnect();
    this.controls.dispose();
    this.environment.dispose();
    this.renderer.dispose();
    this.container.replaceChildren();
  }

  /* ---------- State ---------- */

  /** Callouts follow by themselves, because every frame passes them the current texts. */
  private translate(): void {
    const messages = messagesFor(this.state.locale);
    this.renderer.domElement.setAttribute("aria-label", messages.ui.model);
    this.hotspots.translate(messages);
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
    this.poseSignature = "";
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

  private applyStage(changed: boolean): void {
    const { stage, pose } = this.view;
    if (changed) {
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
    const centre = anchor.local.clone().applyMatrix4(anchor.object.matrixWorld);
    // A section is about what lies behind the skin, so aim at the vehicle axis.
    if (camera.cut) centre.setX(0).setZ(0);
    const reach = new Vector3().setScalar(anchor.radius);
    const natural = MathUtils.radToDeg(Math.atan2(anchor.normal.x, anchor.normal.z));
    return {
      box: new Box3(centre.clone().sub(reach), centre.add(reach)),
      azimuth: camera.cut ? 180 - 24 : natural + 24,
      elevation: 10,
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
    const settled =
      Math.abs(turn) < 1e-4 &&
      Math.abs(this.goal.distance / now.distance - 1) < 1e-4 &&
      now.target.distanceTo(this.goal.target) < this.goal.distance * 1e-5;
    if (settled) this.chasing = false;
  }

  /** UI panels mark themselves with data-occludes; the subject is centred in what they leave free. */
  private layout(): void {
    const { width, height } = this.container.getBoundingClientRect();
    if (width === 0 || height === 0) return;
    this.layoutDirty = false;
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

  private shiftLens(dt: number): void {
    const { width, height } = this.size;
    const wantX = width / 2 - (this.free.left + this.free.right) / 2;
    const wantY = height / 2 - (this.free.top + this.free.bottom) / 2;
    const k = this.reducedMotion.matches ? 1 : 1 - Math.exp(-7 * dt);
    this.offset.x += (wantX - this.offset.x) * k;
    this.offset.y += (wantY - this.offset.y) * k;
    this.camera.setViewOffset(width, height, this.offset.x, this.offset.y, width, height);
  }

  private lightEngines(frame: SimFrame, inside: boolean): void {
    const { stage, pose } = this.view;
    const { power, stageSep, explode } = frame;
    const together = Math.max(0, 1 - explode * 2.4);
    let floorPower = 0;
    this.exhaust.intensity = this.ignition.intensity = 0;
    if (stage.kind === "vehicle") {
      const booster = pose.boosterPlume ? frame.boosterPlume : 0;
      const ship = pose.shipPlume ? frame.shipPlume : 0;
      this.exhaust.position.y = -0.65;
      this.exhaust.intensity = 19 * booster * (1 - 0.78 * frame.cutback) * together;
      this.ignition.position.y = SECTION_SPAN.shipAft[0] + sectionLift("shipAft", explode, stageSep) + 0.24;
      this.ignition.intensity = 11 * ship * together;
      floorPower = (pose.boosterPlume ? booster : ship) * together;
    } else if (stage.id === "cluster") {
      floorPower = power * together;
      this.exhaust.position.y = -0.65;
      this.exhaust.intensity = 19 * floorPower;
    } else if (stage.id === "hotStage") {
      this.ignition.position.y = 2.3;
      this.ignition.intensity = 10 * power * together
        * MathUtils.smoothstep(stageSep, STAGING.ignition, STAGING.release) * (1 - stagingTravel(stageSep));
    } else if (stage.id === "raptor3" || stage.id === "rvac") {
      floorPower = power * together;
    }
    this.floor.fade(inside ? 0 : Math.max(0, 1 - floorPower * 1.6), inside ? 0 : floorPower);
  }

  /* ---------- Loop ---------- */

  private readonly tick = (now: number) => {
    this.raf = requestAnimationFrame(this.tick);
    const elapsed = this.last === null ? 0 : now - this.last;
    this.last = now;
    this.advance(Math.min(0.05, elapsed / 1000));
  };

  /** One frame. Public so the screenshot script can run the clock without waiting for it. */
  advance(dt: number): void {
    const first = this.size.width === 1;
    if (this.layoutDirty) this.layout();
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
    this.shiftLens(dt);
    const reach = this.camera.position.distanceTo(this.controls.target);
    this.camera.near = Math.max(0.01, reach * 0.02);
    this.camera.far = reach * 6 + this.bounds.getSize(boxSize).length() * 3;
    this.camera.updateProjectionMatrix();

    const { interiorLight, tab, part, hotspots, labels } = this.state;
    const inside = tab === "interior" && !part;
    for (const light of this.cabinLights) light.intensity = inside && interiorLight ? 36 : 0;
    this.materials.thermal.value = frame.thermal;

    const { stage } = this.view;
    const live = stage.kind === "assembly" ? this.assembly(stage.id) : this.vehicle;
    const { time, ...still } = frame;
    const clock = "animated" in live && live.animated ? time : 0;
    const pose = [clock, ...Object.values(still), interiorLight, this.view.key].join();
    const camera = this.camera.position.toArray().join() + this.camera.projectionMatrix.elements.join();
    const moved = pose !== this.poseSignature;
    if (!moved && camera === this.cameraSignature) return;
    if (moved) {
      this.pose(frame);
      this.renderer.shadowMap.needsUpdate = true;
    }
    this.poseSignature = pose;
    this.cameraSignature = camera;

    this.lightEngines(frame, inside);
    this.renderer.render(this.scene, this.camera);

    const { width, height } = this.size;
    this.labels.show(labels && part ? live.labels : null, messagesFor(this.state.locale).labels);
    this.labels.update(this.camera, width, height, this.free);
    this.hotspots.update(
      hotspots && !part && this.view.stage.kind === "vehicle",
      this.camera,
      width,
      height,
      this.free,
    );
  }
}

const boxSize = new Vector3();
