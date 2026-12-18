import test from 'node:test';
import assert from 'node:assert/strict';
import { drawObjectives, judgeObjectives, OBJECTIVE_POOL } from '../src/web/game/ride-objectives.js';
import { rideStage, STAGES, RIDERS } from './support/headless-race.js';

const FULL = { ghostLabel: '你的最佳', medals: { gold: 160, silver: 180, bronze: 200 }, chasesTotal: 2, pickupsPlanned: 10, medalPickups: 2, hazards: 4, sprintsPlanned: 2 };
const facts = (o = {}) => ({ finished: false, rank: 4, sec: 100, ghostDeltaSec: 1, caught: 0, escaped: 0, pickupsTaken: 0, medalsTaken: 0, maxCombo: 0, hazardFails: 0, sprintsAchieved: 0, sprintsMissed: 0, ...o });
const one = (id, ctx = FULL) => {
  const def = OBJECTIVE_POOL.find((d) => d.id === id);
  return [{ id, ...def.make(ctx), state: 'open' }];
};

test('rides draw different goals, never two from the same group, only what the ride offers', () => {
  const seen = new Set();
  for (let seed = 1; seed <= 60; seed++) {
    const goals = drawObjectives(FULL, seed);
    assert.equal(goals.length, 3);
    const groups = goals.map((g) => OBJECTIVE_POOL.find((d) => d.id === g.id).group);
    assert.equal(new Set(groups).size, 3, `seed ${seed}: two goals from one group`);
    seen.add(goals.map((g) => g.id).sort().join());
  }
  assert.ok(seen.size >= 15, `only ${seen.size} different goal sets in 60 rides`);
  const bare = { ghostLabel: null, medals: null, chasesTotal: 0, pickupsPlanned: 0, medalPickups: 0, hazards: 0, sprintsPlanned: 0 };
  for (let seed = 1; seed <= 30; seed++) {
    for (const g of drawObjectives(bare, seed)) assert.ok(['combo', 'podium'].includes(g.id), `${g.id} drawn without its feature`);
  }
});

test('live goals: done when reached, failed the moment they are broken, else judged at the finish', () => {
  const p = one('pickups');
  assert.equal(p[0].target, 7);
  assert.deepEqual(judgeObjectives(p, facts({ pickupsTaken: 6 })), []);
  assert.equal(judgeObjectives(p, facts({ pickupsTaken: 7 }))[0].state, 'done');
  assert.deepEqual(judgeObjectives(p, facts({ pickupsTaken: 0, finished: true })), [], 'a settled goal is not judged again');

  const c = one('no_caught');
  assert.equal(judgeObjectives(c, facts({ caught: 1 }))[0].state, 'failed');
  const c2 = one('no_caught');
  assert.deepEqual(judgeObjectives(c2, facts()), []);
  assert.equal(judgeObjectives(c2, facts({ finished: true }))[0].state, 'done');

  const g = one('beat_ghost');
  assert.deepEqual(judgeObjectives(g, facts({ ghostDeltaSec: -5 })), [], 'leading mid-ride is not yet a win');
  assert.equal(judgeObjectives(g, facts({ ghostDeltaSec: -0.1, finished: true }))[0].state, 'done');
  assert.equal(judgeObjectives(one('beat_ghost'), facts({ ghostDeltaSec: 0.1, finished: true }))[0].state, 'failed');

  const t = one('medal_time');
  assert.equal(judgeObjectives(t, facts({ sec: 181 }))[0].state, 'failed', 'past the time it is lost even before the finish');
  assert.equal(judgeObjectives(one('medal_time'), facts({ sec: 179, finished: true }))[0].state, 'done');

  const s = one('all_sprints');
  assert.equal(judgeObjectives(s, facts({ sprintsMissed: 1, sprintsAchieved: 1 }))[0].state, 'failed');
  assert.equal(judgeObjectives(one('podium'), facts({ rank: 3, finished: true }))[0].state, 'done');
  assert.equal(judgeObjectives(one('podium'), facts({ rank: 4, finished: true }))[0].state, 'failed');
  assert.throws(() => judgeObjectives([{ id: 'nope', state: 'open' }], facts()));
});

test('in the real game loop: goals are drawn, judged and paid; an attentive ride clears more than a tired one', () => {
  let attentiveDone = 0;
  let easyDone = 0;
  for (const st of STAGES) {
    const a = rideStage(st, RIDERS.attentive(), { maxSec: 900 });
    const e = rideStage(st, RIDERS.easy85(), { maxSec: 900 });
    for (const r of [a, e]) {
      assert.equal(r.objectives.list.length, 3, `${st.id}: three goals`);
      assert.ok(r.objectives.list.every((o) => o.state !== 'open'), `${st.id}: every goal is settled at the finish`);
    }
    attentiveDone += a.objectives.done;
    easyDone += e.objectives.done;
  }
  assert.ok(attentiveDone > easyDone, `attentive ${attentiveDone} vs easy ${easyDone}`);
});

test('restarting the same stage draws new goals', async () => {
  const { makeHeadlessGame } = await import('./support/headless-race.js');
  const { game } = makeHeadlessGame(STAGES[3], 74);
  const sets = new Set();
  for (let i = 0; i < 12; i++) {
    game._startRace();
    sets.add(game.objectives.map((o) => o.id).join());
  }
  assert.ok(sets.size >= 4, `only ${sets.size} goal sets across 12 restarts`);
});
