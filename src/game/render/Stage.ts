import {
  BackSide, DoubleSide, Group, InstancedBufferAttribute, InstancedMesh, Matrix4, Mesh, MeshToonMaterial, PlaneGeometry, ShaderMaterial, SphereGeometry, Vector3,
  type BufferGeometry, type DataTexture, type Object3D,
} from 'three';
import type { DisposalRegistry } from '../engine/DisposalRegistry';
import { bakeStatic } from '../engine/rigidSkin';
import { WAVE_GLSL, createCelRimMaterial } from './celRimMaterial';
import type { PaletteUniforms } from './MaskPaletteController';
import { NO_REFLECT_LAYER, ReflectiveFloor } from './ReflectiveFloor';

const SKY_FRAG = /* glsl */ `
varying vec3 vDir;
uniform vec3 uSkyTop, uSkyHorizon, uSkyBottom, uDisc;
uniform float uStars, uEclipse, uTime;
${WAVE_GLSL}
float h2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float n2(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h2(i), h2(i + vec2(1,0)), f.x), mix(h2(i + vec2(0,1)), h2(i + vec2(1,1)), f.x), f.y); }
void main() {
  vec3 d = normalize(vDir);
  float az = atan(d.x, -d.z);
  vec3 c = mix(uSkyHorizon, uSkyTop, smoothstep(0.0, 0.62, d.y));
  c = mix(c, uSkyBottom, smoothstep(0.0, -0.22, d.y));
  // Dry-brush cloud strokes along a shallow diagonal, posterised into two inks.
  vec2 sp = vec2(az * 2.2 + d.y * 1.6, d.y * 11.0 - az * 1.3);
  float br = n2(sp * vec2(1.0, 1.6) + uTime * 0.012) * 0.6 + n2(sp * vec2(2.6, 6.0)) * 0.4;
  float cloud = smoothstep(0.52, 0.56, br) * 0.5 + smoothstep(0.64, 0.67, br) * 0.5;
  cloud *= smoothstep(-0.05, 0.10, d.y) * smoothstep(0.72, 0.25, d.y);
  c = mix(c, mix(uSkyHorizon * 1.12, uSkyTop, 0.25), cloud * 0.42);
  // Great disc behind the stopped clock: sun, moon, or eclipse.
  vec3 sun = normalize(vec3(0.0, 0.36, -1.0));
  float ang = acos(clamp(dot(d, sun), -1.0, 1.0));
  float R = 0.33;
  float disc = smoothstep(R, R - 0.004, ang);
  float halo = exp(-max(0.0, ang - R) * 7.0);
  float ringLine = smoothstep(0.004, 0.0, abs(ang - R * 1.22)) * 0.6 + smoothstep(0.003, 0.0, abs(ang - R * 1.34)) * 0.35;
  vec3 face = uDisc * (1.0 - 0.16 * smoothstep(0.5, 0.55, n2(vec2(az * 9.0, d.y * 9.0))));
  face = mix(face, uSkyTop * 0.35, uEclipse * smoothstep(R - 0.012, R - 0.028, ang));
  c = mix(c, face, disc * 0.92);
  c += uDisc * halo * (1.0 - disc) * (0.20 + 0.55 * uEclipse);
  c = mix(c, uDisc, ringLine * (1.0 - disc) * 0.7);
  if (uStars > 0.01) {
    vec2 g = vec2(az * 40.0, d.y * 46.0);
    vec2 id = floor(g);
    float s = step(0.955, h2(id));
    vec2 f = abs(fract(g) - 0.5);
    float tw = 0.6 + 0.4 * sin(uTime * 2.0 + h2(id + 3.0) * 40.0);
    c += s * max(0.0, 1.0 - (sqrt(f.x) + sqrt(f.y)) * 1.7) * 1.8 * tw * uStars * (1.0 - disc) * smoothstep(0.02, 0.2, d.y);
  }
  // The shift wave reaches the horizon last.
  float w = maskWave(vec3(d.x, 0.0, d.z) * 40.0 + vec3(0.0, abs(d.y) * 60.0, 0.0)).y;
  c += mix(uAccentB, vec3(1.0), 0.3) * w * 0.8;
  gl_FragColor = vec4(c, 1.0);
}`;

const PETAL_COUNT = 150;

/** Environment built from memory_stage.glb. Static geometry collapses to a single draw call. */
export class Stage {
  readonly group = new Group();
  readonly floor: ReflectiveFloor;
  private readonly floats: { mesh: Mesh; base: Vector3; phase: number }[] = [];
  private readonly hands: { mesh: Mesh; speed: number }[] = [];
  private time = 0;

