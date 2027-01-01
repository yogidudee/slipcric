import { Vector3 } from 'three';
import { CFG, Hand } from './Config';
import { Rng } from './Rng';
import { BallState, copyBall, createBall, deflectOffPad, setBackspin, stepBall, sweepCapsule } from '../physics/BallPhysics';
import { PHYS } from '../physics/PhysicsSettings';
import {
  BatContact,
  BatPose,
  clampBatTarget,
  computeBatPose,
  createBatPose,
  createContact,
  distanceToFace,
  isOutsideEdge,
  sweepBat,
} from '../physics/BatCollision';
import { contactQuality } from '../physics/ContactQuality';
import { ShotResult, SwingIntent, computeShot, shotBackspin } from '../physics/ShotPhysics';
import { DeliverySpec, applySpecToBall } from '../physics/DeliveryGenerator';
import { StumpsState, breakWicket, createStumps, resetStumps, stepStumps, sweepStumps } from '../physics/WicketPhysics';
import {
  CatchPlan,
  ChasePlan,
  FielderState,
  beginCatch,
  beginChase,
  createFielders,
  placeField,
  FIELD_BOX,
  planCatch,
  planChase,
  planKeeperTake,
  resetFielder,
  updateCatch,
  updateChase,
} from '../systems/CatchingSystem';

export type OutcomeType =
  | 'six'
  | 'four'
  | 'runs'
  | 'dot'
  | 'playmiss'
  | 'bowled'
  | 'caught'
  | 'notout';

export type EdgeKind = 'outside' | 'inside' | 'top' | 'bottom';

export interface Outcome {
  type: OutcomeType;
  runs: number;
  wicket: boolean;
  dismissal: '' | 'bowled' | 'played_on' | 'caught_behind' | 'caught_slip' | 'caught_field';
  headline: string;
  detail: string;
  quality: number;
  hit: boolean;
  region: string;
  lx: number;
  ly: number;
  edge: EdgeKind | '';
  feather: boolean;
  dropped: boolean;
  appeal: '' | 'out' | 'notout';
  /** for an appeal: did the ball really touch the bat? (what a DRS review finds) */
  edgeReal: boolean;
  fielder: string;
  speedKmh: number;
  distance: number;
}

export type SimEvent =
  | { type: 'bounce'; x: number; z: number; speed: number; pitch: boolean }
  | { type: 'contact'; quality: number; kind: string; edge: EdgeKind | ''; feather: boolean; region: string }
  | { type: 'miss' }
  | { type: 'pad' }
  | { type: 'stumps'; playedOn: boolean }
  | { type: 'catchPlanned'; plan: CatchPlan }
  | { type: 'keeperTake' }
  | { type: 'caught'; fielder: FielderState; dive: boolean }
  | { type: 'dropped'; fielder: FielderState }
  | { type: 'appeal'; out: boolean }
  | { type: 'decision'; out: boolean }
  | { type: 'boundary'; runs: 4 | 6 }
  | { type: 'crowdCatch' }
  | { type: 'fielded'; fielder: FielderState }
  | { type: 'dead'; outcome: Outcome };

/** height of the grandstand surface at a given radius from the middle (shared with the stadium mesh) */
export function standHeight(rad: number): number {
  if (rad < 69.5) return 0;
  if (rad < 71) return 2.2;
  if (rad < 85) return 2.2 + (rad - 71) * 0.5; // lower tier
  if (rad < 96) return 12.4 + (rad - 85) * 0.6; // middle tier, above the hospitality level
  if (rad < 109) return 22 + (rad - 96) * 0.78; // upper tier
  return 36;
}

const _pose = createBatPose();
const _probe = createBall();
const _tmp = new Vector3();
const _pn = new Vector3();
const _mv = new Vector3();
const _aim = { x: 0, y: 0 };

/**
 * One delivery, simulated with a fixed timestep and no rendering dependencies.
 * The game layer feeds it the bat target every step and reads state/events back;
 * the automated tests drive exactly the same code headlessly.
 */
export class DeliverySim {
  hand: Hand = 1;
  rng: Rng;
  /** the umpire's coin: deliberately independent of the delivery seed (pure luck) */
  luck: () => number = Math.random;
  /** undefined = automatic stroke, null = swing required but none made, else the swing */
  swingIntent: SwingIntent | null | undefined = undefined;
  assist = 1;
  ball: BallState = createBall();
  stumps: StumpsState = createStumps(0);
  fielders: FielderState[] = createFielders();
  pose: BatPose = createBatPose();
  batX = CFG.bat.neutralX;
  batY = CFG.bat.neutralY;

