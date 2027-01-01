import { Vector3 } from 'three';
import { CFG, Hand } from '../core/Config';
import { Rng } from '../core/Rng';
import { BallState, createBall, setBackspin, stepBall } from './BallPhysics';
import { AERO_K, PHYS, PitchType, swingCoefficient } from './PhysicsSettings';

export const DELIVERY_TYPES = [
  'straight',
  'good',
  'full',
  'yorker',
  'short',
  'off',
  'leg',
  'outswing',
  'inswing',
] as const;
export type DeliveryType = (typeof DELIVERY_TYPES)[number];

export const DELIVERY_LABEL: Record<DeliveryType, string> = {
  straight: 'Straight',
  good: 'Good length',
  full: 'Full length',
  yorker: 'Yorker',
  short: 'Short ball',
  off: 'Outside off',
  leg: 'Leg stump',
  outswing: 'Outswinger',
  inswing: 'Inswinger',
};

export interface DeliverySpec {
  type: DeliveryType;
  speedKmh: number;
  release: Vector3;
  vel: Vector3;
  /** sideways acceleration from swing at release, m/s^2 (for display and tests) */
  swingAx: number;
  /** seam tilt that produces it, rad */
  seamAngle: number;
  wear: number;
  pitch: PitchType;
  seamDv: number;
  pitchX: number;
  pitchZ: number;
  /** predicted arrival in the batting plane */
  arrivalX: number;
  arrivalY: number;
  arrivalT: number;
}

interface Recipe {
  len: [number, number];
  x: [number, number]; // desired arrival line in batsman space (+ = off side)
  swing: number; // -1 in, 0 none, +1 out
}

const RECIPES: Record<DeliveryType, Recipe> = {
  straight: { len: [-7.2, -6.0], x: [-0.03, 0.05], swing: 0 },
  good: { len: [-7.6, -5.8], x: [-0.06, 0.16], swing: 0 },
  full: { len: [-4.6, -3.2], x: [-0.06, 0.14], swing: 0 },
  yorker: { len: [-2.3, -1.55], x: [-0.07, 0.08], swing: 0 },
  short: { len: [-11.6, -9.8], x: [-0.08, 0.2], swing: 0 },
  off: { len: [-7.4, -4.0], x: [0.24, 0.42], swing: 0 },
  leg: { len: [-7.2, -4.0], x: [-0.17, -0.07], swing: 0 },
  outswing: { len: [-6.6, -4.0], x: [0.08, 0.3], swing: 1 },
  inswing: { len: [-6.6, -4.0], x: [-0.08, 0.1], swing: -1 },
};

export interface DeliveryRequest {
  type: DeliveryType;
  speedKmh: number;
  hand: Hand;
  rng: Rng;
  /** exact world position of the bowler's hand at release (keeps ball and animation in sync) */
  release?: Vector3;
  /** 0..1 amount of seam movement off the pitch */
  seam?: number;
  swingScale?: number;
  /** 0 new .. 1 very worn */
  wear?: number;
  pitch?: PitchType;
}

const _sim = createBall();

export function applySpecToBall(spec: DeliverySpec, b: BallState) {
  b.pos.copy(spec.release);
  b.prev.copy(spec.release);
  b.vel.copy(spec.vel);
  b.seamAngle = spec.seamAngle;
  b.wear = spec.wear;
  b.pitch = spec.pitch;
  b.seamDv = spec.seamDv;
  b.bounces = 0;
  b.rolling = false;
  b.stopped = false;
  b.held = false;
  b.justBounced = false;
  setBackspin(b, PHYS.bowlerBackspin);
}

