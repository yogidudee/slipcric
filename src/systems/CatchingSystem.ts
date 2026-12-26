import { Vector3 } from 'three';
import { CFG, Hand } from '../core/Config';
import { Rng, clamp, lerp } from '../core/Rng';
import { BallState, copyBall, createBall, stepBall } from '../physics/BallPhysics';

export type FielderRole =
  | 'keeper'
  | 'slip1'
  | 'slip2'
  | 'slip3'
  | 'gully'
  | 'cover'
  | 'midoff'
  | 'midon'
  | 'midwicket'
  | 'fineleg'
  | 'bowler';

export type FielderAction =
  | 'ready'
  | 'moving'
  | 'diving'
  | 'caught'
  | 'dropped'
  | 'chasing'
  | 'holding'
  | 'appeal'
  | 'celebrate'
  | 'dejected';

/** Logical fielder: the character rig reads this state every frame to animate. */
export interface FielderState {
  role: FielderRole;
  name: string;
  close: boolean;
  home: Vector3;
  pos: Vector3;
  reaction: number;
  reach: number;
  speed: number;
  dive: number;
  skill: number;
  action: FielderAction;
  actionT: number;
  /** horizontal unit direction of a dive and how far into it (0..1) */
  diveDir: Vector3;
  diveAmount: number;
  /** where the hands should be (world), valid when hasHandTarget */
  handTarget: Vector3;
  hasHandTarget: boolean;
  moveFrom: Vector3;
  moveTo: Vector3;
  /** current horizontal speed, for the run cycle */
  moveSpeed: number;
}

const ROLE_NAME: Record<FielderRole, string> = {
  keeper: 'Wicketkeeper',
  slip1: 'First slip',
  slip2: 'Second slip',
  slip3: 'Third slip',
  gully: 'Gully',
  cover: 'Cover',
  midoff: 'Mid-off',
  midon: 'Mid-on',
  midwicket: 'Midwicket',
  fineleg: 'Fine leg',
  bowler: 'Bowler',
};

function mk(role: FielderRole, close: boolean): FielderState {
  const F = CFG.fielding;
  return {
    role,
    name: ROLE_NAME[role],
    close,
    home: new Vector3(),
    pos: new Vector3(),
    reaction: close ? F.closeReaction : role === 'bowler' ? 0.42 : F.reaction + 0.06,
    reach: F.reach,
    speed: close ? F.closeSpeed : role === 'bowler' ? 5.2 : F.runSpeed,
    dive: role === 'keeper' ? F.dive + 0.2 : close ? F.dive : F.dive - 0.2,
    skill: role === 'keeper' ? Math.min(0.98, F.skill + 0.02) : close ? F.skill - 0.02 : F.skill - 0.03,
    action: 'ready',
    actionT: 0,
    diveDir: new Vector3(1, 0, 0),
    diveAmount: 0,
    handTarget: new Vector3(),
    hasHandTarget: false,
    moveFrom: new Vector3(),
    moveTo: new Vector3(),
    moveSpeed: 0,
  };
}

export function createFielders(): FielderState[] {
  return [
    mk('keeper', true),
    mk('slip1', true),
    mk('slip2', true),
    mk('slip3', true),
    mk('gully', true),
    mk('cover', false),
    mk('midoff', false),
    mk('midon', false),
    mk('midwicket', false),
    mk('fineleg', false),
    mk('bowler', false),
  ];
}

/** Place the field. The cordon stands deeper for quicker bowling, as it does in a real match. */
/** set by a netted venue: the field is squeezed inside the box and the nets, not a rope, are the boundary */
export const FIELD_BOX = { on: false, hw: 14, z0: 9, z1: -42, h: 8 };

