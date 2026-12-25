import { CFG } from '../core/Config';
import { OneEuro, OrientationCalibration, Tilt, Vec3, deviceToScreen, gravityFromAccel, gravityFromEuler, tiltToCommand } from './OrientationCalibration';

export type MotionStatus = 'unknown' | 'unsupported' | 'needs-permission' | 'denied' | 'waiting' | 'active';

export interface MotionSettings {
  sensitivity: number;
  deadZone: number;
  invertY: boolean;
  rangeX: number;
  rangeY: number;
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
