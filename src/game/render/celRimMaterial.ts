import {
  AdditiveBlending, BackSide, Color, DataTexture, MeshToonMaterial, NearestFilter, RedFormat, ShaderMaterial, UniformsLib, UniformsUtils,
  type IUniform,
} from 'three';
import type { DisposalRegistry } from '../engine/DisposalRegistry';
import type { PaletteUniforms } from './MaskPaletteController';

export interface CelInstanceUniforms {
  uFlash: IUniform<number>;
  uFlashColor: IUniform<Color>;
  uDissolve: IUniform<number>;
  uDissolveColor: IUniform<Color>;
  uGlow: IUniform<number>;
  uRimBoost: IUniform<number>;
}

export const createCelInstance = (): CelInstanceUniforms => ({
  uFlash: { value: 0 },
  uFlashColor: { value: new Color(1, 1, 1) },
  uDissolve: { value: 0 },
  uDissolveColor: { value: new Color('#c79bff') },
  uGlow: { value: 1 },
  uRimBoost: { value: 1 },
});

/** Three hard bands with a slightly lifted terminator, sampled nearest: the painted-shadow look. */
export function createCelRamp(registry: DisposalRegistry): DataTexture {
  const n = 64;
  const data = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const ndl = (i / (n - 1)) * 2 - 1;
    data[i] = ndl > 0.42 ? 255 : ndl > 0.02 ? 208 : ndl > -0.12 ? 92 : 46;
  }
  const t = registry.track(new DataTexture(data, n, 1, RedFormat));
  t.minFilter = t.magFilter = NearestFilter;
  t.needsUpdate = true;
  return t;
}

export const WAVE_GLSL = /* glsl */ `
uniform float uMaskBlend;
uniform vec3 uAccentA, uAccentB, uWaveOrigin;
// x: blend toward the new accent, y: bright crest of the travelling wave
vec2 maskWave(vec3 wp) {
  if (uMaskBlend >= 1.0) return vec2(1.0, 0.0);
  float d = uMaskBlend * 46.0 - distance(wp.xz, uWaveOrigin.xz) - wp.y * 0.35;
  return vec2(smoothstep(0.0, 0.9, d), exp(-d * d * 1.6) * (1.0 - uMaskBlend));
}`;

const DISSOLVE_GLSL = /* glsl */ `
uniform float uDissolve;
uniform vec3 uDissolveColor;
float dHash(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
float dNoise(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(dHash(i), dHash(i + vec3(1,0,0)), f.x), mix(dHash(i + vec3(0,1,0)), dHash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(dHash(i + vec3(0,0,1)), dHash(i + vec3(1,0,1)), f.x), mix(dHash(i + vec3(0,1,1)), dHash(i + vec3(1,1,1)), f.x), f.y), f.z);
}
float dissolveMask(vec3 p) { return uDissolve <= 0.0 ? 1.0 : dNoise(p * 6.5) * 0.75 + dNoise(p * 19.0) * 0.25 - uDissolve * 1.08; }`;

/**
 * Cel shading on top of MeshToonMaterial (so lights, shadows, fog and skinning stay stock) plus:
 * mask-accent tint with the shift wave, hard rim light, a gloss band, fake mirror reflections, hit flash
 * and dissolve. Reads baked `color` and `aFx` (tint, emit, gloss) attributes.
 */
