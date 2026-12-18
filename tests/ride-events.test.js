import test from 'node:test';
import assert from 'node:assert/strict';

import {
  planRideEvents, blockedIntervals, sprintIntervals, freeWindows, RideEvents, PICKUP_KINDS, PICKUP_AHEAD_M,
  CHASE_LEN_M, CHASE_WARN_M, PURSUER_EFFORT, CHASE_MAX_CATCHES,
} from '../src/web/game/ride-events.js';
import { comboMultiplier, COMBO_CAP, pickupBand } from '../src/web/game/ride-events-feedback.js';
import { TELEGRAPH_RANGE_M } from '../src/web/game/parkour-physics.js';
import { GATE_CUE_M } from '../src/web/game/ride-rules.js';
import { PAINTS, DEFAULT_PAINT, nextPaint, mergeCollection } from '../src/web/game/collectibles.js';
import { STAGES, buildStageCourse, stretchStage } from '../src/web/game/stages.js';
import { targetWorldSpeed } from '../src/web/game/effort-model.js';
import { rehitTriggerDistances } from '../src/web/game/ride-rules.js';

const DT = 1 / 30;

function stageInput(stage, seed) {
  const len = buildStageCourse(stage).totalLength;
  const n = stage.mechanics.cadenceGates || 2;
  return {
    stageId: stage.id,
    hazards: stage.parkourHazards,
    gateDistances: Array.from({ length: n }, (_, i) => (len * (i + 1)) / (n + 1)),
    sprintStarts: rehitTriggerDistances(len * (stage.laps || 1), stage.mechanics.rehitSprints),
    lapLen: len,
    seed,
    chaseCount: stage.mechanics.chases,
  };
}

const overlaps = (a0, a1, b0, b1) => a0 < b1 && b0 < a1;

test('plan: same seed same layout, other seed other layout', () => {
  const s = STAGES[1];
  assert.deepEqual(planRideEvents(stageInput(s, 7)), planRideEvents(stageInput(s, 7)));
  const layouts = new Set([1, 2, 3, 4, 5].map((k) => JSON.stringify(planRideEvents(stageInput(s, k)))));
  assert.ok(layouts.size >= 4, `only ${layouts.size} distinct layouts from 5 seeds`);
});

test('plan: pickups and chases never sit on obstacles, gates, sprints, start or finish', () => {
  for (const stage of STAGES) {
    for (let seed = 1; seed <= 25; seed++) {
      const input = stageInput(stage, seed);
      const blocked = blockedIntervals(input);
      const sprints = sprintIntervals(input.sprintStarts);
      assert.equal(sprints.length, stage.mechanics.rehitSprints || 0);
      const plan = planRideEvents(input);
      // Checked against the cue ranges the rider actually sees, not the planner's own margins.
      const cues = [
        ...stage.parkourHazards.map((h) => [h.startM - TELEGRAPH_RANGE_M, Math.max(h.endM ?? h.startM, h.highTrackEndM ?? 0), h.id]),
        ...input.gateDistances.map((g) => [g - GATE_CUE_M, g, 'gate']),
      ];
      for (const p of plan.pickups) {
        for (const [x, y, id] of cues) assert.ok(!overlaps(p.spawnAtM, p.atM, x, y), `${stage.id}/${seed}: ${p.id} inside ${id} cue`);
      }
      for (const c of plan.chases) {
        for (const [x, y, id] of cues) assert.ok(!overlaps(c.startM - CHASE_WARN_M, c.endM, x, y), `${stage.id}/${seed}: ${c.id} inside ${id} cue`);
      }
      for (const p of plan.pickups) {
        for (const [x, y] of sprints) assert.ok(!overlaps(p.spawnAtM, p.atM, x, y), `${stage.id}/${seed}: ${p.id} during a sprint`);
      }
      // Two-sprint stages keep less free road; they always still get some.
      const minPickups = (stage.mechanics.rehitSprints || 0) >= 2 ? 2 : 3;
      assert.ok(plan.pickups.length >= minPickups, `${stage.id}/${seed}: ${plan.pickups.length} pickups`);
      assert.equal(plan.chases.length, stage.mechanics.chases, `${stage.id}/${seed}: planned chases do not fit`);
      const spans = [
        ...plan.pickups.map((p) => [p.spawnAtM, p.atM, p.id]),
        ...plan.chases.map((c) => [c.startM - CHASE_WARN_M, c.endM, c.id]),
      ];
      for (const [a, b, id] of spans) {
        for (const [x, y] of blocked) assert.ok(!overlaps(a, b, x, y), `${stage.id}/${seed}: ${id} [${a},${b}] hits [${x},${y}]`);
        for (const [c, d, id2] of spans) if (id2 !== id) assert.ok(!overlaps(a, b, c, d), `${id} overlaps ${id2}`);
      }
    }
  }
});

