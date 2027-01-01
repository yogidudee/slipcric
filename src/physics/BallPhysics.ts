import { Vector3 } from 'three';
import { CFG } from '../core/Config';
import { resolveGroundContact } from './BouncePhysics';
import { AERO_K, DRAG_K, PHYS, PitchType, swingCoefficient } from './PhysicsSettings';

/** Full physical state of the ball (SI units). Mutated in place - no per-step allocations. */
export interface BallState {
  pos: Vector3;
  prev: Vector3;
  vel: Vector3;
  /** angular velocity, rad/s, world axes */
  spin: Vector3;
  /** seam tilt from the line of flight, rad; positive swings the ball towards +x when it travels towards +z */
  seamAngle: number;
  /** 0 = new ball, 1 = very worn */
  wear: number;
  /** sideways kick off the seam at the first bounce, m/s (scaled by the pitch's seam grip) */
  seamDv: number;
  pitch: PitchType;
  bounces: number;
  rolling: boolean;
  stopped: boolean;
  /** set for exactly one step when the ball bounced */
  justBounced: boolean;
  /** true while the ball is carried (bowler's hand, fielder's hands) */
  held: boolean;
  /** for drawing: spin axis and rate (rad/s), kept in step with `spin` */
  spinAxis: Vector3;
  spinRate: number;
}

export function createBall(): BallState {
  return {
    pos: new Vector3(0, 1, -19),
    prev: new Vector3(0, 1, -19),
    vel: new Vector3(),
    spin: new Vector3(),
    seamAngle: 0,
    wear: PHYS.defaultWear,
    seamDv: 0,
    pitch: PHYS.defaultPitch,
    bounces: 0,
    rolling: false,
    stopped: false,
    justBounced: false,
    held: true,
    spinAxis: new Vector3(1, 0, 0),
    spinRate: 0,
  };
}

export function copyBall(src: BallState, dst: BallState): BallState {
  dst.pos.copy(src.pos);
  dst.prev.copy(src.prev);
  dst.vel.copy(src.vel);
  dst.spin.copy(src.spin);
  dst.seamAngle = src.seamAngle;
  dst.wear = src.wear;
  dst.seamDv = src.seamDv;
  dst.pitch = src.pitch;
  dst.bounces = src.bounces;
  dst.rolling = src.rolling;
  dst.stopped = src.stopped;
  dst.justBounced = false;
  dst.held = src.held;
  return dst;
}

export function isOnPitch(x: number, z: number): boolean {
  return Math.abs(x) < CFG.world.pitchHalfWidth + 0.1 && z > -CFG.world.pitchLength - 1.6 && z < 1.6;
}

/** give the ball backspin of `rate` rad/s about the horizontal axis square to its flight */
export function setBackspin(b: BallState, rate: number): void {
  const h = Math.hypot(b.vel.x, b.vel.z);
  if (h < 1e-6) b.spin.set(0, 0, 0);
  else b.spin.set((-b.vel.z / h) * rate, 0, (b.vel.x / h) * rate);
  syncSpin(b);
}

export function syncSpin(b: BallState): void {
  b.spinRate = b.spin.length();
  if (b.spinRate > 1e-6) b.spinAxis.copy(b.spin).multiplyScalar(1 / b.spinRate);
}

/**
 * Advance the ball by one fixed step (semi-implicit Euler).
 * Forces: gravity, quadratic air drag, swing from the seam (until the ball pitches) and
 * lift from spin. The ground is hit at the exact moment of contact inside the step, so a
 * fast ball cannot tunnel into it or lose energy to the step size.
 */
