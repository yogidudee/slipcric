import { CFG } from '../core/Config';
import { clamp } from '../core/Rng';
import { BatContact, sweetDistance } from './BatCollision';

/**
 * Contact quality 0-100 from the elliptical sweet-spot model.
 * Purely a function of where on the blade the ball centre struck - there is no dice roll.
 * `assist` > 1 transparently enlarges the ellipse (beginner assistance).
 */
export function contactQuality(c: BatContact, assist = 1): number {
  if (c.region === 'handle') return 8;
  if (c.isEdge) return Math.round(clamp(30 * (1 - c.tau), 0, 30));
  const e = sweetDistance(c.lx, c.ly, assist);
  let q = 100 * (1 - CFG.bat.qualityFalloff * e * e);
  if (c.region === 'toe') q = Math.min(q, 40);
  if (c.region === 'splice') q = Math.min(q, 35);
  return Math.round(clamp(q, 0, 100));
}

export type ContactTier = 'perfect' | 'excellent' | 'good' | 'weak' | 'poor';

export function tierOf(q: number): ContactTier {
  const c = CFG.contact;
  if (q >= c.six) return 'perfect';
  if (q >= c.four) return 'excellent';
  if (q >= c.good) return 'good';
  if (q >= c.weak) return 'weak';
  return 'poor';
}
