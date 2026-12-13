// ============================================================================================
//  HANDLING CONFIG: every value that shapes how the car drives lives here.
//  Units: metres, kilograms, seconds, newtons, degrees (where noted), rpm.
//  Car axes: +X = right, +Y = up, -Z = forward.
//  Tip: change one thing at a time. Rebuild (npm run build in app/) and redeploy to try it.
// ============================================================================================

export const HANDLING = {
  // ---------------------------------------------------------------- body
  mass: 1300,                     // kg
  /** Principal moments of inertia [roll(x), yaw(y), pitch(z)]. Bigger yaw = lazier rotation. */
  inertia: [2300, 2300, 650] as [number, number, number],
  /** Centre of mass height above the ground when resting. Higher = more body roll and weight transfer. */
  comHeight: 0.5,
  /** Distance from the centre of mass to the front / rear axle. front < rear = more weight on the front. */
  frontAxle: 1.34,
  rearAxle: 1.46,
  halfTrackFront: 0.97,           // half the distance between the left and right wheels
  halfTrackRear: 0.98,
  wheelRadius: 0.38,

  // ---------------------------------------------------------------- suspension (per wheel)
  suspension: {
    restLength: 0.30,             // spring length with no load
    travel: 0.24,                 // max compression before the bump stop
    springFront: 42000,           // N/m
    springRear: 40000,
    damperBump: 2800,             // N·s/m when compressing
    damperRebound: 3800,          // N·s/m when extending
    antiRollFront: 5200,          // N/m: resists the left and right side compressing differently
    antiRollRear: 3000,
    /** Where tire forces push the body: 0 = at the ground (lots of lean), 1 = at the CoM (no lean). */
    forcePointHeight: 0.2,
  },

  // ---------------------------------------------------------------- tires
  tires: {
    /** Grip multiplier on top of the surface grip. ~1.0 = road tyre, 1.3+ = slick. Set high (arcade): the
     *  circuit's 20-38 m corners should go at 65-90 km/h. */
    gripFront: 1.75,
    gripRear: 1.86,
    /** Slip angle (deg) where lateral grip peaks. Smaller = sharper, more responsive. The rear peaking later
     *  than the front makes the car stable: it pushes wide at the limit rather than spinning. */
    peakSlipFront: 7,
    peakSlipRear: 8.5,
    /** How much grip is left once fully sliding, as a fraction of peak (lower = snappier drift). */
    slideGripFront: 0.85,
    slideGripRear: 0.8,
    /** How quickly grip falls away after the peak (higher = falls off sooner). */
    falloffFront: 0.5,
    falloffRear: 0.55,
    /** Grip per kg drops as load rises (real tyres do this). 0 = off. */
    loadSensitivity: 0.12,
    /** When a wheel spins or locks, longitudinal force drops to this fraction of peak. */
    longSlideGrip: 0.82,
    /** Lateral grip left on a spinning/locked wheel (makes power-oversteer and lock-up understeer). */
    lateralWhileSpinning: 0.28,
    rollingResistance: 0.012,     // fraction of wheel load
  },

  // ---------------------------------------------------------------- steering
  steering: {
    maxAngleLowSpeed: 38,         // deg of front wheel angle at walking pace
    maxAngleHighSpeed: 2.5,       // deg floor at very high speed
    /** Above walking pace, full steering asks for this share of the tyres' grip (1 = exactly the limit).
     *  The lock shrinks with speed so that full tilt always means "turn as hard as the car can". */
    gripUse: 1.15,
    /** ...plus this many degrees for the front tyres' slip (front peak slip minus rear peak slip, plus a little). */
    slipMargin: 2.0,
    /** How fast the front wheels turn toward the requested angle (deg/s at full low-speed lock). At speed the
     *  rate shrinks with the lock, so going from centre to full lock always takes about the same time. */
    rate: 240,
    returnRate: 320,
    /** Lowest rate scale (keeps counter-steer quick at high speed). */
    minRateScale: 0.28,
    /** Extra lock (deg at 100 km/h, fading in from 55 km/h and shrinking as 1/speed above 100) on top of the grip limit
     *  at "Steering at speed" = 100%.
     *  Steering past the grip limit does not just scrub the front: the rear lets go (see overSteer). */
    extraLockAt100: 12,
  },

  // ---------------------------------------------------------------- over the limit
  /** Asking for more lock than the tyres can hold makes the car drift instead of pushing wide: too fast for a
   *  corner costs speed and a sideways moment, not the ability to turn. */
  overSteer: {
    /** Lock demand / grip-limit lock where the drift is fully on (1 = at the limit, 2 = twice the lock). */
    fullAt: 2.2,
    /** Rear grip lost at full drift (sets how sideways the car gets). */
    rearGripLoss: 0.2,
    /** Extra turning force at full drift (in g): the car still makes the corner... */
    extraTurn: 0.6,
    /** ...but pays with this much drag per unit of extra turning force (speed scrubbed off in the slide). */
    scrub: 0.55,
    /** Share of the stability assist switched off at full drift. */
    stabilityCut: 0.75,
    /** How fast the drift builds and settles (1/s). */
    rate: 3,
    /** Below this speed (m/s) there is no drift help (the lock already covers it). */
    minSpeed: 12,
  },

  // ---------------------------------------------------------------- player preferences (set from the phone's settings)
  driver: {
    /** 0..1: how much extra lock above the grip limit full tilt gives at speed (the phone's "Steering at speed"). */
    steerAtSpeed: 0.5,
    /** 0.4..1: engine power share (the phone's "Acceleration"). */
    power: 0.7,
  },

  // ---------------------------------------------------------------- driver assists (help with tilt steering)
  assists: {
    /** Automatic counter-steer when the rear slides. 0 = off, 1 = strong. */
    countersteer: 0.7,
    /** Gently damps spins (yaw rate beyond what the steering asks for). 0 = off. */
    stability: 0.25,
    stabilityHighSpeed: 0.8,
    /** Traction control: 0 = off (easy power slides), 1 = keeps enough rear grip to hold the corner. */
    tractionControl: 0.45,
    tractionControlHighSpeed: 0.95,
    /** The assists above blend from their low-speed value (below blendFrom, m/s) to the high-speed one (above blendTo).
     *  Below ~60 km/h the assists are looser (a hard stab of gas can still step the rear out); from ~100 km/h the car is planted. */
    blendFrom: 16,
    blendTo: 27,
    /** ABS: 0 = off (wheels can lock), 1 = never locks and keeps steering grip while braking in a turn. */
    abs: 0.85,
  },

  // ---------------------------------------------------------------- engine & gearbox (rear-wheel drive)
  engine: {
    idleRpm: 900,
    redlineRpm: 7600,
    limiterRpm: 7900,
    /** [rpm, Nm] points of the full-throttle torque curve. */
    torqueCurve: [[800, 250], [2000, 360], [3500, 430], [5000, 470], [6200, 460], [7200, 415], [8000, 360]] as [number, number][],
    engineBraking: 70,            // Nm of drag at redline with the throttle closed
    revUpRate: 9000,              // rpm/s the engine can rise when unloaded (clutch slip, wheelspin)
    revDownRate: 6000,
  },
  gearbox: {
    ratios: [3.25, 2.25, 1.68, 1.32, 1.08, 0.88],
    reverse: 3.1,
    reverseMaxKmh: 28,
    finalDrive: 3.7,
    efficiency: 0.9,
    shiftUpRpm: 7200,
    shiftDownRpm: 3700,
    /** When braking, change down earlier so the engine helps slow the car. */
    shiftDownRpmBraking: 4600,
    shiftTime: 0.16,              // s without drive during a shift
    /** Engine speed held while launching in 1st (clutch slip), scaled by throttle. */
    launchRpm: 3800,
  },

  // ---------------------------------------------------------------- brakes
  brakes: {
    maxForce: 21000,              // N total at the tyres with the pedal floored
    frontBias: 0.67,
  },

  // ---------------------------------------------------------------- aero
  aero: {
    drag: 0.40,                   // 0.5·rho·Cd·A  (N per (m/s)²)
    downforce: 1.8,               // 0.5·rho·Cl·A
    downforceFrontShare: 0.45,   // rear-biased: the car gets calmer the faster it goes
  },
};

/** Surface grip and drag. The test pad and the track tag the ground with one of these. */
export const SURFACES = {
  asphalt: { grip: 1.0, rolling: 1.0, drag: 0, rumble: 0, name: 'Asphalt' },
  curb:    { grip: 0.92, rolling: 1.2, drag: 0, rumble: 1, name: 'Curb' },
  grass:   { grip: 0.42, rolling: 4.0, drag: 0.6, rumble: 0.35, name: 'Grass' },
  gravel:  { grip: 0.36, rolling: 9.0, drag: 1.6, rumble: 0.6, name: 'Gravel' },
} as const;
export type SurfaceId = keyof typeof SURFACES;
