import { CFG } from '../core/Config';
import { OneEuro, OrientationCalibration, Tilt, Vec3, deviceToScreen, gravityFromAccel, gravityFromEuler, tiltToCommand } from './OrientationCalibration';

export type MotionStatus = 'unknown' | 'unsupported' | 'needs-permission' | 'denied' | 'waiting' | 'active';

export interface MotionSettings {
  sensitivity: number;
  deadZone: number;
  invertY: boolean;
  rangeX: number;
  rangeY: number;
  flipSwing?: boolean;
}

export function screenAngle(): number {
  const so = (screen as any).orientation;
  let a = so && typeof so.angle === 'number' ? so.angle : typeof (window as any).orientation === 'number' ? (window as any).orientation : 0;
  a = ((a % 360) + 360) % 360;
  return a;
}

/**
 * Real device-orientation control. Gravity in the screen frame -> tilt relative to the
 * calibrated neutral pose -> dead zone -> One-Euro filter -> normalised bat command.
 */
export class MotionController {
  status: MotionStatus = 'unknown';
  calibration = new OrientationCalibration();
  settings: MotionSettings = { sensitivity: CFG.motion.sensitivity, deadZone: CFG.motion.deadZoneDeg, invertY: false, rangeX: CFG.motion.rangeXDeg, rangeY: CFG.motion.rangeYDeg };
  /** raw Euler angles as delivered (debug panel) */
  raw = { alpha: 0, beta: 0, gamma: 0 };
  /** relative tilt in degrees after calibration (debug panel) */
  tilt: Tilt = { roll: 0, pitch: 0 };
  u = 0;
  v = 0;
  eventCount = 0;
  private gDev: Vec3 = { x: 0, y: 0, z: -1 };
  private gScr: Vec3 = { x: 0, y: 0, z: -1 };
  private fRoll = new OneEuro();
  private fPitch = new OneEuro();
  private lastT = 0;
  private listening = false;
  private usingOrientation = false;
  private cmd = { u: 0, v: 0 };
  private isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

  constructor() {
    this.status = this.detect();
    try {
      const a = JSON.parse(localStorage.getItem('sweetspot.swingAxis3') || 'null');
      if (Array.isArray(a) && a.length === 3 && a.every((v) => typeof v === 'number' && isFinite(v))) {
        this.swingAxis = [a[0], a[1], a[2]];
        this.swingLearned = true;
      }
    } catch {
      /* keep the default */
    }
  }

  detect(): MotionStatus {
    const hasOri = typeof (window as any).DeviceOrientationEvent !== 'undefined';
    const hasMot = typeof (window as any).DeviceMotionEvent !== 'undefined';
    if (!hasOri && !hasMot) return 'unsupported';
    if (!window.isSecureContext) return 'unsupported';
    const DOE = (window as any).DeviceOrientationEvent;
    if (DOE && typeof DOE.requestPermission === 'function') return 'needs-permission';
    return 'waiting';
  }

  /** must be called from a user gesture (tap) - iOS only grants permission that way */
  async enable(): Promise<MotionStatus> {
    if (this.status === 'unsupported') return this.status;
    try {
      const DOE = (window as any).DeviceOrientationEvent;
      const DME = (window as any).DeviceMotionEvent;
      if (DOE && typeof DOE.requestPermission === 'function') {
        const r = await DOE.requestPermission();
        if (r !== 'granted') {
          this.status = 'denied';
          return this.status;
        }
        if (DME && typeof DME.requestPermission === 'function') {
          try {
            await DME.requestPermission();
          } catch {
            /* orientation alone is enough */
          }
        }
      }
    } catch {
      this.status = 'denied';
      return this.status;
    }
    this.listen();
    this.status = this.eventCount > 0 ? 'active' : 'waiting';
    // desktop browsers expose the API but never fire it: give sensors a moment to prove themselves
    await new Promise((r) => setTimeout(r, 700));
    if (this.eventCount === 0) this.status = 'unsupported';
    else this.status = 'active';
    return this.status;
  }

  private listen() {
    if (this.listening) return;
    this.listening = true;
    window.addEventListener('deviceorientation', this.onOrientation, true);
    window.addEventListener('devicemotion', this.onMotion, true);
  }

  private onOrientation = (e: DeviceOrientationEvent) => {
    if (e.beta == null || e.gamma == null) return;
    this.usingOrientation = true;
    this.raw.alpha = e.alpha ?? 0;
    this.raw.beta = e.beta;
    this.raw.gamma = e.gamma;
    gravityFromEuler(e.beta, e.gamma, this.gDev);
    this.sample(e.timeStamp || performance.now());
  };

