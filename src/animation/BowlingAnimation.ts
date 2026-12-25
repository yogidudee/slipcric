import { CharacterRig, POSE, Pose, addRunCycle, mixPose } from './CharacterRig';
import { smoothstep } from '../core/Rng';

/**
 * Fast bowler's action as key poses on a timeline measured in seconds relative to the
 * instant of release (t = 0). Run-up -> gather -> jump -> back-foot landing -> front-foot
 * landing -> arm comes over -> release -> follow-through -> recovery.
 */
interface Key {
  t: number;
  y: number; // extra height (the jump)
  pose: Pose;
}

const TAU = Math.PI * 2;

const KEYS: Key[] = [
  { t: -0.52, y: 0, pose: { spine: [0.2, 0, 0], shL: [-0.4, 0, 0.1], elL: [-1.3, 0, 0], shR: [0.3, 0, -0.1], elR: [-1.3, 0, 0], hipL: [-0.7, 0, 0], knL: [0.5, 0, 0], hipR: [0.5, 0, 0], knR: [0.9, 0, 0] } },
  {
    // gather and jump: ball comes up by the chin, front arm climbs
    t: -0.34,
    y: 0.24,
    pose: { hips: [0, -0.3, 0], chest: [0, -0.5, 0], spine: [-0.1, 0, 0], shL: [-2.3, 0, 0.1], elL: [-0.4, 0, 0], shR: [-0.9, 0, -0.1], elR: [-2.0, 0, 0], hipR: [-1.0, 0, 0], knR: [1.5, 0, 0], hipL: [0.25, 0, 0], knL: [0.6, 0, 0] },
  },
  {
    // back-foot landing: side-on, coiled, front arm high
    t: -0.18,
    y: 0.02,
    pose: { hips: [0, -0.7, 0], chest: [0, -0.6, 0], spine: [-0.22, 0, 0], neck: [0, 0.9, 0], shL: [-2.9, 0, 0.15], elL: [0, 0, 0], shR: [0.5, 0, -0.15], elR: [-0.1, 0, 0], hipR: [0.05, 0, 0], knR: [0.4, 0, 0], hipL: [-1.1, 0, 0], knL: [0.9, 0, 0] },
  },
  {
    // front-foot landing: braced front leg, bowling arm sweeping up behind
    t: -0.065,
    y: 0,
    pose: { hips: [0, -0.3, 0], chest: [0, -0.3, 0], spine: [0.02, 0, 0], neck: [0, 0.45, 0], shL: [-1.2, 0, 0.2], elL: [-1.2, 0, 0], shR: [2.2, 0, -0.1], elR: [0, 0, 0], hipL: [-0.62, 0, 0], knL: [0.06, 0, 0], hipR: [0.45, 0, 0], knR: [0.7, 0, 0] },
  },
  {
    // release: arm vertical, chest through, head level
    t: 0,
    y: 0,
    pose: { chest: [0, 0.15, 0], spine: [0.3, 0, 0], neck: [-0.25, 0, 0], shL: [0.5, 0, 0.2], elL: [-1.7, 0, 0], shR: [3.02, 0, -0.04], elR: [0, 0, 0], hipL: [-0.5, 0, 0], knL: [0.05, 0, 0], hipR: [0.55, 0, 0], knR: [0.9, 0, 0] },
  },
  {
    t: 0.15,
    y: 0,
    pose: { chest: [0, 0.6, 0], spine: [0.78, 0, 0], neck: [-0.55, 0, 0], shL: [1.0, 0, 0.2], elL: [-1.2, 0, 0], shR: [4.5, 0, 0.3], elR: [-0.1, 0, 0], hipL: [-0.1, 0, 0], knL: [0.3, 0, 0], hipR: [-0.95, 0, 0], knR: [1.2, 0, 0] },
  },
  {
    t: 0.4,
    y: 0,
    pose: { chest: [0, 0.2, 0], spine: [0.38, 0, 0], neck: [-0.3, 0, 0], shL: [-0.4, 0, 0.1], elL: [-1.0, 0, 0], shR: [5.9, 0, 0], elR: [-0.4, 0, 0], hipR: [-0.3, 0, 0], knR: [0.4, 0, 0], hipL: [0.4, 0, 0], knL: [0.6, 0, 0] },
  },
  { t: 0.85, y: 0, pose: { ...POSE.stand, shR: [TAU + 0.05, 0, -0.1], spine: [0.1, 0, 0] } },
];

const _mix: Pose = {};

/** pose the rig for time t (seconds relative to release). Returns the jump height. */
export function poseBowler(rig: CharacterRig, t: number, runPhase: number): number {
  if (t <= KEYS[0].t) {
    rig.setPose({});
    addRunCycle(rig, runPhase, 1);
    return Math.abs(Math.sin(runPhase)) * 0.05;
  }
  const last = KEYS[KEYS.length - 1];
  if (t >= last.t) {
    rig.setPose(POSE.stand);
    rig.add('spine', 0.1);
    return 0;
  }
  let i = 0;
  while (i < KEYS.length - 2 && t > KEYS[i + 1].t) i++;
  const a = KEYS[i];
  const b = KEYS[i + 1];
  const u = (t - a.t) / (b.t - a.t);
  // ease the slow phases, keep the arm speed linear through release
  const e = i === 0 || i >= 5 ? smoothstep(0, 1, u) : u;
  mixPose(a.pose, b.pose, e, _mix);
  rig.setPose(_mix);
  if (i === 0) {
    // run cycle fades out into the gather
    const w = 1 - smoothstep(0, 0.7, u);
    if (w > 0) addRunCycle(rig, runPhase, w * 0.5);
  }
  return a.y + (b.y - a.y) * e;
}
