import type { Material, Object3D } from 'three';

export interface Disposable {
  dispose(): void;
}

/**
 * Owns every GPU-backed object the game creates. Nothing is left to garbage collection: anything with
 * dispose() is tracked here, and scopes let short-lived owners (one enemy, one view) free early.
 */
export class DisposalRegistry {
  private readonly items = new Set<Disposable>();
  private readonly scopes = new Set<DisposalRegistry>();
  private closed = false;

  constructor(
    readonly label = 'root',
    private readonly parent?: DisposalRegistry,
  ) {}

  track<T extends Disposable>(item: T): T {
    if (this.closed) {
      // Late async arrival after teardown: free it now instead of leaking it.
      item.dispose();
      return item;
    }
    this.items.add(item);
    return item;
  }

  /** Track geometries, materials and material textures under a scene graph. */
  trackObject<T extends Object3D>(root: T): T {
    root.traverse((o) => {
      const mesh = o as Partial<{ geometry: Disposable; material: Material | Material[] }>;
      if (mesh.geometry) this.track(mesh.geometry);
      if (!mesh.material) return;
      for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
        this.track(m);
        for (const v of Object.values(m)) if (v && typeof v === 'object' && 'isTexture' in v) this.track(v as unknown as Disposable);
      }
    });
    return root;
  }

  scope(label: string): DisposalRegistry {
    const child = new DisposalRegistry(label, this);
    child.closed = this.closed;
    if (this.closed) return child;
    this.scopes.add(child);
    return child;
  }

  release(item: Disposable): void {
    if (this.items.delete(item)) item.dispose();
  }

  disposeAll(): void {
    if (this.closed) return;
    this.closed = true;
    for (const s of [...this.scopes]) s.disposeAll();
    for (const i of this.items) i.dispose();
    this.items.clear();
    this.parent?.scopes.delete(this);
  }

  get size(): number {
    let n = this.items.size;
    for (const s of this.scopes) n += s.size;
    return n;
  }
}
