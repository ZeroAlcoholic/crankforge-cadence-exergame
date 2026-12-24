/**
 * One place that says how the game answers each event: a sound cue (sfx-cues.js) and, for the
 * big moments, a recorded clip that replaces it once loaded (music-tracks.js SAMPLES), a
 * vibration (haptic-feedback.js) and something to see (camera shake, particle burst, or a
 * named HUD / world element that already reacts). Handlers keep their own scoring and
 * wording; they call playFeedback() for the rest, so no event can be silent or look like
 * another by accident.
 *
 * Every entry has a level, so that rare moments stand out from a ride that is otherwise calm:
 *   ambient - background: sound and something to see, never text, never a vibration
 *   beat    - an ordinary result: a buzz, and text if the line is free (prompt-channel.js)
 *   peak    - rare or costly: a buzz, and text that waits its turn
 * tests/feedback-catalog.test.js scans the engines' event types and
 * fails when one has no entry here.
 */

export const FEEDBACK = Object.freeze({
  // Air (kickers and gap launches)
  jump_launch: { level: 'ambient', cue: 'launch', shake: 0.2 },
  kicker_launch_hop: { level: 'ambient', cue: 'hop', visual: 'car leaves the ramp' },
  kicker_launch_air: { level: 'ambient', cue: 'launch', visual: 'car leaves the ramp, camera pulls back' },
  kicker_launch_big: { level: 'ambient', cue: 'launch', visual: 'slow motion and camera pull-back' },
  kicker_land_air: { level: 'ambient', cue: 'land_air', shake: 0.22, burst: 12 },
  kicker_hoop: { level: 'beat', cue: 'gate_perfect', sample: 'hoop', haptic: 'kicker_hoop', shake: 0.2, burst: 22, visual: 'hoop flashes and vanishes' },
  kicker_land_big: { level: 'beat', cue: 'land_big', haptic: 'kicker_big', shake: 0.4, burst: 26 },
  // Obstacles
  gap_clear: { level: 'beat', cue: 'gap_clear', haptic: 'gap_clear', shake: 0.38, burst: 24 },
  gap_high_clear: { level: 'peak', cue: 'gap_high_clear', haptic: 'gap_high_clear', shake: 0.42, burst: 30 },
  barrier_smash: { level: 'beat', cue: 'barrier_smash', haptic: 'barrier_smash', shake: 0.65, visual: 'barrier debris' },
  mud_clear: { level: 'beat', cue: 'mud_clear', haptic: 'mud_clear', shake: 0.25, burst: 14 },
  collapse_escape: { level: 'peak', cue: 'escape', haptic: 'collapse_escape', shake: 0.35, burst: 36 },
  fail: { level: 'peak', cue: 'fail', sample: 'fail', haptic: 'fail', shake: 0.8, visual: 'red fail flash' },
  rewind_done: { level: 'ambient', cue: 'rewind_done', visual: 'rewind overlay closes' },
  telegraph_ready: { level: 'ambient', cue: 'ready_chime', visual: 'obstacle bar turns green' },
  // Road
  boost_pad: { level: 'beat', cue: 'boost_pad', haptic: 'boost_pad', shake: 0.38, burst: 20 },
  nitro: { level: 'peak', cue: 'nitro', sample: 'nitro', haptic: 'nitro', shake: 0.45, burst: 30 },
  nitro_ready: { level: 'beat', cue: 'ready_chime', haptic: 'nitro_ready', visual: 'nitro bar full and pulsing' },
  slingshot: { level: 'beat', cue: 'slingshot', haptic: 'slingshot', shake: 0.45, burst: 28 },
  overtake: { level: 'beat', cue: 'overtake', sample: 'overtake', haptic: 'overtake', shake: 0.42, burst: 24 },
  overtake_boss: { level: 'peak', cue: 'escape', sample: 'overtake', haptic: 'collapse_escape', shake: 0.6, burst: 36 },
  rival_attack: { level: 'ambient', cue: 'chase_close', visual: 'a passed car comes back alongside' },
  // Pickups and power-ups
  pickup_spawn: { level: 'ambient', cue: 'pickup_spawn', visual: 'light beam on the road' },
  pickup_shield: { level: 'beat', cue: 'pickup_shield', sample: 'pickup', haptic: 'pickup_collect', burst: 26, visual: 'shield bubble on the car' },
  pickup_double: { level: 'beat', cue: 'pickup_double', sample: 'pickup', haptic: 'pickup_collect', burst: 26, visual: 'gold glow on the car' },
  pickup_nitro: { level: 'beat', cue: 'pickup_nitro', sample: 'pickup', haptic: 'pickup_collect', burst: 26, visual: 'new paint and nitro gauge jump' },
  pickup_expire: { level: 'ambient', cue: 'pickup_miss', visual: 'beam fades out' },
  shield_block: { level: 'peak', cue: 'shield_block', haptic: 'shield_block', shake: 0.5, burst: 30, visual: 'shield bubble bursts' },
  power_end: { level: 'ambient', cue: 'power_end', visual: 'HUD chip leaves' },
  // Chase
  chase_warn: { level: 'beat', cue: 'chase_warn', haptic: 'chase_start', visual: 'chase bar and pursuer appear' },
  chase_start: { level: 'ambient', cue: 'chase_close', shake: 0.3 },
  chase_close: { level: 'ambient', cue: 'chase_close', shake: 0.25, visual: 'red edges' },
  chase_caught: { level: 'peak', cue: 'chase_caught', sample: 'caught', haptic: 'chase_caught', shake: 0.75 },
  chase_escape: { level: 'peak', cue: 'escape', sample: 'escape-cheer', haptic: 'chase_escape', shake: 0.3, burst: 30 },
  chase_survived: { level: 'ambient', cue: 'power_end', visual: 'chase bar closes' },
  // Rhythm and effort
  fever_up: { level: 'ambient', cue: 'fever_up', burst: 20, visual: 'FEVER badge climbs a tier' },
  fever_peak: { level: 'peak', cue: 'fever_up', haptic: 'fever_peak', shake: 0.3, burst: 36, visual: 'FEVER bar counts the peak down' },
  fever_down: { level: 'ambient', cue: 'pickup_miss', visual: 'FEVER badge drops a tier' },
  gate_perfect: { level: 'beat', cue: 'gate_perfect', haptic: 'gate_perfect', shake: 0.4, burst: 26 },
  gate_miss: { level: 'ambient', cue: 'gate_miss', visual: 'gate stays dark' },
  sprint_start: { level: 'peak', cue: 'sprint_start', haptic: 'sprint_start', shake: 0.45 },
  sprint_done: { level: 'peak', cue: 'sprint_done', haptic: 'sprint_done', burst: 36 },
  sprint_missed: { level: 'beat', cue: 'sprint_missed', haptic: 'sprint_missed', burst: 12 },
  overcharge: { level: 'beat', cue: 'nitro', haptic: 'overcharge', burst: 24 },
  kom: { level: 'peak', cue: 'kom', haptic: 'kom', shake: 0.45, burst: 28 },
  // A new lap of a multi-lap stage; the fanfare is kept for the final stretch.
  lap: { level: 'peak', cue: 'final_lap', haptic: 'final_lap', burst: 30 },
  final_lap: { level: 'peak', cue: 'final_lap', sample: 'final-lap', haptic: 'final_lap', burst: 30 },
  objective_done: { level: 'beat', cue: 'gate_perfect', sample: 'objective', haptic: 'pickup_collect', burst: 18 },
  objective_failed: { level: 'ambient', cue: 'gate_miss', visual: 'challenge marked ❌' },
  record_break: { level: 'peak', cue: 'record', sample: 'crowd-cheer', queue: true, haptic: 'record_break', visual: 'record banner on the summary' },
  medal: { level: 'peak', cue: 'kom', sample: 'medal', queue: true, haptic: 'sprint_done', visual: 'medal on the summary' },
  race_finish: { level: 'peak', cue: 'record', sample: 'finish', queue: true, haptic: 'record_break', burst: 40 },
  score_record: { level: 'peak', cue: 'record', sample: 'record', queue: true, haptic: 'record_break', visual: 'best-score banner on the summary' },
});

/** Engine events that are bookkeeping, not moments for the rider: they get no feedback. */
export const INTERNAL_EVENTS = Object.freeze(new Set(['rewind_start', 'high_track_exit']));

/** Feedback for an engine event: plays its entry unless the event is internal. */
export function feedbackForEvent(game, type) {
  if (INTERNAL_EVENTS.has(type)) return;
  playFeedback(game, type);
}

/**
 * Everything one event does. An unknown key throws: a misspelt event name would otherwise give a
 * silent, invisible moment that no test notices. Text on an ambient event throws for the same
 * reason: it would never be shown.
 */
export function playFeedback(game, key, text = null) {
  const f = FEEDBACK[key];
  if (!f) throw new Error(`feedback: no entry for "${key}"`);
  game.audio.playCue(f.cue, f.sample, Boolean(f.queue));
  if (f.shake) game.renderer.triggerShake(f.shake);
  if (f.burst) game.renderer.spawnBurstAtPlayer(f.burst);
  if (f.level === 'ambient') {
    if (text) throw new Error(`feedback: "${key}" is ambient and cannot say "${text}"`);
    return;
  }
  game.haptics.pulse(f.haptic);
  if (text) game.prompts.say(text, f.level);
}
