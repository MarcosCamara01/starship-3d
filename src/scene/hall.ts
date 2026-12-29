import {
  BackSide,
  BoxGeometry,
  DoubleSide,
  FramebufferTexture,
  Group,
  LinearFilter,
  Matrix4,
  Mesh,
  PlaneGeometry,
  ShaderMaterial,
  Vector2,
  Vector3,
  type Box3,
  type ShaderMaterialParameters,
} from "three";

/** Width of the hall against the model. The camera frames a model from 2.7 times its size, short of the near walls. */
const ROOM = 3.4;
/** Height of the walls against their width, and how far they go on below the floor for a camera that sinks under it. */
const WALL = 0.8;
const PIT = 0.3;
/** The vehicle and its sections all stand in the hall that suits the whole stack, in metres. */
const VEHICLE = 127;
/** Panels along one wall, 15 m each around the vehicle. */
const PANELS = 28;

const PLACE = /* glsl */ `
  varying vec3 vPlace;
  varying vec3 vFacing;
  void main() {
    vec4 place = modelMatrix * vec4(position, 1.0);
    vPlace = place.xyz;
    vFacing = normal;
    gl_Position = projectionMatrix * viewMatrix * place;
  }`;

const SHARED = /* glsl */ `
  uniform vec3 uFoot;
  uniform float uSide;
  uniform float uWalls;
  varying vec3 vPlace;
  varying vec3 vFacing;
  const vec3 TINT = vec3(1.0, 0.985, 0.955);

  // Joints fade out where a panel gets too small to draw them.
  float joint(float x, float width) {
    float pixel = fwidth(x);
    float gap = abs(fract(x) - 0.5);
    return smoothstep(0.5 - width - pixel * 1.5, 0.5 - width, gap) * (1.0 - smoothstep(0.12, 0.4, pixel));
  }
  // How far behind the model, seen from the camera. The hall is dark on this side of it, so its edges never show.
  float behind(vec3 q) {
    return dot(q.xz, normalize(uFoot.xz - cameraPosition.xz));
  }
  // 1 once the camera is at floor level or under it. The last metres blend the floor into the walls below it.
  float sunk() {
    return 1.0 - smoothstep(0.0, 0.01, (cameraPosition.y - uFoot.y) / uSide);
  }
  // Eight bits are too few for a gradient this dark, so break its steps up.
  float grain() {
    return (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5) / 255.0;
  }`;

/**
 * The hall of the dark studio: a polished floor with a pool of light, and panelled walls lit behind the model.
 * The reflection in the floor reads the picture already on the canvas, so the model is drawn once.
 */
export class Hall {
  readonly group = new Group();
  private readonly floor: Mesh<PlaneGeometry, ShaderMaterial>;
  private readonly walls: Mesh<BoxGeometry, ShaderMaterial>;
  private readonly size = new Vector2();
  private shown = 0;
  private amount = 1;
  private readonly uniforms = {
    uPicture: { value: null as FramebufferTexture | null },
    uTexel: { value: new Vector2() },
    uProject: { value: new Matrix4() },
    uFoot: { value: new Vector3() },
    uSide: { value: 1 },
    uReach: { value: 1 },
    uHeight: { value: 1 },
    uAmount: { value: 1 },
    uWalls: { value: 0 },
  };