export function placeField(fielders: FielderState[], hand: Hand, speedKmh: number) {
  const kd = lerp(4.6, 10, clamp((speedKmh - 70) / 70, 0, 1));
  const P: Record<FielderRole, [number, number]> = {
    keeper: [0.28, kd],
    slip1: [1.6, kd + 0.55],
    slip2: [3.0, kd + 0.3],
    slip3: [4.4, kd - 0.1],
    gully: [6.6, kd * 0.5],
    cover: [23, -9],
    midoff: [11, -29],
    midon: [-11, -29],
    midwicket: [-25, -7],
    fineleg: [-21, 40],
    bowler: [0.85, -16.2],
  };
  for (const f of fielders) {
    const p = P[f.role];
    f.home.set(p[0] * (f.role === 'bowler' ? 1 : hand), 0, p[1]);
    if (FIELD_BOX.on && f.role !== 'bowler') {
      // same angle from the bat, pulled in until it stands a couple of metres off the net
      const zl = f.home.z > 0 ? FIELD_BOX.z0 - 2 : -(FIELD_BOX.z1 + 3);
      f.home.multiplyScalar(Math.min(1, (FIELD_BOX.hw - 2.2) / Math.max(0.01, Math.abs(f.home.x)), zl / Math.max(0.01, Math.abs(f.home.z))));
    }
    resetFielder(f);
  }
}

export function resetFielder(f: FielderState) {
  f.pos.copy(f.home);
  f.action = 'ready';
  f.actionT = 0;
  f.diveAmount = 0;
  f.hasHandTarget = false;
  f.moveSpeed = 0;
}

export interface CatchPlan {
  fielder: FielderState;
  /** seconds from planning until the ball reaches the hands */
  t: number;
  point: Vector3;
  difficulty: number;
  dive: boolean;
  pCatch: number;
  willCatch: boolean;
  /** a routine take by the keeper of a ball the batsman missed (not a dismissal) */
  isTake: boolean;
  elapsed: number;
  done: boolean;
}

const _b = createBall();
const _best: { diff: number; t: number; dive: boolean; x: number; y: number; z: number }[] = [];

/**
 * Predict the ball's flight and decide whether any fielder can physically get hands to it
 * before it bounces. A ball nobody can reach never becomes a catch; a regulation chance is
 * nearly always held; a full-stretch dive is spilled more often.
 */
export function planCatch(
  ball: BallState,
  fielders: FielderState[],
  rng: Rng,
  force: 'catch' | 'drop' | null = null,
  exclude: FielderState | null = null,
): CatchPlan | null {
  const F = CFG.fielding;
  copyBall(ball, _b);
  _b.held = false;
  const dt = 1 / 240;
  while (_best.length < fielders.length) _best.push({ diff: 9, t: 0, dive: false, x: 0, y: 0, z: 0 });
  for (let i = 0; i < fielders.length; i++) _best[i].diff = 9;
  const startBounces = _b.bounces;

  let t = 0;
  while (t < 7) {
    stepBall(_b, dt);
    t += dt;
    if (_b.bounces > startBounces || _b.rolling || _b.stopped) break;
    const h = _b.pos.y;
    if (h < F.catchMinY || h > F.catchMaxY) continue;
    const sp = _b.vel.length();
    for (let i = 0; i < fielders.length; i++) {
      const f = fielders[i];
      if (f === exclude) continue;
      const d = Math.hypot(_b.pos.x - f.pos.x, _b.pos.z - f.pos.z);
      if (d > 40) continue;
      const ta = t - f.reaction;
      let diff: number;
      let dive = false;
      if (ta <= 0.02) {
        // no time to react: only a ball arriving straight into the hands sticks
        if (d > f.reach * 0.45 || h > 1.9) continue;
        diff = 0.4;
      } else {
        const needed = Math.max(0, d - f.reach);
        const maxMove = ta * f.speed;
        if (needed <= maxMove) diff = 0.05 + (0.5 * needed) / (maxMove + 0.1);
        else if (needed <= maxMove + f.dive) {
          dive = true;
          diff = 0.45 + (0.5 * (needed - maxMove)) / f.dive;
        } else continue;
        if (ta < 0.2) diff += 0.12 * (1 - ta / 0.2);
      }
      // a ball that arrives in a blink is hard to hold however close it is
      diff += 0.5 * clamp((0.6 - t) / 0.6, 0, 1);
      if (h < 0.16) diff += 0.12;
      if (h > 2.0) diff += 0.12;
      if (sp > 28) diff += 0.08;
      const b = _best[i];
      if (diff < b.diff) {
        b.diff = diff;
        b.t = t;
        b.dive = dive;
        b.x = _b.pos.x;
        b.y = _b.pos.y;
        b.z = _b.pos.z;
      }
    }
  }

  let pick = -1;
  for (let i = 0; i < fielders.length; i++) {
    if (_best[i].diff > 5) continue;
    if (pick < 0 || _best[i].diff < _best[pick].diff - 1e-6) pick = i;
  }
  if (pick < 0) return null;
  const b = _best[pick];
  const f = fielders[pick];
  const pCatch = clamp(f.skill - 0.5 * Math.pow(Math.min(1, b.diff), 1.6), 0.12, 0.98);
  const roll = rng.next();
  const willCatch = force ? force === 'catch' : roll < pCatch;
  return {
    fielder: f,
    t: b.t,
    point: new Vector3(b.x, b.y, b.z),
    difficulty: Math.min(1, b.diff),
    dive: b.dive,
    pCatch,
    willCatch,
    isTake: false,
    elapsed: 0,
    done: false,
  };
}

