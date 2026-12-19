/**
 * Sound cues for game events, as data. Each cue is a short list of notes for one of the
 * engine's voices, so every feature has a sound of its own: before this table, one
 * five-note arpeggio played for about fourteen different events and failures were silent,
 * so a rider could not tell by ear what had just happened.
 *
 * Voices (audio-engine.js):
 *   sfx   - sine chime (notes or chords)
 *   kick  - membrane drum (one low note): weight for impacts and landings
 *   pad   - soft chord: warnings
 *   whoosh - band-passed noise burst (no note): air, speed
 * Step fields: v voice, n note or notes (not for whoosh), d duration, t start offset (s), g gain 0..1.
 * Families sound alike on purpose (success rises, failure falls, warnings are pads), so a
 * new cue is learnt at once.
 */

const s = (n, t = 0, d = '16n', g = 0.6) => ({ v: 'sfx', n, d, t, g });
const k = (n, t = 0, d = '8n', g = 0.9) => ({ v: 'kick', n, d, t, g });
const p = (n, t = 0, d = '2n', g = 0.6) => ({ v: 'pad', n, d, t, g });
const w = (t = 0, d = 0.18, g = 0.7) => ({ v: 'whoosh', d, t, g });

export const SFX_CUES = Object.freeze({
  // Air
  launch: [w(0, 0.22), s('D4', 0), s('A4', 0.05), s('D5', 0.1)],
  hop: [s('A4', 0, '16n', 0.35)],
  land_air: [k('A1', 0, '8n', 0.7), s('E5', 0.02)],
  land_big: [k('G1', 0, '4n', 1), s(['D5', 'F#5', 'A5'], 0.03, '8n', 0.7), w(0.02, 0.3, 0.5)],
  // Obstacles
  gap_clear: [k('C1', 0, '4n', 1), w(0, 0.32, 0.6), s('E5', 0.03, '16n', 0.75), s('B5', 0.1, '16n', 0.75), s(['E6', 'G#6'], 0.17, '8n', 0.75)],
  gap_high_clear: [k('C2', 0), s('D5', 0.02), s('F#5', 0.07), s('A5', 0.12), s('D6', 0.17, '8n', 0.7)],
  barrier_smash: [k('G0', 0, '4n', 1), s(['D4', 'A4', 'D5', 'F5'], 0.02, '8n', 0.72)],
  mud_clear: [k('D2', 0, '8n', 0.8), s('G4', 0.04), s('B4', 0.1)],
  escape: [k('G1', 0), s('G4', 0.02), s('B4', 0.08), s('D5', 0.14), s(['G5', 'B5'], 0.2, '8n', 0.75)],
  fail: [k('C1', 0, '2n', 1), s('F4', 0.02, '8n', 0.55), s('D4', 0.14, '8n', 0.55), s('A3', 0.26, '4n', 0.55)],
  rewind_done: [s('A4', 0, '16n', 0.4), s('D5', 0.08, '16n', 0.4)],
  ready_chime: [s('E6', 0, '32n', 0.4)],
  // Road
  boost_pad: [w(0, 0.25, 0.8), s('C5', 0.02), s('G5', 0.08)],
  nitro: [w(0, 0.5, 0.9), k('E1', 0, '4n', 0.8), s(['E4', 'B4', 'E5'], 0.06, '4n', 0.6)],
  slingshot: [w(0, 0.3), s('C5', 0), s('E5', 0.04), s('G5', 0.08), s('C6', 0.12)],
  overtake: [w(0, 0.16, 0.6), s('A4', 0.02), s('E5', 0.07)],
  // Pickups
  pickup_spawn: [s('E6', 0, '32n', 0.35), s('B6', 0.06, '32n', 0.3)],
  pickup_shield: [p(['C4', 'E4', 'G4'], 0, '4n', 0.6), s('G5', 0.03), s('C6', 0.1)],
  pickup_double: [s('A5', 0), s('C#6', 0.04), s('E6', 0.08), s('A6', 0.12, '8n', 0.7)],
  pickup_nitro: [w(0, 0.35, 0.8), s('D5', 0.02), s('A5', 0.08), s('D6', 0.14)],
  pickup_miss: [s('E4', 0, '8n', 0.45), s('C4', 0.12, '8n', 0.45)],
  shield_block: [k('E2', 0, '8n', 0.8), p(['C4', 'G4'], 0, '8n', 0.5), s('C6', 0.04, '16n', 0.6)],
  power_end: [s('G5', 0, '32n', 0.35), s('D5', 0.07, '32n', 0.35)],
  // Chase
  chase_warn: [p(['D3', 'A3', 'E4'], 0, '2n', 0.7)],
  chase_close: [k('D1', 0, '16n', 0.7), k('D1', 0.16, '16n', 0.55)],
  chase_caught: [k('C1', 0, '2n', 1), s(['C4', 'F#4'], 0.02, '4n', 0.6)],
  // Rhythm and effort
  fever_up: [s('D4', 0), s('F4', 0.055), s('A4', 0.11), s('D5', 0.165), s('F5', 0.22)],
  gate_perfect: [s('C6', 0, '8n', 0.6), s('G6', 0.06, '8n', 0.55)],
  gate_miss: [s('A3', 0, '8n', 0.45)],
  sprint_start: [p(['D3', 'A3', 'E4'], 0, '2n', 0.75), k('D1', 0, '8n', 0.8)],
  sprint_done: [k('D1', 0), s('D5', 0), s('F#5', 0.07), s('A5', 0.14), s(['D6', 'A5'], 0.21, '4n', 0.7)],
  sprint_missed: [s('A4', 0, '8n', 0.45), s('F4', 0.14, '8n', 0.45)],
  kom: [k('C1', 0), s('C5', 0), s('E5', 0.08), s('G5', 0.16), s(['C6', 'G5', 'E5'], 0.26, '2n', 0.75)],
  final_lap: [p(['A3', 'E4', 'A4'], 0, '2n', 0.7), s('E5', 0.1), s('A5', 0.2)],
  record: [k('C1', 0), s('C5', 0), s('G5', 0.1), s('C6', 0.2), s(['E6', 'G6', 'C7'], 0.32, '1n', 0.8)],
});

export function cueSteps(name) {
  const steps = SFX_CUES[name];
  if (!steps) throw new Error(`sfx: unknown cue "${name}"`);
  return steps;
}
