import {
  BackSide,
  CanvasTexture,
  DirectionalLight,
  Group,
  HemisphereLight,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  PMREMGenerator,
  Scene,
  ShaderMaterial,
  ShadowMaterial,
  SphereGeometry,
  SRGBColorSpace,
  type Box3,
  type Texture,
  type WebGLRenderer,
} from "three";

/**
 * A white cyclorama as an image-based light. Real 304L outdoors is mostly bright sky with one or two soft
 * dark bands, so the room is white paper, a few wide softboxes lift it, and black flags carve the bands.
 * Every edge is a gradient and nothing is brighter than twice the paper, so metal never burns to a stripe.
 */
export function studioEnvironment(renderer: WebGLRenderer): Texture {
  const room = new Scene();
  const walls = new ShaderMaterial({
    side: BackSide,
    vertexShader: /* glsl */ `
      varying vec3 vDirection;
      void main() {
        vDirection = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vDirection;
      /** 1 in the middle of an upright panel, easing to 0 at halfWidth degrees either side of at. */
      float panel(float azimuth, float at, float halfWidth, float core) {
        float d = abs(mod(azimuth - at + 540.0, 360.0) - 180.0);
        return 1.0 - smoothstep(halfWidth * core, halfWidth, d);
      }
      void main() {
        vec3 n = normalize(vDirection);
        float azimuth = degrees(atan(n.x, n.z));
        float upright = 1.0 - smoothstep(0.45, 0.93, abs(n.y - 0.05));
        vec3 colour = mix(vec3(0.60, 0.60, 0.595), vec3(0.74, 0.74, 0.735), smoothstep(-0.2, 0.9, n.y));
        colour = mix(colour, vec3(0.66, 0.655, 0.64), smoothstep(0.05, 0.6, -n.y));
        colour += upright * (
          vec3(1.0, 0.985, 0.955) * 1.15 * panel(azimuth, 118.0, 42.0, 0.25) +
          vec3(0.96, 0.98, 1.0) * 0.75 * panel(azimuth, 12.0, 32.0, 0.2) +
          vec3(1.0, 0.99, 0.97) * 0.95 * panel(azimuth, 222.0, 36.0, 0.2) +
          vec3(0.97, 0.985, 1.0) * 0.6 * panel(azimuth, 296.0, 26.0, 0.2));
        float flags = max(
          max(panel(azimuth, 66.0, 27.0, 0.55), panel(azimuth, 171.0, 22.0, 0.5)),
          max(panel(azimuth, 262.0, 17.0, 0.45), panel(azimuth, 334.0, 26.0, 0.55)));
        colour *= 1.0 - 0.94 * flags * upright;
        colour += 0.55 * smoothstep(0.72, 0.97, n.y);
        gl_FragColor = vec4(colour, 1.0);
      }`,
  });
  const dome = new Mesh(new SphereGeometry(20, 64, 32), walls);
  room.add(dome);
  const pmrem = new PMREMGenerator(renderer);
  const target = pmrem.fromScene(room, 0, 0.1, 60);
  pmrem.dispose();
  dome.geometry.dispose();
  walls.dispose();
  return target.texture;
}

/** Exhaust light on the floor. The dither hides the steps that so faint a gradient would show in 8 bits. */
const poolMaterial = () =>
  new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { uPower: { value: 0 } },
    vertexShader: /* glsl */ `
      varying vec2 vAt;
      void main() {
        vAt = uv * 2.0 - 1.0;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform float uPower;
      varying vec2 vAt;
      void main() {
        float r = length(vAt);
        float noise = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
        float alpha = 0.2 * uPower * exp(-r * r * 6.0) * (1.0 - smoothstep(0.7, 1.0, r));
        gl_FragColor = vec4(0.60, 0.56, 0.93, max(0.0, alpha + (noise - 0.5) * 0.012 * step(0.0015, alpha)));
      }`,
  });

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
  readonly key = new DirectionalLight("#fffaf3", 1.5);
  private readonly shadowPlane: Mesh<PlaneGeometry, ShadowMaterial>;
  private readonly blob: Mesh<PlaneGeometry, MeshBasicMaterial>;
  private readonly pool: Mesh<PlaneGeometry, ShaderMaterial>;

  constructor(shadowSize: number) {
    this.key.castShadow = true;
    this.key.shadow.mapSize.set(shadowSize, shadowSize);
    this.key.shadow.radius = 5;
    this.key.shadow.intensity = 0.8;
    const plane = new PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    this.shadowPlane = new Mesh(plane, new ShadowMaterial({ color: "#2a231c", opacity: 0.2 }));
    this.shadowPlane.receiveShadow = true;
    this.blob = new Mesh(plane, new MeshBasicMaterial({ map: contactBlob(), transparent: true, depthWrite: false }));
    this.pool = new Mesh(plane, poolMaterial());
    this.blob.renderOrder = this.pool.renderOrder = -1;
    this.shadowPlane.renderOrder = -2;
    this.group.add(new HemisphereLight("#ffffff", "#d8d2c8", 0.35), this.key, this.key.target, this.shadowPlane, this.blob, this.pool);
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
    this.pool.position.copy(this.blob.position);
    this.pool.scale.setScalar(Math.max(w, d) * 3.4);
    const cy = (bounds.min.y + bounds.max.y) / 2;
    this.key.target.position.set(cx, cy, cz);
    this.key.position.set(cx + reach * 1.1, cy + reach * 1.9, cz + reach * 0.55);
    const cam = this.key.shadow.camera;
    cam.left = cam.bottom = -reach * 1.08;
    cam.right = cam.top = reach * 1.08;
    cam.near = reach * 0.4;
    cam.far = reach * 4.2;
    cam.updateProjectionMatrix();
    this.key.shadow.normalBias = reach * 0.0022;
    this.key.shadow.bias = -0.0002;
  }

  /** Shadows clear away under a firing engine, and the light of the exhaust pools there instead. */
  fade(amount: number, fire: number): void {
    this.shadowPlane.material.opacity = 0.2 * amount;
    this.shadowPlane.visible = amount > 0.01;
    this.blob.material.opacity = amount;
    this.blob.visible = amount > 0.01;
    this.pool.material.uniforms.uPower!.value = fire;
    this.pool.visible = fire > 0.01;
  }
}
