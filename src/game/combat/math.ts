import type { HitShape, Vec2 } from './types';

export const DEG = Math.PI / 180;
export const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export const saturate = (v: number): number => clamp(v, 0, 1);
export const smooth = (t: number): number => {
  const x = saturate(t);
  return x * x * (3 - 2 * x);
};
/** Frame-rate independent exponential approach factor. */
export const damp = (lambda: number, dt: number): number => 1 - Math.exp(-lambda * dt);
export const wrapAngle = (a: number): number => {
  const t = (a + Math.PI) % (2 * Math.PI);
  return (t < 0 ? t + 2 * Math.PI : t) - Math.PI;
};
export const lerpAngle = (a: number, b: number, t: number): number => a + wrapAngle(b - a) * t;
export const turnToward = (a: number, b: number, maxStep: number): number => a + clamp(wrapAngle(b - a), -maxStep, maxStep);
export const dist = (a: Vec2, b: Vec2): number => Math.hypot(a.x - b.x, a.z - b.z);
export const yawTo = (from: Vec2, to: Vec2): number => Math.atan2(to.x - from.x, to.z - from.z);

/** Does a target disc at `target` (radius r) overlap a hit shape cast from `origin` facing `yaw`? */
export function shapeHits(shape: HitShape, origin: Vec2, yaw: number, target: Vec2, r: number): boolean {
  const fx = Math.sin(yaw);
  const fz = Math.cos(yaw);
  const dx = target.x - origin.x;
  const dz = target.z - origin.z;
  switch (shape.kind) {
    case 'circle':
      return Math.hypot(dx - fx * shape.offset, dz - fz * shape.offset) <= shape.range + r;
    case 'line': {
      const along = dx * fx + dz * fz;
      const side = Math.abs(dx * fz - dz * fx);
      return along >= -r && along <= shape.range + r && side <= shape.width / 2 + r;
    }
    case 'cone': {
      const d = Math.hypot(dx, dz);
      if (d > shape.range + r) return false;
      if (d < r + 0.35) return true;
      const slack = Math.asin(Math.min(1, r / d));
      return Math.abs(wrapAngle(Math.atan2(dx, dz) - yaw)) <= (shape.arc * DEG) / 2 + slack;
    }
  }
}

/** mulberry32 — small seeded PRNG so encounters replay identically. */
export function createRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
