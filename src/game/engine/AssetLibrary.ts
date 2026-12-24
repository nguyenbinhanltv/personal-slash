import type { BufferGeometry, Object3D } from 'three';
import { Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { EnemyKind } from '../combat/types';
import { DisposalRegistry } from './DisposalRegistry';
import { bakeRig, bakeStatic, type RigTemplate } from './rigidSkin';

interface Manifest {
  blender: string;
  assets: Record<string, { file: string; bytes: number; sha256: string; triangles: number }>;
}

export interface PropTemplate {
  geometry: BufferGeometry;
  sockets: Record<string, Vector3>;
}

export interface AssetLibrary {
  protagonist: RigTemplate;
  masks: [PropTemplate, PropTemplate, PropTemplate];
  weapons: [PropTemplate, PropTemplate, PropTemplate];
  enemies: Record<EnemyKind, RigTemplate>;
  /** Raw stage graph; Stage.ts bakes it by role. Source buffers are freed after that. */
  stage: Object3D;
  releaseSources(): void;
}

const find = (root: Object3D, name: string): Object3D => {
  const o = root.getObjectByName(name);
  if (!o) throw new Error(`Asset node "${name}" is missing; run pnpm assets:build`);
  return o;
};

export async function loadAssets(registry: DisposalRegistry, onProgress: (p: number) => void): Promise<AssetLibrary> {
  const base = `${import.meta.env.BASE_URL}assets/`;
  const res = await fetch(`${base}manifest.json`);
  if (!res.ok) throw new Error(`assets/manifest.json: HTTP ${res.status}`);
  const manifest = (await res.json()) as Manifest;
  const loader = new GLTFLoader();
  const sources = registry.scope('gltf-sources');
  const total = Object.values(manifest.assets).reduce((n, a) => n + a.bytes, 0);
  const loaded = new Map<string, number>();
  const load = async (key: string): Promise<Object3D> => {
    const a = manifest.assets[key];
    if (!a) throw new Error(`"${key}" is not in assets/manifest.json`);
    const gltf = await loader.loadAsync(`${base}${a.file}?v=${a.sha256.slice(0, 10)}`, (e) => {
      loaded.set(key, Math.min(a.bytes, e.loaded));
      onProgress([...loaded.values()].reduce((x, y) => x + y, 0) / total);
    });
    return sources.trackObject(gltf.scene);
  };
  const [prot, gear, foes, stage] = await Promise.all([load('protagonist'), load('masks_and_weapons'), load('enemies_boss'), load('memory_stage')]);

  const rig = (scene: Object3D, name: string): RigTemplate => {
    const t = bakeRig(find(scene, name));
    registry.track(t.geometry);
    return t;
  };
  const prop = (name: string): PropTemplate => {
    const node = find(gear, name);
    const sockets: Record<string, Vector3> = {};
    for (const c of node.children) {
      if (c.userData.socket) sockets[c.name.slice(name.length + 1)] = c.position.clone();
    }
    return { geometry: registry.track(bakeStatic(node, node, true)), sockets };
  };
  return {
    protagonist: rig(prot, 'prot'),
    masks: [prop('mask_jade'), prop('mask_katana'), prop('mask_crimson')],
    weapons: [prop('weapon_fan'), prop('weapon_katana'), prop('weapon_greatsword')],
    enemies: { stalker: rig(foes, 'stalker'), sentinel: rig(foes, 'sentinel'), guardian: rig(foes, 'guardian') },
    stage: find(stage, 'stage'),
    releaseSources: () => sources.disposeAll(),
  };
}
