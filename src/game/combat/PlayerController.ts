import type { Enemy } from './Enemy';
import type { EnemyMove } from './enemyArchetypes';
import { MASKS, attackDuration, type AttackDef } from './masks';
import { clamp, damp, dist, shapeHits, turnToward, wrapAngle, yawTo } from './math';
import type { Action, HitKind, MaskId, Vec2 } from './types';
import type { World } from './World';

export type PlayerState = 'FREE' | 'ATTACK' | 'SKILL' | 'SHIFT' | 'DODGE' | 'PARRY' | 'GUARD' | 'HIT' | 'BURST' | 'DEAD';
export type StrikeResult = 'evaded' | 'parried' | 'guarded' | 'hit' | 'ignored';

export const PLAYER_TUNING = {
  maxHp: 1000,
  radius: 0.38,
  dodgeTime: 0.4,
  dodgeDistance: 4.6,
  dodgeIFrames: 0.3,
  dodgeCooldown: 0.12,
  perfectDodgeWindow: 0.2,
  parryRecovery: 0.2,
  shiftIFrames: 0.24,
  hitStun: 0.36,
  timelyHitWindow: 0.55,
  timelyParryWindow: 1.0,
  timelyTelegraph: 0.6,
  lockRange: 13,
} as const;

/** Burst timeline in seconds: camera cut-in, then four arena-wide strikes. */
export const BURST = { cutin: 1.3, strikes: [1.36, 1.5, 1.64, 1.92], damage: [260, 260, 260, 620], end: 2.5, radius: 12 } as const;

export class PlayerController {
  readonly pos: Vec2 = { x: 0, z: 7.5 };
  readonly prevPos: Vec2 = { x: 0, z: 7.5 };
  readonly vel: Vec2 = { x: 0, z: 0 };
  yaw = Math.PI;
  prevYaw = Math.PI;
  hp: number = PLAYER_TUNING.maxHp;
  state: PlayerState = 'FREE';
  /** Seconds spent in the current state. */
  time = 0;
  attack: AttackDef | null = null;
  attackKind: HitKind = 'combo';
  target: Enemy | null = null;
  iframes = 0;
  sinceHurt = 99;
  private combo = 0;
  private comboTimer = 0;
  private lungeSpeed = 0;
  private slashIndex = 0;
  private strikeIndex = 0;
  private dodgeDir: Vec2 = { x: 0, z: 1 };
  private dodgeCooldown = 0;
  private lastHitAt = -99;
  private lastParryAt = -99;
  private counterReady = false;
  private readonly struck = new Set<number>();

  constructor(private readonly world: World) {}

  reset(): void {
    Object.assign(this.pos, { x: 0, z: 7.5 });
    Object.assign(this.prevPos, this.pos);
    Object.assign(this.vel, { x: 0, z: 0 });
    this.yaw = this.prevYaw = Math.PI;
    this.hp = PLAYER_TUNING.maxHp;
    this.combo = 0;
    this.iframes = 0;
    this.sinceHurt = 99;
    this.enter('FREE');
  }

  heal(fraction: number): void {
    this.hp = Math.min(PLAYER_TUNING.maxHp, this.hp + PLAYER_TUNING.maxHp * fraction);
  }

  get alive(): boolean {
    return this.state !== 'DEAD';
  }

  get attackPhase(): 'windup' | 'active' | 'recovery' | null {
    if (!this.attack) return null;
    if (this.time < this.attack.windup) return 'windup';
    return this.time < this.attack.windup + this.attack.active ? 'active' : 'recovery';
  }

