import { Color, Vector3, type PointLight } from 'three';
import type { CombatEvent, MaskId } from '../combat/types';
import { MASKS } from '../combat/masks';
import type { World } from '../combat/World';
import type { DisposalRegistry } from '../engine/DisposalRegistry';
import { GroundDecalPool } from './GroundDecalPool';
import { GlintPool, ShardParticles } from './ParticlePool';
import { SlashRibbonPool } from './slashRibbonPool';
import type { DamageNumbers } from './DamageNumbers';
import type { EnemyView } from './EnemyView';
import type { MaskPaletteController } from './MaskPaletteController';

const PARRYABLE = new Color('#ffc04d');
const UNPARRYABLE = new Color('#ff2147');
const ENEMY = new Color('#c08aff');
const WHITE = new Color('#ffffff');

/** Turns combat events into pooled effects. Owns no gameplay state. */
export class CombatVfx {
  readonly slashes: SlashRibbonPool;
  readonly decals: GroundDecalPool;
  readonly shards: ShardParticles;
  readonly glints: GlintPool;
  flash = 0;
  readonly flashColor = new Color(1, 1, 1);
  private readonly v = new Vector3();
  private markClock = 0;

  constructor(
    registry: DisposalRegistry,
    private readonly world: World,
    private readonly palette: MaskPaletteController,
    private readonly numbers: DamageNumbers,
    private readonly light: PointLight,
    private readonly views: ReadonlyMap<number, EnemyView>,
  ) {
    this.slashes = new SlashRibbonPool(registry);
    this.decals = new GroundDecalPool(registry);
    this.shards = new ShardParticles(registry);
    this.glints = new GlintPool(registry);
  }

  private accent(mask: MaskId): Color {
    return this.palette.accentOf(mask);
  }

  private pulse(x: number, y: number, z: number, color: Color, intensity: number): void {
    this.light.position.set(x, y, z);
    this.light.color.copy(color);
    this.light.intensity = Math.max(this.light.intensity, intensity);
  }

