/** Fixed-step accumulator with hit-stop (full freeze in real time) and slow motion. */
export class FixedLoop {
  hitStop = 0;
  private accumulator = 0;
  private slowScale = 1;
  private slowTime = 0;

  constructor(
    readonly step: number,
    private readonly tick: (dt: number) => void,
  ) {}

  freeze(ms: number): void {
    this.hitStop = Math.max(this.hitStop, ms / 1000);
  }

  slow(scale: number, duration: number): void {
    this.slowScale = this.slowTime > 0 ? Math.min(this.slowScale, scale) : scale;
    this.slowTime = Math.max(this.slowTime, duration);
  }

  reset(): void {
    this.hitStop = 0;
    this.slowTime = 0;
    this.accumulator = 0;
  }

  /** Advance by real seconds. Returns the simulated seconds that elapsed. */
  advance(realDt: number): number {
    const stopped = Math.min(this.hitStop, realDt);
    this.hitStop -= stopped;
    let dt = realDt - stopped;
    if (this.slowTime > 0) {
      this.slowTime -= dt;
      // Ease back to full speed over the tail so slow-mo doesn't snap.
      const k = Math.min(1, Math.max(0, this.slowTime) / 0.15);
      dt *= 1 + (this.slowScale - 1) * k;
    }
    this.accumulator += dt;
    let ran = 0;
    // A freeze raised by this frame's hit takes effect immediately, holding the remainder.
    while (this.accumulator >= this.step && this.hitStop <= 0) {
      this.accumulator -= this.step;
      this.tick(this.step);
      ran += this.step;
    }
    return ran;
  }

  /** Interpolation factor between the previous and current fixed state. */
  get alpha(): number {
    return Math.min(1, this.accumulator / this.step);
  }
}
