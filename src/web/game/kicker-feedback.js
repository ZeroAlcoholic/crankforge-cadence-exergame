/**
 * Connects the kicker ramps (kicker-jumps.js) to the game: score, combo, toasts, sound,
 * vibration and what the renderer needs. race-game.js only calls in.
 */
import { KickerRun, planKickers } from './kicker-jumps.js';
import { comboMultiplier, noteCombo } from './ride-events-feedback.js';
import { playFeedback } from './feedback-catalog.js';
import { recoveryIntervals } from './course-plan.js';
import { grantBoost } from './earned-boosts.js';

const REWARD = { air: 150, big: 400 };
const HOOP_REWARD = 300;
const BIG_BOOST_SEC = 1.4;

export function startKickers(game) {
  const L = game.course.totalLength;
  game.kickers = new KickerRun(planKickers({
    hazards: game.currentStage.parkourHazards || [],
    gateDistances: (game.cadenceGates || []).map((g) => g.distanceM),
    recovery: recoveryIntervals(game.currentStage),
    padDistances: (game.boostPads || []).map((p) => p.distanceM),
    lapLen: L,
  }));
  game._kickerPrevLapM = game.totalDistanceM % L;
  game._kickerHopHinted = false;
  game._kickerHoopHinted = false;
  game.kickerFlight = null;
  game.renderer.syncKickers?.(game.kickers.kickers);
}

/**
 * Call after the parkour step and the distance update of the frame.
 * @param {number} effortU cadence / baseline for this frame (the effort model's u)
 */
export function stepKickers(game, dt, effortU) {
  if (!game.kickers) return;
  const L = game.course.totalLength;
  const lapM = game.totalDistanceM % L;
  const events = game.kickers.step({
    prevLapM: game._kickerPrevLapM, lapM, lapLen: L, effortU, dt,
    worldSpeedMs: game.worldSpeedMs, parkour: game.parkour,
  });
  game._kickerPrevLapM = lapM;
  // The parkour result was taken before the kicker moved the car this frame.
  game.parkourOut = { ...game.parkourOut, yOffset: game.parkour.yOffset, airborne: game.parkour.airborne };
  game.kickerAhead = game.kickers.ahead(lapM, L);
  const f = game.kickers.flight;
  game.kickerFlight = f ? { id: f.kicker.id, hoopM: f.hoopM, hoopTaken: f.hoopTaken, tier: f.tier } : null;

  for (const ev of events) {
    if (ev.type === 'kicker_launch') {
      playFeedback(game, `kicker_launch_${ev.tier}`);
      continue;
    }
    if (ev.type === 'kicker_hoop') {
      noteCombo(game, true);
      const pts = Math.round(HOOP_REWARD * game.feverTier * comboMultiplier(game.combo));
      game.score += pts;
      game.haul.hoops += 1;
      playFeedback(game, 'kicker_hoop', '💫 金環！');
      continue;
    }
    if (ev.tier === 'hop') {
      if (!game._kickerHopHinted) game._kickerHopHinted = game.prompts.say('🦘 踩快，跳更高', 'beat');
      continue;
    }
    noteCombo(game, true);
    const pts = Math.round(REWARD[ev.tier] * game.feverTier * comboMultiplier(game.combo));
    game.score += pts;
    if (ev.tier === 'big') {
      grantBoost(game, BIG_BOOST_SEC);
      playFeedback(game, 'kicker_land_big', '🛫 大飛躍！');
    } else {
      playFeedback(game, 'kicker_land_air');
      if (!game._kickerHoopHinted) game._kickerHoopHinted = game.prompts.say('✈️ 金燈起跳穿金環', 'beat');
    }
  }
}
