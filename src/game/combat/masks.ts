import type { MaskId } from './types';

/** A visual crescent: angles in degrees around the attacker, 0 = straight ahead, + = attacker's left. */
export interface SlashFx {
  delay: number;
  radius: number;
  inner: number;
  from: number;
  to: number;
  tilt: number;
  y: number;
  forward: number;
  duration: number;
}

export interface AttackDef {
  id: string;
  clip: string;
  windup: number;
  active: number;
  recovery: number;
  /** Seconds after start at which a buffered attack / shift / skill may interrupt. */
  cancel: number;
  damage: number;
  guard: number;
  range: number;
  arc: number;
  lunge: number;
  resonance: number;
  hitStop: number;
  slashes: SlashFx[];
}

export interface MaskDef {
  id: MaskId;
  key: string;
  name: string;
  title: string;
  weapon: string;
  skillName: string;
  burstName: string;
  parryWindow: number;
  parryResonance: number;
  moveSpeed: number;
  skillCooldown: number;
  combo: AttackDef[];
  shiftAttack: AttackDef;
  skill: AttackDef;
}

const fx = (from: number, to: number, tilt: number, radius: number, over: Partial<SlashFx> = {}): SlashFx => ({
  delay: 0, radius, inner: 0.52, from, to, tilt, y: 1.15, forward: 0.25, duration: 0.3, ...over,
});

const atk = (
  id: string,
  t: [windup: number, active: number, recovery: number, cancel: number],
  power: [damage: number, guard: number],
  reach: [range: number, arc: number, lunge: number],
  slashes: SlashFx[],
  over: Partial<AttackDef> = {},
): AttackDef => ({
  id, clip: id, windup: t[0], active: t[1], recovery: t[2], cancel: t[3],
  damage: power[0], guard: power[1], range: reach[0], arc: reach[1], lunge: reach[2],
  resonance: 1.6, hitStop: 28, slashes, ...over,
});

