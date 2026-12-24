import { MathUtils, type Bone } from 'three';
import { DEG, clamp, damp, lerp, smooth } from '../combat/math';
import type { RigTemplate } from '../engine/rigidSkin';
import { JOINTS, type Clip, type Joint, type Pose } from './poses';

const N = JOINTS.length;
const COMMON = JOINTS.map((j) => j as Joint);

/** Timeline for a clip: where the pose is between prep -> hit -> end. */
export interface ClipState {
  clip: Clip;
  time: number;
  windup: number;
  active: number;
  recovery: number;
}

interface Chain {
  top: Bone;
  low: Bone | null;
  /** Unit direction from the body axis out to the panel, in character space. */
  ox: number;
  oz: number;
  gain: number;
  inward: number;
  ax: number;
  az: number;
  vx: number;
  vz: number;
  lx: number;
  lz: number;
  phase: number;
}

const write = (out: Float32Array, pose: Pose, w: number): void => {
  for (let i = 0; i < N; i++) {
    const p = pose[COMMON[i]!];
    const o = i * 3;
    out[o] = lerp(out[o]!, p ? p[0] : 0, w);
    out[o + 1] = lerp(out[o + 1]!, p ? p[1] : 0, w);
    out[o + 2] = lerp(out[o + 2]!, p ? p[2] : 0, w);
  }
};
/** Overlay only the joints a partial pose names. */
const overlay = (out: Float32Array, pose: Pose, w: number): void => {
  for (let i = 0; i < N; i++) {
    const p = pose[COMMON[i]!];
    if (!p) continue;
    const o = i * 3;
    out[o] = lerp(out[o]!, p[0], w);
    out[o + 1] = lerp(out[o + 1]!, p[1], w);
    out[o + 2] = lerp(out[o + 2]!, p[2], w);
  }
};

const easeOut = (t: number): number => 1 - (1 - t) ** 3;

/**
 * Drives one humanoid from pose data: locomotion, three-key strikes, foot grounding by leg FK, and
 * sprung secondary motion for coat panels, hair and ribbons.
 */
export class HumanoidAnimator {
  private readonly bones: Bone[];
  private readonly target = new Float32Array(N * 3);
  private readonly current = new Float32Array(N * 3);
  private readonly chains: Chain[] = [];
  private readonly thigh: number;
  private readonly shin: number;
  private readonly hipHeight: number;
  private stride = 0;
  private time = Math.random() * 10;
  private drop = 0;
  private spinYaw = 0;
  private prevYaw = 0;
  private prevVx = 0;
  private prevVz = 0;
  private primed = false;
  crouch = 0;

  constructor(template: RigTemplate, byName: Map<string, Bone>, private readonly root: Bone, private readonly scale = 1) {
    const get = (j: string): Bone => {
      const b = byName.get(`${template.name}_${j}`);
      if (!b) throw new Error(`${template.name} has no joint ${j}`);
      return b;
    };
    this.bones = COMMON.map(get);
    const bind = (j: string) => template.joints.find((d) => d.name === `${template.name}_${j}`)!.bind;
    this.thigh = bind('thigh_L').y - bind('shin_L').y;
    this.shin = bind('shin_L').y - bind('foot_L').y;
    this.hipHeight = bind('hips').y;
    for (const d of template.joints) {
      const m = /_(coat_(?:BL|BR|SL|SR|FL|FR)|hair_tail|ribbon_[LR])$/.exec(d.name);
      if (!m) continue;
      const hang = m[1]!.startsWith('coat');
      const len = Math.hypot(d.bind.x, d.bind.z) || 1;
      this.chains.push({
        top: byName.get(d.name)!, low: byName.get(`${d.name}_low`) ?? null,
        ox: hang ? d.bind.x / len : 0, oz: hang ? d.bind.z / len : -1,
        gain: hang ? 1 : 1.25, inward: hang ? -3 : -14,
        ax: 0, az: 0, vx: 0, vz: 0, lx: 0, lz: 0, phase: this.chains.length * 1.3,
      });
    }
  }