  constructor(source: Object3D, registry: DisposalRegistry, palette: PaletteUniforms, ramp: DataTexture) {
    source.updateMatrixWorld(true);
    const cel = createCelRimMaterial({ registry, palette, ramp });
    const role = (r: string): Object3D[] => {
      const out: Object3D[] = [];
      source.traverse((o) => o.userData.role === r && out.push(o));
      return out;
    };
    const place = (geometry: BufferGeometry, at?: Object3D): Mesh => {
      const mesh = new Mesh(registry.track(geometry), cel);
      if (at) at.getWorldPosition(mesh.position);
      this.group.add(mesh);
      return mesh;
    };

    this.floor = new ReflectiveFloor(registry.track(bakeStatic(role('reflector')[0]!, source)), palette, registry);
    this.group.add(this.floor.mesh);
    for (const o of role('static')) {
      const mesh = place(bakeStatic(o, source));
      mesh.receiveShadow = true;
    }
    for (const o of role('trim')) place(bakeStatic(o, source)).layers.set(NO_REFLECT_LAYER);
    role('float').forEach((o, i) => {
      const mesh = place(bakeStatic(o), o);
      this.floats.push({ mesh, base: mesh.position.clone(), phase: i * 1.7 });
    });
    for (const o of role('clock')) {
      const hands = o.children.filter((c) => c.userData.role === 'clock_hand');
      hands.forEach((h, i) => {
        const mesh = place(bakeStatic(h), h);
        mesh.rotation.z = i ? -2.2 : 0.7;
        this.hands.push({ mesh, speed: i ? 0.09 : 0.012 });
      });
      for (const h of hands) o.remove(h);
      place(bakeStatic(o), o);
    }

    const sky = new Mesh(
      registry.track(new SphereGeometry(180, 48, 32)),
      registry.track(new ShaderMaterial({
        side: BackSide, depthWrite: false, fog: false, uniforms: { ...palette },
        vertexShader: 'varying vec3 vDir;\nvoid main() { vDir = (modelMatrix * vec4(position, 0.0)).xyz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: SKY_FRAG,
      })),
    );
    sky.renderOrder = -10;
    sky.frustumCulled = false;
    sky.onBeforeRender = (_r, _s, cam) => {
      sky.position.setFromMatrixPosition(cam.matrixWorld);
      sky.updateMatrixWorld();
    };
    this.group.add(sky, this.createPetals(registry, palette));
  }

  update(dt: number): void {
    this.time += dt;
    for (const f of this.floats) {
      f.mesh.position.y = f.base.y + Math.sin(this.time * 0.45 + f.phase) * 0.7;
      f.mesh.rotation.y = Math.sin(this.time * 0.11 + f.phase) * 0.5;
      f.mesh.rotation.z = Math.sin(this.time * 0.17 + f.phase * 2) * 0.12;
    }
    for (const h of this.hands) h.mesh.rotation.z -= h.speed * dt;
  }

  /** Paper scraps drifting through the arena; motion is entirely in the vertex shader. */
  private createPetals(registry: DisposalRegistry, palette: PaletteUniforms): InstancedMesh {
    const g = registry.track(new PlaneGeometry(0.11, 0.16));
    const seed = new Float32Array(PETAL_COUNT * 4);
    for (let i = 0; i < seed.length; i++) seed[i] = Math.random();
    g.setAttribute('aSeed', new InstancedBufferAttribute(seed, 4));
    const mat = registry.track(new MeshToonMaterial({ side: DoubleSide }));
    mat.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, palette);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute vec4 aSeed;\nuniform float uTime;\nvarying float vTint;')
        .replace('#include <begin_vertex>', `
vTint = step(0.55, aSeed.w);
float pt = uTime * (0.25 + 0.35 * aSeed.w) + aSeed.x * 80.0;
float ca = cos(pt * 2.1), sa = sin(pt * 2.1), cb = cos(pt * 1.3 + aSeed.y * 6.0), sb = sin(pt * 1.3 + aSeed.y * 6.0);
vec3 transformed = position;
transformed = vec3(transformed.x, transformed.y * ca, transformed.y * sa);
transformed = vec3(transformed.x * cb + transformed.z * sb, transformed.y, -transformed.x * sb + transformed.z * cb);
transformed += vec3((aSeed.x - 0.5) * 40.0 + sin(pt) * 1.6, 9.0 - mod(aSeed.y * 9.0 + pt * 0.55, 9.0), (aSeed.z - 0.5) * 40.0 + cos(pt * 0.8) * 1.6);`);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vTint;\nuniform vec3 uAccentB, uSkyHorizon;')
        .replace('#include <color_fragment>', 'diffuseColor.rgb = mix(mix(vec3(0.95, 0.91, 0.82), uSkyHorizon, 0.25), uAccentB, vTint * 0.75);\ntotalEmissiveRadiance += diffuseColor.rgb * 0.25;');
    };
    mat.customProgramCacheKey = () => 'paper';
    const mesh = registry.track(new InstancedMesh(g, mat, PETAL_COUNT));
    const m = new Matrix4();
    for (let i = 0; i < PETAL_COUNT; i++) mesh.setMatrixAt(i, m);
    mesh.frustumCulled = false;
    mesh.layers.set(NO_REFLECT_LAYER);
    return mesh;
  }
}
