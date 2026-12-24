import { Vector3 } from 'three';
import type { ShiftCutinCamera } from './shiftCutinCamera';

interface Item {
  el: HTMLSpanElement;
  pos: Vector3;
  life: number;
  dx: number;
}

const LIFE = 0.75;

/** Fixed pool of DOM labels moved with transforms; never touches React. */
export class DamageNumbers {
  private readonly layer = document.createElement('div');
  private readonly items: Item[] = [];
  private cursor = 0;

  constructor(host: HTMLElement, size = 20) {
    this.layer.className = 'damage-layer';
    this.layer.setAttribute('aria-hidden', 'true');
    for (let i = 0; i < size; i++) {
      const el = document.createElement('span');
      this.layer.append(el);
      this.items.push({ el, pos: new Vector3(), life: 0, dx: 0 });
    }
    host.append(this.layer);
  }

  spawn(x: number, y: number, z: number, amount: number, tone: 'normal' | 'crit' | 'detonation' | 'hurt'): void {
    const it = this.items[this.cursor]!;
    this.cursor = (this.cursor + 1) % this.items.length;
    it.pos.set(x, y, z);
    it.life = LIFE;
    it.dx = (Math.random() - 0.5) * 90;
    it.el.textContent = String(Math.round(amount));
    it.el.className = tone;
  }

  update(dt: number, camera: ShiftCutinCamera, w: number, h: number): void {
    for (const it of this.items) {
      if (it.life <= 0) continue;
      it.life -= dt;
      const p = it.life > 0 ? camera.project(it.pos) : null;
      if (!p) {
        it.el.style.opacity = '0';
        continue;
      }
      const t = 1 - it.life / LIFE;
      const pop = t < 0.12 ? 1.7 - t * 5.8 : 1;
      it.el.style.opacity = String(Math.min(1, it.life * 5));
      it.el.style.transform = `translate(${(p.x * w + it.dx * (0.4 + t)).toFixed(1)}px, ${(p.y * h - 46 * t).toFixed(1)}px) translate(-50%, -50%) skewX(-12deg) scale(${pop.toFixed(2)})`;
    }
  }

  dispose(): void {
    this.layer.remove();
  }
}