  update(dt: number, s: {
    idle: Pose;
    runArm?: Pose;
    clip: ClipState | null;
    overlay?: Pose | null;
    overlayWeight?: number;
    speed: number;
    maxSpeed: number;
    yaw: number;
    vx: number;
    vz: number;
    tremble?: number;
    snap?: boolean;
  }): void {
    this.time += dt;
    const { target, current } = this;
    const run = smooth(s.speed / (s.maxSpeed * 0.55));
    write(target, s.idle, 1);
    this.breathe(1 - run);
    if (run > 0.01) this.locomotion(dt, run, s.speed, s.runArm);
    let spin = 0;
    let quick = 16;
    if (s.clip) {
      spin = this.strike(s.clip);
      quick = s.clip.time < s.clip.windup ? 26 : 55;
    }
    if (s.overlay) {
      overlay(target, s.overlay, s.overlayWeight ?? 1);
      quick = 24;
    }
    const k = s.snap || !this.primed ? 1 : damp(quick, dt);
    for (let i = 0; i < N * 3; i++) current[i]! += (target[i]! - current[i]!) * k;
    const shake = s.tremble ? s.tremble * Math.sin(this.time * 70) : 0;
    for (let i = 0; i < N; i++) {
      const o = i * 3;
      this.bones[i]!.rotation.set((current[o]! + (i < 5 ? shake : 0)) * DEG, current[o + 1]! * DEG, (current[o + 2]! + (i < 5 ? shake * 0.6 : 0)) * DEG);
    }
    this.spinYaw = spin;
    this.root.rotation.y = spin * DEG;
    this.ground(dt, run);
    this.secondary(dt, s.yaw + spin * DEG, s.vx, s.vz);
    this.primed = true;
  }

  get spin(): number {
    return this.spinYaw;
  }

  private at(joint: Joint): number {
    return COMMON.indexOf(joint) * 3;
  }

  private breathe(w: number): void {
    const b = Math.sin(this.time * 2.1);
    this.target[this.at('spine')]! += b * 1.2 * w;
    this.target[this.at('chest')]! += b * 1.6 * w;
    this.target[this.at('head')]! -= b * 1.4 * w;
    this.target[this.at('upperarm_R')]! += b * 1.6 * w;
    this.target[this.at('upperarm_L')]! += b * 2.2 * w;
  }

  private locomotion(dt: number, w: number, speed: number, runArm?: Pose): void {
    this.stride += (dt * speed * 1.42) / this.scale;
    const s = Math.sin(this.stride);
    const c = Math.cos(this.stride);
    const { target: t } = this;
    const set = (j: Joint, x: number, y = 0, z = 0): void => {
      const o = this.at(j);
      t[o] = lerp(t[o]!, x, w);
      t[o + 1] = lerp(t[o + 1]!, y, w);
      t[o + 2] = lerp(t[o + 2]!, z, w);
    };
    // Swing phase tucks the heel; stance phase stays nearly straight.
    set('thigh_L', -14 - 44 * s, 0, 2);
    set('shin_L', 16 + 78 * Math.max(0, c) ** 1.3, 0, 0);
    set('foot_L', 8 - 22 * Math.max(0, -s), 0, 0);
    set('thigh_R', -14 + 44 * s, 0, -2);
    set('shin_R', 16 + 78 * Math.max(0, -c) ** 1.3, 0, 0);
    set('foot_R', 8 - 22 * Math.max(0, s), 0, 0);
    set('hips', 6, 10 * s, 0);
    set('spine', 14, -8 * s, 0);
    set('chest', 9, -10 * s, 0);
    set('neck', -8, 0, 0);
    set('head', -12, 6 * s, 0);
    set('upperarm_L', 8 + 46 * s, 0, 14);
    set('forearm_L', -64 - 14 * s, 0, 0);
    if (runArm) {
      overlay(t, runArm, w);
      t[this.at('upperarm_R')]! += 5 * c * w;
    } else {
      set('upperarm_R', 8 - 40 * s, 0, -16);
      set('forearm_R', -54, 0, 0);
    }
  }

