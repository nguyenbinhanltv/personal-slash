import {
  Color, HalfFloatType, LinearFilter, Mesh, OrthographicCamera, PlaneGeometry, Scene, ShaderMaterial, Vector2, WebGLRenderTarget,
  type Camera, type WebGLRenderer,
} from 'three';
import type { DisposalRegistry } from './DisposalRegistry';

const VERT = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

const BRIGHT = /* glsl */ `
varying vec2 vUv;
uniform sampler2D tScene;
uniform vec2 uTexel;
void main() {
  vec3 c = vec3(0.0);
  for (int x = -1; x <= 1; x += 2) for (int y = -1; y <= 1; y += 2)
    c += min(texture2D(tScene, vUv + vec2(float(x), float(y)) * uTexel).rgb, vec3(6.0));
  c *= 0.25;
  float l = max(c.r, max(c.g, c.b));
  gl_FragColor = vec4(c * smoothstep(1.0, 1.7, l), 1.0);
}`;

const BLUR = /* glsl */ `
varying vec2 vUv;
uniform sampler2D tScene;
uniform vec2 uTexel;
void main() {
  vec3 c = texture2D(tScene, vUv).rgb * 0.227;
  c += (texture2D(tScene, vUv + uTexel * 1.385).rgb + texture2D(tScene, vUv - uTexel * 1.385).rgb) * 0.316;
  c += (texture2D(tScene, vUv + uTexel * 3.231).rgb + texture2D(tScene, vUv - uTexel * 3.231).rgb) * 0.0703;
  gl_FragColor = vec4(c, 1.0);
}`;

const COMPOSITE = /* glsl */ `
varying vec2 vUv;
uniform sampler2D tScene, tBloomA, tBloomB;
uniform float uBloom, uAberration, uRadial, uVignette, uFlash, uDissonance, uTime, uAspect;
uniform vec3 uFlashColor, uGrade;
float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
vec3 scene(vec2 uv) {
  if (uRadial < 0.001) return texture2D(tScene, uv).rgb;
  vec3 c = vec3(0.0);
  vec2 d = (uv - 0.5) * uRadial;
  for (int i = 0; i < 6; i++) c += texture2D(tScene, uv - d * (float(i) / 6.0)).rgb;
  return c / 6.0;
}
void main() {
  vec2 uv = vUv;
  vec2 p = (vUv - 0.5) * vec2(uAspect, 1.0);
  float r = length(p);
  // Dissonance tears the frame into sliding horizontal bands.
  float band = floor(vUv.y * 46.0 + floor(uTime * 14.0) * 3.0);
  float tear = step(0.975 - uDissonance * 0.10, hash(vec2(band, floor(uTime * 14.0)))) * uDissonance;
  uv.x += (hash(vec2(band, 7.0)) - 0.5) * 0.045 * tear;
  float ab = (uAberration + tear * 0.6 + uDissonance * 0.12) * r * 0.022;
  vec3 c;
  if (ab > 0.0002) c = vec3(scene(uv + p * ab).r, scene(uv).g, scene(uv - p * ab).b);
  else c = scene(uv);
  c += (texture2D(tBloomA, uv).rgb * 0.75 + texture2D(tBloomB, uv).rgb * 0.9) * uBloom;
  c *= mix(vec3(1.0), uGrade, 0.5);
  float l = dot(c, vec3(0.3, 0.59, 0.11));
  c = mix(c, vec3(l), uDissonance * 0.45);
  c = mix(vec3(l), c, 1.12);
  c *= 1.0 - uVignette * smoothstep(0.35, 1.05, r);
  c = mix(c, uFlashColor, uFlash);
  // Identity up to 0.75, then a soft shoulder: keeps painted cel colours exact.
  vec3 x = max(c, 0.0);
  vec3 over = max(x - 0.75, 0.0);
  x = min(x, 0.75) + over / (1.0 + over / 0.25);
  x = mix(x * 12.92, 1.055 * pow(x, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, x));
  gl_FragColor = vec4(x + (hash(vUv * 917.0 + uTime) - 0.5) / 255.0, 1.0);
}`;

