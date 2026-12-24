import {
  HalfFloatType, LinearFilter, Matrix4, Mesh, MeshLambertMaterial, PerspectiveCamera, Plane, Vector3, Vector4, WebGLRenderTarget,
  type BufferGeometry, type Scene, type WebGLRenderer,
} from 'three';
import type { DisposalRegistry } from '../engine/DisposalRegistry';
import { WAVE_GLSL } from './celRimMaterial';
import type { PaletteUniforms } from './MaskPaletteController';

/** Objects on this layer are drawn for the player but skipped in the mirror pass. */
export const NO_REFLECT_LAYER = 1;

/** Polished classroom-tile floor with a half-resolution planar reflection tinted by the mask palette. */
export class ReflectiveFloor {
  readonly mesh: Mesh<BufferGeometry, MeshLambertMaterial>;
  enabled = true;
  private readonly target: WebGLRenderTarget;
  private readonly mirror = new PerspectiveCamera();
  private readonly matrix = new Matrix4();
  private readonly plane = new Plane();
  private readonly normal = new Vector3(0, 1, 0);
  private readonly look = new Vector3();
  private readonly clip = new Vector4();
  private readonly q = new Vector4();

  constructor(geometry: BufferGeometry, palette: PaletteUniforms, registry: DisposalRegistry) {
    this.target = registry.track(new WebGLRenderTarget(4, 4, { type: HalfFloatType, minFilter: LinearFilter, magFilter: LinearFilter }));
    const material = registry.track(new MeshLambertMaterial());
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, palette, { tMirror: { value: this.target.texture }, uMirrorMatrix: { value: this.matrix } });
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vWp;\nvarying vec4 vMirror;\nuniform mat4 uMirrorMatrix;')
        .replace('#include <project_vertex>', '#include <project_vertex>\nvec4 wp4 = modelMatrix * vec4(transformed, 1.0);\nvWp = wp4.xyz;\nvMirror = uMirrorMatrix * wp4;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>
varying vec3 vWp;
varying vec4 vMirror;
uniform sampler2D tMirror;
uniform vec3 uFloorBase, uFloorTint, uRimColor;
uniform float uReflectivity, uTime;
${WAVE_GLSL}
float fHash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
float aaLine(float d, float w) { float f = fwidth(d); return 1.0 - smoothstep(w, w + f * 1.5, abs(d)); }`)
        .replace('#include <color_fragment>', `
vec2 cell = vWp.xz / 1.5;
vec2 id = floor(cell);
vec2 g = abs(fract(cell) - 0.5);
float grout = 1.0 - smoothstep(0.485 - fwidth(cell.x) * 1.5, 0.492, max(g.x, g.y));
float checker = mod(id.x + id.y, 2.0);
float worn = fHash(id);
vec2 wave = maskWave(vWp);
vec3 accent = mix(uAccentA, uAccentB, wave.x);
float radius = length(vWp.xz);
float ang = atan(vWp.z, vWp.x);
// Twelve dial spokes and hairline circles inlaid between the emissive trim rings.
float spoke = aaLine(sin(ang * 6.0) * radius / 6.0, 0.012) * step(5.3, radius) * step(radius, 16.8);
float inlay = max(spoke, max(aaLine(radius - 8.0, 0.012), aaLine(radius - 14.0, 0.012)));
diffuseColor.rgb = uFloorBase * (0.86 + 0.18 * checker + 0.10 * worn) * mix(0.62, 1.0, grout);
diffuseColor.rgb = mix(diffuseColor.rgb, accent * 0.55 + uFloorBase * 0.4, inlay * 0.55);`)
        .replace('#include <opaque_fragment>', `
vec3 V = normalize(vViewPosition);
float fres = pow(1.0 - saturate(dot(normal, V)), 2.4);
vec2 muv = vMirror.xy / vMirror.w;
float rough = (0.35 + 0.65 * worn) * 0.0035;
vec2 wob = vec2(sin(vWp.z * 2.1 + uTime * 0.7), cos(vWp.x * 1.8 + uTime * 0.6)) * 0.0014;
vec3 refl = vec3(0.0);
for (int i = 0; i < 5; i++) refl += texture2D(tMirror, muv + wob + vec2(0.0, (float(i) - 2.0) * rough * (1.0 + 3.0 * fres))).rgb;
refl = min(refl / 5.0, vec3(2.4)) * uFloorTint;
float k = clamp(uReflectivity * (0.35 + 0.9 * fres) * mix(0.55, 1.0, grout) * (0.85 + 0.15 * checker), 0.0, 0.9);
outgoingLight = mix(outgoingLight, refl, k);
outgoingLight += mix(uAccentB, vec3(1.0), 0.3) * wave.y * 1.6;
#include <opaque_fragment>`);
    };
    material.customProgramCacheKey = () => 'mirror-floor';
    this.mesh = new Mesh(geometry, material);
    this.mesh.receiveShadow = true;
  }

  setSize(w: number, h: number): void {
    this.target.setSize(Math.max(1, Math.round(w * 0.5)), Math.max(1, Math.round(h * 0.5)));
  }

  /** Render the scene from below the floor, clipped at the floor plane with an oblique frustum. */
  render(renderer: WebGLRenderer, scene: Scene, camera: PerspectiveCamera): void {
    if (!this.enabled) return;
    const { mirror } = this;
    camera.updateMatrixWorld();
    mirror.position.setFromMatrixPosition(camera.matrixWorld);
    camera.getWorldDirection(this.look);
    mirror.up.set(0, 1, 0).applyQuaternion(camera.quaternion);
    mirror.position.y *= -1;
    this.look.y *= -1;
    mirror.up.y *= -1;
    this.look.add(mirror.position);
    mirror.lookAt(this.look);
    mirror.far = camera.far;
    mirror.updateMatrixWorld();
    mirror.projectionMatrix.copy(camera.projectionMatrix);

    this.matrix.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
    this.matrix.multiply(mirror.projectionMatrix).multiply(mirror.matrixWorldInverse);

    this.plane.setFromNormalAndCoplanarPoint(this.normal, this.look.set(0, 0, 0)).applyMatrix4(mirror.matrixWorldInverse);
    const { clip, q } = this;
    clip.set(this.plane.normal.x, this.plane.normal.y, this.plane.normal.z, this.plane.constant);
    const p = mirror.projectionMatrix.elements;
    q.set((Math.sign(clip.x) + p[8]!) / p[0]!, (Math.sign(clip.y) + p[9]!) / p[5]!, -1, (1 + p[10]!) / p[14]!);
    clip.multiplyScalar(2 / clip.dot(q));
    p[2] = clip.x;
    p[6] = clip.y;
    p[10] = clip.z + 1 - 0.003;
    p[14] = clip.w;

    this.mesh.visible = false;
    renderer.shadowMap.autoUpdate = false; // the main pass refreshes shadows once per frame
    renderer.setRenderTarget(this.target);
    renderer.clear();
    renderer.render(scene, mirror);
    renderer.shadowMap.autoUpdate = true;
    this.mesh.visible = true;
  }
}
