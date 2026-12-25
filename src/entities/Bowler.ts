import { Vector3 } from 'three';
import { CharacterRig, POSE } from '../animation/CharacterRig';
import { poseBowler } from '../animation/BowlingAnimation';
import { CFG } from '../core/Config';
import { fielderKit } from './Kits';
import type { FielderState } from '../systems/CatchingSystem';
import { poseFielder } from '../animation/FieldingAnimation';

const Z_START = -31;
const Z_GATHER = -20.55;
const X_LINE = 0.6;

/**
 * The fast bowler. Root motion and pose are both pure functions of time-to-release,
 * so the ball can be parented to the hand and let go at exactly the right instant.
 */
export class Bowler {
  rig = new CharacterRig(fielderKit(7, { build: 1.02, height: 1.04 }));
  /** seconds relative to release; negative during the run-up */
  t = -99;
  active = false;
  released = false;
  private runPhase = 0;
  private duration = CFG.timing.runupDuration;
  private idleT = 0;

  constructor() {
    this.toMark();
  }

  /** walk back to the top of the mark */
  toMark() {
    this.active = false;
    this.released = false;
    this.t = -99;
    this.rig.root.position.set(X_LINE, 0, Z_START);
    this.rig.root.rotation.set(0, 0, 0);
    this.rig.setPose(POSE.stand);
    this.rig.apply();
  }

  startRunup(duration = CFG.timing.runupDuration) {
    this.duration = duration;
    this.t = -duration;
    this.active = true;
    this.released = false;
    this.runPhase = 0;
  }

  private zAt(t: number): number {
    const T = this.duration;
    const g = 0.3;
    const runSpeedEnd = (1.3 * (Z_GATHER - Z_START)) / (T - g);
    if (t <= -g) {
      const u = Math.max(0, (t + T) / (T - g));
      return Z_START + (Z_GATHER - Z_START) * Math.pow(u, 1.3);
    }
    if (t <= 0) {
      const s = t + g;
      return Z_GATHER + runSpeedEnd * s * (1 - (0.25 * s) / g);
    }
    const z0 = Z_GATHER + runSpeedEnd * g * 0.75;
    const v0 = runSpeedEnd * 0.5;
    return z0 + (v0 * (1 - Math.exp(-2.6 * t))) / 2.6;
  }

  /** advance the action; returns true on the frame the ball must leave the hand */
  update(dt: number, fielder: FielderState | null): boolean {
    this.idleT += dt;
    if (!this.active) {
      // at the top of the mark: tossing-the-ball idle
      this.rig.blendTo(POSE.stand, Math.min(1, dt * 6));
      this.rig.add('spine', Math.sin(this.idleT * 1.4) * 0.0015);
      this.rig.apply();
      return false;
    }
    const prev = this.t;
    this.t += dt;
    let fire = false;
    if (!this.released && this.t >= 0) {
      // land exactly on the release frame so hand position and physics start coincide
      this.t = 0;
      this.released = true;
      fire = true;
    }
    const t = this.t;

    // after the follow-through the bowler becomes a normal fielder (appeals, caught-and-bowled...)
    if (t > 0.85 && fielder) {
      this.rig.root.position.x = fielder.pos.x;
      this.rig.root.position.z = fielder.pos.z;
      poseFielder(this.rig, fielder, dt, 0);
      return false;
    }

    const z = this.zAt(t);
    const speed = (z - this.zAt(prev)) / Math.max(dt, 1e-4);
    this.runPhase += dt * (5.5 + Math.min(8, Math.max(0, speed)) * 1.15);
    const jump = poseBowler(this.rig, t, this.runPhase);
    this.rig.root.position.set(X_LINE, 0, z);
    this.rig.root.rotation.set(0, 0, 0);
    this.rig.apply(jump);
    if (fielder && t > 0) fielder.pos.set(X_LINE, 0, z);
    return fire;
  }

  /** world position of the bowling hand (where the ball is until release) */
  getHand(out: Vector3): Vector3 {
    this.rig.root.updateMatrixWorld(true);
    this.rig.getHandWorld(true, out);
    return out;
  }
}
