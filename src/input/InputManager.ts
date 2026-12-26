import { PerspectiveCamera } from 'three';
import { CFG, Hand } from '../core/Config';
import { clampBatTarget } from '../physics/BatCollision';
import { MotionController } from './MotionController';
import { KeyController, MouseController } from './MouseController';
import { TouchController } from './TouchController';

export type ControlScheme = 'motion' | 'touch' | 'mouse';

const _p = { x: 0, y: 0 };

/**
 * Chooses between motion, touch-drag and mouse/keyboard and turns whichever is active into
 * one thing: where on the batting plane (metres) the player wants the sweet spot.
 * It never looks at the ball - there is no aim assist anywhere in the input path.
 */
export class InputManager {
  motion = new MotionController();
  mouse: MouseController;
  touch: TouchController;
  keys = new KeyController();
  scheme: ControlScheme = 'mouse';
  hand: Hand = 1;
  target = { x: CFG.bat.neutralX, y: CFG.bat.neutralY };
  touchSensitivity = 1;
  /** when set, an external driver (dev autopilot / tests) owns the bat */
  override: { x: number; y: number } | null = null;
  /** a swing has taken over the bat for this delivery */
  sweeping = false;
  private hist: { t: number; x: number; y: number }[] = [];

  constructor(el: HTMLElement) {
    this.mouse = new MouseController(el);
    this.touch = new TouchController(el);
    // a quick flick of the thumb is a stroke too: straight up is the straight drive,
    // angled left or right places it, and a faster flick hits harder
    let sx = 0, sy = 0, st = 0, sid = -1;
    el.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse') return;
      sid = e.pointerId; sx = e.clientX; sy = e.clientY; st = performance.now();
    });
    el.addEventListener('pointerup', (e) => {
      if (e.pointerId !== sid || this.scheme !== 'motion') return;
      sid = -1;
      const dx = e.clientX - sx, dy = sy - e.clientY, dt = performance.now() - st;
      const dist = Math.hypot(dx, dy);
      if (dist < 40 || dt > 600 || dy < Math.abs(dx) * 0.25) return;
      const dir = Math.abs(dx) < dy * 0.22 ? 0 : Math.max(-1, Math.min(1, (dx / (Math.abs(dx) + dy * 0.6)) * 1.25));
      const speed = dist / Math.max(16, dt); // px per ms
      this.motion.injectSwing(dir, Math.max(0.3, Math.min(1, (speed - 0.3) / 1.6)));
    });
    const coarse = window.matchMedia?.('(pointer: coarse)').matches;
    this.scheme = coarse ? 'touch' : 'mouse';
  }

  recenter() {
    this.target.x = CFG.bat.neutralX * this.hand;
    this.target.y = CFG.bat.neutralY;
  }

  update(dt: number, cam: PerspectiveCamera) {
    const b = CFG.bat;
    if (this.sweeping && !this.override) return;
    if (this.override) {
      this.target.x = this.override.x;
      this.target.y = this.override.y;
    } else if (this.scheme === 'motion' && this.motion.status === 'active' && this.motion.calibration.calibrated) {
      // while the phone is being swung its tilt is meaningless: hold the guard the
      // player had just before the swing started
      const now = performance.now();
      const h = this.hist;
      if (now - this.motion.swing.t < 300) {
        if (h.length) { this.target.x = h[0].x; this.target.y = h[0].y; }
      } else {
        this.target.x = b.neutralX * this.hand + this.motion.u * b.rangeX;
        this.target.y = b.neutralY + this.motion.v * b.rangeY;
        h.push({ t: now, x: this.target.x, y: this.target.y });
        while (h.length > 1 && now - h[0].t > 140) h.shift();
      }
    } else if (this.scheme === 'mouse' && this.mouse.active && !this.keys.used) {
      this.mouse.project(cam, _p);
      this.target.x = _p.x;
      this.target.y = _p.y;
    } else {
      // touch drag: full window height ~ the whole vertical range
      this.touch.take(_p);
      const k = (1.6 * this.touchSensitivity) / Math.max(320, window.innerHeight);
      this.target.x += _p.x * k;
      this.target.y -= _p.y * k;
    }
    this.keys.step(dt, this.target);
    // hand control back to the mouse as soon as it moves again
    if (this.mouse.moved) this.keys.used = false;
    this.mouse.moved = false;
    clampBatTarget(this.target.x, this.target.y, this.hand, this.target);
  }
}
