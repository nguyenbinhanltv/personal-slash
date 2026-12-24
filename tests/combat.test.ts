import { describe, expect, it } from 'vitest';
import { ARCHETYPES } from '../src/game/combat/enemyArchetypes';
import { createAutopilot } from '../src/game/combat/autopilot';
import { BossAI, TRANSITIONS, type AIState } from '../src/game/combat/BossAI';
import { createRng, shapeHits } from '../src/game/combat/math';
import { MASKS } from '../src/game/combat/masks';
import { PERSONA_TUNING, PersonaController } from '../src/game/combat/PersonaController';
import type { CombatEvent, MaskId } from '../src/game/combat/types';
import { STEP, World } from '../src/game/combat/World';

const run = (w: World, seconds: number): void => {
  for (let t = 0; t < seconds; t += STEP) w.step();
};

/** A world with one enemy at arm's length and the AI held idle. */
const duel = (kind: 'stalker' | 'sentinel' | 'guardian' = 'sentinel') => {
  const w = new World(1);
  const events: CombatEvent[] = [];
  w.on((e) => events.push(e));
  w.start();
  w.director.state = 'fight';
  w.enemies.length = 0;
  const enemy = w.spawnEnemy(kind, { x: 0, z: 5 });
  enemy.age = -999; // never granted an attack slot
  return { w, enemy, events, of: <T extends CombatEvent['type']>(t: T) => events.filter((e): e is Extract<CombatEvent, { type: T }> => e.type === t) };
};

describe('PersonaController', () => {
  it('builds Dissonance only after the camp grace, then fractures', () => {
    const p = new PersonaController();
    p.update(PERSONA_TUNING.campGrace - 0.1, true);
    expect(p.dissonance).toBe(0);
    for (let i = 0; i < 60 * 20; i++) p.update(STEP, true);
    expect(p.dissonance).toBe(100);
    expect(p.fractured).toBe(true);
    expect(p.damageScale).toBeCloseTo(0.65);
    expect(p.shift(1, true)).toBe(true);
    expect(p.fractured).toBe(false);
    expect(p.dissonance).toBe(100 - PERSONA_TUNING.fractureRelief);
  });

  it('pays more Resonance for timely shifts and enforces cooldowns', () => {
    const p = new PersonaController();
    expect(p.shift(0, true)).toBe(false);
    expect(p.shift(1, true)).toBe(true);
    expect(p.resonance).toBe(PERSONA_TUNING.timelyResonance);
    expect(p.shift(2, true)).toBe(false); // global cooldown
    p.update(PERSONA_TUNING.shiftGcd + 0.01, false);
    expect(p.canShift(0)).toBe(false); // just left it
    expect(p.shift(2, false)).toBe(true);
    expect(p.resonance).toBe(PERSONA_TUNING.timelyResonance + PERSONA_TUNING.lateResonance);
  });

  it('only advances the mark chain in order', () => {
    const p = new PersonaController();
    const m = { stage: 0 as 0 | 1 | 2, time: 0 };
    expect(p.advanceMark(m, 2, false)).toBeNull();
    expect(p.advanceMark(m, 1, true)).toBeNull();
    expect(p.advanceMark(m, 0, false)).toBeNull();
    expect(p.advanceMark(m, 0, true)).toBe('marked');
    expect(p.advanceMark(m, 2, false)).toBeNull();
    expect(p.advanceMark(m, 1, false)).toBe('primed');
    expect(p.advanceMark(m, 2, false)).toBe('detonated');
    expect(p.resonance).toBe(PERSONA_TUNING.detonationResonance);
    expect(m.stage).toBe(0);
  });
});

