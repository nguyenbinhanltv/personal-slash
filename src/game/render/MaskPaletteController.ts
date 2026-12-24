import { Color, FogExp2, Vector3, type DirectionalLight, type HemisphereLight, type IUniform } from 'three';
import { clamp, lerp, smooth } from '../combat/math';
import type { MaskId } from '../combat/types';

/** Colour script for one mask. Every field is blended on shift; nothing downstream picks its own colours. */
interface Palette {
  accent: string;
  skyTop: string;
  skyHorizon: string;
  skyBottom: string;
  disc: string;
  fog: string;
  key: string;
  rim: string;
  hemiSky: string;
  hemiGround: string;
  floorBase: string;
  floorTint: string;
  outline: string;
  grade: string;
  fogDensity: number;
  keyIntensity: number;
  rimIntensity: number;
  hemiIntensity: number;
  reflectivity: number;
  bloom: number;
  stars: number;
  eclipse: number;
}

export const PALETTES: readonly [Palette, Palette, Palette] = [
  { // I — Jade / Parchment: ink-wash morning
    accent: '#22d69a', skyTop: '#2c7a68', skyHorizon: '#f2dfae', skyBottom: '#5e8f78', disc: '#fff6da', fog: '#c3cfa4',
    key: '#fff0cc', rim: '#8dffd6', hemiSky: '#cfeadb', hemiGround: '#7c8a68', floorBase: '#4a6d60', floorTint: '#d6f5e2', outline: '#0b231d', grade: '#fffaf0',
    fogDensity: 0.0125, keyIntensity: 2.55, rimIntensity: 0.7, hemiIntensity: 1.2, reflectivity: 0.42, bloom: 0.55, stars: 0, eclipse: 0,
  },
  { // II — Midnight / Silver: cold moonlight
    accent: '#7fa8ff', skyTop: '#040818', skyHorizon: '#3d56a6', skyBottom: '#0b1230', disc: '#e8f0ff', fog: '#1c2a5c',
    key: '#d5e2ff', rim: '#c4d8ff', hemiSky: '#6c86d6', hemiGround: '#1d2550', floorBase: '#161f42', floorTint: '#a9bfff', outline: '#02040d', grade: '#eef3ff',
    fogDensity: 0.0155, keyIntensity: 2.7, rimIntensity: 1.1, hemiIntensity: 1.45, reflectivity: 0.6, bloom: 0.6, stars: 1, eclipse: 0,
  },
  { // III — Crimson / Obsidian: eclipse
    accent: '#ff2a3c', skyTop: '#120309', skyHorizon: '#8f1d1c', skyBottom: '#2a070c', disc: '#ff7a4a', fog: '#4a0d14',
    key: '#ffd2b4', rim: '#ff7d5c', hemiSky: '#b45a58', hemiGround: '#3a1218', floorBase: '#2a1115', floorTint: '#ff9484', outline: '#0a0103', grade: '#fff1ea',
    fogDensity: 0.0165, keyIntensity: 2.9, rimIntensity: 1.15, hemiIntensity: 1.35, reflectivity: 0.5, bloom: 0.55, stars: 0.25, eclipse: 1,
  },
];

type ColorKey = { [K in keyof Palette]: Palette[K] extends string ? K : never }[keyof Palette];
type NumberKey = { [K in keyof Palette]: Palette[K] extends number ? K : never }[keyof Palette];
const COLOR_KEYS = Object.keys(PALETTES[0]).filter((k) => typeof PALETTES[0][k as keyof Palette] === 'string') as ColorKey[];
const NUMBER_KEYS = Object.keys(PALETTES[0]).filter((k) => typeof PALETTES[0][k as keyof Palette] === 'number') as NumberKey[];

interface Live {
  colors: Record<ColorKey, Color>;
  numbers: Record<NumberKey, number>;
}

const toLive = (p: Palette): Live => ({
  colors: Object.fromEntries(COLOR_KEYS.map((k) => [k, new Color(p[k])])) as Live['colors'],
  numbers: Object.fromEntries(NUMBER_KEYS.map((k) => [k, p[k]])) as Live['numbers'],
});

const BLEND_SECONDS = 0.85;

/**
 * Blends the whole scene between mask palettes. `uMaskBlend` runs 0 -> 1 on every shift; surface shaders
 * turn it into a colour wave expanding from the player, while fog, lights, sky and grade cross-fade here.
 */
