import { Bone, Color, Group, Mesh, Object3D, SkinnedMesh, type BufferGeometry, type DataTexture, type MeshToonMaterial, type ShaderMaterial } from 'three';
import type { AssetLibrary, PropTemplate } from '../engine/AssetLibrary';
import type { DisposalRegistry } from '../engine/DisposalRegistry';
import { instantiateRig, type RigInstance, type RigTemplate } from '../engine/rigidSkin';
import { HumanoidAnimator } from './animation';
import { createCelInstance, createCelRimMaterial, createOutlineMaterial, type CelInstanceUniforms } from './celRimMaterial';
import type { PaletteUniforms } from './MaskPaletteController';
import { NO_REFLECT_LAYER } from './ReflectiveFloor';

export interface RenderContext {
  registry: DisposalRegistry;
  palette: PaletteUniforms;
  ramp: DataTexture;
}

/** One rigged character: skinned body + ink outline, two draw calls, sharing baked geometry. */
export class CharacterView {
  readonly group = new Group();
  readonly rig: RigInstance;
  readonly animator: HumanoidAnimator;
  readonly instance: CelInstanceUniforms = createCelInstance();
  readonly body: SkinnedMesh;
  readonly material: MeshToonMaterial;
  readonly outline: ShaderMaterial;
  protected readonly registry: DisposalRegistry;

  constructor(readonly template: RigTemplate, ctx: RenderContext, scale = 1) {
    this.registry = ctx.registry.scope(template.name);
    this.rig = instantiateRig(template);
    this.registry.track(this.rig.skeleton);
    this.material = createCelRimMaterial({ ...ctx, registry: this.registry, instance: this.instance });
    this.outline = createOutlineMaterial({ registry: this.registry, palette: ctx.palette, instance: this.instance });
    this.body = this.skinned(template.geometry, this.material);
    this.body.castShadow = true;
    this.body.receiveShadow = true;
    const ink = this.skinned(template.geometry, this.outline);
    ink.layers.set(NO_REFLECT_LAYER);
    this.group.add(this.rig.root, this.body, ink);
    this.animator = new HumanoidAnimator(template, this.rig.byName, this.rig.root, scale);
  }

  joint(name: string): Bone {
    const b = this.rig.byName.get(`${this.template.name}_${name}`);
    if (!b) throw new Error(`${this.template.name}: no joint ${name}`);
    return b;
  }

  dispose(): void {
    this.group.removeFromParent();
    this.registry.disposeAll();
  }

  private skinned(g: BufferGeometry, m: MeshToonMaterial | ShaderMaterial): SkinnedMesh {
    const mesh = new SkinnedMesh(g, m);
    mesh.bind(this.rig.skeleton, this.group.matrixWorld);
    mesh.frustumCulled = false;
    return mesh;
  }
}

/** Protagonist with hot-swappable masks and weapons on their Blender-authored sockets. */
export class PlayerView extends CharacterView {
  readonly weaponBase = new Object3D();
  readonly weaponTip = new Object3D();
  private readonly masks: Group[];
  private readonly weapons: Group[];
  private readonly library: AssetLibrary;
  private punch = 0;

  constructor(library: AssetLibrary, ctx: RenderContext) {
    super(library.protagonist, ctx);
    this.library = library;
    this.instance.uDissolveColor.value = new Color('#ffffff');
    const prop = (t: PropTemplate): Group => {
      const g = new Group();
      const mesh = new Mesh(t.geometry, this.material);
      mesh.castShadow = true;
      const ink = new Mesh(t.geometry, this.outline);
      ink.layers.set(NO_REFLECT_LAYER);
      g.add(mesh, ink);
      g.visible = false;
      return g;
    };
    this.masks = library.masks.map(prop);
    this.weapons = library.weapons.map(prop);
    const face = this.joint('socket_mask');
    const hand = this.joint('socket_weapon_R');
    face.add(...this.masks);
    hand.add(...this.weapons, this.weaponBase, this.weaponTip);
    this.equip(0);
  }

  equip(mask: number): void {
    this.masks.forEach((m, i) => (m.visible = i === mask));
    this.weapons.forEach((w, i) => (w.visible = i === mask));
    const { sockets } = this.library.weapons[mask]!;
    this.weaponBase.position.copy(sockets.base!);
    this.weaponTip.position.copy(sockets.tip!);
    this.punch = 1;
  }

  /** Weapon and mask overshoot in scale on swap, reading as a materialise. */
  updateEquip(dt: number): void {
    if (this.punch <= 0) return;
    this.punch = Math.max(0, this.punch - dt * 5);
    const s = 1 + this.punch * this.punch * 0.45;
    for (const w of this.weapons) w.scale.setScalar(s);
    for (const m of this.masks) m.scale.setScalar(1 + this.punch * 0.25);
  }
}