  phase: 'idle' | 'flight' | 'post' | 'dead' = 'idle';
  time = 0;
  spec: DeliverySpec | null = null;
  contact: BatContact | null = null;
  private contactBuf = createContact();
  quality = 0;
  shot: ShotResult | null = null;
  edge: EdgeKind | '' = '';
  feather = false;
  missed = false;
  /** seconds until the ball reaches the bat face (drives the automatic stroke) */
  timeToContact = Infinity;
  contactTime = -1;
  contactPoint = new Vector3();
  outcome: Outcome | null = null;
  events: SimEvent[] = [];
  catchPlan: CatchPlan | null = null;
  chasePlan: ChasePlan | null = null;
  forceCatch: 'catch' | 'drop' | null = null;
  dropped = false;
  private droppedBy: FielderState | null = null;
  private pending: Outcome | null = null;
  private linger = 0;
  private postTime = 0;
  private boundaryDone = false;
  private appealWait = -1;
  private appealOut = false;
  private appealReal = false;
  private closeMiss = false;

  constructor(seed = 1) {
    this.rng = new Rng(seed);
    placeField(this.fielders, this.hand, 90);
    computeBatPose(this.batX, this.batY, this.hand, this.pose);
  }

  get keeper(): FielderState {
    return this.fielders[0];
  }

  setHand(hand: Hand) {
    this.hand = hand;
  }

  setBatTarget(x: number, y: number) {
    clampBatTarget(x, y, this.hand, _aim);
    this.batX = _aim.x;
    this.batY = _aim.y;
    computeBatPose(this.batX, this.batY, this.hand, this.pose);
  }

  /** reset everything for a new ball; the ball stays "held" until release() */
  prepare(speedKmh: number) {
    this.phase = 'idle';
    this.time = 0;
    this.contact = null;
    this.quality = 0;
    this.shot = null;
    this.edge = '';
    this.feather = false;
    this.missed = false;
    this.timeToContact = Infinity;
    this.contactTime = -1;
    this.outcome = null;
    this.pending = null;
    this.events.length = 0;
    this.catchPlan = null;
    this.chasePlan = null;
    this.dropped = false;
    this.droppedBy = null;
    this.linger = 0;
    this.postTime = 0;
    this.boundaryDone = false;
    this.appealWait = -1;
    this.closeMiss = false;
    this.ball.held = true;
    this.ball.stopped = false;
    this.ball.rolling = false;
    this.ball.vel.set(0, 0, 0);
    resetStumps(this.stumps);
    placeField(this.fielders, this.hand, speedKmh);
  }

  release(spec: DeliverySpec) {
    this.spec = spec;
    applySpecToBall(spec, this.ball);
    this.phase = 'flight';
    this.time = 0;
    this.padHit = false;
  }

  /** where the current trajectory will cross the batting plane */
  predictArrival(out: { x: number; y: number; t: number }): boolean {
    if (this.phase !== 'flight' || this.ball.held) return false;
    copyBall(this.ball, _probe);
    const dt = 1 / 240;
    let t = 0;
    while (t < 3) {
      stepBall(_probe, dt);
      t += dt;
      if (_probe.pos.z >= CFG.bat.planeZ) {
        const f = (CFG.bat.planeZ - _probe.prev.z) / (_probe.pos.z - _probe.prev.z || 1);
        out.x = _probe.prev.x + (_probe.pos.x - _probe.prev.x) * f;
        out.y = _probe.prev.y + (_probe.pos.y - _probe.prev.y) * f;
        out.t = t;
        return true;
      }
      if (_probe.stopped) return false;
    }
    return false;
  }

