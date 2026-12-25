import { describe, expect, it } from 'vitest';
import { Vector3 } from 'three';
import { CFG } from '../src/core/Config';
import { Rng } from '../src/core/Rng';
import { DELIVERY_TYPES, generateDelivery } from '../src/physics/DeliveryGenerator';
import { computeBatPose, createBatPose, createContact, sweepBat } from '../src/physics/BatCollision';
import { contactQuality } from '../src/physics/ContactQuality';
import { createBall } from '../src/physics/BallPhysics';
import { createFielders, placeField, planCatch } from '../src/systems/CatchingSystem';
import { ScoringSystem } from '../src/systems/ScoringSystem';
import { play } from './helpers';

const S = CFG.bat.sweetY;
const HW = CFG.bat.halfWidth;

describe('contact outcomes follow the geometry', () => {
  it('perfect middle is always a six', () => {
    for (let seed = 1; seed <= 25; seed++) {
      const sim = play({ seed, lx: 0, ly: S });
      expect(sim.contact, `seed ${seed}`).not.toBeNull();
      expect(sim.quality).toBeGreaterThanOrEqual(97);
      expect(sim.outcome!.type).toBe('six');
      expect(sim.outcome!.runs).toBe(6);
    }
  });

  it('perfect middle is a six for every delivery type and for left-handers', () => {
    for (const type of DELIVERY_TYPES) {
      if (type === 'yorker') continue; // a yorker arrives below the reachable sweet spot
      for (const hand of [1, -1] as const) {
        const sim = play({ seed: 11, type, hand, lx: 0, ly: S });
        expect(sim.outcome!.type, `${type} hand ${hand} q=${sim.quality}`).toBe('six');
      }
    }
  });

  it('slightly off-centre contact is a four, not an edge', () => {
    for (let seed = 1; seed <= 15; seed++) {
      const sim = play({ seed, lx: 0.026, ly: S });
      expect(sim.contact!.isEdge).toBe(false);
      expect(sim.quality).toBeGreaterThanOrEqual(88);
      expect(sim.quality).toBeLessThan(97);
      expect(sim.outcome!.type).toBe('four');
    }
  });

  it('outer-middle contact scores 0-3 runs along the ground', () => {
    const sim = play({ seed: 3, lx: HW * 0.78, ly: S });
    expect(sim.contact!.isEdge).toBe(false);
    expect(sim.quality).toBeGreaterThanOrEqual(70);
    expect(sim.quality).toBeLessThan(88);
    expect(['runs', 'dot']).toContain(sim.outcome!.type);
    expect(sim.outcome!.runs).toBeLessThanOrEqual(3);
  });

  it('a middled ball is never turned into an edge by chance', () => {
    for (let seed = 1; seed <= 200; seed++) {
      const sim = play({ seed, lx: 0.01, ly: S + 0.02, type: DELIVERY_TYPES[seed % 7] === 'yorker' ? 'good' : DELIVERY_TYPES[seed % 7] });
      expect(sim.edge).toBe('');
      expect(sim.outcome!.wicket).toBe(false);
    }
  });

  it('outside edge flies behind square on the off side', () => {
    const pose = createBatPose();
    let behind = 0;
    for (let seed = 1; seed <= 30; seed++) {
      // ball centre beyond the off-side edge of the blade
      const probe = play({ seed, lx: 0, ly: S });
      computeBatPose(probe.batX, probe.batY, 1, pose);
      const side = pose.X.x > 0 ? 1 : -1;
      const sim = play({ seed, lx: side * (HW + 0.021), ly: S });
      expect(sim.contact!.isEdge, `seed ${seed}`).toBe(true);
      expect(sim.edge).toBe('outside');
      expect(sim.shot!.kind).toBe('edge');
      if (sim.shot!.azimuthDeg > 90) behind++;
    }
    expect(behind).toBe(30);
  });

  it('inside edge deflects to the leg side', () => {
    const pose = createBatPose();
    const probe = play({ seed: 5, lx: 0, ly: S });
    computeBatPose(probe.batX, probe.batY, 1, pose);
    const side = pose.X.x > 0 ? -1 : 1;
    const sim = play({ seed: 5, lx: side * (HW + 0.021), ly: S });
    expect(sim.edge).toBe('inside');
    expect(sim.shot!.azimuthDeg).toBeLessThan(0);
  });

  it('inside edge from outside off can drag on to the stumps', () => {
    let playedOn = 0;
    for (let seed = 1; seed <= 60; seed++) {
      const pose = createBatPose();
      const probe = play({ seed, type: 'off', lx: 0, ly: S });
      computeBatPose(probe.batX, probe.batY, 1, pose);
      const side = pose.X.x > 0 ? -1 : 1;
      for (const off of [HW + 0.008, HW + 0.016, HW + 0.024]) {
        const sim = play({ seed, type: 'off', lx: side * off, ly: S });
        if (sim.outcome!.dismissal === 'played_on') playedOn++;
      }
    }
    expect(playedOn).toBeGreaterThan(0);
  });

  it('toe contact is a weak jam, never a boundary', () => {
    const sim = play({ seed: 4, lx: 0, ly: 0.02 });
    expect(sim.contact!.region).toBe('toe');
    expect(sim.quality).toBeLessThanOrEqual(40);
    expect(sim.outcome!.runs).toBe(0);
  });

  it('complete miss outside off goes through to the keeper', () => {
    const sim = play({ seed: 9, type: 'off', target: { x: -0.5, y: 0.6 } });
    expect(sim.contact).toBeNull();
    expect(sim.missed).toBe(true);
    expect(sim.outcome!.type).toBe('playmiss');
    expect(sim.outcome!.wicket).toBe(false);
  });

  it('missing a straight ball is bowled', () => {
    let bowled = 0;
    for (let seed = 1; seed <= 20; seed++) {
      const sim = play({ seed, type: 'straight', speed: 110, target: { x: 0.6, y: 0.7 } });
      expect(sim.contact).toBeNull();
      if (sim.outcome!.dismissal === 'bowled') {
        bowled++;
        expect(sim.stumps.broken).toBe(true);
        expect(sim.stumps.bails[0].active).toBe(true);
      }
    }
    expect(bowled).toBeGreaterThanOrEqual(12); // some good-length balls legitimately bounce over
  });

  it('a 160 km/h ball cannot tunnel through the bat, even at 30 physics steps per second', () => {
    const pose = computeBatPose(0, 0.6, 1, createBatPose());
    const c = createContact();
    const p0 = new Vector3(0.005, 0.6, -1.7);
    const p1 = new Vector3(0.005, 0.6, -1.7 + 44.4 / 30);
    expect(sweepBat(p0, p1, pose, c)).not.toBeNull();
    expect(Math.abs(c.lx)).toBeLessThan(0.02);
    // and through the whole sim at top pace
    const sim = play({ seed: 2, speed: 158, lx: 0, ly: S });
    expect(sim.contact).not.toBeNull();
  });

  it('contact quality is a pure function of position (elliptical sweet spot)', () => {
    const c = createContact();
    const q = (lx: number, ly: number) => {
      c.lx = lx;
      c.ly = ly;
      c.isEdge = false;
      c.region = 'sweet';
      return contactQuality(c);
    };
    expect(q(0, S)).toBe(100);
    expect(q(HW * 0.29, S)).toBeGreaterThanOrEqual(97);
    expect(q(HW * 0.37, S)).toBeLessThan(97);
    // the ellipse is far more forgiving along the blade than across it
    expect(q(0, S + 0.05)).toBeGreaterThan(q(0.03, S));
    expect(q(0.03, S)).toBe(q(-0.03, S));
    // assistance enlarges the ellipse transparently
    c.lx = HW * 0.37;
    c.ly = S;
    expect(contactQuality(c, 1.25)).toBeGreaterThan(contactQuality(c, 1));
  });
});

