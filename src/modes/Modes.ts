import { Difficulty } from '../core/Config';
import { Rng } from '../core/Rng';
import { DeliveryType } from '../physics/DeliveryGenerator';
import { DeliveryPlan, DifficultySystem } from '../systems/DifficultySystem';
import type { ScoringSystem } from '../systems/ScoringSystem';
import type { Settings } from '../systems/Storage';

export type ModeId = 'practice' | 'challenge' | 'survival';

export interface GameMode {
  id: ModeId;
  title: string;
  maxBalls: number;
  maxWickets: number;
  /** practice aids (sweet spot overlay, landing marker) allowed */
  aids: boolean;
  next(rng: Rng, score: ScoringSystem, s: Settings): DeliveryPlan;
}

const diff = new DifficultySystem();
export const resetDifficulty = () => diff.reset();

/** Unlimited balls, no dismissal, pick the pace and the delivery. */
export const PracticeMode: GameMode = {
  id: 'practice',
  title: 'Practice',
  maxBalls: Infinity,
  maxWickets: Infinity,
  aids: true,
  next(rng, _score, s) {
    if (s.practiceType && s.practiceType !== 'random') {
      return { type: s.practiceType as DeliveryType, speedKmh: Math.round(s.practiceSpeed + rng.range(-2, 2)), seam: 0, swingScale: 1 };
    }
    const p = diff.plan(rng, 'practice');
    p.speedKmh = Math.round(s.practiceSpeed + rng.range(-4, 4));
    return p;
  },
};

/** 12 balls, 3 wickets, as many as you can. */
export const ChallengeMode: GameMode = {
  id: 'challenge',
  title: '12 Ball Challenge',
  maxBalls: 12,
  maxWickets: 3,
  aids: false,
  next(rng, score, s) {
    // the last four balls step up one level: the death overs
    const order: Difficulty[] = ['easy', 'medium', 'hard'];
    let i = Math.max(0, order.indexOf(s.challengeLevel));
    if (score.balls >= 8) i = Math.min(2, i + 1);
    return diff.plan(rng, order[i]);
  },
};

/** One wicket. It keeps getting quicker. */
export const SurvivalMode: GameMode = {
  id: 'survival',
  title: 'Survival',
  maxBalls: Infinity,
  maxWickets: 1,
  aids: false,
  next(rng, score) {
    return diff.planSurvival(rng, score.balls);
  },
};

export const MODES: Record<ModeId, GameMode> = { practice: PracticeMode, challenge: ChallengeMode, survival: SurvivalMode };
