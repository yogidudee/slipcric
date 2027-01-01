import { CharacterRig, POSE, Pose, addRunCycle } from './CharacterRig';
import type { FielderState } from '../systems/CatchingSystem';
import { clamp, damp } from '../core/Rng';
import { Vector3 } from 'three';

const _t = new Vector3();

function basePose(f: FielderState): Pose {
  if (f.role === 'keeper') return POSE.keeper;
  if (f.close) return POSE.slip;
  if (f.role === 'bowler') return POSE.stand;
  return POSE.wait;
}

/**
 * Drive a character rig from the logical fielder state: ready stance, quick reaction,
 * side-step, reaching hands (IK on the real ball), dive, catch, spill, chase and reactions.
 * `alert` (0..1) lifts close catchers out of the deep crouch as the ball is delivered.
 */
/**
 * Waiting between balls. Every fielder gets one of four idles, his own tempo and his own
 * start time (all from his seed), so no two move together. It fades out as the bowler runs in.
 */
function addIdle(rig: CharacterRig, time: number, seed: number, amount: number) {
  if (amount <= 0.01) return;
  const style = Math.abs(Math.floor(seed * 7.13)) % 4;
  const tempo = 0.75 + ((seed * 0.37) % 1 + 1) % 1 * 0.5;
  const t = (time + seed * 3.7) * tempo;
  const k = amount;
  // everyone breathes
  rig.layer('chest', Math.sin(t * 1.6) * 0.012 * k);
  switch (style) {
    case 0: {
      // shifting weight from foot to foot
      const s = Math.sin(t * 0.9);
      rig.layer('hips', 0, 0, s * 0.035 * k);
      rig.layer('spine', 0, 0, -s * 0.03 * k);
      rig.layer('neck', 0, Math.sin(t * 0.31) * 0.12 * k);
      break;
    }
    case 1: {
      // hands towards the knees, bobbing on the balls of the feet
      const s = Math.sin(t * 2.1) * 0.5 + 0.5;
      rig.layer('spine', s * 0.04 * k);
      rig.layer('knL', s * 0.05 * k);
      rig.layer('knR', s * 0.05 * k);
      break;
    }
    case 2: {
      // looking about, rocking forward and back
      rig.layer('spine', Math.sin(t * 0.7) * 0.03 * k);
      rig.layer('neck', Math.sin(t * 0.5 + 1) * 0.05 * k, Math.sin(t * 0.23) * 0.22 * k);
      break;
    }
    default: {
      // loosening the shoulders and shaking the arms out
      const s = Math.sin(t * 1.3);
      rig.layer('shL', 0, 0, s * 0.06 * k);
      rig.layer('shR', 0, 0, -s * 0.06 * k);
      rig.layer('elL', Math.max(0, Math.sin(t * 2.6)) * 0.08 * k);
      rig.layer('elR', Math.max(0, Math.sin(t * 2.6 + 1.2)) * 0.08 * k);
      rig.layer('chest', 0, Math.sin(t * 0.6) * 0.05 * k);
    }
  }
}

export function poseFielder(rig: CharacterRig, f: FielderState, dt: number, alert: number, phaseSeed = 0) {
  const a = Math.min(1, dt * 12);
  const root = rig.root;
  let roll = 0;
  let lift = 0;
  let face = -1; // <0 keep, else yaw
  rig.grounded = true;
  root.position.x = f.pos.x;
  root.position.z = f.pos.z;

  switch (f.action) {
    case 'ready': {
      rig.blendTo(basePose(f), a * 0.6);
      if (f.close && alert > 0) rig.blendTo(POSE.slip, a * alert);
      addIdle(rig, f.actionT, phaseSeed, 1 - alert);
      break;
    }
    case 'moving': {
      rig.blendTo(POSE.ready, a);
      if (f.moveSpeed > 0.4) addRunCycle(rig, f.actionT * 13 + phaseSeed, clamp(f.moveSpeed / 9, 0, 0.35));
      break;
    }
    case 'diving': {
      rig.blendTo(POSE.dive, Math.min(1, dt * 20));
      break;
    }
    case 'caught': {
      if (f.diveAmount > 0.5) rig.blendTo(POSE.dive, a);
      else if (f.actionT > 0.35) rig.blendTo(POSE.celebrate, a * 0.7);
      else rig.blendTo(POSE.ready, a);
      break;
    }
    case 'dropped': {
      if (f.actionT > 0.3 && f.diveAmount < 0.5) rig.blendTo(POSE.dejected, a * 0.6);
      else if (f.diveAmount >= 0.5) rig.blendTo(POSE.dive, a);
      break;
    }
    case 'chasing': {
      rig.setPose({});
      const k = clamp(f.moveSpeed / 6.5, 0, 1);
      if (k > 0.05) addRunCycle(rig, f.actionT * 11.5 + phaseSeed, k);
      else rig.blendTo(POSE.stand, 1);
      const dx = f.moveTo.x - f.pos.x;
      const dz = f.moveTo.z - f.pos.z;
      if (Math.hypot(dx, dz) > 0.3) face = Math.atan2(dx, dz);
      break;
    }
    case 'holding':
      rig.blendTo(POSE.stand, a * 0.5);
      break;
    case 'appeal':
      rig.blendTo(POSE.appeal, Math.min(1, dt * 14));
      lift = Math.max(0, Math.sin(Math.min(1, f.actionT / 0.45) * Math.PI)) * 0.16;
      break;
    case 'celebrate':
      rig.blendTo(POSE.celebrate, a * 0.6);
      lift = Math.abs(Math.sin(f.actionT * 7)) * 0.08 * clamp(1.6 - f.actionT, 0, 1);
      break;
    case 'dejected':
      rig.blendTo(POSE.dejected, a * 0.4);
      break;
  }

  // dive: roll the whole body over towards the ball and carry it along the dive line
  const d = f.diveAmount;
  if (d > 0 && (f.action === 'diving' || f.action === 'caught' || f.action === 'dropped')) {
    const yaw = root.rotation.y;
    // component of the dive along the fielder's left (+X in rig space)
    const lx = Math.cos(yaw) * f.diveDir.x - Math.sin(yaw) * f.diveDir.z;
    roll = -Math.sign(lx || 1) * d * 1.35;
    root.position.x += f.diveDir.x * d * 1.0;
    root.position.z += f.diveDir.z * d * 1.0;
    rig.grounded = false;
    lift = -0.95 + (1 - d) * 0.95 + 0.34 * d + Math.sin(d * Math.PI) * 0.12;
  }
  root.rotation.z = damp(root.rotation.z, roll, 22, dt);
  if (face >= 0 || face < -0.5) {
    if (face > -0.5) root.rotation.y = dampAngle(root.rotation.y, face, 10, dt);
  }
  rig.apply(lift);

  if (f.hasHandTarget && f.action !== 'celebrate' && f.action !== 'dejected' && f.action !== 'appeal') {
    const w = f.action === 'caught' && f.actionT > 0.35 && f.diveAmount < 0.5 ? 0 : 1;
    if (w > 0) {
      root.updateMatrixWorld(true);
      _t.copy(f.handTarget);
      rig.reachHands(_t, w, f.role === 'keeper' ? 0.06 : 0.05);
    }
  }
}

function dampAngle(cur: number, target: number, lambda: number, dt: number): number {
  let d = target - cur;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return cur + d * (1 - Math.exp(-lambda * dt));
}

/** yaw that makes a rig at (x,z) face the point (tx,tz) */
export function yawTowards(x: number, z: number, tx: number, tz: number): number {
  return Math.atan2(tx - x, tz - z);
}
