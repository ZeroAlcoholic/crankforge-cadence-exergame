/**
 * A passed rival fights back: it retakes the place, holds a slipstream's length ahead for a
 * while, then fades. Passing used to be final, so from the last pass to the line the rider
 * rode alone; now a place has to be defended, and the car in front is a tow to use.
 *
 * One counter-attack at a time, never on a recovery stretch, in a sprint, or near the line,
 * where the rider could not answer it.
 */
import { playFeedback } from './feedback-catalog.js';

/** Breathing time after a pass before the rival comes back. */
const ANSWER_AFTER_SEC = 5;
/** Quiet road between two counter-attacks. */
const REST_BETWEEN_SEC = 14;
export const MAX_DUELS = 2;
/** How much faster than the rider the attacker goes (m/s). */
const ATTACK_OVER_MS = 6;
/** Where it sits once ahead: inside the slipstream. */
const HOLD_GAP_M = 13;
const HOLD_SEC = 10;
/** An attacker further back than this has lost touch: the attack is off. */
const LOST_GAP_M = 90;
/** Share of the race after which no attack starts. */
const LAST_START = 0.82;

export function startRivalDuels(game) {
  game.duel = { rival: null, stage: 'none', timer: 0, count: 0 };
}

/** The rider has just passed `rival`. */
export function notePass(game, rival) {
  const d = game.duel;
  if (d.rival === rival) endDuel(d); // re-passed: that duel is won
  else if (d.stage === 'none' && d.count < MAX_DUELS && !rival.answered) {
    d.rival = rival;
    d.stage = 'waiting';
    d.timer = Math.max(d.timer, ANSWER_AFTER_SEC); // what is left of the quiet road counts
  }
}

function endDuel(d) {
  d.rival = null;
  d.stage = 'none';
  d.timer = REST_BETWEEN_SEC;
}

function mayAttack(game) {
  const share = game.totalDistanceM / (game.course.totalLength * game.currentStage.laps);
  return !game.recovery && !game.rehitActive && game.parkour.state === 'running' && share < LAST_START;
}

/**
 * Speed (m/s) the duelling rival rides at this frame, or null when `rival` rides its own pace.
 */
export function duelSpeed(game, rival) {
  const d = game.duel;
  if (d.rival !== rival) return null;
  const gap = rival.distanceM - game.totalDistanceM;
  if (d.stage === 'attack') return game.worldSpeedMs + ATTACK_OVER_MS;
  if (d.stage === 'hold') return game.worldSpeedMs + Math.max(-3, Math.min(3, (HOLD_GAP_M - gap) * 0.5));
  // Waiting: stay in touch instead of dropping out of sight.
  return Math.max(rival.speedMs, game.worldSpeedMs - 1);
}

export function stepRivalDuels(game, dt) {
  const d = game.duel;
  d.timer = Math.max(0, d.timer - dt);
  if (!d.rival) return;
  const gap = d.rival.distanceM - game.totalDistanceM;
  if (d.stage === 'waiting') {
    // Ahead already (the rider was set back by an obstacle): there is no place to retake.
    if (gap < -LOST_GAP_M || gap > 0) endDuel(d);
    else if (d.timer === 0 && mayAttack(game)) {
      d.stage = 'attack';
      d.count += 1;
      d.rival.answered = true;
      playFeedback(game, 'rival_attack');
    }
  } else if (d.stage === 'attack' && gap >= HOLD_GAP_M) {
    d.stage = 'hold';
    d.timer = HOLD_SEC;
  } else if (d.stage === 'hold' && (d.timer === 0 || game.rehitActive || gap > LOST_GAP_M)) {
    endDuel(d); // back to its own pace: the rider reels it in again
  }
}
