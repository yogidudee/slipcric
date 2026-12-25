import { Vector3 } from 'three';
import { CFG, Hand } from '../core/Config';
import { clamp, lerp } from '../core/Rng';

/**
 * Rigid pose of the bat at the instant of contact.
 * `origin` is the world position of the sweet-spot centre on the face.
 * Local axes: X across the blade, Y from toe to handle, Z = face normal (towards the bowler).
 * Blade-local coordinates used everywhere: lx across (0 = centre line), ly up from the toe.
 */
export interface BatPose {
  origin: Vector3;
  X: Vector3;
  Y: Vector3;
  Z: Vector3;
}

export function createBatPose(): BatPose {
  return { origin: new Vector3(), X: new Vector3(1, 0, 0), Y: new Vector3(0, 1, 0), Z: new Vector3(0, 0, -1) };
}

/** Clamp a requested sweet-spot target to the reachable batting window. */
export function clampBatTarget(x: number, y: number, hand: Hand, out: { x: number; y: number }) {
  const b = CFG.bat;
  const cx = b.neutralX * hand;
  out.x = clamp(x, cx - b.rangeX, cx + b.rangeX);
  out.y = clamp(y, b.minY, b.maxY);
  return out;
}

/**
 * The bat hangs from a virtual shoulder pivot: low targets give a near-vertical bat,
 * high targets swing it round to a cross-bat. The same function drives the visible
 * bat and the collision geometry, so they can never disagree.
 */
export function computeBatPose(tx: number, ty: number, hand: Hand, out: BatPose): BatPose {
  const b = CFG.bat;
  out.origin.set(tx, ty, b.planeZ);
  // keep the blade close to upright: only a fraction of the shoulder offset leans it
  let dx = (b.pivotX * hand - tx) * 0.3;
  let dy = Math.max(0.3, b.pivotY - ty);
  const len = Math.hypot(dx, dy);
  dx /= len;
  dy /= len;
  out.Y.set(dx, dy, b.backLean).normalize();
  // face normal: straight back down the pitch, made perpendicular to the blade axis
  const d = -out.Y.z;
  out.Z.set(-out.Y.x * d, -out.Y.y * d, -1 - out.Y.z * d).normalize();
  out.X.crossVectors(out.Y, out.Z).normalize();
  return out;
}

export type ContactRegion =
  | 'sweet'
  | 'innerMiddle'
  | 'outerMiddle'
  | 'upperBlade'
  | 'lowerBlade'
  | 'toe'
  | 'splice'
  | 'leftEdge'
  | 'rightEdge'
  | 'back'
  | 'handle'
  | 'miss';

export interface BatContact {
  /** fraction of the physics step at which contact happened */
  t: number;
  /** ball-centre position in blade coordinates at impact */
  lx: number;
  ly: number;
  region: ContactRegion;
  isEdge: boolean;
  /** sign of lx for an edge (in bat-local space) */
  edgeSide: number;
  /** 0 = thick edge, 1 = the faintest feather */
  tau: number;
  /** world position of the ball centre at impact */
  point: Vector3;
  /** world-space contact normal (bat -> ball) */
  normal: Vector3;
}

const EDGE_R = 0.02;
const _d0 = new Vector3();
const _d1 = new Vector3();

function toLocal(p: Vector3, pose: BatPose, out: Vector3): Vector3 {
  _d0.subVectors(p, pose.origin);
  return out.set(_d0.dot(pose.X), _d0.dot(pose.Y) + CFG.bat.sweetY, _d0.dot(pose.Z));
}

/** earliest t in [0,1] at which a moving 2D point enters a circle, or -1 */
function sweepCircle(x0: number, z0: number, x1: number, z1: number, cx: number, cz: number, R: number): number {
  const px = x0 - cx;
  const pz = z0 - cz;
  const dx = x1 - x0;
  const dz = z1 - z0;
  const c = px * px + pz * pz - R * R;
  if (c <= 0) return 0;
  const a = dx * dx + dz * dz;
  if (a < 1e-12) return -1;
  const b = 2 * (px * dx + pz * dz);
  const disc = b * b - 4 * a * c;
  if (disc < 0) return -1;
  const t = (-b - Math.sqrt(disc)) / (2 * a);
  return t >= 0 && t <= 1 ? t : -1;
}

const _l0 = new Vector3();
const _l1 = new Vector3();

/**
 * Swept-sphere test of the ball (moving p0 -> p1 during one physics step) against the bat.
 * The blade cross-section is a rounded slab; the handle is a cylinder. Because the test
 * is continuous, even a 160 km/h ball cannot tunnel through the blade between frames.
 */
