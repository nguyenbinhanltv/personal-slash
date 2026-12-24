import type { AISignal } from './BossAI';
import { EncounterDirector } from './EncounterDirector';
import { Enemy } from './Enemy';
import { createRng, damp, dist, shapeHits, turnToward, wrapAngle, yawTo } from './math';
import { PersonaController } from './PersonaController';
import { BURST, PLAYER_TUNING, PlayerController } from './PlayerController';
import { Telemetry } from './Telemetry';
import type { Action, CombatEvent, EnemyKind, HitKind, Vec2 } from './types';

export const STEP = 1 / 60;
export const ARENA_RADIUS = 16.6;
const INPUT_BUFFER = 0.22;
const CRIT = 1.6;

/** The whole combat simulation. Fixed-step, seeded, and free of Three.js, React and the DOM. */
export class World {
  time = 0;
  readonly input = { move: { x: 0, z: 0 } as Vec2, blockHeld: false };
  readonly persona: PersonaController;
  readonly player: PlayerController;
  readonly director: EncounterDirector;
  readonly enemies: Enemy[] = [];
  telemetry = new Telemetry();
  lockedId: number | null = null;
  invincible = false;
  private readonly listeners = new Set<(e: CombatEvent) => void>();
  private readonly rng: () => number;
  private buffered: { action: Action; ttl: number } | null = null;
  private nextId = 1;

  constructor(seed = 20250) {
    this.rng = createRng(seed);
    this.persona = new PersonaController(this.emit);
    this.player = new PlayerController(this);
    this.director = new EncounterDirector(this);
  }

  readonly emit = (e: CombatEvent): void => {
    this.telemetry.record(e);
    for (const l of this.listeners) l(e);
  };

  on(listener: (e: CombatEvent) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  start(act = 0): void {
    this.telemetry = new Telemetry();
    this.persona.reset();
    this.player.reset();
    this.director.startAct(act);
  }

  retry(): void {
    this.persona.reset();
    this.player.reset();
    this.director.startAct(this.director.act);
  }

  press(action: Action): void {
    this.buffered = { action, ttl: INPUT_BUFFER };
  }

  spawnEnemy(kind: EnemyKind, pos: Vec2): Enemy {
    const e = new Enemy(this.nextId++, kind, pos, yawTo(pos, this.player.pos), this.rng);
    this.enemies.push(e);
    this.emit({ type: 'enemySpawn', enemy: e.id, kind, pos: { ...pos } });
    return e;
  }

  enemy(id: number | null): Enemy | undefined {
    return id === null ? undefined : this.enemies.find((e) => e.id === id);
  }

  /** Locked enemy first, then the best mix of near + in front. */
  pickTarget(range: number): Enemy | null {
    const locked = this.enemy(this.lockedId);
    if (locked?.alive && dist(locked.pos, this.player.pos) < range + 4) return locked;
    let best: Enemy | null = null;
    let score = Infinity;
    for (const e of this.enemies) {
      if (!e.alive) continue;
      const d = dist(e.pos, this.player.pos) - e.archetype.radius;
      if (d > range) continue;
      const s = d + Math.abs(wrapAngle(yawTo(this.player.pos, e.pos) - this.player.yaw)) * 1.6;
      if (s < score) {
        score = s;
        best = e;
      }
    }
    return best;
  }

  /** Enemy shown on the HUD: the lock, the last target, or the nearest. */
  focus(): Enemy | null {
    const t = this.enemy(this.lockedId) ?? this.player.target;
    return t?.alive && this.enemies.includes(t) ? t : this.pickTarget(40);
  }

  cycleLock(): void {
    const alive = this.enemies.filter((e) => e.alive).sort((a, b) => a.id - b.id);
    if (alive.length === 0) {
      this.lockedId = null;
      return;
    }
    const i = alive.findIndex((e) => e.id === this.lockedId);
    this.lockedId = i === alive.length - 1 && i >= 0 ? null : alive[i + 1]!.id;
  }

  step(dt: number = STEP): void {
    this.time += dt;
    if (this.buffered) {
      this.buffered.ttl -= dt;
      if (this.player.tryAction(this.buffered.action) || this.buffered.ttl <= 0) this.buffered = null;
    }
    this.player.step(dt, this.input.move, this.input.blockHeld);
    const frozen = this.player.state === 'BURST' && this.player.time < BURST.strikes[3];
    for (const e of this.enemies) this.stepEnemy(e, frozen ? 0 : dt, dt);
    this.separate();
    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const e = this.enemies[i]!;
      if (!e.alive && e.deadTime > 1.6) this.enemies.splice(i, 1);
    }
    if (this.lockedId !== null && !this.enemy(this.lockedId)?.alive) this.lockedId = null;
    const fighting = this.director.state === 'fight';
    this.persona.update(dt, fighting && this.player.state !== 'BURST');
    if (this.persona.fractured && fighting && this.player.alive) this.player.hp = Math.max(1, this.player.hp - 12 * dt);
    if (fighting) this.telemetry.tick(dt, this.persona.active, this.persona.dissonance);
    if (!this.player.alive && this.director.state === 'fight' && this.player.time > 1.2) this.director.onPlayerDeath();
    this.director.step(dt);
  }

