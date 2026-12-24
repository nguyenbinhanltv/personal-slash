/**
 * Hand-authored key poses in degrees (Euler XYZ, bind pose = arms hanging, facing +Z).
 *   arm:   x < 0 raises forward; right arm z < 0 lifts sideways, then y sweeps it around the body
 *   shin:  x > 0 bends the knee; forearm: x < 0 bends the elbow
 *   hand_R x = 90 lines the blade up with the arm
 */
export const JOINTS = [
  'hips', 'spine', 'chest', 'neck', 'head',
  'upperarm_R', 'forearm_R', 'hand_R', 'upperarm_L', 'forearm_L', 'hand_L',
  'thigh_R', 'shin_R', 'foot_R', 'thigh_L', 'shin_L', 'foot_L',
] as const;
export type Joint = (typeof JOINTS)[number];
export type Pose = Partial<Record<Joint, readonly [number, number, number]>>;

export interface Clip {
  prep: Pose;
  hit: Pose;
  end?: Pose;
  /** Extra whole-body yaw (degrees) spent across the strike. */
  spin?: number;
}

const legs = (front: 'L' | 'R', depth: number): Pose => {
  const back = front === 'L' ? 'R' : 'L';
  const sf = front === 'L' ? 1 : -1;
  return {
    [`thigh_${front}`]: [-22 - depth, 0, 4 * sf], [`shin_${front}`]: [20 + depth, 0, 0], [`foot_${front}`]: [0, 0, 0],
    [`thigh_${back}`]: [20 + depth * 0.4, 0, -7 * sf], [`shin_${back}`]: [18 + depth * 0.5, 0, 0], [`foot_${back}`]: [-22 - depth * 0.75, 0, 0],
  } as Pose;
};

const FORE: readonly [number, number, number] = [90, 0, 180];
const BACK: readonly [number, number, number] = [90, 0, 0];

// ---- idles -----------------------------------------------------------------
export const IDLE: Record<string, Pose> = {
  jade: {
    hips: [0, -22, 0], spine: [4, 4, 0], chest: [0, 12, 2], neck: [0, 4, 0], head: [-3, 8, -4],
    upperarm_R: [14, 0, -34], forearm_R: [-50, -60, 0], hand_R: [10, 0, 90], // fan opens out to the side, clear of the mask
    upperarm_L: [14, 0, 20], forearm_L: [-34, 0, 0], ...legs('L', 4),
  },
  katana: {
    hips: [0, -30, 0], spine: [8, 6, 0], chest: [4, 14, 0], neck: [-4, 6, 0], head: [-6, 10, 0],
    upperarm_R: [30, 0, -24], forearm_R: [-22, 0, 0], hand_R: [58, 0, 0],
    upperarm_L: [-10, 0, 14], forearm_L: [-52, 0, 0], ...legs('L', 14),
  },
  crimson: {
    hips: [0, -26, 0], spine: [2, 6, 0], chest: [-2, 14, 0], neck: [0, 4, 0], head: [2, 8, 3],
    upperarm_R: [-34, 0, -24], forearm_R: [-108, 0, 0], hand_R: [-6, 0, 0],
    upperarm_L: [8, 0, 22], forearm_L: [-24, 0, 0], ...legs('L', 6),
  },
  stalker: {
    hips: [0, -14, 0], spine: [24, 0, 0], chest: [16, 8, 0], neck: [-16, 0, 0], head: [-18, 6, 8],
    upperarm_R: [-6, 0, -28], forearm_R: [-34, 0, 0], upperarm_L: [4, 0, 26], forearm_L: [-44, 0, 0], ...legs('L', 22),
  },
  sentinel: {
    spine: [3, 0, 0], chest: [2, -8, 0], head: [2, 4, 0],
    upperarm_R: [10, 0, -14], forearm_R: [-30, 0, 0], hand_R: [30, 0, 0],
    upperarm_L: [-16, -58, 10], forearm_L: [-30, 0, 0], ...legs('L', 0),
  },
  guardian: {
    hips: [0, -16, 0], spine: [2, 4, 0], chest: [0, 8, 0], head: [6, 6, 0],
    upperarm_R: [12, 0, -18], forearm_R: [-26, 0, 0], hand_R: [46, 0, 0],
    upperarm_L: [-14, 0, 22], forearm_L: [-52, 0, 0], ...legs('L', 0),
  },
};

