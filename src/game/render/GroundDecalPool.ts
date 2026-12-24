import { AdditiveBlending, Color, Group, Mesh, NormalBlending, PlaneGeometry, ShaderMaterial } from 'three';
import { DEG } from '../combat/math';
import type { HitShape } from '../combat/types';
import type { DisposalRegistry } from '../engine/DisposalRegistry';

const VERT = /* glsl */ `
varying vec2 vP;
uniform float uExtent;
void main() {
  vP = position.xy * uExtent; // x = attacker's left, y = forward
  gl_Position = projectionMatrix * modelViewMatrix * vec4(vP.x, 0.0, vP.y, 1.0);
}`;

const FRAG = /* glsl */ `
varying vec2 vP;
uniform int uShape; // 0 cone, 1 circle, 2 line, 3 shock ring
uniform float uRange, uParam, uProgress, uFade;
uniform vec3 uColor;
float sdBox(vec2 p, vec2 b) { vec2 d = abs(p) - b; return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0); }
void main() {
  float d, fill;
  float r = length(vP);
  if (uShape == 0) {
    float a = abs(atan(vP.x, vP.y));
    d = max(r - uRange, (a - uParam * 0.5) * r);
    fill = r / uRange;
  } else if (uShape == 1) {
    r = length(vP - vec2(0.0, uParam));
    d = r - uRange;
    fill = r / uRange;
  } else if (uShape == 2) {
    d = sdBox(vP - vec2(0.0, uRange * 0.5), vec2(uParam * 0.5, uRange * 0.5));
    fill = vP.y / uRange;
  } else {
    float ring = r - uRange * uProgress;
    float w = mix(0.9, 0.15, uProgress);
    float a = exp(-ring * ring / (w * w)) * (1.0 - uProgress) * uFade;
    a += smoothstep(0.0, -2.2, ring) * smoothstep(-2.2, 0.0, ring) * 0.25 * (1.0 - uProgress);
    gl_FragColor = vec4(uColor * a * 2.4, a);
    return;
  }
  if (d > 0.06) discard;
  float edge = smoothstep(0.09, 0.03, abs(d + 0.03));
  float sweep = smoothstep(uProgress + 0.01, uProgress - 0.01, fill);
  float front = exp(-pow((fill - uProgress) * 16.0, 2.0));
  float hatch = step(0.72, fract((vP.x + vP.y) * 1.6)) * 0.35;
  float a = edge * 0.95 + sweep * (0.26 + hatch * 0.5) + front * 0.55 + 0.10;
  gl_FragColor = vec4(uColor * (0.9 + edge * 1.6 + front * 1.2), a * uFade);
}`;

interface Decal {
  mesh: Mesh<PlaneGeometry, ShaderMaterial>;
  time: number;
  duration: number;
  hold: number;
  owner: number;
}

/** Telegraph areas and ground shockwaves. Telegraph geometry is the exact hit shape. */
export class GroundDecalPool {
  readonly group = new Group();
  private readonly decals: Decal[] = [];
  private cursor = 0;

  constructor(registry: DisposalRegistry, size = 14) {
    const geometry = registry.track(new PlaneGeometry(2, 2));
    for (let i = 0; i < size; i++) {
      const material = registry.track(new ShaderMaterial({
        vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false,
        polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
        uniforms: { uShape: { value: 0 }, uExtent: { value: 1 }, uRange: { value: 1 }, uParam: { value: 1 }, uProgress: { value: 0 }, uFade: { value: 1 }, uColor: { value: new Color() } },
      }));
      material.side = 2;
      const mesh = new Mesh(geometry, material);
      mesh.frustumCulled = false;
      mesh.visible = false;
      mesh.renderOrder = 2;
      this.decals.push({ mesh, time: 0, duration: 0, hold: 0, owner: 0 });
      this.group.add(mesh);
    }
  }

  telegraph(owner: number, shape: HitShape, duration: number, color: Color): void {
    const d = this.take(duration, 0.16, owner, false);
    const u = d.mesh.material.uniforms;
    u.uShape!.value = shape.kind === 'cone' ? 0 : shape.kind === 'circle' ? 1 : 2;
    u.uRange!.value = shape.range;
    u.uParam!.value = shape.kind === 'cone' ? shape.arc * DEG : shape.kind === 'circle' ? shape.offset : shape.width;
    u.uExtent!.value = shape.range + (shape.kind === 'circle' ? shape.offset : 0) + 0.2;
    (u.uColor!.value as Color).copy(color);
  }

  shockwave(x: number, z: number, radius: number, duration: number, color: Color): void {
    const d = this.take(duration, 0, 0, true);
    const u = d.mesh.material.uniforms;
    u.uShape!.value = 3;
    u.uRange!.value = radius;
    u.uExtent!.value = radius + 1;
    (u.uColor!.value as Color).copy(color);
    d.mesh.position.set(x, 0.05, z);
  }

  /** Drop an enemy's telegraph when it is parried, broken or killed. */
  cancel(owner: number): void {
    for (const d of this.decals) if (d.owner === owner && d.duration > 0) this.end(d);
  }

  update(dt: number, locate: (owner: number) => { x: number; z: number; yaw: number } | null): void {
    for (const d of this.decals) {
      if (d.duration <= 0) continue;
      d.time += dt;
      if (d.owner) {
        const at = locate(d.owner);
        if (!at) {
          this.end(d);
          continue;
        }
        // Follow the caster only while it can still turn; the strike lands on a fixed area.
        if (d.time <= d.duration) {
          d.mesh.position.set(at.x, 0.04, at.z);
          d.mesh.rotation.y = at.yaw;
        }
      }
      const u = d.mesh.material.uniforms;
      u.uProgress!.value = Math.min(1, d.time / d.duration);
      u.uFade!.value = d.time > d.duration ? Math.max(0, 1 - (d.time - d.duration) / Math.max(0.01, d.hold)) : Math.min(1, d.time / 0.08);
      if (d.time > d.duration + d.hold) this.end(d);
    }
  }

  private take(duration: number, hold: number, owner: number, additive: boolean): Decal {
    const d = this.decals[this.cursor]!;
    this.cursor = (this.cursor + 1) % this.decals.length;
    d.time = 0;
    d.duration = duration;
    d.hold = hold;
    d.owner = owner;
    d.mesh.visible = true;
    d.mesh.rotation.y = 0;
    d.mesh.material.blending = additive ? AdditiveBlending : NormalBlending;
    return d;
  }

  private end(d: Decal): void {
    d.duration = 0;
    d.owner = 0;
    d.mesh.visible = false;
  }
}
