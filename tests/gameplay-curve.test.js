/**
 * Gameplay-curve gates: ride every stage through the real race loop with an emulated DA1605
 * (1 Hz notifications, cadence jitter, RF bursts) and check the experience, not the code.
 * Run with: npm test (needs the headless loader registered in package.json).
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import { rideStage, STAGES, RIDERS } from './support/headless-race.js';
import { Da1605Emulator } from './support/da1605-emulator.js';
import { buildStageCourse } from '../src/web/game/stages.js';
import { CadencePipeline } from '../src/web/signal/pipeline.js';
import { EffortSpeed, targetWorldSpeed } from '../src/web/game/effort-model.js';
import { ASSIST_AFTER_FAILS } from '../src/web/game/parkour-physics.js';
import { rehitTriggerDistances, SPRINT_ROOM_M, computeRideGrade } from '../src/web/game/ride-rules.js';

const MAX_MUD_M = 55; // owner 2026-12-18: long mud stretches feel repetitive

const rides = new Map();
function ride(stage, riderName, seed = 1) {
  const key = `${stage.id}/${riderName}/${seed}`;
  if (!rides.has(key)) rides.set(key, rideStage(stage, RIDERS[riderName](), { seed, maxSec: 600 }));
  return rides.get(key);
}

for (const stage of STAGES) {
  test(`${stage.id}: stage data is playable (hazards on course, short mud, sprints fit)`, () => {
    const course = buildStageCourse(stage);
    const raceM = course.totalLength * stage.laps;
    for (const h of stage.parkourHazards) {
      const end = h.endM ?? h.startM;
      assert.ok(end < raceM - 20, `${h.id} ends at ${end} m, past the ${raceM.toFixed(0)} m finish`);
      if (h.type === 'mud') assert.ok(h.endM - h.startM <= MAX_MUD_M, `${h.id} mud is ${h.endM - h.startM} m`);
    }
    const triggers = rehitTriggerDistances(raceM, stage.mechanics.rehitSprints);
    assert.equal(triggers.length, stage.mechanics.rehitSprints || 0);
    for (const t of triggers) assert.ok(t + SPRINT_ROOM_M <= raceM + 1e-6, `sprint at ${t} m has no room`);
  });

  test(`${stage.id}: baseline rider finishes cleanly mid-pack`, () => {
    const r = ride(stage, 'steadyBase');
    assert.equal(r.finished, true);
    assert.equal(r.sprintsAchieved, 0, 'not sprinting must not count as a met sprint');
    assert.ok(r.fails <= 2, `fails ${r.fails} ${JSON.stringify(r.failsByHazard)}`);
    assert.ok(r.rank >= 2 && r.rank <= 4, `baseline rank ${r.rank} (should neither win nor be last)`);
    assert.equal(r.sprintsDone, r.sprintsPlanned);
  });

  test(`${stage.id}: rider who follows cues wins and is clearly faster`, () => {
    const a = ride(stage, 'attentive');
    const b = ride(stage, 'steadyBase');
    assert.equal(a.finished, true);
    assert.ok(a.rank <= 2, `attentive rank ${a.rank}`);
    assert.ok(a.fails <= 1, `attentive fails ${a.fails}`);
    assert.equal(a.sprintsAchieved, a.sprintsPlanned, 'every sprint must hit its target');
    assert.ok(a.timeSec < b.timeSec * 0.95, `effort must pay: ${a.timeSec.toFixed(0)}s vs ${b.timeSec.toFixed(0)}s`);
  });

  test(`${stage.id}: tired rider (85 %) still finishes, never loops on one hazard`, () => {
    for (const seed of [1, 2]) {
      const r = ride(stage, 'easy85', seed);
      assert.equal(r.finished, true, `seed ${seed} did not finish`);
      for (const [id, n] of Object.entries(r.failsByHazard)) {
        assert.ok(n <= ASSIST_AFTER_FAILS, `${id} failed ${n} times (assist must stop the loop)`);
      }
      assert.ok(r.timeSec > ride(stage, 'steadyBase').timeSec, 'less effort must be slower');
    }
  });
}

test('ride events: effort earns pickups, every stage has them, and a session is workout length', async () => {
  let attentiveMissed = 0;
  let easyMissed = 0;
  let steadyMissed = 0;
  let sessionSec = 0;
  for (const stage of STAGES) {
    const a = await ride(stage, 'attentive');
    const b = await ride(stage, 'steadyBase');
    const e = await ride(stage, 'easy85');
    const got = (r) => r.haul.flags + r.haul.medals + r.haul.paints;
    assert.ok(got(a) + a.haul.pickupsMissed >= 3, `${stage.id}: only ${got(a) + a.haul.pickupsMissed} pickups`);
    assert.ok(a.haul.chasesTotal >= 1, `${stage.id}: no chase`);
    assert.equal(a.haul.caught, 0, `${stage.id}: a rider who follows cues was caught`);
    assert.ok(got(a) >= got(e), `${stage.id}: less effort collected more`);
    attentiveMissed += a.haul.pickupsMissed;
    steadyMissed += b.haul.pickupsMissed;
    easyMissed += e.haul.pickupsMissed;
    sessionSec += b.timeSec;
  }
  assert.equal(attentiveMissed, 0, 'pushing to the shown cadence must always make the pickup');
  assert.ok(steadyMissed < easyMissed, `steady missed ${steadyMissed}, tired missed ${easyMissed}`);
  assert.ok(steadyMissed >= 1, 'some pickups must need more than the baseline');
  assert.ok(sessionSec >= 10 * 60 && sessionSec <= 20 * 60, `four stages take ${(sessionSec / 60).toFixed(1)} min`);
});

test('a tired rider gets caught by a chase at least once across the tour', async () => {
  let caught = 0;
  for (const stage of STAGES) caught += (await ride(stage, 'easy85')).haul.caught;
  assert.ok(caught >= 1, '85 % effort never got caught: chases are no pressure');
});

test('hazards are a real challenge on the harder stages (tired rider fails some)', () => {
  const hard = STAGES.filter((s) => s.index >= 2);
  for (const s of hard) assert.ok(ride(s, 'easy85').fails >= 1, `${s.id}: 85 % effort never failed`);
});

test('speed feel: DA1605 at 1 Hz -> world speed responds in < 4.5 s and stays steady', () => {
  for (const seed of [1, 2, 3]) {
    const pipe = new CadencePipeline();
    const em = new Da1605Emulator({ seed });
    const eff = new EffortSpeed();
    const DT = 1 / 60;
    const cad = (t) => (t < 40 ? 74 : 96);
    const lo = targetWorldSpeed(1);
    const hi = targetWorldSpeed(96 / 74);
    const steady = [];
    let t90 = null;
    for (let t = 0; t < 60; t += DT) {
      for (const p of em.step(t * 1000, DT, cad(t))) pipe.ingestPacket(p);
      const snap = pipe.tick(t * 1000);
      const v = eff.step({ rpm: snap.rpmCtrl, rpmBase: 74, dt: DT }).worldSpeedMs;
      if (t > 15 && t < 40) steady.push(v);
      if (t >= 40 && t90 === null && v >= lo + 0.9 * (hi - lo)) t90 = t - 40;
    }
    const mean = steady.reduce((a, b) => a + b) / steady.length;
    const sd = Math.sqrt(steady.reduce((a, b) => a + (b - mean) ** 2, 0) / steady.length);
    assert.ok(t90 !== null && t90 < 4.5, `seed ${seed}: rise T90 ${t90}`);
    assert.ok(sd / mean < 0.03, `seed ${seed}: steady speed wobble ${((sd / mean) * 100).toFixed(1)} %`);
    assert.ok(hi / lo > 1.2, 'a +30 % cadence change must be clearly visible');
  }
});

test('grading rewards a clean ride and is not bought with fail-loop points', () => {
  assert.equal(computeRideGrade({ rank: 1, hazardClears: 6, hazardFails: 0, sprintsAchieved: 2, sprintsPlanned: 2 }), 'S');
  assert.equal(computeRideGrade({ rank: 1, hazardClears: 6, hazardFails: 0, sprintsAchieved: 1, sprintsPlanned: 2 }), 'A');
  assert.equal(computeRideGrade({ rank: 6, hazardClears: 2, hazardFails: 9, sprintsAchieved: 0, sprintsPlanned: 1 }), 'C');
});

test('Chained stages in one session play on the same baseline; a new session picks up the update', async () => {
  const { makeHeadlessGame } = await import('./support/headless-race.js');
  const { game } = makeHeadlessGame(STAGES[0], 74);
  assert.equal(game.profile.rpmBase, 74);
  // What _finishRace leaves behind: the stored profile already carries the next baseline.
  game._storedRpmBase = 81;
  game.profile = { ...game.profile, rpmBase: 81 };
  game._startRace();
  assert.equal(game.profile.rpmBase, 74, 'second stage of the session keeps the locked baseline');
  game.returnToTitle();
  game._startRace();
  assert.equal(game.profile.rpmBase, 81, 'next session uses the updated baseline');
});

test('Leaving during the next-stage load never starts a race; a failed load frees the switch', async () => {
  const { makeHeadlessGame } = await import('./support/headless-race.js');
  const { game } = makeHeadlessGame(STAGES[0], 74);
  let release;
  game.renderer = { loadStage: () => new Promise((r) => { release = r; }), syncTrackEntities() {}, prefetchStageAssets() {} };
  game.phase = 'finished';
  let started = 0;
  const realStart = game._startRace.bind(game);
  game._startRace = () => { started++; };
  const p = game.advanceToNextStageAndPlay();
  await game.advanceToNextStageAndPlay(); // double trigger while loading is ignored
  game.returnToTitle();
  release();
  await p;
  assert.equal(started, 0, 'home during load wins');
  assert.equal(game.phase, 'title');

  // Load failure: no unhandled rejection, switch flag released, next attempt works.
  game.phase = 'finished';
  game.renderer.loadStage = () => Promise.reject(new Error('net down'));
  await game.advanceToNextStageAndPlay();
  assert.equal(game._switchingStage, false);
  game.renderer.loadStage = () => Promise.resolve();
  await game.advanceToNextStageAndPlay();
  assert.equal(started, 1);
  game._startRace = realStart;
});