  handle(e: CombatEvent): void {
    const { player } = this.world;
    switch (e.type) {
      case 'slash': {
        const mask = MASKS[e.mask];
        const def = [...mask.combo, mask.shiftAttack, mask.skill].find((a) => a.id === e.attackId);
        const fx = def?.slashes[e.index];
        if (fx) this.slashes.spawn({ ...fx, x: player.pos.x, z: player.pos.z, yaw: player.yaw, color: this.accent(e.mask) });
        if (e.attackId === 'crm3' || e.attackId === 'crmShift' || e.attackId === 'crmSkill') {
          const reach = e.attackId === 'crmSkill' ? 0 : 2.4;
          const x = player.pos.x + Math.sin(player.yaw) * reach;
          const z = player.pos.z + Math.cos(player.yaw) * reach;
          this.decals.shockwave(x, z, 4.2, 0.45, this.accent(2));
          this.shards.burst(x, 0.15, z, 16, this.accent(2), { speed: 7, up: 5, size: 0.13 });
        }
        break;
      }
      case 'enemyHit': {
        const y = Math.min(e.height * 0.62, 2.4);
        const color = this.accent(e.mask);
        this.v.set(e.pos.x, y, e.pos.z);
        const toward = Math.atan2(player.pos.x - e.pos.x, player.pos.z - e.pos.z);
        const r = this.world.enemy(e.enemy)?.archetype.radius ?? 0.5;
        this.v.x += Math.sin(toward) * r;
        this.v.z += Math.cos(toward) * r;
        const heavy = e.kind === 'detonation' || e.kind === 'burst' || e.crit;
        this.shards.burst(this.v.x, y, this.v.z, heavy ? 18 : 9, color, { speed: heavy ? 9 : 6, size: heavy ? 0.13 : 0.09 });
        this.glints.spawn(this.v, heavy ? 1.6 : 0.95, 0.2, color);
        this.pulse(this.v.x, y, this.v.z, color, heavy ? 60 : 24);
        this.numbers.spawn(e.pos.x, y + 0.5, e.pos.z, e.damage, e.kind === 'detonation' ? 'detonation' : e.crit ? 'crit' : 'normal');
        break;
      }
      case 'telegraph': {
        const color = e.parryable ? PARRYABLE : UNPARRYABLE;
        this.decals.cancel(e.enemy);
        this.decals.telegraph(e.enemy, e.shape, e.duration, color);
        const view = this.views.get(e.enemy);
        if (view) {
          view.joint('telegraph_core').getWorldPosition(this.v);
          this.glints.spawn(this.v, view.enemy.archetype.height * 0.55, 0.4, color, 0.4);
        }
        break;
      }
      case 'enemyStrike': {
        const view = this.views.get(e.enemy);
        const big = view && view.enemy.kind !== 'stalker';
        if (e.shape.kind === 'cone') {
          const left = e.moveId === 'guardianReturn';
          this.slashes.spawn({ x: e.pos.x, z: e.pos.z, yaw: e.yaw, y: big ? 1.7 : 1.15, forward: 0.2, radius: e.shape.range, inner: 0.55, from: (left ? 0.62 : -0.62) * e.shape.arc, to: (left ? -0.62 : 0.62) * e.shape.arc, tilt: left ? -8 : 10, delay: 0, duration: 0.36, color: ENEMY });
        } else if (e.shape.kind === 'circle') {
          const x = e.pos.x + Math.sin(e.yaw) * e.shape.offset;
          const z = e.pos.z + Math.cos(e.yaw) * e.shape.offset;
          this.decals.shockwave(x, z, e.shape.range * 1.35, 0.6, ENEMY);
          this.shards.burst(x, 0.2, z, 26, ENEMY, { speed: 8, up: 6, size: 0.16, spread: e.shape.range * 0.8 });
          if (e.shape.offset > 0) this.slashes.spawn({ x: e.pos.x, z: e.pos.z, yaw: e.yaw, y: 1.6, forward: 0.2, radius: e.shape.offset + 0.8, inner: 0.5, from: 150, to: -25, tilt: 86, delay: 0, duration: 0.36, color: ENEMY });
        } else {
          for (const s of [-1, 1]) {
            this.slashes.spawn({ x: e.pos.x, z: e.pos.z, yaw: e.yaw + s * 0.12, y: big ? 1.7 : 1.2, forward: e.shape.range * 0.35, radius: e.shape.range * 0.62, inner: 0.9, from: s * 60, to: s * -8, tilt: s * 12, delay: 0, duration: 0.3, color: ENEMY });
          }
        }
        break;
      }
      case 'enemySpawn':
        this.decals.shockwave(e.pos.x, e.pos.z, e.kind === 'guardian' ? 6 : 2.4, 0.8, ENEMY);
        this.shards.burst(e.pos.x, 1, e.pos.z, e.kind === 'guardian' ? 50 : 18, ENEMY, { speed: 5, up: 3, gravity: 3, life: 0.9, spread: 1.2 });
        break;
      case 'enemyDeath':
        this.decals.cancel(e.enemy);
        this.shards.burst(e.pos.x, 1.2, e.pos.z, e.kind === 'stalker' ? 40 : 110, ENEMY, { speed: 7, up: 4, gravity: 4, life: 1.1, spread: 1.4, size: 0.15 });
        this.decals.shockwave(e.pos.x, e.pos.z, e.kind === 'stalker' ? 3 : 8, 0.7, WHITE);
        break;
      case 'guardBreak': {
        this.decals.cancel(e.enemy);
        const h = this.world.enemy(e.enemy)?.archetype.height ?? 2;
        this.v.set(e.pos.x, h * 0.6, e.pos.z);
        this.glints.spawn(this.v, 2.2 + h * 0.5, 0.5, PARRYABLE, 0.2);
        this.shards.burst(e.pos.x, h * 0.6, e.pos.z, 60, PARRYABLE, { speed: 11, up: 3, size: 0.19, life: 0.9 });
        this.decals.shockwave(e.pos.x, e.pos.z, 5.5, 0.6, PARRYABLE);
        this.pulse(e.pos.x, h * 0.6, e.pos.z, PARRYABLE, 140);
        this.flashScreen(WHITE, 0.35);
        break;
      }
      case 'parry':
        this.decals.cancel(e.enemy);
        this.v.set(e.pos.x, 1.35, e.pos.z);
        this.glints.spawn(this.v, 2.3, 0.34, PARRYABLE, 0.6);
        this.shards.burst(e.pos.x, 1.35, e.pos.z, 30, PARRYABLE, { speed: 10, size: 0.08, life: 0.4 });
        this.pulse(e.pos.x, 1.35, e.pos.z, PARRYABLE, 90);
        this.flashScreen(WHITE, 0.18);
        break;
      case 'perfectDodge':
        this.decals.shockwave(e.pos.x, e.pos.z, 3.4, 0.5, this.palette.accent);
        break;
      case 'maskShift': {
        const c = this.accent(e.to);
        this.decals.shockwave(e.pos.x, e.pos.z, 4.4, 0.55, c);
        this.shards.burst(e.pos.x, 1.2, e.pos.z, 26, c, { speed: 7, size: 0.11 });
        this.pulse(e.pos.x, 1.6, e.pos.z, c, 70);
        this.flashScreen(c, 0.16);
        break;
      }
      case 'markChange': {
        const h = this.world.enemy(e.enemy)?.archetype.height ?? 2;
        this.v.set(e.pos.x, h * 0.7, e.pos.z);
        if (e.stage > 0) this.glints.spawn(this.v, 1.8, 0.45, this.accent(e.stage === 1 ? 0 : 1), 0);
        break;
      }
      case 'detonation': {
        const c = this.accent(2);
        const h = this.world.enemy(e.enemy)?.archetype.height ?? 2;
        this.v.set(e.pos.x, h * 0.5, e.pos.z);
        this.glints.spawn(this.v, 4.4, 0.5, c, 0.78);
        this.glints.spawn(this.v, 3.0, 0.6, WHITE, 0);
        this.shards.burst(e.pos.x, h * 0.5, e.pos.z, 90, c, { speed: 13, up: 4, size: 0.2, life: 0.9 });
        this.decals.shockwave(e.pos.x, e.pos.z, 7, 0.7, c);
        this.pulse(e.pos.x, h * 0.5, e.pos.z, c, 220);
        this.flashScreen(c, 0.3);
        break;
      }
      case 'burstStrike': {
        const c = this.accent(e.mask);
        const cuts: [tilt: number, from: number, to: number][] = [[26, -110, 110], [-32, 110, -110], [4, -130, 130], [84, 150, -30]];
        const [tilt, from, to] = cuts[e.index]!;
        const last = e.index === 3;
        for (const k of last ? [0, 1, 2] : [0, 1]) {
          this.slashes.spawn({ x: player.pos.x, z: player.pos.z, yaw: player.yaw, y: 1.5 + k * 0.2, forward: 0.8, radius: (last ? 11 : 9.5) - k * 1.6, inner: 0.72 - k * 0.06, from, to, tilt: tilt + k * (last ? 0 : 7), delay: 0, duration: last ? 0.62 : 0.44, color: c }, k * 0.035);
        }
        this.decals.shockwave(player.pos.x, player.pos.z, last ? 13 : 8, last ? 0.9 : 0.5, c);
        if (last) this.shards.burst(player.pos.x + Math.sin(player.yaw) * 4, 1, player.pos.z + Math.cos(player.yaw) * 4, 120, c, { speed: 15, up: 7, size: 0.22, life: 1.2, spread: 5 });
        this.pulse(player.pos.x, 2, player.pos.z, c, last ? 260 : 120);
        this.flashScreen(last ? WHITE : c, last ? 0.34 : 0.12);
        break;
      }
      case 'phase': {
        this.decals.cancel(e.enemy);
        this.decals.shockwave(e.pos.x, e.pos.z, 14, 1.1, ENEMY);
        this.shards.burst(e.pos.x, 2.6, e.pos.z, 110, e.phase === 3 ? UNPARRYABLE : ENEMY, { speed: 12, up: 5, size: 0.22, life: 1.2, gravity: 5 });
        this.pulse(e.pos.x, 2.6, e.pos.z, ENEMY, 200);
        this.flashScreen(WHITE, 0.4);
        break;
      }
      case 'playerHit':
        this.numbers.spawn(e.pos.x, 1.9, e.pos.z, e.damage, 'hurt');
        this.flashScreen(UNPARRYABLE, e.guarded ? 0.08 : 0.22);
        break;
      default:
        break;
    }
  }

  update(dt: number): void {
    this.slashes.update(dt);
    this.shards.update(dt);
    this.glints.update(dt);
    this.decals.update(dt, (id) => {
      const e = this.world.enemy(id);
      return e?.alive ? { x: e.pos.x, z: e.pos.z, yaw: e.yaw } : null;
    });
    // Marked and primed targets keep pulsing in the colour of the mask that advanced them.
    this.markClock -= dt;
    if (this.markClock <= 0) {
      this.markClock = 0.5;
      for (const e of this.world.enemies) {
        if (!e.alive || e.mark.stage === 0) continue;
        this.v.set(e.pos.x, e.archetype.height * 1.12, e.pos.z);
        this.glints.spawn(this.v, 0.5 + e.archetype.height * 0.12, 0.5, this.accent(e.mark.stage === 1 ? 0 : 1), 0);
      }
    }
    this.flash = Math.max(0, this.flash - dt * 4.5);
    this.light.intensity *= Math.exp(-9 * dt);
  }

  private flashScreen(c: Color, amount: number): void {
    if (amount < this.flash) return;
    this.flash = amount;
    this.flashColor.copy(c);
  }
}
