/**
 * Effort -> world speed model (replaces force-balance bike physics for gameplay speed).
 *
 * Force balance is the wrong shape for a game: equilibrium speed grows with the cube root
 * of power and a rider-sized mass makes acceleration take tens of seconds, so effort is not
 * felt and a rewound rider cannot regain hazard speed before the hazard.
 *
 * Here speed is a direct, monotonic function of effort u = rpm / rpmBase, passed through an
 * asymmetric first-order lag. The lag is the game-side smoothing for the DA1605 (about one
 * notification per second, cadence wobble, multi-second RF gaps): a fast rise keeps the
 * game responsive, a slower fall keeps one late packet from punishing the rider.
 * Tuning evidence lives in tests/gameplay-curve.test.js ("speed feel").
 */

/** World speed (m/s) at u = 1 on flat road. Hazard thresholds are multiples of this. */
export const CRUISE_WORLD_SPEED = 20;

// Piecewise-linear effort curve: [u, speed / CRUISE]. Near-linear around u = 1 so the usual
// effort range maps to a clearly visible speed range; flattens at the top so sprints stay
// rewarding without the camera outrunning the scenery.
const CURVE = [
  [0.0, 0.0],
  [0.3, 0.3],
  [0.6, 0.62],
  [0.8, 0.84],
  [1.0, 1.0],
  [1.3, 1.26],
  [1.6, 1.46],
  [2.0, 1.6],
];

export function effortSpeedFactor(u) {
  const x = Math.max(0, u);
  for (let i = 1; i < CURVE.length; i++) {
    const [u1, s1] = CURVE[i];
    if (x <= u1) {
      const [u0, s0] = CURVE[i - 1];
      return s0 + ((x - u0) / (u1 - u0)) * (s1 - s0);
    }
  }
  return CURVE[CURVE.length - 1][1];
}

/**
 * Grade only nudges speed; hazard thresholds scale by the same factor, so a climb is felt
 * without making the rider's own baseline insufficient.
 */
export function gradeSpeedFactor(grade) {
  return Math.max(0.9, Math.min(1.08, 1 - grade * 1.5));
}

export function targetWorldSpeed(u, grade = 0, { drafting = false, feverTier = 1 } = {}) {
  const draft = drafting ? 1.04 : 1;
  const fever = 1 + Math.max(0, feverTier - 1) * 0.02;
  return CRUISE_WORLD_SPEED * effortSpeedFactor(u) * gradeSpeedFactor(grade) * draft * fever;
}

/** Display-only power estimate (W); not used for any judgement (D9). */
export function estimateWatts(u) {
  return u > 0.1 ? Math.round(185 * Math.pow(u, 1.55)) : 0;
}

export class EffortSpeed {
  /**
   * @param {{ riseTau?: number, fallTau?: number }} [opts]
   * riseTau/fallTau: first-order time constants (s) for speeding up / slowing down.
   */
  constructor({ riseTau = 0.6, fallTau = 2.0 } = {}) {
    this.riseTau = riseTau;
    this.fallTau = fallTau;
    this.speed = 0;
  }

  reset(speed = 0) {
    this.speed = speed;
  }

  step({ rpm, rpmBase, grade = 0, drafting = false, feverTier = 1, dt }) {
    const u = Math.max(0, rpm) / Math.max(45, rpmBase);
    const target = targetWorldSpeed(u, grade, { drafting, feverTier });
    const tau = target > this.speed ? this.riseTau : this.fallTau;
    this.speed += (target - this.speed) * (1 - Math.exp(-dt / tau));
    return { worldSpeedMs: this.speed, targetMs: target, u, watts: estimateWatts(u) };
  }
}
