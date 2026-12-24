import { MASKS } from './masks';
import type { CombatEvent, MaskId } from './types';

interface ActRecord {
  title: string;
  seconds: number;
  cleared: boolean;
}

/** Session counters fed by the combat event stream; exported from the pause/result screens. */
export class Telemetry {
  time = 0;
  readonly damageByMask: [number, number, number] = [0, 0, 0];
  readonly uptimeByMask: [number, number, number] = [0, 0, 0];
  readonly hitsByMask: [number, number, number] = [0, 0, 0];
  shifts = 0;
  timelyShifts = 0;
  parryAttempts = 0;
  parries = 0;
  dodges = 0;
  perfectDodges = 0;
  marks = 0;
  primes = 0;
  detonations = 0;
  bursts = 0;
  guardBreaks = 0;
  fractures = 0;
  kills = 0;
  deaths = 0;
  damageTaken = 0;
  biggestHit = 0;
  dissonanceIntegral = 0;
  readonly acts: ActRecord[] = [];

  tick(dt: number, mask: MaskId, dissonance: number): void {
    this.time += dt;
    this.uptimeByMask[mask] += dt;
    this.dissonanceIntegral += dissonance * dt;
    const act = this.acts[this.acts.length - 1];
    if (act && !act.cleared) act.seconds += dt;
  }

  record(e: CombatEvent): void {
    switch (e.type) {
      case 'enemyHit':
        this.damageByMask[e.mask] += e.damage;
        this.hitsByMask[e.mask] += 1;
        this.biggestHit = Math.max(this.biggestHit, e.damage);
        break;
      case 'maskShift':
        this.shifts += 1;
        if (e.timely) this.timelyShifts += 1;
        break;
      case 'parryStart': this.parryAttempts += 1; break;
      case 'parry': this.parries += 1; break;
      case 'dodge': this.dodges += 1; break;
      case 'perfectDodge': this.perfectDodges += 1; break;
      case 'markChange':
        if (e.stage === 1) this.marks += 1;
        if (e.stage === 2) this.primes += 1;
        break;
      case 'detonation': this.detonations += 1; break;
      case 'burstStart': this.bursts += 1; break;
      case 'guardBreak': this.guardBreaks += 1; break;
      case 'fracture': if (e.on) this.fractures += 1; break;
      case 'enemyDeath': this.kills += 1; break;
      case 'playerDeath': this.deaths += 1; break;
      case 'playerHit': this.damageTaken += e.damage; break;
      case 'act': this.acts.push({ title: e.title, seconds: 0, cleared: false }); break;
      case 'actClear': {
        const act = this.acts[this.acts.length - 1];
        if (act) act.cleared = true;
        break;
      }
      default: break;
    }
  }

  get totalDamage(): number {
    return this.damageByMask.reduce((a, b) => a + b, 0);
  }

  toMarkdown(source: string): string {
    const total = Math.max(1, this.totalDamage);
    const t = Math.max(0.001, this.time);
    const pct = (a: number, b: number): string => (b > 0 ? `${((a / b) * 100).toFixed(0)}%` : '–');
    const rows = MASKS.map((m) =>
      `| ${m.name} (${m.title}) | ${Math.round(this.damageByMask[m.id])} | ${pct(this.damageByMask[m.id], total)} | ${this.hitsByMask[m.id]} | ${this.uptimeByMask[m.id].toFixed(1)} s | ${pct(this.uptimeByMask[m.id], t)} |`,
    );
    const acts = this.acts.length
      ? this.acts.map((a) => `| ${a.title} | ${a.seconds.toFixed(1)} s | ${a.cleared ? 'cleared' : 'not cleared'} |`)
      : ['| – | – | – |'];
    return [
      '# Combat telemetry', '',
      `Source: ${source}`, '',
      '## Session', '',
      '| Metric | Value |', '| --- | --- |',
      `| Combat time | ${this.time.toFixed(1)} s |`,
      `| Total damage | ${Math.round(this.totalDamage)} |`,
      `| Average DPS | ${(this.totalDamage / t).toFixed(0)} |`,
      `| Biggest hit | ${Math.round(this.biggestHit)} |`,
      `| Damage taken | ${Math.round(this.damageTaken)} |`,
      `| Kills / deaths | ${this.kills} / ${this.deaths} |`,
      `| Guard breaks | ${this.guardBreaks} |`,
      `| Persona Bursts | ${this.bursts} |`, '',
      '## Masks', '',
      '| Mask | Damage | Share | Hits | Uptime | Uptime share |', '| --- | --- | --- | --- | --- | --- |',
      ...rows, '',
      '## Execution', '',
      '| Metric | Value |', '| --- | --- |',
      `| Mask shifts (timely) | ${this.shifts} (${pct(this.timelyShifts, this.shifts)}) |`,
      `| Parries / attempts | ${this.parries} / ${this.parryAttempts} (${pct(this.parries, this.parryAttempts)}) |`,
      `| Perfect dodges / dodges | ${this.perfectDodges} / ${this.dodges} |`,
      `| Mark → Prime → Detonation | ${this.marks} → ${this.primes} → ${this.detonations} |`,
      `| Mean Dissonance | ${(this.dissonanceIntegral / t).toFixed(1)} |`,
      `| Persona fractures | ${this.fractures} |`, '',
      '## Acts', '',
      '| Act | Time | Result |', '| --- | --- | --- |',
      ...acts, '',
    ].join('\n');
  }
}
