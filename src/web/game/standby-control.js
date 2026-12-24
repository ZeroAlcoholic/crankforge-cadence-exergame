/**
 * Connects Standby to the game: what stops when it starts and what comes back when it ends.
 * The screen wake lock is the UI's (onStandby); audio and the frame loop are handled here.
 */
import { Standby } from './standby.js';
import { pauseSprintAudit } from './sprint-audit.js';

export function createStandby() {
  return new Standby();
}

/** Per frame. True while in standby: the caller skips the frame (nothing to draw). */
export function stepStandby(game, nowMs) {
  const change = game.standby.check(nowMs, game.phase);
  if (change === 'sleep') {
    game.audio.sleep();
    game.ui.onStandby?.(true);
  } else if (change === 'wake') {
    wake(game);
  }
  return game.standby.active;
}

/**
 * Pedalling or a touch. Wakes the game if it was in standby, but only while the page is on
 * screen: with the screen off the loop is frozen, so a bumped crank would start music that
 * nothing stops again. The page coming back on screen is itself activity (see the page).
 */
export function noteActivity(game, nowMs = performance.now(), visible = isPageVisible()) {
  if (game.standby.active && !visible) return;
  if (game.standby.activity(nowMs) === 'wake') wake(game);
}

export function isPageVisible() {
  return globalThis.document?.visibilityState !== 'hidden';
}

/**
 * The rider switched to another app or turned the screen off. The frame loop stops by itself
 * (the browser stops asking for frames), but audio does not: a ride is paused and all sound
 * stops, so nothing plays in a pocket. Pedalling resumes the ride once the page is back.
 */
export function onPageHidden(game) {
  if (game.phase === 'playing') {
    game.phase = 'paused';
    pauseSprintAudit(game);
    game.ui.onPhaseChange('paused');
  }
  game.audio.sleep();
}

/** The page is on screen again: sound comes back for the screen it is on. */
export function onPageVisible(game, nowMs = performance.now()) {
  if (game.standby.active) {
    noteActivity(game, nowMs, true);
    return;
  }
  game.standby.activity(nowMs);
  restoreAudio(game);
}

function wake(game) {
  restoreAudio(game);
  game.ui.onStandby?.(false);
}

function restoreAudio(game) {
  game.audio.wake();
  // Menu screens and the cool-down have menu music; a warm-up carries on with its music; a paused ride stays
  // quiet until pedalling resumes it.
  if (game.phase === 'title' || game.phase === 'finished' || game.phase === 'ready' || game.phase === 'cooldown') game.audio.playMenuMusic();
  else if (game.phase === 'warmup') game.audio.start();
}
