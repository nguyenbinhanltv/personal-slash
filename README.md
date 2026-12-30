# Persona-Slash: Đấu Trường Ký Ức

A playable 3D anime action RPG vertical slice: one arena, three masks, three acts, ending in a three-phase boss. Built with React, TypeScript (strict), Vite and Three.js. All models come from a headless Blender script.

![Night-Shade Katana](docs/screenshots/mask-katana.png)

## Run it

```bash
pnpm install
pnpm dev
```

The exported GLBs are committed, so Blender is only needed to change the models.

| Command | What it does |
| --- | --- |
| `pnpm env:check` | Report Node, pnpm, Blender, gltf-transform and Chromium. Only Node and pnpm are required. |
| `pnpm assets:build` | Export the GLBs and `public/assets/manifest.json` from `scripts/blender/build_assets.py` |
| `pnpm assets:check` | Check the GLBs against the manifest, required sockets and heights |
| `pnpm typecheck` / `pnpm test` / `pnpm build` | Strict TypeScript, combat tests, production build |
| `pnpm verify:visual [scene…]` | Drive the production build in headless WebGL. Needs `pnpm build` first. Fails on any console or page error. |

`pnpm assets:build` uses the `blender` CLI (or `BLENDER_BIN`). Without it, it falls back to a Python that can `import bpy`: `BPY_PYTHON`, `.blender-venv`, or `python3`.

## Controls

| Input | Action |
| --- | --- |
| `W` `A` `S` `D`, mouse | Move, look |
| `J` / left click | Combo |
| `Space` / `Shift` | Dodge with i-frames |
| Right click / `L` | Parry; hold to guard |
| `1` `2` `3`, `Q` / tap `E` | Mask-Shift; previous / next mask |
| `K` / hold `E` | Mask skill |
| `R` | Persona Burst at 100 Resonance |
| `Tab` / middle click | Cycle lock-on |
| `P` / `Esc`, `F3` / `` ` `` | Pause, performance overlay |

## How combat works

- **Mark → Katana → Greatsword.** The Jade skill marks an enemy, a Katana hit primes the mark, a Greatsword hit detonates it.
- **Resonance** fills from timely shifts and parries, and pays for the Burst.
- **Dissonance** builds when you stay in one mask too long. At 100 the mask fractures and your damage drops until you shift.
- **Parry windows** differ by mask: Jade 0.26 s, Katana 0.16 s, Crimson 0.20 s. Tighter windows pay more Resonance.

## Deploy

The game runs as one pod on k3s, in the namespace `indie-game-libraries`, at `personal-slash.alandev.io.vn`.

A push to `main` runs [`release.yml`](.github/workflows/release.yml). It checks the code, publishes `ghcr.io/nguyenbinhanltv/personal-slash:<commit>`, and writes the manifest rendered from `k8s/` to the branch `deploy`, which Argo CD follows. To go back, revert the last commit on `deploy`.

```bash
kubectl apply -f deploy/argocd-application.yaml     # register the app with Argo CD, once
bash scripts/check-http.sh http://localhost:8080    # check a running server: page, scripts, models
```

## Layout

| Path | Contents |
| --- | --- |
| `src/game/combat/` | The simulation: pure TypeScript, fixed 1/60 s step, seeded RNG. No Three.js or React. |
| `src/game/engine/` | Disposal registry, asset loading, fixed loop, input, post-processing |
| `src/game/render/` | Cel/rim shading, mask palettes, stage, characters, pooled VFX, cameras |
| `src/game/Game.ts` | Owns the renderer and RAF loop, and connects simulation to view |
| `src/ui/` | HUD and menus, fed by a snapshot store at about 15 Hz |
| `docs/` | Reference screenshots and a sample telemetry export |
| `k8s/`, `deploy/` | Kubernetes manifests, the Argo CD application, the nginx configuration |

## Debug API

`window.__PERSONA_SLASH__` is available in every build:

```js
const P = window.__PERSONA_SLASH__;
P.snapshot();          // full state
P.switchMask(2);       // 0 Jade, 1 Katana, 2 Crimson
P.triggerBurst();
P.jumpBossPhase(3);
P.toggleCamera();      // follow / orbit
P.autopilot(true);     // scripted player
P.freeze(true); P.advance(0.5); P.render(); // step by hand
```

## Licence

The source code is under the [Apache License 2.0](LICENSE). The models, pictures, sounds and texts of the game are not: all rights reserved. [NOTICE](NOTICE) has the terms of both.
