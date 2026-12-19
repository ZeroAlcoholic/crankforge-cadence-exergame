import test from 'node:test';
import assert from 'node:assert/strict';
import { updateStageRecord, courseVersion, currentBestScore, topRidesForStage, SCORING_VERSION } from '../src/web/game/stage-records.js';
import { GhostRecorder, GhostPlayback } from '../src/web/game/ghost-pace.js';
import { medalTable, medalFor } from '../src/web/game/medal-pace.js';
import { nextMedalGap, pickGhost } from '../src/web/game/ride-pace-feedback.js';
import { MEDAL_PACE } from '../src/web/game/medal-pace.generated.js';
import { STAGES } from '../src/web/game/stages.js';

const ride = (sec, extra = {}) => ({ grade: 'A', score: 1000, sec, medal: null, ghost: { step: 0.5, d: [0, 50], endSec: sec }, ...extra });

test('first clear stores a time but is not a "new record"; a faster ride is, a slower one is not', () => {
  const a = updateStageRecord(undefined, ride(200), 'v1');
  assert.equal(a.firstClear, true);
  assert.equal(a.newBestTime, false);
  assert.equal(a.record.bestSec, 200);
  const slower = updateStageRecord(a.record, ride(210), 'v1');
  assert.equal(slower.newBestTime, false);
  assert.equal(slower.record.bestSec, 200);
  assert.equal(slower.record.ghost, a.record.ghost, 'a slower ride keeps the best ride as the ghost');
  const faster = updateStageRecord(slower.record, ride(190, { ghost: { step: 0.5, d: [0, 60], endSec: 190 } }), 'v1');
  assert.equal(faster.newBestTime, true);
  assert.equal(faster.previousBestSec, 200);
  assert.equal(faster.record.bestSec, 190);
  assert.equal(faster.record.ghost.endSec, 190);
  assert.equal(faster.record.clears, 3);
});

test('a changed course starts a fresh record and keeps the old one as legacy', () => {
  const old = { bestGrade: 'S', bestScore: 90000, bestSec: 95, clears: 7 }; // pre-versioning shape
  const up = updateStageRecord(old, ride(200), 'v2');
  assert.equal(up.record.bestSec, 200, 'the old, shorter course time is not an unbeatable target');
  assert.equal(up.record.clears, 1);
  assert.equal(up.firstClear, true);
  assert.deepEqual(up.record.legacy, { bestGrade: 'S', bestScore: 90000, bestSec: 95 });
  const same = updateStageRecord(up.record, ride(180), 'v2');
  assert.deepEqual(same.record.legacy, up.record.legacy);
});

test('best medal and grade only go up', () => {
  const a = updateStageRecord(undefined, ride(150, { medal: 'gold', grade: 'S' }), 'v').record;
  const b = updateStageRecord(a, ride(170, { medal: 'bronze', grade: 'B' }), 'v').record;
  assert.equal(b.bestMedal, 'gold');
  assert.equal(b.bestGrade, 'S');
  const c = updateStageRecord(undefined, ride(170, { medal: null }), 'v').record;
  assert.equal(c.bestMedal, null);
  assert.throws(() => updateStageRecord(undefined, ride(NaN), 'v'));
});

test('ghost playback reproduces the recorded pace and the ahead/behind time', () => {
  const rec = new GhostRecorder();
  for (let t = 0; t <= 20.001; t += 1 / 60) rec.sample(t, t * 10); // 10 m/s
  const pb = new GhostPlayback(rec.finish(20, 200));
  assert.ok(Math.abs(pb.distanceAt(7.25) - 72.5) < 0.2);
  assert.ok(Math.abs(pb.timeAt(130) - 13) < 0.05);
  assert.ok(Math.abs(pb.deltaSec(12, 130) - -1) < 0.05, 'reaching 130 m at 12 s is 1 s ahead');
  assert.ok(pb.deltaSec(15, 130) > 1.9, 'reaching it at 15 s is 2 s behind');
  assert.equal(pb.distanceAt(99), 200, 'the ghost waits at the finish');
  assert.throws(() => new GhostPlayback({ step: 0.5, d: [0] }));
});

