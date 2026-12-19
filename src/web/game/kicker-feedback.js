/**
 * Connects the kicker ramps (kicker-jumps.js) to the game: score, combo, toasts, sound,
 * vibration and what the renderer needs. race-game.js only calls in.
 */
import { KickerRun, planKickers } from './kicker-jumps.js';
import { comboMultiplier, noteCombo } from './ride-events-feedback.js';

const REWARD = { air: 150, big: 400 };
const BIG_BOOST_SEC = 1.4;

export function startKickers(game) {
  const L = game.course.totalLength;
  game.kickers = new KickerRun(planKickers({
    hazards: game.currentStage.parkourHazards || [],
    gateDistances: (game.cadenceGates || []).map((g) => g.distanceM),
    padDistances: (game.boostPads || []).map((p) => p.distanceM),
    lapLen: L,
  }));
  game._kickerPrevLapM = game.totalDistanceM % L;
  game._kickerHopHinted = false;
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
    prevLapM: game._kickerPrevLapM, lapM, lapLen: L, effortU, dt, parkour: game.parkour,
  });
  game._kickerPrevLapM = lapM;
  // The parkour result was taken before the kicker moved the car this frame.
  game.parkourOut = { ...game.parkourOut, yOffset: game.parkour.yOffset, airborne: game.parkour.airborne };
  game.kickerAhead = game.kickers.ahead(lapM, L);

  for (const ev of events) {
    if (ev.type === 'kicker_launch') {
      game.haptics.pulse(`kicker_${ev.tier}`);
      if (ev.tier === 'big') game.audio.playFeverTrigger();
      continue;
    }
    if (ev.tier === 'hop') {
      if (!game._kickerHopHinted) game.ui.showToast('🦘 小跳一下：踩快一點，下一座跳台飛更高！');
      game._kickerHopHinted = true;
      continue;
    }
    noteCombo(game, true);
    const pts = Math.round(REWARD[ev.tier] * game.feverTier * comboMultiplier(game.combo));
    game.score += pts;
    game.renderer.spawnBurstAtPlayer(ev.tier === 'big' ? 26 : 12);
    game.renderer.triggerShake(ev.tier === 'big' ? 0.4 : 0.22);
    if (ev.tier === 'big') {
      game.boostTimer = Math.max(game.boostTimer, BIG_BOOST_SEC);
      game.ui.showToast(`🛫 高空大飛躍！落地加速 +${pts}`);
    } else {
      game.audio.playPrismCollect(2, true);
      game.ui.showToast(`✈️ 飛躍跳台 +${pts}`);
    }
  }
}
