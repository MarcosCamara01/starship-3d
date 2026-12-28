import {
  BackSide,
  ShaderMaterial,
  CanvasTexture,
  DirectionalLight,
  Group,
  HemisphereLight,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  PMREMGenerator,
  Scene,
  ShadowMaterial,
  SphereGeometry,
  SRGBColorSpace,
  type Box3,
  type WebGLRenderTarget,
  type WebGLRenderer,
} from "three";

/**
 * A photographer's cyclorama as an image-based light: warm white surround, tall strip softboxes for long
 * highlights on cylinders, and black flags so polished steel has something dark to reflect.
 */
export function studioEnvironment(renderer: WebGLRenderer): WebGLRenderTarget {
  const room = new Scene();
  const dome = new Mesh(new SphereGeometry(20, 32, 16), new ShaderMaterial({
    side: BackSide,
    vertexShader: `
      varying vec3 direction;
      void main() {
        direction = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      }`,
    fragmentShader: `
      varying vec3 direction;
      float strip(vec2 azimuth, float angle, float width) {
        float a = radians(angle);
        float d = distance(azimuth, vec2(sin(a), cos(a))) / width;
        return 1.0 - smoothstep(0.12, 1.0, d);
      }
      void main() {
        vec3 n = normalize(direction);
        vec2 az = n.xz / max(length(n.xz), 0.0001);
        float wall = 1.0 - smoothstep(0.37, 0.83, abs(n.y - 0.11));
        float flags = strip(az, 69., .43) + strip(az, 161., .38)
                    + strip(az, 248., .46) + strip(az, 338., .34);
        vec3 room = mix(vec3(.22, .245, .28), vec3(.79, .78, .76), smoothstep(.08, .86, -n.y));
        room *= 1.0 - .98 * flags * wall;
        vec3 warm = vec3(1., .956, .89);
        vec3 cool = vec3(.81, .91, 1.);
        room += wall * (warm * (7.2 * strip(az, 116., .32) + 3.8 * strip(az, 204., .26))
                      + cool * (5.4 * strip(az, 19., .18) + 6. * strip(az, 295., .21)));
        float ceiling = smoothstep(.46, .95, n.y) * (1. - smoothstep(.04, .52, abs(n.x)));
        gl_FragColor = vec4(room + 2.8 * ceiling, 1.);
      }`,
  }));
  room.add(dome);
  const pmrem = new PMREMGenerator(renderer);
  const target = pmrem.fromScene(room, 0, 0.1, 60);
  pmrem.dispose();
  dome.geometry.dispose();
  dome.material.dispose();
  return target;
}

function contactBlob(): CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 256;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const g = ctx.createRadialGradient(128, 128, 0, 128, 128, 128);
    g.addColorStop(0, "rgba(255,255,255,0.74)");
    g.addColorStop(0.36, "rgba(255,255,255,0.55)");
    g.addColorStop(0.54, "rgba(255,255,255,0.20)");
    g.addColorStop(0.8, "rgba(255,255,255,0.04)");
    g.addColorStop(1, "rgba(255,255,255,0)");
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
  readonly key = new DirectionalLight("#fff6ed", 1.85);
  private readonly rim = new DirectionalLight("#d3e6ff", 1.15);
  private readonly spill: Mesh<PlaneGeometry, MeshBasicMaterial>;
  private readonly shadowPlane: Mesh<PlaneGeometry, ShadowMaterial>;
  private readonly blob: Mesh<PlaneGeometry, MeshBasicMaterial>;

  constructor(shadowSize: number) {
    this.key.castShadow = true;
    this.key.shadow.mapSize.set(shadowSize, shadowSize);
    this.key.shadow.radius = 7;
    this.key.shadow.intensity = 0.8;
    const plane = new PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    this.shadowPlane = new Mesh(plane, new ShadowMaterial({ color: "#242939", opacity: 0.15, depthWrite: false }));
    this.shadowPlane.receiveShadow = true;
    const map = contactBlob();
    this.blob = new Mesh(plane, new MeshBasicMaterial({ map, color: "#252329", transparent: true, depthWrite: false }));
    this.spill = new Mesh(plane, new MeshBasicMaterial({
      map, color: "#a6acff", transparent: true, depthWrite: false, toneMapped: false,
    }));
    this.rim.position.set(-1.6, 0.55, -1);
    this.group.add(this.rim, this.spill);
    this.blob.renderOrder = -1;
    this.shadowPlane.renderOrder = -2;
    this.group.add(new HemisphereLight("#ffffff", "#dbdad8", 0.21), this.key, this.key.target, this.shadowPlane, this.blob);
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
    this.blob.scale.set(w * 1.58, 1, d * 1.58);
    this.spill.position.copy(this.blob.position);
    this.spill.scale.set(w * 2.1, 1, d * 2.1);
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

  /** The floor clears away under a firing engine, so the plume never appears to hit paper. */
  fade(amount: number, power: number): void {
    this.spill.visible = power > 0.01;
    this.spill.material.opacity = power * 0.54;
    this.blob.material.opacity = amount;
    this.shadowPlane.material.opacity = 0.15 * amount;
    this.blob.visible = this.shadowPlane.visible = amount > 0.01;
  }
}
