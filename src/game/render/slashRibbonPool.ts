import {
  AdditiveBlending, BufferAttribute, BufferGeometry, Color, DoubleSide, DynamicDrawUsage, Group, Mesh, PlaneGeometry, ShaderMaterial, Vector3,
  type Object3D,
} from 'three';
import { DEG } from '../combat/math';
import type { SlashFx } from '../combat/masks';
import type { DisposalRegistry } from '../engine/DisposalRegistry';

const ARC_VERT = /* glsl */ `
uniform float uFrom, uTo, uRadius, uInner;
varying vec2 vUv;
void main() {
  vUv = uv;
  float a = mix(uFrom, uTo, uv.x);
  // Pinch the inner edge toward the outer at both ends for a crescent silhouette.
  float inner = mix(uInner, 0.985, pow(abs(uv.x * 2.0 - 1.0), 2.6));
  float r = mix(inner, 1.0, uv.y) * uRadius;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(sin(a) * r, 0.0, cos(a) * r, 1.0);
}`;

const ARC_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uLife, uSeed;
varying vec2 vUv;
float hash(float n) { return fract(sin(n + uSeed) * 43758.5453); }
float noise(float x) { float i = floor(x), f = fract(x); return mix(hash(i), hash(i + 1.0), f * f * (3.0 - 2.0 * f)); }
void main() {
  float head = 1.0 - pow(1.0 - min(1.0, uLife * 1.9), 3.0);
  float tail = smoothstep(0.30, 1.0, uLife) * 1.05;
  float body = smoothstep(head + 0.02, head - 0.02, vUv.x) * smoothstep(tail - 0.35, tail + 0.05, vUv.x + 0.001);
  // Dry-brush streaks run along the swing and eat the inner edge as it fades.
  float brush = noise(vUv.y * 26.0) * 0.6 + noise(vUv.y * 61.0 + vUv.x * 3.0) * 0.4;
  float ink = smoothstep(uLife * 0.95, uLife * 0.95 + 0.28, brush * 0.65 + vUv.y * 0.75);
  float edge = smoothstep(0.80, 0.97, vUv.y) * smoothstep(1.0, 0.985, vUv.y);
  float core = smoothstep(0.35, 1.0, vUv.y);
  float lead = exp(-pow((head - vUv.x) * 9.0, 2.0));
  vec3 c = uColor * (0.35 + 1.3 * core) + vec3(1.0) * (edge * 1.9 + lead * core * 0.9);
  float alpha = body * ink * (1.0 - smoothstep(0.55, 1.0, uLife));
  gl_FragColor = vec4(c * alpha, alpha);
}`;

const TRAIL_VERT = /* glsl */ `
attribute vec2 aUv;
varying vec2 vUv;
void main() { vUv = aUv; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }`;

const TRAIL_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uAlpha;
varying vec2 vUv;
void main() {
  float a = (1.0 - vUv.x) * (1.0 - vUv.x) * smoothstep(0.0, 0.7, vUv.y) * uAlpha;
  gl_FragColor = vec4((uColor * 1.1 + vec3(smoothstep(0.86, 1.0, vUv.y))) * a, a);
}`;

interface Arc {
  mesh: Mesh<PlaneGeometry, ShaderMaterial>;
  life: number;
  delay: number;
  duration: number;
}

export interface ArcOptions extends SlashFx {
  x: number;
  z: number;
  yaw: number;
  color: Color;
}

const HISTORY = 9;
const SUBDIV = 5;
const SAMPLES = (HISTORY - 1) * SUBDIV + 1;

/** Catmull-Rom through the socket history: a strike lasts only ~6 frames, so raw samples look faceted. */
function spline(out: Vector3, h: Vector3[], i: number, t: number): Vector3 {
  const p0 = h[Math.max(0, i - 1)]!;
  const p1 = h[i]!;
  const p2 = h[Math.min(HISTORY - 1, i + 1)]!;
  const p3 = h[Math.min(HISTORY - 1, i + 2)]!;
  const a = -0.5 * t * t * t + t * t - 0.5 * t;
  const b = 1.5 * t * t * t - 2.5 * t * t + 1;
  const c = -1.5 * t * t * t + 2 * t * t + 0.5 * t;
  const d = 0.5 * t * t * t - 0.5 * t * t;
  return out.set(0, 0, 0).addScaledVector(p0, a).addScaledVector(p1, b).addScaledVector(p2, c).addScaledVector(p3, d);
}

/** Ribbon traced between a weapon's `base` and `tip` sockets. */
class WeaponTrail {
  readonly mesh: Mesh<BufferGeometry, ShaderMaterial>;
  private readonly position = new BufferAttribute(new Float32Array(SAMPLES * 2 * 3), 3);
  private readonly base: Vector3[] = Array.from({ length: HISTORY }, () => new Vector3());
  private readonly tip: Vector3[] = Array.from({ length: HISTORY }, () => new Vector3());
  private readonly p = new Vector3();
  private primed = false;
  alpha = 0;

