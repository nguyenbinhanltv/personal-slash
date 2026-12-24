import {
  Bone, BufferAttribute, BufferGeometry, Color, Matrix4, Mesh, Quaternion, Skeleton, Vector3,
  type InterleavedBufferAttribute, type MeshStandardMaterial, type Object3D,
} from 'three';

/**
 * Bakes a glTF node hierarchy into one skinned geometry. Each node becomes a joint, material colour
 * becomes vertex colour, and the Blender-authored extras drive the rest:
 *   material: { tint, emit, gloss } -> `aFx` attribute
 *   node:     { skin: [[joint, bindHeight], ...] } -> smooth weights blended by bind-space height
 * A whole character is then one draw call (plus one for its outline) however many parts it has.
 */
export interface JointDef {
  name: string;
  parent: number;
  position: Vector3;
  quaternion: Quaternion;
  /** Joint origin in bind (root) space. */
  bind: Vector3;
  extras: Record<string, unknown>;
}

export interface RigTemplate {
  name: string;
  geometry: BufferGeometry;
  joints: JointDef[];
  inverses: Matrix4[];
}

export interface RigInstance {
  root: Bone;
  bones: Bone[];
  byName: Map<string, Bone>;
  skeleton: Skeleton;
}

const nodeName = (o: Object3D): string | null => (typeof o.userData.name === 'string' ? o.userData.name : null);

interface Source {
  mesh: Mesh;
  joint: number;
  skin: [joint: number, height: number][] | null;
}

function appendGeometry(sources: Source[], toLocal: Matrix4, skinned: boolean): BufferGeometry {
  let vCount = 0;
  let iCount = 0;
  for (const { mesh } of sources) {
    vCount += mesh.geometry.getAttribute('position').count;
    iCount += mesh.geometry.index ? mesh.geometry.index.count : mesh.geometry.getAttribute('position').count;
  }
  const position = new Float32Array(vCount * 3);
  const normal = new Float32Array(vCount * 3);
  const color = new Float32Array(vCount * 3);
  const fx = new Float32Array(vCount * 3);
  const index = new Uint32Array(iCount);
  const skinIndex = skinned ? new Uint8Array(vCount * 4) : null;
  const skinWeight = skinned ? new Float32Array(vCount * 4) : null;
  const m = new Matrix4();
  const v = new Vector3();
  const white = new Color(1, 1, 1);
  let vo = 0;
  let io = 0;
  for (const { mesh, joint, skin } of sources) {
    const g = mesh.geometry;
    const pos = g.getAttribute('position') as BufferAttribute | InterleavedBufferAttribute;
    const nrm = g.getAttribute('normal') as BufferAttribute | InterleavedBufferAttribute;
    const mat = mesh.material as MeshStandardMaterial;
    const c = mat.color ?? white;
    const { tint = 0, emit = 0, gloss = 0 } = mat.userData as Record<string, number>;
    m.multiplyMatrices(toLocal, mesh.matrixWorld);
    for (let i = 0; i < pos.count; i++) {
      const o = (vo + i) * 3;
      v.fromBufferAttribute(pos, i).applyMatrix4(m).toArray(position, o);
      const height = v.y;
      v.fromBufferAttribute(nrm, i).transformDirection(m).toArray(normal, o);
      c.toArray(color, o);
      fx[o] = tint;
      fx[o + 1] = emit;
      fx[o + 2] = gloss;
      if (skinIndex && skinWeight) {
        const w = (vo + i) * 4;
        if (skin && skin.length > 1) {
          // Heights run monotonically along the chain; find the segment and smoothstep across it.
          const down = skin[0]![1] > skin[skin.length - 1]![1];
          let k = 0;
          while (k < skin.length - 2 && (down ? height < skin[k + 1]![1] : height > skin[k + 1]![1])) k++;
          const [ja, ha] = skin[k]!;
          const [jb, hb] = skin[k + 1]!;
          let t = Math.min(1, Math.max(0, (height - ha) / (hb - ha)));
          t = t * t * (3 - 2 * t);
          skinIndex[w] = ja;
          skinIndex[w + 1] = jb;
          skinWeight[w] = 1 - t;
          skinWeight[w + 1] = t;
        } else {
          skinIndex[w] = joint;
          skinWeight[w] = 1;
        }
      }
    }
    if (g.index) for (let i = 0; i < g.index.count; i++) index[io + i] = g.index.getX(i) + vo;
    else for (let i = 0; i < pos.count; i++) index[io + i] = vo + i;
    io += g.index ? g.index.count : pos.count;
    vo += pos.count;
  }
  const out = new BufferGeometry();
  out.setAttribute('position', new BufferAttribute(position, 3));
  out.setAttribute('normal', new BufferAttribute(normal, 3));
  out.setAttribute('color', new BufferAttribute(color, 3));
  out.setAttribute('aFx', new BufferAttribute(fx, 3));
  if (skinIndex && skinWeight) {
    out.setAttribute('skinIndex', new BufferAttribute(skinIndex, 4));
    out.setAttribute('skinWeight', new BufferAttribute(skinWeight, 4));
  }
  out.setIndex(new BufferAttribute(index, 1));
  out.computeBoundingSphere();
  return out;
}