  constructor(plane: PlaneGeometry) {
    const material = (fragmentShader: string, more: ShaderMaterialParameters = {}) =>
      new ShaderMaterial({
        uniforms: this.uniforms,
        transparent: true,
        premultipliedAlpha: true,
        depthWrite: false,
        vertexShader: PLACE,
        fragmentShader: SHARED + fragmentShader,
        ...more,
      });
    this.floor = new Mesh(
      plane,
      material(/* glsl */ `
        uniform sampler2D uPicture;
        uniform vec2 uTexel;
        uniform mat4 uProject;
        uniform float uReach;
        uniform float uHeight;
        uniform float uAmount;
        void main() {
          vec3 q = (vPlace - uFoot) / uSide;
          float away = length(vPlace.xz - uFoot.xz) / uReach;
          float pool = exp(-away * away * 7.0) * (1.0 - smoothstep(0.8, 1.0, away));
          float r = length(q.xz);
          float inside = step(max(abs(q.x), abs(q.z)), 0.5);
          float slabs = max(joint(q.x * ${PANELS}.0, 0.007), joint(q.z * ${PANELS}.0, 0.007));
          if (!gl_FrontFacing) {
            // From below the floor is glass, so the engines stay in view, and its joints pass behind the model.
            float model = texture2D(uPicture, gl_FragCoord.xy * uTexel).a;
            float line = 0.11 * slabs * (1.0 - model) * smoothstep(0.05, 0.2, r) * (1.0 - smoothstep(0.3, 0.6, r)) * inside * uWalls * uAmount;
            gl_FragColor = vec4(TINT * line, line);
            return;
          }
          float hall = (0.085 + 0.08 * exp(-r * r * 14.0) + 0.08 * pool) * (1.0 - 0.2 * slabs);
          float cover = mix(1.0 - smoothstep(0.12, 0.42, r), 1.0 - smoothstep(0.52, 0.7, r), smoothstep(0.0, 0.3, behind(q)));
          float level = mix(0.202, hall, uWalls);
          float alpha = max(pool * 0.95, cover * inside * uWalls);

          // Follow the mirrored ray to the upright plane through the axis of the model, which is where the model stands.
          vec3 ray = normalize(vPlace - cameraPosition);
          float grazing = pow(1.0 - clamp(-ray.y, 0.0, 1.0), 5.0);
          vec2 facing = normalize(uFoot.xz - cameraPosition.xz);
          float travel = dot(uFoot.xz - vPlace.xz, facing) / max(1e-4, dot(ray.xz, facing));
          vec3 mirrored = vec3(0.0);
          float rise = -ray.y * travel;
          if (travel > 0.0 && rise < uHeight) {
            vec4 seen = uProject * vec4(vPlace.x + ray.x * travel, uFoot.y + rise, vPlace.z + ray.z * travel, 1.0);
            vec2 at = seen.xy / seen.w * 0.5 + 0.5;
            // A floor that is not a mirror: the higher the thing it shows, the more it smears.
            vec2 spread = uTexel * (1.0 + 26.0 * sqrt(rise / uHeight));
            float total = 0.0;
            for (int i = -2; i <= 2; i++) {
              for (int j = -2; j <= 2; j++) {
                vec2 step = vec2(float(i), float(j));
                float weight = exp(-dot(step, step) * 0.35);
                mirrored += texture2D(uPicture, at + step * spread * vec2(0.45, 1.0)).rgb * weight;
                total += weight;
              }
            }
            mirrored *= (0.05 + 0.85 * grazing) * exp(-4.2 * rise / uHeight) * (1.0 - smoothstep(0.6, 0.95, r)) / total;
          }
          vec3 colour = TINT * level * alpha + mirrored;
          alpha = max(alpha, max(mirrored.r, max(mirrored.g, mirrored.b)));
          gl_FragColor = vec4(colour + grain(), alpha + grain()) * uAmount * (1.0 - sunk() * uWalls);
        }`,
        { side: DoubleSide, forceSinglePass: true },
      ),
    );
    const box = new BoxGeometry(1, WALL + PIT, 1).translate(0, (WALL - PIT) / 2, 0);
    // A box lists its sides as right, left, top, bottom, front and back, six indices each. The hall has no lid.
    const sides = Array.from(box.index?.array ?? []);
    box.setIndex([...sides.slice(0, 12), ...sides.slice(24)]);
    this.walls = new Mesh(
      box,
      material(
        /* glsl */ `
        float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
        void main() {
          vec3 q = (vPlace - uFoot) / uSide;
          vec3 eye = (cameraPosition - uFoot) / uSide;
          float along = abs(vFacing.x) > 0.5 ? q.z : q.x;
          vec2 panel = vec2(along, q.y * 0.5) * ${PANELS}.0;
          float light = 0.045 + 0.185 * exp(-pow((q.y - 0.19) / 0.19, 2.0));
          light *= mix(1.0, 0.62, smoothstep(0.12, 0.5, abs(along)));
          light *= mix(0.6, 1.0, smoothstep(0.0, 0.07, q.y));
          light *= 0.95 + 0.1 * hash(floor(panel + 0.5));
          light *= 1.0 - 0.2 * max(joint(panel.x, 0.006), joint(panel.y, 0.004));
          light *= 1.0 - 0.24 * joint(along * ${PANELS / 4}.0, 0.03);
          light = mix(light, 0.085, smoothstep(0.0, -0.06, q.y));
          float cover = smoothstep(0.08, 0.36, behind(q)) * (1.0 - smoothstep(0.34, ${WALL - 0.04}, q.y));
          // From far off the hall would be a box.
          cover *= (1.0 - smoothstep(0.95, 1.5, length(eye))) * uWalls * (q.y < 0.0 ? sunk() : 1.0);
          gl_FragColor = vec4(TINT * light * cover + grain(), cover + grain());
        }`,
        { side: BackSide },
      ),
    );
    // The floor goes first, so that it mirrors the model without the walls.
    this.floor.renderOrder = -4;
    this.walls.renderOrder = -3;
    this.floor.onBeforeRender = (renderer, _scene, camera) => {
      renderer.getDrawingBufferSize(this.size);
      const { width, height } = this.size;
      let picture = this.uniforms.uPicture.value;
      if (picture?.image.width !== width || picture.image.height !== height) {
        picture?.dispose();
        picture = new FramebufferTexture(width, height);
        picture.minFilter = picture.magFilter = LinearFilter;
        this.uniforms.uPicture.value = picture;
        this.uniforms.uTexel.value.set(1 / width, 1 / height);
      }
      renderer.copyFramebufferToTexture(picture);
      this.uniforms.uProject.value.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    };
    this.group.add(this.floor, this.walls);
  }

