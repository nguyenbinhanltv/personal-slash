import type { World } from './World';
import type { EnemyKind } from './types';

interface Act {
  title: string;
  subtitle: string;
  waves: readonly (readonly EnemyKind[])[];
  attackers: number;
}

export const ACTS: readonly Act[] = [
  { title: 'Hồi I — Hành Lang Vỡ', subtitle: 'The Broken Corridor', waves: [['stalker', 'stalker'], ['stalker', 'stalker', 'stalker']], attackers: 1 },
  { title: 'Hồi II — Tiếng Vọng', subtitle: 'The Echo Drill', waves: [['sentinel', 'stalker', 'stalker']], attackers: 2 },
  { title: 'Hồi III — Hộ Vệ Gương', subtitle: 'The Mirror Guardian', waves: [['guardian']], attackers: 1 },
];

const SPAWNS = [{ x: -4.5, z: -4.5 }, { x: 4.5, z: -4.5 }, { x: 0, z: -8 }];
export type DirectorState = 'idle' | 'intro' | 'fight' | 'clear' | 'victory' | 'defeat';

/** Three acts of waves; death retries the current act. */
export class EncounterDirector {
  act = 0;
  wave = 0;
  state: DirectorState = 'idle';
  time = 0;

  constructor(private readonly world: World) {}

  get maxAttackers(): number {
    return ACTS[this.act]?.attackers ?? 1;
  }

  startAct(index: number): void {
    const act = ACTS[index]!;
    this.act = index;
    this.wave = 0;
    this.state = 'intro';
    this.time = 0;
    this.world.enemies.length = 0;
    this.world.emit({ type: 'act', index, title: act.title, subtitle: act.subtitle });
  }

  /** Skip the title beat and spawn immediately (debug + tests). */
  beginFight(): void {
    if (this.state === 'intro') this.time = 99;
  }

  onPlayerDeath(): void {
    this.state = 'defeat';
    this.time = 0;
    this.world.emit({ type: 'defeat' });
  }

  step(dt: number): void {
    this.time += dt;
    const act = ACTS[this.act]!;
    if (this.state === 'intro' && this.time >= 2.0) {
      this.state = 'fight';
      this.spawn(act.waves[0]!);
    } else if (this.state === 'fight' && this.world.enemies.every((e) => !e.alive)) {
      if (this.wave + 1 < act.waves.length) {
        this.wave += 1;
        this.spawn(act.waves[this.wave]!);
      } else {
        this.state = 'clear';
        this.time = 0;
        this.world.emit({ type: 'actClear', index: this.act });
      }
    } else if (this.state === 'clear' && this.time >= 2.4) {
      if (this.act + 1 < ACTS.length) {
        this.world.player.heal(0.45);
        this.startAct(this.act + 1);
      } else {
        this.state = 'victory';
        this.world.emit({ type: 'victory' });
      }
    }
  }

  private spawn(kinds: readonly EnemyKind[]): void {
    kinds.forEach((kind, i) => this.world.spawnEnemy(kind, kinds.length === 1 ? { x: 0, z: -6 } : SPAWNS[i % SPAWNS.length]!));
  }
}
