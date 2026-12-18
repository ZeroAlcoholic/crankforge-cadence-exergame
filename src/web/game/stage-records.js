/**
 * Per-stage personal records.
 *
 * A record only means something on the course it was set on, so each record carries the
 * course version (a hash of the stage's geometry, obstacles and laps). When the course
 * changes, the old record is kept for display as "legacy" and a fresh record starts, instead
 * of leaving an old, shorter course's time as an unbeatable target.
 */
import { hashString } from './ride-events.js';

export const GRADE_ORDER = Object.freeze({ S: 4, A: 3, B: 2, C: 1 });
export const MEDAL_ORDER = Object.freeze({ gold: 3, silver: 2, bronze: 1 });

export function courseVersion(stage) {
  const key = JSON.stringify({ c: stage.controlPoints, h: stage.parkourHazards, l: stage.laps || 1 });
  return hashString(key).toString(36);
}

function freshRecord(version) {
  return { version, bestGrade: null, bestScore: 0, bestSec: null, bestMedal: null, clears: 0, ghost: null };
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

  const newBestTime = base.bestSec === null || ride.sec < base.bestSec;
  const newBestScore = ride.score > base.bestScore;
  const better = (a, b, order) => ((order[a] || 0) >= (order[b] || 0) ? a : b);
  const record = {
    version,
    bestGrade: better(ride.grade, base.bestGrade, GRADE_ORDER),
    bestScore: Math.max(base.bestScore, ride.score),
    bestSec: newBestTime ? ride.sec : base.bestSec,
    bestMedal: better(ride.medal, base.bestMedal, MEDAL_ORDER) ?? null,
    clears: base.clears + 1,
    ghost: newBestTime && ride.ghost ? ride.ghost : base.ghost,
    legacy,
  };
  return {
    record,
    firstClear: base.clears === 0,
    newBestTime: newBestTime && base.bestSec !== null,
    newBestScore: newBestScore && base.bestScore > 0,
    previousBestSec: base.bestSec,
  };
}
