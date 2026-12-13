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
    /** Grip-limit lock: above walking pace, this share of the tyres' grip (1 = exactly the limit). */
    gripUse: 1.15,
    /** ...plus this many degrees for the front tyres' slip (front peak slip minus rear peak slip, plus a little). */
    slipMargin: 2.0,
    /** How fast the front wheels turn toward the requested angle (deg/s at full low-speed lock). At speed the
     *  rate shrinks with the lock, so going from centre to full lock always takes about the same time. */
    rate: 240,
    returnRate: 320,
    /** Lowest rate scale (keeps counter-steer quick at high speed). */
    minRateScale: 0.28,
    /** Input curve: the turn follows tilt^inputCurve. 1 = linear; higher = gentle near centre, much harder near full tilt. */
    inputCurve: 1.8,
  },

  // ---------------------------------------------------------------- arcade drift (steer where you point)
  /** Full tilt can make (almost) any corner at any speed. When the turn asked for is tighter than the tyres can
   *  hold, the car still turns that tight, but it slides sideways and scrubs off speed: being too fast for a
   *  corner costs time, not the corner. */
  drift: {
    /** Tightest radius full tilt asks for at "Steering at speed" 100%: radiusAt0 + radiusPerMs · speed (m).
     *  20 m at 150 km/h, 16 m at 100 km/h. Lower settings blend toward the tyres' own grip limit. */
    radiusAt0: 8,
    radiusPerMs: 0.3,
    /** Turn asked / turn the tyres can hold, where the arcade takes full control (1 = right at the grip limit). */
    fullAt: 1.5,
    /** Sideways angle of the slide (deg), reached when asking for angleFullAt times the grip. */
    maxAngle: 28,
    angleFullAt: 3.5,
    /** How quickly the nose (heading) and the path follow the request (1/s). */
    yawResponse: 8,
    pathResponse: 5,
    /** Speed lost per unit of extra turning beyond the tyres' grip (0 = free, 1 = all of it). */
    scrub: 0.35,
    /** Rear grip lost in a full slide (lets the tail hang out instead of fighting the slide). */
    rearGripLoss: 0.3,
    /** How fast the slide builds and settles (1/s). */
    rate: 4,
    /** No arcade help below this speed (m/s); the normal lock already covers it. */
    minSpeed: 8,
  },

  // ---------------------------------------------------------------- player preferences (set from the phone's settings)
  driver: {
    /** 0..1: how tight full tilt turns at speed (the phone's "Steering at speed"): 0 = the tyres' grip limit only,
     *  1 = the drift radius above. */
    steerAtSpeed: 0.8,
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
