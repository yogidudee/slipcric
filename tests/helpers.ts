import { DeliverySim } from '../src/core/DeliverySim';
import { CFG, Hand } from '../src/core/Config';
import { DeliveryType, generateDelivery } from '../src/physics/DeliveryGenerator';

export interface PlayOpts {
  type?: DeliveryType;
  speed?: number;
  seed?: number;
  hand?: Hand;
  /** aim so the ball strikes the blade at this local position */
  lx?: number;
  ly?: number;
  /** or put the bat at an absolute target */
  target?: { x: number; y: number };
  force?: 'catch' | 'drop' | null;
  assist?: number;
  setup?: (sim: DeliverySim) => void;
}

export function play(o: PlayOpts = {}): DeliverySim {
  const sim = new DeliverySim(o.seed ?? 7);
  sim.setHand(o.hand ?? 1);
  sim.assist = o.assist ?? 1;
  sim.forceCatch = o.force ?? null;
  const speed = o.speed ?? 95;
  sim.prepare(speed);
  const spec = generateDelivery({ type: o.type ?? 'straight', speedKmh: speed, hand: sim.hand, rng: sim.rng });
  sim.release(spec);
  if (o.target) sim.setBatTarget(o.target.x, o.target.y);
  else {
    const aim = { x: 0, y: 0 };
    sim.solveAim(o.lx ?? 0, o.ly ?? CFG.bat.sweetY, aim);
    sim.setBatTarget(aim.x, aim.y);
  }
  o.setup?.(sim);
  sim.fastForward();
  return sim;
}
