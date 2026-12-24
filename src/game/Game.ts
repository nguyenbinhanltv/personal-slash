import { DirectionalLight, HemisphereLight, PCFShadowMap, PointLight, Scene, Vector3, WebGLRenderer } from 'three';
import type { HudSnapshot, HudStore, Screen } from '../ui/hudStore';
import { createAutopilot } from './combat/autopilot';
import { MASKS } from './combat/masks';
import { createRng, damp, lerp, lerpAngle, smooth } from './combat/math';
import { PERSONA_TUNING } from './combat/PersonaController';
import { BURST, PLAYER_TUNING } from './combat/PlayerController';
import type { CombatEvent } from './combat/types';
import { STEP, World } from './combat/World';
import { installDebugApi } from './debug/snapshot';
import { loadAssets, type AssetLibrary } from './engine/AssetLibrary';
import { DisposalRegistry } from './engine/DisposalRegistry';
import { FixedLoop } from './engine/FixedLoop';
import { Input } from './engine/Input';
import { PostFX } from './engine/PostFX';
import { AfterimagePool } from './render/AfterimagePool';
import type { ClipState } from './render/animation';
import { createCelRamp } from './render/celRimMaterial';
import { PlayerView, type RenderContext } from './render/CharacterView';
import { CombatVfx } from './render/CombatVfx';
import { DamageNumbers } from './render/DamageNumbers';
import { EnemyView } from './render/EnemyView';
import { MaskPaletteController } from './render/MaskPaletteController';
import { BURST_POSE, CLIPS, DEAD, DODGE, GUARD, HURT, IDLE, RUN_ARM, type Pose } from './render/poses';
import { NO_REFLECT_LAYER } from './render/ReflectiveFloor';
import { ShiftCutinCamera } from './render/shiftCutinCamera';
import { Stage } from './render/Stage';

const HUD_INTERVAL = 1 / 15;
const MAX_FRAME = 0.1;
const QUALITY_STEPS = [1, 0.8, 0.62];

/**
 * Owns the renderer, the RAF loop and the simulation. React only mounts it and reads HudStore; no
 * per-frame value ever goes through component state.
 */
export class Game {
  readonly world = new World();
  readonly registry = new DisposalRegistry();
  readonly loop = new FixedLoop(STEP, () => this.world.step());
  readonly rig = new ShiftCutinCamera();
  renderer!: WebGLRenderer;
  palette!: MaskPaletteController;
  /** Debug freeze: rendering continues, time does not. */
  frozen = false;
  autopilot: ((dt: number) => void) | null = null;
  private readonly scene = new Scene();
  private post!: PostFX;
  private stage!: Stage;
  private vfx!: CombatVfx;
  private numbers!: DamageNumbers;
  private player!: PlayerView;
  private ghosts!: AfterimagePool;
  private library!: AssetLibrary;
  private ctx!: RenderContext;
  private readonly enemies = new Map<number, EnemyView>();
  private input!: Input;
  private raf = 0;
  private last = 0;
  private hudClock = 0;
  private disposed = false;
  private compiling = false;
  private screen: Screen = 'loading';
  private keyCounter = 0;
  private bannerLeft = 0;
  private calloutLeft = 0;
  private ghostClock = 0;
  private wasX = 0;
  private wasZ = 0;
  private perfOn = false;
  private quality = 0;
  private slowFrames = 0;
  private readonly frameTimes: number[] = [];
  private readonly key = new DirectionalLight(0xffffff, 3);
  private readonly back = new DirectionalLight(0xffffff, 1);
  private readonly head = new Vector3();
  private readonly abort = new AbortController();
  private removeDebugApi: (() => void) | null = null;

  constructor(
    private readonly host: HTMLElement,
    readonly hud: HudStore,
  ) {}