describe('catching', () => {
  it('a regulation outside edge to the cordon is held when forced', () => {
    let caught = 0;
    let tried = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const pose = createBatPose();
      const probe = play({ seed, type: 'off', lx: 0, ly: S });
      computeBatPose(probe.batX, probe.batY, 1, pose);
      const side = pose.X.x > 0 ? 1 : -1;
      const sim = play({ seed, type: 'off', lx: side * (HW + 0.024), ly: S, force: 'catch' });
      if (!sim.events.some((e) => e.type === 'catchPlanned')) continue;
      tried++;
      if (sim.outcome!.type === 'caught') {
        caught++;
        expect(['caught_behind', 'caught_slip']).toContain(sim.outcome!.dismissal);
        expect(sim.ball.held).toBe(true);
      }
    }
    expect(tried).toBeGreaterThan(5);
    expect(caught).toBe(tried);
  });

  it('a forced drop spills the ball and play continues', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const pose = createBatPose();
      const probe = play({ seed, type: 'off', lx: 0, ly: S });
      computeBatPose(probe.batX, probe.batY, 1, pose);
      const side = pose.X.x > 0 ? 1 : -1;
      const sim = play({ seed, type: 'off', lx: side * (HW + 0.024), ly: S, force: 'drop' });
      if (!sim.events.some((e) => e.type === 'catchPlanned')) continue;
      expect(sim.dropped).toBe(true);
      expect(sim.outcome!.wicket).toBe(false);
      expect(sim.outcome!.dropped).toBe(true);
      return;
    }
    throw new Error('no catch chance generated');
  });

  it('an unreachable ball is never caught, even when a catch is forced', () => {
    const fielders = createFielders();
    placeField(fielders, 1, 100);
    const ball = createBall();
    ball.held = false;
    ball.drag = CFG.shot.dragK;
    // lofted over mid-wicket's head, 12 m up as it passes him
    ball.pos.set(0, 1, -1);
    ball.vel.set(-22, 17, -8);
    expect(planCatch(ball, fielders, new Rng(1), 'catch')).toBeNull();
    // squirted wide of gully along a line nobody can cover in time
    ball.pos.set(0, 0.5, -1);
    ball.vel.set(26, 1, 2);
    expect(planCatch(ball, fielders, new Rng(1), 'catch')).toBeNull();
  });

  it('a straightforward chance is held far more often than a diving one', () => {
    const fielders = createFielders();
    placeField(fielders, 1, 110);
    const slip = fielders[1];
    const ball = createBall();
    ball.held = false;
    const rng = new Rng(3);
    // straight at first slip, waist high
    ball.pos.set(slip.pos.x, 1.4, slip.pos.z - 10);
    ball.vel.set(0, 1, 24);
    const easy = planCatch(ball, fielders, rng)!;
    expect(easy.fielder).toBe(slip);
    expect(easy.dive).toBe(false);
    expect(easy.pCatch).toBeGreaterThan(0.8);
    // well wide of third slip: only a full-stretch dive gets there
    const kp = fielders[0];
    ball.pos.set(kp.pos.x - 2.5, 1.3, kp.pos.z - 9);
    ball.vel.set(0, 1, 26);
    const hard = planCatch(ball, fielders, rng);
    expect(hard).not.toBeNull();
    expect(hard!.dive).toBe(true);
    expect(hard!.pCatch).toBeLessThan(easy.pCatch - 0.2);
  });

  it('a feathered edge to the keeper goes to the umpire and luck decides', () => {
    let out = 0;
    let notout = 0;
    for (let seed = 1; seed <= 80; seed++) {
      const pose = createBatPose();
      const probe = play({ seed, type: 'off', lx: 0, ly: S });
      computeBatPose(probe.batX, probe.batY, 1, pose);
      const side = pose.X.x > 0 ? 1 : -1;
      const sim = play({ seed, type: 'off', speed: 105, lx: side * (CFG.bat.halfWidth + 0.0325), ly: S, force: 'catch' });
      if (!sim.feather) continue;
      if (sim.outcome!.appeal === 'out') out++;
      if (sim.outcome!.appeal === 'notout') notout++;
    }
    expect(out).toBeGreaterThan(5);
    expect(notout).toBeGreaterThan(5);
  });
});

