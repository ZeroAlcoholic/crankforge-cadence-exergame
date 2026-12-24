/**
 * Per-stage personal records.
 *
 * A record only means something on the course it was set on, so each record carries the
 * course version (a hash of the stage's geometry, layout, laps and speed rules). When the course
 * changes, the old record is kept for display as "legacy" and a fresh record starts, instead
 * of leaving an old, shorter course's time as an unbeatable target.
 */
import { hashString } from './ride-events.js';

export const GRADE_ORDER = Object.freeze({ S: 4, A: 3, B: 2, C: 1 });
export const MEDAL_ORDER = Object.freeze({ gold: 3, silver: 2, bronze: 1 });

/**
 * Version of the scoring rules. Points from older rules are not comparable (kicker ramps
 * and power-ups add points), so a best score only stands against rides on the same rules;
 * times depend on the course, not on scoring, and keep their own course version.
 * Raise this whenever a change adds or removes points.
 */
export const SCORING_VERSION = 3;

/** Best score that still counts now, or 0. */
export function currentBestScore(record, version) {
  if (!record || record.version !== version || record.scoreVersion !== SCORING_VERSION) return 0;
  return record.bestScore || 0;
}

/**
 * Raise when a rule changes how fast the same legs go round the same course (boosts, FEVER
 * speed): a time ridden with more boost would stand for ever.
 */
const PACE_RULES = 2;

export function courseVersion(stage) {
  const key = JSON.stringify({
    c: stage.controlPoints, h: stage.parkourHazards, l: stage.laps || 1,
    r: stage.recovery, g: stage.gatesM, s: stage.sprintsM, p: PACE_RULES,
  });
  return hashString(key).toString(36);
}

function freshRecord(version) {
  return { version, scoreVersion: SCORING_VERSION, bestGrade: null, bestScore: 0, bestSec: null, bestMedal: null, clears: 0, ghost: null };
}

/**
 * @param {object|undefined} prev  stored record for this stage (any older shape)
 * @param {{grade:string, score:number, sec:number, medal:string|null, ghost:object|null}} ride
 * @param {string} version  current course version
 */
export function updateStageRecord(prev, ride, version) {
  if (!Number.isFinite(ride.sec) || ride.sec <= 0) throw new Error(`updateStageRecord: bad time ${ride.sec}`);
  const sameCourse = prev && prev.version === version;
  const base = sameCourse ? prev : freshRecord(version);
  const legacy = sameCourse
    ? prev.legacy ?? null
    : prev
      ? { bestGrade: prev.bestGrade ?? null, bestScore: prev.bestScore || 0, bestSec: Number.isFinite(prev.bestSec) ? prev.bestSec : null }
      : null;

  // Same course, older scoring rules: the time record stands, the score record restarts and
  // the old best is kept as legacy for display.
  const sameScoring = sameCourse && prev.scoreVersion === SCORING_VERSION;
  const baseScore = sameScoring ? base.bestScore : 0;
  const scoreLegacy = sameCourse && !sameScoring && prev.bestScore > 0 ? { ...(legacy || {}), bestScore: prev.bestScore } : legacy;

  const newBestTime = base.bestSec === null || ride.sec < base.bestSec;
  const newBestScore = ride.score > baseScore;
  const better = (a, b, order) => ((order[a] || 0) >= (order[b] || 0) ? a : b);
  const record = {
    version,
    scoreVersion: SCORING_VERSION,
    bestGrade: better(ride.grade, base.bestGrade, GRADE_ORDER),
    bestScore: Math.max(baseScore, ride.score),
    bestSec: newBestTime ? ride.sec : base.bestSec,
    bestMedal: better(ride.medal, base.bestMedal, MEDAL_ORDER) ?? null,
    clears: base.clears + 1,
    ghost: newBestTime && ride.ghost ? ride.ghost : base.ghost,
    legacy: scoreLegacy,
  };
  return {
    record,
    firstClear: base.clears === 0,
    newBestTime: newBestTime && base.bestSec !== null,
    newBestScore: newBestScore && baseScore > 0,
    previousBestSec: base.bestSec,
    previousBestScore: baseScore,
  };
}

/**
 * A stage's leaderboard from ride history: the rider's own rides on this course and these
 * scoring rules, best score first. Simulated rides (keyboard, replay) are not on it.
 */
export function topRidesForStage(rides, { stageId, version, n = 5 }) {
  return rides
    .filter((r) => !r.simulated && r.stageId === stageId && r.courseVersion === version && r.scoreVersion === SCORING_VERSION)
    .sort((a, b) => (b.score || 0) - (a.score || 0) || (a.sec ?? Infinity) - (b.sec ?? Infinity))
    .slice(0, n)
    .map((r) => ({ id: r.id, score: r.score || 0, sec: r.sec ?? null, at: r.at, grade: r.grade ?? null }));
}
