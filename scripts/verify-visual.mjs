// pnpm verify:visual — drive the production build in headless WebGL.
// Captures the reference screenshots and checks input, lifecycle, a full playthrough and the telemetry export.
// Any console error, page error, failed request or HTTP error fails the run.
import { mkdir, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';
import { preview } from 'vite';
import { ROOT } from './lib-env.mjs';

const SHOTS = path.join(ROOT, 'docs/screenshots');
const RESULTS = path.join(ROOT, 'test-results');
const WORKERS = 4; // one software rasteriser per core is as fast as this gets

if (!existsSync(path.join(ROOT, 'dist/index.html'))) {
  console.error('[verify] dist/ is missing; run pnpm build first');
  process.exit(1);
}
await mkdir(SHOTS, { recursive: true });
await mkdir(RESULTS, { recursive: true });

const started = performance.now();
const server = await preview({ root: ROOT, preview: { port: 0, host: '127.0.0.1' }, logLevel: 'error' });
const { port } = server.httpServer.address();
const url = `http://127.0.0.1:${port}/`;
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });

const failures = [];
const metrics = {};
const check = (scene, label, ok, detail = '') => {
  if (!ok) failures.push(`${scene}: ${label}${detail === '' ? '' : ` (${typeof detail === 'string' ? detail : JSON.stringify(detail)})`}`);
};

/** Open the game in its own page, collect every error, and wait for the title screen. */
async function open(name, size, scale) {
  const context = await browser.newContext({ viewport: size, deviceScaleFactor: scale, acceptDownloads: true });
  const page = await context.newPage();
  page.on('console', (m) => m.type() === 'error' && failures.push(`${name}: console error: ${m.text().slice(0, 400)}`));
  page.on('pageerror', (e) => failures.push(`${name}: page error: ${(e.stack ?? e.message).slice(0, 600)}`));
  page.on('requestfailed', (r) => !r.url().startsWith('blob:') && failures.push(`${name}: request failed: ${r.url()}`));
  page.on('response', (r) => r.status() >= 400 && failures.push(`${name}: HTTP ${r.status()} ${r.url()}`));
  await page.goto(url);
  await page.waitForFunction(() => window.__PERSONA_SLASH__ || document.querySelector('[role=alert]'), null, { timeout: 60_000 });
  const alert = await page.evaluate(() => document.querySelector('[role=alert]')?.textContent);
  if (alert) throw new Error(`game reported: ${alert}`);
  return { page, close: () => context.close() };
}

/** Mean colour and contrast of a PNG, decoded by the browser so no image library is needed. */
const pixelStats = (page, png) =>
  page.evaluate(async (b64) => {
    const bmp = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob());
    const c = new OffscreenCanvas(96, 54);
    const g = c.getContext('2d');
    g.drawImage(bmp, 0, 0, 96, 54);
    const d = g.getImageData(0, 0, 96, 54).data;
    const n = d.length / 4;
    const mean = [0, 0, 0];
    let l = 0;
    let l2 = 0;
    for (let i = 0; i < d.length; i += 4) {
      for (let k = 0; k < 3; k++) mean[k] += d[i + k] / n;
      const y = 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
      l += y / n;
      l2 += (y * y) / n;
    }
    return { r: Math.round(mean[0]), g: Math.round(mean[1]), b: Math.round(mean[2]), contrast: Math.round(Math.sqrt(l2 - l * l)) };
  }, png.toString('base64'));

/** A frozen, hand-stepped scene: identical on every machine regardless of frame rate. */
const capture = (file, setup, verify) => ({
  name: file,
  async run() {
    const { page, close } = await open(file, { width: 960, height: 540 }, 2);
    const state = await page.evaluate(async (js) => {
      const P = window.__PERSONA_SLASH__;
      P.freeze(true);
      new Function('P', js)(P);
      P.render();
      await document.fonts.ready;
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      return P.snapshot();
    }, setup);
    await page.waitForTimeout(350); // let HUD entrance transitions settle
    const png = await page.screenshot({ path: path.join(SHOTS, `${file}.png`) });
    const px = await pixelStats(page, png);
    check(file, 'image has contrast', px.contrast > 18, px);
    verify(state, px);
    metrics[file] = { drawCalls: state.perf.drawCalls, triangles: state.perf.triangles, meanRgb: [px.r, px.g, px.b] };
    await close();
  },
});

