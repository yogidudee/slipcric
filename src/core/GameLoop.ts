/** requestAnimationFrame driver. Physics uses its own fixed step inside Game.frame. */
export class GameLoop {
  private last = 0;
  private running = false;
  constructor(private tick: (dt: number) => void) {}
  start() {
    if (this.running) return;
    this.running = true;
    this.last = performance.now();
    const loop = (now: number) => {
      if (!this.running) return;
      const dt = Math.min(0.1, Math.max(0, (now - this.last) / 1000));
      this.last = now;
      this.tick(dt);
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }
  stop() {
    this.running = false;
  }
}
