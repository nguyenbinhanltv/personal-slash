import { clamp, smooth } from './math';
import type { Emit, MarkStage, MaskId } from './types';
import { MASK_IDS } from './types';

export const PERSONA_TUNING = {
  shiftCooldown: 1.1, // before returning to a mask just left
  shiftGcd: 0.28,
  campGrace: 5.0, // seconds on one mask before Dissonance builds
  dissonancePerSecond: 6.5,
  dissonancePerCampedHit: 1.2,
  shiftRelief: 34,
  timelyResonance: 12,
  lateResonance: 3,
  perfectDodgeResonance: 8,
  detonationResonance: 25,
  markDuration: 9,
  fractureRelief: 60,
  burstCost: 100,
} as const;

export interface MarkState {
  stage: MarkStage;
  time: number;
}

export type MarkResult = 'marked' | 'primed' | 'detonated' | null;

/**
 * Mask, Resonance and Dissonance rules. Pure state, ticked by the fixed-step world.
 *
 * Camping one mask past `campGrace` builds Dissonance, which saps damage and, at 100, fractures the
 * persona until the player shifts. Timely shifts, parries and dodges build Resonance for the Burst.
 */
export class PersonaController {
  active: MaskId = 0;
  resonance = 0;
  dissonance = 0;
  campTime = 0;
  fractured = false;
  readonly cooldowns: [number, number, number] = [0, 0, 0];
  readonly skillCooldowns: [number, number, number] = [0, 0, 0];
  private gcd = 0;

  constructor(private readonly emit: Emit = () => undefined) {}

  reset(): void {
    this.active = 0;
    this.resonance = 0;
    this.dissonance = 0;
    this.campTime = 0;
    this.gcd = 0;
    this.fractured = false;
    this.cooldowns.fill(0);
    this.skillCooldowns.fill(0);
  }

  update(dt: number, inCombat: boolean): void {
    this.gcd = Math.max(0, this.gcd - dt);
    for (const id of MASK_IDS) {
      this.cooldowns[id] = Math.max(0, this.cooldowns[id] - dt);
      this.skillCooldowns[id] = Math.max(0, this.skillCooldowns[id] - dt);
    }
    if (!inCombat) {
      this.dissonance = Math.max(0, this.dissonance - 10 * dt);
      return;
    }
    this.campTime += dt;
    if (this.campTime > PERSONA_TUNING.campGrace) this.addDissonance(PERSONA_TUNING.dissonancePerSecond * dt);
  }

  canShift(to: MaskId): boolean {
    return to !== this.active && this.gcd <= 0 && this.cooldowns[to] <= 0;
  }

  /** Swap masks. `timely` = shifted off a fresh hit, a parry, or into an enemy telegraph. */
  shift(to: MaskId, timely: boolean): boolean {
    if (!this.canShift(to)) return false;
    this.cooldowns[this.active] = PERSONA_TUNING.shiftCooldown;
    this.active = to;
    this.gcd = PERSONA_TUNING.shiftGcd;
    this.campTime = 0;
    this.addResonance(timely ? PERSONA_TUNING.timelyResonance : PERSONA_TUNING.lateResonance);
    if (this.fractured) {
      this.fractured = false;
      this.dissonance -= PERSONA_TUNING.fractureRelief;
      this.emit({ type: 'fracture', on: false });
    } else {
      this.dissonance -= PERSONA_TUNING.shiftRelief;
    }
    this.dissonance = Math.max(0, this.dissonance);
    return true;
  }

  next(dir: 1 | -1): MaskId | null {
    for (let i = 1; i <= 2; i++) {
      const id = ((this.active + dir * i + 6) % 3) as MaskId;
      if (this.canShift(id)) return id;
    }
    return null;
  }

  onHit(resonance: number): void {
    this.addResonance(resonance);
    if (this.campTime > PERSONA_TUNING.campGrace) this.addDissonance(PERSONA_TUNING.dissonancePerCampedHit);
  }

  addResonance(v: number): void {
    this.resonance = clamp(this.resonance + (this.fractured ? v * 0.4 : v), 0, 100);
  }

  addDissonance(v: number): void {
    this.dissonance = clamp(this.dissonance + v, 0, 100);
    if (this.dissonance >= 100 && !this.fractured) {
      this.fractured = true;
      this.emit({ type: 'fracture', on: true });
    }
  }

  get burstReady(): boolean {
    return this.resonance >= PERSONA_TUNING.burstCost && !this.fractured;
  }

  consumeBurst(): boolean {
    if (!this.burstReady) return false;
    this.resonance = 0;
    this.dissonance = 0;
    this.campTime = 0;
    return true;
  }

  /** Outgoing damage multiplier: up to -35% as Dissonance climbs past 40. */
  get damageScale(): number {
    return 1 - 0.35 * smooth((this.dissonance - 40) / 60);
  }

  get damageTakenScale(): number {
    return this.fractured ? 1.25 : 1;
  }

  /**
   * Advance the Mark chain on a target: jade skill marks, a katana hit primes, a greatsword hit
   * detonates. Detonation clears the mark and pays Resonance; the caller applies the bonus damage.
   */
  advanceMark(mark: MarkState, mask: MaskId, isMarkSkill: boolean): MarkResult {
    if (mask === 0 && isMarkSkill && mark.stage === 0) {
      mark.stage = 1;
      mark.time = PERSONA_TUNING.markDuration;
      return 'marked';
    }
    if (mask === 1 && mark.stage === 1) {
      mark.stage = 2;
      mark.time = PERSONA_TUNING.markDuration;
      return 'primed';
    }
    if (mask === 2 && mark.stage === 2) {
      mark.stage = 0;
      mark.time = 0;
      this.addResonance(PERSONA_TUNING.detonationResonance);
      return 'detonated';
    }
    if (mask === 0 && isMarkSkill) mark.time = PERSONA_TUNING.markDuration;
    return null;
  }
}