test('freeWindows is the complement of the blocked stretches', () => {
  assert.deepEqual(freeWindows([[10, 20], [15, 30], [50, 60]], 0, 100), [[0, 10], [30, 50], [60, 100]]);
  assert.deepEqual(freeWindows([[0, 100]], 0, 100), []);
});

function runPickup(kind, effort, { stallSec = 0 } = {}) {
  const ev = new RideEvents({ pickups: [{ id: 'p0', kind, spawnAtM: 100, atM: 100 + PICKUP_AHEAD_M }], chases: [] });
  let d = 100;
  const v = targetWorldSpeed(effort, 0);
  for (let t = 0; t < 60; t += DT) {
    const running = t >= stallSec;
    const out = ev.step({ distanceM: d, worldSpeedMs: v, dt: DT, running });
    if (running) d += v * DT;
    for (const e of out) if (e.type === 'pickup_collect' || e.type === 'pickup_expire') return e.type;
  }
  return 'none';
}

test('pickup: holding the kind\'s cadence makes it, falling short lets it vanish', () => {
  for (const [kind, k] of Object.entries(PICKUP_KINDS)) {
    assert.equal(runPickup(kind, k.effort + 0.03), 'pickup_collect', `${kind} at its effort`);
    assert.equal(runPickup(kind, k.effort - 0.08), 'pickup_expire', `${kind} below its effort`);
  }
  assert.ok(PICKUP_KINDS.flag.effort < 1 && PICKUP_KINDS.medal.effort > PICKUP_KINDS.paint.effort);
});

test('pickup: the countdown holds while an obstacle rewind is playing', () => {
  assert.equal(runPickup('paint', PICKUP_KINDS.paint.effort + 0.03, { stallSec: 5 }), 'pickup_collect');
});

test('pickup: FEVER does not make the goal easier (timer uses the same modifiers)', () => {
  const k = PICKUP_KINDS.medal;
  const ev = new RideEvents({ pickups: [{ id: 'p0', kind: 'medal', spawnAtM: 0, atM: PICKUP_AHEAD_M }], chases: [] });
  ev.step({ distanceM: 0, worldSpeedMs: 0, dt: DT, running: true, mods: { feverTier: 4 } });
  const p = ev.pickups[0];
  assert.ok(Math.abs(p.lifetimeSec - PICKUP_AHEAD_M / targetWorldSpeed(k.effort, 0, { feverTier: 4 })) < 1e-9);
});

function runChase(effort) {
  const ev = new RideEvents({ pickups: [], chases: [{ id: 'c0', startM: 200, endM: 200 + CHASE_LEN_M, icon: 'x', name: 'x' }] });
  const v = targetWorldSpeed(effort, 0);
  const types = [];
  let d = 0;
  for (let t = 0; t < 120 && !types.includes('chase_end'); t += DT) {
    for (const e of ev.step({ distanceM: d, worldSpeedMs: v, dt: DT, running: true })) types.push(e.type);
    d += v * DT;
  }
  return { types, chase: ev.chases[0] };
}

test('chase: baseline escapes, falling well below gets caught but the race goes on', () => {
  const ok = runChase(1.0);
  assert.deepEqual(ok.types.filter((t) => t !== 'chase_close'), ['chase_warn', 'chase_start', 'chase_end']);
  assert.equal(ok.chase.catches, 0);
  const slow = runChase(0.75);
  assert.ok(slow.chase.catches >= 1, 'slow rider never caught');
  assert.ok(slow.types.includes('chase_end'), 'a caught rider must still reach the end of the chase');
  assert.ok(PURSUER_EFFORT < 1, 'the pursuer must be beatable at the rider\'s own baseline');
});

test('chase: a resting rider is caught a bounded number of times, then the pursuer drops back', () => {
  for (const effort of [0.6, 0.3, 0.1]) {
    const r = runChase(effort);
    assert.equal(r.chase.catches, CHASE_MAX_CATCHES, `effort ${effort}`);
    assert.equal(r.types.filter((t) => t === 'chase_caught').length, CHASE_MAX_CATCHES);
    assert.ok(r.types.includes('chase_end'), `effort ${effort}: chase never ended`);
  }
  const near = runChase(PURSUER_EFFORT - 0.02);
  assert.ok(near.chase.catches < CHASE_MAX_CATCHES, 'nearly keeping up must not hit the cap');
});

