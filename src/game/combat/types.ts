export type MaskId = 0 | 1 | 2;
export const MASK_IDS: readonly MaskId[] = [0, 1, 2];

/** Ground-plane vector. Yaw convention everywhere: forward = (sin yaw, cos yaw). */
export interface Vec2 {
  x: number;
  z: number;
}

export type Action =
  | 'attack' | 'dodge' | 'parry' | 'skill' | 'burst'
  | 'shift0' | 'shift1' | 'shift2' | 'shiftNext' | 'shiftPrev';

export type HitShape =
  | { kind: 'cone'; range: number; arc: number }
  | { kind: 'circle'; range: number; offset: number }
  | { kind: 'line'; range: number; width: number };

export type MarkStage = 0 | 1 | 2; // none | marked (jade) | primed (katana)

export type EnemyKind = 'stalker' | 'sentinel' | 'guardian';

export type HitKind = 'combo' | 'shift' | 'skill' | 'burst' | 'detonation' | 'counter';

export type CombatEvent =
  | { type: 'attackStart'; mask: MaskId; clip: string; attackId: string }
  | { type: 'slash'; mask: MaskId; attackId: string; index: number }
  | { type: 'enemyHit'; enemy: number; mask: MaskId; kind: HitKind; damage: number; crit: boolean; pos: Vec2; height: number }
  | { type: 'guardBreak'; enemy: number; pos: Vec2 }
  | { type: 'markChange'; enemy: number; stage: MarkStage; pos: Vec2 }
  | { type: 'detonation'; enemy: number; pos: Vec2 }
  | { type: 'enemyDeath'; enemy: number; kind: EnemyKind; pos: Vec2 }
  | { type: 'enemySpawn'; enemy: number; kind: EnemyKind; pos: Vec2 }
  | { type: 'telegraph'; enemy: number; moveId: string; shape: HitShape; duration: number; parryable: boolean }
  | { type: 'enemyStrike'; enemy: number; moveId: string; shape: HitShape; pos: Vec2; yaw: number }
  | { type: 'phase'; enemy: number; phase: number; pos: Vec2 }
  | { type: 'playerHit'; damage: number; guarded: boolean; pos: Vec2 }
  | { type: 'playerDeath' }
  | { type: 'dodge'; dir: Vec2 }
  | { type: 'perfectDodge'; pos: Vec2 }
  | { type: 'parryStart'; mask: MaskId }
  | { type: 'parry'; enemy: number; mask: MaskId; pos: Vec2 }
  | { type: 'maskShift'; from: MaskId; to: MaskId; timely: boolean; pos: Vec2 }
  | { type: 'skill'; mask: MaskId; target: number | null }
  | { type: 'burstStart'; mask: MaskId }
  | { type: 'burstStrike'; index: number; mask: MaskId }
  | { type: 'fracture'; on: boolean }
  | { type: 'hitStop'; ms: number }
  | { type: 'slowMo'; scale: number; duration: number }
  | { type: 'shake'; amount: number }
  | { type: 'act'; index: number; title: string; subtitle: string }
  | { type: 'actClear'; index: number }
  | { type: 'victory' }
  | { type: 'defeat' };

export type Emit = (e: CombatEvent) => void;
