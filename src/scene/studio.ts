import {
  BackSide,
  BoxGeometry,
  CanvasTexture,
  Color,
  DepthFormat,
  DepthTexture,
  DirectionalLight,
  Group,
  HemisphereLight,
  LessEqualCompare,
  LinearFilter,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  PMREMGenerator,
  RedFormat,
  Scene,
  ShadowMaterial,
  SphereGeometry,
  SRGBColorSpace,
  UnsignedShortType,
  Vector3,
  WebGLRenderTarget,
  type Box3,
  type WebGLRenderer,
} from "three";
import type { Theme } from "../store";

/**
 * Vertical strips draw long highlights on the hull. The flags between them leave dark bands in polished steel.
 */
export function studioEnvironment(renderer: WebGLRenderer, theme: Theme): WebGLRenderTarget {
  const room = new Scene();
  const panel = (w: number, h: number, level: number, tint: string, azimuth: number, y: number, distance = 9) => {
    const m = new Mesh(new BoxGeometry(w, h, 0.05), new MeshBasicMaterial({ color: new Color(tint).multiplyScalar(level) }));
    m.position.set(Math.sin(azimuth) * distance, y, Math.cos(azimuth) * distance);
    m.lookAt(0, y * 0.4, 0);
    room.add(m);
  };
  const dome = new Mesh(new SphereGeometry(20, 48, 32), new MeshBasicMaterial({ side: BackSide, vertexColors: false }));
  room.add(dome);
  const deg = Math.PI / 180;
  if (theme === "dark") {
    dome.material.map = gradient([
      [0, "#bdbbb5"],
      [0.36, "#646360"],
      [0.52, "#302f2e"],
      [0.68, "#494845"],
      [1, "#77756e"],
    ]);
    panel(4.2, 16, 4.1, "#fffaf3", 112 * deg, 3);
    panel(0.85, 15, 4.5, "#ffffff", 275 * deg, 1);
    panel(3.2, 14, 0.008, "#ffffff", 48 * deg, 0);
    panel(3, 16, 0.008, "#ffffff", 204 * deg, 0);
  } else {
    dome.material.map = gradient([
      [0, "#ffffff"],
      [0.42, "#dcdad6"],
      [0.52, "#a9a7a3"],
      [0.62, "#8d8a86"],
      [1, "#c9c6c0"],
    ]);
    panel(3.2, 15, 7.4, "#fffaf2", 118 * deg, 2);
    panel(1.4, 15, 5.6, "#f4f7ff", 20 * deg, 2);
    panel(2.2, 13, 5, "#fff6ea", 205 * deg, 2);
    panel(1.1, 14, 5, "#ffffff", 290 * deg, 1);
    panel(3.4, 16, 0.045, "#ffffff", 72 * deg, 0);
    panel(2.6, 16, 0.05, "#ffffff", 160 * deg, 0);
    panel(2.8, 16, 0.045, "#ffffff", 250 * deg, 0);
    panel(2.4, 16, 0.06, "#ffffff", 335 * deg, 0);
  }
  const top = new Mesh(new PlaneGeometry(9, 9), new MeshBasicMaterial({ color: new Color("#ffffff").multiplyScalar(theme === "dark" ? 1.8 : 4) }));
  top.position.y = 10;
  top.rotation.x = Math.PI / 2;
  room.add(top);

  const pmrem = new PMREMGenerator(renderer);
  const target = pmrem.fromScene(room, 0.012, 0.1, 60);
  pmrem.dispose();
  room.traverse((o) => {
    if (!(o instanceof Mesh)) return;
    o.geometry.dispose();
    o.material.map?.dispose();
    o.material.dispose();
  });
  return target;
}

function gradient(stops: readonly (readonly [number, string])[]): CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 4;
  canvas.height = 256;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const g = ctx.createLinearGradient(0, 0, 0, 256);
    for (const [at, colour] of stops) g.addColorStop(at, colour);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 4, 256);
  }
  const t = new CanvasTexture(canvas);
  t.colorSpace = SRGBColorSpace;
  return t;
}

function contactBlob(): CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 256;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const g = ctx.createRadialGradient(128, 128, 0, 128, 128, 128);
    g.addColorStop(0, "rgba(38,32,26,0.62)");
    g.addColorStop(0.3, "rgba(38,32,26,0.42)");
    g.addColorStop(0.55, "rgba(38,32,26,0.16)");
    g.addColorStop(0.8, "rgba(38,32,26,0.04)");
    g.addColorStop(1, "rgba(38,32,26,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 256, 256);
  }
  const t = new CanvasTexture(canvas);
  t.colorSpace = SRGBColorSpace;
  return t;
}

/** Key light, fill and the floor. Rescaled to whatever is on stage, from a 0.6 m tile to a 124 m stack. */
export class StudioFloor {
  readonly group = new Group();
  readonly key = new DirectionalLight("#fff6ea", 2.1);
  private readonly fill = new HemisphereLight("#ffffff", "#d8d2c8", 0.35);
  private readonly darkStudio = { value: false };
  private shadowOpacity = 0.2;
  private readonly shadowPlane: Mesh<PlaneGeometry, ShadowMaterial>;
  private readonly blob: Mesh<PlaneGeometry, MeshBasicMaterial>;