/** The keeper gathering a ball that beat the bat. Returns null if it is out of his reach. */
export function planKeeperTake(ball: BallState, keeper: FielderState): CatchPlan | null {
  copyBall(ball, _b);
  _b.held = false;
  const dt = 1 / 240;
  let t = 0;
  const zTake = keeper.pos.z - 0.25;
  while (t < 4) {
    stepBall(_b, dt);
    t += dt;
    if (_b.stopped) break;
    if (_b.pos.z >= zTake) break;
  }
  if (_b.pos.z < zTake - 0.5) return null;
  const d = Math.abs(_b.pos.x - keeper.pos.x);
  const ta = Math.max(0, t - keeper.reaction);
  if (d > keeper.reach + ta * keeper.speed + keeper.dive || _b.pos.y > 2.5) return null;
  return {
    fielder: keeper,
    t,
    point: new Vector3(_b.pos.x, Math.max(_b.pos.y, 0.12), _b.pos.z),
    difficulty: 0.05,
    dive: d > keeper.reach + ta * keeper.speed,
    pCatch: 1,
    willCatch: true,
    isTake: true,
    elapsed: 0,
    done: false,
  };
}

/** Prepare a fielder to execute a plan: work out where the feet need to be. */
export function beginCatch(plan: CatchPlan) {
  const f = plan.fielder;
  f.moveFrom.copy(f.pos);
  const dx = plan.point.x - f.pos.x;
  const dz = plan.point.z - f.pos.z;
  const d = Math.hypot(dx, dz) || 1e-6;
  const ta = Math.max(0, plan.t - f.reaction);
  // feet travel as far as time allows; hands (and a dive) cover the rest
  const travel = Math.min(Math.max(0, d - f.reach * 0.55), ta * f.speed);
  f.moveTo.set(f.pos.x + (dx / d) * travel, 0, f.pos.z + (dz / d) * travel);
  f.diveDir.set(dx / d, 0, dz / d);
  f.action = 'moving';
  f.actionT = 0;
  f.diveAmount = 0;
}

/** Advance a fielder along his catch plan. Returns true on the step the ball arrives. */
export function updateCatch(plan: CatchPlan, ball: BallState, dt: number): boolean {
  const f = plan.fielder;
  plan.elapsed += dt;
  const moveStart = Math.min(f.reaction, plan.t * 0.5);
  const u = clamp((plan.elapsed - moveStart) / Math.max(0.05, plan.t - moveStart), 0, 1);
  const s = u * u * (3 - 2 * u);
  const px = f.pos.x;
  const pz = f.pos.z;
  f.pos.lerpVectors(f.moveFrom, f.moveTo, s);
  f.moveSpeed = Math.hypot(f.pos.x - px, f.pos.z - pz) / Math.max(dt, 1e-5);
  if (plan.dive) {
    const left = plan.t - plan.elapsed;
    f.diveAmount = clamp(1 - left / 0.3, 0, 1);
    if (f.diveAmount > 0) f.action = 'diving';
  }
  const left = plan.t - plan.elapsed;
  f.hasHandTarget = left < 0.55;
  if (f.hasHandTarget) {
    // hands go to where the ball will be, tracking the ball itself over the last metre
    const k = clamp(1 - left / 0.12, 0, 1);
    f.handTarget.lerpVectors(plan.point, ball.pos, k);
  }
  return plan.elapsed >= plan.t;
}

