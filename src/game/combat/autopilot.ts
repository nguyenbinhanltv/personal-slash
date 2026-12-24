import { dist } from './math';
import type { World } from './World';

/**
 * Scripted player used by the balance test and `__PERSONA_SLASH__.autopilot()`. It plays the intended
 * loop — mark, katana, greatsword, parry or dodge on telegraphs, burst at 100 — with imperfect timing.
 */
export function createAutopilot(world: World, rng: () => number): (dt: number) => void {
  let think = 0;
  let block = 0;
  let reacted = -1;
  return (dt) => {
    think -= dt;
    block -= dt;
    world.input.blockHeld = block > 0;
    const { player, persona, input } = world;
    const target = world.pickTarget(40);
    input.move.x = 0;
    input.move.z = 0;
    if (!target || !player.alive) return;
    const d = dist(target.pos, player.pos) - target.archetype.radius;
    if (d > 2.4) {
      input.move.x = (target.pos.x - player.pos.x) / (d + 0.01);
      input.move.z = (target.pos.z - player.pos.z) / (d + 0.01);
    }
    const threat = world.enemies.find((e) => e.alive && e.ai.state === 'TELEGRAPH' && e.ai.remaining < 0.13);
    if (threat && threat.id * 1000 + threat.ai.phase !== reacted) {
      reacted = threat.id * 1000 + threat.ai.phase;
      if (rng() < 0.72) {
        world.press(threat.ai.move?.parryable && rng() < 0.6 ? 'parry' : 'dodge');
        think = 0.12;
        return;
      }
    }
    if (!threat) reacted = -1;
    if (think > 0) return;
    think = 0.09 + rng() * 0.12;
    if (persona.burstReady) return world.press('burst');
    const { active } = persona;
    if (target.mark.stage === 0 && active === 0 && persona.skillCooldowns[0] <= 0) return world.press('skill');
    if (target.mark.stage === 1 && persona.canShift(1)) return world.press('shift1');
    if (target.mark.stage === 2 && persona.canShift(2)) return world.press('shift2');
    if (persona.campTime > 2.8 && target.mark.stage === 0 && persona.canShift(0)) return world.press('shift0');
    if (persona.campTime > 4) return world.press('shiftNext');
    if (d < 3.4) world.press(persona.skillCooldowns[active] <= 0 && rng() < 0.35 ? 'skill' : 'attack');
  };
}
