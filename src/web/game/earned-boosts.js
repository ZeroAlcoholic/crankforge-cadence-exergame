/**
 * Boosts that the legs earn. Pads fired under every rider and the nitro gauge filled and fired by
 * itself, so a boost was running two thirds of the ride: speed that is always on is not felt.
 *
 *  - A boost pad lights only for a rider pushing past PAD_EFFORT on the run-up.
 *  - The nitro gauge fills from holding the target cadence; when full it waits, and fires when
 *    the rider pushes past NITRO_FIRE_EFFORT.
 * Efforts are cadence / baseline, eased for a tired rider like every item goal (fatigue-assist.js).
 */
import { playFeedback } from './feedback-catalog.js';
import { spacedOffRecovery } from './course-plan.js';

export const PAD_SPACING_M = 410;
export const PAD_EFFORT = 1.1;
export const PAD_BOOST_SEC = 2;
const PAD_COOLDOWN_SEC = 12;
const PAD_REACH_M = 4.8;

export const NITRO_FIRE_EFFORT = 1.18;
export const NITRO_SEC = 6;
/** Seconds of riding in the band that fill an empty gauge; a ring adds RING_GAIN on top. */
export const NITRO_FILL_SEC = 70;
export const RING_GAIN = 0.02;

const ease = (game) => game.effortEase ?? 1;

export function startBoosts(game) {
  game.nitroGauge = 0;
  game.nitroTimer = 0;
  game.boostTimer = 0;
  game._padHinted = false;
  game._nitroAnnounced = false;
}

export function planBoostPads(stage, lapM) {
  return spacedOffRecovery(stage, 150, lapM - 100, PAD_SPACING_M).map((distanceM) => ({ distanceM, laneOffset: 0, cooldown: 0 }));
}

/** HUD bar: what is left of a running nitro, or how full the gauge is. */
export function nitroRatio(game) {
  return game.nitroTimer > 0 ? game.nitroTimer / NITRO_SEC : game.nitroGauge;
}

/** The longest of what is running and what is granted: boosts do not add up. */
export function grantBoost(game, sec) {
  game.boostTimer = Math.max(game.boostTimer, sec);
}

/** Cadence that fires a full gauge, or null while there is nothing to fire. */
export function nitroPromptRpm(game) {
  if (game.nitroGauge < 1 || game.nitroTimer > 0 || game.recovery) return null;
  return NITRO_FIRE_EFFORT * ease(game) * (game.profile.rpmBase || 74);
}

/** @param {number} effortU cadence / baseline averaged over the last strokes */
export function stepNitro(game, dt, effortU) {
  if (game.nitroTimer > 0) {
    game.nitroTimer = Math.max(0, game.nitroTimer - dt);
    return;
  }
  if (game.inTargetBand && !game.recovery) game.nitroGauge = Math.min(1, game.nitroGauge + dt / NITRO_FILL_SEC);
  const rpm = nitroPromptRpm(game);
  if (rpm === null) return;
  if (effortU >= NITRO_FIRE_EFFORT * ease(game)) {
    game.nitroGauge = 0;
    game._nitroAnnounced = false;
    game.nitroTimer = NITRO_SEC;
    playFeedback(game, 'nitro', '🚀 氮氣點火！');
  } else if (!game._nitroAnnounced) {
    game._nitroAnnounced = true;
    playFeedback(game, 'nitro_ready', `🔋 踩到 ${Math.round(rpm)} 點火`);
  }
}

export function stepBoostPads(game, dt, lapM, effortU) {
  for (const pad of game.boostPads) {
    if (pad.cooldown > 0) pad.cooldown -= dt;
    if (pad.cooldown > 0 || Math.abs(lapM - pad.distanceM) >= PAD_REACH_M) continue;
    pad.cooldown = PAD_COOLDOWN_SEC;
    const need = PAD_EFFORT * ease(game);
    if (effortU >= need) {
      grantBoost(game, PAD_BOOST_SEC);
      game.score += 250 * game.feverTier;
      playFeedback(game, 'boost_pad');
    } else if (!game._padHinted) {
      game._padHinted = true;
      game.prompts.say(`⚡ 踩到 ${Math.round(need * (game.profile.rpmBase || 74))} 點亮加速帶`, 'beat');
    }
  }
}