describe('boundaries, deliveries and scoring', () => {
  it('four is along the ground, six clears the rope on the full', () => {
    const six = play({ seed: 8, lx: 0, ly: S });
    expect(six.events.some((e) => e.type === 'boundary' && e.runs === 6)).toBe(true);
    expect(six.outcome!.distance).toBeGreaterThan(55);
    const four = play({ seed: 8, lx: 0.027, ly: S });
    expect(four.events.some((e) => e.type === 'boundary' && e.runs === 4)).toBe(true);
  });

  it('every delivery type arrives inside the reachable batting window at every pace', () => {
    const rng = new Rng(99);
    for (const type of DELIVERY_TYPES) {
      for (const speed of [65, 85, 100, 120, 140]) {
        for (const hand of [1, -1] as const) {
          for (let i = 0; i < 8; i++) {
            const d = generateDelivery({ type, speedKmh: speed, hand, rng, seam: 0.5 });
            expect(d.arrivalY, `${type}@${speed}`).toBeGreaterThan(0.03);
            expect(d.arrivalY, `${type}@${speed}`).toBeLessThan(1.32);
            expect(Math.abs(d.arrivalX)).toBeLessThan(0.6);
            const v = d.vel.length() * 3.6;
            expect(Math.abs(v - speed)).toBeLessThan(2.5);
          }
        }
      }
    }
  });

  it('outside-off balls arrive on the off side for both hands; swing moves the right way', () => {
    const rng = new Rng(5);
    for (const hand of [1, -1] as const) {
      const off = generateDelivery({ type: 'off', speedKmh: 100, hand, rng });
      expect(off.arrivalX * hand).toBeGreaterThan(0.2);
      const out = generateDelivery({ type: 'outswing', speedKmh: 100, hand, rng });
      expect(out.swingAx * hand).toBeGreaterThan(0);
      const inn = generateDelivery({ type: 'inswing', speedKmh: 100, hand, rng });
      expect(inn.swingAx * hand).toBeLessThan(0);
    }
  });

  it('seeded deliveries are deterministic', () => {
    const a = play({ seed: 1234, type: 'outswing', lx: 0.03, ly: S });
    const b = play({ seed: 1234, type: 'outswing', lx: 0.03, ly: S });
    expect(a.outcome).toEqual(b.outcome);
    expect(a.spec!.vel.toArray()).toEqual(b.spec!.vel.toArray());
  });

  it('scoring: challenge ends after 12 balls or 3 wickets and tracks stats', () => {
    const s = new ScoringSystem();
    s.reset(12, 3);
    const mk = (over: Partial<any>) => ({
      type: 'dot', runs: 0, wicket: false, dismissal: '', headline: '', detail: '', quality: 0, hit: false, region: 'miss',
      lx: 0, ly: 0, edge: '', feather: false, dropped: false, appeal: '', fielder: '', speedKmh: 90, distance: 0, ...over,
    }) as any;
    s.record(mk({ type: 'six', runs: 6, quality: 100, hit: true, distance: 88 }));
    s.record(mk({ type: 'four', runs: 4, quality: 90, hit: true }));
    s.record(mk({ type: 'caught', wicket: true, quality: 12, hit: true, edge: 'outside' }));
    expect(s.runs).toBe(10);
    expect(s.balls).toBe(3);
    expect(s.wickets).toBe(1);
    expect(s.sixes).toBe(1);
    expect(s.fours).toBe(1);
    expect(s.edges).toBe(1);
    expect(s.perfect).toBe(1);
    expect(s.strikeRate).toBeCloseTo(333.3, 0);
    expect(s.avgQuality).toBeCloseTo((100 + 90 + 12) / 3, 1);
    expect(s.isOver).toBe(false);
    s.record(mk({ type: 'bowled', wicket: true }));
    s.record(mk({ type: 'bowled', wicket: true }));
    expect(s.isOver).toBe(true);
    s.reset(12, 3);
    for (let i = 0; i < 12; i++) s.record(mk({ runs: 1, type: 'runs' }));
    expect(s.isOver).toBe(true);
    expect(s.runs).toBe(12);
  });
});

