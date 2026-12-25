import { Vector3 } from 'three';
import { CFG } from '../core/Config';
import { resolveGroundContact } from './BouncePhysics';

/** Full physical state of the ball. Mutated in place - no per-step allocations. */
export interface BallState {
  pos: Vector3;
  prev: Vector3;
  vel: Vector3;
  /** lateral swing acceleration (m/s^2), only acts before the first bounce of a delivery */
  swingAx: number;
  /** lateral kick applied at the first bounce (seam movement) */
  seamDv: number;
  /** aerodynamic drag coefficient k in a = -k|v|v ; 0 during the delivery */
  drag: number;
  pitchRestitution: number;
  pitchFriction: number;
  bounces: number;
  rolling: boolean;
  stopped: boolean;
  /** set for exactly one step when the ball bounced */
  justBounced: boolean;
  /** true while the ball is carried (bowler's hand, fielder's hands) */
  held: boolean;
  /** visual spin: axis and angular speed (rad/s) */
  spinAxis: Vector3;
  spinRate: number;
}

export function createBall(): BallState {
  return {
    pos: new Vector3(0, 1, -19),
    prev: new Vector3(0, 1, -19),
    vel: new Vector3(),
    swingAx: 0,
    seamDv: 0,
    drag: 0,
    pitchRestitution: CFG.ball.pitchRestitution,
    pitchFriction: CFG.ball.pitchFriction,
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
  dst.swingAx = src.swingAx;
  dst.seamDv = src.seamDv;
  dst.drag = src.drag;
  dst.pitchRestitution = src.pitchRestitution;
  dst.pitchFriction = src.pitchFriction;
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

/**
 * Advance the ball by one fixed timestep (semi-implicit Euler).
 * Gravity, optional quadratic drag, swing before the first bounce, ground bounce and rolling.
 */
export function stepBall(b: BallState, dt: number): void {
  b.justBounced = false;
  b.prev.copy(b.pos);
  if (b.held || b.stopped) return;
  const r = CFG.world.ballRadius;
  const v = b.vel;

  if (b.rolling) {
    const sp = Math.hypot(v.x, v.z);
    const decel = isOnPitch(b.pos.x, b.pos.z) ? CFG.ball.pitchRollDecel : CFG.ball.rollDecel;
    const ns = sp - decel * dt;
    if (ns <= 0.05) {
      v.set(0, 0, 0);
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
    b.spinRate = ns / r;
    b.spinAxis.set(v.z, 0, -v.x).normalize();
    return;
  }

  let ax = 0;
  if (b.bounces === 0 && b.swingAx !== 0) ax = b.swingAx;
  if (b.drag > 0) {
    const sp = v.length();
    const k = b.drag * sp;
    v.x += (ax - k * v.x) * dt;
    v.y += (-CFG.world.g - k * v.y) * dt;
    v.z += -k * v.z * dt;
  } else {
    v.x += ax * dt;
    v.y -= CFG.world.g * dt;
  }
  b.pos.x += v.x * dt;
  b.pos.y += v.y * dt;
  b.pos.z += v.z * dt;

  if (b.pos.y < r && v.y < 0) resolveGroundContact(b);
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