/** Averaged normals by position, so inverted-hull outlines don't split at hard edges. */
export function addSmoothNormals(g: BufferGeometry): void {
  const pos = g.getAttribute('position') as BufferAttribute;
  const nrm = g.getAttribute('normal') as BufferAttribute;
  const sums = new Map<string, Vector3>();
  const keys: string[] = [];
  const v = new Vector3();
  for (let i = 0; i < pos.count; i++) {
    const key = `${Math.round(pos.getX(i) * 2000)},${Math.round(pos.getY(i) * 2000)},${Math.round(pos.getZ(i) * 2000)}`;
    keys.push(key);
    v.fromBufferAttribute(nrm, i);
    const s = sums.get(key);
    if (s) s.add(v);
    else sums.set(key, v.clone());
  }
  const out = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    v.copy(sums.get(keys[i]!)!);
    if (v.lengthSq() < 1e-8) v.fromBufferAttribute(nrm, i);
    v.normalize().toArray(out, i * 3);
  }
  g.setAttribute('aSmooth', new BufferAttribute(out, 3));
}

function meshesOf(node: Object3D): Mesh[] {
  const out: Mesh[] = [];
  if ((node as Mesh).isMesh) out.push(node as Mesh);
  // GLTFLoader splits multi-material meshes into unnamed child primitives.
  for (const c of node.children) if ((c as Mesh).isMesh && nodeName(c) === null) out.push(c as Mesh);
  return out;
}

export function bakeRig(root: Object3D): RigTemplate {
  root.updateMatrixWorld(true);
  const toLocal = new Matrix4().copy(root.matrixWorld).invert();
  const joints: JointDef[] = [];
  const nodes: Object3D[] = [];
  const visit = (o: Object3D, parent: number): void => {
    const name = nodeName(o);
    let self = parent;
    if (name !== null) {
      self = joints.length;
      const bind = new Vector3().setFromMatrixPosition(o.matrixWorld).applyMatrix4(toLocal);
      joints.push({
        name, parent, bind,
        position: self === 0 ? new Vector3() : o.position.clone(),
        quaternion: self === 0 ? new Quaternion() : o.quaternion.clone(),
        extras: o.userData,
      });
      nodes.push(o);
    }
    for (const c of o.children) visit(c, self);
  };
  visit(root, -1);
  const indexOf = new Map(joints.map((j, i) => [j.name, i]));
  const sources: Source[] = nodes.flatMap((node, joint) => {
    const raw = node.userData.skin as string | undefined;
    const skin = raw
      ? (JSON.parse(raw) as [string, number][]).map(([n, h]): [number, number] => {
          const j = indexOf.get(n);
          if (j === undefined) throw new Error(`${node.userData.name}: unknown skin joint ${n}`);
          return [j, h];
        })
      : null;
    return meshesOf(node).map((mesh) => ({ mesh, joint, skin }));
  });
  const geometry = appendGeometry(sources, toLocal, true);
  addSmoothNormals(geometry);
  const inverses = nodes.map((n) => new Matrix4().multiplyMatrices(toLocal, n.matrixWorld).invert());
  return { name: joints[0]!.name, geometry, joints, inverses };
}

export function instantiateRig(t: RigTemplate): RigInstance {
  const bones = t.joints.map((j) => {
    const b = new Bone();
    b.name = j.name;
    b.position.copy(j.position);
    b.quaternion.copy(j.quaternion);
    return b;
  });
  t.joints.forEach((j, i) => {
    if (j.parent >= 0) bones[j.parent]!.add(bones[i]!);
  });
  return {
    root: bones[0]!,
    bones,
    byName: new Map(bones.map((b) => [b.name, b])),
    skeleton: new Skeleton(bones, t.inverses.map((m) => m.clone())),
  };
}

/** Bake a subtree into one static geometry, in the space of `origin` (defaults to the root itself). */
export function bakeStatic(root: Object3D, origin: Object3D = root, outline = false): BufferGeometry {
  root.updateMatrixWorld(true);
  origin.updateMatrixWorld(true);
  const sources: Source[] = [];
  root.traverse((o) => {
    if ((o as Mesh).isMesh) sources.push({ mesh: o as Mesh, joint: 0, skin: null });
  });
  const g = appendGeometry(sources, new Matrix4().copy(origin.matrixWorld).invert(), false);
  if (outline) addSmoothNormals(g);
  return g;
}