  /**
   * Bat target that would make the ball strike the blade at local (lx, ly).
   * Used by the developer autopilot and the tests - never by normal play.
   */
  solveAim(lx: number, ly: number, out: { x: number; y: number }): boolean {
    const arr = { x: 0, y: 0, t: 0 };
    if (!this.predictArrival(arr)) return false;
    let tx = arr.x;
    let ty = arr.y;
    const r = CFG.world.ballRadius;
    for (let i = 0; i < 6; i++) {
      clampBatTarget(tx, ty, this.hand, _aim);
      computeBatPose(_aim.x, _aim.y, this.hand, _pose);
      copyBall(this.ball, _probe);
      let t = 0;
      while (t < 3 && distanceToFace(_probe.pos, _pose) > r) {
        stepBall(_probe, 1 / 480);
        t += 1 / 480;
      }
      _tmp.subVectors(_probe.pos, _pose.origin);
      const ex = _tmp.dot(_pose.X) - lx;
      const ey = _tmp.dot(_pose.Y) + CFG.bat.sweetY - ly;
      // move the bat so the error vanishes (X/Y are nearly the world axes for small errors)
      tx = _aim.x + ex * _pose.X.x + ey * _pose.Y.x;
      ty = _aim.y + ex * _pose.X.y + ey * _pose.Y.y;
    }
    clampBatTarget(tx, ty, this.hand, out);
    return true;
  }

  /** the striker's pads as capsules (knee -> ankle, world space); the game refreshes them every frame */
  pads: { a: Vector3; b: Vector3 }[] = [];
  private padHit = false;

  /** continuous ball-v-pad test for the step just taken; true when the ball struck a pad */
  private checkPads(): boolean {
    if (this.padHit || this.pending) return false;
    const b = this.ball;
    if (b.held || b.pos.z < -2.5 || b.prev.z > 1.5) return false;
    for (const p of this.pads) {
      const t = sweepCapsule(b.prev, b.pos, p.a, p.b, PHYS.padRadius, _pn);
      if (t < 0) continue;
      b.pos.lerpVectors(b.prev, b.pos, t);
      deflectOffPad(b, _pn);
      this.padHit = true;
      this.events.push({ type: 'pad' });
      return true;
    }
    return false;
  }

  step(dt: number) {
    if (this.phase === 'idle' || this.phase === 'dead') return;
    this.time += dt;
    const b = this.ball;

    if (this.phase === 'flight') {
      stepBall(b, dt);
      if (b.justBounced) this.pushBounce();
      if (!this.missed) {
        const r = CFG.world.ballRadius;
        const closing = -b.vel.dot(this.pose.Z);
        const dist = distanceToFace(b.pos, this.pose) - r;
        this.timeToContact = closing > 1 ? dist / closing : Infinity;
        const c = sweepBat(b.prev, b.pos, this.pose, this.contactBuf);
        if (c) {
          this.onContact(c);
          return;
        }
        if (this.checkPads()) {
          // beaten and struck on the pad: the ball drops dead in front of the stumps
          this.missed = true;
          this.timeToContact = -1e-3;
          this.contactTime = this.time;
          this.events.push({ type: 'miss' });
          this.finish(this.makeOutcome('playmiss', 0, false, '', 'DOT BALL', 'Struck on the pad'), 0.9);
          return;
        }
        if (dist < -0.14) {
          this.missed = true;
          this.timeToContact = -1e-3;
          this.contactTime = this.time;
          this.events.push({ type: 'miss' });
          // beaten by a whisker? that is what gets a bowler appealing for a catch behind
          _mv.subVectors(b.pos, this.pose.origin);
          const mx = Math.abs(_mv.dot(this.pose.X));
          const my = _mv.dot(this.pose.Y) + CFG.bat.sweetY;
          this.closeMiss = mx < CFG.bat.halfWidth + r + 0.09 && my > -0.05 && my < CFG.bat.bladeLength + 0.15;
          const take = planKeeperTake(b, this.keeper);
          if (take) {
            this.catchPlan = take;
            beginCatch(take);
          }
        }
      } else {
        if (this.checkPads()) {
          this.catchPlan = null;
          this.finish(this.makeOutcome('playmiss', 0, false, '', 'DOT BALL', 'Struck on the pad'), 0.9);
          return;
        }
        this.afterBat(dt);
      }
      return;
    }

    // post-contact
    this.postTime += dt;
    stepBall(b, dt);
    if (b.justBounced) this.pushBounce();
    this.checkPads();
    this.afterBat(dt);
  }

