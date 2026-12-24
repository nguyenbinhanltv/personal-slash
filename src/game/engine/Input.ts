import type { Action, Vec2 } from '../combat/types';

export interface InputSink {
  press(action: Action): void;
  setBlock(held: boolean): void;
  lock(): void;
  togglePerf(): void;
  togglePause(): void;
}

const HOLD_FOR_SKILL = 0.2; // seconds; E tap = next mask, E hold = skill

/** Keyboard + mouse. Key state lives here; actions are pushed to the sink the moment they happen. */
export class Input {
  readonly look = { dx: 0, dy: 0, idle: 99 };
  enabled = false;
  private readonly held = new Set<string>();
  private readonly abort = new AbortController();
  private eDown = 0;
  private eUsed = false;

  constructor(
    private readonly surface: HTMLElement,
    private readonly sink: InputSink,
  ) {
    const opts = { signal: this.abort.signal };
    window.addEventListener('keydown', this.onKeyDown, opts);
    window.addEventListener('keyup', this.onKeyUp, opts);
    window.addEventListener('blur', this.releaseAll, opts);
    surface.addEventListener('mousedown', this.onMouseDown, opts);
    window.addEventListener('mouseup', this.onMouseUp, opts);
    window.addEventListener('mousemove', this.onMouseMove, opts);
    surface.addEventListener('contextmenu', (e) => e.preventDefault(), opts);
  }

  dispose(): void {
    this.abort.abort();
    if (document.pointerLockElement === this.surface) document.exitPointerLock();
  }

  /** Movement intent on the ground plane, relative to the camera yaw. */
  move(cameraYaw: number, out: Vec2): void {
    const h = this.held;
    const x = (h.has('KeyA') || h.has('ArrowLeft') ? 1 : 0) - (h.has('KeyD') || h.has('ArrowRight') ? 1 : 0);
    const f = (h.has('KeyW') || h.has('ArrowUp') ? 1 : 0) - (h.has('KeyS') || h.has('ArrowDown') ? 1 : 0);
    const n = x !== 0 && f !== 0 ? Math.SQRT1_2 : 1;
    const s = Math.sin(cameraYaw);
    const c = Math.cos(cameraYaw);
    out.x = (s * f + c * x) * n;
    out.z = (c * f - s * x) * n;
  }

  update(dt: number): void {
    this.look.idle += dt;
    if (this.enabled && this.held.has('KeyE') && !this.eUsed) {
      this.eDown += dt;
      if (this.eDown >= HOLD_FOR_SKILL) {
        this.eUsed = true;
        this.sink.press('skill');
      }
    }
  }

  private readonly releaseAll = (): void => {
    this.held.clear();
    this.sink.setBlock(false);
  };

  private readonly onKeyDown = (e: KeyboardEvent): void => {
    if (e.code === 'Backquote' || e.code === 'F3') {
      e.preventDefault();
      if (!e.repeat) this.sink.togglePerf();
      return;
    }
    if (e.code === 'Escape' || e.code === 'KeyP') {
      if (!e.repeat) this.sink.togglePause();
      return;
    }
    if (!this.enabled || e.ctrlKey || e.metaKey || e.altKey) return;
    if (['Space', 'Tab', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
    if (e.repeat) return;
    this.held.add(e.code);
    switch (e.code) {
      case 'KeyJ': return this.sink.press('attack');
      case 'Space':
      case 'ShiftLeft':
      case 'ShiftRight': return this.sink.press('dodge');
      case 'KeyK': return this.sink.press('skill');
      case 'KeyL':
        this.sink.setBlock(true);
        return this.sink.press('parry');
      case 'KeyR': return this.sink.press('burst');
      case 'Digit1': return this.sink.press('shift0');
      case 'Digit2': return this.sink.press('shift1');
      case 'Digit3': return this.sink.press('shift2');
      case 'KeyQ': return this.sink.press('shiftPrev');
      case 'KeyE':
        this.eDown = 0;
        this.eUsed = false;
        return;
      case 'Tab': return this.sink.lock();
      default: return;
    }
  };

  private readonly onKeyUp = (e: KeyboardEvent): void => {
    const was = this.held.delete(e.code);
    if (e.code === 'KeyL') this.sink.setBlock(false);
    if (e.code === 'KeyE' && was && !this.eUsed && this.enabled) this.sink.press('shiftNext');
  };

  private readonly onMouseDown = (e: MouseEvent): void => {
    if (!this.enabled) return;
    if (document.pointerLockElement !== this.surface) {
      // Rejected in some embeds; mouse look simply stays off there.
      void Promise.resolve(this.surface.requestPointerLock()).catch(() => undefined);
    }
    if (e.button === 0) this.sink.press('attack');
    if (e.button === 1) this.sink.lock();
    if (e.button === 2) {
      this.sink.setBlock(true);
      this.sink.press('parry');
    }
  };

  private readonly onMouseUp = (e: MouseEvent): void => {
    if (e.button === 2) this.sink.setBlock(false);
  };

  private readonly onMouseMove = (e: MouseEvent): void => {
    if (!this.enabled || document.pointerLockElement !== this.surface) return;
    this.look.dx += e.movementX;
    this.look.dy += e.movementY;
    this.look.idle = 0;
  };
}
