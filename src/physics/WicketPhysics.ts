import { Vector3 } from 'three';
import { CFG } from '../core/Config';

/** Simple rigid piece (bail or stump top) that can fly off when the wicket is broken. */
export interface FlyingPiece {
  pos: Vector3;
  vel: Vector3;
  rot: Vector3;
  angVel: Vector3;
  active: boolean;
}

export interface StumpsState {
  /** z of the stump line (0 for the striker's end) */
  z: number;
  /** lean angle and angular velocity per stump: [off-ish .. leg-ish] by index 0..2 (x = -o, 0, +o) */
  tiltX: number[];
  tiltZ: number[];
  tiltVX: number[];
  tiltVZ: number[];
  bails: FlyingPiece[];
  broken: boolean;
  hitStump: number;
}

export function createStumps(z: number): StumpsState {
  const mk = (): FlyingPiece => ({
    pos: new Vector3(),
    vel: new Vector3(),
    rot: new Vector3(),
    angVel: new Vector3(),
    active: false,
  });
  const s: StumpsState = {
    z,
    tiltX: [0, 0, 0],
    tiltZ: [0, 0, 0],
    tiltVX: [0, 0, 0],
    tiltVZ: [0, 0, 0],
    bails: [mk(), mk()],
    broken: false,
    hitStump: -1,
  };
  resetStumps(s);
  return s;
}

export function resetStumps(s: StumpsState) {
  const o = CFG.world.stumpOffset;
  for (let i = 0; i < 3; i++) {
    s.tiltX[i] = s.tiltZ[i] = s.tiltVX[i] = s.tiltVZ[i] = 0;
  }
  s.bails[0].pos.set(-o / 2, CFG.world.stumpHeight + 0.008, s.z);
  s.bails[1].pos.set(o / 2, CFG.world.stumpHeight + 0.008, s.z);
  for (const b of s.bails) {
    b.vel.set(0, 0, 0);
    b.rot.set(0, 0, 0);
    b.angVel.set(0, 0, 0);
    b.active = false;
  }
  s.broken = false;
  s.hitStump = -1;
}

export const stumpX = (i: number) => (i - 1) * CFG.world.stumpOffset;

/**
 * Swept test of the ball (p0 -> p1) against the three stumps (vertical cylinders).
 * Returns the index of the stump struck, or -1.
 */
export function sweepStumps(p0: Vector3, p1: Vector3, z: number): number {
  const w = CFG.world;
  const R = w.stumpRadius + w.ballRadius;
  let best = -1;
  let bestT = 2;
  const dx = p1.x - p0.x;
  const dz = p1.z - p0.z;
  const a = dx * dx + dz * dz;
  for (let i = 0; i < 3; i++) {
    const px = p0.x - stumpX(i);
    const pz = p0.z - z;
    const c = px * px + pz * pz - R * R;
    let t = -1;
    if (c <= 0) t = 0;
    else if (a > 1e-12) {
      const b = 2 * (px * dx + pz * dz);
      const disc = b * b - 4 * a * c;
      if (disc >= 0) {
        const tt = (-b - Math.sqrt(disc)) / (2 * a);
        if (tt >= 0 && tt <= 1) t = tt;
      }
    }
    if (t >= 0 && t < bestT) {
      const y = p0.y + (p1.y - p0.y) * t;
      // the ball may also clip the bails sitting on top
      if (y <= w.stumpHeight + w.ballRadius * 0.8 && y > 0) {
        bestT = t;
        best = i;
      }
    }
  }
  return best;
}

/** Break the wicket: knock the struck stump back and send the bails flying. */
export function breakWicket(s: StumpsState, stump: number, ballVel: Vector3, impactY: number) {
  if (s.broken) return;
  s.broken = true;
  s.hitStump = stump;
  const speed = ballVel.length();
  const k = Math.min(1, speed / 28);
  const dirZ = Math.sign(ballVel.z) || 1;
  for (let i = 0; i < 3; i++) {
    const near = i === stump ? 1 : Math.abs(i - stump) === 1 ? 0.28 : 0.1;
    s.tiltVX[i] = dirZ * near * k * (6 + 5 * (impactY / CFG.world.stumpHeight));
    s.tiltVZ[i] = (i - stump) * -0.6 * k + (ballVel.x / Math.max(speed, 1)) * near * -3;
  }
  s.bails.forEach((b, i) => {
    b.active = true;
    const side = i === 0 ? -1 : 1;
    const closeness = (i === 0 && stump <= 1) || (i === 1 && stump >= 1) ? 1 : 0.5;
    b.vel.set(side * (0.6 + 1.2 * k) + ballVel.x * 0.05, 2.4 + 2.6 * k * closeness, dirZ * (1.2 + 3.2 * k * closeness));
    b.angVel.set(9 * k * dirZ, side * 14 * k, side * 11);
  });
}

export function stepStumps(s: StumpsState, dt: number) {
  if (!s.broken) return;
  for (let i = 0; i < 3; i++) {
    // damped lean; a hard hit pushes the stump right over, a glancing one lets it rock
    s.tiltX[i] += s.tiltVX[i] * dt;
    s.tiltZ[i] += s.tiltVZ[i] * dt;
    s.tiltVX[i] *= Math.exp(-5.5 * dt);
    s.tiltVZ[i] *= Math.exp(-5.5 * dt);
    s.tiltX[i] = Math.max(-1.25, Math.min(1.25, s.tiltX[i]));
    s.tiltZ[i] = Math.max(-0.6, Math.min(0.6, s.tiltZ[i]));
  }
  for (const b of s.bails) {
    if (!b.active) continue;
    b.vel.y -= CFG.world.g * dt;
    b.pos.addScaledVector(b.vel, dt);
    b.rot.addScaledVector(b.angVel, dt);
    if (b.pos.y < 0.012) {
      b.pos.y = 0.012;
      if (b.vel.y < -0.4) {
        b.vel.y *= -0.35;
        b.vel.x *= 0.6;
        b.vel.z *= 0.6;
        b.angVel.multiplyScalar(0.5);
      } else {
        b.vel.set(0, 0, 0);
        b.angVel.set(0, 0, 0);
        b.rot.x = 0;
      }
    }
  }
}
