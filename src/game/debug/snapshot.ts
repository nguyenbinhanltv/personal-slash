import { Vector3 } from 'three';
import { ACTS } from '../combat/EncounterDirector';
import { MASKS } from '../combat/masks';
import type { MaskId } from '../combat/types';
import type { Game } from '../Game';

const round = (v: number, d = 2): number => Number(v.toFixed(d));

function snapshot(game: Game) {
  const { world } = game;
  const { player, persona, director } = world;
  return {
    screen: game.currentScreen,
    time: round(world.time),
    act: { index: director.act, title: ACTS[director.act]!.title, state: director.state, wave: director.wave },
    player: { hp: round(player.hp), state: player.state, x: round(player.pos.x), z: round(player.pos.z), yaw: round(player.yaw), attack: player.attack?.id ?? null, phase: player.attackPhase, iframes: round(player.iframes) },
    persona: {
      mask: persona.active, maskKey: MASKS[persona.active].key, resonance: round(persona.resonance), dissonance: round(persona.dissonance),
      campTime: round(persona.campTime), fractured: persona.fractured, burstReady: persona.burstReady, cooldowns: persona.cooldowns.map((c) => round(c)),
      uMaskBlend: round(game.palette.uniforms.uMaskBlend.value, 3),
    },
    enemies: world.enemies.map((e) => ({
      id: e.id, kind: e.kind, alive: e.alive, hp: round(e.hp), guard: round(e.guard), state: e.ai.state, phase: e.ai.phase, move: e.ai.move?.id ?? null, mark: e.mark.stage, x: round(e.pos.x), z: round(e.pos.z),
    })),
    camera: { mode: game.rig.mode, fov: round(game.rig.camera.fov) },
    hudPushes: game.hud.pushes,
    perf: game.samplePerf(),
  };
}

function createApi(game: Game) {
  const { world } = game;
  return {
    version: 1,
    snapshot: () => snapshot(game),
    /** Start an act immediately. skipIntro drops the title beat and spawns enemies now. */
    startAct(index: 0 | 1 | 2 = 0, skipIntro = false): void {
      game.start(index);
      if (skipIntro) {
        world.director.beginFight();
        world.director.step(0);
        game.hud.set({ banner: null });
      }
    },
    /** Queue a real Mask-Shift through the normal input path. */
    switchMask(mask: MaskId): void {
      world.persona.cooldowns.fill(0);
      world.press(`shift${mask}`);
    },
    press: world.press.bind(world),
    triggerBurst(): void {
      world.persona.resonance = 100;
      world.persona.fractured = false;
      world.press('burst');
    },
    jumpBossPhase(phase: 1 | 2 | 3): void {
      if (game.currentScreen !== 'playing') game.start(2);
      world.setBossPhase(phase);
    },
    breakGuard(id?: number): void {
      const e = id === undefined ? world.focus() : world.enemy(id);
      if (e) world.breakGuard(e.id);
    },
    forceMove(moveId: string): boolean {
      const e = world.enemies.find((o) => o.alive && o.archetype.moves.some((m) => m.id === moveId));
      return e ? e.ai.forceMove(moveId, (s) => world.onSignal(e, s)) : false;
    },
    toggleCamera(mode?: 'follow' | 'orbit'): string {
      game.rig.mode = mode ?? (game.rig.mode === 'follow' ? 'orbit' : 'follow');
      return game.rig.mode;
    },
    setCamera(yaw: number, pitch: number): void {
      game.rig.yaw = yaw;
      game.rig.pitch = pitch;
    },
    lookFrom(from: [number, number, number], at: [number, number, number], fov = 40): void {
      game.rig.free(new Vector3(...from), new Vector3(...at), fov);
    },
    teleport(x: number, z: number, yaw?: number): void {
      const p = world.player;
      Object.assign(p.pos, { x, z });
      Object.assign(p.prevPos, { x, z });
      if (yaw !== undefined) p.yaw = p.prevYaw = yaw;
    },
    setResonance: (v: number): void => void (world.persona.resonance = v),
    setDissonance: (v: number): void => void (world.persona.dissonance = v),
    setInvincible: (on: boolean): void => void (world.invincible = on),
    autopilot: (on: boolean): void => game.setAutopilot(on),
    /** Freeze time (rendering continues), then step it by hand with advance(). */
    freeze(on: boolean): void {
      game.frozen = on;
    },
    advance: (seconds: number): void => game.advance(seconds),
    render: (): void => game.renderNow(),
    togglePerf: (): void => game.togglePerf(),
    telemetryMarkdown: (source = 'browser session'): string => world.telemetry.toMarkdown(source),
    /** World point to 0..1 screen space. */
    project: (x: number, y: number, z: number) => game.rig.project(new Vector3(x, y, z)),
    /** Tear the game down and report what is still alive on the GPU (should be all zeros). */
    dispose(): { tracked: number; geometries: number; textures: number } {
      const { memory } = game.renderer.info;
      game.dispose();
      return { tracked: game.registry.size, geometries: memory.geometries, textures: memory.textures };
    },
  };
}

export type PersonaSlashDebugApi = ReturnType<typeof createApi>;

declare global {
  interface Window {
    __PERSONA_SLASH__?: PersonaSlashDebugApi;
  }
}

export function installDebugApi(game: Game): () => void {
  const api = createApi(game);
  window.__PERSONA_SLASH__ = api;
  return () => {
    if (window.__PERSONA_SLASH__ === api) delete window.__PERSONA_SLASH__;
  };
}