  private strike(c: ClipState): number {
    const total = c.windup + c.active + c.recovery;
    const { target } = this;
    let spin = 0;
    if (c.time < c.windup) {
      write(target, c.clip.prep, easeOut(Math.min(1, (c.time / c.windup) * 1.25)));
    } else if (c.time < c.windup + c.active) {
      const t = easeOut((c.time - c.windup) / c.active);
      write(target, c.clip.prep, 1);
      write(target, c.clip.hit, t);
      spin = (c.clip.spin ?? 0) * t * 0.72;
    } else {
      const t = clamp((c.time - c.windup - c.active) / Math.max(0.01, c.recovery), 0, 1);
      const settle = smooth((t - 0.45) / 0.55);
      const base = target.slice();
      write(target, c.clip.hit, 1);
      if (c.clip.end) write(target, c.clip.end, easeOut(Math.min(1, t * 2.2)));
      for (let i = 0; i < target.length; i++) target[i] = lerp(target[i]!, base[i]!, settle);
      // 360-degree spins complete here; the wrap back to 0 is invisible.
      const full = c.clip.spin ?? 0;
      spin = t < 0.35 ? lerp(full * 0.72, full, easeOut(t / 0.35)) : full;
      if (c.time >= total) spin = 0;
    }
    return spin;
  }

  /** Lower the hips until the lowest foot or knee touches the floor. */
  private ground(dt: number, run: number): void {
    const { current: c } = this;
    const reach = (th: Joint, sh: Joint): number => {
      const a = c[this.at(th)]! * DEG;
      const b = a + c[this.at(sh)]! * DEG;
      const side = Math.cos(c[this.at(th) + 2]! * DEG);
      const knee = this.thigh * Math.cos(a) * side;
      return Math.max(knee, knee + this.shin * Math.cos(b) * side);
    };
    const longest = Math.max(reach('thigh_L', 'shin_L'), reach('thigh_R', 'shin_R'));
    const goal = longest - (this.thigh + this.shin) + run * 0.035 * this.scale * Math.abs(Math.cos(this.stride)) - this.crouch;
    this.drop += (goal - this.drop) * (this.primed ? damp(28, dt) : 1);
    this.bones[0]!.position.y = this.hipHeight + this.drop;
  }

  private secondary(dt: number, yaw: number, vx: number, vz: number): void {
    if (dt <= 0) return;
    const h = Math.min(dt, 1 / 30);
    const yawRate = this.primed ? clamp(MathUtils.euclideanModulo(yaw - this.prevYaw + Math.PI, Math.PI * 2) - Math.PI, -0.6, 0.6) / dt : 0;
    this.prevYaw = yaw;
    const s = Math.sin(-yaw);
    const c = Math.cos(-yaw);
    // World velocity plus a share of acceleration, rotated into character space.
    const wx = vx + (vx - this.prevVx) * 1.5;
    const wz = vz + (vz - this.prevVz) * 1.5;
    this.prevVx = vx;
    this.prevVz = vz;
    const lx = wx * c + wz * s;
    const lz = -wx * s + wz * c;
    const speed = Math.hypot(vx, vz);
    const flare = Math.min(46, Math.abs(yawRate) * 3.6);
    const thighL = this.current[this.at('thigh_L')]!;
    const thighR = this.current[this.at('thigh_R')]!;
    for (const ch of this.chains) {
      const flutter = Math.sin(this.time * (5 + speed * 0.8) + ch.phase) * (1.5 + speed * 0.75);
      let tx = clamp(lz * 6.2, -30, 52) * ch.gain - ch.oz * (flare + 3) + flutter;
      let tz = clamp(-lx * 5.2, -34, 34) * ch.gain + ch.ox * (flare + 3) + flutter * 0.4;
      // Front panels ride the leading thigh instead of clipping through it.
      if (ch.oz > 0.35) tx = Math.min(tx * 0.25, (ch.ox > 0 ? thighL : thighR) * 0.72);
      if (ch.oz < -0.3) tx = Math.max(tx, (ch.ox > 0 ? thighL : thighR) * 0.55);
      const out = -tx * ch.oz + tz * ch.ox;
      if (out < ch.inward) {
        tx -= (ch.inward - out) * ch.oz;
        tz += (ch.inward - out) * ch.ox;
      }
      const stiff = 90;
      const drag = 11;
      ch.vx += ((tx - ch.ax) * stiff - ch.vx * drag) * h;
      ch.vz += ((tz - ch.az) * stiff - ch.vz * drag) * h;
      ch.ax += ch.vx * h;
      ch.az += ch.vz * h;
      ch.lx += (ch.ax * 0.42 + ch.vx * 0.045 - ch.lx) * damp(9, h);
      ch.lz += (ch.az * 0.42 + ch.vz * 0.045 - ch.lz) * damp(9, h);
      ch.top.rotation.set(ch.ax * DEG, 0, ch.az * DEG);
      ch.low?.rotation.set(ch.lx * DEG, 0, ch.lz * DEG);
    }
  }
}