/** simulate the delivery to the batting plane; returns false if it never arrives sensibly */
function predictArrival(spec: DeliverySpec): boolean {
  applySpecToBall(spec, _sim);
  const dt = PHYS.dt;
  let t = 0;
  spec.pitchX = NaN;
  while (t < 3) {
    stepBall(_sim, dt);
    t += dt;
    if (_sim.justBounced && _sim.bounces === 1) {
      spec.pitchX = _sim.pos.x;
      spec.pitchZ = _sim.pos.z;
    }
    if (_sim.pos.z >= CFG.bat.planeZ) {
      const f = (CFG.bat.planeZ - _sim.prev.z) / (_sim.pos.z - _sim.prev.z || 1);
      spec.arrivalX = _sim.prev.x + (_sim.pos.x - _sim.prev.x) * f;
      spec.arrivalY = _sim.prev.y + (_sim.pos.y - _sim.prev.y) * f;
      spec.arrivalT = t - dt * (1 - f);
      return _sim.bounces <= 1 && !_sim.rolling;
    }
    if (_sim.rolling || _sim.stopped) return false;
  }
  return false;
}

/**
 * Physics-based delivery generator. It picks a length, line, pace and swing for the
 * requested type, solves the release velocity that pitches the ball on that spot, and
 * verifies by simulation that the ball arrives inside the batsman's reachable window.
 */
export function generateDelivery(req: DeliveryRequest): DeliverySpec {
  const { rng, hand } = req;
  const B = CFG.bowling;
  const recipe = RECIPES[req.type];
  const r = CFG.world.ballRadius;
  const g = CFG.world.g;
  const spec: DeliverySpec = {
    type: req.type,
    speedKmh: req.speedKmh,
    release: new Vector3(),
    vel: new Vector3(),
    swingAx: 0,
    seamAngle: 0,
    wear: req.wear ?? PHYS.defaultWear,
    pitch: req.pitch ?? PHYS.defaultPitch,
    seamDv: 0,
    pitchX: 0,
    pitchZ: 0,
    arrivalX: 0,
    arrivalY: 0,
    arrivalT: 0,
  };

  for (let attempt = 0; attempt < 16; attempt++) {
    if (req.release) spec.release.copy(req.release);
    else spec.release.set(B.releaseX + rng.range(-0.06, 0.06), rng.range(B.releaseHeightMin, B.releaseHeightMax), B.releaseZ);
    const speed = req.speedKmh / 3.6;
    const zp = rng.range(recipe.len[0], recipe.len[1]);
    const xTarget = rng.range(recipe.x[0], recipe.x[1]) * hand;
    spec.seamAngle = recipe.swing * hand * PHYS.swingSeamAngle * (req.swingScale ?? 1) * rng.range(0.75, 1.15);
    spec.swingAx = AERO_K * swingCoefficient(spec.seamAngle, speed, spec.wear) * speed * speed;
    const seam = (req.seam ?? 0) * PHYS.seamDeviation * rng.range(-1, 1);

    // Shooting: aim with a drag-free estimate, simulate the real flight (drag, swing, lift),
    // and move the aim point by the miss until the ball pitches on the length and arrives on the line.
    let aimZ = zp;
    let aimX = xTarget;
    let ok = false;
    spec.seamDv = 0; // aim without the random kick, then add it back
    for (let i = 0; i < 7; i++) {
      const dz = aimZ - spec.release.z;
      let vz = speed;
      let t = dz / vz;
      let vy0 = 0;
      // two passes so the total release speed (not just its z component) matches the request
      for (let j = 0; j < 3; j++) {
        t = dz / vz;
        vy0 = (r - spec.release.y + 0.5 * g * t * t) / t;
        const vx0 = (aimX - spec.release.x) / t;
        vz = Math.sqrt(Math.max(1, speed * speed - vy0 * vy0 - vx0 * vx0));
      }
      spec.vel.set((aimX - spec.release.x) / t, vy0, vz);
      ok = predictArrival(spec);
      if (!ok || Number.isNaN(spec.pitchX)) {
        ok = false;
        break;
      }
      aimZ += zp - spec.pitchZ;
      aimX += xTarget - spec.arrivalX;
    }
    spec.seamDv = seam;
    if (ok) ok = predictArrival(spec);
    const ax = spec.arrivalX * hand;
    if (ok && spec.arrivalY > 0.04 && spec.arrivalY < 1.3 && ax > -0.4 && ax < 0.55) return spec;
  }
  // extremely unlikely fallback: a plain good-length ball on the stumps
  if (req.type !== 'straight') return generateDelivery({ ...req, type: 'straight', seam: 0 });
  return spec;
}
