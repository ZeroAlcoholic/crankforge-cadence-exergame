import test from 'node:test';
import assert from 'node:assert/strict';
import { makeHeadlessGame, STAGES } from './support/headless-race.js';
import { Da1605Emulator } from './support/da1605-emulator.js';
import { onPageHidden } from '../src/web/game/standby-control.js';

const DT = 1 / 60;
const BASE = 74;

/** Rides one sprint at `effort`, away from the page for `awaySec` half-way; returns the game. */
function sprintWithBreak(effort, awaySec) {
  const { game } = makeHeadlessGame(STAGES[0], BASE);
  const em = new Da1605Emulator({ seed: 3 });
  let t = 0;
  const run = (sec, u) => {
    for (const end = t + sec; t < end; t += DT) {
      for (const p of em.step(t * 1000, DT, BASE * u)) game._onSensorPacket(p);
      const snap = game.pipeline.tick(t * 1000);
      if (game.phase === 'playing') game._stepRace(DT, snap);
    }
  };
  run(5, effort);
  game.rehitNextTriggerDist = Infinity;
  game._triggerRehitSprint();
  run(10, effort);
  if (awaySec) {
    onPageHidden(game);
    run(awaySec, 0);
  }
  run(16, effort);
  assert.equal(game.rehitCompleted, 1, 'the sprint must have ended');
  return game;
}

test('a break in the middle of a sprint does not count against its average', () => {
  const whole = sprintWithBreak(1.3, 0).rehitPeakAvgRpm;
  for (const away of [3, 8, 20]) {
    const g = sprintWithBreak(1.3, away);
    assert.ok(Math.abs(g.rehitPeakAvgRpm - whole) < BASE * 0.05, `${away} s away: ${g.rehitPeakAvgRpm} vs ${whole}`);
    assert.equal(g.rehitAchieved, 1);
  }
});

test('a break does not turn a slow sprint into a good one', () => {
  assert.equal(sprintWithBreak(1.0, 8).rehitAchieved, 0);
});

test('leaving a race in the middle of a jump leaves nothing switched on', () => {
  const { game } = makeHeadlessGame(STAGES[0], BASE);
  Object.assign(game, { nitroTimer: 3, boostTimer: 2, feverTier: 4, drafting: true });
  game.parkourOut = { ...game.parkourOut, yOffset: 2.5, airborne: true };
  game.returnToTitle();
  assert.deepEqual([game.nitroTimer, game.boostTimer, game.feverTier, game.drafting], [0, 0, 1, false]);
  assert.equal(game.parkourOut.yOffset, 0);
  assert.equal(game.parkourOut.airborne, false);
});
