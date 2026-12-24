/**
 * Headless ride through the REAL race loop (race-game.js) with an emulated DA1605.
 * Requires the resolve hooks in register-headless.mjs (see package.json "test").
 */
import { GrandTourGame } from '../../src/web/game/race-game.js';
import { STAGES, buildStageCourse } from '../../src/web/game/stages.js';
import { Da1605Emulator } from './da1605-emulator.js';
import { PICKUP_KINDS } from '../../src/web/game/ride-events.js';
import { nitroPromptRpm } from '../../src/web/game/earned-boosts.js';

const DT = 1 / 60;

export function makeHeadlessGame(stage, rpmBase, { warmup = false, totalRides = 0 } = {}) {
  const toasts = [];
  const cues = [];
  const ui = new Proxy({}, { get: (t, k) => (k === 'showToast' ? (m) => toasts.push(m) : () => {}) });
  const game = new GrandTourGame(ui); // browser collaborators resolve to the inert stub
  // The inert audio stub, except that the names of the cues played are kept.
  const silent = game.audio;
  game.audio = new Proxy({}, { get: (_, k) => (k === 'playCue' ? (c) => cues.push(c) : silent[k]) });
  game.profile = { rpmBase, totalRides, totalKm: 0, bestScore: 0, stageRecords: {} };
  game.course = buildStageCourse(stage);
  game._generateStageEntities();
  if (warmup) game._beginWarmupOrRace();
  else game._startRace();
  return { game, toasts, cues };
}

/**
 * @param {object} stage   one of STAGES
 * @param {(t:number, ctx:object)=>number} rider  true cadence the human pedals at time t
 * @param {{ rpmBase?: number, seed?: number, maxSec?: number, sensor?: object }} [opts]
 */
export function rideStage(stage, rider, { rpmBase = 74, seed = 1, maxSec = 600, sensor = {}, warmup = false, totalRides = 0 } = {}) {
  const { game, toasts, cues } = makeHeadlessGame(stage, rpmBase, { warmup, totalRides });
  let raceStartT = warmup ? null : 0;
  const em = new Da1605Emulator({ seed, ...sensor });
  const failsByHazard = {};
  const speedTrace = []; // [t, worldSpeed] at 4 Hz
  let prevFails = 0;
  let t = 0;
  let maxFailStreakSec = 0;
  let failingSince = null;
  // Finished summary is produced asynchronously (store); capture the state synchronously.
  while (t < maxSec && game.phase !== 'finished') {
    const ms = t * 1000;
    const lap = game.totalDistanceM % game.course.totalLength;
    const seg = game.course.sampleAtDistance(lap).segment;
    const pickup = game.rideEvents?.activePickup || null;
    const chase = game.rideEvents?.activeChase || null;
    const rpm = Math.max(0, rider(t, { seg, rehit: game.rehitActive, tel: game.parkourTelegraph, base: rpmBase, game, pickup, chase }));
    for (const pkt of em.step(ms, DT, rpm)) game._onSensorPacket(pkt);
    const snap = game.pipeline.tick(ms);
    if (game.phase === 'warmup') game._stepWarmup(DT, snap);
    else if (game.phase === 'playing') {
      if (raceStartT === null) raceStartT = t;
      game._stepRace(DT, snap);
    }

    if (game.parkourFails > prevFails) {
      const id = game.parkour.failedHazard?.id ?? '?';
      failsByHazard[id] = (failsByHazard[id] || 0) + 1;
      prevFails = game.parkourFails;
    }
    const failing = game.parkour.state !== 'running';
    if (failing && failingSince === null) failingSince = t;
    if (!failing && failingSince !== null) {
      maxFailStreakSec = Math.max(maxFailStreakSec, t - failingSince);
      failingSince = null;
    }
    if (Math.round(t * 60) % 15 === 0) speedTrace.push([t, game.worldSpeedMs]);
    t += DT;
  }
  return {
    stage: stage.id,
    finished: game.phase === 'finished',
    timeSec: t - (raceStartT ?? t),
    warmupSec: raceStartT ?? null,
    ghost: game.ghostRec ? game.ghostRec.finish(game.elapsedSec, game.totalDistanceM) : null,
    objectives: game.objectives ? { list: game.objectives.map((o) => ({ id: o.id, state: o.state })), done: game.objectives.filter((o) => o.state === 'done').length } : null,
    sessionBase: game.profile.rpmBase,
    rank: game.rank,
    score: Math.round(game.score),
    hazardCount: (stage.parkourHazards || []).length,
    clears: game.parkourClears,
    fails: game.parkourFails,
    failsByHazard,
    sprintsDone: game.rehitCompleted,
    sprintsAchieved: game.rehitAchieved,
    haul: game.haul,
    maxCombo: game.maxCombo,
    sprintsPlanned: stage.mechanics.rehitSprints || 0,
    sprintAvgRpm: game.rehitPeakAvgRpm,
    gates: game.gatesCleared,
    speedTrace,
    toasts,
    cues,
  };
}

export { STAGES };

/** Rider profiles: true cadence as a function of time and game context. */
export const RIDERS = {
  /** Holds their own baseline the whole ride and ignores cues. */
  steadyBase: () => (t, c) => c.base,
  /** Tired / casual: 15 % under baseline. */
  easy85: () => (t, c) => c.base * 0.85,
  /** Follows cues: segment band middle, +25 % when a hazard is telegraphed, sprints on REHIT. */
  attentive: () => (t, c) => {
    if (c.rehit) return c.base * 1.3;
    let r = (c.base * (c.seg.targetBand[0] + c.seg.targetBand[1])) / 2;
    // An attentive rider reads the readiness bar, not only its colour: cadence takes about
    // two seconds to become speed, so they push while the margin is thin, before it turns red.
    if (c.tel && c.tel.distAheadM < 175 && c.tel.readyRatio < 1.06) r = Math.max(r, c.base * 1.2);
    if (c.pickup) r = Math.max(r, c.base * (PICKUP_KINDS[c.pickup.kind].effort + 0.04));
    if (c.chase && c.chase.state === 'active') r = Math.max(r, c.base * 1.05);
    // A full nitro gauge shows the cadence that fires it.
    const fire = c.game ? nitroPromptRpm(c.game) : null;
    if (fire !== null) r = Math.max(r, fire * 1.04);
    return r;
  },
};
