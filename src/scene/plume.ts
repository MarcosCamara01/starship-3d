import {
  BufferAttribute,
  BufferGeometry,
  DoubleSide,
  DynamicDrawUsage,
  Group,
  InstancedMesh,
  Matrix4,
  NormalBlending,
  ShaderMaterial,
} from "three";
import { polar, skipBounds, TAU } from "./kit";

export interface PlumeOptions {
  exitRadius: number;
  /** Visible length at full power, metres. */
  length: number;
  /** Local y of the nozzle exit. */
  exitY: number;
  /** Vacuum plumes flare out and show no shock diamonds. */
  vacuum?: boolean;
  vent?: boolean;
  count?: number;
}

/**
 * Methalox exhaust for a LIGHT background. Additive glow vanishes on white, so this blends normally:
 * a violet mantle, a lavender core and Mach diamonds that stay readable on paper.
 */
export class Plume {
  readonly group = skipBounds(new Group());
  private readonly material: ShaderMaterial;
  private readonly mesh: InstancedMesh;

  constructor({ exitRadius, length, exitY, vacuum = false, vent = false, count = 1 }: PlumeOptions) {
    const cells = Math.min(10, length / (exitRadius * 1.22));
    this.material = new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: DoubleSide,
      blending: NormalBlending,
      forceSinglePass: true,
      uniforms: { uPower: { value: 0 }, uTime: { value: 0 }, uVacuum: { value: vacuum ? 1 : 0 }, uVent: { value: vent ? 1 : 0 } },
      vertexShader: /* glsl */ `
        attribute float aShell;
        uniform float uPower;
        varying float vT;
        varying float vShell;
        varying vec2 vFlow;
        varying vec3 vN;
        varying vec3 vView;
        void main() {
          vT = uv.y;
          vShell = aShell;
          float angle = uv.x * 6.2831853 + float(gl_InstanceID) * 2.4;
          vFlow = vec2(cos(angle), sin(angle));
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
        uniform float uVent;
        varying float vT;
        varying float vShell;
        varying vec2 vFlow;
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
          float radial = sqrt(max(0.0, 1.0 - facing * facing));
          float downstream = vT * 15.0 - uTime * 9.0;
          float eddy = noise(vFlow * 3.2 + vec2(0.0, downstream));
          float wisps = noise(vFlow * 8.0 + vec2(eddy, downstream * 1.7));
          float flow = 0.65 * eddy + 0.35 * wisps - 0.5;
          float fade = pow(max(0.0, 1.0 - vT), 1.55 + uVent) * smoothstep(0.0, 0.008, vT);
          float phase = vT * ${cells.toFixed(3)} + flow * (0.03 + 0.16 * vT);
          float cone = abs(fract(phase) * 2.0 - 1.0) + radial;
          float front = 1.0 - smoothstep(0.02, 0.16, abs(cone - 0.89));
          float core = 1.0 - smoothstep(0.32, 0.94, cone);
          float shock = (0.55 * front + core) * exp(-vT * 1.9) * (1.0 - uVacuum) * (1.0 - 0.62 * vShell);
          vec3 colour = mix(vec3(0.20, 0.31, 0.94), vec3(0.59, 0.39, 0.87), vShell);
          colour = mix(colour, vec3(0.69, 0.73, 1.0), clamp(vT + 0.28 * uVacuum + flow * 0.38, 0.0, 1.0));
          colour = mix(colour, vec3(0.96, 0.99, 1.0), min(1.0, shock * 1.6));
          float alpha = mix(0.78, 0.22, vShell) * (1.0 + flow * (0.7 + vShell));
          alpha *= mix(1.0, 0.58, uVacuum) * (1.0 - 0.28 * uVent);
          alpha = (alpha + shock) * facing * facing * fade * smoothstep(0.01, 0.42, uPower);
          gl_FragColor = vec4(colour, clamp(alpha, 0.0, 0.92));
        }`,
    });
    this.mesh = new InstancedMesh(shells(exitRadius, length, exitY, vacuum, count > 6, cells), this.material, count);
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
function shells(exitRadius: number, length: number, exitY: number, vacuum: boolean, coarse: boolean, cells: number): BufferGeometry {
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
      const waist = vacuum ? 1 + t * (2.9 - t) : 1 - 0.13 * Math.sin(Math.PI * t * cells) ** 2 * (1 - t) + t * 0.35 * id;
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

export function ventRing(count: number, y: number, start: number): Plume {
  const vents = new Plume({ exitRadius: 0.42, exitY: 0, length: 5.2, vacuum: true, vent: true, count });
  const outward = new Matrix4().makeRotationX(-Math.PI / 2 + 0.12);
  for (let i = 0; i < count; i++) {
    const phi = start + (i * TAU) / count;
    const origin = polar(phi, 4.22, y);
    vents.place(i, new Matrix4().makeRotationY(phi).multiply(outward).setPosition(origin));
  }
  return vents;
}