export function sweepBat(p0: Vector3, p1: Vector3, pose: BatPose, out: BatContact): BatContact | null {
  const b = CFG.bat;
  const r = CFG.world.ballRadius;
  const l0 = toLocal(p0, pose, _l0);
  const l1 = toLocal(p1, pose, _l1);
  // only balls approaching the face from the front
  if (l0.z < -EDGE_R || l1.z > r + 1e-6) return null;

  const core = b.halfWidth - EDGE_R;
  const R = EDGE_R + r;
  let tBest = -1;

  // flat face
  if (l0.z >= r && l1.z < r) {
    const t = (l0.z - r) / (l0.z - l1.z);
    const x = l0.x + (l1.x - l0.x) * t;
    if (Math.abs(x) <= core) tBest = t;
  } else if (l0.z < r && Math.abs(l0.x) <= core) {
    tBest = 0;
  }
  // rounded edges
  for (let s = -1; s <= 1; s += 2) {
    const t = sweepCircle(l0.x, l0.z, l1.x, l1.z, s * core, -EDGE_R, R);
    if (t >= 0 && (tBest < 0 || t < tBest)) {
      const x = l0.x + (l1.x - l0.x) * t;
      if (x * s >= core) tBest = t;
    }
  }

  if (tBest >= 0) {
    const lx = l0.x + (l1.x - l0.x) * tBest;
    const ly = l0.y + (l1.y - l0.y) * tBest;
    if (ly >= -r * 0.5 && ly <= b.bladeLength) {
      return fillContact(out, tBest, lx, ly, p0, p1, pose, false);
    }
  }

  // handle (cylinder along the blade axis, above the shoulders)
  const tH = sweepCircle(l0.x, l0.z, l1.x, l1.z, 0, -EDGE_R, b.handleRadius + r);
  if (tH >= 0) {
    const ly = l0.y + (l1.y - l0.y) * tH;
    if (ly > b.bladeLength && ly <= b.bladeLength + b.handleLength) {
      const lx = l0.x + (l1.x - l0.x) * tH;
      return fillContact(out, tH, lx, ly, p0, p1, pose, true);
    }
  }
  return null;
}

/** normalised elliptical distance from the sweet-spot centre (1 = edge of the scoring ellipse) */
export function sweetDistance(lx: number, ly: number, assist = 1): number {
  const b = CFG.bat;
  const dy = ly - b.sweetY;
  const by = (dy >= 0 ? b.sweetByUp : b.sweetByDown) * assist;
  return Math.hypot(lx / (b.sweetAx * assist), dy / by);
}

function fillContact(
  out: BatContact,
  t: number,
  lx: number,
  ly: number,
  p0: Vector3,
  p1: Vector3,
  pose: BatPose,
  handle: boolean,
): BatContact {
  const b = CFG.bat;
  const r = CFG.world.ballRadius;
  out.t = t;
  out.lx = lx;
  out.ly = ly;
  out.point.lerpVectors(p0, p1, t);
  out.isEdge = false;
  out.edgeSide = 0;
  out.tau = 0;

  const edgeStart = b.halfWidth - b.edgeBand;
  const ax = Math.abs(lx);
  if (handle) {
    out.region = 'handle';
    out.normal.copy(pose.Z);
    return out;
  }
  if (ax > edgeStart) {
    // edge: the further out the ball centre, the finer the touch
    const tau = clamp((ax - edgeStart) / (b.halfWidth + r - edgeStart), 0, 1);
    const side = lx > 0 ? 1 : -1;
    const nz = lerp(0.62, 0.02, Math.pow(tau, 0.55));
    const nx = Math.sqrt(1 - nz * nz);
    out.isEdge = true;
    out.edgeSide = side;
    out.tau = tau;
    out.region = side > 0 ? 'rightEdge' : 'leftEdge';
    out.normal.copy(pose.Z).multiplyScalar(nz).addScaledVector(pose.X, nx * side).normalize();
    return out;
  }
  out.normal.copy(pose.Z);
  const e = sweetDistance(lx, ly);
  if (ly < b.toeZone) out.region = 'toe';
  else if (ly > b.shoulderZone) out.region = 'splice';
  else if (e <= 0.316) out.region = 'sweet';
  else if (e <= 0.632) out.region = 'innerMiddle';
  else if (e <= 1.0) out.region = 'outerMiddle';
  else out.region = ly > b.sweetY ? 'upperBlade' : 'lowerBlade';
  return out;
}

export function createContact(): BatContact {
  return {
    t: 0,
    lx: 0,
    ly: 0,
    region: 'miss',
    isEdge: false,
    edgeSide: 0,
    tau: 0,
    point: new Vector3(),
    normal: new Vector3(),
  };
}

/** signed distance of a world point in front of the bat face plane (ball-centre touching = ballRadius) */
export function distanceToFace(p: Vector3, pose: BatPose): number {
  _d1.subVectors(p, pose.origin);
  return _d1.dot(pose.Z);
}

/**
 * Is an edge the OUTSIDE edge (away from the batsman's body, towards the slips)?
 * Decided from where the struck edge sits in the world, not from a label.
 */
export function isOutsideEdge(c: BatContact, pose: BatPose, hand: Hand): boolean {
  return pose.X.x * c.edgeSide * hand > 0;
}
