/**
 * The one line of text a rider can read at a time.
 *
 * Handlers used to write straight to the toast, so two events within two seconds meant the first
 * was never read. Everything said during a ride now goes through here:
 *   peak - rare moments and failures. Waits for the line to be free, then shows.
 *   beat - ordinary results. Shown only if the line has been free for a while, else dropped: the
 *          sound and the HUD already said it, and a late "nice!" is noise.
 * A shown line always keeps its full time. Pure logic: the page only draws what `show` gets.
 */

/** Longer than the page keeps a toast up, so one line is gone before the next appears. */
export const HOLD_SEC = 2.4;
/** Quiet time after a line before a beat may use it. */
export const BEAT_REST_SEC = 5;
/** A peak that could not be shown for this long no longer matches the road: dropped. */
export const PEAK_MAX_WAIT_SEC = 5;

export class PromptChannel {
  /** @param {(text: string) => void} show */
  constructor(show) {
    this.show = show;
    this.clear();
  }

  clear() {
    this._sinceShown = Infinity;
    this._waiting = null; // { text, waitedSec }
  }

  /** @returns {boolean} whether the line was shown or is waiting to be */
  say(text, level) {
    if (level !== 'peak' && level !== 'beat') throw new Error(`prompt: no level "${level}"`);
    if (level === 'beat') {
      if (this._waiting || this._sinceShown < HOLD_SEC + BEAT_REST_SEC) return false;
      this._put(text);
      return true;
    }
    if (this._sinceShown >= HOLD_SEC) this._put(text);
    else this._waiting = { text, waitedSec: 0 }; // the newest peak is the one that still matters
    return true;
  }

  step(dt) {
    this._sinceShown += dt;
    const w = this._waiting;
    if (!w) return;
    w.waitedSec += dt;
    if (this._sinceShown >= HOLD_SEC) {
      this._waiting = null;
      this._put(w.text);
    } else if (w.waitedSec > PEAK_MAX_WAIT_SEC) {
      this._waiting = null;
    }
  }

  _put(text) {
    this._sinceShown = 0;
    this.show(text);
  }
}

/**
 * A message that is not a ride event (sensor link, picture quality). During a ride it takes its
 * turn on the line; on any other screen it shows at once and may replace the last one.
 */
export function notify(game, text) {
  if (game.phase === 'playing') game.prompts.say(text, 'peak');
  else game.ui.showToast(text);
}
