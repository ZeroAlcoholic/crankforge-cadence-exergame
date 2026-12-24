import test from 'node:test';
import assert from 'node:assert/strict';
import { makeHeadlessGame, STAGES } from './support/headless-race.js';
import { stepRivals, startRivals } from '../src/web/game/rivals.js';
import { MAX_DUELS } from '../src/web/game/rival-duel.js';

const DT = 1 / 60;

/** The rider cruises at `speed`; the field is stepped by the real code. */
function cruise(game, sec, speed, each = () => {}) {
  for (let i = 0; i < sec * 60; i++) {
    game.worldSpeedMs = speed;
    game.totalDistanceM += speed * DT;
    stepRivals(game, DT);
    each();
  }
}

function justBehindLast() {
  const { game } = makeHeadlessGame(STAGES[0], 74);
  startRivals(game);
  game.totalDistanceM = game.rivals[4].distanceM - 10;
  return game;
}

test('a passed rival comes back in front, inside the slipstream, and is passed again', () => {
  const game = justBehindLast();
  const r = game.rivals[4];
  const phases = [];
  let towed = 0;
  cruise(game, 40, 21, () => {
    const ahead = r.distanceM > game.totalDistanceM;
    if (phases.at(-1) !== ahead) phases.push(ahead);
    if (ahead && game.drafting && phases.length >= 3) towed += DT;
  });
  assert.deepEqual(phases, [true, false, true, false], 'passed, came back, passed for good');
  assert.ok(towed > 5, `only ${towed.toFixed(1)} s in its slipstream`);
});

test('no counter-attack on a recovery stretch, in a sprint or near the line; the number is bounded', () => {
  for (const block of [(g) => { g.recovery = true; }, (g) => { g.rehitActive = true; }, (g) => { g.duelFar = true; }]) {
    const game = justBehindLast();
    if (block(game), game.duelFar) {
      const shift = game.course.totalLength * 0.85 - game.totalDistanceM;
      game.totalDistanceM += shift;
      for (const r of game.rivals) r.distanceM += shift;
    }
    game.recovery = false;
    cruise(game, 1, 40); // pass it
    block(game);
    cruise(game, 12, 21);
    assert.equal(game.duel.count, 0);
  }
  const game = justBehindLast();
  game.course = { ...game.course, totalLength: 1e6 };
  cruise(game, 200, 24);
  assert.ok(game.duel.count >= 1 && game.duel.count <= MAX_DUELS, `${game.duel.count} duels`);
});

test('on a recovery stretch the gaps to the field hold', () => {
  const game = justBehindLast();
  cruise(game, 3, 18);
  game.recovery = true;
  cruise(game, 2, 18);
  const gaps = game.rivals.map((r) => r.distanceM - game.totalDistanceM);
  cruise(game, 20, 18);
  game.rivals.forEach((r, i) => assert.ok(Math.abs(r.distanceM - game.totalDistanceM - gaps[i]) < 1, r.name));
});

test('one tow gives one slingshot', () => {
  const game = justBehindLast();
  game.recovery = false;
  const r = game.rivals[4];
  let shots = 0;
  let prev = game.score;
  for (let i = 0; i < 60 * 20; i++) {
    r.distanceM = game.totalDistanceM + 12; // stays right in front
    game.worldSpeedMs = 20;
    stepRivals(game, DT);
    if (game.score > prev) shots += 1;
    prev = game.score;
  }
  assert.equal(shots, 1);
});

test('after a counter-attack the road stays quiet, whoever is passed next', () => {
  const game = justBehindLast();
  game.course = { ...game.course, totalLength: 1e6 };
  let endedAt = null;
  let startedAt = null;
  let t = 0;
  let stage = 'none';
  cruise(game, 200, 24, () => {
    t += DT;
    const s = game.duel.stage;
    if (stage === 'hold' && s === 'none' && endedAt === null) {
      endedAt = t;
      const next = game.rivals.find((r) => !r.answered);
      next.passed = false;
      next.distanceM = game.totalDistanceM - 3; // passed the moment the duel is over
    }
    if (stage === 'waiting' && s === 'attack' && endedAt !== null) startedAt ??= t;
    stage = s;
  });
  assert.ok(endedAt !== null && startedAt !== null, 'two counter-attacks took place');
  assert.ok(startedAt - endedAt >= 13.9, `${(startedAt - endedAt).toFixed(1)} s apart`);
});

test('a rider set back behind the passed rival gets no counter-attack, and none is used up', () => {
  const game = justBehindLast();
  cruise(game, 1, 40);
  assert.equal(game.duel.stage, 'waiting');
  game.totalDistanceM -= 70; // an obstacle fail rewinds the rider
  cruise(game, 6, 18);
  assert.equal(game.duel.count, 0);
  assert.ok(game.rivals.every((r) => !r.answered));
});