export const MASKS: readonly [MaskDef, MaskDef, MaskDef] = [
  {
    id: 0, key: 'jade', name: 'Hạc Giấy', title: 'Paper Crane', weapon: 'Quạt Bùa', skillName: 'Ấn Hạc', burstName: 'Thiên Hạc Quy Vũ',
    parryWindow: 0.26, parryResonance: 14, moveSpeed: 6.8, skillCooldown: 3.5,
    combo: [
      atk('jade1', [0.09, 0.08, 0.26, 0.2], [58, 7], [3.5, 120, 0.7], [fx(-85, 70, 12, 2.9)]),
      atk('jade2', [0.08, 0.08, 0.26, 0.19], [58, 7], [3.5, 120, 0.7], [fx(80, -75, -14, 2.9)]),
      atk('jade3', [0.1, 0.1, 0.28, 0.24], [74, 9], [3.7, 140, 0.9], [fx(-70, 95, 38, 3.0), fx(75, -90, -38, 3.0, { delay: 0.06 })]),
      atk('jade4', [0.15, 0.12, 0.42, 0.42], [128, 16], [4.3, 360, 0.4], [fx(-180, 180, 4, 3.8, { inner: 0.62, duration: 0.42 })], { hitStop: 45, resonance: 3 }),
    ],
    shiftAttack: atk('jadeShift', [0.05, 0.12, 0.3, 0.26], [120, 18], [4.6, 200, 2.6], [fx(-120, 120, 8, 4.0, { inner: 0.6, duration: 0.4 }), fx(110, -110, -26, 3.4, { delay: 0.05 })], { hitStop: 40, resonance: 3 }),
    skill: atk('jadeSkill', [0.16, 0.06, 0.28, 0.3], [70, 10], [13, 80, 0], [fx(-40, 40, 80, 2.2, { inner: 0.7 })], { hitStop: 20, resonance: 3 }),
  },
  {
    id: 1, key: 'katana', name: 'Dạ Ảnh', title: 'Night-Shade', weapon: 'Katana Dạ Ảnh', skillName: 'Nhất Thiểm', burstName: 'Vô Nguyệt Trảm',
    parryWindow: 0.16, parryResonance: 22, moveSpeed: 7.4, skillCooldown: 4,
    combo: [
      atk('kat1', [0.07, 0.06, 0.24, 0.17], [78, 8], [3.3, 110, 1.4], [fx(-95, 80, -24, 2.9, { inner: 0.7, duration: 0.24 })]),
      atk('kat2', [0.07, 0.06, 0.24, 0.17], [78, 8], [3.3, 110, 1.2], [fx(95, -85, -30, 2.9, { inner: 0.7, duration: 0.24 })]),
      atk('kat3', [0.08, 0.1, 0.26, 0.23], [104, 11], [3.4, 110, 1.6], [fx(-90, 90, 58, 3.0, { inner: 0.72, duration: 0.24 }), fx(90, -90, -58, 3.0, { inner: 0.72, delay: 0.05, duration: 0.24 })]),
      atk('kat4', [0.13, 0.08, 0.4, 0.38], [176, 18], [4.2, 100, 3.0], [fx(-110, 100, 4, 3.9, { inner: 0.78, duration: 0.36 })], { hitStop: 60, resonance: 3 }),
    ],
    shiftAttack: atk('katShift', [0.04, 0.08, 0.3, 0.22], [168, 20], [4.0, 140, 4.6], [fx(-120, 110, -18, 3.6, { inner: 0.76, duration: 0.34 }), fx(110, -120, 34, 3.4, { inner: 0.76, delay: 0.04, duration: 0.34 })], { hitStop: 40, resonance: 3 }),
    skill: atk('katSkill', [0.14, 0.1, 0.34, 0.34], [210, 22], [6.4, 60, 6.2], [fx(-130, 130, 0, 4.4, { inner: 0.84, duration: 0.4 }), fx(130, -130, 14, 3.8, { inner: 0.84, delay: 0.05, duration: 0.4 })], { hitStop: 70, resonance: 4 }),
  },
  {
    id: 2, key: 'crimson', name: 'Huyết Hắc', title: 'Crimson Oni', weapon: 'Đại Kiếm Huyết Sắc', skillName: 'Huyết Thuẫn', burstName: 'Diệt Thế Hồng Liên',
    parryWindow: 0.2, parryResonance: 18, moveSpeed: 6.0, skillCooldown: 5,
    combo: [
      atk('crm1', [0.2, 0.1, 0.36, 0.34], [168, 22], [4.1, 150, 1.0], [fx(-120, 90, 14, 3.9, { inner: 0.5, duration: 0.36 })], { hitStop: 60, resonance: 2.4 }),
      atk('crm2', [0.18, 0.1, 0.36, 0.33], [168, 22], [4.1, 150, 1.0], [fx(115, -100, -16, 3.9, { inner: 0.5, duration: 0.36 })], { hitStop: 60, resonance: 2.4 }),
      atk('crm3', [0.3, 0.12, 0.52, 0.56], [320, 44], [4.4, 110, 1.6], [fx(150, -32, 86, 4.1, { inner: 0.46, duration: 0.4 })], { hitStop: 95, resonance: 5 }),
    ],
    shiftAttack: atk('crmShift', [0.09, 0.12, 0.36, 0.34], [260, 40], [4.6, 170, 3.4], [fx(150, -28, 80, 4.2, { inner: 0.44, duration: 0.42 }), fx(-120, 120, 6, 4.0, { inner: 0.56, delay: 0.05, duration: 0.4 })], { hitStop: 40, resonance: 3 }),
    skill: atk('crmSkill', [0.5, 0.14, 0.46, 0.66], [300, 52], [5.0, 360, 1.2], [fx(-180, 180, 2, 4.8, { inner: 0.6, duration: 0.5 })], { hitStop: 90, resonance: 5 }),
  },
];

export const attackDuration = (a: AttackDef): number => a.windup + a.active + a.recovery;
