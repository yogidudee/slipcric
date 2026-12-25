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
    const ang = screenAngle();
    // lateral = rotation about the screen's up axis plus roll in the screen plane
    // browsers report rotationRate as alpha = about x, beta = about y, gamma = about z
    // (device axes: x right, y to the top of the phone, z out of the screen)
    const rx = r.alpha;
    const ry = r.beta;
    const rz = r.gamma;
    let lat: number;
    let fwd: number;
    // swinging the arms from right to left carries the phone anticlockwise seen from above
    // (+y) and tips its top to the left (+z); so "towards the right" is the negative of both
    if (ang === 90) { lat = -(rx + rz); fwd = ry; }
    else if (ang === 270 || ang === -90) { lat = -(-rx + rz); fwd = -ry; }
    else { lat = -(ry + rz); fwd = rx; }
    // measured on an iPhone: the result above came out mirrored
    lat = -lat;
    this.feedSwing(lat, fwd, performance.now());
  }

  private feedSwing(lat: number, fwd: number, now: number) {
    const M = CFG.motion;
    const speed = Math.hypot(lat, fwd);
    const dt = this.swLast ? Math.min(0.05, (now - this.swLast) / 1000) : 1 / 60;
    this.swLast = now;
    if (speed < M.swingStartDps) {
      if (now - this.swing.t > 250) this.swLat = this.swFwd = this.swPeak = this.swUp = 0;
      return;
    }
    this.swLat += lat * dt;
    this.swFwd += Math.abs(fwd) * dt;
    // + = the bottom of the phone being pushed up and away (top tipping back at the player)
    this.swUp += fwd * dt;
    this.swing.scoop = this.swUp > 6 && this.swUp > Math.abs(this.swLat) * 1.1;
    this.swPeak = Math.max(this.swPeak, speed);
    this.swing.t = now;
    this.swing.dir = Math.max(-1, Math.min(1, (this.swLat / (Math.abs(this.swLat) + this.swFwd * 0.6 + 1e-3)) * 1.25)) * (this.settings.flipSwing ? -1 : 1);
    this.swing.power = Math.max(0, Math.min(1, (this.swPeak - M.swingStartDps) / (M.swingFullDps - M.swingStartDps)));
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
