import { MathUtils, PerspectiveCamera, Vector3 } from 'three';
import { BURST } from '../combat/PlayerController';
import { clamp, damp, lerp, lerpAngle, smooth } from '../combat/math';

export interface CameraSubject {
  x: number;
  z: number;
  yaw: number;
  /** World position of the player's mask, for the close-up. */
  head: Vector3;
  target: { x: number; z: number; height: number } | null;
  /** Seconds into the Persona Burst, or null when not bursting. */
  burst: number | null;
  inCombat: boolean;
}

export type CameraMode = 'follow' | 'orbit' | 'free';

const BASE_FOV = 56;
/** Camera yaw offset from the player→target line, so the player never covers the enemy. */
const DUEL_ANGLE = 0.32;

/**
 * Third-person camera with two authored interruptions: a 0.3 s punch on every Mask-Shift and a
 * three-shot Persona Burst cut-in (mask close-up, low hero angle, wide strike).
 */
export class ShiftCutinCamera {
  readonly camera = new PerspectiveCamera(BASE_FOV, 16 / 9, 0.08, 400);
  yaw = Math.PI;
  pitch = 0.2;
  mode: CameraMode = 'follow';
  reducedMotion = false;
  private readonly pivot = new Vector3(0, 1.4, 7.5);
  private readonly pos = new Vector3(0, 3, 13);
  private readonly look = new Vector3();
  private readonly a = new Vector3();
  private readonly b = new Vector3();
  private distance = 5.4;
  private punch = 0;
  private punchSide = 1;
  private shake = 0;
  private roll = 0;
  private time = 0;
  private wasBurst = false;

  onMaskShift(): void {
    this.punch = 1;
    this.punchSide *= -1;
  }

  addShake(amount: number): void {
    this.shake = Math.min(1.2, this.shake + amount * (this.reducedMotion ? 0.25 : 1));
  }

  /** Radial blur strength wanted by the current shot. */
  get speedBlur(): number {
    return this.reducedMotion ? 0 : this.punch * this.punch * 0.10;
  }

  rotate(dx: number, dy: number): void {
    this.yaw -= dx * 0.0024;
    this.pitch = clamp(this.pitch + dy * 0.0018, -0.12, 0.85);
  }

  update(dt: number, s: CameraSubject, lookIdle: number): void {
    this.time += dt;
    this.punch = Math.max(0, this.punch - dt * 3.4);
    this.shake = Math.max(0, this.shake - dt * 2.6);
    if (this.mode === 'free') this.roll = 0;
    else if (this.mode === 'orbit') this.orbit(s);
    else if (s.burst !== null) this.cutin(s, s.burst);
    else this.follow(dt, s, lookIdle);
    const { camera } = this;
    camera.position.copy(this.pos);
    if (this.shake > 0.001) {
      const k = this.shake * this.shake * 0.16;
      camera.position.x += Math.sin(this.time * 71) * k;
      camera.position.y += Math.sin(this.time * 83 + 1.7) * k;
      camera.position.z += Math.cos(this.time * 67) * k * 0.6;
    }
    camera.up.set(0, 1, 0);
    camera.lookAt(this.look);
    camera.rotateZ(this.roll);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
  }

  private follow(dt: number, s: CameraSubject, lookIdle: number): void {
    const t = s.target;
    const big = t ? clamp((t.height - 1.9) / 2.4, 0, 1) : 0;
    if (t && s.inCombat && lookIdle > 0.9) {
      const d = Math.hypot(t.x - s.x, t.z - s.z);
      // Drift behind the player relative to the target; ease off point-blank to avoid whip-pans.
      const rate = 2.6 * clamp((d - 0.8) / 3, 0, 1);
      this.yaw = lerpAngle(this.yaw, Math.atan2(t.x - s.x, t.z - s.z) + DUEL_ANGLE, damp(rate, dt));
      this.pitch = lerp(this.pitch, lerp(0.27, 0.16, big), damp(1.4, dt));
    }
    if (this.wasBurst) {
      // Come out of the cut-in already framed on the fight.
      if (t) this.yaw = Math.atan2(t.x - s.x, t.z - s.z) + DUEL_ANGLE;
      this.wasBurst = false;
    }
    this.pivot.x += (s.x - this.pivot.x) * damp(13, dt);
    this.pivot.z += (s.z - this.pivot.z) * damp(13, dt);
    this.distance += (lerp(4.9, 7.2, big) - this.distance) * damp(2.5, dt);
    const dist = this.distance * (1 - this.punch * 0.16);
    const cp = Math.cos(this.pitch);
    const fx = Math.sin(this.yaw);
    const fz = Math.cos(this.yaw);
    const shoulder = 0.7 + 0.35 * big;
    const px = this.pivot.x - fz * shoulder;
    const pz = this.pivot.z + fx * shoulder;
    let k = 1;
    // Pull in rather than clip through the monolith ring.
    for (let i = 0; i < 12 && Math.hypot(px - fx * cp * dist * k, pz - fz * cp * dist * k) > 19; i++) k -= 0.07;
    this.pos.set(px - fx * cp * dist * k, 1.45 + Math.sin(this.pitch) * dist * k, pz - fz * cp * dist * k);
    this.pos.y = Math.max(0.35, this.pos.y);
    this.look.set(px + fx * 3, 1.35 + big * 0.95, pz + fz * 3);
    const kick = this.reducedMotion ? 0 : this.punch * this.punch;
    this.camera.fov = BASE_FOV + 4 * big + kick * 9;
    this.roll = kick * 0.055 * this.punchSide;
  }