  private onMotion = (e: DeviceMotionEvent) => {
    this.trackSwing(e);
    // fallback source: only used on devices that deliver motion but no orientation events
    if (this.usingOrientation) return;
    const a = e.accelerationIncludingGravity;
    if (!a || a.x == null || a.y == null || a.z == null) return;
    gravityFromAccel(a.x, a.y, a.z, this.gDev);
    if (this.isIOS) {
      // iOS reports the opposite sign convention to Android
      this.gDev.x = -this.gDev.x;
      this.gDev.y = -this.gDev.y;
      this.gDev.z = -this.gDev.z;
    }
    this.sample(e.timeStamp || performance.now());
  };

  /** most recent swing of the phone (dir: -1 left .. +1 right in screen space) */
  swing = { t: -1e9, dir: 0, power: 0, scoop: false };
  private swUp = 0;
  hasGyro = false;
  private swLat = 0;
  private swFwd = 0;
  private swPeak = 0;
  private swLast = 0;

  /** gyroscope: a fast rotation of the phone is a swing of the bat */
  private trackSwing(e: DeviceMotionEvent) {
    const r = e.rotationRate;
    if (!r || r.alpha == null || r.beta == null || r.gamma == null) return;
    this.hasGyro = true;
    // browsers report rotationRate as alpha = about x, beta = about y, gamma = about z
    // (device axes: x right, y to the top of the phone, z out of the screen)
    this.feedRotation(r.alpha, r.beta, r.gamma, performance.now());
  }

  /**
   * "Right minus left" in (yaw, roll, pitch), learned from the player's own two sample
   * swings during calibration. Nothing about sensor sign conventions is assumed.
   */
  swingAxis: [number, number, number] = [0.7071, 0.7071, 0];
  swingLearned = false;
  private learning: ((v: [number, number, number]) => void) | null = null;
  private learnSum = [0, 0, 0];
  private learnQuiet = 0;

  /** capture one swing; onDone receives its speed-weighted rotation (yaw, roll, pitch) */
  learnSwing(onDone: (v: [number, number, number]) => void) {
    this.learning = onDone;
    this.learnSum[0] = this.learnSum[1] = this.learnSum[2] = 0;
    this.learnQuiet = 0;
  }
  cancelLearn() {
    this.learning = null;
  }
  /** @returns false when the two swings were too alike to tell apart */
  setSwingSamples(right: [number, number, number], left: [number, number, number]): boolean {
    const d = [right[0] - left[0], right[1] - left[1], right[2] - left[2]];
    const n = Math.hypot(d[0], d[1], d[2]);
    const nr = Math.hypot(right[0], right[1], right[2]);
    const nl = Math.hypot(left[0], left[1], left[2]);
    if (n < 0.6 * Math.max(nr, nl)) return false;
    this.swingAxis = [d[0] / n, d[1] / n, d[2] / n];
    this.swingLearned = true;
    try { localStorage.setItem('sweetspot.swingAxis3', JSON.stringify(this.swingAxis)); } catch { /* private mode */ }
    return true;
  }
  /** how the game reads the most recent swing */
  describeSwing(): string {
    const w = this.swing;
    if (w.scoop) return 'SCOOP';
    return w.dir > 0.3 ? 'RIGHT' : w.dir < -0.3 ? 'LEFT' : 'STRAIGHT';
  }

