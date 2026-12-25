/**
 * Touch fallback: drag anywhere and the bat moves by the same amount (relative, so the
 * thumb never has to cover the ball). Used when motion is denied or unavailable.
 */
export class TouchController {
  dx = 0;
  dy = 0;
  active = false;
  private id = -1;
  private lx = 0;
  private ly = 0;
  constructor(el: HTMLElement) {
    el.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse' || this.id !== -1) return;
      this.id = e.pointerId;
      this.lx = e.clientX;
      this.ly = e.clientY;
    });
    el.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this.id) return;
      this.active = true;
      this.dx += e.clientX - this.lx;
      this.dy += e.clientY - this.ly;
      this.lx = e.clientX;
      this.ly = e.clientY;
    });
    const end = (e: PointerEvent) => {
      if (e.pointerId === this.id) this.id = -1;
    };
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
  }
  /** consume accumulated drag in pixels */
  take(out: { x: number; y: number }) {
    out.x = this.dx;
    out.y = this.dy;
    this.dx = this.dy = 0;
  }
}