describe('swing intent', () => {
  it('no swing blocks a middled ball; a swing sends it where the bat was swung', () => {
    const run = (intent: any) => {
      const sim = play({ seed: 11, lx: 0, ly: S, setup: (s) => (s.swingIntent = intent) });
      return sim;
    };
    const blocked = run(null);
    expect(blocked.shot!.kind).toBe('weak');
    const off = run({ dir: 1, power: 1 });
    const leg = run({ dir: -1, power: 1 });
    expect(off.shot!.kind).toBe('six');
    expect(off.shot!.azimuthDeg).toBeGreaterThan(30);
    expect(leg.shot!.azimuthDeg).toBeLessThan(-30);
  });
});

describe('swing power', () => {
  it('a gentle push on a middled ball is a tap along the ground, a full swing is six', () => {
    const run = (power: number) => play({ seed: 11, lx: 0, ly: S, setup: (s) => (s.swingIntent = { dir: 0.5, power }) });
    expect(run(0.1).shot!.kind).toBe('good');
    expect(run(0.45).shot!.kind).toBe('four');
    expect(run(0.9).shot!.kind).toBe('six');
    expect(run(0.1).outcome!.runs).toBeLessThanOrEqual(3);
  });
});

describe('appeals and DRS truth', () => {
  it('a near miss can be wrongly given out, and the outcome records there was no edge', () => {
    let seen = 0;
    for (let seed = 1; seed <= 8; seed++) {
      const probe = play({ seed, type: 'off', lx: 0, ly: S });
      const side = Math.sign(probe.pose.X.x) || 1;
      const sim = play({ seed, type: 'off', lx: side * (HW + CFG.world.ballRadius + 0.04), ly: S, setup: (s) => (s.luck = () => 0) });
      if (!sim.missed || sim.outcome!.type === 'bowled') continue;
      seen++;
      expect(sim.outcome!.appeal).toBe('out');
      expect(sim.outcome!.wicket).toBe(true);
      expect(sim.outcome!.edgeReal).toBe(false);
    }
    expect(seen).toBeGreaterThan(0);
  });
  it('a real feather given out is a real edge', () => {
    const probe = play({ seed: 2, type: 'off', lx: 0, ly: S });
    const side = Math.sign(probe.pose.X.x) || 1;
    const sim = play({ seed: 2, type: 'off', speed: 105, lx: side * (HW + 0.0325), ly: S, force: 'catch', setup: (s) => (s.luck = () => 0) });
    expect(sim.outcome!.appeal).toBe('out');
    expect(sim.outcome!.edgeReal).toBe(true);
  });
});

describe('scoop', () => {
  it('a middled scoop goes behind the wicket for six', () => {
    const sim = play({ seed: 11, lx: 0, ly: S, setup: (s) => (s.swingIntent = { dir: 0, power: 0.8, scoop: true }) });
    expect(Math.abs(sim.shot!.azimuthDeg)).toBeGreaterThan(130);
    expect(sim.outcome!.type).toBe('six');
  });
});
