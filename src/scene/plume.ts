import {
  BufferAttribute,
  BufferGeometry,
  DoubleSide,
  DynamicDrawUsage,
  Group,
  InstancedMesh,
  NormalBlending,
  ShaderMaterial,
  type Matrix4,
} from "three";
import { skipBounds, TAU } from "./kit";

export interface PlumeOptions {
  exitRadius: number;
  /** Visible length at full power, metres. */
  length: number;
  /** Local y of the nozzle exit. */
  exitY: number;
  /** Vacuum plumes flare out and show no shock diamonds. */
  vacuum?: boolean;
  count?: number;
}

/** Normal blending preserves the shock cells even where dozens of jets overlap. */
export class Plume {
  readonly group = skipBounds(new Group());
  private readonly material: ShaderMaterial;
  private readonly mesh: InstancedMesh;

  constructor(darkStudio: { value: boolean }, { exitRadius, length, exitY, vacuum = false, count = 1 }: PlumeOptions) {
    this.material = new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: DoubleSide,
      blending: NormalBlending,
      uniforms: { uDark: darkStudio, uPower: { value: 0 }, uTime: { value: 0 }, uVacuum: { value: vacuum ? 1 : 0 } },
      vertexShader: /* glsl */ `
        attribute float aShell;
        uniform float uPower;
        varying float vT;
        varying float vShell;
        varying float vAngle;
        varying vec3 vN;
        varying vec3 vView;
        void main() {
          vT = uv.y;
          vShell = aShell;
          vAngle = uv.x;
          vec3 p = position;
          p.y = ${exitY.toFixed(3)} + (p.y - ${exitY.toFixed(3)}) * (0.25 + 0.75 * uPower);
          vec4 world = modelMatrix * instanceMatrix * vec4(p, 1.0);
          vec4 mv = viewMatrix * world;
          vN = normalize(normalMatrix * mat3(instanceMatrix) * normal);
          vView = normalize(-mv.xyz);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        uniform float uPower;
        uniform float uTime;
        uniform float uVacuum;
        uniform bool uDark;
        varying float vT;
        varying float vShell;
        varying float vAngle;
        varying vec3 vN;
        varying vec3 vView;
        float hash(float n) { return fract(sin(n) * 43758.5453); }
        float noise(vec2 p) {
          vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
          float n = i.x + i.y * 57.0;
          return mix(mix(hash(n), hash(n + 1.0), f.x), mix(hash(n + 57.0), hash(n + 58.0), f.x), f.y);
        }
        void main() {
          float facing = abs(dot(normalize(vN), normalize(vView)));
          float body = pow(facing, 1.4);
          float ripple = noise(vec2(vAngle * 14.0, vT * 16.0 - uTime * 26.0));
          float flicker = 0.92 + 0.08 * noise(vec2(uTime * 24.0, 3.0));
          float fade = pow(1.0 - vT, 1.35) * smoothstep(0.0, 0.015, vT);
          float cells = vT * 9.0;
          float cell = fract(cells);
          float radial = sqrt(max(0.0, 1.0 - facing * facing));
          float shock = abs(cell - 0.5) * 2.4 + radial;
          float diamond = (1.0 - smoothstep(0.52, 1.04, shock)) * exp(-vT * 2.2) * (1.0 - uVacuum);
          vec3 mantle = mix(vec3(0.32, 0.38, 0.91), vec3(0.69, 0.60, 0.92), smoothstep(0.02, 0.45, vT));
          vec3 core = mix(vec3(0.39, 0.46, 0.98), vec3(0.78, 0.67, 1.0), smoothstep(0.0, 0.7, vT));
          if (uDark) {
            mantle = mix(vec3(0.18, 0.31, 0.96), vec3(0.53, 0.32, 0.89), smoothstep(0.0, 0.38, vT));
            float heat = (1.0 - smoothstep(0.0, 0.42, vT)) * body;
            core = mix(vec3(0.36, 0.47, 1.0), vec3(0.90, 0.95, 1.0), heat);
          }
          vec3 colour = mix(core, mantle, vShell);
          colour = mix(colour, vec3(0.92, 0.97, 1.0), clamp(diamond * (uDark ? 2.2 : 1.65 - vShell), 0.0, 1.0));
          float alpha = mix(0.62, 0.24, vShell) * body * fade * (0.8 + 0.35 * ripple);
          if (uDark) alpha *= mix(1.12, 0.58, vShell);
          alpha += diamond * (uDark ? 1.05 : 0.72) * (1.0 - 0.6 * vShell) * body;
          alpha *= mix(1.0, 0.5, uVacuum) * flicker * smoothstep(0.02, 0.35, uPower);
          gl_FragColor = vec4(colour, clamp(alpha, 0.0, 0.92));
        }`,
    });
    this.mesh = new InstancedMesh(shells(exitRadius, length, exitY, vacuum, count > 6), this.material, count);
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 10;
    this.mesh.visible = false;
    this.group.add(this.mesh);
  }

  /** Pose with the same matrices as the engines. */
  place(i: number, matrix: Matrix4): void {
    this.mesh.setMatrixAt(i, matrix);
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  update(power: number, time: number): void {
    this.mesh.visible = power > 0.01;
    this.material.uniforms.uPower!.value = power;
    this.material.uniforms.uTime!.value = time;
  }
}

/** Nested jet surfaces: a tight core with shock-cell waisting inside a wider mantle. */
function shells(exitRadius: number, length: number, exitY: number, vacuum: boolean, coarse: boolean): BufferGeometry {
  const RADIAL = coarse ? 14 : 28;
  const AXIAL = coarse ? 45 : 60;
  const position: number[] = [];
  const normal: number[] = [];
  const uv: number[] = [];
  const shell: number[] = [];
  const index: number[] = [];
  for (const [id, scale] of [[0, 0.62], [0.5, 0.82], [1, 0.985]] as const) {
    const base = position.length / 3;
    for (let j = 0; j <= AXIAL; j++) {
      const t = j / AXIAL;
      const waist = vacuum ? 1 + t * 1.9 : 1 - 0.13 * Math.sin(Math.PI * t * 9) ** 2 * (1 - t) + t * 0.35 * id;
      const r = exitRadius * scale * waist * (vacuum ? 1 : 1 - 0.4 * t * (1 - id));
      for (let i = 0; i <= RADIAL; i++) {
        const a = (i / RADIAL) * TAU;
        position.push(Math.sin(a) * r, exitY + 0.02 - t * length, Math.cos(a) * r);
        normal.push(Math.sin(a), 0, Math.cos(a));
        uv.push(i / RADIAL, t);
        shell.push(id);
      }
    }
    for (let j = 0; j < AXIAL; j++) {
      for (let i = 0; i < RADIAL; i++) {
        const k = base + j * (RADIAL + 1) + i;
        index.push(k, k + RADIAL + 1, k + 1, k + 1, k + RADIAL + 1, k + RADIAL + 2);
      }
    }
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array(position), 3));
  g.setAttribute("normal", new BufferAttribute(new Float32Array(normal), 3));
  g.setAttribute("uv", new BufferAttribute(new Float32Array(uv), 2));
  g.setAttribute("aShell", new BufferAttribute(new Float32Array(shell), 1));
  g.setIndex(index);
  return g;
}
