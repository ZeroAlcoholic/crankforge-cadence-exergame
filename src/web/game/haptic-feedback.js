/**
 * Phone vibration for game moments. A rider on the bike watches the road and keeps both hands
 * on the bars; a short buzz through the handlebar mount confirms "that worked" or "that failed"
 * without reading text.
 *
 * Patterns are navigator.vibrate() arrays: on, off, on ... in milliseconds.
 * Success = short, crisp; impact = one strong hit; failure = long, double.
 */
export const HAPTIC_PATTERNS = Object.freeze({
  jump_launch: [35],
  kicker_hop: [15],
  kicker_air: [30],
  kicker_big: [30, 30, 70],
  kicker_hoop: [20, 20, 20],
  gap_clear: [60],
  gap_high_clear: [40, 40, 90],
  barrier_smash: [110],
  mud_clear: [40, 30, 40],
  collapse_escape: [50, 40, 50, 40, 120],
  fail: [220, 80, 220],
  sprint_start: [80, 60, 80],
  sprint_done: [40, 40, 40, 40, 140],
  sprint_missed: [150],
  fever_up: [30, 30, 60],
  gate_perfect: [30],
  pickup_spawn: [20],
  pickup_collect: [30, 30, 30],
  chase_start: [60, 40, 60],
  chase_close: [25],
  chase_caught: [200, 60, 200],
  chase_escape: [40, 40, 40, 40, 120],
  record_break: [60, 50, 60, 50, 60, 50, 220],
  rewind_done: [25],
  telegraph_ready: [15],
  boost_pad: [45],
  nitro: [40, 30, 120],
  slingshot: [30, 20, 30, 20, 90],
  overtake: [35],
  pickup_expire: [80],
  shield_block: [60, 30, 60],
  power_end: [20],
  chase_survived: [40],
  fever_down: [70],
  gate_miss: [70],
  overcharge: [30, 20, 30, 20, 30],
  kom: [50, 40, 50, 40, 150],
  final_lap: [80, 60, 80],
});

/** Pattern for a game event type, or null for any type without a defined pattern. */
export function hapticPatternFor(type) {
  return Object.prototype.hasOwnProperty.call(HAPTIC_PATTERNS, type) ? HAPTIC_PATTERNS[type] : null;
}

export class HapticFeedback {
  /** @param {{vibrate?: Function}|undefined} nav  the browser navigator (injected for tests) */
  constructor(nav = globalThis.navigator) {
    this.enabled = Boolean(nav && typeof nav.vibrate === 'function');
    this._nav = nav;
  }

  /** Vibrate for an event type. Returns true when a pattern was sent. */
  pulse(type) {
    if (!this.enabled) return false;
    const pattern = hapticPatternFor(type);
    if (!pattern) return false;
    // vibrate() returns false (no throw) when the page lacks a user gesture or the OS blocks it.
    return this._nav.vibrate(pattern) !== false;
  }
}
