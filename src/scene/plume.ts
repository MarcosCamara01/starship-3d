import {
  CylinderGeometry,
  DynamicDrawUsage,
  Group,
  InstancedMesh,
  Matrix4,
  NormalBlending,
  ShaderMaterial,
} from "three";
import type { Flame } from "../types";
import { polar, skipBounds, TAU } from "./kit";

type PlumeKind = "seaLevel" | "vacuum" | "vent";

export interface PlumeOptions {
  exitRadius: number;
  /** Visible length at full power, metres. */
  length: number;
  /** Local y of the nozzle exit. */
  exitY: number;
  /** A sea-level jet stays narrow and shows shock cells. In thin air it opens at once. A vent is a torn vacuum jet. */
  kind?: PlumeKind;
  count?: number;
  /** Radius of the whole bank of jets, for the light it throws. Default: one jet. */
  spread?: number;
}

/** Radius of the enclosing cylinder, in exit radii. */
const REACH = { seaLevel: 1.5, vacuum: 2.9, vent: 2.9 } as const;
/** A crowd covers the screen many times over, so its jets take fewer samples and a cheaper turbulence. */
const SAMPLES = { few: 6, many: 18 } as const;

/**
 * Methalox exhaust for a LIGHT background. Additive glow vanishes on white, so this blends normally.
 * Each jet is a cylinder whose pixels march through a round gas density: a blue-violet core, a lavender
 * shear layer and, at sea level, Mach disks where the jet reconverges. Nothing in it is a surface.
 */
export class Plume {
  readonly group = skipBounds(new Group());
  readonly flame: Flame;
  private readonly material: ShaderMaterial;
  private readonly mesh: InstancedMesh;