  damageEnemy(e: Enemy, rawDamage: number, rawGuard: number, kind: HitKind): void {
    if (!e.alive || e.invulnerable > 0) return;
    const mask = this.persona.active;
    const isSkill = kind === 'skill' || kind === 'counter';
    const chain = kind === 'burst' ? null : this.persona.advanceMark(e.mark, mask, isSkill);
    const crit = e.broken;
    const primedBonus = chain === 'primed' ? 1.5 : 1;
    this.applyDamage(e, rawDamage * this.persona.damageScale * primedBonus * (crit ? CRIT : 1), kind, crit);
    let guard = rawGuard;
    if (chain) this.emit({ type: 'markChange', enemy: e.id, stage: e.mark.stage, pos: { ...e.pos } });
    if (chain === 'detonated') {
      this.emit({ type: 'detonation', enemy: e.id, pos: { ...e.pos } });
      this.emit({ type: 'hitStop', ms: 120 });
      this.emit({ type: 'shake', amount: 0.9 });
      guard += Math.max(90, e.archetype.guard * 0.35);
      this.applyDamage(e, 420 * (crit ? CRIT : 1), 'detonation', crit);
      for (const o of this.enemies) if (o !== e && o.alive && dist(o.pos, e.pos) < 5) this.applyDamage(o, 220, 'detonation', false);
    }
    if (e.alive && e.damageGuard(guard, (s) => this.onSignal(e, s))) this.onGuardBreak(e);
    const away = yawTo(this.player.pos, e.pos);
    const push = e.archetype.knockback * (kind === 'shift' || isSkill ? 6 : 3.4);
    e.knock.x += Math.sin(away) * push;
    e.knock.z += Math.cos(away) * push;
  }

  /** Jump the Guardian to a phase, starting Act III if it isn't on the field. */
  setBossPhase(phase: 1 | 2 | 3): void {
    let boss = this.enemies.find((e) => e.kind === 'guardian' && e.alive);
    if (!boss) {
      this.director.startAct(2);
      this.director.beginFight();
      this.director.step(0);
      boss = this.enemies.find((e) => e.kind === 'guardian')!;
    }
    const thresholds = boss.archetype.phaseThresholds;
    boss.hp = phase === 1 ? boss.archetype.hp : boss.archetype.hp * thresholds[phase - 2]!;
    this.enterPhase(boss, phase);
  }

  breakGuard(id: number): void {
    const e = this.enemy(id);
    if (e?.alive && e.damageGuard(Infinity, (s) => this.onSignal(e, s))) this.onGuardBreak(e);
  }

  readonly onSignal = (e: Enemy, s: AISignal): void => {
    if (s.type === 'telegraph') {
      this.emit({ type: 'telegraph', enemy: e.id, moveId: s.move.id, shape: s.move.shape, duration: s.duration, parryable: s.move.parryable });
    } else if (s.type === 'strike') {
      e.struckPlayer = false;
      this.emit({ type: 'enemyStrike', enemy: e.id, moveId: s.move.id, shape: s.move.shape, pos: { ...e.pos }, yaw: e.yaw });
    } else if (s.state === 'IDLE' && e.guard <= 0) {
      e.guard = e.archetype.guard;
    }
  };

  private applyDamage(e: Enemy, damage: number, kind: HitKind, crit: boolean): void {
    if (!e.alive) return;
    const next = e.archetype.phaseThresholds[e.ai.phase - 1];
    const floor = next === undefined ? 0 : e.archetype.hp * next;
    e.hp = Math.max(floor, e.hp - damage);
    e.sinceHit = 0;
    this.emit({ type: 'enemyHit', enemy: e.id, mask: this.persona.active, kind, damage, crit, pos: { ...e.pos }, height: e.archetype.height });
    if (e.hp <= 0) {
      e.alive = false;
      e.mark.stage = 0;
      this.emit({ type: 'enemyDeath', enemy: e.id, kind: e.kind, pos: { ...e.pos } });
      if (e.kind !== 'stalker') this.emit({ type: 'slowMo', scale: 0.25, duration: 0.9 });
    } else if (next !== undefined && e.hp <= floor) {
      this.enterPhase(e, (e.ai.phase + 1) as 2 | 3);
    }
  }

  private enterPhase(e: Enemy, phase: number): void {
    e.guard = e.archetype.guard;
    e.invulnerable = 1.3;
    e.mark.stage = 0;
    e.ai.setPhase(phase, (s) => this.onSignal(e, s));
    this.emit({ type: 'phase', enemy: e.id, phase, pos: { ...e.pos } });
    this.emit({ type: 'shake', amount: 0.8 });
  }

  private onGuardBreak(e: Enemy): void {
    this.emit({ type: 'guardBreak', enemy: e.id, pos: { ...e.pos } });
    this.emit({ type: 'hitStop', ms: 110 });
    this.emit({ type: 'slowMo', scale: 0.3, duration: 0.5 });
    this.emit({ type: 'shake', amount: 0.7 });
  }

