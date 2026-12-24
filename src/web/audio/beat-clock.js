/**
 * Where the recorded music is in its beat, so that what the legs play lands on it.
 *
 * Every track is cut to a whole number of beats with a beat at 0 s, so its position and tempo
 * are enough: no beat offset per track. SOURCES.md (assets/audio) says how that was checked.
 */

/** Seconds of real time until the track's next eighth note that is at least `leadSec` away. */
export function secToNextEighth(positionSec, bpm, rate = 1, leadSec = 0.02) {
  if (!(bpm > 0) || !(rate > 0)) throw new Error(`beat clock: bpm ${bpm}, rate ${rate}`);
  const eighth = 30 / bpm;
  const into = ((positionSec % eighth) + eighth) % eighth;
  let wait = (eighth - into) / rate;
  while (wait < leadSec) wait += eighth / rate;
  return wait;
}

/**
 * Speed of the music for what the ride asks: slower on a recovery stretch, faster in a sprint
 * or at the 4x peak. Only two steps, so a change is heard as a change.
 */
export const REST_RATE = 0.94;
export const PUSH_RATE = 1.06;
const GLIDE_PER_SEC = 0.12;

export function targetRate({ rest, push }) {
  return rest ? REST_RATE : push ? PUSH_RATE : 1;
}

/** One frame of the glide from the current speed to the target. */
export function glideRate(rate, target, dt) {
  const step = GLIDE_PER_SEC * dt;
  return Math.abs(target - rate) <= step ? target : rate + Math.sign(target - rate) * step;
}