  /** Returns true if the buffered action was consumed. */
  tryAction(action: Action): boolean {
    const { persona } = this.world;
    if (this.state === 'DEAD' || this.state === 'BURST') return false;
    if (this.state === 'HIT' && (this.time < 0.18 || action === 'attack' || action === 'skill')) return false;
    const attacking = this.state === 'ATTACK' || this.state === 'SKILL' || this.state === 'SHIFT';
    const cancelable = !attacking || (this.attack !== null && this.time >= this.attack.cancel);
    switch (action) {
      case 'dodge':
        if (this.state === 'DODGE' || this.dodgeCooldown > 0) return false;
        this.startDodge();
        return true;
      case 'parry':
        if (this.state === 'DODGE' || this.state === 'PARRY') return false;
        if (attacking && this.attackPhase === 'active') return false;
        this.enter('PARRY');
        this.faceTarget(9);
        this.world.emit({ type: 'parryStart', mask: persona.active });
        return true;
      case 'attack': {
        if (!cancelable || this.state === 'DODGE' && this.time < 0.24 || this.state === 'PARRY' && this.time < 0.12) return false;
        const combo = MASKS[persona.active].combo;
        if (this.comboTimer <= 0) this.combo = 0;
        const def = combo[this.combo % combo.length]!;
        this.combo = (this.combo + 1) % combo.length;
        this.startAttack(def, 'ATTACK', 'combo');
        return true;
      }
      case 'skill': {
        if (!cancelable || this.state === 'DODGE' || persona.skillCooldowns[persona.active] > 0) return false;
        const mask = MASKS[persona.active];
        persona.skillCooldowns[persona.active] = mask.skillCooldown;
        this.startAttack(mask.skill, 'SKILL', 'skill');
        this.world.emit({ type: 'skill', mask: persona.active, target: this.target?.id ?? null });
        return true;
      }
      case 'burst':
        if (!persona.consumeBurst()) return false;
        this.enter('BURST');
        this.strikeIndex = 0;
        this.iframes = BURST.end + 0.2;
        this.faceTarget(20);
        this.world.emit({ type: 'burstStart', mask: persona.active });
        return true;
      case 'shift0': return this.shift(0);
      case 'shift1': return this.shift(1);
      case 'shift2': return this.shift(2);
      case 'shiftNext':
      case 'shiftPrev': {
        const to = persona.next(action === 'shiftNext' ? 1 : -1);
        return to !== null && this.shift(to);
      }
    }
  }

  step(dt: number, move: Vec2, blockHeld: boolean): void {
    this.prevPos.x = this.pos.x;
    this.prevPos.z = this.pos.z;
    this.prevYaw = this.yaw;
    this.time += dt;
    this.iframes = Math.max(0, this.iframes - dt);
    this.dodgeCooldown = Math.max(0, this.dodgeCooldown - dt);
    this.comboTimer = Math.max(0, this.comboTimer - dt);
    this.sinceHurt += dt;
    const mask = MASKS[this.world.persona.active];
    let wantX = 0;
    let wantZ = 0;
    let accel = 16;

    switch (this.state) {
      case 'FREE': {
        const m = Math.hypot(move.x, move.z);
        if (m > 0.05) {
          const k = (mask.moveSpeed * Math.min(1, m)) / m;
          wantX = move.x * k;
          wantZ = move.z * k;
          this.yaw = turnToward(this.yaw, Math.atan2(move.x, move.z), 14 * dt);
        }
        break;
      }
      case 'GUARD':
        if (!blockHeld) this.enter('FREE');
        wantX = move.x * 2.2;
        wantZ = move.z * 2.2;
        this.faceTarget(9);
        break;
      case 'PARRY':
        accel = 30;
        if (this.time >= mask.parryWindow + (blockHeld ? 0 : PLAYER_TUNING.parryRecovery)) this.enter(blockHeld ? 'GUARD' : 'FREE');
        break;
      case 'DODGE': {
        const k = this.time / PLAYER_TUNING.dodgeTime;
        const speed = (PLAYER_TUNING.dodgeDistance / PLAYER_TUNING.dodgeTime) * 1.5 * (1 - k * k);
        wantX = this.dodgeDir.x * speed;
        wantZ = this.dodgeDir.z * speed;
        accel = 90;
        if (this.time >= PLAYER_TUNING.dodgeTime) {
          this.dodgeCooldown = PLAYER_TUNING.dodgeCooldown;
          this.enter('FREE');
        }
        break;
      }
      case 'ATTACK':
      case 'SKILL':
      case 'SHIFT': {
        const a = this.attack!;
        accel = 60;
        if (this.time < a.windup) this.trackTarget(dt);
        if (this.time < a.windup + a.active) {
          wantX = Math.sin(this.yaw) * this.lungeSpeed;
          wantZ = Math.cos(this.yaw) * this.lungeSpeed;
        }
        this.runAttack(a);
        if (this.time >= attackDuration(a) || (this.time >= a.cancel + 0.06 && Math.hypot(move.x, move.z) > 0.3)) {
          this.comboTimer = 0.45;
          this.enter('FREE');
        }
        break;
      }
      case 'BURST':
        this.runBurst();
        if (this.time >= BURST.end) this.enter('FREE');
        break;
      case 'HIT':
        accel = 7;
        if (this.time >= PLAYER_TUNING.hitStun) this.enter('FREE');
        break;
      case 'DEAD':
        break;
    }
    const k = damp(accel, dt);
    this.vel.x += (wantX - this.vel.x) * k;
    this.vel.z += (wantZ - this.vel.z) * k;
    this.pos.x += this.vel.x * dt;
    this.pos.z += this.vel.z * dt;
  }

