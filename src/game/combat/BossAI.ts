import type { EnemyArchetype, EnemyMove } from './enemyArchetypes';
import { lerp } from './math';

export type AIState = 'IDLE' | 'APPROACH' | 'TELEGRAPH' | 'ACTIVE_HITBOX' | 'RECOVERY' | 'GUARD_BROKEN';

/** Legal edges. GUARD_BROKEN is reachable from anywhere; everything else is explicit. */
export const TRANSITIONS: Record<AIState, readonly AIState[]> = {
  IDLE: ['APPROACH', 'TELEGRAPH', 'GUARD_BROKEN'],
  APPROACH: ['IDLE', 'TELEGRAPH', 'GUARD_BROKEN'],
  TELEGRAPH: ['ACTIVE_HITBOX', 'RECOVERY', 'IDLE', 'GUARD_BROKEN'],
  ACTIVE_HITBOX: ['RECOVERY', 'IDLE', 'GUARD_BROKEN'],
  RECOVERY: ['IDLE', 'TELEGRAPH', 'GUARD_BROKEN'],
  GUARD_BROKEN: ['IDLE'],
};

export interface AIContext {
  distance: number;
  /** Absolute angle between facing and the player, radians. */
  facingError: number;
  /** Director grants a limited number of simultaneous attackers. */
  mayAttack: boolean;
  playerAlive: boolean;
}

export type AISignal =
  | { type: 'enter'; state: AIState }
  | { type: 'telegraph'; move: EnemyMove; duration: number }
  | { type: 'strike'; move: EnemyMove };

/** Finite-state brain for every enemy, including the 3-phase Mirror Guardian. No rendering, no DOM. */
export class BossAI {
  state: AIState = 'IDLE';
  time = 0;
  phase = 1;
  move: EnemyMove | null = null;
  private duration: number;
  private lastMove = '';

  constructor(
    readonly archetype: EnemyArchetype,
    private readonly rng: () => number,
  ) {
    this.duration = lerp(archetype.idle[0], archetype.idle[1], rng());
  }

  /** Later phases read faster but never below a reactable telegraph. */
  get tempo(): number {
    return 1 - 0.1 * (this.phase - 1);
  }

  get isAttacking(): boolean {
    return this.state === 'TELEGRAPH' || this.state === 'ACTIVE_HITBOX';
  }

  /** 0..1 progress through the current timed state. */
  get progress(): number {
    return this.duration > 0 ? Math.min(1, this.time / this.duration) : 1;
  }

  /** Length of the current timed state in seconds. */
  get stateDuration(): number {
    return this.duration;
  }

  get remaining(): number {
    return Math.max(0, this.duration - this.time);
  }

  update(dt: number, ctx: AIContext, signal: (s: AISignal) => void): void {
    this.time += dt;
    switch (this.state) {
      case 'IDLE':
        if (!ctx.playerAlive || this.time < this.duration) return;
        if (!this.tryAttack(ctx, signal)) this.enter('APPROACH', Infinity, signal);
        return;
      case 'APPROACH':
        if (!ctx.playerAlive) this.enter('IDLE', 1, signal);
        else this.tryAttack(ctx, signal);
        return;
      case 'TELEGRAPH':
        if (this.time >= this.duration && this.move) {
          this.enter('ACTIVE_HITBOX', this.move.active, signal);
          signal({ type: 'strike', move: this.move });
        }
        return;
      case 'ACTIVE_HITBOX':
        if (this.time >= this.duration) this.enter('RECOVERY', (this.move?.recovery ?? 0.8) * this.tempo, signal);
        return;
      case 'RECOVERY': {
        if (this.time < this.duration) return;
        const chain = this.move?.chain;
        const next = chain ? this.archetype.moves.find((m) => m.id === chain) : undefined;
        if (next && ctx.playerAlive) this.begin(next, signal);
        else this.goIdle(signal);
        return;
      }
      case 'GUARD_BROKEN':
        if (this.time >= this.duration) this.goIdle(signal);
        return;
    }
  }

  breakGuard(signal: (s: AISignal) => void): void {
    this.move = null;
    this.enter('GUARD_BROKEN', this.archetype.guardBreakTime, signal);
  }

  /** Parried: the attack is cancelled into a long, punishable recovery with no follow-up. */
  stagger(duration: number, signal: (s: AISignal) => void): void {
    if (!this.isAttacking) return;
    this.move = null;
    this.enter('RECOVERY', duration, signal);
  }

  setPhase(phase: number, signal: (s: AISignal) => void): void {
    this.phase = phase;
    this.move = null;
    this.enter('IDLE', 1.4, signal, true);
  }

  forceMove(id: string, signal: (s: AISignal) => void): boolean {
    const move = this.archetype.moves.find((m) => m.id === id);
    if (!move) return false;
    this.enter('IDLE', 0, signal, true);
    this.begin(move, signal);
    return true;
  }

  private goIdle(signal: (s: AISignal) => void): void {
    this.move = null;
    this.enter('IDLE', lerp(this.archetype.idle[0], this.archetype.idle[1], this.rng()) * this.tempo, signal);
  }

  private tryAttack(ctx: AIContext, signal: (s: AISignal) => void): boolean {
    if (!ctx.mayAttack || ctx.facingError > 0.6) return false;
    const options = this.archetype.moves.filter(
      (m) => m.weight > 0 && m.phases.includes(this.phase) && ctx.distance >= m.minRange && ctx.distance <= m.maxRange,
    );
    if (options.length === 0) return false;
    const weightOf = (m: EnemyMove): number => (m.id === this.lastMove ? m.weight * 0.35 : m.weight);
    let roll = this.rng() * options.reduce((sum, m) => sum + weightOf(m), 0);
    let pick = options[options.length - 1]!;
    for (const m of options) {
      roll -= weightOf(m);
      if (roll <= 0) {
        pick = m;
        break;
      }
    }
    this.begin(pick, signal);
    return true;
  }

  private begin(move: EnemyMove, signal: (s: AISignal) => void): void {
    this.move = move;
    this.lastMove = move.id;
    const duration = move.telegraph * this.tempo;
    this.enter('TELEGRAPH', duration, signal);
    signal({ type: 'telegraph', move, duration });
  }

  private enter(state: AIState, duration: number, signal: (s: AISignal) => void, force = false): void {
    if (!force && state !== 'GUARD_BROKEN' && !TRANSITIONS[this.state].includes(state)) {
      throw new Error(`Illegal AI transition ${this.state} -> ${state}`);
    }
    this.state = state;
    this.time = 0;
    this.duration = duration;
    signal({ type: 'enter', state });
  }
}
