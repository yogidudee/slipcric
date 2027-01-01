import { describe, expect, it } from 'vitest';
import { Vector3 } from 'three';
import { CFG } from '../src/core/Config';
import { Rng } from '../src/core/Rng';
import { createBall, setBackspin, stepBall, sweepCapsule } from '../src/physics/BallPhysics';
import { computeBatPose, clampBatTarget, createBatPose, sweepBat, createContact } from '../src/physics/BatCollision';
import { applySpecToBall, generateDelivery } from '../src/physics/DeliveryGenerator';
import { DRAG_K, PHYS, swingCoefficient } from '../src/physics/PhysicsSettings';
import { carryDistance } from '../src/physics/ShotPhysics';
import { sweepStumps } from '../src/physics/WicketPhysics';

const KMH = 1 / 3.6;
const free = () => {
  const b = createBall();
  b.held = false;
  return b;
};

describe('ball physics', () => {
  it('uses SI values and a fixed 1/240 s step', () => {
    expect(PHYS.dt).toBeCloseTo(1 / 240, 10);
    expect(PHYS.dragCoefficient).toBe(0.45);
    // drag deceleration at 40 m/s: 0.5 * rho * Cd * A * v^2 / m
    expect(DRAG_K * 40 * 40).toBeCloseTo((0.5 * 1.225 * 0.45 * Math.PI * 0.036 ** 2 * 1600) / 0.156, 6);
  });

  it('a 150 km/h ball reaches the bat in 0.40 to 0.46 s', () => {
    for (const type of ['full', 'yorker'] as const)
      for (let seed = 1; seed <= 25; seed++) {
        const d = generateDelivery({ type, speedKmh: 150, hand: 1, rng: new Rng(seed), pitch: 'hard' });
        expect(d.vel.length()).toBeCloseTo(150 * KMH, 0);
        expect(d.arrivalT).toBeGreaterThanOrEqual(0.4);
        expect(d.arrivalT).toBeLessThanOrEqual(0.46);
      }
  });

  it('a ball at 150 km/h never goes through the bat in 1,000 tries', () => {
    const rng = new Rng(2024);
    const pose = createBatPose();
    const aim = { x: 0, y: 0 };
    const contact = createContact();
    const ball = free();
    const types = ['straight', 'good', 'full', 'yorker', 'short', 'off', 'leg', 'outswing', 'inswing'] as const;
    let hits = 0;
    for (let i = 0; i < 1000; i++) {
      const hand = rng.next() < 0.5 ? 1 : -1;
      const d = generateDelivery({ type: types[i % types.length], speedKmh: 150, hand, rng });
      // hold the bat where the ball will arrive, a little off-centre so edges and the toe are covered too
      clampBatTarget(d.arrivalX + rng.range(-0.04, 0.04), d.arrivalY + rng.range(-0.1, 0.1), hand, aim);
      computeBatPose(aim.x, aim.y, hand, pose);
      applySpecToBall(d, ball);
      let hit = false;
      // would the blade be in the way? (ball centre crossing the face inside the outline)
      let crossedInside = false;
      for (let n = 0; n < 400 && ball.pos.z < 1; n++) {
        const before = ball.pos.clone().sub(pose.origin).dot(pose.Z);
        stepBall(ball, PHYS.dt);
        if (sweepBat(ball.prev, ball.pos, pose, contact)) {
          hit = true;
          break;
        }
        const rel = ball.pos.clone().sub(pose.origin);
        const after = rel.dot(pose.Z);
        if (before > 0 && after <= 0) {
          const lx = Math.abs(rel.dot(pose.X));
          const ly = rel.dot(pose.Y) + CFG.bat.sweetY;
          crossedInside = lx < CFG.bat.halfWidth - 0.005 && ly > 0.02 && ly < CFG.bat.bladeLength - 0.02;
        }
      }
      if (hit) hits++;
      expect(crossedInside && !hit, `ball ${i} passed through the blade`).toBe(false);
    }
    // and the bat really was in the way most of the time
    expect(hits).toBeGreaterThan(800);
  });

  it('a six hit at 140 km/h and 40 degrees carries 85 to 100 m', () => {
    const carry = carryDistance(140 * KMH, (40 * Math.PI) / 180, 1);
    expect(carry).toBeGreaterThanOrEqual(85);
    expect(carry).toBeLessThanOrEqual(100);
  });

  it('gives the same flight whatever the frame rate', () => {
    // the game always advances in whole 1/240 s steps; 0.5 s of flight is 120 steps however frames are sliced
    const run = (frames: number[]) => {
      const b = free();
      b.pos.set(0, 2, -18);
      b.vel.set(0.4, -1, 38);
      setBackspin(b, 90);
      let acc = 0;
      let steps = 0;
      for (const f of frames) {
        acc += f;
        while (acc >= PHYS.dt - 1e-12 && steps < 120) {
          stepBall(b, PHYS.dt);
          acc -= PHYS.dt;
          steps++;
        }
      }
      return b.pos.clone();
    };
    const a = run(Array(30).fill(1 / 60));
    const c = run(Array(15).fill(1 / 30));
    const d = run(Array(130).fill(1 / 240));
    expect(a.distanceTo(c)).toBeLessThan(1e-9);
    expect(a.distanceTo(d)).toBeLessThan(1e-9);
  });

  it('swing follows seam angle, speed and wear', () => {
    const v = 32;
    expect(swingCoefficient(0, v, 0)).toBe(0);
    expect(swingCoefficient(0.2, v, 0)).toBeGreaterThan(0);
    expect(swingCoefficient(-0.2, v, 0)).toBeLessThan(0);
    // more seam angle (up to the best angle) swings more, a worn ball swings less
    expect(swingCoefficient(0.3, v, 0)).toBeGreaterThan(swingCoefficient(0.1, v, 0));
    expect(swingCoefficient(0.2, v, 0.5)).toBeLessThan(swingCoefficient(0.2, v, 0));
    // an old ball at high pace reverses
    expect(swingCoefficient(0.2, 41, 1)).toBeLessThan(0);
    // the force scales with speed squared, so a quicker ball moves further in the same distance only if the coefficient holds
    const drift = (seam: number, wear: number) => {
      const b = free();
      b.pos.set(0, 2, -18);
      b.vel.set(0, 0, 33);
      b.seamAngle = seam;
      b.wear = wear;
      for (let i = 0; i < 96; i++) stepBall(b, PHYS.dt);
      return b.pos.x;
    };
    expect(drift(0.2, 0)).toBeGreaterThan(0.05);
    expect(drift(-0.2, 0)).toBeLessThan(-0.05);
    expect(Math.abs(drift(0, 0))).toBeLessThan(1e-9);
  });

  it('backspin lifts the ball and topspin makes it dip', () => {
    const height = (spin: number) => {
      const b = free();
      b.pos.set(0, 1, 0);
      b.vel.set(0, 8, -30);
      setBackspin(b, spin);
      for (let i = 0; i < 240; i++) stepBall(b, PHYS.dt);
      return b.pos.y;
    };
    expect(height(120)).toBeGreaterThan(height(0) + 0.3);
    expect(height(-120)).toBeLessThan(height(0) - 0.3);
  });

  it('hard, green and dusty pitches bounce differently, up and forward separately', () => {
    const bounce = (pitch: 'hard' | 'green' | 'dusty') => {
      const b = free();
      b.pitch = pitch;
      b.pos.set(0, 0.5, -8);
      b.vel.set(0, -6, 35);
      while (b.bounces === 0) stepBall(b, PHYS.dt);
      return { up: b.vel.y, fwd: b.vel.z, y: b.pos.y };
    };
    const h = bounce('hard');
    const g = bounce('green');
    const d = bounce('dusty');
    expect(h.up).toBeGreaterThan(g.up);
    expect(g.up).toBeGreaterThan(d.up);
    expect(h.fwd).toBeGreaterThan(g.fwd);
    expect(g.fwd).toBeGreaterThan(d.fwd);
    // the ball never ends a step under the surface
    expect(h.y).toBeGreaterThanOrEqual(PHYS.ballRadius - 1e-9);
  });

  it('turns off the pitch from spin and from the seam', () => {
    const turn = (spinZ: number, seamDv: number, pitch: 'hard' | 'dusty') => {
      const b = free();
      b.pitch = pitch;
      b.pos.set(0, 1.5, -10);
      b.vel.set(0, -3, 22);
      b.spin.set(0, 0, spinZ);
      b.seamDv = seamDv;
      while (b.bounces === 0) stepBall(b, PHYS.dt);
      return b.vel.x;
    };
    expect(turn(0, 0, 'dusty')).toBeCloseTo(0, 1);
    // side spin turns the ball, more on a dusty pitch, and the other way for the other spin
    expect(Math.abs(turn(200, 0, 'dusty'))).toBeGreaterThan(1);
    expect(Math.abs(turn(200, 0, 'dusty'))).toBeGreaterThan(Math.abs(turn(200, 0, 'hard')) * 1.5);
    expect(Math.sign(turn(200, 0, 'dusty'))).toBe(-Math.sign(turn(-200, 0, 'dusty')));
    // a seam kick moves it sideways
    expect(turn(0, 0.35, 'hard')).toBeGreaterThan(0.15);
  });

  it('cannot tunnel through a pad or a stump at 150 km/h', () => {
    const n = new Vector3();
    const a = new Vector3(0.1, 0.5, -0.6);
    const bb = new Vector3(0.12, 0.08, -0.55);
    const rng = new Rng(5);
    for (let i = 0; i < 500; i++) {
      // one physics step of a 150 km/h ball starting at a random point short of the pad
      const p0 = new Vector3(0.11 + rng.range(-0.05, 0.05), rng.range(0.12, 0.46), -0.6 - rng.range(0.12, 0.28));
      const p1 = p0.clone().add(new Vector3(rng.range(-0.01, 0.01), -0.01, 150 * KMH * PHYS.dt * 2.5));
      const t = sweepCapsule(p0, p1, a, bb, PHYS.padRadius, n);
      expect(t).toBeGreaterThanOrEqual(0);
      expect(t).toBeLessThanOrEqual(1);
      // and the stumps, which are much thinner than one step of travel
      const s0 = new Vector3(rng.range(-0.1, 0.1), rng.range(0.1, 0.6), -0.2);
      const s1 = s0.clone().add(new Vector3(0, 0, 150 * KMH * PHYS.dt * 2.5));
      const would = [-1, 0, 1].some((k) => Math.abs(s0.x - k * CFG.world.stumpOffset) < CFG.world.stumpRadius + PHYS.ballRadius - 1e-6);
      expect(sweepStumps(s0, s1, 0) >= 0).toBe(would);
    }
  });
});
