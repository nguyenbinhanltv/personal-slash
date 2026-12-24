// pnpm assets:build — export every GLB in its own headless Blender process, then merge the manifest.
import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { ROOT, findBlender } from './lib-env.mjs';

const ASSETS = ['protagonist', 'masks_and_weapons', 'enemies_boss', 'memory_stage'];
const OUT = path.join(ROOT, 'public/assets');
const SCRIPT = path.join(ROOT, 'scripts/blender/build_assets.py');

const blender = findBlender();
if (!blender) {
  console.error(
    [
      '[assets] Blender not found; the committed GLBs in public/assets are unchanged.',
      '  Install the CLI (apt install blender / brew install --cask blender) or set BLENDER_BIN,',
      '  or use the official wheel: python3 -m venv .blender-venv && .blender-venv/bin/pip install bpy',
    ].join('\n'),
  );
  process.exit(1);
}
console.log(`[assets] Blender ${blender.version} (${blender.kind})`);

// Build into a temp dir and swap in at the end, so a failed export never leaves half-written assets.
const tmp = await mkdtemp(path.join(os.tmpdir(), 'persona-assets-'));
const started = performance.now();
try {
  await mkdir(OUT, { recursive: true });
  const parts = await Promise.all(
    ASSETS.map(async (name) => {
      const reportFile = path.join(tmp, `${name}.json`);
      const args = blender.args(SCRIPT, ['--out', tmp, '--only', name, '--report', reportFile]);
      const log = [];
      const code = await new Promise((resolve, reject) => {
        const child = spawn(blender.cmd, args, { cwd: ROOT, env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' } });
        child.stdout.on('data', (d) => log.push(d));
        child.stderr.on('data', (d) => log.push(d));
        child.on('error', reject);
        child.on('close', resolve);
      });
      if (code !== 0 || !(await stat(reportFile).catch(() => null))) {
        throw new Error(`${name} failed (exit ${code})\n${Buffer.concat(log).toString().split('\n').slice(-40).join('\n')}`);
      }
      return JSON.parse(await readFile(reportFile, 'utf8'));
    }),
  );
  const manifest = { ...parts[0], assets: Object.assign({}, ...parts.map((p) => p.assets)) };
  for (const { file } of Object.values(manifest.assets)) {
    await writeFile(path.join(OUT, `${file}.tmp`), await readFile(path.join(tmp, file)));
    await rename(path.join(OUT, `${file}.tmp`), path.join(OUT, file));
  }
  await writeFile(path.join(OUT, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  for (const [name, a] of Object.entries(manifest.assets)) {
    console.log(`[assets] ${name.padEnd(18)} ${(a.bytes / 1024).toFixed(0).padStart(6)} KB ${String(a.triangles).padStart(7)} tris  ${Object.keys(a.roots).join(', ')}`);
  }
  console.log(`[assets] done in ${((performance.now() - started) / 1000).toFixed(1)}s`);
} catch (err) {
  console.error(`[assets] ${err.message}`);
  process.exitCode = 1;
} finally {
  await rm(tmp, { recursive: true, force: true });
}
