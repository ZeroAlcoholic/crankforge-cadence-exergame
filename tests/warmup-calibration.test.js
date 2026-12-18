import test from 'node:test';
import assert from 'node:assert/strict';

import {
  WarmupCalibration, WARMUP_SEC, WARMUP_SETTLE_SEC, NEW_RIDER_RIDES, BASE_LIMITS, RETURNING_SWING, median,
} from '../src/web/game/warmup-calibration.js';
import { rideStage, STAGES } from './support/headless-race.js';

const DT = 1 / 60;

function warm(rpmAt, { maxSec = 400 } = {}) {
  const w = new WarmupCalibration();
  let t = 0;
  while (!w.done && t < maxSec) {
    w.step({ rpm: rpmAt(t), dt: DT });
    t += DT;
  }
  return { w, t };
}

test('median ignores outliers', () => {
  assert.equal(median([60, 61, 200, 59, 0]), 60);
  assert.equal(median([1, 2, 3, 4]), 2.5);
});

test('only the part after settling is measured', () => {
  const { w } = warm((t) => (t < WARMUP_SETTLE_SEC ? 30 : 64));
  assert.equal(w.result({ storedBase: 74, totalRides: 0 }).base, 64);
});

test('time holds while the rider stops, so a stop does not eat the warm-up', () => {
  const { w, t } = warm((t) => (t > 40 && t < 70 ? 0 : 62));
  assert.ok(w.done);
  assert.ok(t >= WARMUP_SEC + 29, `finished after ${t.toFixed(0)} s with a 30 s stop`);
  assert.equal(w.result({ storedBase: 74 }).base, 62);
});

test('a new rider gets their measured cadence; extremes are limited', () => {
  for (const natural of [52, 60, 92, 104]) {
    const r = warm(() => natural).w.result({ storedBase: 74, totalRides: 0 });
    assert.deepEqual([r.base, r.reason], [natural, 'calibrated']);
  }
  const slow = warm(() => 30).w.result({ storedBase: 74, totalRides: 0 });
  assert.deepEqual([slow.base, slow.reason], [BASE_LIMITS[0], 'limited']);
});

test('a returning rider moves at most a set fraction per session', () => {
  const r = warm(() => 50).w.result({ storedBase: 80, totalRides: NEW_RIDER_RIDES });
  assert.deepEqual([r.base, r.reason], [80 * (1 - RETURNING_SWING), 'limited']);
  const ok = warm(() => 76).w.result({ storedBase: 80, totalRides: 20 });
  assert.deepEqual([ok.base, ok.reason], [76, 'calibrated']);
});

test('too little pedalling keeps the stored baseline instead of guessing', () => {
  const w = new WarmupCalibration();
  for (let t = 0; t < 50; t += DT) w.step({ rpm: 60, dt: DT });
  assert.deepEqual(w.result({ storedBase: 74 }), { base: 74, measured: null, reason: 'insufficient' });
  assert.throws(() => w.step({ rpm: NaN, dt: DT }), /non-finite/);
});

/** Follows cues relative to their own natural cadence, whatever the game assumes. */
const naturalRider = (natural) => (t, c) => {
  if (c.game.phase === 'warmup') return natural;
  let u = 1;
  if (c.rehit) u = 1.3;
  else if (c.tel && c.tel.distAheadM < 175 && !c.tel.isReady) u = 1.2;
  else if (c.pickup) u = 1.25;
  return natural * u;
};

test('warm-up fixes a wrong stored baseline: a 60 RPM rider who follows cues gets a fair game', () => {
  const st = STAGES[0];
  const without = rideStage(st, naturalRider(60), { rpmBase: 74, maxSec: 900 });
  const withW = rideStage(st, naturalRider(60), { rpmBase: 74, maxSec: 900, warmup: true });
  const got = (r) => r.haul.flags + r.haul.medals + r.haul.paints;
  assert.ok(Math.abs(withW.sessionBase - 60) <= 2, `session base ${withW.sessionBase}`);
  assert.ok(withW.warmupSec >= WARMUP_SEC && withW.warmupSec < WARMUP_SEC + 5, `warm-up took ${withW.warmupSec}`);
  assert.equal(withW.finished, true);
  assert.equal(withW.sprintsAchieved, withW.sprintsPlanned, 'calibrated sprints must be reachable');
  assert.equal(withW.haul.pickupsMissed, 0);
  assert.ok(withW.rank <= 2, `rank ${withW.rank}`);
  // Without calibration the same effort is a losing game: the gap the warm-up closes.
  assert.ok(without.sprintsAchieved < withW.sprintsAchieved, 'uncalibrated sprints should be out of reach');
  assert.ok(without.rank > withW.rank, `rank ${without.rank} -> ${withW.rank}`);
  assert.ok(without.haul.caught > withW.haul.caught, 'uncalibrated rider should be caught by the chase');
  assert.ok(got(withW) >= got(without));
});

async function finishWith(mode) {
  const { makeHeadlessGame } = await import('./support/headless-race.js');
  const { game } = makeHeadlessGame(STAGES[0], 74, { warmup: true });
  game.adapter = { mode, bleConnected: true, reconnecting: false };
  let entry = null;
  game.store = { recordRide: async (e) => { entry = e; return { profile: { ...game.profile, rpmBase: e.nextRpmBase }, isNewPb: false, rideId: 1 }; } };
  game.warmup.pedalSec = game.warmup.durationSec;
  for (let i = 0; i < 60; i++) game.warmup.samples.push(110);
  game._finishWarmup(false);
  game._cruiseRpmSum = 110 * 600;
  game._cruiseRpmSamples = 600;
  await game._finishRace();
  return { entry, game };
}

test('keyboard and replay rides never move the stored baseline; sensor rides do', async () => {
  for (const mode of ['keyboard', 'replay']) {
    const { entry } = await finishWith(mode);
    assert.equal(entry.nextRpmBase, 74, `${mode} ride changed the stored baseline`);
  }
  const { entry } = await finishWith('ble');
  assert.ok(entry.nextRpmBase > 100, `sensor ride kept ${entry.nextRpmBase}`);
});

test('skipping the warm-up keeps the stored baseline and starts the race', async () => {
  const { makeHeadlessGame } = await import('./support/headless-race.js');
  const { game, toasts } = makeHeadlessGame(STAGES[0], 81, { warmup: true, totalRides: 10 });
  assert.equal(game.phase, 'warmup');
  for (let i = 0; i < 40; i++) game.warmup.samples.push(50);
  game.skipWarmup();
  assert.equal(game.phase, 'playing');
  assert.equal(game.session.rpmBase, 81);
  assert.ok(toasts.some((m) => m.includes('跳過暖身')));
  game.skipWarmup();
  assert.equal(game.phase, 'playing', 'skip outside warm-up does nothing');
});

test('leaving during the warm-up restores the stored baseline and the next start warms up again', async () => {
  const { makeHeadlessGame } = await import('./support/headless-race.js');
  const { game } = makeHeadlessGame(STAGES[0], 81, { warmup: true, totalRides: 10 });
  game.nitroTimer = 3;
  game.returnToTitle();
  assert.equal(game.profile.rpmBase, 81);
  game._beginWarmupOrRace();
  assert.equal(game.phase, 'warmup');
  assert.equal(game.nitroTimer, 0, 'race effects must not carry into the warm-up');
});