export class MaskPaletteController {
  readonly fog = new FogExp2(0xffffff, 0.015);
  /** Shared by reference with every material, so a blend costs no per-material work. */
  readonly uniforms = {
    uMaskBlend: { value: 1 },
    uAccentA: { value: new Color() },
    uAccentB: { value: new Color() },
    uWaveOrigin: { value: new Vector3() },
    uRimColor: { value: new Color() },
    uRimIntensity: { value: 1 },
    uOutlineColor: { value: new Color() },
    uSkyTop: { value: new Color() },
    uSkyHorizon: { value: new Color() },
    uSkyBottom: { value: new Color() },
    uDisc: { value: new Color() },
    uStars: { value: 0 },
    uEclipse: { value: 0 },
    uFloorBase: { value: new Color() },
    uFloorTint: { value: new Color() },
    uReflectivity: { value: 0.5 },
    uTime: { value: 0 },
  } satisfies Record<string, IUniform>;
  mask: MaskId = 0;
  private readonly palettes = PALETTES.map(toLive) as [Live, Live, Live];
  private readonly from = toLive(PALETTES[0]);
  private readonly now = toLive(PALETTES[0]);
  private t = 1;

  constructor(
    private readonly key: DirectionalLight,
    private readonly back: DirectionalLight,
    private readonly hemi: HemisphereLight,
    private readonly grade: Color,
  ) {
    this.uniforms.uAccentA.value.copy(this.palettes[0].colors.accent);
    this.uniforms.uAccentB.value.copy(this.palettes[0].colors.accent);
    this.apply(1);
  }

  get accent(): Color {
    return this.palettes[this.mask].colors.accent;
  }

  get bloom(): number {
    return this.now.numbers.bloom;
  }

  accentOf(mask: MaskId): Color {
    return this.palettes[mask].colors.accent;
  }

  setMask(mask: MaskId, x: number, z: number, instant = false): void {
    // Start from whatever is on screen, so shifting mid-blend never pops.
    for (const k of COLOR_KEYS) this.from.colors[k].copy(this.now.colors[k]);
    for (const k of NUMBER_KEYS) this.from.numbers[k] = this.now.numbers[k];
    this.mask = mask;
    this.uniforms.uAccentA.value.copy(this.uniforms.uAccentB.value);
    this.uniforms.uAccentB.value.copy(this.palettes[mask].colors.accent);
    this.uniforms.uWaveOrigin.value.set(x, 0, z);
    this.t = instant ? 1 : 0;
    this.apply(smooth(this.t));
  }

  update(dt: number): void {
    this.uniforms.uTime.value += dt;
    if (this.t >= 1) return;
    this.t = clamp(this.t + dt / BLEND_SECONDS, 0, 1);
    this.apply(smooth(this.t));
  }

  private apply(k: number): void {
    const to = this.palettes[this.mask];
    const { colors: c, numbers: n } = this.now;
    for (const key of COLOR_KEYS) c[key].lerpColors(this.from.colors[key], to.colors[key], k);
    for (const key of NUMBER_KEYS) n[key] = lerp(this.from.numbers[key], to.numbers[key], k);
    const u = this.uniforms;
    u.uMaskBlend.value = this.t;
    u.uRimColor.value.copy(c.rim);
    u.uRimIntensity.value = n.rimIntensity;
    u.uOutlineColor.value.copy(c.outline);
    u.uSkyTop.value.copy(c.skyTop);
    u.uSkyHorizon.value.copy(c.skyHorizon);
    u.uSkyBottom.value.copy(c.skyBottom);
    u.uDisc.value.copy(c.disc);
    u.uStars.value = n.stars;
    u.uEclipse.value = n.eclipse;
    u.uFloorBase.value.copy(c.floorBase);
    u.uFloorTint.value.copy(c.floorTint);
    u.uReflectivity.value = n.reflectivity;
    this.fog.color.copy(c.fog);
    this.fog.density = n.fogDensity;
    this.key.color.copy(c.key);
    this.key.intensity = n.keyIntensity;
    this.back.color.copy(c.rim);
    this.back.intensity = n.rimIntensity * 0.9;
    this.hemi.color.copy(c.hemiSky);
    this.hemi.groundColor.copy(c.hemiGround);
    this.hemi.intensity = n.hemiIntensity;
    this.grade.copy(c.grade);
  }
}

export type PaletteUniforms = MaskPaletteController['uniforms'];
