// How a ride feels, as numbers: rides every stage in the real game loop with several riders and
// reports how often the game talks, how long boosts and FEVER last, where the ride is quiet,
// how the rank moves, and what a simulated minute costs to compute.
//
// Run:  node --import ./tests/support/register-headless.mjs scripts/ux-metrics.mjs [options]
//   --save <file>     store the readings as JSON
//   --compare <file>  print before -> after against stored readings, with the pass/fail checks
//   --cost-only       only the compute cost
//   --brief           one line per ride
//
// Tuning riders are the ones the rules were tuned on; check riders were not used for tuning.
import { readFileSync, writeFileSync } from 'node:fs';
import { makeHeadlessGame, STAGES, RIDERS } from '../tests/support/headless-race.js';
import { Da1605Emulator } from '../tests/support/da1605-emulator.js';
import { HAPTIC_PATTERNS } from '../src/web/game/haptic-feedback.js';
import { GATE_CUE_M } from '../src/web/game/ride-rules.js';

const DT = 1 / 60;
/** How long the page keeps a toast on screen (crankforge-grand-tour.html showToast). */
const TOAST_SEC = 2.2;
const QUIET_MIN_SEC = 20;
const MAX_SEC = 900;

const attentive = RIDERS.attentive();
const scaled = (k) => (t, c) => attentive(t, c) * k;
/** Effort left on each stage for the rider who fades through the tour. */
const FADE = [1, 0.95, 0.9, 0.85];

export const METRIC_RIDERS = [
  { id: 'attentive', set: 'tune', base: 74, make: () => attentive },
  { id: 'steadyBase', set: 'tune', base: 74, make: () => RIDERS.steadyBase() },
  { id: 'easy85', set: 'tune', base: 74, make: () => RIDERS.easy85() },
  { id: 'base60', set: 'check', base: 60, make: () => attentive },
  { id: 'base90', set: 'check', base: 90, make: () => attentive },
  { id: 'fading', set: 'check', base: 74, make: (i) => scaled(FADE[i]) },
];

/** One ride of the real loop. `watch` is called after every frame; without it nothing is recorded. */
function ride(stage, rider, base, watch = null, wire = null) {
  const { game } = makeHeadlessGame(stage, base);
  wire?.(game);
  const em = new Da1605Emulator({ seed: 1 });
  let t = 0;
  while (t < MAX_SEC && game.phase !== 'finished') {
    const ms = t * 1000;
    const seg = game.course.sampleAtDistance(game.totalDistanceM % game.course.totalLength).segment;
    const rpm = Math.max(0, rider(t, {
      seg, base, game, rehit: game.rehitActive, tel: game.parkourTelegraph,
      pickup: game.rideEvents?.activePickup || null, chase: game.rideEvents?.activeChase || null,
    }));
    for (const pkt of em.step(ms, DT, rpm)) game._onSensorPacket(pkt);
    const res = game._stepRace(DT, game.pipeline.tick(ms));
    watch?.(t, game, res);
    t += DT;
  }
  if (game.phase !== 'finished') throw new Error(`${stage.id}: ride did not finish in ${MAX_SEC} s`);
  return { game, sec: t };
}