test('medal table matches every current course (regenerate with scripts/gen-medal-pace.mjs)', () => {
  for (const s of STAGES) {
    const t = medalTable(s);
    assert.ok(t, `${s.id}: medal table is for ${MEDAL_PACE[s.id]?.version}, course is ${courseVersion(s)}`);
    assert.ok(t.gold < t.silver && t.silver < t.bronze, `${s.id}: medal order`);
    assert.ok(t.goldTrace.d.length > 10);
  }
});

test('medal thresholds and the next-medal gap', () => {
  const table = { gold: 160, silver: 180, bronze: 200 };
  assert.equal(medalFor(160, table), 'gold');
  assert.equal(medalFor(160.1, table), 'silver');
  assert.equal(medalFor(200, table), 'bronze');
  assert.equal(medalFor(200.1, table), null);
  assert.equal(nextMedalGap(150, table), null);
  assert.deepEqual(nextMedalGap(188, table), { id: 'silver', label: '銀牌', sec: 8 });
  assert.equal(nextMedalGap(230, table).id, 'bronze');
  assert.equal(medalFor(100, null), null);
});

test('ghost choice: own best on this course, else the gold pace; an old-course best is not used', () => {
  const s = STAGES[0];
  const mine = { version: courseVersion(s), ghost: { step: 0.5, d: [0, 10, 20], endSec: 1 } };
  assert.equal(pickGhost(s, mine).kind, 'pb');
  assert.equal(pickGhost(s, { ...mine, version: 'old' }).kind, 'gold');
  assert.equal(pickGhost(s, undefined).kind, 'gold');
});

test('a rewind does not make the ghost go backwards', () => {
  const rec = new GhostRecorder();
  let t = 0;
  for (; t < 5; t += 0.1) rec.sample(t, t * 10);
  for (; t < 8; t += 0.1) rec.sample(t, 20); // rewound behind the furthest point
  for (; t < 12; t += 0.1) rec.sample(t, 20 + (t - 8) * 10);
  const tr = rec.finish(12, 60);
  for (let i = 1; i < tr.d.length; i++) assert.ok(tr.d[i] >= tr.d[i - 1], `sample ${i} went backwards`);
  const pb = new GhostPlayback(tr);
  assert.ok(pb.timeAt(55) > 11, 'reaching 55 m includes the time lost to the rewind');
});

test('store: a real ride sets the stage record; a keyboard/replay ride sets none', async () => {
  const { CrankforgeStore } = await import('../src/web/storage/store.js');
  const mem = new Map();
  const prevLs = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) },
  });
  try {
    const store = new CrankforgeStore();
    const s = STAGES[0];
    const base = { stageId: s.id, rank: 2, score: 5000, grade: 'A', elapsedSec: 190, distanceKm: 4, maxSpeedKmh: 80,
      overtakes: 1, gatesCleared: 1, sprintRawAvg: 0, nextRpmBase: 74, courseVersion: courseVersion(s), medal: 'bronze' };
    const sim = await store.recordRide({ ...base, simulated: true, sec: 150, ghost: { step: 0.5, d: [0, 5], endSec: 150 } });
    assert.equal(sim.stageResult, null);
    assert.equal(sim.medal, null);
    assert.equal(sim.profile.stageRecords[s.id], undefined);
    assert.equal(sim.profile.bestScore, 0);
    const real = await store.recordRide({ ...base, simulated: false, sec: 190, ghost: { step: 0.5, d: [0, 5], endSec: 190 } });
    assert.equal(real.stageResult.firstClear, true);
    assert.equal(real.medal, 'bronze');
    const rec = (await store.getProfile()).stageRecords[s.id];
    assert.equal(rec.bestSec, 190);
    assert.equal(rec.ghost.endSec, 190, 'the ghost trace is stored with the record');
    assert.equal(real.stageResult.record.ghost, undefined, 'the summary does not carry the trace');
  } finally {
    if (prevLs) Object.defineProperty(globalThis, 'localStorage', prevLs);
    else delete globalThis.localStorage;
  }
});