export const RUN_ARM: Record<string, Pose> = {
  jade: { upperarm_R: [26, 0, -22], forearm_R: [-46, 0, 0], hand_R: [40, 0, 90] },
  katana: { upperarm_R: [46, 0, -20], forearm_R: [-14, 0, 0], hand_R: [112, 0, 0] },
  crimson: { upperarm_R: [-30, 0, -22], forearm_R: [-108, 0, 0], hand_R: [-10, 0, 0] },
};

export const GUARD: Record<string, Pose> = {
  jade: { spine: [6, 0, 0], chest: [4, -8, 0], upperarm_R: [-62, 24, -8], forearm_R: [-58, 0, 0], hand_R: [28, 0, 90], upperarm_L: [-20, 0, 18], forearm_L: [-70, 0, 0], ...legs('L', 16) },
  katana: { spine: [6, 0, 0], chest: [4, -14, 0], upperarm_R: [-70, 30, -10], forearm_R: [-44, 0, 0], hand_R: [16, 0, 62], upperarm_L: [-58, -20, 10], forearm_L: [-62, 0, 0], ...legs('L', 18) },
  crimson: { spine: [10, 0, 0], chest: [6, -8, 0], upperarm_R: [-66, 34, -8], forearm_R: [-46, 0, 0], hand_R: [24, 0, 74], upperarm_L: [-62, -28, 10], forearm_L: [-60, 0, 0], ...legs('L', 26) },
};

export const DODGE: Pose = {
  spine: [30, 0, 0], chest: [18, 0, 0], neck: [-14, 0, 0], head: [-18, 0, 0],
  upperarm_R: [52, 0, -30], forearm_R: [-30, 0, 0], hand_R: [80, 0, 0], upperarm_L: [48, 0, 30], forearm_L: [-40, 0, 0],
  thigh_R: [-64, 0, -4], shin_R: [78, 0, 0], thigh_L: [18, 0, 4], shin_L: [54, 0, 0], foot_L: [30, 0, 0],
};

export const HURT: Pose = {
  spine: [-14, 10, 0], chest: [-16, 12, 0], neck: [12, 0, 0], head: [16, -8, 6],
  upperarm_R: [20, 0, -44], forearm_R: [-50, 0, 0], upperarm_L: [-20, 0, 44], forearm_L: [-60, 0, 0], ...legs('R', 12),
};

export const BROKEN: Pose = {
  spine: [26, 0, 4], chest: [20, 0, 6], neck: [18, 0, 0], head: [22, 0, 8],
  upperarm_R: [-22, 0, -22], forearm_R: [-14, 0, 0], hand_R: [58, 0, 0], upperarm_L: [-26, 0, 20], forearm_L: [-20, 0, 0], hand_L: [10, 0, 0],
  thigh_L: [-84, 0, 6], shin_L: [92, 0, 0], thigh_R: [8, 0, -8], shin_R: [84, 0, 0], foot_R: [26, 0, 0],
};

export const DEAD: Pose = {
  ...BROKEN, spine: [44, 0, 8], chest: [32, 0, 10], head: [30, 0, 14], thigh_L: [-20, 0, 8], shin_L: [108, 0, 0], foot_L: [30, 0, 0], thigh_R: [-20, 0, -8], shin_R: [108, 0, 0], foot_R: [30, 0, 0],
};

/** Cut-in: chin up, weapon presented, coat flaring. */
export const BURST_POSE: Pose = {
  hips: [0, 24, 0], spine: [-6, 8, 0], chest: [-10, 12, 0], neck: [2, -4, 0], head: [4, -18, 8],
  upperarm_R: [0, -34, -96], forearm_R: [-34, 0, 0], hand_R: [96, 0, 0],
  upperarm_L: [22, 0, 34], forearm_L: [-28, 0, 0], ...legs('L', 20),
};

// ---- strike builders ---------------------------------------------------------
const sweepRL = (depth = 14, lift = 0, over: Partial<Clip> = {}): Clip => ({
  prep: { hips: [0, -32, 0], spine: [6, -14, 0], chest: [6, -34, 0], head: [-6, 44, 0], upperarm_R: [lift, -62, -82], forearm_R: [-16, 0, 0], hand_R: FORE, upperarm_L: [-30, 0, 26], forearm_L: [-60, 0, 0], ...legs('L', depth) },
  hit: { hips: [0, 26, 0], spine: [12, 14, 0], chest: [8, 32, 0], head: [-8, -38, 0], upperarm_R: [-lift, 112, -78], forearm_R: [-6, 0, 0], hand_R: FORE, upperarm_L: [44, 0, 38], forearm_L: [-30, 0, 0], ...legs('R', depth) },
  end: { hips: [0, 34, 0], spine: [12, 16, 0], chest: [8, 38, 0], head: [-8, -46, 0], upperarm_R: [-lift, 136, -76], forearm_R: [-18, 0, 0], hand_R: FORE, upperarm_L: [48, 0, 40], forearm_L: [-34, 0, 0], ...legs('R', depth) },
  ...over,
});

