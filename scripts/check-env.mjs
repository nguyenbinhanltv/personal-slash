// pnpm env:check — report the toolchain. Only Node and pnpm are required; everything else degrades gracefully.
import { existsSync } from 'node:fs';
import { chromium } from 'playwright';
import { findBlender, probe } from './lib-env.mjs';

const blender = findBlender();
const browser = chromium.executablePath();
const rows = [
  ['node', process.versions.node, true, 'install Node 20.19 or newer'],
  ['pnpm', probe('pnpm', ['--version']), true, 'corepack enable'],
  ['blender', blender && `${blender.version} (${blender.kind})`, false, 'the committed GLBs still work; pnpm assets:build needs the CLI or the bpy wheel'],
  ['gltf-transform', probe('gltf-transform', ['--version']), false, 'optional; the pipeline does not depend on it'],
  ['chromium', existsSync(browser) ? browser : null, false, 'pnpm exec playwright install chromium; only pnpm verify:visual needs it'],
];
for (const [name, found, required, hint] of rows) {
  console.log(`[env] ${found ? 'ok     ' : required ? 'MISSING' : 'absent '} ${name.padEnd(15)} ${found || hint}`);
}
if (rows.some(([, found, required]) => required && !found)) process.exitCode = 1;