/** Shift in, let the palette wave finish, step out of the Sentinel's bash and catch the first swing landing. */
const maskScene = (mask, swing) =>
  `P.startAct(1, true); P.setInvincible(true); P.teleport(-3.4, -1.6); P.advance(1); ${mask ? `P.switchMask(${mask});` : ''} P.advance(0.62); P.teleport(-1.9, -1.4, 0.6); P.press('attack'); P.advance(${swing});`;

const scenes = [
  capture('mask-jade', maskScene(0, 0.18), (s, px) => {
    check('mask-jade', 'Jade is active', s.persona.maskKey === 'jade', s.persona);
    check('mask-jade', 'palette is green/parchment', px.g > px.b && px.g >= px.r - 12, px);
  }),
  capture('mask-katana', maskScene(1, 0.16), (s, px) => {
    check('mask-katana', 'Katana is active', s.persona.maskKey === 'katana' && s.persona.uMaskBlend > 0.9, s.persona);
    check('mask-katana', 'palette is midnight blue', px.b > px.r && px.b > px.g, px);
  }),
  capture('mask-crimson', maskScene(2, 0.36), (s, px) => {
    check('mask-crimson', 'Crimson is active', s.persona.maskKey === 'crimson' && s.persona.uMaskBlend > 0.9, s.persona);
    check('mask-crimson', 'palette is crimson', px.r > px.g * 1.5 && px.r > px.b * 1.5, px);
  }),
  capture(
    'guard-break',
    "P.jumpBossPhase(1); P.setInvincible(true); P.switchMask(2); P.advance(1.6); P.teleport(-0.6, -1.5); P.advance(0.6); P.breakGuard(); P.advance(0.1); P.press('attack'); P.advance(0.48);",
    (s) => {
      const boss = s.enemies.find((e) => e.kind === 'guardian');
      check('guard-break', 'Guardian is GUARD_BROKEN', boss?.state === 'GUARD_BROKEN', boss);
    },
  ),
  capture('burst-cutin', 'P.startAct(0, true); P.advance(1); P.triggerBurst(); P.advance(0.6);', (s) => {
    check('burst-cutin', 'burst is playing', s.player.state === 'BURST', s.player);
    check('burst-cutin', 'Resonance was spent', s.persona.resonance === 0, s.persona);
  }),
  {
    // Real browser events against a hand-stepped clock, so slow software GL cannot skip a short state.
    name: 'input',
    async run() {
      const { page, close } = await open('input', { width: 480, height: 270 }, 1);
      /** Fresh act intro (no enemies yet) in the given mask. */
      const reset = (mask = 0) =>
        page.evaluate((m) => {
          const P = window.__PERSONA_SLASH__;
          P.freeze(true);
          P.startAct(0);
          if (m) P.switchMask(m);
          P.advance(0.7);
          P.switchMask(m); // clears cooldowns; a no-op shift when already in this mask
          P.advance(0.05);
        }, mask);
      /** Step up to `seconds`, returning every distinct player/persona state on the way. */
      const step = (seconds) =>
        page.evaluate((limit) => {
          const P = window.__PERSONA_SLASH__;
          const seen = { states: [], attacks: [], masks: [], iframes: 0, start: P.snapshot().player };
          for (let t = 0; t < limit; t += 1 / 60) {
            P.advance(1 / 60);
            const { player, persona } = P.snapshot();
            if (!seen.states.includes(player.state)) seen.states.push(player.state);
            if (player.attack && !seen.attacks.includes(player.attack)) seen.attacks.push(player.attack);
            if (!seen.masks.includes(persona.mask)) seen.masks.push(persona.mask);
            seen.iframes = Math.max(seen.iframes, player.iframes);
          }
          const p = P.snapshot().player;
          return { ...seen, moved: Math.hypot(p.x - seen.start.x, p.z - seen.start.z) };
        }, seconds);
      const expectAfter = async (label, act, seconds, ok) => {
        await act();
        const r = await step(seconds);
        check('input', label, ok(r), r);
      };

      for (const key of ['KeyW', 'KeyA', 'KeyS', 'KeyD']) {
        await reset();
        await expectAfter(`${key} moves`, () => page.keyboard.down(key), 0.5, (r) => r.moved > 1);
        await page.keyboard.up(key);
      }
      for (const key of ['Space', 'ShiftLeft']) {
        await reset();
        await expectAfter(`${key} dodges with i-frames`, () => page.keyboard.press(key), 0.5, (r) => r.states.includes('DODGE') && r.iframes > 0 && r.moved > 1);
      }
      await reset();
      await expectAfter('J attacks', () => page.keyboard.press('KeyJ'), 0.2, (r) => r.states.includes('ATTACK'));
      await reset();
      await expectAfter('LMB attacks', () => page.mouse.click(240, 120), 0.2, (r) => r.states.includes('ATTACK'));
      for (const [label, down, up] of [
        ['RMB', () => page.mouse.down({ button: 'right' }), () => page.mouse.up({ button: 'right' })],
        ['L', () => page.keyboard.down('KeyL'), () => page.keyboard.up('KeyL')],
      ]) {
        await reset();
        await expectAfter(`${label} parries, then guards while held`, down, 0.8, (r) => r.states.includes('PARRY') && r.states.includes('GUARD'));
        await expectAfter(`${label} release drops guard`, up, 0.3, (r) => r.states.includes('FREE'));
      }
      for (const [key, from, to] of [['Digit2', 0, 1], ['Digit3', 0, 2], ['Digit1', 1, 0], ['KeyE', 0, 1], ['KeyQ', 0, 2]]) {
        await reset(from);
        await expectAfter(`${key} shifts mask ${from + 1} to ${to + 1} with a Shift-Attack`, () => page.keyboard.press(key), 0.2, (r) => r.masks.at(-1) === to && r.attacks.some((a) => a.endsWith('Shift')));
      }
      await reset();
      await expectAfter('K uses the mask skill', () => page.keyboard.press('KeyK'), 0.2, (r) => r.attacks.some((a) => a.endsWith('Skill')));
      await reset();
      await expectAfter('holding E uses the skill, not a shift', () => page.keyboard.down('KeyE'), 0.4, (r) => r.attacks.some((a) => a.endsWith('Skill')) && r.masks.at(-1) === 0);
      await page.keyboard.up('KeyE');
      await reset();
      await expectAfter('R does nothing below 100 Resonance', () => page.keyboard.press('KeyR'), 0.2, (r) => !r.states.includes('BURST'));
      await page.evaluate(() => window.__PERSONA_SLASH__.setResonance(100));
      await expectAfter('R bursts at 100 Resonance', () => page.keyboard.press('KeyR'), 0.2, (r) => r.states.includes('BURST'));
      await close();
    },
  },
  {
    // The unmodified RAF loop: menus, pause, perf overlay and HUD throttling in real time.
    name: 'live-loop',
    async run() {
      const { page, close } = await open('live-loop', { width: 480, height: 270 }, 1);
      const until = async (label, fn, arg) => {
        const ok = await page.waitForFunction(fn, arg, { timeout: 10_000 }).then(() => true, () => false);
        check('live-loop', label, ok);
      };
      const screen = (label, want) => until(label, (w) => window.__PERSONA_SLASH__.snapshot().screen === w, want);
      await page.click('text=Vào đấu trường');
      await screen('start button begins the game', 'playing');
      await until('time runs', () => window.__PERSONA_SLASH__.snapshot().time > 0.3);
      await page.keyboard.press('F3');
      await until('F3 shows the perf overlay', () => document.body.textContent.includes('Draw calls'));
      const fps = await page.evaluate(() => window.__PERSONA_SLASH__.snapshot().perf.fps);
      // Frozen frames skip drawing, so RAF runs at full speed here and the throttle is what is being measured.
      const r = await page.evaluate(async () => {
        const P = window.__PERSONA_SLASH__;
        P.freeze(true);
        let frames = 0;
        let on = true;
        requestAnimationFrame(function count() {
          frames++;
          if (on) requestAnimationFrame(count);
        });
        const pushes = P.snapshot().hudPushes;
        const t = performance.now();
        await new Promise((res) => setTimeout(res, 2000));
        on = false;
        const s = (performance.now() - t) / 1000;
        const out = { raf: frames / s, rate: (P.snapshot().hudPushes - pushes) / s };
        P.freeze(false);
        return out;
      });
      metrics.live = { viewport: '480x270', softwareGlFps: Number(fps.toFixed(1)), undrawnRafHz: Math.round(r.raf), hudPushesPerSecond: Number(r.rate.toFixed(1)) };
      check('live-loop', 'HUD pushes stay near 15 Hz', r.rate > 8 && r.rate < 18, r);
      await page.keyboard.press('KeyP');
      await screen('P pauses', 'paused');
      const frozen = await page.evaluate(async () => {
        const P = window.__PERSONA_SLASH__;
        const t = P.snapshot().time;
        await new Promise((res) => setTimeout(res, 400));
        return P.snapshot().time === t;
      });
      check('live-loop', 'pause stops time', frozen);
      await page.click('text=Tiếp tục');
      await screen('resume continues', 'playing');
      await close();
    },
  },
  {
    // The scripted player clears all three acts, then the real export button writes the telemetry report.
    name: 'playthrough',
    async run() {
      const { page, close } = await open('playthrough', { width: 480, height: 270 }, 1);
      const r = await page.evaluate(async () => {
        const P = window.__PERSONA_SLASH__;
        P.freeze(true);
        P.startAct(0);
        P.autopilot(true);
        const t0 = performance.now();
        let game = 0;
        const states = new Set();
        const phases = new Set();
        while (P.snapshot().screen === 'playing' && game < 240) {
          P.advance(0.25);
          game += 0.25;
          for (const e of P.snapshot().enemies) {
            states.add(e.state);
            if (e.kind === 'guardian') phases.add(e.phase);
          }
          if (game % 5 === 0) await new Promise((res) => setTimeout(res));
        }
        const cpuMs = (performance.now() - t0) / (game * 60);
        return { screen: P.snapshot().screen, game, cpuMs, states: [...states].sort(), phases: [...phases].sort() };
      });
      check('playthrough', 'autopilot reaches victory', r.screen === 'victory', r);
      check('playthrough', 'all six AI states occur', r.states.length === 6, r.states);
      check('playthrough', 'Guardian goes through 3 phases', r.phases.length === 3, r.phases);
      metrics.playthrough = { gameSeconds: r.game, cpuMsPerFrame: Number(r.cpuMs.toFixed(2)) };
      const [download] = await Promise.all([page.waitForEvent('download'), page.click('text=Tải telemetry')]);
      await download.saveAs(path.join(ROOT, 'docs/combat-telemetry.md'));
      await close();
    },
  },
  {
    // GPU object counts must return to the same numbers after enemy churn, and to zero after dispose.
    name: 'lifecycle',
    async run() {
      const { page, close } = await open('lifecycle', { width: 320, height: 180 }, 1);
      const r = await page.evaluate(() => {
        const P = window.__PERSONA_SLASH__;
        P.freeze(true);
        const counts = [];
        for (let i = 0; i < 4; i++) {
          for (const act of [1, 2, 0]) {
            P.startAct(act, true);
            for (const m of [1, 2, 0]) {
              P.switchMask(m);
              P.advance(0.5);
            }
            P.render();
          }
          const { geometries, textures, programs, tracked } = P.snapshot().perf;
          counts.push({ geometries, textures, programs, tracked });
        }
        return { counts, disposed: P.dispose() };
      });
      const [, first] = r.counts; // cycle 0 warms lazily created buffers
      check('lifecycle', 'GPU counts are stable across restarts', r.counts.slice(1).every((c) => JSON.stringify(c) === JSON.stringify(first)), r.counts);
      check('lifecycle', 'dispose() frees everything', Object.values(r.disposed).every((v) => v === 0), r.disposed);
      metrics.lifecycle = { steady: first, afterDispose: r.disposed };
      await close();
    },
  },
];

const only = process.argv.slice(2); // pnpm verify:visual input lifecycle
const queue = scenes.filter((s) => !only.length || only.includes(s.name));
await Promise.all(
  Array.from({ length: WORKERS }, async () => {
    for (let s; (s = queue.shift()); ) {
      const t = performance.now();
      await s.run().catch((e) => failures.push(`${s.name}: ${e.message.slice(0, 600)}`));
      console.log(`[verify] ${failures.some((f) => f.startsWith(`${s.name}: `)) ? 'FAIL' : 'pass'} ${s.name.padEnd(13)} ${((performance.now() - t) / 1000).toFixed(1)}s`);
    }
  }),
);
await browser.close();
await server.close();
await writeFile(path.join(RESULTS, 'verify-visual.json'), `${JSON.stringify({ failures, metrics }, null, 2)}\n`);
for (const [k, v] of Object.entries(metrics)) console.log(`[verify] ${k}: ${JSON.stringify(v)}`);
for (const f of failures) console.error(`[verify] FAIL ${f}`);
console.log(`[verify] ${failures.length ? `${failures.length} failure(s)` : 'all scenes passed with no console or page errors'} in ${((performance.now() - started) / 1000).toFixed(1)}s`);
process.exitCode = failures.length ? 1 : 0;
