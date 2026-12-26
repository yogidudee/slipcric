import { PerspectiveCamera, Vector3 } from 'three';
import { CFG, Hand } from '../core/Config';
import { clamp, damp } from '../core/Rng';

export type CameraMode = 'first' | 'menu' | 'follow' | 'slips' | 'stumps' | 'umpire';

const DEG = Math.PI / 180;
const _look = new Vector3();
const _pos = new Vector3();

/**
 * One camera, several shots. The first-person view is rock steady (the phone moves the
 * bat, never the view) with only a trace of breathing. Cinematic shots blend in over a
 * fraction of a second instead of cutting, and always keep the ball in frame.
 */
const _try = new Vector3();
const _side = new Vector3();
/** [sideways m, up m] offsets tried in order when a camera is obstructed */
const CANDIDATES: [number, number][] = [[0, 0], [0, 1.8], [2.5, 0.9], [-2.5, 0.9], [4.5, 1.8], [-4.5, 1.8], [0, 4.5], [7, 3], [-7, 3]];

export class CameraManager {
  camera = new PerspectiveCamera(CFG.camera.fov, 16 / 9, 0.05, 1500);
  mode: CameraMode = 'menu';
  hand: Hand = 1;
  /** world eye position of the batsman (first person) */
  eye = new Vector3();
  private fromPos = new Vector3();
  private fromLook = new Vector3();
  private curLook = new Vector3(0, 1, -10);
  private blend = 1;
  private blendDur = CFG.camera.transition;
  private fov = CFG.camera.fov;
  private fovTarget = CFG.camera.fov;
  private time = 0;
  private followK = 0.4;
  private anchor = new Vector3();
  private focus = new Vector3();
  private smoothBall = new Vector3();
  aspect = 16 / 9;

  /** players the broadcast cameras must not sit behind (their ground positions) */
  blockers: { position: Vector3 }[] = [];
  private avoid = new Vector3();
  private avoidGoal = new Vector3();

  /** is the line of sight from `pos` to `look` clear of players, and is nobody filling the frame? */
  private clear(pos: Vector3, look: Vector3) {
    const dx = look.x - pos.x, dy = look.y - pos.y, dz = look.z - pos.z;
    const len = Math.hypot(dx, dy, dz) || 1;
    for (const b of this.blockers) {
      const p = b.position;
      // whoever has the ball is the subject, not an obstruction
      if (Math.hypot(p.x - look.x, p.z - look.z) < 1.3) continue;
      const t = clamp(((p.x - pos.x) * dx + (p.z - pos.z) * dz) / (dx * dx + dz * dz || 1), 0, Math.min(1, 14 / len));
      const along = t * len;
      const h = Math.hypot(pos.x + dx * t - p.x, pos.z + dz * t - p.z);
      const y = pos.y + dy * t;
      // close to the lens a body fills the picture, so keep a wider berth there
      const radius = along < 5 ? 1.5 : along < 9 ? 0.9 : 0.55;
      if (h < radius && y < 2.3) return false;
    }
    return true;
  }

  /** shift an obstructed broadcast camera up and/or sideways to the nearest clear spot */
  private unblock(pos: Vector3, look: Vector3, dt: number) {
    _try.copy(pos).add(this.avoidGoal);
    if (!this.clear(_try, look) || (this.avoidGoal.lengthSq() > 0 && this.clear(pos, look))) {
      _side.set(look.z - pos.z, 0, pos.x - look.x).normalize();
      this.avoidGoal.set(0, 0, 0);
      for (const [s, u] of CANDIDATES) {
        _try.copy(pos).addScaledVector(_side, s);
        _try.y += u;
        if (this.clear(_try, look)) {
          this.avoidGoal.copy(_side).multiplyScalar(s);
          this.avoidGoal.y = u;
          break;
        }
      }
    }
    this.avoid.lerp(this.avoidGoal, 1 - Math.exp(-3.5 * dt));
    pos.add(this.avoid);
  }

  constructor() {
    this.setHand(1);
    this.firstPerson(_pos, _look, 0);
    this.camera.position.copy(_pos);
    this.curLook.copy(_look);
  }

  setHand(hand: Hand) {
    this.hand = hand;
    const e = CFG.camera.eye;
    this.eye.set(e[0] * hand, e[1], e[2]);
  }

  resize(w: number, h: number) {
    this.aspect = w / h;
    this.camera.aspect = this.aspect;
    this.camera.updateProjectionMatrix();
  }

  /** base vertical fov, widened on narrow (portrait-ish) screens so the pitch still fits */
  private baseFov() {
    return this.aspect < 1.3 ? CFG.camera.fov + (1.3 - this.aspect) * 16 : CFG.camera.fov;
  }

