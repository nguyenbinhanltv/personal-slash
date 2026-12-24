// pnpm assets:check — validate committed GLBs against the manifest and the node contract the game relies on.
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { ROOT } from './lib-env.mjs';

const DIR = path.join(ROOT, 'public/assets');
const telegraphs = (n) => ['core', 'melee', 'ground'].map((t) => `${n}_telegraph_${t}`);
/** root node -> required sockets and allowed height range in metres */
const CONTRACT = {
  protagonist: { prot: { sockets: ['prot_socket_mask', 'prot_socket_weapon_R', 'prot_socket_trail_back'], height: [1.7, 1.85] } },
  masks_and_weapons: {
    mask_jade: {}, mask_katana: {}, mask_crimson: {},
    weapon_fan: { sockets: ['weapon_fan_base', 'weapon_fan_tip'] },
    weapon_katana: { sockets: ['weapon_katana_base', 'weapon_katana_tip'] },
    weapon_greatsword: { sockets: ['weapon_greatsword_base', 'weapon_greatsword_tip'] },
  },
  enemies_boss: {
    stalker: { sockets: telegraphs('stalker'), height: [1.7, 2.3] },
    sentinel: { sockets: telegraphs('sentinel'), height: [2.4, 3.2] },
    guardian: { sockets: telegraphs('guardian'), height: [4, 5.5] },
  },
  memory_stage: { stage: { sockets: ['stage_spawn_player', 'stage_spawn_boss'], roles: ['reflector', 'static', 'trim', 'clock'] } },
};

const errors = [];
const manifest = JSON.parse(await readFile(path.join(DIR, 'manifest.json'), 'utf8'));
for (const [name, roots] of Object.entries(CONTRACT)) {
  const entry = manifest.assets[name];
  if (!entry) {
    errors.push(`${name}: not in manifest`);
    continue;
  }
  const buf = await readFile(path.join(DIR, entry.file));
  if (buf.length !== entry.bytes) errors.push(`${name}: ${buf.length} bytes, manifest says ${entry.bytes}`);
  if (createHash('sha256').update(buf).digest('hex') !== entry.sha256) errors.push(`${name}: sha256 differs from manifest`);
  if (buf.readUInt32LE(0) !== 0x46546c67 || buf.readUInt32LE(4) !== 2) errors.push(`${name}: not a glTF 2.0 binary`);
  const gltf = JSON.parse(buf.subarray(20, 20 + buf.readUInt32LE(12)).toString('utf8'));
  const nodes = new Map(gltf.nodes.map((n) => [n.name, n]));
  const roles = new Set(gltf.nodes.map((n) => n.extras?.role).filter(Boolean));
  for (const [root, want] of Object.entries(roots)) {
    if (!nodes.has(root)) errors.push(`${name}: node ${root} missing`);
    for (const s of want.sockets ?? []) if (!nodes.has(s)) errors.push(`${name}: socket ${s} missing`);
    for (const r of want.roles ?? []) if (!roles.has(r)) errors.push(`${name}: role ${r} missing (have ${[...roles].join(', ')})`);
    const h = entry.roots[root]?.bounds.max[1];
    if (want.height && !(h >= want.height[0] && h <= want.height[1])) errors.push(`${name}: ${root} is ${h} m tall, expected ${want.height.join('–')}`);
  }
}
if (errors.length) {
  for (const e of errors) console.error(`[assets:check] ${e}`);
  process.exitCode = 1;
} else {
  console.log(`[assets:check] ok: ${Object.keys(CONTRACT).length} files match the manifest and node contract`);
}