describe('BossAI', () => {
  it('walks the explicit state cycle and only uses legal edges', () => {
    const ai = new BossAI(ARCHETYPES.guardian, createRng(3));
    ai.setPhase(3, () => undefined);
    const seen = new Set<AIState>();
    let prev = ai.state;
    for (let i = 0; i < 60 * 90; i++) {
      ai.update(STEP, { distance: 3.5, facingError: 0, mayAttack: i % 400 > 60, playerAlive: true }, (s) => {
        if (s.type !== 'enter') return;
        expect(TRANSITIONS[prev]).toContain(s.state);
        prev = s.state;
        seen.add(s.state);
      });
      if (i === 60 * 80) ai.breakGuard((s) => s.type === 'enter' && ((prev = s.state), seen.add(s.state)));
    }
    expect([...seen].sort()).toEqual(['ACTIVE_HITBOX', 'APPROACH', 'GUARD_BROKEN', 'IDLE', 'RECOVERY', 'TELEGRAPH']);
  });

  it('gates phase-locked moves', () => {
    const ai = new BossAI(ARCHETYPES.guardian, createRng(9));
    const used = new Set<string>();
    for (let i = 0; i < 60 * 120; i++) ai.update(STEP, { distance: 3.5, facingError: 0, mayAttack: true, playerAlive: true }, (s) => s.type === 'telegraph' && used.add(s.move.id));
    expect(used.size).toBeGreaterThan(1);
    for (const id of used) expect(ARCHETYPES.guardian.moves.find((m) => m.id === id)!.phases).toContain(1);
  });
});

describe('World combat', () => {
  it('mark -> katana -> greatsword detonates for bonus damage and guard', () => {
    const { w, enemy, of } = duel();
    w.press('skill');
    run(w, 0.5);
    expect(enemy.mark.stage).toBe(1);
    w.press('shift1');
    run(w, 0.35);
    expect(enemy.mark.stage).toBe(2);
    const guard = enemy.guard;
    w.press('shift2');
    run(w, 0.6);
    expect(of('detonation')).toHaveLength(1);
    expect(guard - enemy.guard).toBeGreaterThan(90);
    expect(of('maskShift').map((e) => e.timely)).toEqual([true, true]);
    expect(of('hitStop').some((e) => e.ms === 40)).toBe(true);
  });

  it('a shift long after the last hit is not timely', () => {
    const { w, of } = duel();
    w.press('attack');
    run(w, 1.2);
    w.press('shift1');
    run(w, 0.1);
    expect(of('enemyHit')).not.toHaveLength(0);
    expect(of('maskShift').map((e) => e.timely)).toEqual([false]);
  });

  it.each([0, 1, 2] as MaskId[])('parries inside mask %i window and not after it', (mask) => {
    for (const late of [false, true]) {
      const { w, enemy, of } = duel();
      w.persona.active = mask;
      w.press('parry');
      w.step();
      run(w, MASKS[mask].parryWindow + (late ? 0.04 : -0.05));
      enemy.ai.forceMove('sentinelBash', () => undefined);
      const move = enemy.ai.move!;
      const hp = w.player.hp;
      const result = w.player.receive(move, enemy);
      expect(result).toBe(late ? 'hit' : 'parried');
      expect(w.player.hp).toBe(late ? hp - move.damage : hp);
      expect(of('parry')).toHaveLength(late ? 0 : 1);
    }
  });

  it('dodge i-frames evade and reward a perfect dodge', () => {
    const { w, enemy, of } = duel();
    w.press('dodge');
    run(w, 0.1);
    expect(w.player.receive(ARCHETYPES.sentinel.moves[0]!, enemy)).toBe('evaded');
    expect(of('perfectDodge')).toHaveLength(1);
    expect(w.player.hp).toBe(1000);
  });

  it('guard break opens a damage window and guard refills afterwards', () => {
    const { w, enemy, of } = duel();
    w.breakGuard(enemy.id);
    expect(enemy.ai.state).toBe('GUARD_BROKEN');
    w.press('attack');
    run(w, 0.4);
    expect(of('enemyHit')[0]!.crit).toBe(true);
    run(w, 5);
    expect(enemy.ai.state).not.toBe('GUARD_BROKEN');
    expect(enemy.guard).toBe(enemy.archetype.guard);
  });

  it('burst needs 100 Resonance, freezes enemies, and strikes four times', () => {
    const { w, enemy, of } = duel('guardian');
    w.press('burst');
    run(w, 0.3);
    expect(of('burstStart')).toHaveLength(0);
    w.persona.resonance = 100;
    w.press('burst');
    run(w, 3);
    expect(of('burstStrike')).toHaveLength(4);
    expect(w.persona.resonance).toBeLessThan(10);
    expect(enemy.hp).toBeLessThan(enemy.archetype.hp - 1300);
  });

  it('a burst cannot skip a Guardian phase', () => {
    const { w, enemy, of } = duel('guardian');
    w.damageEnemy(enemy, 999_999, 0, 'combo');
    expect(enemy.ai.phase).toBe(2);
    expect(enemy.hp).toBeCloseTo(enemy.archetype.hp * (2 / 3));
    run(w, 1.5);
    w.damageEnemy(enemy, 999_999, 0, 'combo');
    run(w, 1.5);
    expect(enemy.ai.phase).toBe(3);
    w.damageEnemy(enemy, 999_999, 0, 'combo');
    expect(enemy.alive).toBe(false);
    expect(of('phase').map((e) => e.phase)).toEqual([2, 3]);
  });

  it('hit shapes match their telegraphs', () => {
    const o = { x: 0, z: 0 };
    expect(shapeHits({ kind: 'line', range: 5, width: 1 }, o, 0, { x: 0, z: 4.9 }, 0.3)).toBe(true);
    expect(shapeHits({ kind: 'line', range: 5, width: 1 }, o, 0, { x: 1, z: 2 }, 0.3)).toBe(false);
    expect(shapeHits({ kind: 'cone', range: 4, arc: 90 }, o, Math.PI / 2, { x: 3, z: 0 }, 0.3)).toBe(true);
    expect(shapeHits({ kind: 'cone', range: 4, arc: 90 }, o, Math.PI / 2, { x: 0, z: 3 }, 0.3)).toBe(false);
    expect(shapeHits({ kind: 'circle', range: 1, offset: 3 }, o, 0, { x: 0, z: 0 }, 0.3)).toBe(false);
  });
});

