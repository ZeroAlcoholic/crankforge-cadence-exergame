/**
 * The final stretch: the last part of the race switches to the faster version of the stage
 * music, with a fanfare and a call to push. Every stage is one lap, so a "final lap" moment
 * never came; this is measured on the whole race distance instead.
 */
import { playFeedback } from './feedback-catalog.js';

export const FINAL_STRETCH_FRACTION = 0.7;

/** True once the rider is into the last part of the race. */
export function inFinalStretch(distanceM, raceLengthM) {
  if (!(raceLengthM > 0)) throw new Error(`final stretch: bad race length ${raceLengthM}`);
  return distanceM >= raceLengthM * FINAL_STRETCH_FRACTION;
}

export function startFinalStretch(game) {
  game._finalStretch = false;
}

export function stepFinalStretch(game) {
  // Not into a recovery stretch: the call to push would come just as the rider may breathe.
  if (game._finalStretch || game.recovery) return;
  const raceLen = game.course.totalLength * game.currentStage.laps;
  if (!inFinalStretch(game.totalDistanceM, raceLen)) return;
  game._finalStretch = true;
  game.audio.setFinalLapMusic(game.stageId);
  const leftM = Math.max(0, raceLen - game.totalDistanceM);
  playFeedback(game, 'final_lap', `🏁 最後 ${(leftM / 1000).toFixed(1)} km`);
}