  constructor(registry: DisposalRegistry) {
    const g = registry.track(new BufferGeometry());
    const uv = new Float32Array(SAMPLES * 2 * 2);
    const index: number[] = [];
    for (let i = 0; i < SAMPLES; i++) {
      uv.set([i / (SAMPLES - 1), 0, i / (SAMPLES - 1), 1], i * 4);
      if (i < SAMPLES - 1) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    }
    this.position.setUsage(DynamicDrawUsage);
    g.setAttribute('position', this.position);
    g.setAttribute('aUv', new BufferAttribute(uv, 2));
    g.setIndex(index);
    this.mesh = new Mesh(g, registry.track(new ShaderMaterial({
      vertexShader: TRAIL_VERT, fragmentShader: TRAIL_FRAG, transparent: true, depthWrite: false, side: DoubleSide, blending: AdditiveBlending,
      uniforms: { uColor: { value: new Color() }, uAlpha: { value: 0 } },
    })));
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }

  reset(): void {
    this.primed = false;
  }

  update(socketBase: Object3D, socketTip: Object3D, active: boolean, color: Color, dt: number): void {
    this.alpha += ((active ? 0.6 : 0) - this.alpha) * (1 - Math.exp(-(active ? 40 : 14) * dt));
    this.mesh.visible = this.alpha > 0.02;
    if (dt <= 0) return;
    if (!this.primed) {
      for (let i = 0; i < HISTORY; i++) {
        socketBase.getWorldPosition(this.base[i]!);
        socketTip.getWorldPosition(this.tip[i]!);
      }
      this.primed = true;
    }
    this.base.unshift(this.base.pop()!);
    this.tip.unshift(this.tip.pop()!);
    socketBase.getWorldPosition(this.base[0]!);
    socketTip.getWorldPosition(this.tip[0]!);
    if (!this.mesh.visible) return;
    for (let i = 0; i < SAMPLES; i++) {
      const seg = Math.min(HISTORY - 1, Math.floor(i / SUBDIV));
      const t = (i - seg * SUBDIV) / SUBDIV;
      spline(this.p, this.base, seg, t);
      this.position.setXYZ(i * 2, this.p.x, this.p.y, this.p.z);
      spline(this.p, this.tip, seg, t);
      this.position.setXYZ(i * 2 + 1, this.p.x, this.p.y, this.p.z);
    }
    this.position.needsUpdate = true;
    this.mesh.material.uniforms.uAlpha!.value = this.alpha;
    (this.mesh.material.uniforms.uColor!.value as Color).copy(color);
  }
}

/** Fixed pool of brush-stroke crescents plus the player's weapon trail. No allocation during play. */
export class SlashRibbonPool {
  readonly group = new Group();
  readonly trail: WeaponTrail;
  private readonly arcs: Arc[] = [];
  private cursor = 0;

  constructor(registry: DisposalRegistry, size = 18) {
    const geometry = registry.track(new PlaneGeometry(1, 1, 56, 3));
    for (let i = 0; i < size; i++) {
      const material = registry.track(new ShaderMaterial({
        vertexShader: ARC_VERT, fragmentShader: ARC_FRAG, transparent: true, depthWrite: false, side: DoubleSide, blending: AdditiveBlending,
        uniforms: { uFrom: { value: 0 }, uTo: { value: 0 }, uRadius: { value: 1 }, uInner: { value: 0.5 }, uColor: { value: new Color() }, uLife: { value: 0 }, uSeed: { value: i * 3.7 } },
      }));
      const mesh = new Mesh(geometry, material);
      mesh.frustumCulled = false;
      mesh.visible = false;
      mesh.rotation.order = 'YXZ';
      mesh.renderOrder = 5;
      this.arcs.push({ mesh, life: 0, delay: 0, duration: 0 });
      this.group.add(mesh);
    }
    this.trail = new WeaponTrail(registry);
    this.group.add(this.trail.mesh);
  }

  spawn(o: ArcOptions, delay = 0): void {
    const arc = this.arcs[this.cursor]!;
    this.cursor = (this.cursor + 1) % this.arcs.length;
    const { mesh } = arc;
    mesh.position.set(o.x + Math.sin(o.yaw) * o.forward, o.y, o.z + Math.cos(o.yaw) * o.forward);
    mesh.rotation.set(0, o.yaw, o.tilt * DEG);
    const u = mesh.material.uniforms;
    u.uFrom!.value = o.from * DEG;
    u.uTo!.value = o.to * DEG;
    u.uRadius!.value = o.radius;
    u.uInner!.value = o.inner;
    u.uLife!.value = 0;
    (u.uColor!.value as Color).copy(o.color);
    arc.life = 0;
    arc.delay = delay;
    arc.duration = o.duration;
    mesh.visible = delay <= 0;
  }

  update(dt: number): void {
    for (const arc of this.arcs) {
      if (arc.duration <= 0) continue;
      if (arc.delay > 0) {
        arc.delay -= dt;
        arc.mesh.visible = arc.delay <= 0;
        continue;
      }
      arc.life += dt / arc.duration;
      arc.mesh.material.uniforms.uLife!.value = arc.life;
      if (arc.life >= 1) {
        arc.duration = 0;
        arc.mesh.visible = false;
      }
    }
  }

  get activeCount(): number {
    return this.arcs.reduce((n, a) => n + (a.mesh.visible ? 1 : 0), 0);
  }
}
