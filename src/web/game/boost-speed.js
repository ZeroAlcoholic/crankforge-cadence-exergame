/**
 * Timed speed boosts (boost pads, kicker landings, NITRO) and the speed they will still give
 * further down the road. An obstacle prompt judged on the boosted speed of now showed
 * "ready" while the boost ran out before the obstacle; the rider trusted green and crashed.
 */

export const BOOST_GAIN = 0.14;
export const NITRO_GAIN = 0.12;

export function boostMultiplier(boostSec, nitroSec) {
  return 1 + (boostSec > 0 ? BOOST_GAIN : 0) + (nitroSec > 0 ? NITRO_GAIN : 0);
}

/**
 * Speed when the rider reaches a point aheadM away: each boost counts only if it lasts
 * until then. Uses the current speed for the travel time, which is what the rider sees.
 */
export function speedOnArrival(worldSpeedMs, aheadM, boostSec, nitroSec) {
  if (!(worldSpeedMs > 0)) return 0;
  const etaSec = Math.max(0, aheadM) / worldSpeedMs;
  const now = boostMultiplier(boostSec, nitroSec);
  const then = boostMultiplier(boostSec > etaSec ? boostSec : 0, nitroSec > etaSec ? nitroSec : 0);
  return (worldSpeedMs / now) * then;
}
