import type { BallState } from './BallPhysics';
import { isOnPitch } from './BallPhysics';
import { PHYS } from './PhysicsSettings';

/**
 * Ground contact. Up and forward speed are handled separately: the surface returns a share of
 * the downward speed and lets the ball keep a share of its speed along the ground. On the
 * pitch the seam can kick the ball sideways and spin turns it; low rebounds become rolling.
 * Called with the ball exactly at the touch point.
 */
export function resolveGroundContact(b: BallState): void {
  const r = PHYS.ballRadius;
  const v = b.vel;
  const onPitch = isOnPitch(b.pos.x, b.pos.z);
  const surf = PHYS.pitch[b.pitch];
  const e = onPitch ? surf.restitution : PHYS.outfieldRestitution;
  const keep = onPitch ? surf.forwardKeep : PHYS.outfieldForwardKeep;

  v.y = -v.y * e;
  v.x *= keep;
  v.z *= keep;
  if (onPitch) {
    // the spinning ball's surface grips: side spin turns it, back spin holds it up, top spin hurries it on
    v.x -= surf.spinGrip * r * b.spin.z;
    v.z += surf.spinGrip * r * b.spin.x;
    // seam movement happens once, when the upright seam first bites
    if (b.bounces === 0 && b.seamDv !== 0) v.x += b.seamDv * surf.seamGrip;
  }
  b.bounces++;
  b.justBounced = true;
  b.seamAngle = 0;
  // the ground leaves the ball rolling forwards
  b.spin.set((v.z / r) * 0.6, 0, (-v.x / r) * 0.6);

  if (v.y < PHYS.rollBelowSpeed) {
    v.y = 0;
    b.pos.y = r;
    b.rolling = true;
  }
}