  /** everything that can happen once the ball is past (or off) the bat */
  private afterBat(dt: number) {
    const b = this.ball;
    stepStumps(this.stumps, dt);
    for (const f of this.fielders) f.actionT += dt;

    if (this.appealWait >= 0) {
      this.appealWait -= dt;
      if (this.appealWait < 0) this.resolveAppeal();
    }

    if (this.pending) {
      // the result is known - let the moment breathe, then end the delivery
      if (this.chasePlan && !this.boundaryDone) updateChase(this.chasePlan, b, dt);
      else if (this.chasePlan) updateChase(this.chasePlan, b, dt);
      this.checkStandCollision();
      this.checkNets();
      this.linger -= dt;
      if (this.linger <= 0 && this.appealWait < 0) this.die();
      return;
    }

    // wicket
    if (!this.stumps.broken && Math.abs(b.pos.z) < 0.5 && !b.held) {
      const hit = sweepStumps(b.prev, b.pos, 0);
      if (hit >= 0) {
        const playedOn = !!this.contact;
        breakWicket(this.stumps, hit, b.vel, b.pos.y);
        b.vel.multiplyScalar(PHYS.stumpSpeedKeep);
        b.vel.x += (b.pos.x - (hit - 1) * CFG.world.stumpOffset) * 30;
        b.vel.y = Math.abs(b.vel.y) * 0.5 + 0.6;
        this.catchPlan = null;
        this.events.push({ type: 'stumps', playedOn });
        this.finish(
          this.makeOutcome('bowled', 0, true, playedOn ? 'played_on' : 'bowled', 'BOWLED', playedOn ? (this.edge === 'outside' ? 'Thin edge on to the stumps' : 'Dragged on to the stumps') : 'Missed it - the ball hit the stumps'),
          1.25,
        );
        return;
      }
    }

    // catch / keeper take
    if (this.catchPlan && !this.catchPlan.done) {
      const plan = this.catchPlan;
      if (updateCatch(plan, b, dt)) {
        plan.done = true;
        this.resolveCatch(plan);
        if (this.pending) return;
      }
    } else if (this.chasePlan) {
      if (updateChase(this.chasePlan, b, dt)) {
        const f = this.chasePlan.fielder;
        b.held = true;
        b.vel.set(0, 0, 0);
        f.action = 'holding';
        f.actionT = 0;
        this.events.push({ type: 'fielded', fielder: f });
        this.finishFielded(this.postTime);
        return;
      }
    }

    // boundary
    if (this.contact && !this.boundaryDone) {
      const rad = Math.hypot(b.pos.x, b.pos.z - CFG.world.fieldCenterZ);
      const B = FIELD_BOX;
      if (B.on ? Math.abs(b.pos.x) >= B.hw - 0.15 || b.pos.z <= B.z1 + 0.15 || b.pos.z >= B.z0 - 0.15 : rad >= CFG.world.boundaryRadius) {
        this.boundaryDone = true;
        const six = b.bounces === 0 && !b.rolling;
        this.events.push({ type: 'boundary', runs: six ? 6 : 4 });
        const dist = this.distanceFromBat();
        if (six) {
          this.finish(this.makeOutcome('six', 6, false, '', 'SIX', FIELD_BOX.on ? 'Into the net on the full' : this.quality >= CFG.contact.six ? 'Perfect middle' : 'All the way'), FIELD_BOX.on ? 1.3 : 2.4);
        } else {
          const o = this.makeOutcome('four', 4, false, '', 'FOUR', FIELD_BOX.on ? 'Along the turf into the net' : this.edge ? 'Edged away to the rope' : this.dropped ? 'Dropped, and it runs away' : 'Timed through the gap');
          o.distance = dist;
          this.finish(o, 0.9);
        }
        return;
      }
    }

    // a missed ball that the keeper could not reach
    if (!this.contact && this.missed && !this.catchPlan && b.pos.z > this.keeper.pos.z + 3) {
      this.finish(this.makeOutcome('playmiss', 0, false, '', 'DOT BALL', 'Beaten - through to the keeper'), 0.2);
      return;
    }

    // soft shots end as soon as the ball has clearly died
    if (this.contact && this.shot && (this.shot.kind === 'weak' || this.shot.kind === 'toe')) {
      const sp = b.vel.length();
      if (this.postTime > 0.9 && (sp < 2.2 || this.postTime > 1.7)) {
        this.finish(this.makeOutcome('dot', 0, false, '', 'DOT BALL', this.shot.kind === 'toe' ? 'Jammed out off the toe' : 'Defended'), 0.35);
        return;
      }
    }

    if (this.postTime > 14 || (b.stopped && !this.chasePlan && !this.catchPlan)) {
      this.finishFielded(this.postTime);
    }
  }

