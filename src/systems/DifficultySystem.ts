import { CFG, Difficulty } from '../core/Config';
import { Rng, clamp, lerp } from '../core/Rng';
import { DELIVERY_TYPES, DeliveryType } from '../physics/DeliveryGenerator';

export interface DeliveryPlan {
  type: DeliveryType;
  speedKmh: number;
  seam: number;
  swingScale: number;
}

const WEIGHTS: Record<Difficulty, Partial<Record<DeliveryType, number>>> = {
  practice: { straight: 4, good: 3, full: 2, off: 1, leg: 1 },
  easy: { straight: 3, good: 4, full: 3, off: 2, leg: 1.5, short: 1, yorker: 0.6, outswing: 0.6, inswing: 0.6 },
  medium: { straight: 2, good: 4, full: 2.5, off: 3, leg: 1.5, short: 2, yorker: 1.5, outswing: 2, inswing: 2 },
  hard: { straight: 1, good: 3, full: 2, off: 3, leg: 1.5, short: 2.5, yorker: 2.5, outswing: 3, inswing: 3 },
};

function pickType(rng: Rng, d: Difficulty, last: DeliveryType | null): DeliveryType {
  const w = WEIGHTS[d];
  let total = 0;
  for (const t of DELIVERY_TYPES) total += (w[t] ?? 0) * (t === last ? 0.45 : 1);
  let r = rng.next() * total;
  for (const t of DELIVERY_TYPES) {
    r -= (w[t] ?? 0) * (t === last ? 0.45 : 1);
    if (r <= 0) return t;
  }
  return 'good';
}

/** Chooses what the bowler sends down next: variety and pace ramp with the level, never the outcome. */
export class DifficultySystem {
  private last: DeliveryType | null = null;

  plan(rng: Rng, level: Difficulty): DeliveryPlan {
    const [lo, hi] = CFG.bowling.speeds[level];
    const type = pickType(rng, level, this.last);
    this.last = type;
    let speed = rng.range(lo, hi);
    if (type === 'yorker') speed = Math.min(hi, speed + 4);
    return {
      type,
      speedKmh: Math.round(speed),
      seam: level === 'hard' ? 0.8 : level === 'medium' ? 0.4 : 0,
      swingScale: level === 'hard' ? 1.2 : level === 'medium' ? 1 : 0.7,
    };
  }

  /** survival: a continuous ramp from gentle to genuinely quick over ~40 balls */
  planSurvival(rng: Rng, ballsFaced: number): DeliveryPlan {
    const p = clamp(ballsFaced / 40, 0, 1);
    const level: Difficulty = p < 0.2 ? 'easy' : p < 0.6 ? 'medium' : 'hard';
    const type = ballsFaced < 2 ? 'straight' : pickType(rng, level, this.last);
    this.last = type;
    const centre = lerp(78, 132, p);
    return { type, speedKmh: Math.round(centre + rng.range(-6, 6)), seam: p * 0.9, swingScale: 0.7 + p * 0.6 };
  }

  reset() {
    this.last = null;
  }
}
