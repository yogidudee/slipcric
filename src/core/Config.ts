/**
 * Central tuning table. Everything a designer would want to tweak lives here.
 * Units are SI (metres, seconds, m/s) unless stated otherwise.
 *
 * World frame: +Y up. The pitch runs along Z. The striker's stumps are at the
 * origin, the bowler's stumps at z = -20.12. The batsman looks down -Z, so +X is
 * the OFF side for a right-hander (`hand = +1`) and the leg side for a left-hander.
 */
export const CFG = {
  world: {
    g: 9.81,
    pitchLength: 20.12,
    pitchHalfWidth: 1.525,
    creaseDist: 1.22,
    stumpHeight: 0.711,
    stumpRadius: 0.0175,
    stumpOffset: 0.0968, // centre of off/leg stump from middle (overall wicket width 22.86 cm)
    ballRadius: 0.036,
    ballMass: 0.16,
    boundaryRadius: 65,
    fieldCenterZ: -10.06,
  },

  bat: {
    halfWidth: 0.058, // gameplay blade: a little wider than a real 10.8 cm bat so tilt control is fair
    bladeLength: 0.56,
    handleLength: 0.29,
    handleRadius: 0.017,
    /** distance of the sweet-spot centre above the toe */
    sweetY: 0.19,
    /** elliptical sweet-spot model: semi-axes at which normalised distance e = 1 */
    sweetAx: 0.058,
    sweetByUp: 0.2,
    sweetByDown: 0.13,
    /** quality = 100 * (1 - falloff * e^2) */
    qualityFalloff: 0.3,
    /** ball-centre band inside the blade edge that already counts as an edge */
    edgeBand: 0.008,
    toeZone: 0.055,
    shoulderZone: 0.47,
    /** the plane (world z) in which the sweet spot is moved by the player */
    planeZ: -1.0,
    /** virtual shoulder pivot the bat hangs from (x is multiplied by hand) */
    pivotX: 0.02,
    pivotY: 1.62,
    backLean: 0.2,
    /** reachable window of the sweet spot in the contact plane */
    neutralX: 0.02,
    neutralY: 0.62,
    rangeX: 0.62,
    rangeY: 0.6,
    minY: 0.2,
    maxY: 1.26,
    /** local y of the hands (swing pivot), measured from the toe */
    pivotLocalY: 0.7,
    assistScale: 1.25,
  },

  /** contact-quality thresholds (0-100) */
  contact: {
    six: 97,
    four: 88,
    good: 70,
    weak: 45,
    featherTau: 0.8,
    edgeRestitution: 0.25,
  },

  shot: {
    sixCarryMin: 7,
    sixCarryMax: 24,
    fourSpeedMin: 31,
    fourSpeedMax: 36,
    goodSpeedMin: 9.5,
    goodSpeedMax: 19,
    weakSpeedMin: 2.5,
    weakSpeedMax: 7,
    power: 1,
    dragK: 0.0062,
  },

  ball: {
    pitchRestitution: 0.52,
    pitchFriction: 0.18,
    outfieldRestitution: 0.45,
    outfieldBounceLoss: 0.09,
    rollDecel: 3.2,
    pitchRollDecel: 2.0,
  },

  bowling: {
    releaseHeightMin: 2.02,
    releaseHeightMax: 2.2,
    releaseZ: -19.0,
    releaseX: 0.36,
    swingAccel: 1.3, // m/s^2 of lateral acceleration for "mild" swing
    seamDeviation: 0.35, // m/s of random lateral kick off the seam on harder levels
    speeds: {
      practice: [65, 85],
      easy: [80, 100],
      medium: [100, 120],
      hard: [120, 140],
    } as Record<string, [number, number]>,
  },

  fielding: {
    reaction: 0.2,
    closeReaction: 0.17,
    reach: 0.62,
    closeSpeed: 3.5,
    runSpeed: 7.2,
    dive: 1.5,
    skill: 0.97,
    catchMinY: 0.07,
    catchMaxY: 2.55,
    /** chance that the umpire gives a feather edge out on appeal - pure luck */
    appealOutChance: 0.6,
  },

  motion: {
    rangeXDeg: 18,
    rangeYDeg: 15,
    deadZoneDeg: 1,
    sensitivity: 1,
    /** One-Euro filter parameters (adaptive smoothing) */
    minCutoff: 2.2,
    beta: 0.09,
    dCutoff: 1.2,
    calibrationSamples: 45,
    /** gyro speed (deg/s) that counts as a swing, and the speed of a full-blooded one */
    swingStartDps: 110,
    swingFullDps: 560,
    /** a swing must have happened within this long (s) before the ball meets the bat */
    swingWindow: 0.45,
    /** sweep timing: ideal time before contact to start the swing (s), the window that
     *  still finds the middle, and how much further off before it is a clean miss */
    sweepIdeal: 0.2,
    sweepGrace: 0.04,
    sweepSpan: 0.15,
  },

  camera: {
    fov: 52,
    eye: [0.55, 1.72, 2.9] as [number, number, number], // x is multiplied by hand
    pitchDeg: -7,
    transition: 0.4,
  },

  timing: {
    physicsHz: 240,
    runupDuration: 2.7,
    betweenBalls: 1.5,
    quickBetweenBalls: 0.55,
    resultHold: 2.0,
    quickResultHold: 1.0,
    maxCinematic: 6.5,
    swingBackStart: 0.36,
    swingForwardStart: 0.13,
  },
};

export type Difficulty = 'practice' | 'easy' | 'medium' | 'hard';
export type Hand = 1 | -1;