  private cutin(s: CameraSubject, t: number): void {
    this.wasBurst = true;
    const f = this.a.set(Math.sin(s.yaw), 0, Math.cos(s.yaw));
    const left = this.b.set(f.z, 0, -f.x);
    if (t < 0.7) {
      // Shot 1: mask close-up, drifting in from below.
      const k = smooth(t / 0.7);
      this.pos.copy(s.head).addScaledVector(f, lerp(1.12, 0.86, k)).addScaledVector(left, lerp(0.46, 0.20, k));
      this.pos.y += lerp(-0.20, -0.07, k);
      this.look.copy(s.head).addScaledVector(left, -0.09);
      this.look.y += 0.02;
      this.camera.fov = 34;
      this.roll = lerp(0.20, 0.12, k);
    } else if (t < BURST.cutin) {
      // Shot 2: floor-level hero angle with the weapon raised.
      const k = smooth((t - 0.7) / (BURST.cutin - 0.7));
      this.pos.set(s.x, lerp(0.35, 0.55, k), s.z).addScaledVector(f, lerp(2.1, 2.7, k)).addScaledVector(left, lerp(1.4, 0.8, k));
      this.look.set(s.x, 0.85, s.z);
      this.camera.fov = 46;
      this.roll = lerp(-0.16, -0.10, k);
    } else {
      // Shot 3: snap wide behind the player so all four strikes read.
      const k = smooth((t - BURST.cutin) / 0.9);
      const back = lerp(6.0, 8.6, k);
      this.pos.set(s.x, lerp(2.4, 3.9, k), s.z).addScaledVector(f, -back).addScaledVector(left, -1.6);
      const r = Math.hypot(this.pos.x, this.pos.z);
      if (r > 19) {
        this.pos.x *= 19 / r;
        this.pos.z *= 19 / r;
      }
      this.look.set(s.x, 1.6, s.z).addScaledVector(f, 5);
      this.camera.fov = 62;
      this.roll = -0.05 * (1 - k);
    }
  }

  /** Title / photo view: a slow arc across the front of the character, framed in the right half. */
  private orbit(s: CameraSubject): void {
    const a = s.yaw + Math.sin(this.time * 0.16) * 0.75 + 0.15;
    const r = 3.5;
    const fx = Math.sin(a);
    const fz = Math.cos(a);
    this.pos.set(s.x + fx * r, 1.02, s.z + fz * r);
    this.look.set(s.x - fz * 1.2, 1.08, s.z + fx * 1.2);
    this.camera.fov = 42;
    this.roll = -0.05;
  }

  /** Park the camera anywhere (debug + asset review). */
  free(from: Vector3, at: Vector3, fov: number): void {
    this.mode = 'free';
    this.pos.copy(from);
    this.look.copy(at);
    this.camera.fov = fov;
  }

  /** Project a world point to 0..1 screen space; null when behind the camera. */
  project(p: Vector3): { x: number; y: number } | null {
    const v = this.a.copy(p).project(this.camera);
    if (v.z > 1) return null;
    return { x: MathUtils.clamp(v.x * 0.5 + 0.5, -0.2, 1.2), y: MathUtils.clamp(0.5 - v.y * 0.5, -0.2, 1.2) };
  }
}