test('medal table is current: re-riding the reference riders gives the stored times', async () => {
  // Course version catches geometry changes; this catches physics, speed and mechanics changes.
  const { buildMedalPace } = await import('../scripts/gen-medal-pace.mjs');
  const fresh = buildMedalPace();
  for (const s of STAGES) {
    const { goldTrace: _a, ...stored } = MEDAL_PACE[s.id];
    const { goldTrace: _b, ...now } = fresh[s.id];
    assert.deepEqual(stored, now, `${s.id}: medal times are stale — run scripts/gen-medal-pace.mjs`);
  }
});

test('the ghost car leaves the road once its run is over, and stays during auto-pause', async () => {
  const { ghostDistance } = await import('../src/web/game/ride-pace-feedback.js');
  const playback = new GhostPlayback({ step: 0.5, d: [0, 100, 200], endSec: 1 });
  const game = { ghost: { playback }, course: { totalLength: 150 }, phase: 'playing', elapsedSec: 0.5 };
  assert.equal(ghostDistance(game), 10);
  game.phase = 'paused';
  assert.equal(ghostDistance(game), 10);
  game.elapsedSec = 1;
  assert.equal(ghostDistance(game), null, 'a finished ghost does not wrap back to the start');
  game.phase = 'title';
  game.elapsedSec = 0.5;
  assert.equal(ghostDistance(game), null);
});

// Kicker ramps and power-ups add points, so a best score from older scoring rules is not a
// fair target; a best time is about the course and stays.
test('older scoring rules: the time record stands, the score record restarts and is kept as legacy', () => {
  const old = { version: 'v1', bestGrade: 'A', bestScore: 50000, bestSec: 180, bestMedal: null, clears: 4, ghost: null }; // no scoreVersion
  assert.equal(currentBestScore(old, 'v1'), 0, 'old-rules best is not shown as the target');
  const up = updateStageRecord(old, ride(190, { score: 30000 }), 'v1');
  assert.equal(up.record.bestSec, 180, 'time record kept');
  assert.equal(up.newBestTime, false);
  assert.equal(up.record.bestScore, 30000, 'score record restarts under the new rules');
  assert.equal(up.newBestScore, false, 'the first score under new rules is not announced as beating anything');
  assert.equal(up.record.scoreVersion, SCORING_VERSION);
  assert.equal(up.record.legacy.bestScore, 50000);
  assert.equal(currentBestScore(up.record, 'v1'), 30000);

  const better = updateStageRecord(up.record, ride(195, { score: 31000 }), 'v1');
  assert.equal(better.newBestScore, true);
  assert.equal(better.previousBestScore, 30000);
  const worse = updateStageRecord(better.record, ride(170, { score: 100 }), 'v1');
  assert.equal(worse.newBestScore, false);
  assert.equal(worse.record.bestScore, 31000);
  assert.equal(worse.newBestTime, true);
  assert.equal(currentBestScore(worse.record, 'v2'), 0, 'another course version shows no best');
});

test('stage top rides: own real rides on this course and rules, best score first', () => {
  const base = { stageId: 'a', courseVersion: 'v1', scoreVersion: SCORING_VERSION, simulated: false, at: 't' };
  const rides = [
    { ...base, id: 1, score: 500, sec: 200 },
    { ...base, id: 2, score: 900, sec: 210 },
    { ...base, id: 3, score: 900, sec: 190 },
    { ...base, id: 4, score: 9999, simulated: true },
    { ...base, id: 5, score: 9999, stageId: 'b' },
    { ...base, id: 6, score: 9999, courseVersion: 'v0' },
    { ...base, id: 7, score: 9999, scoreVersion: undefined },
    ...[10, 11, 12, 13].map((id) => ({ ...base, id, score: id, sec: 300 })),
  ];
  const top = topRidesForStage(rides, { stageId: 'a', version: 'v1' });
  assert.deepEqual(top.map((r) => r.id), [3, 2, 1, 13, 12]);
});