export function measureRide(stage, rider, base) {
  const toasts = [];
  const haptics = [];
  let cues = 0;
  let t = 0;
  let noise = false; // something was said, buzzed or sounded this frame
  const m = {
    boost: 0, nitro: 0, draft: 0, inBand: 0, chase: 0, pickup: 0, tel: 0, sprint: 0, mult: 0,
    tier: [0, 0, 0, 0, 0], rankDrops: 0, quiet: [],
  };
  let quietFrom = 0;
  let prevRank = null;
  const { game, sec } = ride(stage, rider, base, (now, g, res) => {
    if (g.boostTimer > 0 || g.nitroTimer > 0) m.boost += DT;
    if (g.nitroTimer > 0) m.nitro += DT;
    if (g.drafting) m.draft += DT;
    if (g.inTargetBand) m.inBand += DT;
    m.tier[g.feverTier] += DT;
    m.mult += g.feverTier * DT;
    if (prevRank !== null && g.rank > prevRank) m.rankDrops += 1;
    prevRank = g.rank;
    const chase = g.rideEvents?.activeChase;
    if (chase) m.chase += DT;
    if (g.rideEvents?.activePickup) m.pickup += DT;
    if (g.parkourTelegraph) m.tel += DT;
    if (g.rehitActive) m.sprint += DT;
    // Quiet = the game asks for nothing (obstacle, pickup, chase, sprint, gate) and nothing was
    // said, buzzed or sounded (a ring counts as a sound).
    const asked = g.parkourTelegraph || g.rideEvents?.activePickup || chase || g.rehitActive
      || g.parkour.airborne || g.parkour.state !== 'running' || (res && res.nextGateDist < GATE_CUE_M);
    if (asked || noise) {
      if (now - quietFrom >= QUIET_MIN_SEC) m.quiet.push([quietFrom, now]);
      quietFrom = now + DT;
    }
    noise = false;
    t = now + DT;
  }, (g) => {
    g.ui = new Proxy({}, { get: (_, k) => (k === 'showToast' ? (msg) => { toasts.push([t, msg]); noise = true; } : () => {}) });
    g.audio = new Proxy({}, {
      get: (_, k) => (k === 'playCue' || k === 'playPrismCollect' ? () => { cues += 1; noise = true; } : () => {}),
    });
    g.haptics = { pulse: (type) => { haptics.push([t, type]); noise = true; return true; } };
  });
  let covered = 0;
  for (let i = 1; i < toasts.length; i++) if (toasts[i][0] - toasts[i - 1][0] < TOAST_SEC) covered += 1;
  let hapticCut = 0;
  for (let i = 1; i < haptics.length; i++) {
    const len = (HAPTIC_PATTERNS[haptics[i - 1][1]] || []).reduce((a, b) => a + b, 0) / 1000;
    if (haptics[i][0] - haptics[i - 1][0] < len) hapticCut += 1;
  }
  return {
    sec, rank: game.rank, score: Math.round(game.score), fails: game.parkourFails, clears: game.parkourClears,
    toasts: toasts.length, covered, cues, haptics: haptics.length, hapticCut,
    boostSec: m.boost, nitroSec: m.nitro, draftSec: m.draft, inBandShare: m.inBand / sec,
    tierSec: m.tier.slice(1), meanMult: m.mult / sec, rankDrops: m.rankDrops,
    chaseSec: m.chase, pickupSec: m.pickup, telSec: m.tel, sprintSec: m.sprint,
    quiet: m.quiet.map(([a, b]) => [Math.round(a), Math.round(b - a)]),
    toastLog: toasts,
  };
}

const median = (xs) => [...xs].sort((a, b) => a - b)[xs.length >> 1];

/** Milliseconds of CPU per simulated minute of riding, median of `repeats` full sets. */
export function measureCost(repeats = 9) {
  const set = () => {
    let simSec = 0;
    const t0 = performance.now();
    for (const [i, stage] of STAGES.entries()) {
      for (const r of METRIC_RIDERS.slice(0, 3)) simSec += ride(stage, r.make(i), r.base).sec;
    }
    return (performance.now() - t0) / (simSec / 60);
  };
  set();
  set(); // compiled code only: the first passes measure the compiler
  const runs = Array.from({ length: repeats }, set);
  return { median: median(runs), min: Math.min(...runs), max: Math.max(...runs) };
}

const f0 = (x) => x.toFixed(0);
const pct = (x) => `${(x * 100).toFixed(0)}%`;

function printRide(id, r) {
  console.log(`-- ${id}: ${f0(r.sec)}s rank ${r.rank} score ${r.score} | fails ${r.fails}/${r.fails + r.clears} | toasts ${r.toasts} covered ${r.covered} | haptics ${r.haptics} cut ${r.hapticCut} | cues ${r.cues}`);
  console.log(`   boost ${f0(r.boostSec)}s (${pct(r.boostSec / r.sec)}) nitro ${f0(r.nitroSec)}s | FEVER 1x ${pct(r.tierSec[0] / r.sec)} 2x ${pct(r.tierSec[1] / r.sec)} 3x ${pct(r.tierSec[2] / r.sec)} 4x ${pct(r.tierSec[3] / r.sec)} mean ${r.meanMult.toFixed(2)}x | in band ${pct(r.inBandShare)}`);
  console.log(`   draft ${r.draftSec.toFixed(1)}s | rank drops ${r.rankDrops} | quiet >=${QUIET_MIN_SEC}s: ${r.quiet.length}${r.quiet.length ? ` (${r.quiet.map(([a, b]) => `${b}s@${a}s`).join(', ')})` : ''}`);
}

