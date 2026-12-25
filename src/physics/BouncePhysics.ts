import { CFG } from '../core/Config';
import type { BallState } from './BallPhysics';
import { isOnPitch } from './BallPhysics';

/**
 * Ground contact response. The pitch is hard and fast (high restitution, some pace
 * taken off); the outfield is softer. Low rebounds turn into rolling.
 */
export function resolveGroundContact(b: BallState): void {
  const r = CFG.world.ballRadius;
  const v = b.vel;
  const onPitch = isOnPitch(b.pos.x, b.pos.z);
  const e = onPitch ? b.pitchRestitution : CFG.ball.outfieldRestitution;
  const loss = onPitch ? b.pitchFriction : CFG.ball.outfieldBounceLoss;

  // reflect the penetration so energy is not silently lost at low frame rates
  b.pos.y = r + (r - b.pos.y) * e;
  v.y = -v.y * e;
  v.x *= 1 - loss;
  v.z *= 1 - loss;
  if (b.bounces === 0 && b.seamDv !== 0) v.x += b.seamDv;
  b.bounces++;
  b.justBounced = true;
  b.spinRate = Math.hypot(v.x, v.z) / r;
  b.spinAxis.set(v.z, 0, -v.x).normalize();

  if (v.y < 0.7) {
    v.y = 0;
    b.pos.y = r;
    b.rolling = true;
  }
}