  private stepEnemy(e: Enemy, dt: number, realDt: number): void {
    e.prevPos.x = e.pos.x;
    e.prevPos.z = e.pos.z;
    e.prevYaw = e.yaw;
    e.age += realDt;
    e.sinceHit += realDt;
    if (!e.alive) {
      e.deadTime += realDt;
      return;
    }
    if (dt === 0) return;
    e.invulnerable = Math.max(0, e.invulnerable - dt);
    if (e.mark.stage > 0) {
      e.mark.time -= dt;
      if (e.mark.time <= 0) {
        e.mark.stage = 0;
        this.emit({ type: 'markChange', enemy: e.id, stage: 0, pos: { ...e.pos } });
      }
    }
    const { player } = this;
    const { archetype: a, ai } = e;
    const distance = dist(e.pos, player.pos);
    const toPlayer = yawTo(e.pos, player.pos);
    const attackers = this.enemies.reduce((n, o) => n + (o !== e && o.alive && o.ai.isAttacking ? 1 : 0), 0);
    ai.update(dt, { distance: distance - a.radius, facingError: Math.abs(wrapAngle(toPlayer - e.yaw)), mayAttack: attackers < this.director.maxAttackers && e.age > 0.8, playerAlive: player.alive }, (s) => this.onSignal(e, s));

    let speed = 0;
    let heading = e.yaw;
    if (ai.state === 'IDLE' || ai.state === 'APPROACH') {
      e.yaw = turnToward(e.yaw, toPlayer, a.turnRate * dt);
      heading = toPlayer;
      if (ai.state === 'APPROACH') {
        const gap = distance - a.radius - a.preferredRange;
        if (gap > 0.2) speed = a.speed * Math.min(1, 0.4 + gap);
        else {
          // Waiting for an attack slot: circle instead of standing still.
          heading = toPlayer + (e.id % 2 ? 1.45 : -1.45);
          speed = a.speed * 0.35;
        }
      }
    } else if (ai.state === 'TELEGRAPH') {
      // Tracks early, then commits: the last 35% of the telegraph is a fixed line to dodge.
      if (ai.progress < 0.65) e.yaw = turnToward(e.yaw, toPlayer, a.turnRate * 0.8 * dt);
    } else if (ai.state === 'ACTIVE_HITBOX' && ai.move) {
      const room = Math.max(0, distance - a.radius - 0.9);
      if (ai.move.lunge > 0 && room > 0) speed = Math.min(ai.move.lunge / ai.move.active, room / dt);
      if (!e.struckPlayer && shapeHits(ai.move.shape, e.pos, e.yaw, player.pos, PLAYER_TUNING.radius)) {
        const move = ai.move;
        const hpBefore = player.hp;
        const result = player.receive(move, e);
        if (this.invincible) player.hp = hpBefore;
        e.struckPlayer = true;
        if (result === 'parried') this.onParried(e);
      }
    }
    e.speed += (speed - e.speed) * damp(ai.state === 'ACTIVE_HITBOX' ? 60 : 8, dt);
    e.pos.x += (Math.sin(heading) * e.speed + e.knock.x) * dt;
    e.pos.z += (Math.cos(heading) * e.speed + e.knock.z) * dt;
    const k = 1 - damp(9, dt);
    e.knock.x *= k;
    e.knock.z *= k;
  }

  private onParried(e: Enemy): void {
    const signal = (s: AISignal): void => this.onSignal(e, s);
    e.ai.stagger(1.5, signal);
    if (e.damageGuard(Math.max(45, e.archetype.guard * 0.22), signal)) this.onGuardBreak(e);
  }

  private separate(): void {
    const { player, enemies } = this;
    for (let i = 0; i < enemies.length; i++) {
      const e = enemies[i]!;
      if (!e.alive) continue;
      for (let j = i + 1; j < enemies.length; j++) {
        const o = enemies[j]!;
        if (!o.alive) continue;
        const min = e.archetype.radius + o.archetype.radius + 0.5;
        const d = Math.max(0.001, dist(e.pos, o.pos));
        if (d >= min) continue;
        const push = ((min - d) / d) * 0.25;
        const dx = (o.pos.x - e.pos.x) * push;
        const dz = (o.pos.z - e.pos.z) * push;
        e.pos.x -= dx;
        e.pos.z -= dz;
        o.pos.x += dx;
        o.pos.z += dz;
      }
      const min = e.archetype.radius + PLAYER_TUNING.radius;
      const d = Math.max(0.001, dist(e.pos, player.pos));
      if (d < min && player.state !== 'DODGE') {
        player.pos.x += ((player.pos.x - e.pos.x) / d) * (min - d);
        player.pos.z += ((player.pos.z - e.pos.z) / d) * (min - d);
      }
      this.contain(e.pos);
    }
    this.contain(player.pos);
  }

  private contain(p: Vec2): void {
    const r = Math.hypot(p.x, p.z);
    if (r > ARENA_RADIUS) {
      p.x *= ARENA_RADIUS / r;
      p.z *= ARENA_RADIUS / r;
    }
  }
}