  /**
   * Treat the phone as the bat whichever way it is held: the gyro reading is re-expressed
   * about real-world axes using gravity - turning about the vertical (yaw), rolling about
   * the horizontal line towards the player (roll) and tipping forward/back (pitch).
   */
  private feedRotation(rx: number, ry: number, rz: number, now: number) {
    const g = this.gDev;
    const gn = Math.hypot(g.x, g.y, g.z) || 1;
    const ux = -g.x / gn, uy = -g.y / gn, uz = -g.z / gn; // up, in device axes
    // "towards the player": the screen normal flattened to the horizontal; if the phone
    // is lying flat use its bottom edge instead
    let bx = 0, by = 0, bz = 1;
    let d = bx * ux + by * uy + bz * uz;
    bx -= ux * d; by -= uy * d; bz -= uz * d;
    let bn = Math.hypot(bx, by, bz);
    if (bn < 0.35) {
      bx = 0; by = -1; bz = 0;
      d = by * uy;
      bx -= ux * d; by -= uy * d; bz -= uz * d;
      bn = Math.hypot(bx, by, bz) || 1;
    }
    bx /= bn; by /= bn; bz /= bn;
    // right = up x back
    const qx = uy * bz - uz * by, qy = uz * bx - ux * bz, qz = ux * by - uy * bx;
    const yaw = rx * ux + ry * uy + rz * uz;
    const roll = rx * bx + ry * by + rz * bz;
    const pitch = rx * qx + ry * qy + rz * qz;

    const M = CFG.motion;
    const speed = Math.hypot(yaw, roll, pitch);
    const dt = this.swLast ? Math.min(0.05, (now - this.swLast) / 1000) : 1 / 60;
    this.swLast = now;

    if (this.learning) {
      if (speed > M.swingStartDps) {
        // weighted by speed so the stroke itself outweighs the take-back before it
        this.learnSum[0] += yaw * speed * dt;
        this.learnSum[1] += roll * speed * dt;
        this.learnSum[2] += pitch * speed * dt;
        this.learnQuiet = 0;
      } else if (Math.hypot(this.learnSum[0], this.learnSum[1], this.learnSum[2]) > 2500) {
        this.learnQuiet += dt;
        if (this.learnQuiet > 0.25) {
          const done = this.learning;
          this.learning = null;
          done([this.learnSum[0], this.learnSum[1], this.learnSum[2]]);
        }
      }
      return;
    }

    const ax = this.swingAxis;
    const lat = (yaw * ax[0] + roll * ax[1] + pitch * ax[2]) * (this.settings.flipSwing ? -1 : 1);
    if (speed < M.swingStartDps) {
      if (now - this.swing.t > 250) this.swLat = this.swFwd = this.swPeak = this.swUp = 0;
      return;
    }
    // recent, fast movement dominates: the take-back fades, the stroke decides
    const k = Math.exp(-dt / 0.11);
    this.swLat = this.swLat * k + lat * speed * dt;
    this.swFwd = this.swFwd * k + Math.abs(pitch) * speed * dt;
    this.swUp = this.swUp * k + pitch * speed * dt;
    this.swPeak = Math.max(this.swPeak, speed);
    this.swing.t = now;
    this.swing.dir = Math.max(-1, Math.min(1, (this.swLat / (Math.abs(this.swLat) + this.swFwd * 0.6 + 1e-3)) * 1.25));
    this.swing.power = Math.max(0, Math.min(1, (this.swPeak - M.swingStartDps) / (M.swingFullDps - M.swingStartDps)));
    // + pitch = the bottom of the phone pushed up and away (top tipping back at the player)
    this.swing.scoop = this.swUp > Math.abs(this.swLat) * 1.1 && this.swUp > this.swFwd * 0.6;
  }

  /** developer hook: a synthetic swing */
  injectSwing(dir: number, power: number) {
    this.hasGyro = true;
    this.swing.t = performance.now();
    this.swing.dir = dir;
    this.swing.power = power;
    this.swing.scoop = false;
  }

  private sample(now: number) {
    this.eventCount++;
    if (this.status === 'waiting') this.status = 'active';
    deviceToScreen(this.gDev, screenAngle(), this.gScr);
    if (this.calibration.collecting) {
      this.calibration.addSample(this.gScr);
      this.fRoll.reset();
      this.fPitch.reset();
      return;
    }
    if (!this.calibration.calibrated) return;
    const dt = this.lastT ? Math.min(0.1, Math.max(0.001, (now - this.lastT) / 1000)) : 1 / 60;
    this.lastT = now;
    this.calibration.relative(this.gScr, this.tilt);
    this.tilt.roll = this.fRoll.filter(this.tilt.roll, dt);
    this.tilt.pitch = this.fPitch.filter(this.tilt.pitch, dt);
    tiltToCommand(this.tilt, this.settings, this.cmd);
    this.u = this.cmd.u;
    this.v = this.cmd.v;
  }

  /** capture the neutral pose from the next burst of samples */
  calibrate(onDone?: () => void) {
    this.calibration.begin(CFG.motion.calibrationSamples, onDone);
  }

  /** developer hook: inject a synthetic orientation (used by the automated browser test) */
  inject(beta: number, gamma: number) {
    this.onOrientation({ alpha: 0, beta, gamma, timeStamp: performance.now() } as any);
  }
}
