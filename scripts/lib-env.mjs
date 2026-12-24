import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export function probe(cmd, args) {
  const r = spawnSync(cmd, args, { encoding: 'utf8', timeout: 60_000 });
  if (r.error || r.status !== 0) return null;
  return `${r.stdout ?? ''}${r.stderr ?? ''}`.trim();
}

/** Blender CLI first, then any Python that can `import bpy` (the official wheel is full Blender). */
export function findBlender() {
  const cli = process.env.BLENDER_BIN ?? 'blender';
  const version = probe(cli, ['--version'])?.match(/Blender (\d+\.\d+(?:\.\d+)?)/)?.[1];
  if (version) return { kind: 'cli', version, cmd: cli, args: (script, rest) => ['-b', '--factory-startup', '-P', script, '--', ...rest] };
  const venv = path.join(ROOT, '.blender-venv', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');
  for (const py of [process.env.BPY_PYTHON, existsSync(venv) ? venv : null, 'python3'].filter(Boolean)) {
    const v = probe(py, ['-c', 'import bpy; print("bpy", bpy.app.version_string)'])?.match(/bpy (\S+)/)?.[1];
    if (v) return { kind: 'bpy', version: v, cmd: py, args: (script, rest) => [script, ...rest] };
  }
  return null;
}
