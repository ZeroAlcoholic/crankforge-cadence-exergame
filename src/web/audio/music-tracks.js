/**
 * Recorded music and sound clips, as data. Sources and licences are in
 * src/web/assets/audio/SOURCES.md; the encode commands are in scripts/encode-audio.sh.
 *
 * Each stage has a main loop and a faster "final" version of the same tune for the last lap.
 * Sound clips back the feedback catalog (feedback-catalog.js `sample`): where a clip exists it
 * plays instead of the synth cue, the synth cue stays as the fallback while clips load.
 */

const MUSIC_DIR = './assets/audio/music/';
const SFX_DIR = './assets/audio/sfx/';

export const STAGE_MUSIC = Object.freeze({
  alpine_valley: Object.freeze({ main: 'alpine-main', final: 'alpine-final' }),
  red_rock_canyon: Object.freeze({ main: 'canyon-main', final: 'canyon-final' }),
  glacier_peak: Object.freeze({ main: 'glacier-main', final: 'glacier-final' }),
  neon_harbor: Object.freeze({ main: 'neon-main', final: 'neon-final' }),
});

export const MENU_MUSIC = 'menu';

export const SAMPLES = Object.freeze([
  'finish', 'crowd-cheer', 'record', 'medal', 'fail', 'caught', 'escape-cheer',
  'nitro', 'overtake', 'pickup', 'final-lap', 'hoop', 'objective',
]);

export function musicUrl(name) {
  return `${MUSIC_DIR}${name}.mp3`;
}

export function sampleUrl(name) {
  if (!SAMPLES.includes(name)) throw new Error(`audio: no sound clip "${name}"`);
  return `${SFX_DIR}${name}.mp3`;
}

/** Main and final-lap track names for a stage. Unknown stage throws: it would ride in silence. */
export function stageMusic(stageId) {
  const m = STAGE_MUSIC[stageId];
  if (!m) throw new Error(`audio: no music for stage "${stageId}"`);
  return m;
}