const sweepLR = (depth = 14, lift = 0, over: Partial<Clip> = {}): Clip => ({
  prep: { hips: [0, 34, 0], spine: [8, 14, 0], chest: [8, 36, 0], head: [-6, -44, 0], upperarm_R: [lift, 132, -76], forearm_R: [-34, 0, 0], hand_R: BACK, upperarm_L: [30, 0, 30], forearm_L: [-50, 0, 0], ...legs('R', depth) },
  hit: { hips: [0, -26, 0], spine: [10, -12, 0], chest: [4, -30, 0], head: [-6, 38, 0], upperarm_R: [-lift, 4, -86], forearm_R: [-4, 0, 0], hand_R: BACK, upperarm_L: [-24, 0, 44], forearm_L: [-34, 0, 0], ...legs('L', depth) },
  end: { hips: [0, -34, 0], spine: [10, -14, 0], chest: [4, -38, 0], head: [-6, 46, 0], upperarm_R: [-lift, -26, -84], forearm_R: [-10, 0, 0], hand_R: BACK, upperarm_L: [-20, 0, 48], forearm_L: [-36, 0, 0], ...legs('L', depth) },
  ...over,
});

const overhead = (depth = 22, over: Partial<Clip> = {}): Clip => ({
  prep: { hips: [0, -10, 0], spine: [-14, 0, 0], chest: [-20, -8, 0], head: [14, 8, 0], upperarm_R: [-168, 0, -14], forearm_R: [-42, 0, 0], hand_R: [-14, 0, 0], upperarm_L: [-162, 0, 18], forearm_L: [-52, 0, 0], ...legs('R', 8) },
  hit: { hips: [0, 8, 0], spine: [28, 0, 0], chest: [26, 6, 0], head: [-30, 0, 0], upperarm_R: [-52, 14, -8], forearm_R: [-6, 0, 0], hand_R: [92, 0, 0], upperarm_L: [-48, -18, 8], forearm_L: [-22, 0, 0], ...legs('L', depth) },
  end: { hips: [0, 8, 0], spine: [32, 0, 0], chest: [28, 6, 0], head: [-34, 0, 0], upperarm_R: [-46, 14, -8], forearm_R: [-6, 0, 0], hand_R: [96, 0, 0], upperarm_L: [-42, -18, 8], forearm_L: [-22, 0, 0], ...legs('L', depth + 6) },
  ...over,
});

const thrust = (depth = 28, over: Partial<Clip> = {}): Clip => ({
  prep: { hips: [0, -44, 0], spine: [10, -10, 0], chest: [6, -30, 0], head: [-8, 60, 0], upperarm_R: [48, 0, -24], forearm_R: [-104, 0, 0], hand_R: [56, 0, 0], upperarm_L: [-72, 0, 14], forearm_L: [-14, 0, 0], ...legs('L', depth) },
  hit: { hips: [0, 24, 0], spine: [16, 8, 0], chest: [10, 28, 0], head: [-14, -36, 0], upperarm_R: [-88, 14, -4], forearm_R: [-2, 0, 0], hand_R: [88, 0, 0], upperarm_L: [52, 0, 28], forearm_L: [-20, 0, 0], ...legs('R', depth) },
  ...over,
});

