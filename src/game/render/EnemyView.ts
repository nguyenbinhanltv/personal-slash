import type { Enemy } from '../combat/Enemy';
import { clamp, damp, lerp, lerpAngle } from '../combat/math';
import type { RigTemplate } from '../engine/rigidSkin';
import type { ClipState } from './animation';
import { CharacterView, type RenderContext } from './CharacterView';
import { BROKEN, CLIPS, HURT, IDLE, type Pose } from './poses';

const SCALE = { stalker: 1, sentinel: 1.5, guardian: 2.1 } as const;

export class EnemyView extends CharacterView {
  private halo = 0;
  private wasX: number;
  private wasZ: number;
  private readonly phaseParts: { phase: number; name: string; grown: number }[] = [];

  constructor(readonly enemy: Enemy, template: RigTemplate, ctx: RenderContext) {
    super(template, ctx, SCALE[enemy.kind]);
    this.wasX = enemy.pos.x;
    this.wasZ = enemy.pos.z;
    for (const j of template.joints) {
      if (typeof j.extras.phase === 'number') this.phaseParts.push({ phase: j.extras.phase, name: j.name, grown: 0 });
    }
  }

  update(dt: number, alpha: number): void {
    const { enemy: e, instance } = this;
    const { ai } = e;
    const x = lerp(e.prevPos.x, e.pos.x, alpha);
    const z = lerp(e.prevPos.z, e.pos.z, alpha);
    const yaw = lerpAngle(e.prevYaw, e.yaw, alpha);
    this.group.position.set(x, 0, z);
    this.group.rotation.y = yaw;
    const vx = dt > 0 ? (x - this.wasX) / dt : 0;
    const vz = dt > 0 ? (z - this.wasZ) / dt : 0;
    this.wasX = x;
    this.wasZ = z;

    let clip: ClipState | null = null;
    let overlay: Pose | null = null;
    let weight = 1;
    let tremble = 0;
    const { move } = ai;
    if (move) {
      const windup = move.telegraph * ai.tempo;
      const recovery = move.recovery * ai.tempo;
      const def = CLIPS[move.clip]!;
      const time = ai.state === 'TELEGRAPH' ? ai.progress * windup : ai.state === 'ACTIVE_HITBOX' ? windup + ai.time : windup + move.active + ai.time;
      clip = { clip: def, time, windup, active: move.active, recovery };
      if (ai.state === 'TELEGRAPH') tremble = ai.progress > 0.55 ? 1.2 : 0.3;
    } else if (ai.state === 'RECOVERY') {
      overlay = HURT; // parried
    }
    if (ai.state === 'GUARD_BROKEN') {
      overlay = BROKEN;
      weight = Math.min(1, ai.remaining / 0.5);
    } else if (!overlay && e.sinceHit < 0.22 && !ai.isAttacking && e.kind === 'stalker') {
      overlay = HURT;
      weight = 1 - e.sinceHit / 0.22;
    }
    this.animator.update(dt, {
      idle: IDLE[e.kind]!, clip, overlay, overlayWeight: weight, tremble,
      speed: ai.state === 'APPROACH' ? e.speed : 0, maxSpeed: e.archetype.speed * 1.35, yaw, vx: clamp(vx, -14, 14), vz: clamp(vz, -14, 14),
    });

    instance.uFlash.value = e.sinceHit < 0.09 ? 0.75 * (1 - e.sinceHit / 0.09) : 0;
    const spawn = clamp(1 - e.age / 0.75, 0, 1);
    instance.uDissolve.value = e.alive ? spawn : clamp((e.deadTime - 0.15) / 1.2, 0, 1);
    this.body.castShadow = instance.uDissolve.value < 0.5;
    const charge = ai.state === 'TELEGRAPH' ? 1 + ai.progress * 1.4 : ai.state === 'GUARD_BROKEN' ? 0.25 : 1;
    instance.uGlow.value += (charge - instance.uGlow.value) * damp(12, dt);

    this.halo += dt * (ai.state === 'TELEGRAPH' ? 3.2 : ai.state === 'GUARD_BROKEN' ? 0.05 : 0.45);
    this.joint('halo').rotation.z = this.halo;
    for (const p of this.phaseParts) {
      const goal = ai.phase >= p.phase && e.alive ? 1 : 0;
      p.grown += (goal - p.grown) * damp(5, dt);
      const bone = this.rig.byName.get(p.name)!;
      bone.scale.setScalar(Math.max(0.0001, p.grown));
      if (p.name.includes('wing')) {
        const side = p.name.endsWith('L') ? 1 : -1;
        const open = ai.move?.id === 'guardianWings' ? (ai.state === 'TELEGRAPH' ? -0.5 * ai.progress : 0.5) : Math.sin(this.halo * 1.4) * 0.07;
        bone.rotation.z = lerp(bone.rotation.z, open * side, damp(14, dt));
      }
    }
  }
}
