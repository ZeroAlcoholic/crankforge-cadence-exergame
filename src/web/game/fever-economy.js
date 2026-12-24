/**
 * FEVER, the score multiplier: 1x -> 2x -> 3x are held by riding well, 4x is a peak.
 *
 * It used to climb to 4x in twenty seconds and stay there for the rest of the ride, so the top
 * tier was the normal state for a strong rider, while a tired one below the band never left 1x.
 *  - 4x lasts PEAK_SEC, then falls back to 3x and has to be filled again.
 *  - Steady pedalling a bit under the band (STEADY_EFFORT) still fills the first step, at half
 *    rate, and holds 2x: a tired rider who keeps turning the cranks is rewarded for that.
 * At tier 4 `feverCharge` is the share of the peak left, so the HUD bar counts it down.
 */
import { playFeedback } from './feedback-catalog.js';

export const MAX_TIER = 4;
export const PEAK_SEC = 12;
/** Seconds in the band that fill the step from each tier to the next. */
export const FILL_SEC = Object.freeze({ 1: 8, 2: 12, 3: 26 });
const GRACE_SEC = 3.5;
/** Cadence / baseline that counts as steady pedalling whatever the band asks. */
export const STEADY_EFFORT = 0.75;
const STEADY_TIER = 2;
const POINTS_PER_SEC = 28;

export function startFever(game) {
  game.feverTier = 1;
  game.feverCharge = 0;
  game.outOfBandSec = 0;
}

/** One tier up (band filled, or a gate passed in the band). At 4x already: nothing to add. */
export function raiseFever(game) {
  if (game.feverTier >= MAX_TIER) return false;
  game.feverTier += 1;
  game.feverCharge = game.feverTier === MAX_TIER ? 1 : 0;
  return true;
}

/** The ride is at a high point: sprint, nitro or the 4x peak. The music speeds up for it. */
export function isPushing(game) {
  return game.rehitActive || game.nitroTimer > 0 || game.feverTier === MAX_TIER;
}

export function dropFever(game) {
  game.feverTier = Math.max(1, game.feverTier - 1);
  game.feverCharge = 0;
}

/** A recovery stretch holds the tier as it is, except that a peak ends there. */
export function restFever(game) {
  if (game.feverTier === MAX_TIER) dropFever(game);
  game.outOfBandSec = 0;
}

/**
 * @param {{ dt: number, rpm: number, effortU: number, running: boolean }} s
 *   running: false while a fail or rewind plays; nothing fills then
 */
export function stepFever(game, { dt, rpm, effortU, running }) {
  if (game.recovery) {
    restFever(game);
    return;
  }
  if (game.feverTier === MAX_TIER) {
    game.feverCharge = Math.max(0, game.feverCharge - dt / PEAK_SEC);
    if (game.feverCharge === 0) {
      dropFever(game);
      playFeedback(game, 'fever_down');
      return;
    }
  }
  const inBand = game.inTargetBand && rpm > 30 && running;
  const steady = !inBand && running && effortU >= STEADY_EFFORT;
  if (inBand) game.score += dt * POINTS_PER_SEC * game.feverTier;
  if (inBand || (steady && game.feverTier <= STEADY_TIER)) {
    game.outOfBandSec = 0;
    if (game.feverTier === MAX_TIER || (steady && game.feverTier === STEADY_TIER)) return;
    game.feverCharge += (dt / FILL_SEC[game.feverTier]) * (inBand ? 1 : 0.5);
    if (game.feverCharge < 1) return;
    raiseFever(game);
    if (game.feverTier === MAX_TIER) playFeedback(game, 'fever_peak', '🔥 4 倍！衝！');
    else playFeedback(game, 'fever_up');
  } else if (rpm > 10) {
    game.outOfBandSec += dt;
    if (game.outOfBandSec > GRACE_SEC && game.feverTier > 1) {
      dropFever(game);
      game.outOfBandSec = 0;
      playFeedback(game, 'fever_down');
    }
  }
}
