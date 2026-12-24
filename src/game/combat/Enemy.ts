import { BossAI, type AISignal } from './BossAI';
import { ARCHETYPES, type EnemyArchetype } from './enemyArchetypes';
import type { MarkState } from './PersonaController';
import type { EnemyKind, Vec2 } from './types';

export class Enemy {
  readonly archetype: EnemyArchetype;
  readonly ai: BossAI;
  readonly pos: Vec2;
  readonly prevPos: Vec2;
  readonly knock: Vec2 = { x: 0, z: 0 };
  readonly mark: MarkState = { stage: 0, time: 0 };
  yaw: number;
  prevYaw: number;
  speed = 0;
  hp: number;
  guard: number;
  alive = true;
  /** Seconds since spawn / death / last damage; the view derives dissolve and flinch from these. */
  age = 0;
  deadTime = 0;
  sinceHit = 99;
  invulnerable = 0;
  struckPlayer = false;

  constructor(readonly id: number, readonly kind: EnemyKind, pos: Vec2, yaw: number, rng: () => number) {
    this.archetype = ARCHETYPES[kind];
    this.ai = new BossAI(this.archetype, rng);
    this.pos = { ...pos };
    this.prevPos = { ...pos };
    this.yaw = yaw;
    this.prevYaw = yaw;
    this.hp = this.archetype.hp;
    this.guard = this.archetype.guard;
  }

  get broken(): boolean {
    return this.ai.state === 'GUARD_BROKEN';
  }

  /** Damage guard; returns true on the hit that breaks it. */
  damageGuard(amount: number, signal: (s: AISignal) => void): boolean {
    if (this.broken || !this.alive) return false;
    this.guard = Math.max(0, this.guard - amount);
    if (this.guard > 0) return false;
    this.ai.breakGuard(signal);
    return true;
  }
}
