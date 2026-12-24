import { Color, Group, Matrix4, Skeleton, SkinnedMesh, type Material, type ShaderMaterial } from 'three';
import type { DisposalRegistry } from '../engine/DisposalRegistry';
import { createGhostMaterial } from './celRimMaterial';

/** Skeleton whose matrices are a snapshot: the renderer's per-frame update() must not touch them. */
class FrozenSkeleton extends Skeleton {
  override update(): void {
    /* posed by capture() */
  }

  capture(source: Skeleton): void {
    this.boneMatrices!.set(source.boneMatrices!);
    if (this.boneTexture) this.boneTexture.needsUpdate = true;
  }
}

/** Dodge/shift ghosts: the live geometry drawn again with a frozen copy of its bone matrices. */
export class AfterimagePool {
  readonly group = new Group();
  private readonly ghosts: { mesh: SkinnedMesh; skeleton: FrozenSkeleton; life: number; span: number }[] = [];
  private cursor = 0;

  constructor(private readonly source: SkinnedMesh, registry: DisposalRegistry, size = 6) {
    const identity = new Matrix4();
    // Bone textures pad boneMatrices to a power-of-two size; allocate both now so the copies line up.
    if (!source.skeleton.boneTexture) source.skeleton.computeBoneTexture();
    for (let i = 0; i < size; i++) {
      const skeleton = registry.track(new FrozenSkeleton(source.skeleton.bones, source.skeleton.boneInverses));
      skeleton.computeBoneTexture();
      const mesh = new SkinnedMesh(source.geometry, createGhostMaterial(registry) as Material);
      // Bone matrices already carry world space, so the mesh itself stays at the origin.
      mesh.bindMode = 'detached';
      mesh.bind(skeleton, identity);
      mesh.frustumCulled = false;
      mesh.visible = false;
      mesh.renderOrder = 4;
      this.ghosts.push({ mesh, skeleton, life: 0, span: 1 });
      this.group.add(mesh);
    }
  }

  spawn(color: Color, span = 0.42): void {
    const g = this.ghosts[this.cursor]!;
    this.cursor = (this.cursor + 1) % this.ghosts.length;
    this.source.skeleton.update();
    g.skeleton.capture(this.source.skeleton);
    g.life = g.span = span;
    g.mesh.visible = true;
    ((g.mesh.material as ShaderMaterial).uniforms.uColor!.value as Color).copy(color);
  }

  update(dt: number): void {
    for (const g of this.ghosts) {
      if (g.life <= 0) continue;
      g.life -= dt;
      g.mesh.visible = g.life > 0;
      const k = Math.max(0, g.life / g.span);
      (g.mesh.material as ShaderMaterial).uniforms.uAlpha!.value = k * k;
    }
  }
}
