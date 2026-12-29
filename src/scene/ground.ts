import {
  FramebufferTexture,
  LinearFilter,
  Matrix4,
  Mesh,
  PlaneGeometry,
  ShaderMaterial,
  Vector2,
  Vector3,
  type Box3,
} from "three";

/**
 * The polished floor of the dark studio: a pool of light around the foot of the model and a soft reflection of it.
 * The reflection reads the picture already on the canvas, so the model is drawn once.
 */
export class Ground {
  readonly mesh: Mesh<PlaneGeometry, ShaderMaterial>;
  private readonly size = new Vector2();
  private readonly uniforms = {
    uPicture: { value: null as FramebufferTexture | null },
    uTexel: { value: new Vector2() },
    uProject: { value: new Matrix4() },
    uFoot: { value: new Vector3() },
    uReach: { value: 1 },
    uHeight: { value: 1 },
    uAmount: { value: 1 },
  };

  constructor(plane: PlaneGeometry) {
    const material = new ShaderMaterial({
      uniforms: this.uniforms,
      transparent: true,
      premultipliedAlpha: true,
      depthWrite: false,
      vertexShader: /* glsl */ `
        varying vec3 vPlace;
        void main() {
          vec4 place = modelMatrix * vec4(position, 1.0);
          vPlace = place.xyz;
          gl_Position = projectionMatrix * viewMatrix * place;
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D uPicture;
        uniform vec2 uTexel;
        uniform mat4 uProject;
        uniform vec3 uFoot;
        uniform float uReach;
        uniform float uHeight;
        uniform float uAmount;
        varying vec3 vPlace;
        void main() {
          float away = length(vPlace.xz - uFoot.xz) / uReach;
          float pool = exp(-away * away * 7.0) * (1.0 - smoothstep(0.8, 1.0, away));
          vec3 colour = vec3(0.205, 0.202, 0.194);
          float alpha = pool * 0.95;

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
            mirrored *= (0.05 + 0.85 * grazing) * exp(-4.2 * rise / uHeight) / total;
          }
          float shine = max(mirrored.r, max(mirrored.g, mirrored.b));
          alpha = max(alpha, shine);
          // Eight bits are too few for a gradient this dark, so break its steps up.
          float grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5;
          gl_FragColor = vec4(colour * pool * 0.95 + mirrored + grain / 255.0, alpha + grain / 255.0) * uAmount;
        }`,
    });
    this.mesh = new Mesh(plane, material);
    this.mesh.renderOrder = -3;
    this.mesh.onBeforeRender = (renderer, _scene, camera) => {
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
  }

  fit(bounds: Box3, floor: number, reach: number): void {
    const { min, max } = bounds;
    const foot = this.uniforms.uFoot.value.set((min.x + max.x) / 2, floor, (min.z + max.z) / 2);
    this.uniforms.uHeight.value = max.y - min.y;
    this.uniforms.uReach.value = reach;
    this.mesh.position.copy(foot);
    this.mesh.scale.setScalar(reach * 2);
  }

  fade(amount: number): void {
    this.uniforms.uAmount.value = amount;
  }

  dispose(): void {
    this.uniforms.uPicture.value?.dispose();
    this.uniforms.uPicture.value = null;
  }
}
