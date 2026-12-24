import type { AIState } from '../game/combat/BossAI';
import type { MarkStage, MaskId } from '../game/combat/types';

export type Screen = 'loading' | 'title' | 'playing' | 'paused' | 'defeat' | 'victory' | 'error';

export interface PerfSample {
  fps: number;
  frameMs: number;
  drawCalls: number;
  triangles: number;
  geometries: number;
  textures: number;
  programs: number;
  tracked: number;
  dpr: number;
}

export interface HudSnapshot {
  screen: Screen;
  progress: number;
  error: string;
  hp: number;
  mask: MaskId;
  resonance: number;
  dissonance: number;
  fractured: boolean;
  burstReady: boolean;
  /** Remaining cooldown fractions, 0 = ready. */
  slots: { shift: number; skill: number }[];
  enemy: {
    id: number;
    name: string;
    title: string;
    hp: number;
    guard: number;
    broken: boolean;
    breakLeft: number;
    mark: MarkStage;
    phase: number;
    phases: number;
    state: AIState;
  } | null;
  foes: number;
  locked: boolean;
  banner: { key: number; title: string; subtitle: string; slim: boolean } | null;
  callout: { key: number; text: string; tone: 'accent' | 'danger' | 'light' } | null;
  cutin: { key: number; mask: MaskId } | null;
  perf: PerfSample | null;
}

const INITIAL: HudSnapshot = {
  screen: 'loading', progress: 0, error: '', hp: 1, mask: 0, resonance: 0, dissonance: 0, fractured: false, burstReady: false,
  slots: [0, 1, 2].map(() => ({ shift: 0, skill: 0 })), enemy: null, foes: 0, locked: false, banner: null, callout: null, cutin: null, perf: null,
};

/** The only bridge from the game loop to React: immutable snapshots, pushed at ~15 Hz or on events. */
export class HudStore {
  private state = INITIAL;
  private readonly listeners = new Set<() => void>();
  pushes = 0;

  readonly get = (): HudSnapshot => this.state;
  readonly subscribe = (l: () => void): (() => void) => {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  };

  set(patch: Partial<HudSnapshot>): void {
    this.state = { ...this.state, ...patch };
    this.pushes += 1;
    for (const l of this.listeners) l();
  }
}