describe('Full encounter', () => {
  const play = (seed: number) => {
    const w = new World(seed);
    const bot = createAutopilot(w, createRng(seed + 1));
    w.start();
    let t = 0;
    for (; t < 600 && w.director.state !== 'victory'; t += STEP) {
      if (w.director.state === 'defeat') w.retry();
      bot(STEP);
      w.step();
    }
    return { w, t };
  };

  it('is winnable end to end by the scripted player on every seed', () => {
    const runs = [1, 2, 3, 4, 5, 6, 7, 8].map(play);
    for (const { w } of runs) {
      expect(w.director.state).toBe('victory');
      expect(w.telemetry.detonations).toBeGreaterThan(2);
      expect(w.telemetry.bursts).toBeGreaterThan(0);
    }
    console.log(runs.map(({ w, t }) => `${t.toFixed(0)}s deaths=${w.telemetry.deaths} dmgTaken=${w.telemetry.damageTaken.toFixed(0)} acts=${w.telemetry.acts.map((a) => a.seconds.toFixed(0)).join('/')} burst=${w.telemetry.bursts} det=${w.telemetry.detonations} parry=${w.telemetry.parries}/${w.telemetry.parryAttempts} gb=${w.telemetry.guardBreaks}`).join('\n'));
  });

  it('replays identically from the same seed', () => {
    const a = play(42);
    const b = play(42);
    expect(b.t).toBe(a.t);
    expect(b.w.telemetry.totalDamage).toBe(a.w.telemetry.totalDamage);
  });
});