test('an active pickup goal above the band floor becomes the floor; below it changes nothing', () => {
  const band = [0.88, 1.12];
  const withPickup = (kind) => ({ rideEvents: { activePickup: kind ? { kind } : null } });
  assert.deepEqual(pickupBand(withPickup(null), band), band);
  assert.deepEqual(pickupBand(withPickup('flag'), [1.0, 1.3]), [1.0, 1.3], 'goal under the floor');
  for (const kind of Object.keys(PICKUP_KINDS)) {
    const b = pickupBand(withPickup(kind), band);
    assert.ok(Math.abs(b[0] - PICKUP_KINDS[kind].effort) < 1e-9, `${kind}: floor is the goal`);
    assert.ok(b[1] > b[0]);
  }
});

test('combo multiplier grows with the streak and is capped', () => {
  assert.equal(comboMultiplier(0), 1);
  assert.ok(comboMultiplier(3) > comboMultiplier(2));
  assert.equal(comboMultiplier(COMBO_CAP + 50), comboMultiplier(COMBO_CAP));
});

test('paints: new ones first, then cycle; collection merge keeps the default and rejects junk', () => {
  const fromEmpty = nextPaint([], DEFAULT_PAINT);
  assert.notEqual(fromEmpty.paint.id, DEFAULT_PAINT, 'a new rider\'s first paint must change the car');
  const first = nextPaint([DEFAULT_PAINT], DEFAULT_PAINT);
  assert.equal(first.isNew, true);
  assert.notEqual(first.paint.id, DEFAULT_PAINT);
  const all = PAINTS.map((p) => p.id);
  const cyc = nextPaint(all, all[all.length - 1]);
  assert.deepEqual([cyc.isNew, cyc.paint.id], [false, all[0]]);

  const merged = mergeCollection({ medals: 2, flags: 1 }, { paintsUnlocked: ['gold'], medals: 1, flags: 3, carPaint: 'gold' });
  assert.deepEqual(merged, { paintsUnlocked: [DEFAULT_PAINT, 'gold'], carPaint: 'gold', medals: 3, flags: 4 });
  assert.throws(() => mergeCollection({}, { paintsUnlocked: ['nope'] }), /unknown paint id/);
});

test('every lower-road-only hazard on the real stages stays under its high track', () => {
  let n = 0;
  for (const stage of STAGES) {
    for (const h of stage.parkourHazards.filter((x) => x.lowerOnly)) {
      n++;
      const under = stage.parkourHazards.some(
        (g) => g.type === 'gap' && g.highTrackEndM !== undefined && h.startM >= g.endM && h.endM <= g.highTrackEndM
      );
      assert.ok(under, `${stage.id}: ${h.id} [${h.startM},${h.endM}] sticks out from under the bridge`);
    }
  }
  assert.ok(n >= 1, 'no lower-road hazards found');
});

test('stretch keeps a lower-road hazard at its offset from its bridge, and rejects an orphan', () => {
  const st = {
    id: 'x', controlPoints: [[0, 0, 0]],
    parkourHazards: [
      { id: 'g', type: 'gap', startM: 100, endM: 130, highTrackEndM: 300 },
      { id: 'm', type: 'mud', startM: 250, endM: 290, lowerOnly: true },
    ],
  };
  const [g, m] = stretchStage(st, 2).parkourHazards;
  assert.equal(m.startM - g.startM, 150);
  assert.ok(m.endM <= g.highTrackEndM);
  const orphan = { ...st, parkourHazards: [{ id: 'm', type: 'mud', startM: 250, endM: 290, lowerOnly: true }] };
  assert.throws(() => stretchStage(orphan, 2), /not under any high track/);
});

test('course stretch moves obstacles with the road but keeps their size', () => {
  const st = { id: 'x', controlPoints: [[0, 1, 2]], parkourHazards: [{ id: 'm', type: 'mud', startM: 100, endM: 140 }, { id: 'g', type: 'gap', startM: 50, endM: 80, highTrackEndM: 300 }] };
  const out = stretchStage(st, 2);
  assert.deepEqual(out.controlPoints, [[0, 2, 4]]);
  assert.deepEqual(out.parkourHazards.map((h) => [h.startM, h.endM, h.highTrackEndM]), [[200, 240, undefined], [100, 130, 350]]);
});