const HALF = (b, a) => a < b / 2;
/** [name, reading, rule(before, after), riders it applies to] */
const CHECKS = [
  ['toasts covered = 0', (r) => r.covered, (b, a) => a === 0],
  ['boost time < half', (r) => r.boostSec, HALF],
  ['toasts < half', (r) => r.toasts, HALF],
  ['haptics < half', (r) => r.haptics, HALF],
  ['4x time < half', (r) => r.tierSec[3], HALF, ['attentive', 'steadyBase', 'base60', 'base90']],
  ['2x+ time up', (r) => r.tierSec[1] + r.tierSec[2] + r.tierSec[3], (b, a) => a > b, ['easy85', 'fading']],
  ['2x+ share up', (r) => (r.tierSec[1] + r.tierSec[2] + r.tierSec[3]) / r.sec, (b, a) => a > b, ['easy85']],
  ['fails < half', (r) => r.fails, HALF, ['easy85']],
  ['quiet stretches >= 2', (r) => r.quiet.length, (b, a) => a >= 2],
  ['rank drops >= 1', (r) => r.rankDrops, (b, a) => a >= 1, ['attentive', 'base60', 'base90']],
  ['draft time up', (r) => r.draftSec, (b, a) => a > b, ['attentive', 'base60', 'base90']],
];

function compare(before, after) {
  const num = (x) => (Number.isInteger(x) ? String(x) : x.toFixed(x < 1 ? 2 : 1));
  let bad = 0;
  console.log('\n===== before -> after (stage 1 | 2 | 3 | 4)');
  for (const set of ['tune', 'check']) {
    console.log(`--- ${set === 'tune' ? 'tuning riders' : 'check riders (not used for tuning)'}`);
    for (const [name, read, rule, only] of CHECKS) {
      for (const r of METRIC_RIDERS.filter((x) => x.set === set && (!only || only.includes(x.id)))) {
        const cells = STAGES.map((s) => {
          const b = read(before.rides[s.id][r.id]);
          const a = read(after.rides[s.id][r.id]);
          const ok = rule(b, a);
          if (!ok) bad += 1;
          return `${num(b)}->${num(a)}${ok ? '' : ' FAIL'}`;
        });
        console.log(`${name.padEnd(22)} ${r.id.padEnd(11)} ${cells.join(' | ')}`);
      }
    }
  }
  for (const [name, read] of [
    ['score ratio attentive/easy85', (rides) => rides.attentive.score / rides.easy85.score],
    ['mean FEVER gap (x)', (rides) => rides.attentive.meanMult - rides.easy85.meanMult],
  ]) {
    const cells = STAGES.map((s) => {
      const b = read(before.rides[s.id]);
      const a = read(after.rides[s.id]);
      if (!(a < b)) bad += 1;
      return `${b.toFixed(2)}->${a.toFixed(2)}${a < b ? '' : ' FAIL'}`;
    });
    console.log(`${`${name} down`.padEnd(34)} ${cells.join(' | ')}`);
  }
  console.log(`compute ms per simulated minute: ${before.cost.median.toFixed(2)} (${before.cost.min.toFixed(2)}-${before.cost.max.toFixed(2)}) -> ${after.cost.median.toFixed(2)} (${after.cost.min.toFixed(2)}-${after.cost.max.toFixed(2)})`);
  console.log(`checks failed: ${bad}`);
}

function main(argv) {
  const opt = (name) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : null; };
  const cost = measureCost();
  console.log(`compute: ${cost.median.toFixed(2)} ms per simulated minute (min ${cost.min.toFixed(2)}, max ${cost.max.toFixed(2)}, 9 sets of 12 rides)`);
  if (argv.includes('--cost-only')) return;
  const rides = {};
  for (const [i, stage] of STAGES.entries()) {
    rides[stage.id] = {};
    if (!argv.includes('--brief')) console.log(`\n===== ${stage.id}`);
    for (const r of METRIC_RIDERS) {
      const res = measureRide(stage, r.make(i), r.base);
      rides[stage.id][r.id] = res;
      if (!argv.includes('--brief')) printRide(`${r.id} [${r.set}]`, res);
    }
  }
  const out = { cost, rides };
  if (opt('--save')) writeFileSync(opt('--save'), JSON.stringify(out));
  if (opt('--compare')) compare(JSON.parse(readFileSync(opt('--compare'), 'utf8')), out);
}

if (process.argv[1]?.endsWith('ux-metrics.mjs')) main(process.argv.slice(2));
