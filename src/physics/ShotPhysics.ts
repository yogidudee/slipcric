import { Vector3 } from 'three';
import { createBall, setBackspin, stepBall } from './BallPhysics';
import { PHYS } from './PhysicsSettings';
import { CFG, Hand } from '../core/Config';
import { Rng, clamp, lerp } from '../core/Rng';
import { BatContact, BatPose } from './BatCollision';
import { tierOf } from './ContactQuality';

export type ShotKind = 'six' | 'four' | 'good' | 'weak' | 'toe' | 'popup' | 'edge';

export interface ShotResult {
  kind: ShotKind;
  azimuthDeg: number;
  elevationDeg: number;
  speed: number;
}

const DEG = Math.PI / 180;
const _n = new Vector3();

/** distance from (x,z) along unit direction (dx,dz) to the boundary rope */
export function distanceToRope(x: number, z: number, dx: number, dz: number): number {
  const R = CFG.world.boundaryRadius;
  const pz = z - CFG.world.fieldCenterZ;
  const b = x * dx + pz * dz;
  const c = x * x + pz * pz - R * R;
  return -b + Math.sqrt(Math.max(0, b * b - c));
}

const _carry = createBall();
/** backspin of a struck ball: full for a clean lofted hit, less for a soft one */
export function shotBackspin(speed: number): number {
  return PHYS.shotBackspin * Math.min(1, speed / 30);
}
/** carry distance (first landing) of a hit, flown with the real ball physics - used to size sixes */
export function carryDistance(speed: number, elevRad: number, y0: number): number {
  const b = _carry;
  b.held = false;
  b.stopped = b.rolling = false;
  b.bounces = 0;
  b.seamAngle = 0;
  b.seamDv = 0;
  b.pos.set(0, y0, 0);
  b.vel.set(0, speed * Math.sin(elevRad), -speed * Math.cos(elevRad));
  setBackspin(b, shotBackspin(speed));
  // far from the pitch so the landing is judged on its own
  for (let i = 0; i < 4000 && b.bounces === 0; i++) stepBall(b, 1 / 120);
  return -b.pos.z;
}

