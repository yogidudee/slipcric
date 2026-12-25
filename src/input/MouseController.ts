import { PerspectiveCamera, Vector3 } from 'three';
import { CFG } from '../core/Config';

const _v = new Vector3();

/** Desktop: the sweet spot follows the cursor exactly (ray from the camera onto the batting plane). */
export class MouseController {
  nx = 0;
  ny = -0.3;
  active = false;
  moved = false;
  constructor(el: HTMLElement) {
    el.addEventListener('pointermove', (e) => {
      if (e.pointerType !== 'mouse') return;
      this.active = true;
      this.moved = true;
      this.nx = (e.clientX / window.innerWidth) * 2 - 1;
      this.ny = -((e.clientY / window.innerHeight) * 2 - 1);
    });
  }
  project(cam: PerspectiveCamera, out: { x: number; y: number }) {
    _v.set(this.nx, this.ny, 0.5).unproject(cam).sub(cam.position);
    const t = (CFG.bat.planeZ - cam.position.z) / (_v.z || -1e-6);
    out.x = cam.position.x + _v.x * t;
    out.y = cam.position.y + _v.y * t;
  }
}

/** Arrow keys / WASD nudge the bat at a steady rate (hold Shift for fine control). */
export class KeyController {
  private keys = new Set<string>();
  used = false;
  constructor() {
    window.addEventListener('keydown', (e) => {
      this.keys.add(e.key.toLowerCase());
      if (['arrowleft', 'arrowright', 'arrowup', 'arrowdown', 'w', 'a', 's', 'd'].includes(e.key.toLowerCase())) this.used = true;
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.key.toLowerCase()));
    window.addEventListener('blur', () => this.keys.clear());
  }
  step(dt: number, pos: { x: number; y: number }) {
    const k = this.keys;
    const sp = (k.has('shift') ? 0.35 : 1.1) * dt;
    if (k.has('arrowleft') || k.has('a')) pos.x -= sp;
    if (k.has('arrowright') || k.has('d')) pos.x += sp;
    if (k.has('arrowup') || k.has('w')) pos.y += sp;
    if (k.has('arrowdown') || k.has('s')) pos.y -= sp;
  }
}
