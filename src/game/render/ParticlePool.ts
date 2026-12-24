import {
  AdditiveBlending, Color, DynamicDrawUsage, Euler, Group, InstancedBufferAttribute, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, OctahedronGeometry,
  PlaneGeometry, Quaternion, ShaderMaterial, Vector3,
} from 'three';
import type { DisposalRegistry } from '../engine/DisposalRegistry';

const MAX = 360;

/** Glass shards: one InstancedMesh, CPU-simulated, zero allocation after construction. */
export class ShardParticles {
  readonly mesh: InstancedMesh<OctahedronGeometry, MeshBasicMaterial>;
  private readonly pos = new Float32Array(MAX * 3);
  private readonly vel = new Float32Array(MAX * 3);
  private readonly spin = new Float32Array(MAX * 3);
  private readonly life = new Float32Array(MAX);
  private readonly span = new Float32Array(MAX).fill(1);
  private readonly size = new Float32Array(MAX);
  private readonly gravity = new Float32Array(MAX);
  private cursor = 0;
  private readonly m = new Matrix4();
  private readonly q = new Quaternion();
  private readonly e = new Euler();
  private readonly p = new Vector3();
  private readonly s = new Vector3();

  constructor(registry: DisposalRegistry) {
    const g = registry.track(new OctahedronGeometry(1, 0));
    g.scale(0.34, 1, 0.08);
    const mat = registry.track(new MeshBasicMaterial({ transparent: true, blending: AdditiveBlending, depthWrite: false, fog: false }));
    this.mesh = registry.track(new InstancedMesh(g, mat, MAX));
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.mesh.instanceColor = new InstancedBufferAttribute(new Float32Array(MAX * 3), 3);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
  }

  burst(x: number, y: number, z: number, n: number, color: Color, opts: { speed?: number; size?: number; life?: number; gravity?: number; up?: number; spread?: number; hdr?: number } = {}): void {
    const { speed = 6, size = 0.1, life = 0.55, gravity = 9, up = 1.5, spread = 0.15, hdr = 1.6 } = opts;
    const c = new Color().copy(color).multiplyScalar(hdr);
    for (let k = 0; k < n; k++) {
      const i = this.cursor;
      this.cursor = (this.cursor + 1) % MAX;
      const a = Math.random() * Math.PI * 2;
      const el = Math.acos(2 * Math.random() - 1);
      const v = speed * (0.35 + Math.random() * 0.9);
      this.pos.set([x + (Math.random() - 0.5) * spread, y + (Math.random() - 0.5) * spread, z + (Math.random() - 0.5) * spread], i * 3);
      this.vel.set([Math.sin(el) * Math.cos(a) * v, Math.cos(el) * v * 0.8 + up, Math.sin(el) * Math.sin(a) * v], i * 3);
      this.spin.set([Math.random() * 14 - 7, Math.random() * 14 - 7, Math.random() * 14 - 7], i * 3);
      this.life[i] = this.span[i] = life * (0.6 + Math.random() * 0.7);
      this.size[i] = size * (0.5 + Math.random());
      this.gravity[i] = gravity;
      this.mesh.setColorAt(i, c);
    }
    this.mesh.instanceColor!.needsUpdate = true;
  }

  update(dt: number): void {
    let top = 0;
    for (let i = 0; i < MAX; i++) {
      if (this.life[i]! <= 0) continue;
      this.life[i]! -= dt;
      const o = i * 3;
      const k = Math.max(0, this.life[i]! / this.span[i]!);
      this.vel[o + 1]! -= this.gravity[i]! * dt;
      const drag = Math.exp(-2.2 * dt);
      for (let a = 0; a < 3; a++) {
        this.vel[o + a]! *= drag;
        this.pos[o + a]! += this.vel[o + a]! * dt;
      }
      const t = this.span[i]! - this.life[i]!;
      this.e.set(this.spin[o]! * t, this.spin[o + 1]! * t, this.spin[o + 2]! * t);
      this.s.setScalar(this.size[i]! * Math.min(1, k * 2.2));
      this.m.compose(this.p.fromArray(this.pos, o), this.q.setFromEuler(this.e), this.s);
      this.mesh.setMatrixAt(i, this.m);
      top = i + 1;
    }
    this.mesh.count = top;
    this.mesh.visible = top > 0;
    if (top) this.mesh.instanceMatrix.needsUpdate = true;
  }
}

/** Camera-facing four-point glints: parry sparks, telegraph warnings, burst flares. */
export class GlintPool {
  readonly group = new Group();
  private readonly items: { mesh: Mesh<PlaneGeometry, ShaderMaterial>; t: number; dur: number; size: number }[] = [];
  private cursor = 0;

  constructor(registry: DisposalRegistry, size = 10) {
    const g = registry.track(new PlaneGeometry(2, 2));
    for (let i = 0; i < size; i++) {
      const mat = registry.track(new ShaderMaterial({
        transparent: true, depthWrite: false, depthTest: false, blending: AdditiveBlending,
        uniforms: { uColor: { value: new Color() }, uT: { value: 0 }, uSize: { value: 1 }, uRoll: { value: 0 } },
        vertexShader: /* glsl */ `
varying vec2 vP;
uniform float uSize, uRoll;
void main() {
  vP = position.xy;
  float c = cos(uRoll), s = sin(uRoll);
  vec4 mv = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
  mv.xy += mat2(c, s, -s, c) * position.xy * uSize;
  gl_Position = projectionMatrix * mv;
}`,
        fragmentShader: /* glsl */ `
varying vec2 vP;
uniform vec3 uColor;
uniform float uT;
void main() {
  vec2 p = abs(vP);
  float star = max(0.0, 1.0 - (sqrt(p.x) + sqrt(p.y)) * mix(0.92, 1.9, uT));
  float r = length(vP);
  float ring = exp(-pow((r - uT * 0.8) * 16.0, 2.0)) * (1.0 - uT) * 0.7;
  float glow = exp(-r * r * 26.0) * (1.0 - uT);
  float a = (star * 2.2 + ring + glow) * (1.0 - uT * uT) * step(r, 1.0);
  gl_FragColor = vec4(mix(uColor, vec3(1.0), clamp(star * 1.5 + glow, 0.0, 0.85)) * a * 1.7, a);
}`,
      }));
      const mesh = new Mesh(g, mat);
      mesh.visible = false;
      mesh.frustumCulled = false;
      mesh.renderOrder = 8;
      this.items.push({ mesh, t: 0, dur: 0, size: 1 });
      this.group.add(mesh);
    }
  }

  spawn(p: Vector3, size: number, dur: number, color: Color, roll = Math.random() * 0.8): void {
    const it = this.items[this.cursor]!;
    this.cursor = (this.cursor + 1) % this.items.length;
    it.t = 0;
    it.dur = dur;
    it.mesh.position.copy(p);
    it.mesh.visible = true;
    const u = it.mesh.material.uniforms;
    u.uSize!.value = size;
    u.uRoll!.value = roll;
    u.uT!.value = 0;
    (u.uColor!.value as Color).copy(color);
  }

  update(dt: number): void {
    for (const it of this.items) {
      if (it.dur <= 0) continue;
      it.t += dt / it.dur;
      it.mesh.material.uniforms.uT!.value = Math.min(1, it.t);
      if (it.t >= 1) {
        it.dur = 0;
        it.mesh.visible = false;
      }
    }
  }
}