  private pushBounce() {
    const b = this.ball;
    this.events.push({
      type: 'bounce',
      x: b.pos.x,
      z: b.pos.z,
      speed: b.vel.length(),
      pitch: Math.abs(b.pos.x) < CFG.world.pitchHalfWidth && b.pos.z > -21 && b.pos.z < 1.5,
    });
  }

  private onContact(c: BatContact) {
    const b = this.ball;
    this.contact = c;
    this.contactTime = this.time;
    this.timeToContact = 0;
    b.pos.copy(c.point);
    this.contactPoint.copy(c.point);
    this.quality = contactQuality(c, this.assist);
    if (c.isEdge) {
      const lateral = Math.abs(this.pose.X.x) > 0.6;
      if (lateral) this.edge = isOutsideEdge(c, this.pose, this.hand) ? 'outside' : 'inside';
      else this.edge = this.pose.X.y * c.edgeSide > 0 ? 'top' : 'bottom';
      this.feather = c.tau >= CFG.contact.featherTau;
    }
    const live = this.fielders;
    this.shot = computeShot(c, this.quality, b.vel, this.pose, this.hand, this.rng, live.map((f) => f.pos), b.vel, this.swingIntent);
    b.bounces = 0;
    b.rolling = false;
    b.seamAngle = 0;
    b.seamDv = 0;
    setBackspin(b, b.vel.y > 1 ? shotBackspin(this.shot.speed) : -20);
    this.phase = 'post';
    this.postTime = 0;
    this.events.push({
      type: 'contact',
      quality: this.quality,
      kind: this.shot.kind,
      edge: this.edge,
      feather: this.feather,
      region: c.region,
    });

    // the ball starts on the ground side of things for defensive pushes
    if (b.pos.y <= CFG.world.ballRadius + 0.001 && b.vel.y < 0) b.vel.y = 0;

    if (this.shot.kind === 'four') this.steerFour();

    const plan = planCatch(b, this.fielders, this.rng, this.forceCatch);
    if (plan) {
      this.catchPlan = plan;
      beginCatch(plan);
      this.events.push({ type: 'catchPlanned', plan });
    } else this.startChase(null);
  }

  /**
   * Excellent contact is a guaranteed boundary in arcade mode: the batsman "places" the
   * ball by picking the nearest line (within 30 degrees) that no fielder can cut off.
   */
  private steerFour() {
    const b = this.ball;
    const vx = b.vel.x;
    const vz = b.vel.z;
    const probeRng = new Rng(1);
    for (const deg of [0, 6, -6, 12, -12, 18, -18, 24, -24, 30, -30]) {
      const a = (deg * Math.PI) / 180;
      b.vel.x = vx * Math.cos(a) - vz * Math.sin(a);
      b.vel.z = vx * Math.sin(a) + vz * Math.cos(a);
      if (b.vel.z > -3) continue; // keep it in front of square
      if (planCatch(b, this.fielders, probeRng, 'catch')) continue;
      const chase = planChase(b, this.fielders, null);
      if (chase && chase.hopeless) {
        if (this.shot) this.shot.azimuthDeg = (Math.atan2(b.vel.x * this.hand, -b.vel.z) * 180) / Math.PI;
        return;
      }
    }
    b.vel.x = vx;
    b.vel.z = vz;
  }

  private startChase(exclude: FielderState | null) {
    if (this.shot && (this.shot.kind === 'weak' || this.shot.kind === 'toe')) return;
    const chase = planChase(this.ball, this.fielders, exclude);
    if (chase) {
      this.chasePlan = chase;
      beginChase(chase);
    }
  }