  /** Resolve an incoming enemy hit against the current defensive state. */
  receive(move: EnemyMove, enemy: Enemy): StrikeResult {
    const { world } = this;
    if (!this.alive || this.state === 'BURST') return 'ignored';
    const mask = MASKS[world.persona.active];
    if (this.iframes > 0) {
      if (this.state === 'DODGE' && this.time <= PLAYER_TUNING.perfectDodgeWindow) {
        world.persona.addResonance(8);
        world.emit({ type: 'perfectDodge', pos: { ...this.pos } });
        world.emit({ type: 'slowMo', scale: 0.35, duration: 0.45 });
      }
      return 'evaded';
    }
    if (this.state === 'PARRY' && this.time <= mask.parryWindow && move.parryable) {
      this.lastParryAt = world.time;
      this.iframes = 0.3;
      world.persona.addResonance(mask.parryResonance);
      world.emit({ type: 'parry', enemy: enemy.id, mask: mask.id, pos: { x: (this.pos.x + enemy.pos.x) / 2, z: (this.pos.z + enemy.pos.z) / 2 } });
      world.emit({ type: 'hitStop', ms: 90 });
      world.emit({ type: 'shake', amount: 0.35 });
      return 'parried';
    }
    const ironGuard = this.state === 'SKILL' && this.attack === MASKS[2].skill && this.time < this.attack.windup;
    const guarding = this.state === 'GUARD' || (this.state === 'PARRY' && !move.parryable) || ironGuard;
    const reduction = ironGuard ? 0.88 : guarding ? (mask.id === 2 ? 0.8 : 0.6) : 0;
    const damage = move.damage * (1 - reduction) * world.persona.damageTakenScale;
    if (ironGuard) this.counterReady = true;
    this.hp = Math.max(0, this.hp - damage);
    this.sinceHurt = 0;
    world.emit({ type: 'playerHit', damage, guarded: guarding, pos: { ...this.pos } });
    world.emit({ type: 'shake', amount: guarding ? 0.2 : 0.55 });
    if (this.hp <= 0) {
      this.enter('DEAD');
      world.emit({ type: 'playerDeath' });
      return 'hit';
    }
    if (guarding) {
      if (!ironGuard) world.persona.addDissonance(6);
      return 'guarded';
    }
    const away = yawTo(enemy.pos, this.pos);
    this.vel.x = Math.sin(away) * 7;
    this.vel.z = Math.cos(away) * 7;
    this.iframes = 0.5;
    this.enter('HIT');
    return 'hit';
  }

  private enter(state: PlayerState): void {
    this.state = state;
    this.time = 0;
    if (state !== 'ATTACK' && state !== 'SKILL' && state !== 'SHIFT') this.attack = null;
  }

  private shift(to: MaskId): boolean {
    const { world } = this;
    const from = world.persona.active;
    const timely =
      world.time - this.lastHitAt < PLAYER_TUNING.timelyHitWindow ||
      world.time - this.lastParryAt < PLAYER_TUNING.timelyParryWindow ||
      world.enemies.some((e) => e.alive && e.ai.state === 'TELEGRAPH' && e.ai.remaining < PLAYER_TUNING.timelyTelegraph && dist(e.pos, this.pos) < 7.5);
    if (!world.persona.shift(to, timely)) return false;
    this.combo = 0;
    this.iframes = Math.max(this.iframes, PLAYER_TUNING.shiftIFrames);
    world.emit({ type: 'maskShift', from, to, timely, pos: { ...this.pos } });
    world.emit({ type: 'hitStop', ms: 40 });
    this.startAttack(MASKS[to].shiftAttack, 'SHIFT', 'shift');
    return true;
  }

