/**
 * Every number the ball physics uses, in one place. Units: metres, kilograms, seconds
 * (angles in radians, spin in radians per second).
 */
export type PitchType = 'hard' | 'green' | 'dusty';

export interface PitchSurface {
  /** fraction of the downward speed that comes back up after the bounce */
  restitution: number;
  /** fraction of the forward (along-the-ground) speed the ball keeps through the bounce */
  forwardKeep: number;
  /** how much of the bowler's seam movement the surface allows (1 = full sideways kick) */
  seamGrip: number;
  /** fraction of the spinning ball's surface speed that turns into sideways / forward speed */
  spinGrip: number;
}

export const PHYS = {
  /** fixed simulation step, independent of the frame rate */
  dt: 1 / 240,
  /** most physics steps run in one rendered frame before time is dropped (avoids a spiral on slow phones) */
  maxStepsPerFrame: 60,
  /** gravitational acceleration */
  gravity: 9.81,
  /** air density at sea level, 15 C */
  airDensity: 1.225,
  /** mass of the ball (laws: 155.9 g to 163 g) */
  ballMass: 0.156,
  /** radius of the ball (laws: 22.4 cm to 22.9 cm around) */
  ballRadius: 0.036,
  /** air drag coefficient of the ball */
  dragCoefficient: 0.45,

  /** largest sideways (swing) force coefficient, reached by a new ball at the best seam angle */
  swingMax: 0.14,
  /** seam angle to the line of flight that swings most; more or less angle swings less */
  swingPeakSeamAngle: (20 * Math.PI) / 180,
  /** seam angle a bowler uses for a normal swinging delivery */
  swingSeamAngle: (11 * Math.PI) / 180,
  /** normal swing starts to fade above this speed ... */
  swingFadeStart: 38,
  /** ... and is gone at this speed */
  swingFadeEnd: 46,
  /** share of normal swing lost by a fully worn ball (wear = 1) */
  swingWearLoss: 0.8,
  /** largest reverse-swing coefficient (worn ball, high pace); it pushes the opposite way */
  reverseSwingMax: 0.1,
  /** wear at which reverse swing begins, and at which it is complete (0 = new, 1 = very old) */
  reverseWearStart: 0.5,
  reverseWearFull: 0.9,
  /** speed at which reverse swing begins, and at which it is complete */
  reverseSpeedStart: 34,
  reverseSpeedFull: 40,
  /** wear of the ball used when a match does not say otherwise */
  defaultWear: 0.1,

  /** lift coefficient per unit of spin ratio (surface speed of the spinning ball / speed through the air) */
  liftPerSpinRatio: 1.0,
  /** largest lift coefficient spin can produce */
  liftMax: 0.3,
  /** time for spin to decay to 37% in flight */
  spinDecayTime: 8,
  /** backspin a seam bowler puts on the ball */
  bowlerBackspin: 100,
  /** backspin of a ball hit in the air at full pace (scaled down for softer hits) */
  shotBackspin: 70,

  /** how the pitch plays; chosen per match */
  pitch: {
    /** rolled, dry and fast: steep bounce, keeps its pace, little sideways movement */
    hard: { restitution: 0.56, forwardKeep: 0.95, seamGrip: 0.6, spinGrip: 0.12 },
    /** live grass: normal bounce, grips the seam */
    green: { restitution: 0.52, forwardKeep: 0.91, seamGrip: 1.0, spinGrip: 0.16 },
    /** dry and crumbling: low and slow, turns for the spinners */
    dusty: { restitution: 0.44, forwardKeep: 0.84, seamGrip: 0.5, spinGrip: 0.3 },
  } as Record<PitchType, PitchSurface>,
  /** pitch used when a match does not say otherwise */
  defaultPitch: 'green' as PitchType,
  /** sideways speed of the largest seam deviation off the pitch, before the surface's seamGrip */
  seamDeviation: 0.35,

  /** outfield grass: fraction of downward speed returned ... */
  outfieldRestitution: 0.45,
  /** ... and fraction of forward speed kept per bounce */
  outfieldForwardKeep: 0.91,
  /** a rebound slower than this turns into rolling */
  rollBelowSpeed: 0.7,
  /** deceleration of a ball rolling on the outfield */
  rollDecel: 3.2,
  /** deceleration of a ball rolling on the pitch */
  pitchRollDecel: 2.0,
  /** a rolling ball slower than this stops */
  stopSpeed: 0.05,

  /** radius of a batting pad around the shin, for the ball/pad collision */
  padRadius: 0.075,
  /** fraction of speed (along the contact normal) a pad gives back */
  padRestitution: 0.25,
  /** fraction of sliding speed kept when the ball glances off a pad */
  padSlideKeep: 0.6,
  /** fraction of speed the ball keeps after breaking the stumps */
  stumpSpeedKeep: 0.28,
};

/** reference area of the ball */
export const BALL_AREA = Math.PI * PHYS.ballRadius * PHYS.ballRadius;
/** aerodynamic force per (coefficient x speed squared), divided by mass: 0.5 * rho * A / m */
export const AERO_K = (0.5 * PHYS.airDensity * BALL_AREA) / PHYS.ballMass;
/** drag deceleration per speed squared */
export const DRAG_K = AERO_K * PHYS.dragCoefficient;

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/**
 * Sideways force coefficient for a seam tilted `seamAngle` from the line of flight.
 * Positive pushes the ball to the seam's side; a worn ball at pace reverses.
 */
export function swingCoefficient(seamAngle: number, speed: number, wear: number): number {
  const a = Math.abs(seamAngle);
  if (a < 1e-5) return 0;
  const peak = PHYS.swingPeakSeamAngle;
  const shape = a <= peak ? Math.sin(((a / peak) * Math.PI) / 2) : Math.max(0, 1 - (a - peak) / peak);
  const normal = PHYS.swingMax * (1 - PHYS.swingWearLoss * wear) * (1 - smooth(PHYS.swingFadeStart, PHYS.swingFadeEnd, speed));
  const reverse = PHYS.reverseSwingMax * smooth(PHYS.reverseWearStart, PHYS.reverseWearFull, wear) * smooth(PHYS.reverseSpeedStart, PHYS.reverseSpeedFull, speed);
  return Math.sign(seamAngle) * shape * (normal - reverse);
}
