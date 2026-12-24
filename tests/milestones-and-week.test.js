import test from 'node:test';
import assert from 'node:assert/strict';
import { MILESTONES, perksFor, milestonesPassed, ownedPaints, nextMilestone } from '../src/web/game/milestones.js';
import { MILESTONE_PAINTS, PAINTS, paintById, nextPaint, mergeCollection } from '../src/web/game/collectibles.js';
import { ExhaustFlames } from '../src/web/render/exhaust-flames.js';
import { choosePaint, refreshTitle } from '../src/web/game/title-garage.js';
import { dayKey, addRideDay, weekDots } from '../src/web/game/ride-week.js';
import { CrankforgeStore } from '../src/web/storage/store.js';
import { startPowerUps } from '../src/web/game/power-up-feedback.js';
import { makeHeadlessGame, STAGES } from './support/headless-race.js';

test('every milestone gives something that works in the game', () => {
  const flames = new ExhaustFlames({ add() {} });
  for (const m of MILESTONES) {
    const { paint, shield, flame } = m.gives;
    assert.ok(paint || shield || flame, `${m.title} gives nothing to use`);
    if (paint) {
      assert.equal(paintById(paint).id, paint, 'the car can wear it');
      assert.ok(ownedPaints({ totalKm: m.km }).some((p) => p.id === paint));
      assert.ok(!ownedPaints({ totalKm: m.km - 0.1 }).some((p) => p.id === paint));
    }
    if (flame) flames.setBoostPalette(flame); // throws for a palette that does not exist
  }
  assert.throws(() => flames.setBoostPalette('nope'));
});

test('the start shield is up from its milestone on, not before', () => {
  const km = MILESTONES.find((m) => m.gives.shield).km;
  const { game } = makeHeadlessGame(STAGES[0], 74);
  game.profile.totalKm = km - 0.1;
  startPowerUps(game);
  assert.equal(game.powerUps.has('shield'), false);
  game.profile.totalKm = km;
  startPowerUps(game);
  assert.equal(game.powerUps.has('shield'), true);
});

test('pickups never give a milestone paint; a chosen one is kept in the profile', () => {
  const ids = new Set(MILESTONE_PAINTS.map((p) => p.id));
  const all = PAINTS.map((p) => p.id);
  for (let i = 0; i <= all.length; i++) assert.ok(!ids.has(nextPaint(all.slice(0, i), all[0]).paint.id));
  assert.equal(mergeCollection({}, { carPaint: MILESTONE_PAINTS[0].id }).carPaint, MILESTONE_PAINTS[0].id);
});

test('choosing a paint keeps it; one that is not unlocked is refused', async () => {
  const { game } = makeHeadlessGame(STAGES[0], 74);
  let saved = null;
  game.store = { getProfile: async () => ({ rpmBase: 90 }), saveProfile: async (p) => { saved = p; } };
  await assert.rejects(choosePaint(game, 'master'), /not unlocked/);
  game.profile.totalKm = 5;
  await choosePaint(game, 'coast');
  assert.deepEqual(saved, { rpmBase: 90, carPaint: 'coast' }, 'the stored baseline is not overwritten');
});

test('milestones passed in one ride are named once', () => {
  assert.deepEqual(milestonesPassed(4, 16).map((m) => m.km), [5, 15]);
  assert.deepEqual(milestonesPassed(5, 6), []);
  assert.deepEqual(perksFor(0), { paints: [], shield: false, flame: null, title: null });
});

test('week dots: Monday first, only this week, in local time', () => {
  const sunday = new Date(2026, 11, 27, 0, 30);
  const days = addRideDay(addRideDay(addRideDay([], new Date(2026, 11, 20)), new Date(2026, 11, 21, 23, 50)), sunday);
  const dots = weekDots(days, sunday);
  assert.equal(dots.length, 7);
  assert.deepEqual(dots.map((d) => d.done), [true, false, false, false, false, false, true]);
  assert.equal(dots.findIndex((d) => d.today), 6);
  assert.equal(dayKey(sunday), '2026-12-27');
  assert.equal(addRideDay(days, sunday).length, days.length, 'two rides a day are one dot');
});

test('a real ride marks its day; a keyboard ride does not', async () => {
  const ride = { score: 1, distanceKm: 1, at: new Date(2026, 11, 24, 8).toISOString() };
  const store = new CrankforgeStore();
  assert.deepEqual((await store.recordRide({ ...ride, simulated: true })).profile.rideDays, []);
  assert.deepEqual((await store.recordRide(ride)).profile.rideDays, ['2026-12-24']);
});

test('distance left reads zero only once the milestone is reached', () => {
  for (const m of MILESTONES) {
    assert.ok(nextMilestone(m.km - 0.01).remainingKm > 0);
    assert.notEqual(nextMilestone(m.km).nextTitle, m.title);
  }
});

test('leaving a ride puts the owned paint back on the car; the title is redrawn only on the title', () => {
  const { game } = makeHeadlessGame(STAGES[0], 74);
  const worn = [];
  game.renderer = { setCarPaint: (c) => worn.push(c) };
  let drawn = 0;
  game.ui = { onStagesReady: () => { drawn += 1; }, onPhaseChange() {} };
  refreshTitle(game);
  assert.equal(drawn, 0, 'riding');
  game.returnToTitle();
  assert.equal(drawn, 1);
  assert.deepEqual(worn, [paintById(game.profile.carPaint).color]);
});

test('milestones are earned by real distance only', async () => {
  const store = new CrankforgeStore();
  const km = (await store.recordRide({ distanceKm: 4, simulated: true })).profile.totalKm;
  assert.equal(km, 0);
  assert.equal((await store.recordRide({ distanceKm: 4 })).profile.totalKm, 4);
});