  constructor({ exitRadius, length, exitY, kind = "seaLevel", count = 1, spread = exitRadius }: PlumeOptions) {
    this.flame = { object: this.group, y: exitY, radius: spread, power: 0 };
    const reach = REACH[kind];
    this.material = new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: NormalBlending,
      // Jets in a crowd overlap, so each one carries less gas.
      defines: { SAMPLES: count > 6 ? SAMPLES.few : SAMPLES.many, OPACITY: count > 6 ? "0.62" : "1.55", PALE: count > 6 ? "0.38" : "0.0", [kind.toUpperCase()]: 1, ...(kind === "seaLevel" && count > 6 && { CROWD: 1 }) },
      uniforms: { uPower: { value: 0 }, uTime: { value: 0 } },
      // Gas space: the jet leaves the exit at s = 0 and runs along +s; both s and the radius are in exit radii.
      vertexShader: /* glsl */ `
        varying vec3 vGas;
        varying vec3 vRay;
        varying float vSeed;
        void main() {
          mat4 toWorld = modelMatrix * instanceMatrix;
          mat4 fromWorld = inverse(toWorld);
          vec3 eye = (fromWorld * vec4(cameraPosition, 1.0)).xyz;
          vec3 origin = vec3(0.0, ${exitY.toFixed(4)}, 0.0);
          float unit = ${exitRadius.toFixed(4)};
          vGas = (position - origin) / unit * vec3(1.0, -1.0, 1.0);
          vRay = (position - eye) / unit * vec3(1.0, -1.0, 1.0);
          vSeed = float(gl_InstanceID) * 7.31;
          gl_Position = projectionMatrix * viewMatrix * toWorld * vec4(position, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        const float LENGTH = ${(length / exitRadius).toFixed(4)};
        const float REACH = ${reach.toFixed(2)};
        uniform float uPower;
        uniform float uTime;
        varying vec3 vGas;
        varying vec3 vRay;
        varying float vSeed;
        float hash(vec3 p) {
          p = fract(p * 0.3183099 + 0.1);
          p *= 17.0;
          return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
        }
        float noise(vec3 p) {
          vec3 i = floor(p);
          vec3 f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(mix(hash(i), hash(i + vec3(1, 0, 0)), f.x), mix(hash(i + vec3(0, 1, 0)), hash(i + vec3(1, 1, 0)), f.x), f.y),
            mix(mix(hash(i + vec3(0, 0, 1)), hash(i + vec3(1, 0, 1)), f.x), mix(hash(i + vec3(0, 1, 1)), hash(i + vec3(1, 1, 1)), f.x), f.y),
            f.z);
        }
        float churn(vec3 p) {
          #ifdef CROWD
            return 0.5 + 0.25 * (sin(p.x * 2.3 + p.y * 1.7 + vSeed) + sin(p.z * 2.6 - p.y * 2.9));
          #else
            return noise(p + vSeed);
          #endif
        }
        void main() {
          vec3 ray = normalize(vRay);
          // Way out of the cylinder.
          float a = dot(ray.xz, ray.xz);
          float b = dot(vGas.xz, ray.xz);
          float c = dot(vGas.xz, vGas.xz) - REACH * REACH;
          float side = a > 1e-6 ? (-b + sqrt(max(0.0, b * b - a * c))) / a : 1e3;
          float ends = abs(ray.y) > 1e-6 ? ((ray.y > 0.0 ? LENGTH : 0.0) - vGas.y) / ray.y : 1e3;
          float path = max(0.0, min(side, ends));
          float stride = path / float(SAMPLES);
          float burn = 0.25 + 0.75 * uPower;
          float dither = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
          vec3 light = vec3(0.0);
          float clear = 1.0;
          for (int i = 0; i < SAMPLES; i++) {
            vec3 p = vGas + ray * stride * (float(i) + dither);
            float s = p.y / burn;
            float t = s / LENGTH;
            float r = length(p.xz);
            #ifdef SEALEVEL
              float eddy = churn(vec3(p.x * 2.1, s * 0.75 - uTime * 21.0, p.z * 2.1)) - 0.5;
              // Pressure-matched cells: the jet necks in at every Mach disk, less and less downstream.
              float cell = s / 2.35;
              float phase = fract(cell) - 0.5;
              float order = exp(-s * 0.085);
              float edge = 0.93 + 0.09 * cos(6.2832 * phase) * -order + 0.42 * t + eddy * (0.1 + 0.5 * t);
              float body = 1.0 - smoothstep(edge * 0.5, edge, r);
              float density = body * (0.62 * exp(-t * 1.9) + 0.1);
              // Mach disk, and the two shock cones that meet on it.
              float shock = 0.0;
              #ifndef CROWD
                float disk = exp(-pow(phase / 0.11, 2.0) - pow(r / 0.3, 2.0));
                float cone = exp(-pow((r - abs(phase) * 1.55) / 0.085, 2.0)) * body;
                shock = (disk * 1.7 + cone * 0.42) * order;
              #endif
              vec3 tint = mix(vec3(0.30, 0.36, 0.95), vec3(0.56, 0.46, 0.92), smoothstep(0.25, 1.0, r / edge));
              tint = mix(tint, vec3(0.76, 0.66, 0.93), smoothstep(0.1, 0.75, t));
              tint = mix(tint, vec3(0.82, 0.78, 0.99), PALE);
              tint = mix(tint, vec3(0.92, 0.94, 1.0), clamp(shock * 1.5, 0.0, 1.0));
              density = (density + shock * 0.85) * (0.86 + eddy * (0.25 + t));
            #else
              float grain = 1.6;
              #ifdef VENT
                grain = 2.6;
              #endif
              float eddy = churn(vec3(p.x * grain, s * 1.1 - uTime * 15.0, p.z * grain)) - 0.5;
              float edge = 0.97 + 1.75 * (1.0 - exp(-1.5 * t)) + eddy * 0.45 * t;
              float q = r / edge;
              // Expansion thins the gas as the square of the width. The barrel shock leaves a brighter rim.
              float thin = 1.0 / (edge * edge);
              float density = (1.0 - smoothstep(0.62, 1.0, q)) * thin * 0.36 + exp(-pow((q - 0.8) / 0.1, 2.0)) * thin * 0.2;
              vec3 tint = mix(vec3(0.27, 0.34, 0.93), vec3(0.62, 0.55, 0.93), smoothstep(0.0, 0.5, t));
              tint = mix(tint, vec3(0.80, 0.80, 0.98), exp(-q * q * 9.0) * exp(-t * 6.0) * 0.6);
              #ifdef VENT
                density *= 0.75 + 1.5 * max(0.0, eddy);
              #endif
            #endif
            density *= 1.0 - smoothstep(0.55, 1.0, t);
            density *= smoothstep(0.0, 0.06, s);
            float veil = exp(-density * stride * OPACITY);
            light += clear * (1.0 - veil) * tint;
            clear *= veil;
          }
          #ifdef CROWD
            // Six samples step over a Mach disk, so a crowded jet reads its cells once, where the ray passes nearest the axis.
            vec3 near = vGas + ray * max(0.0, -b / max(a, 1e-6));
            float along = near.y / burn;
            float off = abs(fract(along / 2.35) - 0.5);
            float away = length(near.xz);
            float gem = exp(-pow(off / 0.13, 2.0) - pow(away / 0.34, 2.0));
            gem += 0.28 * exp(-pow((away - off * 1.5) / 0.13, 2.0)) * (1.0 - smoothstep(0.45, 0.85, away));
            gem = min(1.0, gem) * exp(-along * 0.085) * smoothstep(0.0, 0.5, along) * min(1.0, 2.2 * (1.0 - clear));
            light = mix(light, vec3(0.93, 0.95, 1.0), gem);
            clear *= 1.0 - gem;
          #endif
          float alpha = 1.0 - clear;
          if (alpha < 0.004) discard;
          float flicker = 0.95 + 0.05 * noise(vec3(uTime * 19.0, vSeed, 0.0));
          gl_FragColor = vec4(light / alpha, min(0.96, alpha) * flicker * smoothstep(0.02, 0.35, uPower));
        }`,
    });
    const radius = exitRadius * reach;
    const hull = new CylinderGeometry(radius, radius, length, 20, 1).translate(0, exitY - length / 2, 0);
    this.mesh = new InstancedMesh(hull, this.material, count);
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
    this.flame.power = power;
    this.mesh.visible = power > 0.01;
    this.material.uniforms.uPower!.value = power;
    this.material.uniforms.uTime!.value = time;
  }
}

/** Exhaust of the ship engines leaving through the open bays of the truss, one jet to a bay. */
export function ventRing(count: number, y: number, start: number): Plume {
  const vents = new Plume({ exitRadius: 0.42, exitY: 0, length: 5.2, kind: "vent", count });
  const outward = new Matrix4().makeRotationX(-Math.PI / 2 + 0.12);
  for (let i = 0; i < count; i++) {
    const phi = start + (i * TAU) / count;
    vents.place(i, new Matrix4().makeRotationY(phi).multiply(outward).setPosition(polar(phi, 4.22, y)));
  }
  return vents;
}