export const CLIPS: Record<string, Clip> = {
  // jade: loose, circular fan work
  jade1: sweepRL(10, 6), jade2: sweepLR(10, 6),
  jade3: sweepRL(14, 24), jade4: sweepLR(16, 0, { spin: 360 }),
  jadeShift: sweepRL(18, 10, { spin: 360 }),
  jadeSkill: {
    prep: { hips: [0, -24, 0], chest: [0, -26, 0], spine: [-6, 0, 0], head: [0, 34, 0], upperarm_R: [-120, -40, -20], forearm_R: [-96, 0, 0], hand_R: [20, 0, 90], upperarm_L: [-78, 0, 6], forearm_L: [-8, 0, 0], ...legs('L', 10) },
    hit: { hips: [0, 20, 0], chest: [6, 26, 0], spine: [12, 6, 0], head: [-6, -34, 0], upperarm_R: [-86, 20, -8], forearm_R: [-4, 0, 0], hand_R: [84, 0, 90], upperarm_L: [30, 0, 30], forearm_L: [-40, 0, 0], ...legs('R', 14) },
  },
  // katana: low, explosive
  kat1: sweepRL(26, -16), kat2: sweepLR(26, 14), kat3: sweepRL(20, 40), kat4: sweepLR(34, -6),
  katShift: sweepRL(36, -4), katSkill: sweepRL(44, 0),
  // crimson: whole-body weight
  crm1: sweepRL(26, 8), crm2: sweepLR(26, 8), crm3: overhead(34), crmShift: overhead(40),
  crmSkill: { ...sweepRL(34, 0, { spin: 360 }), prep: { ...GUARD.crimson!, hips: [0, -16, 0] } },
  // enemies
  stalkerSlash: {
    prep: { hips: [0, -30, 0], spine: [6, -10, 0], chest: [-4, -34, 0], head: [-10, 40, 0], upperarm_R: [-20, -60, -96], forearm_R: [-40, 0, 0], upperarm_L: [-30, 0, 40], forearm_L: [-70, 0, 0], ...legs('L', 30) },
    hit: { hips: [0, 34, 0], spine: [28, 12, 0], chest: [14, 34, 0], head: [-20, -40, 0], upperarm_R: [0, 124, -74], forearm_R: [0, 0, 0], upperarm_L: [50, 0, 34], forearm_L: [-20, 0, 0], ...legs('R', 30) },
  },
  stalkerLunge: {
    prep: { hips: [0, -44, 0], spine: [34, 0, 0], chest: [10, -30, 0], head: [-34, 60, 0], upperarm_R: [70, 0, -20], forearm_R: [-116, 0, 0], upperarm_L: [-60, 0, 20], forearm_L: [-30, 0, 0], ...legs('L', 44) },
    hit: { hips: [0, 28, 0], spine: [36, 0, 0], chest: [6, 30, 0], head: [-34, -40, 0], upperarm_R: [-126, 0, -4], forearm_R: [0, 0, 0], upperarm_L: [70, 0, 30], forearm_L: [0, 0, 0], ...legs('R', 40) },
  },
  sentinelSlam: overhead(20),
  sentinelBash: {
    prep: { hips: [0, 34, 0], chest: [0, 30, 0], spine: [4, 10, 0], head: [0, -50, 0], upperarm_L: [20, -20, 24], forearm_L: [-70, 0, 0], upperarm_R: [20, 0, -26], forearm_R: [-30, 0, 0], ...legs('R', 8) },
    hit: { hips: [0, -30, 0], chest: [6, -26, 0], spine: [16, -10, 0], head: [-6, 46, 0], upperarm_L: [-40, -84, 26], forearm_L: [-10, 0, 0], upperarm_R: [40, 0, -30], forearm_R: [-20, 0, 0], ...legs('L', 18) },
  },
  sentinelEcho: {
    prep: { spine: [20, 0, 0], chest: [22, 0, 0], head: [20, 0, 0], upperarm_L: [-50, -40, 20], forearm_L: [-80, 0, 0], upperarm_R: [-30, 30, -20], forearm_R: [-70, 0, 0], ...legs('L', 22) },
    hit: { spine: [-16, 0, 0], chest: [-22, 0, 0], head: [-14, 0, 0], upperarm_L: [10, 0, 86], forearm_L: [-10, 0, 0], upperarm_R: [10, 0, -86], forearm_R: [-10, 0, 0], ...legs('L', 0) },
  },
  guardianSweep: sweepRL(12, 6), guardianThrust: thrust(16), guardianSlam: overhead(18),
  guardianDouble: sweepRL(16, 10), guardianReturn: sweepLR(16, -8),
  guardianWings: {
    prep: { spine: [14, 0, 0], chest: [18, 0, 0], head: [24, 0, 0], upperarm_L: [-60, -30, 14], forearm_L: [-96, 0, 0], upperarm_R: [-50, 30, -14], forearm_R: [-96, 0, 0], hand_R: [40, 0, 0], ...legs('L', 10) },
    hit: { spine: [-12, 0, 0], chest: [-24, 0, 0], head: [-16, 0, 0], upperarm_L: [-20, 0, 104], forearm_L: [0, 0, 0], upperarm_R: [-20, 0, -104], forearm_R: [0, 0, 0], hand_R: [60, 0, 0], ...legs('L', 4) },
  },
  guardianFury: thrust(24), guardianFurySlam: overhead(26),
};
