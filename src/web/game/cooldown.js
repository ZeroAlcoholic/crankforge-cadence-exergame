/**
 * Cool-down after the last stage of the tour: an easy minute on the open road, nothing to
 * dodge and nothing to score. The pedalling that carries on into the next stage after any
 * other summary carries on into this one; when it ends the summary is back, with its
 * auto-continue armed again, so another round of the tour is still one action away: pedal.
 */
import { STAGES } from './stages.js';
import { EffortSpeed } from './effort-model.js';

export const COOLDOWN_SEC = 60;

/** The tour's last stage was just ridden and its cool-down has not been. */
export function cooldownDue(game) {
  return game.phase === 'finished' && !game.cooledDown && game.stageId === STAGES[STAGES.length - 1].id;
}

/** Continue pressed or pedalled: true when that led into the cool-down instead of a stage. */
export function enterCooldownIfDue(game) {
  if (!cooldownDue(game)) return false;
  startCooldown(game);
  return true;
}

/** What the summary's main button leads to. */
export function nextStepLabel(game) {
  if (cooldownDue(game)) return '🍃 收操 1 分鐘';
  const i = STAGES.findIndex((s) => s.id === game.stageId);
  return STAGES[(i + 1) % STAGES.length].name;
}

export function startCooldown(game) {
  game.session.cancelAutoContinue();
  game.phase = 'cooldown';
  game.cooldownLeftSec = COOLDOWN_SEC;
  game.totalDistanceM = 0;
  game.effort = new EffortSpeed();
  game.effort.reset(0);
  game.worldSpeedMs = 0;
  // Effects of the race just finished must not run on through the cool-down.
  game.nitroTimer = 0;
  game.boostTimer = 0;
  game.feverTier = 1;
  game.drafting = false;
  game.laneOffset = 0;
  game.parkourTelegraph = null;
  game.parkourOut = { ...game.parkourOut, yOffset: 0, airborne: false, state: 'running', activeCollapse: null };
  game.renderer.snapCamera?.();
  game.ui.onPhaseChange('cooldown');
}

/** Sensor link as the panel shared by warm-up and cool-down shows it. */
export function linkState(adapter) {
  return { mode: adapter.mode, bleConnected: adapter.bleConnected, bleReconnecting: adapter.reconnecting };
}

/** Only pedalling counts down, as in the warm-up. */
export function stepCooldown(game, dt, snap) {
  const rpm = snap.rpmCtrl || 0;
  const pedaling = rpm > 10;
  if (pedaling) {
    game.cooldownLeftSec -= dt;
    game.session.tickRiding(dt);
  }
  const frame = game.course.sampleAtDistance(game.totalDistanceM % game.course.totalLength);
  const phys = game.effort.step({ rpm, rpmBase: game.profile.rpmBase || 74, grade: frame.grade, dt });
  game.worldSpeedMs = phys.worldSpeedMs;
  game.totalDistanceM += phys.worldSpeedMs * dt;
  game.ui.onCooldown?.({
    rpm: snap.rpmHud || 0,
    pedaling,
    remainingSec: Math.max(0, game.cooldownLeftSec),
    progress: Math.min(1, 1 - game.cooldownLeftSec / COOLDOWN_SEC),
    sessionSec: game.session.activeSec,
    ...linkState(game.adapter),
  });
  if (game.cooldownLeftSec <= 0) finishCooldown(game);
}

export function finishCooldown(game) {
  if (game.phase !== 'cooldown') return;
  game.cooledDown = true;
  game.phase = 'finished';
  game.ui.onPhaseChange('finished');
  game.session.armAutoContinue();
}
