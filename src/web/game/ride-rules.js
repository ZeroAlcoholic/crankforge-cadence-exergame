/**
 * Ride-level rules that shape the session curve: when the REHIT sprints fire and how the
 * finished ride is graded. Pure functions, no DOM.
 */

/** Room (m) a full sprint needs at sprint-plus-boost speed, with margin before the line. */
export const SPRINT_ROOM_M = 760;
export const REHIT_DURATION_SEC = 20.0;
/** Distance before a cadence gate at which the HUD starts asking the rider to hold the band. */
export const GATE_CUE_M = 120;

/**
 * Distances at which REHIT sprints start: spread over the race, the last one with room to
 * finish before the line. Scheduling each sprint relative to the previous one by a lap
 * fraction is wrong: on a one-lap stage it pushes later sprints past the finish.
 */
export function rehitTriggerDistances(raceLengthM, sprints) {
  if (!sprints || sprints <= 0 || !(raceLengthM > 0)) return [];
  const first = raceLengthM * 0.28;
  const last = Math.max(first, raceLengthM - SPRINT_ROOM_M);
  if (sprints === 1) return [Math.min(raceLengthM * 0.4, last)];
  const out = [];
  for (let i = 0; i < sprints; i++) out.push(first + ((last - first) * i) / (sprints - 1));
  return out;
}

/**
 * Grade from what the rider did, not from raw points: points accrue over time, so grading
 * on points lets a long fail loop outscore a clean finish.
 */
export function computeRideGrade({ rank, hazardClears, hazardFails, sprintsAchieved, sprintsPlanned }) {
  const attempts = hazardClears + hazardFails;
  const clearRate = attempts > 0 ? hazardClears / attempts : 1;
  const sprintsOk = sprintsAchieved >= sprintsPlanned;
  if (rank === 1 && clearRate >= 0.85 && sprintsOk) return 'S';
  if (rank <= 3 && clearRate >= 0.6) return 'A';
  if (rank >= 5 && clearRate < 0.4) return 'C';
  return 'B';
}
