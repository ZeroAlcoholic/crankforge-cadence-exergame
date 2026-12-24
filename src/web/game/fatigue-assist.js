/**
 * Catches a tired rider: when the effort of the last minute or so has sunk below the baseline,
 * obstacles and items ask for less. The baseline itself is never touched, so what counts as
 * the rider's own pace, the target band and the records stay the same.
 *
 * It answers a slow average, not a moment: easing off just before an obstacle buys nothing.
 * The average carries over the stages of a session, because tiredness does.
 */
const AVERAGE_TAU_SEC = 45;
/** Average effort at or above which nothing is eased. */
const FRESH_EFFORT = 0.97;
/** The least an obstacle or item asks, as a share of its normal demand. */
export const EASE_FLOOR = 0.82;

/** Share of the normal demand for an average effort (cadence / baseline). */
export function easeFor(averageEffort) {
  if (!Number.isFinite(averageEffort)) throw new Error(`fatigue: effort must be a number, got ${averageEffort}`);
  return Math.max(EASE_FLOOR, Math.min(1, 1 - (FRESH_EFFORT - averageEffort)));
}

export function startFatigueAssist(game) {
  game.session.effortAvg ??= 1;
  game.effortEase = easeFor(game.session.effortAvg);
  game.parkour.effortEase = game.effortEase;
}

/** Call once per frame. Recovery stretches, stops and rewinds say nothing about tiredness. */
export function stepFatigueAssist(game, dt, effortU) {
  if (game.recovery || effortU < 0.3 || game.parkour.state !== 'running') return;
  const s = game.session;
  s.effortAvg += (Math.min(effortU, 1.1) - s.effortAvg) * (1 - Math.exp(-dt / AVERAGE_TAU_SEC));
  game.effortEase = easeFor(s.effortAvg);
  game.parkour.effortEase = game.effortEase;
}