/** Scene -> HDR target -> two-scale bloom -> composite (grade, vignette, speed blur, flash, sRGB). */
export class PostFX {
  aberration = 0;
  radial = 0;
  flash = 0;
  dissonance = 0;
  bloom = 0.85;
  readonly flashColor = new Color(1, 1, 1);
  readonly grade = new Color(1, 1, 1);
  private readonly main: WebGLRenderTarget;
  private readonly a: [WebGLRenderTarget, WebGLRenderTarget];
  private readonly b: [WebGLRenderTarget, WebGLRenderTarget];
  private readonly quad: Mesh<PlaneGeometry, ShaderMaterial>;
  private readonly stage = new Scene();
  private readonly cam = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly bright: ShaderMaterial;
  private readonly blur: ShaderMaterial;
  private readonly composite: ShaderMaterial;

  constructor(private readonly renderer: WebGLRenderer, registry: DisposalRegistry, samples: number) {
    const rt = (depth: boolean, s = 0): WebGLRenderTarget =>
      registry.track(new WebGLRenderTarget(4, 4, { type: HalfFloatType, minFilter: LinearFilter, magFilter: LinearFilter, depthBuffer: depth, samples: s }));
    this.main = rt(true, samples);
    this.a = [rt(false), rt(false)];
    this.b = [rt(false), rt(false)];
    const mat = (fragmentShader: string, uniforms: ShaderMaterial['uniforms']): ShaderMaterial =>
      registry.track(new ShaderMaterial({ vertexShader: VERT, fragmentShader, uniforms, depthTest: false, depthWrite: false, toneMapped: false }));
    this.bright = mat(BRIGHT, { tScene: { value: null }, uTexel: { value: new Vector2() } });
    this.blur = mat(BLUR, { tScene: { value: null }, uTexel: { value: new Vector2() } });
    this.composite = mat(COMPOSITE, {
      tScene: { value: this.main.texture }, tBloomA: { value: this.a[0].texture }, tBloomB: { value: this.b[0].texture },
      uBloom: { value: 1 }, uAberration: { value: 0 }, uRadial: { value: 0 }, uVignette: { value: 0.42 }, uFlash: { value: 0 },
      uDissonance: { value: 0 }, uTime: { value: 0 }, uAspect: { value: 1 }, uFlashColor: { value: this.flashColor }, uGrade: { value: this.grade },
    });
    this.quad = new Mesh(registry.track(new PlaneGeometry(2, 2)), this.composite);
    this.quad.frustumCulled = false;
    this.stage.add(this.quad);
  }

  setSize(w: number, h: number): void {
    this.main.setSize(w, h);
    const q = (n: number): [number, number] => [Math.max(1, Math.round(w / n)), Math.max(1, Math.round(h / n))];
    for (const t of this.a) t.setSize(...q(4));
    for (const t of this.b) t.setSize(...q(12));
    this.composite.uniforms.uAspect!.value = w / h;
  }

  render(scene: Scene, camera: Camera, time: number): void {
    this.renderer.setRenderTarget(this.main);
    this.renderer.clear();
    this.renderer.render(scene, camera);
    this.pass(this.bright, this.main, this.a[0], 1 / this.main.width, 1 / this.main.height);
    this.gauss(this.a);
    this.pass(this.blur, this.a[0], this.b[0], 1 / this.a[0].width, 0);
    this.gauss(this.b);
    const u = this.composite.uniforms;
    u.uBloom!.value = this.bloom;
    u.uAberration!.value = this.aberration;
    u.uRadial!.value = this.radial;
    u.uFlash!.value = this.flash;
    u.uDissonance!.value = this.dissonance;
    u.uTime!.value = time % 100;
    this.quad.material = this.composite;
    this.renderer.setRenderTarget(null);
    this.renderer.render(this.stage, this.cam);
  }

  private gauss(t: [WebGLRenderTarget, WebGLRenderTarget]): void {
    this.pass(this.blur, t[0], t[1], 1 / t[0].width, 0);
    this.pass(this.blur, t[1], t[0], 0, 1 / t[0].height);
  }

  private pass(mat: ShaderMaterial, from: WebGLRenderTarget, to: WebGLRenderTarget, tx: number, ty: number): void {
    mat.uniforms.tScene!.value = from.texture;
    (mat.uniforms.uTexel!.value as Vector2).set(tx, ty);
    this.quad.material = mat;
    this.renderer.setRenderTarget(to);
    this.renderer.render(this.stage, this.cam);
  }
}
