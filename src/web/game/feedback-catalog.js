/**
 * One place that says how the game answers each event: a sound cue (sfx-cues.js) and, for the
 * big moments, a recorded clip that replaces it once loaded (music-tracks.js SAMPLES), a
 * vibration (haptic-feedback.js) and something to see (camera shake, particle burst, or a
 * named HUD / world element that already reacts). Handlers keep their own scoring and
 * text; they call playFeedback() for the rest, so no event can be silent or look like
 * another by accident. tests/feedback-catalog.test.js scans the engines' event types and
 * fails when one has no entry here.
 */

export const FEEDBACK = Object.freeze({
  // Air (kickers and gap launches)
  jump_launch: { cue: 'launch', haptic: 'jump_launch', shake: 0.2 },
  kicker_launch_hop: { cue: 'hop', haptic: 'kicker_hop', visual: 'car leaves the ramp' },
  kicker_launch_air: { cue: 'launch', haptic: 'kicker_air', visual: 'car leaves the ramp, camera pulls back' },
  kicker_launch_big: { cue: 'launch', haptic: 'kicker_big', visual: 'slow motion and camera pull-back' },
  kicker_land_air: { cue: 'land_air', haptic: 'kicker_air', shake: 0.22, burst: 12 },
  kicker_hoop: { cue: 'gate_perfect', sample: 'hoop', haptic: 'kicker_hoop', shake: 0.2, burst: 22, visual: 'hoop flashes and vanishes' },
  kicker_land_big: { cue: 'land_big', haptic: 'kicker_big', shake: 0.4, burst: 26 },
  // Obstacles
  gap_clear: { cue: 'gap_clear', haptic: 'gap_clear', shake: 0.38, burst: 24 },
  gap_high_clear: { cue: 'gap_high_clear', haptic: 'gap_high_clear', shake: 0.42, burst: 30 },
  barrier_smash: { cue: 'barrier_smash', haptic: 'barrier_smash', shake: 0.65, visual: 'barrier debris' },
  mud_clear: { cue: 'mud_clear', haptic: 'mud_clear', shake: 0.25, burst: 14 },
  collapse_escape: { cue: 'escape', haptic: 'collapse_escape', shake: 0.35, burst: 36 },
  fail: { cue: 'fail', sample: 'fail', haptic: 'fail', shake: 0.8, visual: 'red fail flash' },
  rewind_done: { cue: 'rewind_done', haptic: 'rewind_done', visual: 'rewind overlay closes' },
  telegraph_ready: { cue: 'ready_chime', haptic: 'telegraph_ready', visual: 'obstacle bar turns green' },
  // Road
  boost_pad: { cue: 'boost_pad', haptic: 'boost_pad', shake: 0.38, burst: 20 },
  nitro: { cue: 'nitro', sample: 'nitro', haptic: 'nitro', shake: 0.45, burst: 30 },
  slingshot: { cue: 'slingshot', haptic: 'slingshot', shake: 0.45, burst: 28 },
  overtake: { cue: 'overtake', sample: 'overtake', haptic: 'overtake', shake: 0.42, burst: 24 },
  overtake_boss: { cue: 'escape', sample: 'overtake', haptic: 'collapse_escape', shake: 0.6, burst: 36 },
  // Pickups and power-ups
  pickup_spawn: { cue: 'pickup_spawn', haptic: 'pickup_spawn', visual: 'light beam on the road' },
  pickup_shield: { cue: 'pickup_shield', sample: 'pickup', haptic: 'pickup_collect', burst: 26, visual: 'shield bubble on the car' },
  pickup_double: { cue: 'pickup_double', sample: 'pickup', haptic: 'pickup_collect', burst: 26, visual: 'gold glow on the car' },
  pickup_nitro: { cue: 'pickup_nitro', sample: 'pickup', haptic: 'pickup_collect', burst: 26, visual: 'new paint and nitro gauge jump' },
  pickup_expire: { cue: 'pickup_miss', haptic: 'pickup_expire', visual: 'beam fades out' },
  shield_block: { cue: 'shield_block', haptic: 'shield_block', shake: 0.5, burst: 30, visual: 'shield bubble bursts' },
  power_end: { cue: 'power_end', haptic: 'power_end', visual: 'HUD chip leaves' },
  // Chase
  chase_warn: { cue: 'chase_warn', haptic: 'chase_start', visual: 'chase bar and pursuer appear' },
  chase_start: { cue: 'chase_close', haptic: 'chase_start', shake: 0.3 },
  chase_close: { cue: 'chase_close', haptic: 'chase_close', shake: 0.25, visual: 'red edges' },
  chase_caught: { cue: 'chase_caught', sample: 'caught', haptic: 'chase_caught', shake: 0.75 },
  chase_escape: { cue: 'escape', sample: 'escape-cheer', haptic: 'chase_escape', shake: 0.3, burst: 30 },
  chase_survived: { cue: 'power_end', haptic: 'chase_survived', visual: 'chase bar closes' },
  // Rhythm and effort
  fever_up: { cue: 'fever_up', haptic: 'fever_up', burst: 20 },
  fever_down: { cue: 'pickup_miss', haptic: 'fever_down', visual: 'FEVER badge drops a tier' },
  gate_perfect: { cue: 'gate_perfect', haptic: 'gate_perfect', shake: 0.4, burst: 26 },
  gate_miss: { cue: 'gate_miss', haptic: 'gate_miss', visual: 'gate stays dark' },
  sprint_start: { cue: 'sprint_start', haptic: 'sprint_start', shake: 0.45 },
  sprint_done: { cue: 'sprint_done', haptic: 'sprint_done', burst: 36 },
  sprint_missed: { cue: 'sprint_missed', haptic: 'sprint_missed', burst: 12 },
  overcharge: { cue: 'nitro', haptic: 'overcharge', burst: 24 },
  kom: { cue: 'kom', haptic: 'kom', shake: 0.45, burst: 28 },
  // A new lap of a multi-lap stage; the fanfare is kept for the final stretch.
  lap: { cue: 'final_lap', haptic: 'final_lap', burst: 30 },
  final_lap: { cue: 'final_lap', sample: 'final-lap', haptic: 'final_lap', burst: 30 },
  objective_done: { cue: 'gate_perfect', sample: 'objective', haptic: 'pickup_collect', burst: 18 },
  objective_failed: { cue: 'gate_miss', haptic: 'gate_miss', visual: 'challenge marked ❌' },
  record_break: { cue: 'record', sample: 'crowd-cheer', queue: true, haptic: 'record_break', visual: 'record banner on the summary' },
  medal: { cue: 'kom', sample: 'medal', queue: true, haptic: 'sprint_done', visual: 'medal on the summary' },
  race_finish: { cue: 'record', sample: 'finish', queue: true, haptic: 'record_break', burst: 40 },
  score_record: { cue: 'record', sample: 'record', queue: true, haptic: 'record_break', visual: 'best-score banner on the summary' },
});

/** Engine events that are bookkeeping, not moments for the rider: they get no feedback. */
export const INTERNAL_EVENTS = Object.freeze(new Set(['rewind_start', 'high_track_exit']));

/** Feedback for an engine event: plays its entry unless the event is internal. */
export function feedbackForEvent(game, type) {
  if (INTERNAL_EVENTS.has(type)) return;
  playFeedback(game, type);
}

/**
 * Sound, vibration and shake/burst for one event. An unknown key throws: a misspelt event
 * name would otherwise give a silent, invisible moment that no test notices.
 */
export function playFeedback(game, key) {
  const f = FEEDBACK[key];
  if (!f) throw new Error(`feedback: no entry for "${key}"`);
  game.audio.playCue(f.cue, f.sample, Boolean(f.queue));
  game.haptics.pulse(f.haptic);
  if (f.shake) game.renderer.triggerShake(f.shake);
  if (f.burst) game.renderer.spawnBurstAtPlayer(f.burst);
}
