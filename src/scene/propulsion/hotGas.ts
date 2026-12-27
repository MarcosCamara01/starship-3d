import { BufferAttribute, FrontSide, Group, Mesh, NormalBlending, ShaderMaterial, type BufferGeometry } from "three";
import { merge, revolve, skipBounds, type P2 } from "../kit";

interface GasVolume {
  /** Closed profile of the burning region. */
  profile: readonly P2[];
  /** 0 = fuel-rich red, 1 = oxygen-rich or stoichiometric white-hot. */
  heat: number;
  /** Axis offset in x. */
  x?: number;
}

/**
 * Combustion made visible for a LIGHT background: warm, normally blended volumes that are dense where the
 * eye looks through the most gas and thin at the silhouette. Below `fadeFrom` the gas turns to exhaust.
 */
export class HotGas {
  readonly group = skipBounds(new Group());
  private readonly material: ShaderMaterial;

  constructor(volumes: readonly GasVolume[], fade: { from: number; to: number }) {
    this.material = new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: FrontSide,
      blending: NormalBlending,
      uniforms: { uPower: { value: 0 }, uTime: { value: 0 } },
      vertexShader: /* glsl */ `
        attribute float aHeat;
        varying float vHeat;
        varying float vY;
        varying vec2 vUv;
        varying vec3 vN;
        varying vec3 vView;
        void main() {
          vHeat = aHeat;
          vY = position.y;
          vUv = uv;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vN = normalize(normalMatrix * normal);
          vView = normalize(-mv.xyz);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        uniform float uPower;
        uniform float uTime;
        varying float vHeat;
        varying float vY;
        varying vec2 vUv;
        varying vec3 vN;
        varying vec3 vView;
        float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
        float noise(vec2 p) {
          vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
        }
        void main() {
          float facing = clamp(dot(normalize(vN), normalize(vView)), 0.0, 1.0);
          float flow = noise(vec2(vUv.x * 14.0, vY * 5.0 + uTime * 5.0)) * 0.7 + noise(vec2(vUv.x * 34.0, vY * 11.0 + uTime * 11.0)) * 0.3;
          float depth = pow(facing, 0.9);
          vec3 edge = mix(vec3(0.80, 0.20, 0.06), vec3(0.96, 0.42, 0.10), vHeat);
          vec3 heart = mix(vec3(0.98, 0.52, 0.16), vec3(1.0, 0.90, 0.62), vHeat);
          vec3 colour = mix(edge, heart, clamp(pow(facing, 1.8) * (0.86 + 0.3 * flow), 0.0, 1.0));
          float spent = 1.0 - smoothstep(${fade.to.toFixed(3)}, ${fade.from.toFixed(3)}, vY);
          colour = mix(colour, vec3(0.93, 0.52, 0.36), spent * 0.8);
          float alpha = (0.25 + 0.68 * depth) * (0.86 + 0.18 * flow) * mix(1.0, 0.16, spent);
          gl_FragColor = vec4(colour, clamp(alpha * smoothstep(0.0, 0.7, uPower), 0.0, 0.94));
        }`,
    });
    const parts: BufferGeometry[] = volumes.map(({ profile, heat, x = 0 }) => {
      const g = revolve(profile, { segments: 64 }).translate(x, 0, 0);
      // The heat travels through merge() in the spare uv channel, then becomes its own attribute.
      const uv = g.getAttribute("uv");
      for (let i = 0; i < uv.count; i++) uv.setY(i, heat);
      return g;
    });
    const geometry = merge(parts);
    const uv = geometry.getAttribute("uv");
    geometry.setAttribute("aHeat", new BufferAttribute(Float32Array.from({ length: uv.count }, (_, i) => uv.getY(i)), 1));
    const mesh = new Mesh(geometry, this.material);
    mesh.renderOrder = 5;
    this.group.add(mesh);
  }

  update(power: number, time: number): void {
    this.group.visible = power > 0.01;
    this.material.uniforms.uPower!.value = power;
    this.material.uniforms.uTime!.value = time;
  }
}
