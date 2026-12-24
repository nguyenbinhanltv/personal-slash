import type { MaskId } from '../game/combat/types';

const PATHS: Record<MaskId, { shell: string; eyes: string }> = {
  0: { shell: 'M32 4 39 16 56 5 53 17 64 17 56 27 63 35 49 34 39 41 32 63 25 41 15 34 1 35 8 27 0 17 11 17 8 5 25 16Z', eyes: 'M14 23 29 30 18 31ZM50 23 35 30 46 31Z' },
  1: { shell: 'M8 2 24 18H40L56 2 58 34 46 50 32 62 18 50 6 34Z', eyes: 'M13 28 29 37 17 37ZM51 28 35 37 47 37Z' },
  2: { shell: 'M10 22 2 2 20 14H44L62 2 54 22 57 40 48 58 40 52 36 60 32 54 28 60 24 52 16 58 7 40Z', eyes: 'M14 27 29 34 17 36ZM50 27 35 34 47 36Z' },
};

export function MaskGlyph({ mask }: { mask: MaskId }) {
  const p = PATHS[mask];
  return (
    <svg className="glyph" viewBox="0 0 64 64" aria-hidden="true">
      <path className="shell" d={p.shell} />
      <path className="eyes" d={p.eyes} />
    </svg>
  );
}