export interface ChasePlan {
  fielder: FielderState;
  t: number;
  point: Vector3;
  elapsed: number;
  /** the ball beats everyone to the rope; the fielder just gives chase */
  hopeless: boolean;
}

const _c = createBall();

/** Which fielder gets to a ball along the ground first, and when. */
export function planChase(ball: BallState, fielders: FielderState[], exclude: FielderState | null = null): ChasePlan | null {
  copyBall(ball, _c);
  _c.held = false;
  const dt = 1 / 120;
  const R = CFG.world.boundaryRadius;
  let t = 0;
  let bestF: FielderState | null = null;
  let hopeless = false;
  while (t < 14) {
    stepBall(_c, dt);
    t += dt;
    const rad = Math.hypot(_c.pos.x, _c.pos.z - CFG.world.fieldCenterZ);
    if (rad >= R) {
      hopeless = true;
      break;
    }
    if (_c.pos.y > 1.2) continue;
    for (const f of fielders) {
      if (f === exclude) continue;
      const d = Math.hypot(_c.pos.x - f.pos.x, _c.pos.z - f.pos.z);
      if (f.reaction + Math.max(0, d - 0.7) / f.speed <= t) {
        bestF = f;
        break;
      }
    }
    if (bestF) break;
    if (_c.stopped) {
      // dead ball in the open: nearest man walks in to collect
      let bd = 1e9;
      for (const f of fielders) {
        if (f === exclude) continue;
        const d = Math.hypot(_c.pos.x - f.pos.x, _c.pos.z - f.pos.z);
        if (d < bd) {
          bd = d;
          bestF = f;
        }
      }
      if (bestF) t = Math.max(t, bestF.reaction + bd / bestF.speed);
      break;
    }
  }
  if (!bestF) {
    // nobody intercepts: the closest fielder to the exit point chases for show
    let bd = 1e9;
    for (const f of fielders) {
      if (f === exclude || f.close) continue;
      const d = Math.hypot(_c.pos.x - f.pos.x, _c.pos.z - f.pos.z);
      if (d < bd) {
        bd = d;
        bestF = f;
      }
    }
    if (!bestF) return null;
    hopeless = true;
  }
  return { fielder: bestF, t, point: new Vector3(_c.pos.x, 0, _c.pos.z), elapsed: 0, hopeless };
}

export function beginChase(plan: ChasePlan) {
  const f = plan.fielder;
  f.moveFrom.copy(f.pos);
  f.moveTo.copy(plan.point);
  f.action = 'chasing';
  f.actionT = 0;
  f.hasHandTarget = false;
}

/** Returns true when the fielder has gathered the ball. */
export function updateChase(plan: ChasePlan, ball: BallState, dt: number): boolean {
  const f = plan.fielder;
  plan.elapsed += dt;
  if (plan.elapsed > f.reaction) {
    const dx = plan.point.x - f.pos.x;
    const dz = plan.point.z - f.pos.z;
    const d = Math.hypot(dx, dz);
    const step = Math.min(d, f.speed * dt);
    if (d > 1e-4) {
      f.pos.x += (dx / d) * step;
      f.pos.z += (dz / d) * step;
    }
    f.moveSpeed = step / Math.max(dt, 1e-5);
  }
  if (plan.hopeless) return false;
  const near = Math.hypot(ball.pos.x - f.pos.x, ball.pos.z - f.pos.z);
  f.hasHandTarget = near < 2.2;
  if (f.hasHandTarget) f.handTarget.copy(ball.pos);
  return plan.elapsed >= plan.t && near < 1.6 && ball.pos.y < 1.4;
}