  private resolveCatch(plan: CatchPlan) {
    const b = this.ball;
    const f = plan.fielder;
    if (plan.willCatch) {
      b.held = true;
      b.vel.set(0, 0, 0);
      b.pos.copy(plan.point);
      f.action = 'caught';
      f.actionT = 0;
      f.hasHandTarget = true;
      f.handTarget.copy(plan.point);
      if (plan.isTake) {
        this.events.push({ type: 'keeperTake' });
        if (this.closeMiss && this.luck() < 0.6) {
          // nothing on it, but they go up anyway - and umpires get these wrong
          this.appealReal = false;
          this.appealOut = this.luck() < 0.4;
          this.appealWait = 1.5;
          this.events.push({ type: 'appeal', out: this.appealOut });
          for (const g of this.fielders) if (g.close || g.role === 'bowler') if (g !== f) (g.action = 'appeal'), (g.actionT = 0);
          this.pending = this.makeOutcome('playmiss', 0, false, '', 'NOT OUT', '');
          this.linger = 0.9;
          return;
        }
        this.finish(this.makeOutcome('playmiss', 0, false, '', 'DOT BALL', 'Beaten - through to the keeper'), 0.45);
        return;
      }
      this.events.push({ type: 'caught', fielder: f, dive: plan.dive });
      if (this.feather && f.role === 'keeper') {
        // faint nick: the bowler goes up, and the umpire's finger is pure luck
        this.appealReal = true;
        this.appealOut = this.luck() < CFG.fielding.appealOutChance;
        this.appealWait = 1.5;
        this.events.push({ type: 'appeal', out: this.appealOut });
        for (const g of this.fielders) if (g.close || g.role === 'bowler') if (g !== f) (g.action = 'appeal'), (g.actionT = 0);
        // placeholder so the delivery waits for the decision
        this.pending = this.makeOutcome('notout', 0, false, '', 'NOT OUT', '');
        this.linger = 0.9;
        return;
      }
      const dis = f.role === 'keeper' ? 'caught_behind' : f.role.startsWith('slip') || f.role === 'gully' ? 'caught_slip' : 'caught_field';
      const o = this.makeOutcome('caught', 0, true, dis, 'CAUGHT', `${plan.dive ? 'Diving catch' : 'Taken'} by ${f.name.toLowerCase()}`);
      o.fielder = f.name;
      for (const g of this.fielders) if (g !== f && g.close) (g.action = 'celebrate'), (g.actionT = 0);
      this.finish(o, 1.3);
    } else {
      // spilled: the ball pops out of the hands and carries on under physics
      this.dropped = true;
      this.droppedBy = f;
      f.action = 'dropped';
      f.actionT = 0;
      f.hasHandTarget = false;
      const sp = b.vel.length();
      b.vel.multiplyScalar(0.2);
      b.vel.x += this.rng.range(-1, 1) * 1.2;
      b.vel.z += this.rng.range(-0.4, 0.8) * 1.2;
      b.vel.y = 1.2 + Math.min(1.5, sp * 0.05);
      b.spin.multiplyScalar(0.4);
      this.events.push({ type: 'dropped', fielder: f });
      this.catchPlan = null;
      this.startChaseForce(f);
    }
  }

  private startChaseForce(exclude: FielderState) {
    const chase = planChase(this.ball, this.fielders, exclude);
    if (chase) {
      this.chasePlan = chase;
      beginChase(chase);
    }
  }

  private resolveAppeal() {
    const f = this.keeper;
    this.events.push({ type: 'decision', out: this.appealOut });
    if (this.appealOut) {
      const o = this.makeOutcome('caught', 0, true, 'caught_behind', 'OUT', this.appealReal ? 'Feathered behind - the umpire raises the finger' : 'Given out caught behind');
      o.appeal = 'out';
      o.edgeReal = this.appealReal;
      o.fielder = f.name;
      this.pending = o;
      for (const g of this.fielders) if (g.close || g.role === 'bowler') (g.action = 'celebrate'), (g.actionT = 0);
    } else {
      const o = this.makeOutcome(this.appealReal ? 'notout' : 'playmiss', 0, false, '', 'NOT OUT', this.appealReal ? 'Faint edge - the umpire is unmoved' : 'Beaten - the appeal is turned down');
      o.appeal = 'notout';
      o.edgeReal = this.appealReal;
      this.pending = o;
      for (const g of this.fielders) if (g.close || g.role === 'bowler') (g.action = 'dejected'), (g.actionT = 0);
    }
    this.linger = 1.2;
  }

