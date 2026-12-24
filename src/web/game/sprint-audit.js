/**
 * Average cadence of a sprint that may be interrupted by a pause.
 *
 * The pipeline measures revolutions over sensor time, and sensor time runs on while the ride is
 * paused, so one measurement across a pause blames the rider for it. Each stretch between
 * pauses is measured by itself; the result is their average weighted by riding time.
 * Time without a reading does not count: a stretch too short for a sensor packet, or a lost
 * sensor link. Standing still does count, as cadence 0.
 */
import { REHIT_DURATION_SEC } from './ride-rules.js';

const riddenSec = (game) => REHIT_DURATION_SEC - Math.max(0, game.rehitRemainSec);

export function startSprintAudit(game) {
  game.sprintAudit = { sum: 0, sec: 0, fromSec: 0 };
  game.pipeline.startSprintAudit();
}

/** Closes the running stretch. `idleSec`: how long the cranks stood still at its end. */
function closeStretch(game, avgRpm, idleSec) {
  const a = game.sprintAudit;
  const sec = riddenSec(game) - a.fromSec;
  a.fromSec += sec;
  const pedalledSec = Math.max(0, sec - idleSec);
  if (game.adapter.mode === 'ble' && game.adapter.bleConnected === false) idleSec = 0;
  if (avgRpm === 0 && idleSec === 0) return;
  a.sum += avgRpm * pedalledSec;
  a.sec += idleSec > 0 ? sec : pedalledSec;
}

export function pauseSprintAudit(game) {
  if (game.rehitActive) closeStretch(game, game.pipeline.endSprintAudit(), game.idleStopSec);
}

/** Call after the packet that resumed the ride was read: its long gap belongs to the pause. */
export function resumeSprintAudit(game) {
  if (game.rehitActive) game.pipeline.startSprintAudit();
}

export function finishSprintAudit(game) {
  const avg = game.pipeline.endSprintAudit();
  if (game.sprintAudit.sec === 0) return avg;
  closeStretch(game, avg, 0);
  return game.sprintAudit.sum / game.sprintAudit.sec;
}
