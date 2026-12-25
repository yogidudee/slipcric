import { CFG } from '../core/Config';
import { clamp } from '../core/Rng';

const DEG = Math.PI / 180;

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

/**
 * Direction of gravity expressed in the DEVICE frame (x right, y up the portrait screen,
 * z out of the screen), from W3C deviceorientation Euler angles (Z-X'-Y'' intrinsic).
 *
 * Gravity does not depend on alpha (compass heading), so heading drift - the main
 * source of gyro drift on phones - cannot leak into the bat. It is also continuous
 * through the gamma = +/-90 degree gimbal flip that happens when a phone is held upright
 * in landscape, which is exactly where naive beta/gamma mappings fall apart.
 */
export function gravityFromEuler(betaDeg: number, gammaDeg: number, out: Vec3): Vec3 {
  const b = betaDeg * DEG;
  const g = gammaDeg * DEG;
  out.x = Math.cos(b) * Math.sin(g);
  out.y = -Math.sin(b);
  out.z = -Math.cos(b) * Math.cos(g);
  return out;
}

/** accelerationIncludingGravity reports the reaction to gravity; flip it into a "down" vector */
export function gravityFromAccel(ax: number, ay: number, az: number, out: Vec3): Vec3 {
  const n = Math.hypot(ax, ay, az) || 1;
  out.x = -ax / n;
  out.y = -ay / n;
  out.z = -az / n;
  return out;
}

/**
 * Rotate a device-frame vector into the SCREEN frame (x right, y up as the user sees the
 * UI) for the current screen.orientation.angle (0, 90, 180, 270).
 */
export function deviceToScreen(v: Vec3, screenAngleDeg: number, out: Vec3): Vec3 {
  const a = screenAngleDeg * DEG;
  const c = Math.cos(a);
  const s = Math.sin(a);
  const x = v.x * c - v.y * s;
  const y = v.x * s + v.y * c;
  out.x = x;
  out.y = y;
  out.z = v.z;
  return out;
}

export interface Tilt {
  /** degrees; + = right edge of the screen lower (tilted right) */
  roll: number;
  /** degrees; + = top edge of the screen tipped away from the player (tilted forward) */
  pitch: number;
}

/** absolute tilt of the screen relative to gravity */
export function tiltFromGravity(g: Vec3, out: Tilt): Tilt {
  out.roll = Math.atan2(g.x, Math.hypot(g.y, g.z)) / DEG;
  out.pitch = Math.atan2(-g.z, -g.y) / DEG;
  return out;
}

export function wrapDeg(a: number): number {
  while (a > 180) a -= 360;
  while (a < -180) a += 360;
  return a;
}

/** Neutral pose capture: average a burst of gravity samples. */
export class OrientationCalibration {
  neutral: Tilt = { roll: 0, pitch: 45 };
  calibrated = false;
  private sum: Vec3 = { x: 0, y: 0, z: 0 };
  private n = 0;
  private target = 0;
  private onDone: (() => void) | null = null;

  get collecting() {
    return this.target > 0;
  }
  get progress() {
    return this.target > 0 ? this.n / this.target : this.calibrated ? 1 : 0;
  }

  begin(samples = CFG.motion.calibrationSamples, onDone?: () => void) {
    this.sum.x = this.sum.y = this.sum.z = 0;
    this.n = 0;
    this.target = samples;
    this.onDone = onDone ?? null;
  }

  /** feed a screen-frame gravity sample; returns true when calibration just completed */
  addSample(gScreen: Vec3): boolean {
    if (this.target <= 0) return false;
    this.sum.x += gScreen.x;
    this.sum.y += gScreen.y;
    this.sum.z += gScreen.z;
    this.n++;
    if (this.n < this.target) return false;
    const len = Math.hypot(this.sum.x, this.sum.y, this.sum.z) || 1;
    tiltFromGravity({ x: this.sum.x / len, y: this.sum.y / len, z: this.sum.z / len }, this.neutral);
    this.calibrated = true;
    this.target = 0;
    const cb = this.onDone;
    this.onDone = null;
    cb?.();
    return true;
  }

  /** tilt relative to the calibrated neutral pose */
  relative(gScreen: Vec3, out: Tilt): Tilt {
    tiltFromGravity(gScreen, out);
    out.roll = wrapDeg(out.roll - this.neutral.roll);
    out.pitch = wrapDeg(out.pitch - this.neutral.pitch);
    return out;
  }
}

/** soft dead zone: nothing inside, then continuous (no jump) outside */
export function applyDeadZone(v: number, dz: number): number {
  const a = Math.abs(v);
  if (a <= dz) return 0;
  return Math.sign(v) * (a - dz);
}

/**
 * Map a relative tilt to a normalised bat command in [-1, 1].
 * roll right -> bat right (+u). pitch forward -> bat lower (-v), unless inverted.
 */
export function tiltToCommand(
  t: Tilt,
  opts: { rangeX: number; rangeY: number; deadZone: number; sensitivity: number; invertY: boolean },
  out: { u: number; v: number },
) {
  const r = applyDeadZone(t.roll, opts.deadZone);
  const p = applyDeadZone(t.pitch, opts.deadZone);
  out.u = clamp((r / opts.rangeX) * opts.sensitivity, -1, 1) + 0;
  out.v = clamp(((opts.invertY ? p : -p) / opts.rangeY) * opts.sensitivity, -1, 1) + 0;
  return out;
}

/**
 * One-Euro filter: heavy smoothing when the hand is still (kills sensor jitter), almost
 * none when it moves quickly (keeps latency low for fast deliveries).
 */
export class OneEuro {
  private x = 0;
  private dx = 0;
  private init = false;
  constructor(public minCutoff = CFG.motion.minCutoff, public beta = CFG.motion.beta, public dCutoff = CFG.motion.dCutoff) {}
  private static alpha(cutoff: number, dt: number) {
    const tau = 1 / (2 * Math.PI * cutoff);
    return 1 / (1 + tau / dt);
  }
  reset() {
    this.init = false;
  }
  filter(v: number, dt: number): number {
    if (!this.init || dt <= 0) {
      this.init = true;
      this.x = v;
      this.dx = 0;
      return v;
    }
    const d = (v - this.x) / dt;
    this.dx += OneEuro.alpha(this.dCutoff, dt) * (d - this.dx);
    const cutoff = this.minCutoff + this.beta * Math.abs(this.dx);
    this.x += OneEuro.alpha(cutoff, dt) * (v - this.x);
    return this.x;
  }
}
