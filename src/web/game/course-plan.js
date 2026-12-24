/**
 * Where a stage puts the things that are not obstacles: recovery stretches, gates, sprints.
 * They are laid out by hand per stage (stages.js), because their order is the ride's shape:
 * a sprint or a summit, then a recovery stretch to breathe in.
 */

/** Easy spinning between two efforts. The band is wide and low: any relaxed cadence is right. */
export const RECOVERY_SEGMENT = Object.freeze({
  id: 'recovery', recovery: true, name: '🍃 恢復', gearRec: '1–2 段', targetBand: Object.freeze([0.55, 0.9]), cue: '💧 放鬆，喝口水',
});

/** Recovery stretches of one lap as [from, to] in metres. */
export function recoveryIntervals(stage) {
  return (stage.recovery || []).map(([startM, lenM]) => [startM, startM + lenM]);
}

export function inRecovery(stage, lapM) {
  return (stage.recovery || []).some(([startM, lenM]) => lapM >= startM && lapM < startM + lenM);
}

/** Slowest pedalling that still counts as spinning along. */
const SPINNING_RPM = 20;
const REST_DRIVE_EFFORT = 0.95;

/**
 * Cadence the car is driven at on a recovery stretch: just under the baseline for anyone who keeps the
 * cranks turning. With speed from effort, resting where the game asks for rest cost ten
 * seconds a stage against a rider who ignored it.
 */
export function recoveryDriveRpm(rpm, rpmBase) {
  return rpm >= SPINNING_RPM ? rpmBase * REST_DRIVE_EFFORT : rpm;
}

/** Gate positions as the race loop keeps them. */
export function planGates(stage) {
  return stage.gatesM.map((distanceM, i) => ({ id: i + 1, distanceM, triggeredLap: 0 }));
}

/** Evenly spaced positions, leaving out those on a recovery stretch. */
export function spacedOffRecovery(stage, fromM, toM, stepM) {
  const out = [];
  for (let s = fromM; s < toM; s += stepM) if (!inRecovery(stage, s)) out.push(s);
  return out;
}