export function createCelRimMaterial(opts: {
  registry: DisposalRegistry;
  palette: PaletteUniforms;
  ramp: DataTexture;
  instance?: CelInstanceUniforms;
}): MeshToonMaterial {
  const { palette, ramp } = opts;
  const instance = opts.instance ?? createCelInstance();
  const m = opts.registry.track(new MeshToonMaterial({ vertexColors: true, gradientMap: ramp }));
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, palette, instance);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 aFx;\nvarying vec3 vFx, vWp, vBind;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvFx = aFx; vBind = position; vWp = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vFx, vWp, vBind;
uniform vec3 uRimColor, uFlashColor, uSkyTop, uSkyHorizon, uFloorTint;
uniform float uRimIntensity, uFlash, uGlow, uRimBoost, uTime;
${WAVE_GLSL}
${DISSOLVE_GLSL}`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
float dv = dissolveMask(vBind);
if (dv < 0.0) discard;
vec2 wave = maskWave(vWp);
vec3 accent = mix(uAccentA, uAccentB, wave.x);
float lum = dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11));
diffuseColor.rgb = mix(diffuseColor.rgb, accent * (0.30 + 0.80 * lum), vFx.x);`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * vFx.y * 2.1 * uGlow;',
      )
      .replace(
        '#include <opaque_fragment>',
        `vec3 V = normalize(vViewPosition);
float ndv = saturate(dot(normal, V));
vec3 worldN = transformDirectionByInverseViewMatrix(normal, viewMatrix);
float rim = smoothstep(0.62, 0.70, 1.0 - ndv) * (0.35 + 0.65 * smoothstep(-0.35, 0.5, worldN.y));
outgoingLight += uRimColor * rim * uRimIntensity * uRimBoost * 0.55 * (1.0 - vFx.y);
#if NUM_DIR_LIGHTS > 0
  float ndh = saturate(dot(normal, normalize(V + directionalLights[0].direction)));
  float band = smoothstep(0.55, 0.60, pow(ndh, mix(18.0, 70.0, vFx.z)));
  outgoingLight += band * vFx.z * directionalLights[0].color * (0.08 + 0.35 * diffuseColor.rgb);
#endif
if (vFx.z > 0.75) {
  // Painted mirror: sky gradient plus diagonal glints that slide with the view.
  vec3 rd = transformDirectionByInverseViewMatrix(reflect(-V, normal), viewMatrix);
  vec3 env = mix(uFloorTint * 0.30, mix(uSkyHorizon, uSkyTop, smoothstep(0.05, 0.7, rd.y)), smoothstep(-0.15, 0.1, rd.y));
  float streak = smoothstep(0.86, 0.90, sin(rd.y * 9.0 + rd.x * 6.0)) * 0.5;
  outgoingLight = mix(outgoingLight, outgoingLight * 0.55 + env * 0.75 + streak * uRimColor * 0.7, (vFx.z - 0.75) * 2.0);
}
outgoingLight += mix(uAccentB, vec3(1.0), 0.35) * wave.y * 2.4;
if (uDissolve > 0.0) outgoingLight += uDissolveColor * smoothstep(0.075, 0.0, dv) * 4.0;
outgoingLight = mix(outgoingLight, uFlashColor, uFlash);
#include <opaque_fragment>`,
      );
  };
  m.customProgramCacheKey = () => 'cel-rim';
  return m;
}

/** Inverted-hull ink line. Width is constant in screen space up to ~14 m. */
export function createOutlineMaterial(opts: {
  registry: DisposalRegistry;
  palette: PaletteUniforms;
  instance?: CelInstanceUniforms;
  width?: number;
}): ShaderMaterial {
  const instance = opts.instance ?? createCelInstance();
  return opts.registry.track(
    new ShaderMaterial({
      side: BackSide,
      fog: true,
      uniforms: {
        ...UniformsUtils.clone(UniformsLib.fog),
        uOutlineColor: opts.palette.uOutlineColor,
        uDissolve: instance.uDissolve,
        uDissolveColor: instance.uDissolveColor,
        uWidth: { value: opts.width ?? 1 },
      },
      vertexShader: /* glsl */ `
attribute vec3 aSmooth;
uniform float uWidth;
varying vec3 vBind;
#include <common>
#include <skinning_pars_vertex>
#include <fog_pars_vertex>
void main() {
  vec3 transformed = position;
  vec3 objectNormal = aSmooth;
  vBind = position;
  #include <skinbase_vertex>
  #include <skinnormal_vertex>
  #include <skinning_vertex>
  vec4 mvPosition = modelViewMatrix * vec4(transformed, 1.0);
  mvPosition.xyz += normalize(normalMatrix * objectNormal) * clamp(-mvPosition.z, 0.6, 14.0) * 0.0017 * uWidth;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`,
      fragmentShader: /* glsl */ `
uniform vec3 uOutlineColor;
varying vec3 vBind;
#include <common>
#include <fog_pars_fragment>
${DISSOLVE_GLSL}
void main() {
  if (dissolveMask(vBind) < 0.0) discard;
  gl_FragColor = vec4(uOutlineColor, 1.0);
  #include <fog_fragment>
}`,
    }),
  );
}

/** Fresnel ghost used by dodge afterimages. */
export function createGhostMaterial(registry: DisposalRegistry): ShaderMaterial {
  return registry.track(
    new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      uniforms: { uColor: { value: new Color() }, uAlpha: { value: 0 } },
      vertexShader: /* glsl */ `
varying vec3 vN, vV;
#include <common>
#include <skinning_pars_vertex>
void main() {
  vec3 transformed = position;
  vec3 objectNormal = normal;
  #include <skinbase_vertex>
  #include <skinnormal_vertex>
  #include <skinning_vertex>
  vec4 mvPosition = modelViewMatrix * vec4(transformed, 1.0);
  vN = normalMatrix * objectNormal;
  vV = -mvPosition.xyz;
  gl_Position = projectionMatrix * mvPosition;
}`,
      fragmentShader: /* glsl */ `
uniform vec3 uColor;
uniform float uAlpha;
varying vec3 vN, vV;
void main() {
  float f = 1.0 - abs(dot(normalize(vN), normalize(vV)));
  gl_FragColor = vec4(uColor * (0.12 + 1.5 * f * f), uAlpha);
}`,
    }),
  );
}