  set(mode: CameraMode, opts: { duration?: number; anchor?: Vector3; focus?: Vector3; followK?: number; ball?: Vector3 } = {}) {
    if (mode === this.mode && !opts.anchor && !opts.focus) return;
    this.mode = mode;
    this.fromPos.copy(this.camera.position);
    this.fromLook.copy(this.curLook);
    this.blend = 0;
    this.blendDur = opts.duration ?? CFG.camera.transition;
    if (opts.anchor) this.anchor.copy(opts.anchor);
    if (opts.focus) this.focus.copy(opts.focus);
    if (opts.ball) this.smoothBall.copy(opts.ball);
    this.followK = opts.followK ?? 0.4;
    this.fovTarget = mode === 'first' || mode === 'menu' ? this.baseFov() : mode === 'follow' ? 46 : mode === 'slips' ? 44 : 36;
  }

  private firstPerson(pos: Vector3, look: Vector3, t: number) {
    // breathing: a few millimetres, slow
    const bx = Math.sin(t * 0.9) * 0.004;
    const by = Math.sin(t * 1.35) * 0.006;
    pos.set(this.eye.x + bx, this.eye.y + by, this.eye.z);
    const p = CFG.camera.pitchDeg * DEG;
    look.set(pos.x, pos.y + Math.sin(p) * 10, pos.z - Math.cos(p) * 10);
  }

  /** @param dt real (unscaled) seconds  @param ball current ball position */
  update(dt: number, ball: Vector3) {
    this.time += dt;
    const t = this.time;
    switch (this.mode) {
      case 'first':
        this.firstPerson(_pos, _look, t);
        break;
      case 'menu': {
        this.firstPerson(_pos, _look, t);
        _pos.x += Math.sin(t * 0.16) * 0.28;
        _pos.y += 0.16 + Math.sin(t * 0.11) * 0.05;
        _pos.z += 0.5;
        _look.y += 1.3;
        break;
      }
      case 'follow': {
        this.smoothBall.lerp(ball, 1 - Math.exp(-9 * dt));
        const b = this.smoothBall;
        const k = this.followK;
        const d = Math.hypot(b.x - this.anchor.x, b.z - this.anchor.z);
        _pos.set(this.anchor.x + (b.x - this.anchor.x) * k, this.anchor.y + d * 0.045 * (1 - k) + b.y * 0.12, this.anchor.z + (b.z - this.anchor.z) * k);
        _pos.y = Math.max(_pos.y, 1.2);
        _look.copy(b);
        break;
      }
      case 'slips': {
        // behind and to the leg side of the keeper, looking across the cordon
        _pos.copy(this.anchor);
        this.smoothBall.lerp(ball, 1 - Math.exp(-14 * dt));
        _look.copy(this.focus).lerp(this.smoothBall, 0.45);
        break;
      }
      case 'stumps':
      case 'umpire':
        _pos.copy(this.anchor);
        _look.copy(this.focus);
        break;
    }

    if (this.mode === 'follow' || this.mode === 'slips') this.unblock(_pos, _look, dt);
    else this.avoid.set(0, 0, 0), this.avoidGoal.set(0, 0, 0);

    if (this.blend < 1) {
      this.blend = Math.min(1, this.blend + dt / Math.max(0.01, this.blendDur));
      const e = this.blend * this.blend * (3 - 2 * this.blend);
      this.camera.position.lerpVectors(this.fromPos, _pos, e);
      this.curLook.lerpVectors(this.fromLook, _look, e);
    } else {
      this.camera.position.copy(_pos);
      this.curLook.copy(_look);
    }
    if (this.mode === 'first' || this.mode === 'menu') this.fovTarget = this.baseFov();
    this.fov = damp(this.fov, this.fovTarget, 6, dt);
    if (Math.abs(this.camera.fov - this.fov) > 0.01) {
      this.camera.fov = clamp(this.fov, 20, 90);
      this.camera.updateProjectionMatrix();
    }
    this.camera.lookAt(this.curLook);
    if (this.shake > 0.0005) {
      const s = this.shake;
      this.camera.position.x += Math.sin(t * 91) * s;
      this.camera.position.y += Math.sin(t * 127 + 1.3) * s;
      this.camera.rotateZ(Math.sin(t * 73) * s * 0.5);
      this.shake *= Math.exp(-dt * 9);
    }
  }

  /** screen shake (metres of camera jolt), decays by itself */
  shake = 0;
  addShake(a: number) {
    this.shake = Math.max(this.shake, a);
  }
}