  /** Width of the hall, in metres. */
  get side(): number {
    return this.uniforms.uSide.value;
  }

  fit(bounds: Box3, floor: number, bench: boolean): void {
    const { uFoot, uSide, uReach, uHeight } = this.uniforms;
    const { min, max } = bounds;
    const model = min.distanceTo(max);
    const side = ROOM * (bench ? model : Math.max(VEHICLE, model));
    const resized = Math.max(side / uSide.value, uSide.value / side) > 1.2;
    const moved = Math.abs(floor - uFoot.value.y) > side * 0.02;
    if (resized || moved) this.shown = 0;
    uFoot.value.set((min.x + max.x) / 2, floor, (min.z + max.z) / 2);
    uSide.value = side;
    uReach.value = model * 0.475;
    uHeight.value = max.y - min.y;
    this.walls.position.copy(uFoot.value);
    this.walls.scale.setScalar(side);
    // The floor runs on past the camera, which a low view of the reflection reaches.
    this.floor.position.copy(uFoot.value);
    this.floor.scale.setScalar(side * 2);
  }

  /** The walls light up again after the hall changes size. Returns whether there is anything new to draw. */
  light(dt: number, instant: boolean): boolean {
    if (this.shown === 1 || !this.group.visible) return false;
    this.shown = instant || this.shown > 0.995 ? 1 : this.shown + (1 - this.shown) * (1 - Math.exp(-5 * dt));
    this.uniforms.uWalls.value = this.shown * this.amount;
    return true;
  }

  /** `walls` is the share of the hall that shows, `floor` that of the light around the model. */
  fade(floor: number, walls: number): void {
    this.amount = walls;
    this.uniforms.uAmount.value = floor;
    this.uniforms.uWalls.value = this.shown * walls;
    this.floor.visible = floor > 0.01;
    this.walls.visible = this.uniforms.uWalls.value > 0.01;
  }

  dispose(): void {
    this.uniforms.uPicture.value?.dispose();
    this.uniforms.uPicture.value = null;
  }
}
