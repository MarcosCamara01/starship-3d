import {
  BackSide,
  BoxGeometry,
  CanvasTexture,
  Color,
  DepthFormat,
  DepthTexture,
  DirectionalLight,
  Fog,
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
  ShaderChunk,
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
import { Hall } from "./hall";

/**
 * An environment map lights the nose and the engines alike, 124 m apart. Floodlights at the foot do not.
 * Fog is the one hook that reaches every material of three, so here it carries that falloff: `near` and `far`
 * are heights, and `color` is the share of light left at `far`. White leaves the picture as it is.
 */
ShaderChunk.fog_vertex = /* glsl */ `
#ifdef USE_FOG
  vFogDepth = cameraPosition.y + dot(viewMatrix[1].xyz, mvPosition.xyz);
#endif`;
ShaderChunk.fog_fragment = /* glsl */ `
#ifdef USE_FOG
  gl_FragColor.rgb *= mix(vec3(1.0), fogColor, smoothstep(fogNear, fogFar, vFogDepth));
#endif`;

/**
 * The neutral curve subtracts from every channel alike, which turns a dark grey into a brown or a navy blue.
 * Under a negative exposure this one scales the channels together, so shadows keep their hue. It is a branch
 * and not a second curve because a change of curve makes three compile every material again.
 */
ShaderChunk.tonemapping_pars_fragment = ShaderChunk.tonemapping_pars_fragment.replace(
  "vec3 CustomToneMapping( vec3 color ) { return color; }",
  /* glsl */ `
vec3 CustomToneMapping(vec3 color) {
  if (toneMappingExposure > 0.0) return NeutralToneMapping(color);
  color *= -toneMappingExposure;
  float peak = max(color.r, max(color.g, color.b));
  float shade = peak / (peak + 0.05);
  color *= shade;
  peak *= shade;
  if (peak < 0.7) return color;
  float compressed = 1.0 - 0.09 / (peak - 0.4);
  return mix(color * compressed / peak, vec3(compressed), 1.0 - 1.0 / (0.15 * (peak - compressed) + 1.0));
}`,
);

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
    // Steel shows what surrounds it, so the room has to be dark for the steel to be.
    dome.material.map = gradient([
      [0, "#363533"],
      [0.34, "#1b1a1a"],
      [0.46, "#272624"],
      [0.53, "#1f1e1d"],
      [0.62, "#141413"],
      [1, "#302e2b"],
    ]);
    panel(1.5, 17, 6, "#fffdfa", 112 * deg, 1);
    panel(0.7, 17, 7.5, "#fffdfa", 275 * deg, 1);
    panel(0.9, 15, 0.7, "#fff8f0", 200 * deg, 0);
    panel(0.9, 15, 0.7, "#fff8f0", 12 * deg, 0);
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
  const top = new Mesh(new PlaneGeometry(9, 9), new MeshBasicMaterial({ color: new Color("#ffffff").multiplyScalar(theme === "dark" ? 1.6 : 4) }));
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
  /** Share of the light that reaches the top of the model. */
  readonly falloff = new Fog("#ffffff", 0, 1);
  readonly hall: Hall;
  private bench = false;
  readonly key = new DirectionalLight("#fff6ea", 2.1);
  private readonly fill = new HemisphereLight("#ffffff", "#d8d2c8", 0.35);
  private readonly darkStudio = { value: false };
  private readonly keyFrom = new Vector3(1.1, 1.9, 0.55);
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
    this.hall = new Hall(plane);
    this.shadowPlane.material.fog = this.blob.material.fog = false;
    this.group.add(this.fill, this.key, this.key.target, this.hall.group, this.shadowPlane, this.blob);
  }

  /** On the dark bench a part gets even light. The vehicle stands in the dark, lit from one side. */
  setTheme(theme: Theme, bench: boolean): void {
    const dark = theme === "dark";
    this.darkStudio.value = this.hall.group.visible = dark;
    this.bench = bench;
    this.key.color.set(dark ? "#fffcf8" : "#fff6ea");
    this.key.intensity = dark ? 2.2 : 2.1;
    this.fill.intensity = dark ? (bench ? 0.4 : 0.06) : 0.35;
    this.shadowPlane.material.color.set(dark ? "#000000" : "#2a231c");
    this.blob.material.color.set(dark ? "#000000" : "#ffffff");
    this.shadowOpacity = dark ? 0.5 : 0.2;
    if (dark) this.keyFrom.set(1.75, 1.35, -0.55);
    else this.keyFrom.set(1.1, 1.9, 0.55);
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
    this.hall.fit(bounds, floor - reach * 0.0004, this.bench);
    this.falloff.near = bounds.min.y;
    this.falloff.far = bounds.max.y;
    const cy = (bounds.min.y + bounds.max.y) / 2;
    this.key.target.position.set(cx, cy, cz);
    this.key.position.copy(this.keyFrom).multiplyScalar(reach).add(this.key.target.position);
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

  /**
   * The floor clears away under a firing engine, so the plume never appears to hit paper. The walls of the dark
   * hall go with it, and also during re-entry, which happens nowhere near a hall.
   */
  fade(amount: number, thermal: number): void {
    this.blob.material.opacity = amount;
    this.shadowPlane.material.opacity = this.shadowOpacity * amount;
    this.blob.visible = this.shadowPlane.visible = amount > 0.01;
    this.hall.fade(amount, amount * (1 - thermal));
  }
}
