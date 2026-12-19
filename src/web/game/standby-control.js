/**
 * Connects Standby to the game: what stops when it starts and what comes back when it ends.
 * The screen wake lock is the UI's (onStandby); audio and the frame loop are handled here.
 */
import { Standby } from './standby.js';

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
export function noteActivity(game, nowMs = performance.now(), pageVisible = globalThis.document?.visibilityState !== 'hidden') {
  if (game.standby.active && !pageVisible) return;
  if (game.standby.activity(nowMs) === 'wake') wake(game);
}

function wake(game) {
  game.audio.wake();
  // Menu screens had menu music; a paused ride stays quiet until pedalling resumes it.
  if (game.phase === 'title' || game.phase === 'finished') game.audio.playMenuMusic();
  game.ui.onStandby?.(false);
}