  async init(): Promise<void> {
    const { host, scene, registry } = this;
    this.renderer = new WebGLRenderer({ antialias: false, powerPreference: 'high-performance', stencil: false });
    const { renderer } = this;
    renderer.info.autoReset = false;
    renderer.autoClear = false;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = PCFShadowMap;
    renderer.domElement.className = 'game-canvas';
    renderer.domElement.tabIndex = 0;
    host.append(renderer.domElement);

    const hemi = new HemisphereLight(0xffffff, 0x444444, 1);
    const light = new PointLight(0xffffff, 0, 14, 1.6);
    this.key.castShadow = true;
    this.key.shadow.mapSize.set(2048, 2048);
    this.key.shadow.bias = -0.0004;
    this.key.shadow.normalBias = 0.03;
    const cam = this.key.shadow.camera;
    cam.left = cam.bottom = -13;
    cam.right = cam.top = 13;
    cam.near = 1;
    cam.far = 60;
    registry.track(this.key.shadow);
    scene.add(this.key, this.key.target, this.back, this.back.target, hemi, light);

    this.post = new PostFX(renderer, registry, 4);
    this.palette = new MaskPaletteController(this.key, this.back, hemi, this.post.grade);
    scene.fog = this.palette.fog;
    this.rig.camera.layers.enable(NO_REFLECT_LAYER);
    this.rig.reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

    this.library = await loadAssets(registry, (p) => !this.disposed && this.hud.set({ progress: p }));
    if (this.disposed) return;
    const ramp = createCelRamp(registry);
    this.ctx = { registry, palette: this.palette.uniforms, ramp };
    this.stage = new Stage(this.library.stage, registry, this.palette.uniforms, ramp);
    this.library.releaseSources();
    this.player = new PlayerView(this.library, this.ctx);
    this.ghosts = new AfterimagePool(this.player.body, registry);
    this.numbers = new DamageNumbers(host);
    this.vfx = new CombatVfx(registry, this.world, this.palette, this.numbers, light, this.enemies);
    this.vfx.decals.group.traverse((o) => o.layers.set(NO_REFLECT_LAYER));
    this.vfx.shards.mesh.layers.set(NO_REFLECT_LAYER);
    this.vfx.glints.group.traverse((o) => o.layers.set(NO_REFLECT_LAYER));
    scene.add(this.stage.group, this.player.group, this.ghosts.group, this.vfx.slashes.group, this.vfx.decals.group, this.vfx.shards.mesh, this.vfx.glints.group);

    this.input = new Input(renderer.domElement, {
      press: (a) => this.world.press(a),
      setBlock: (h) => (this.world.input.blockHeld = h),
      lock: () => this.world.cycleLock(),
      togglePerf: () => this.togglePerf(),
      togglePause: () => this.togglePause(),
    });
    const opts = { signal: this.abort.signal };
    const observer = new ResizeObserver(() => this.resize());
    observer.observe(host);
    this.abort.signal.addEventListener('abort', () => observer.disconnect());
    document.addEventListener('visibilitychange', () => document.hidden && this.pause(), opts);
    let locked = false;
    document.addEventListener('pointerlockchange', () => {
      const now = document.pointerLockElement === renderer.domElement;
      if (locked && !now) this.pause(); // Esc releases the mouse without a keydown reaching us
      locked = now;
    }, opts);
    renderer.domElement.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      if (!this.disposed) this.fail(new Error('The WebGL context was lost. Reload the page to continue.'));
    }, opts);
    this.world.on(this.onEvent);
    this.resize();
    this.palette.setMask(0, 0, 0, true);
    this.rig.mode = 'orbit';
    this.frame(1 / 60, false);
    this.compiling = true;
    await renderer.compileAsync(scene, this.rig.camera);
    this.compiling = false;
    if (this.disposed) return this.teardown();
    this.removeDebugApi = installDebugApi(this);
    this.setScreen('title');
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.tick);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.abort.abort();
    // three polls program state while compiling; freeing materials under it would throw.
    if (!this.compiling) this.teardown();
  }

  private teardown(): void {
    this.removeDebugApi?.();
    this.input?.dispose();
    this.numbers?.dispose();
    for (const v of this.enemies.values()) v.dispose();
    this.enemies.clear();
    this.player?.dispose();
    this.registry.disposeAll();
    this.scene.clear();
    if (this.renderer) {
      this.renderer.dispose();
      this.renderer.forceContextLoss();
      this.renderer.domElement.remove();
    }
  }

  fail(err: unknown): void {
    if (this.disposed) return;
    cancelAnimationFrame(this.raf);
    this.hud.set({ screen: 'error', error: err instanceof Error ? err.message : String(err) });
  }

  // -- flow --------------------------------------------------------------
  start(act = 0): void {
    this.loop.reset();
    this.clearEnemies();
    this.world.start(act);
    this.syncMask(true);
    this.rig.mode = 'follow';
    this.rig.yaw = Math.PI;
    this.setScreen('playing');
    this.renderer.domElement.focus();
  }

  retry(): void {
    this.loop.reset();
    this.clearEnemies();
    this.world.retry();
    this.syncMask(true);
    this.rig.yaw = Math.PI;
    this.setScreen('playing');
    this.renderer.domElement.focus();
  }

  pause(): void {
    if (this.screen === 'playing' && !this.frozen) this.setScreen('paused');
  }

  togglePause(): void {
    if (this.screen === 'playing') this.pause();
    else if (this.screen === 'paused') this.resume();
  }

  resume(): void {
    if (this.screen !== 'paused') return;
    this.last = performance.now();
    this.setScreen('playing');
    this.renderer.domElement.focus();
  }

  togglePerf(): void {
    this.perfOn = !this.perfOn;
    this.hud.set({ perf: this.perfOn ? this.samplePerf() : null });
  }

  setAutopilot(on: boolean): void {
    this.autopilot = on ? createAutopilot(this.world, createRng(7)) : null;
    if (!on) Object.assign(this.world.input, { move: { x: 0, z: 0 }, blockHeld: false });
  }

  /** Step game time without waiting for RAF; used by tests and screenshots. */
  advance(seconds: number): void {
    for (let t = 0; t < seconds - 1e-6; t += STEP) this.frame(STEP, false);
    this.pushHud();
  }

  renderNow(): void {
    this.draw();
  }

  samplePerf(): NonNullable<HudSnapshot['perf']> {
    const { info } = this.renderer;
    const ms = this.frameTimes.length ? this.frameTimes.reduce((a, b) => a + b, 0) / this.frameTimes.length : 0;
    return {
      fps: ms > 0 ? 1000 / ms : 0, frameMs: ms, drawCalls: info.render.calls, triangles: info.render.triangles,
      geometries: info.memory.geometries, textures: info.memory.textures, programs: info.programs?.length ?? 0,
      tracked: this.registry.size, dpr: this.renderer.getPixelRatio(),
    };
  }

  // -- loop ----------------------------------------------------------------
  private readonly tick = (now: number): void => {
    this.raf = requestAnimationFrame(this.tick);
    const raw = now - this.last;
    this.last = now;
    try {
      const running = this.screen !== 'paused' && !this.frozen;
      if (running) {
        this.frameTimes.push(raw);
        if (this.frameTimes.length > 60) this.frameTimes.shift();
        this.frame(Math.min(MAX_FRAME, raw / 1000), true);
        this.adapt(raw);
      } // paused/frozen: the last frame stays on screen, so there is nothing to redraw
      this.hudClock += raw / 1000;
      if (this.hudClock >= HUD_INTERVAL) {
        this.hudClock %= HUD_INTERVAL;
        this.pushHud();
      }
    } catch (err) {
      this.fail(err);
      throw err;
    }
  };

  private frame(real: number, draw: boolean): void {
    const { world, rig, palette, player } = this;
    const active = this.screen === 'playing' || this.screen === 'defeat' || this.screen === 'victory';
    this.input.update(real);
    rig.rotate(this.input.look.dx, this.input.look.dy);
    this.input.look.dx = this.input.look.dy = 0;
    if (this.autopilot) this.autopilot(real);
    else if (this.input.enabled) this.input.move(rig.yaw, world.input.move);
    else if (!this.frozen) Object.assign(world.input.move, { x: 0, z: 0 });
    const dt = active ? this.loop.advance(real) : real;
    const fxDt = lerp(dt, real, 0.4);

    palette.update(real);
    this.stage.update(real);
    this.updatePlayer(dt);
    this.updateEnemies(dt);
    this.vfx.update(fxDt);
    this.ghosts.update(fxDt);
    this.player.group.updateMatrixWorld(true);
    const p = world.player;
    const swinging = p.attackPhase === 'active' || (p.attackPhase === 'windup' && p.time > (p.attack?.windup ?? 0) * 0.6) || (p.state === 'BURST' && p.time > BURST.cutin);
    this.vfx.slashes.trail.update(player.weaponBase, player.weaponTip, swinging, palette.accent, dt);

    player.joint('head').getWorldPosition(this.head);
    this.head.y += 0.11;
    const focus = this.screen === 'playing' ? world.focus() : null;
    rig.update(real, {
      x: player.group.position.x, z: player.group.position.z, yaw: p.yaw, head: this.head,
      target: focus ? { x: focus.pos.x, z: focus.pos.z, height: focus.archetype.height } : null,
      burst: p.state === 'BURST' ? p.time : null, inCombat: world.director.state === 'fight',
    }, this.input.look.idle);

    this.numbers.update(fxDt, rig, this.host.clientWidth, this.host.clientHeight);

    const px = player.group.position.x;
    const pz = player.group.position.z;
    this.key.target.position.set(px, 0, pz);
    if (p.state === 'BURST' && p.time < BURST.cutin) {
      // Cut-in shots face the player, so the key light comes round to the front three-quarter.
      const f = p.yaw + 0.7;
      this.key.position.set(px + Math.sin(f) * 14, 13, pz + Math.cos(f) * 14);
    } else {
      this.key.position.set(px - 9, 19, pz + 8);
    }
    this.back.position.set(px + 4, 7, pz - 14);
    this.back.target.position.set(px, 1, pz);

    const { post } = this;
    const dis = world.persona.fractured ? 1 : 0.55 * smooth((world.persona.dissonance - 55) / 45);
    const calm = rig.reducedMotion ? 0.25 : 1;
    post.dissonance += ((active ? dis * calm : 0) - post.dissonance) * damp(5, real);
    post.radial = rig.speedBlur;
    post.aberration = (rig.speedBlur * 6 + this.vfx.flash * 1.2) * calm;
    post.flash = this.vfx.flash * (rig.reducedMotion ? 0.35 : 1);
    post.flashColor.copy(this.vfx.flashColor);
    post.bloom = palette.bloom;
    this.bannerLeft = this.fade('banner', this.bannerLeft, real);
    this.calloutLeft = this.fade('callout', this.calloutLeft, real);
    if (draw) this.draw();
  }

  private draw(): void {
    const { renderer, scene, rig } = this;
    renderer.info.reset();
    this.stage.floor.render(renderer, scene, rig.camera);
    this.post.render(scene, rig.camera, this.palette.uniforms.uTime.value);
  }

  private updatePlayer(dt: number): void {
    const { world, player } = this;
    const p = world.player;
    const a = this.loop.alpha;
    const x = lerp(p.prevPos.x, p.pos.x, a);
    const z = lerp(p.prevPos.z, p.pos.z, a);
    const yaw = lerpAngle(p.prevYaw, p.yaw, a);
    player.group.position.set(x, 0, z);
    player.group.rotation.y = yaw;
    const vx = dt > 0 ? (x - this.wasX) / dt : 0;
    const vz = dt > 0 ? (z - this.wasZ) / dt : 0;
    this.wasX = x;
    this.wasZ = z;
    const mask = MASKS[world.persona.active];
    let clip: ClipState | null = null;
    let overlay: Pose | null = null;
    let weight = 1;
    if (p.attack) {
      clip = { clip: CLIPS[p.attack.clip]!, time: p.time, windup: p.attack.windup, active: p.attack.active, recovery: p.attack.recovery };
    } else if (p.state === 'BURST') {
      if (p.time < BURST.cutin) overlay = BURST_POSE;
      else clip = this.burstClip(p.time, mask.combo.map((c) => c.clip));
    } else if (p.state === 'DODGE') overlay = DODGE;
    else if (p.state === 'PARRY' || p.state === 'GUARD') overlay = GUARD[mask.key]!;
    else if (p.state === 'HIT') {
      overlay = HURT;
      weight = 1 - p.time / PLAYER_TUNING.hitStun;
    } else if (p.state === 'DEAD') overlay = DEAD;
    player.animator.update(dt, {
      idle: IDLE[mask.key]!, runArm: RUN_ARM[mask.key]!, clip, overlay, overlayWeight: weight,
      speed: p.state === 'FREE' ? Math.hypot(p.vel.x, p.vel.z) : 0, maxSpeed: mask.moveSpeed, yaw,
      vx: Math.abs(vx) < 40 ? vx : 0, vz: Math.abs(vz) < 40 ? vz : 0,
    });
    player.updateEquip(dt);
    const hurt = p.sinceHurt < 0.12 ? 0.6 * (1 - p.sinceHurt / 0.12) : 0;
    player.instance.uFlash.value = hurt;
    player.instance.uFlashColor.value.set('#ff5060');
    player.instance.uGlow.value = 1 + (world.persona.burstReady ? 0.6 + 0.4 * Math.sin(world.time * 8) : 0);
    player.instance.uRimBoost.value = p.iframes > 0 && p.state !== 'HIT' ? 2 : 1;
    if (p.state === 'DODGE' && this.screen === 'playing') {
      this.ghostClock -= dt;
      if (this.ghostClock <= 0) {
        this.ghostClock = 0.06;
        player.group.updateMatrixWorld(true);
        this.ghosts.spawn(this.palette.accent);
      }
    } else this.ghostClock = 0;
  }

  /** Burst swings reuse the mask's own combo clips, retimed to the four strikes. */
  private burstClip(t: number, clips: string[]): ClipState {
    const s = BURST.strikes;
    let i = 0;
    while (i < 3 && t > s[i]! + 0.09) i++;
    const windup = i === 0 ? 0.06 : s[i]! - s[i - 1]! - 0.09;
    const names = [clips[0]!, clips[1]!, clips[0]!, clips[clips.length - 1]!];
    return { clip: CLIPS[names[i]!]!, time: t - (s[i]! - windup), windup, active: 0.09, recovery: i === 3 ? 0.45 : 0.2 };
  }

  private updateEnemies(dt: number): void {
    for (const e of this.world.enemies) {
      let view = this.enemies.get(e.id);
      if (!view) {
        view = new EnemyView(e, this.library.enemies[e.kind], this.ctx);
        this.enemies.set(e.id, view);
        this.scene.add(view.group);
      }
      view.update(dt, this.loop.alpha);
    }
    for (const [id, view] of this.enemies) {
      if (this.world.enemies.includes(view.enemy)) continue;
      view.dispose();
      this.enemies.delete(id);
    }
  }

  private clearEnemies(): void {
    for (const v of this.enemies.values()) v.dispose();
    this.enemies.clear();
  }

  private readonly onEvent = (e: CombatEvent): void => {
    this.vfx.handle(e);
    switch (e.type) {
      case 'hitStop': this.loop.freeze(e.ms); break;
      case 'slowMo': this.loop.slow(e.scale, e.duration); break;
      case 'shake': this.rig.addShake(e.amount); break;
      case 'maskShift':
        this.syncMask(false);
        this.rig.onMaskShift();
        this.ghosts.spawn(this.palette.accentOf(e.from), 0.5);
        if (e.timely) this.callout('ĐÚNG NHỊP', 'accent');
        this.pushHud();
        break;
      case 'parry': this.callout('PHẢN ĐÒN', 'light'); break;
      case 'perfectDodge': this.callout('NÉ HOÀN HẢO', 'light'); break;
      case 'guardBreak': this.callout('PHÁ THẾ', 'accent'); this.pushHud(); break;
      case 'detonation': this.callout('KHAI ẤN', 'danger'); break;
      case 'fracture': if (e.on) this.callout('MẶT NẠ RẠN VỠ — ĐỔI NGAY', 'danger'); break;
      case 'phase': this.banner(`Hộ Vệ Gương — Pha ${e.phase}`, e.phase === 2 ? 'Wings of the Shattered' : 'Heart of the Mirror', 1.9, true); break;
      case 'act': this.banner(e.title, e.subtitle, 1.9); break;
      case 'actClear': this.banner('Ký Ức Đã Khép', 'Act cleared', 1.9, true); break;
      case 'burstStart': this.hud.set({ cutin: { key: ++this.keyCounter, mask: e.mask }, banner: null, callout: null }); break;
      case 'burstStrike': if (e.index === 0) this.hud.set({ cutin: null }); break;
      case 'victory': this.setScreen('victory'); break;
      case 'defeat': this.setScreen('defeat'); break;
      default: break;
    }
  };

  private syncMask(instant: boolean): void {
    const { persona, player } = this.world;
    this.palette.setMask(persona.active, player.pos.x, player.pos.z, instant);
    this.player.equip(persona.active);
    this.vfx.slashes.trail.reset();
  }

  private setScreen(screen: Screen): void {
    this.screen = screen;
    this.input.enabled = screen === 'playing';
    if (screen !== 'playing' && document.pointerLockElement) document.exitPointerLock();
    if (screen === 'title') this.rig.mode = 'orbit';
    this.pushHud();
  }

  private banner(title: string, subtitle: string, seconds: number, slim = false): void {
    this.bannerLeft = seconds;
    this.hud.set({ banner: { key: ++this.keyCounter, title, subtitle, slim } });
  }

  private callout(text: string, tone: 'accent' | 'danger' | 'light'): void {
    this.calloutLeft = 0.9;
    this.hud.set({ callout: { key: ++this.keyCounter, text, tone } });
  }

  private fade(slot: 'banner' | 'callout', left: number, dt: number): number {
    if (left <= 0) return 0;
    if (left - dt <= 0) this.hud.set({ [slot]: null });
    return left - dt;
  }

  private pushHud(): void {
    const { world } = this;
    const { persona, player } = world;
    const e = this.screen === 'title' ? null : world.focus();
    this.hud.set({
      screen: this.screen, hp: player.hp / PLAYER_TUNING.maxHp, mask: persona.active,
      resonance: persona.resonance, dissonance: persona.dissonance, fractured: persona.fractured, burstReady: persona.burstReady,
      slots: MASKS.map((m) => ({ shift: persona.cooldowns[m.id] / PERSONA_TUNING.shiftCooldown, skill: persona.skillCooldowns[m.id] / m.skillCooldown })),
      enemy: e ? {
        id: e.id, name: e.archetype.name, title: e.archetype.title, hp: e.hp / e.archetype.hp, guard: e.guard / e.archetype.guard, broken: e.broken,
        breakLeft: e.broken ? e.ai.remaining / e.archetype.guardBreakTime : 0, mark: e.mark.stage, phase: e.ai.phase, phases: e.archetype.phaseThresholds.length + 1, state: e.ai.state,
      } : null,
      foes: world.enemies.reduce((n, o) => n + (o.alive ? 1 : 0), 0),
      locked: world.lockedId !== null,
      perf: this.perfOn ? this.samplePerf() : null,
    });
  }

  private resize(): void {
    const w = Math.max(1, this.host.clientWidth);
    const h = Math.max(1, this.host.clientHeight);
    const dpr = Math.min(window.devicePixelRatio, 2) * QUALITY_STEPS[this.quality]!;
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h);
    const pw = Math.round(w * dpr);
    const ph = Math.round(h * dpr);
    this.post.setSize(pw, ph);
    this.stage?.floor.setSize(pw, ph);
    this.rig.camera.aspect = w / h;
    this.rig.camera.updateProjectionMatrix();
    if (this.screen !== 'loading') this.draw();
  }

  /** Drop internal resolution after ~2 s below 45 fps; never oscillates back up mid-session. */
  private adapt(frameMs: number): void {
    this.slowFrames = Math.max(0, this.slowFrames + (frameMs > 22 ? Math.min(50, frameMs) : -frameMs * 1.5));
    if (this.slowFrames < 2200 || this.quality >= QUALITY_STEPS.length - 1) return;
    this.slowFrames = 0;
    this.quality += 1;
    this.resize();
  }

  get currentScreen(): Screen {
    return this.screen;
  }
}
