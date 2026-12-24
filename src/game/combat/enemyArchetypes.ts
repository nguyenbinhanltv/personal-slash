import type { EnemyKind, HitShape } from './types';

export interface EnemyMove {
  id: string;
  clip: string;
  shape: HitShape;
  telegraph: number;
  active: number;
  recovery: number;
  damage: number;
  parryable: boolean;
  /** Metres travelled toward the locked facing during ACTIVE_HITBOX. */
  lunge: number;
  minRange: number;
  maxRange: number;
  weight: number;
  phases: readonly number[];
  /** Follow-up move started straight from recovery (combos). */
  chain?: string;
}

export interface EnemyArchetype {
  kind: EnemyKind;
  name: string;
  title: string;
  hp: number;
  guard: number;
  radius: number;
  height: number;
  speed: number;
  turnRate: number;
  idle: readonly [min: number, max: number];
  preferredRange: number;
  guardBreakTime: number;
  phaseThresholds: readonly number[];
  knockback: number;
  moves: readonly EnemyMove[];
}

const mv = (id: string, shape: HitShape, t: [telegraph: number, active: number, recovery: number], damage: number, over: Partial<EnemyMove> = {}): EnemyMove => ({
  id, clip: id, shape, telegraph: t[0], active: t[1], recovery: t[2], damage,
  parryable: true, lunge: 0, minRange: 0, maxRange: 4, weight: 1, phases: [1, 2, 3], ...over,
});

export const ARCHETYPES: Record<EnemyKind, EnemyArchetype> = {
  stalker: {
    kind: 'stalker', name: 'Kẻ Rình Gương', title: 'Mirror Stalker',
    hp: 1500, guard: 130, radius: 0.45, height: 1.9, speed: 4.6, turnRate: 7, idle: [0.5, 1.3], preferredRange: 2.4,
    guardBreakTime: 3.2, phaseThresholds: [], knockback: 1,
    moves: [
      mv('stalkerSlash', { kind: 'cone', range: 2.9, arc: 120 }, [0.62, 0.14, 0.7], 78, { maxRange: 3.0, lunge: 0.8 }),
      mv('stalkerLunge', { kind: 'line', range: 5.4, width: 1.1 }, [0.78, 0.18, 0.9], 96, { minRange: 2.6, maxRange: 6.5, lunge: 4.2 }),
    ],
  },
  sentinel: {
    kind: 'sentinel', name: 'Vệ Binh Tiếng Vọng', title: 'Echo Sentinel',
    hp: 6400, guard: 340, radius: 0.85, height: 2.7, speed: 2.7, turnRate: 3.4, idle: [0.6, 1.4], preferredRange: 3.0,
    guardBreakTime: 4, phaseThresholds: [], knockback: 0.25,
    moves: [
      mv('sentinelSlam', { kind: 'circle', range: 2.5, offset: 2.6 }, [0.95, 0.16, 1.05], 150, { maxRange: 5, lunge: 0.6, weight: 1.3 }),
      mv('sentinelBash', { kind: 'cone', range: 3.4, arc: 110 }, [0.7, 0.16, 0.75], 105, { maxRange: 3.6, lunge: 1.6 }),
      mv('sentinelEcho', { kind: 'circle', range: 6.2, offset: 0 }, [1.35, 0.2, 1.2], 125, { maxRange: 9, parryable: false, weight: 0.7 }),
    ],
  },
  guardian: {
    kind: 'guardian', name: 'Hộ Vệ Gương', title: 'Mirror Guardian',
    hp: 22500, guard: 560, radius: 1.15, height: 4.3, speed: 3.4, turnRate: 3.8, idle: [0.55, 1.2], preferredRange: 4.0,
    guardBreakTime: 5, phaseThresholds: [2 / 3, 1 / 3], knockback: 0,
    moves: [
      mv('guardianSweep', { kind: 'cone', range: 5.6, arc: 160 }, [0.85, 0.18, 0.95], 140, { maxRange: 6, lunge: 0.8, weight: 1.2 }),
      mv('guardianThrust', { kind: 'line', range: 9.5, width: 1.8 }, [0.9, 0.2, 1.05], 160, { minRange: 3, maxRange: 11, lunge: 4.5 }),
      mv('guardianSlam', { kind: 'circle', range: 3.6, offset: 4.0 }, [1.05, 0.18, 1.15], 185, { maxRange: 7.5, lunge: 1.2 }),
      mv('guardianDouble', { kind: 'cone', range: 5.8, arc: 170 }, [0.62, 0.16, 0.12], 120, { maxRange: 6, lunge: 1.4, phases: [2, 3], weight: 1.3, chain: 'guardianReturn' }),
      mv('guardianReturn', { kind: 'cone', range: 5.8, arc: 170 }, [0.42, 0.16, 1.0], 130, { maxRange: 0, weight: 0, phases: [2, 3], lunge: 1.4 }),
      mv('guardianWings', { kind: 'circle', range: 7.2, offset: 0 }, [1.3, 0.24, 1.2], 170, { maxRange: 12, phases: [2, 3], parryable: false, weight: 0.8 }),
      mv('guardianFury', { kind: 'line', range: 11, width: 2.4 }, [0.6, 0.2, 0.1], 150, { minRange: 0, maxRange: 13, lunge: 6.5, phases: [3], weight: 1.5, chain: 'guardianFurySlam' }),
      mv('guardianFurySlam', { kind: 'circle', range: 4.4, offset: 3.2 }, [0.55, 0.18, 1.35], 190, { maxRange: 0, weight: 0, phases: [3] }),
    ],
  },
};