export function stepBall(b: BallState, dt: number): void {
  b.justBounced = false;
  b.prev.copy(b.pos);
  if (b.held || b.stopped) return;
  const r = PHYS.ballRadius;
  const v = b.vel;

  if (b.rolling) {
    const sp = Math.hypot(v.x, v.z);
    const decel = isOnPitch(b.pos.x, b.pos.z) ? PHYS.pitchRollDecel : PHYS.rollDecel;
    const ns = sp - decel * dt;
    if (ns <= PHYS.stopSpeed) {
      v.set(0, 0, 0);
      b.spin.set(0, 0, 0);
      b.stopped = true;
      b.spinRate = 0;
      return;
    }
    const k = ns / sp;
    v.x *= k;
    v.z *= k;
    b.pos.x += v.x * dt;
    b.pos.z += v.z * dt;
    b.pos.y = r;
    // rolling without slipping
    b.spin.set(v.z / r, 0, -v.x / r);
    syncSpin(b);
    return;
  }

  const sp = v.length();
  let ax = -DRAG_K * sp * v.x;
  let ay = -PHYS.gravity - DRAG_K * sp * v.y;
  let az = -DRAG_K * sp * v.z;

  if (sp > 0.5) {
    // swing: sideways, square to the flight, only while the seam is still upright (before pitching)
    if (b.bounces === 0 && b.seamAngle !== 0) {
      const h = Math.hypot(v.x, v.z);
      if (h > 1e-6) {
        const a = AERO_K * swingCoefficient(b.seamAngle, sp, b.wear) * sp * sp;
        ax += (v.z / h) * a;
        az += (-v.x / h) * a;
      }
    }
    // lift from spin (Magnus): along spin x velocity
    const w = b.spin.length();
    if (w > 1) {
      const cl = Math.min(PHYS.liftMax, (PHYS.liftPerSpinRatio * r * w) / sp);
      const k = (AERO_K * cl * sp) / w; // times (spin x velocity) gives cl * sp^2 * unit vector
      ax += k * (b.spin.y * v.z - b.spin.z * v.y);
      ay += k * (b.spin.z * v.x - b.spin.x * v.z);
      az += k * (b.spin.x * v.y - b.spin.y * v.x);
      b.spin.multiplyScalar(1 - dt / PHYS.spinDecayTime);
    }
  }

  v.x += ax * dt;
  v.y += ay * dt;
  v.z += az * dt;
  const ny = b.pos.y + v.y * dt;
  if (ny < r && v.y < 0) {
    // continuous ground contact: move to the touch point, bounce, then use up the rest of the step
    const f = Math.min(1, Math.max(0, (b.pos.y - r) / (b.pos.y - ny)));
    b.pos.x += v.x * dt * f;
    b.pos.z += v.z * dt * f;
    b.pos.y = r;
    resolveGroundContact(b);
    const rest = dt * (1 - f);
    b.pos.x += v.x * rest;
    b.pos.z += v.z * rest;
    if (!b.rolling) b.pos.y += v.y * rest;
  } else {
    b.pos.x += v.x * dt;
    b.pos.y = ny;
    b.pos.z += v.z * dt;
  }
  syncSpin(b);
}

/** Analytic/numeric helper: run a copy of the ball forward until `until` returns true. */
export function simulateUntil(
  b: BallState,
  dt: number,
  maxTime: number,
  until: (b: BallState, t: number) => boolean,
): number {
  let t = 0;
  while (t < maxTime) {
    stepBall(b, dt);
    t += dt;
    if (until(b, t)) return t;
    if (b.stopped) return t;
  }
  return -1;
}

const _d = new Vector3();
const _m = new Vector3();
const _n = new Vector3();
const _c = new Vector3();

/**
 * Continuous test of the moving ball (p0 -> p1) against a capsule (a pad: segment a-b, radius).
 * Returns the fraction of the step at which they touch (0..1) or -1, and writes the surface
 * normal at the touch point. Solved by conservative advancement, so it cannot tunnel.
 */
export function sweepCapsule(p0: Vector3, p1: Vector3, a: Vector3, bEnd: Vector3, radius: number, outNormal: Vector3): number {
  const R = radius + PHYS.ballRadius;
  _d.subVectors(p1, p0);
  const len = _d.length();
  _m.subVectors(bEnd, a);
  const segLen2 = _m.lengthSq();
  let t = 0;
  for (let i = 0; i < 24; i++) {
    _c.copy(p0).addScaledVector(_d, t);
    // closest point of the capsule's axis to the ball centre
    const u = segLen2 > 1e-9 ? Math.min(1, Math.max(0, _n.subVectors(_c, a).dot(_m) / segLen2)) : 0;
    _n.copy(a).addScaledVector(_m, u).sub(_c).negate();
    const dist = _n.length();
    if (dist <= R + 1e-4) {
      if (dist > 1e-9) outNormal.copy(_n).multiplyScalar(1 / dist);
      else outNormal.set(0, 0, -1);
      return t;
    }
    if (len < 1e-9) return -1;
    t += (dist - R) / len;
    if (t > 1) return -1;
  }
  return -1;
}

/** bounce the ball off a pad at the touch point */
export function deflectOffPad(b: BallState, n: Vector3): void {
  const vn = b.vel.dot(n);
  if (vn >= 0) return;
  // split into normal and sliding parts
  _c.copy(n).multiplyScalar(vn);
  _d.subVectors(b.vel, _c);
  b.vel.copy(_d.multiplyScalar(PHYS.padSlideKeep)).addScaledVector(n, -vn * PHYS.padRestitution);
  b.spin.multiplyScalar(0.3);
  b.seamAngle = 0;
  syncSpin(b);
}