  constructor(shadowSize: number) {
    this.key.castShadow = true;
    this.key.shadow.mapSize.set(shadowSize, shadowSize);
    this.key.shadow.radius = 5;
    this.key.shadow.intensity = 0.8;
    // Three gives a shadow map four bytes of colour per texel that nothing reads. One is the least it can have.
    // Sixteen bits of depth tell 3 mm apart on the full stack, where the bias alone is 5 cm.
    const map = new WebGLRenderTarget(shadowSize, shadowSize, { format: RedFormat });
    map.depthTexture = new DepthTexture(shadowSize, shadowSize, UnsignedShortType);
    map.depthTexture.format = DepthFormat;
    map.depthTexture.compareFunction = LessEqualCompare;
    map.depthTexture.minFilter = map.depthTexture.magFilter = LinearFilter;
    this.key.shadow.map = map;
    const plane = new PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    this.shadowPlane = new Mesh(plane, new ShadowMaterial({ color: "#2a231c", opacity: 0.2 }));
    this.shadowPlane.material.onBeforeCompile = (shader) => {
      shader.uniforms.uDarkStudio = this.darkStudio;
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", "#include <common>\nvarying vec2 vFloor;")
        .replace("#include <begin_vertex>", "#include <begin_vertex>\nvFloor = position.xz;");
      shader.fragmentShader = shader.fragmentShader
        .replace("#include <common>", "#include <common>\nuniform bool uDarkStudio;\nvarying vec2 vFloor;")
        .replace(
          "#include <tonemapping_fragment>",
          `if (uDarkStudio) gl_FragColor.a *= 1.0 - smoothstep(0.016, 0.13, length(vFloor));
           #include <tonemapping_fragment>`,
        );
    };
    this.shadowPlane.receiveShadow = true;
    this.blob = new Mesh(plane, new MeshBasicMaterial({ map: contactBlob(), transparent: true, depthWrite: false }));
    this.blob.renderOrder = -1;
    this.shadowPlane.renderOrder = -2;
    this.group.add(this.fill, this.key, this.key.target, this.shadowPlane, this.blob);
  }

  setTheme(theme: Theme): void {
    const dark = theme === "dark";
    this.darkStudio.value = dark;
    this.key.intensity = dark ? 1.85 : 2.1;
    this.fill.intensity = dark ? 0.4 : 0.35;
    this.shadowPlane.material.color.set(dark ? "#000000" : "#2a231c");
    this.blob.material.color.set(dark ? "#000000" : "#ffffff");
    this.shadowOpacity = dark ? 0.42 : 0.2;
  }

  fit(bounds: Box3): void {
    const cx = (bounds.min.x + bounds.max.x) / 2;
    const cz = (bounds.min.z + bounds.max.z) / 2;
    const w = bounds.max.x - bounds.min.x;
    const d = bounds.max.z - bounds.min.z;
    const h = bounds.max.y - bounds.min.y;
    const reach = Math.hypot(w, d, h) / 2;
    const floor = bounds.min.y - h * 0.002;
    this.shadowPlane.position.set(cx, floor, cz);
    this.shadowPlane.scale.setScalar(reach * 8);
    this.blob.position.set(cx, floor + reach * 0.0008, cz);
    this.blob.scale.set(w * 1.75 + reach * 0.05, 1, d * 1.75 + reach * 0.05);
    const cy = (bounds.min.y + bounds.max.y) / 2;
    this.key.target.position.set(cx, cy, cz);
    this.key.position.set(cx + reach * 1.1, cy + reach * 1.9, cz + reach * 0.55);
    const cam = this.key.shadow.camera;
    cam.left = cam.bottom = -reach * 1.08;
    cam.right = cam.top = reach * 1.08;
    // Depths along the light: from the nearest corner of the box, with room for whatever swings out of it,
    // to where the shadow of its top lands on the floor.
    const ray = new Vector3().subVectors(this.key.target.position, this.key.position);
    const away = ray.length();
    ray.divideScalar(away);
    const flat = (Math.abs(ray.x) * w + Math.abs(ray.z) * d) / 2;
    const fall = Math.abs(ray.y);
    cam.near = away - flat - (fall * h) / 2 - reach * 0.25;
    cam.far = away + flat - (fall * h) / 2 + h / fall + reach * 0.25;
    cam.updateProjectionMatrix();
    this.key.shadow.normalBias = reach * 0.0022;
    // Bias counts in depth of the light camera, so this is always the same share of the model.
    this.key.shadow.bias = (-0.00076 * reach) / (cam.far - cam.near);
  }

  /** The floor clears away under a firing engine, so the plume never appears to hit paper. */
  fade(amount: number): void {
    this.blob.material.opacity = amount;
    this.shadowPlane.material.opacity = this.shadowOpacity * amount;
    this.blob.visible = this.shadowPlane.visible = amount > 0.01;
  }
}
