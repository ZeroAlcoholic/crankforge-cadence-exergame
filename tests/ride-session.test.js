import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RideSession, AUTO_CONTINUE_SEC, AUTO_CONTINUE_MIN_RPM } from '../src/web/game/ride-session.js';
import { AdaptiveQuality, QUALITY_TIERS } from '../src/web/render/adaptive-quality.js';

function runSummary(s, rpmFn, seconds, dt = 0.05) {
  let fired = 0;
  for (let t = 0; t < seconds; t += dt) if (s.tickSummary({ rpm: rpmFn(t), dt }).fire) fired++;
  return fired;
}

test('Auto-continue fires once after pedalling through the countdown', () => {
  const s = new RideSession();
  s.armAutoContinue();
  assert.equal(runSummary(s, () => 70, AUTO_CONTINUE_SEC + 3), 1);
});

test('Resting holds the countdown; it resumes where it stopped', () => {
  const s = new RideSession();
  s.armAutoContinue();
  runSummary(s, () => 70, AUTO_CONTINUE_SEC / 2);
  assert.equal(runSummary(s, () => 0, 60), 0, 'a rider who stops is never pushed into a stage');
  const left = s.countdown;
  assert.ok(left > 0 && left < AUTO_CONTINUE_SEC);
  assert.equal(runSummary(s, () => 70, left + 0.2), 1);
});

test('Slow soft-pedalling below the threshold does not count; not armed means never fires', () => {
  const s = new RideSession();
  s.armAutoContinue();
  assert.equal(runSummary(s, () => AUTO_CONTINUE_MIN_RPM - 1, 30), 0);
  s.cancelAutoContinue();
  assert.equal(runSummary(s, () => 90, 30), 0);
  assert.equal(new RideSession().tickSummary({ rpm: 90, dt: 1 }).armed, false);
});

test('Session totals accumulate riding time and stages; reset clears them', () => {
  const s = new RideSession();
  s.tickRiding(90); s.recordStage(1.9);
  s.tickRiding(80); s.recordStage(2.1);
  assert.equal(s.activeSec, 170);
  assert.equal(s.stagesDone, 2);
  assert.ok(Math.abs(s.distanceKm - 4.0) < 1e-9);
  s.reset();
  assert.equal(s.activeSec + s.stagesDone + s.distanceKm, 0);
});

test('Adaptive quality: sustained low FPS steps down; a single hitch or good FPS does not', () => {
  const q = new AdaptiveQuality({ lowFps: 40, sustainSamples: 3 });
  for (const f of [25, 60, 25, 60, 59, 58]) assert.equal(q.sample(f), null);
  assert.equal(q.tierIndex, 0);
  assert.equal(q.sample(30), null);
  assert.equal(q.sample(30), null);
  assert.equal(q.sample(30)?.name, QUALITY_TIERS[1].name);
  for (let i = 0; i < 100; i++) q.sample(10);
  assert.equal(q.tierIndex, QUALITY_TIERS.length - 1, 'stops at the lowest tier');
  for (let i = 0; i < 100; i++) assert.equal(q.sample(60), null, 'never steps back up');
  assert.throws(() => q.sample(NaN), /finite/);
});

test('Lower tiers never cost more than higher ones', () => {
  for (let i = 1; i < QUALITY_TIERS.length; i++) {
    assert.ok(QUALITY_TIERS[i].pixelRatioCap <= QUALITY_TIERS[i - 1].pixelRatioCap);
    assert.ok(!QUALITY_TIERS[i].bloom || QUALITY_TIERS[i - 1].bloom);
  }
});

test('Baseline is locked for the whole session and released by reset', () => {
  const s = new RideSession();
  assert.equal(s.lockRpmBase(74), 74);
  assert.equal(s.lockRpmBase(81), 74, 'a later stage cannot move the session baseline');
  s.addCruise(80 * 100, 100);
  s.addCruise(90 * 100, 100);
  assert.equal(s.cruiseMean(11), 85);
  assert.equal(new RideSession().cruiseMean(11), null, 'too little data -> no estimate');
  s.reset();
  assert.equal(s.lockRpmBase(81), 81);
});

test('Adaptive quality: resetRun clears a slow streak so stalls across a pause do not add up', () => {
  const q = new AdaptiveQuality({ lowFps: 40, sustainSamples: 3 });
  q.sample(20); q.sample(20);
  q.resetRun();
  assert.equal(q.sample(20), null);
  assert.equal(q.tierIndex, 0);
});