  private startAttack(def: AttackDef, state: 'ATTACK' | 'SKILL' | 'SHIFT', kind: HitKind): void {
    this.enter(state);
    this.attack = def;
    this.attackKind = kind;
    this.struck.clear();
    this.slashIndex = 0;
    this.counterReady = false;
    this.target = this.world.pickTarget(kind === 'combo' ? 9 : PLAYER_TUNING.lockRange);
    let lunge = def.lunge;
    if (this.target) {
      const gap = dist(this.target.pos, this.pos) - this.target.archetype.radius - 1.15;
      // Close distance when a target is slightly out of reach, never overshoot into its body.
      lunge = clamp(gap, 0, Math.max(def.lunge, def.range > 6 ? 0 : def.lunge + 0.8));
      this.faceTarget(20);
    }
    this.lungeSpeed = lunge / (def.windup + def.active);
    this.world.emit({ type: 'attackStart', mask: this.world.persona.active, clip: def.clip, attackId: def.id });
  }

  private startDodge(): void {
    const { move } = this.world.input;
    const m = Math.hypot(move.x, move.z);
    // Neutral dodge is a back-step.
    this.dodgeDir = m > 0.05 ? { x: move.x / m, z: move.z / m } : { x: -Math.sin(this.yaw), z: -Math.cos(this.yaw) };
    if (m > 0.05) this.yaw = Math.atan2(move.x, move.z);
    this.iframes = Math.max(this.iframes, PLAYER_TUNING.dodgeIFrames);
    this.enter('DODGE');
    this.world.emit({ type: 'dodge', dir: { ...this.dodgeDir } });
  }

  private faceTarget(range: number): void {
    const t = this.world.pickTarget(range);
    if (!t) return;
    this.target = t;
    this.yaw = yawTo(this.pos, t.pos);
  }

  private trackTarget(dt: number): void {
    if (this.target?.alive) this.yaw = turnToward(this.yaw, yawTo(this.pos, this.target.pos), 10 * dt);
  }

  private runAttack(a: AttackDef): void {
    const { world } = this;
    const mask = world.persona.active;
    while (this.slashIndex < a.slashes.length && this.time >= a.windup + a.slashes[this.slashIndex]!.delay) {
      world.emit({ type: 'slash', mask, attackId: a.id, index: this.slashIndex++ });
    }
    if (this.time < a.windup || this.time > a.windup + a.active + 0.02) return;
    let landed = false;
    for (const e of world.enemies) {
      if (!e.alive || this.struck.has(e.id)) continue;
      if (!shapeHits({ kind: 'cone', range: a.range, arc: a.arc }, this.pos, this.yaw, e.pos, e.archetype.radius)) continue;
      this.struck.add(e.id);
      const counter = this.counterReady && this.attackKind === 'skill';
      world.damageEnemy(e, a.damage * (counter ? 1.5 : 1), a.guard * (counter ? 1.5 : 1), counter ? 'counter' : this.attackKind);
      world.persona.onHit(a.resonance);
      landed = true;
      if (a.range > 6 && a.lunge === 0) break; // the talisman is single-target
    }
    if (landed) {
      this.lastHitAt = world.time;
      world.emit({ type: 'hitStop', ms: a.hitStop });
    }
  }

  private runBurst(): void {
    const { world } = this;
    if (this.strikeIndex >= BURST.strikes.length || this.time < BURST.strikes[this.strikeIndex]!) return;
    const i = this.strikeIndex++;
    const last = i === BURST.strikes.length - 1;
    world.emit({ type: 'burstStrike', index: i, mask: world.persona.active });
    world.emit({ type: 'shake', amount: last ? 1 : 0.45 });
    world.emit({ type: 'hitStop', ms: last ? 110 : 30 });
    for (const e of world.enemies) {
      if (e.alive && dist(e.pos, this.pos) <= BURST.radius + e.archetype.radius) world.damageEnemy(e, BURST.damage[i]!, last ? 60 : 26, 'burst');
    }
    if (last) this.lastHitAt = world.time;
  }

  /** Signed angle to the current target, for the camera's shoulder bias. */
  angleToTarget(): number {
    return this.target ? wrapAngle(yawTo(this.pos, this.target.pos) - this.yaw) : 0;
  }
}