export function speedForCarry(target: number, elevRad: number, y0: number): number {
  let lo = 15;
  let hi = 70;
  for (let i = 0; i < 14; i++) {
    const mid = (lo + hi) / 2;
    if (carryDistance(mid, elevRad, y0) < target) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

/**
 * Turn a bat/ball contact into the ball's outgoing velocity.
 *
 * Clean face contacts use the arcade shot model, driven only by contact quality and
 * where the ball met the bat. Edges are a physical reflection about the contact normal,
 * so a fine touch barely changes the ball's path (keeper / first slip) and a thicker
 * edge sprays squarer and slower (third slip / gully).
 */
/** a physical swing of the phone: dir -1 (leg side) .. +1 (off side), power 0..1 */
export interface SwingIntent {
  dir: number;
  power: number;
  /** an upward flick from underneath: the ball is helped over the keeper's head */
  scoop?: boolean;
}

export function computeShot(
  c: BatContact,
  quality: number,
  velIn: Vector3,
  pose: BatPose,
  hand: Hand,
  rng: Rng,
  fielders: ReadonlyArray<{ x: number; z: number }>,
  velOut: Vector3,
  /** undefined = automatic stroke; null = no swing was made (dead-bat block); else the player's swing */
  swing?: SwingIntent | null,
): ShotResult {
  if (c.isEdge) {
    const e = CFG.contact.edgeRestitution;
    _n.copy(c.normal);
    const vn = velIn.dot(_n);
    velOut.copy(velIn).addScaledVector(_n, -(1 + e) * vn);
    // a thin edge takes a little pace off even when it barely deviates
    velOut.multiplyScalar(lerp(0.9, 0.97, c.tau));
    const sp = velOut.length();
    return {
      kind: 'edge',
      azimuthDeg: Math.atan2(velOut.x * hand, -velOut.z) / DEG,
      elevationDeg: Math.asin(clamp(velOut.y / Math.max(sp, 1e-6), -1, 1)) / DEG,
      speed: sp,
    };
  }

  const S = CFG.shot;
  let tier = tierOf(quality);
  if (swing) {
    // how hard the phone was swung sets how big the shot is: a little push is a tap for
    // a single, a full swing clears the rope - as long as the contact was good enough
    const p = swing.power;
    if (tier === 'perfect') tier = p > 0.6 ? 'perfect' : p > 0.28 ? 'excellent' : 'good';
    else if (tier === 'excellent') tier = p > 0.75 ? 'perfect' : p > 0.3 ? 'excellent' : 'good';
    else if (tier === 'good' && p > 0.7) tier = 'excellent';
  }
  const bx = c.point.x * hand;
  const lxWorld = c.lx * pose.X.x * hand;
  // where the ball was and which half of the blade it met decide the direction
  let az = (bx - 0.03) * 150 + (lxWorld / CFG.bat.halfWidth) * 14 + rng.range(-3, 3);
  if (c.point.y > 0.95) {
    // cross-bat: cut on the off side, pull on the leg side
    const sgn = bx >= 0.05 ? 1 : -1;
    az = sgn * Math.max(Math.abs(az), 58 + rng.range(0, 14));
  }
  if (swing) {
    // the direction the bat was swung in decides where the ball goes: across to the
    // off side for a drive through the covers, across the line for the leg side
    az = az * 0.3 + swing.dir * 58;
  }
  az = clamp(az, -72, 76);
  const scoop = !!swing && !!swing.scoop;
  if (scoop) az = -158 + rng.range(-14, 14); // fine, behind square on the leg side
  const blocked = swing === null;

  let kind: ShotKind;
  let elev: number;
  let speed: number;

  if (c.region === 'handle' || c.region === 'splice') {
    kind = 'popup';
    elev = rng.range(48, 64);
    speed = rng.range(7.5, 10.5);
    az = clamp(az * 0.5 + rng.range(-18, 18), -60, 60);
  } else if (c.region === 'toe') {
    kind = 'toe';
    elev = -12;
    speed = rng.range(2, 4.5);
  } else if (scoop) {
    // the scoop: get under it and use the bowler's pace. Middle it and it clears the rope
    // behind the keeper; get it wrong and it goes straight up
    if (tier === 'perfect' || tier === 'excellent') {
      kind = 'six';
      elev = rng.range(40, 47);
      const dx = Math.sin(az * DEG) * hand;
      const dz = -Math.cos(az * DEG);
      const rope = distanceToRope(c.point.x, c.point.z, dx, dz);
      speed = speedForCarry(rope + (tier === 'perfect' ? 8 : -6), elev * DEG, c.point.y) * S.power;
    } else if (tier === 'good') {
      kind = 'good';
      elev = rng.range(38, 46);
      speed = rng.range(16, 20);
    } else {
      kind = 'popup';
      elev = rng.range(58, 70);
      speed = rng.range(8, 11);
    }
  } else if (blocked) {
    // no swing: the ball meets a dead bat and drops at the batsman's feet
    kind = 'weak';
    elev = rng.range(-10, -4);
    speed = rng.range(2.5, 5);
  } else if (tier === 'perfect') {
    kind = 'six';
    elev = rng.range(29, 36);
    const dx = Math.sin(az * DEG) * hand;
    const dz = -Math.cos(az * DEG);
    const rope = distanceToRope(c.point.x, c.point.z, dx, dz);
    const extra = lerp(S.sixCarryMin, S.sixCarryMax, clamp((quality - CFG.contact.six) / 3, 0, 1));
    speed = speedForCarry(rope + extra, elev * DEG, c.point.y) * S.power;
  } else if (tier === 'excellent') {
    kind = 'four';
    elev = rng.range(2.5, 6);
    speed = lerp(S.fourSpeedMin, S.fourSpeedMax, (quality - CFG.contact.four) / 9) * S.power;
    az = steerIntoGap(az, hand, fielders);
  } else if (tier === 'good') {
    kind = 'good';
    elev = rng.range(0.5, 3);
    speed = lerp(S.goodSpeedMin, S.goodSpeedMax, (quality - CFG.contact.good) / 18) * S.power;
  } else {
    kind = 'weak';
    elev = rng.range(-8, -1);
    speed = lerp(S.weakSpeedMin, S.weakSpeedMax, clamp((quality - 20) / 50, 0, 1));
  }

  if (swing && kind === 'good') speed *= lerp(0.55, 1.1, clamp(swing.power / 0.35, 0, 1));
  const ce = Math.cos(elev * DEG);
  velOut.set(Math.sin(az * DEG) * hand * ce * speed, Math.sin(elev * DEG) * speed, -Math.cos(az * DEG) * ce * speed);
  return { kind, azimuthDeg: az, elevationDeg: elev, speed };
}

/** nudge a boundary shot away from any fielder standing right on its line */
function steerIntoGap(az: number, hand: Hand, fielders: ReadonlyArray<{ x: number; z: number }>): number {
  const planeZ = CFG.bat.planeZ;
  for (let pass = 0; pass < 2; pass++) {
    for (const f of fielders) {
      const fa = Math.atan2(f.x * hand, -(f.z - planeZ)) / DEG;
      const diff = az - fa;
      if (Math.abs(diff) < 9) az = fa + (diff >= 0 ? 9 : -9);
    }
  }
  return clamp(az, -80, 82);
}
