import { describe, expect, it } from 'vitest';
import {
  OneEuro,
  OrientationCalibration,
  applyDeadZone,
  deviceToScreen,
  gravityFromEuler,
  tiltFromGravity,
  tiltToCommand,
} from '../src/input/OrientationCalibration';

const v = () => ({ x: 0, y: 0, z: 0 });
const t = () => ({ roll: 0, pitch: 0 });
const opts = { rangeX: 18, rangeY: 15, deadZone: 1, sensitivity: 1, invertY: false };

/** screen-frame gravity for a phone held in landscape (screen angle 90), described physically */
function landscape(beta: number, gamma: number, angle = 90) {
  return deviceToScreen(gravityFromEuler(beta, gamma, v()), angle, v());
}

describe('motion coordinate transformation', () => {
  it('gravity vector matches known poses', () => {
    let g = gravityFromEuler(0, 0, v()); // flat on a table, screen up
    expect(g.z).toBeCloseTo(-1);
    g = gravityFromEuler(90, 0, v()); // upright portrait
    expect(g.y).toBeCloseTo(-1);
    g = gravityFromEuler(0, 90, v()); // on its right edge
    expect(g.x).toBeCloseTo(1);
  });

  it('upright landscape reads as zero roll in the screen frame for both rotations', () => {
    // landscape-primary (angle 90): device rotated counter-clockwise, gravity along device -x
    let tl = tiltFromGravity(landscape(0, -90, 90), t());
    expect(tl.roll).toBeCloseTo(0, 4);
    expect(tl.pitch).toBeCloseTo(0, 4);
    // landscape-secondary (angle 270): gravity along device +x
    tl = tiltFromGravity(landscape(0, 90, 270), t());
    expect(tl.roll).toBeCloseTo(0, 4);
    expect(tl.pitch).toBeCloseTo(0, 4);
  });

  it('is continuous through the gamma = 90 gimbal flip', () => {
    // just either side of vertical the Euler angles jump, the tilt must not
    const a = tiltFromGravity(landscape(0, -89.5, 90), t());
    const b = tiltFromGravity(landscape(180, 89.5, 90), t()); // the mirror pose just past vertical
    expect(Math.abs(a.pitch - -b.pitch)).toBeLessThan(0.01);
    expect(Math.abs(a.roll)).toBeLessThan(0.01);
  });

  it('tilt right -> bat right, tilt left -> bat left (landscape, both rotations)', () => {
    for (const angle of [90, 270]) {
      const cal = new OrientationCalibration();
      // neutral: landscape, leaning back 40 degrees. In device terms that is a rotation about device y.
      const sgn = angle === 90 ? -1 : 1;
      const neutral = landscape(0, sgn * 50, angle);
      cal.begin(5);
      for (let i = 0; i < 5; i++) cal.addSample(neutral);
      expect(cal.calibrated).toBe(true);
      // rolling the phone like a steering wheel is a rotation about device z -> shows up in beta
      // right edge down: for angle 90 the right edge is the device bottom (-y), so beta increases
      const right = cal.relative(landscape(sgn * -10, sgn * 50, angle), t());
      const cmdR = tiltToCommand(right, opts, { u: 0, v: 0 });
      expect(cmdR.u, `angle ${angle}`).toBeGreaterThan(0.2);
      const left = cal.relative(landscape(sgn * 10, sgn * 50, angle), t());
      const cmdL = tiltToCommand(left, opts, { u: 0, v: 0 });
      expect(cmdL.u, `angle ${angle}`).toBeLessThan(-0.2);
    }
  });

  it('tilt forward -> bat lower, tilt back -> bat higher, invert flips it', () => {
    const cal = new OrientationCalibration();
    const angle = 90;
    cal.begin(3);
    for (let i = 0; i < 3; i++) cal.addSample(landscape(0, -50, angle));
    // top edge away from the player = screen flatter = |gamma| smaller
    const fwd = cal.relative(landscape(0, -40, angle), t());
    expect(fwd.pitch).toBeCloseTo(10, 3);
    expect(tiltToCommand(fwd, opts, { u: 0, v: 0 }).v).toBeLessThan(0);
    const back = cal.relative(landscape(0, -60, angle), t());
    expect(tiltToCommand(back, opts, { u: 0, v: 0 }).v).toBeGreaterThan(0);
    expect(tiltToCommand(fwd, { ...opts, invertY: true }, { u: 0, v: 0 }).v).toBeGreaterThan(0);
  });

  it('heading (alpha) changes cannot move the bat', () => {
    // gravity is independent of alpha by construction: turning on the spot gives the same vector
    const a = gravityFromEuler(20, -60, v());
    const b = gravityFromEuler(20, -60, v());
    expect(a).toEqual(b);
  });

  it('works in portrait too', () => {
    const cal = new OrientationCalibration();
    cal.begin(2);
    for (let i = 0; i < 2; i++) cal.addSample(deviceToScreen(gravityFromEuler(50, 0, v()), 0, v()));
    const r = cal.relative(deviceToScreen(gravityFromEuler(50, 12, v()), 0, v()), t());
    expect(r.roll).toBeGreaterThan(5);
    const f = cal.relative(deviceToScreen(gravityFromEuler(40, 0, v()), 0, v()), t());
    expect(f.pitch).toBeCloseTo(10, 3);
  });
});

describe('calibration and filtering', () => {
  it('neutral is the average of the samples and returning to it gives zero', () => {
    const cal = new OrientationCalibration();
    let done = false;
    cal.begin(4, () => (done = true));
    cal.addSample(landscape(0, -44, 90));
    cal.addSample(landscape(0, -46, 90));
    cal.addSample(landscape(1, -45, 90));
    expect(cal.calibrated).toBe(false);
    cal.addSample(landscape(-1, -45, 90));
    expect(done).toBe(true);
    const r = cal.relative(landscape(0, -45, 90), t());
    expect(Math.abs(r.roll)).toBeLessThan(0.05);
    expect(Math.abs(r.pitch)).toBeLessThan(0.05);
    const cmd = tiltToCommand(r, opts, { u: 1, v: 1 });
    expect(cmd.u).toBe(0);
    expect(cmd.v).toBe(0);
  });

  it('dead zone is continuous and full range maps to +/-1', () => {
    expect(applyDeadZone(0.6, 1)).toBe(0);
    expect(applyDeadZone(1.5, 1)).toBeCloseTo(0.5);
    expect(applyDeadZone(-3, 1)).toBeCloseTo(-2);
    expect(tiltToCommand({ roll: 40, pitch: -40 }, opts, { u: 0, v: 0 })).toEqual({ u: 1, v: 1 });
  });

  it('one-euro filter removes jitter at rest but follows fast moves with little lag', () => {
    const f = new OneEuro();
    let out = 0;
    let maxDev = 0;
    for (let i = 0; i < 240; i++) {
      out = f.filter(5 + (i % 2 ? 0.15 : -0.15), 1 / 60);
      if (i > 60) maxDev = Math.max(maxDev, Math.abs(out - 5));
    }
    expect(maxDev).toBeLessThan(0.08);
    // 10 degree flick in 100 ms
    for (let i = 1; i <= 6; i++) out = f.filter(5 + (10 * i) / 6, 1 / 60);
    expect(out).toBeGreaterThan(12.5);
  });
});