  private finishFielded(T: number) {
    const kind = this.shot?.kind ?? 'weak';
    let runs = T < 2.0 ? 0 : T < 4.3 ? 1 : T < 6.4 ? 2 : 3;
    if (kind === 'weak' || kind === 'toe') runs = 0;
    if (kind === 'popup') runs = Math.min(runs, 1);
    let detail: string;
    if (this.dropped) detail = `Dropped by ${this.droppedBy?.name.toLowerCase() ?? 'the fielder'}`;
    else if (this.edge) detail = this.edge === 'outside' ? 'Outside edge, safe' : this.edge === 'inside' ? 'Inside edge, safe' : 'Edged, safe';
    else if (runs === 0) detail = kind === 'good' ? 'Straight to the fielder' : 'No run';
    else detail = `Worked away for ${runs}`;
    const head = this.dropped ? 'DROPPED' : runs > 0 ? `${runs} RUN${runs > 1 ? 'S' : ''}` : 'DOT BALL';
    this.finish(this.makeOutcome(runs > 0 ? 'runs' : 'dot', runs, false, '', head, detail), 0.4);
  }

  /** nylon nets: the ball dies against them and drops */
  private checkNets() {
    const B = FIELD_BOX;
    const b = this.ball;
    if (!B.on || b.held) return;
    const p = b.pos;
    if (p.y > B.h + 0.5) return; // cleared the top of the net
    if (Math.abs(p.x) > B.hw - 0.1) {
      p.x = Math.sign(p.x) * (B.hw - 0.1);
      b.vel.x *= -0.12;
      b.vel.z *= 0.35;
      b.vel.y *= 0.5;
    }
    if (p.z < B.z1 + 0.1 || p.z > B.z0 - 0.1) {
      p.z = p.z < 0 ? B.z1 + 0.1 : B.z0 - 0.1;
      b.vel.z *= -0.12;
      b.vel.x *= 0.35;
      b.vel.y *= 0.5;
    }
  }

  private checkStandCollision() {
    const b = this.ball;
    if (b.held || b.stopped) return;
    const rad = Math.hypot(b.pos.x, b.pos.z - CFG.world.fieldCenterZ);
    if (rad < 67.2) return;
    const h = standHeight(rad);
    const wall = rad >= 67.3 && rad < 69.5 && b.pos.y < 1.05; // advertising boards
    if (wall || b.pos.y <= h + 0.3) {
      b.vel.set(0, 0, 0);
      b.stopped = true;
      if (this.pending && this.pending.type === 'six') {
        this.pending.distance = this.distanceFromBat();
        this.events.push({ type: 'crowdCatch' });
        this.linger = Math.min(this.linger, 0.7);
      }
    }
  }

  private distanceFromBat(): number {
    return Math.hypot(this.ball.pos.x - this.contactPoint.x, this.ball.pos.z - this.contactPoint.z);
  }

  private makeOutcome(
    type: OutcomeType,
    runs: number,
    wicket: boolean,
    dismissal: Outcome['dismissal'],
    headline: string,
    detail: string,
  ): Outcome {
    const c = this.contact;
    return {
      type,
      runs,
      wicket,
      dismissal,
      headline,
      detail,
      quality: c ? this.quality : 0,
      hit: !!c,
      region: c ? c.region : 'miss',
      lx: c ? c.lx : 0,
      ly: c ? c.ly : 0,
      edge: this.edge,
      feather: this.feather,
      dropped: this.dropped,
      appeal: '',
      edgeReal: false,
      fielder: '',
      speedKmh: this.spec?.speedKmh ?? 0,
      distance: c ? this.distanceFromBat() : 0,
    };
  }

  private finish(o: Outcome, linger: number) {
    this.pending = o;
    this.linger = linger;
  }

  private die() {
    const o = this.pending!;
    if (o.type !== 'six' && o.type !== 'four' && o.hit) o.distance = this.distanceFromBat();
    this.outcome = o;
    this.phase = 'dead';
    this.events.push({ type: 'dead', outcome: o });
  }

  /** run the rest of the delivery instantly (skip button / time cap / tests) */
  fastForward(maxSeconds = 30) {
    const dt = 1 / CFG.timing.physicsHz;
    let t = 0;
    while (this.phase !== 'dead' && this.phase !== 'idle' && t < maxSeconds) {
      this.step(dt);
      t += dt;
    }
    if (this.phase !== 'dead' && this.phase !== 'idle') {
      this.pending = this.pending ?? this.makeOutcome('dot', 0, false, '', 'DOT BALL', '');
      this.die();
    }
  }

  resetFielders() {
    for (const f of this.fielders) resetFielder(f);
  }
}
