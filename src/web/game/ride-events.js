/**
 * Ride-event director: the things that happen *between* obstacles, so every stretch of road
 * asks the rider for something and rewards effort right away.
 *
 * - Timed pickups (flag / paint / medal) appear ahead with a countdown. Each kind carries an
 *   effort u (cadence / baseline); the countdown is the time that effort takes to cover the
 *   distance with the rider's current speed modifiers, so a goal is always a cadence: the flag
 *   is a bit under baseline, the paint a bit over, the medal a real push. Too slow: it fades.
 *   Short boosts can still help the rider make one, which is intended.
 * - Chase segments: a stage-themed pursuer runs behind the rider for a stretch. Holding the
 *   baseline slowly pulls away; dropping well below it lets the pursuer catch up. Being
 *   caught costs multipliers, never the race, so a tired rider is pressed, not punished out.
 *
 * Placement is seeded per ride, so the same stage plays differently each time, and never
 * overlaps obstacles, gates or the start/finish, so only one demand is on screen at a time.
 * Pure logic: no rendering, audio or DOM.
 */
import { targetWorldSpeed } from './effort-model.js';
import { REHIT_DURATION_SEC, GATE_CUE_M } from './ride-rules.js';
import { TELEGRAPH_RANGE_M } from './parkour-physics.js';

/** Distance from where a pickup appears to where it sits. */
export const PICKUP_AHEAD_M = 160;
export const PICKUP_COLLECT_RADIUS_M = 4;
export const PICKUP_KINDS = Object.freeze({
  // The label names what the pickup gives (power-ups.js), so the rider knows why to chase it.
  flag: Object.freeze({ effort: 0.95, points: 300, icon: '🛡️', label: '護盾旗' }),
  paint: Object.freeze({ effort: 1.08, points: 500, icon: '🚀', label: '氮氣塗裝' }),
  medal: Object.freeze({ effort: 1.2, points: 1000, icon: '⭐', label: '雙倍獎章' }),
});
const KIND_WEIGHTS = [['flag', 0.45], ['paint', 0.33], ['medal', 0.22]];

/** A chase is a short interval burst, not a long grind. */
export const CHASE_LEN_M = 320;
export const CHASE_WARN_M = 100;
export const CHASE_START_GAP_M = 12;
export const CHASE_RESET_GAP_M = 12;
export const CHASE_GIVEUP_GAP_M = 50;
export const CHASE_CLOSE_GAP_M = 6;
/** Pursuer runs at the speed this fraction of the rider's baseline effort earns. */
export const PURSUER_EFFORT = 0.95;
/** Each catch slows the pursuer a little, so a struggling rider is not caught over and over. */
export const PURSUER_EASE_PER_CATCH = 0.04;
/** After this many catches the pursuer drops back: a resting rider gets no stream of hits. */
export const CHASE_MAX_CATCHES = 2;

export const CHASE_THEMES = Object.freeze({
  alpine_valley: Object.freeze({ icon: '🪨', name: '滾落巨石' }),
  red_rock_canyon: Object.freeze({ icon: '🌪️', name: '紅岩沙暴' }),
  glacier_peak: Object.freeze({ icon: '❄️', name: '雪崩' }),
  neon_harbor: Object.freeze({ icon: '🚓', name: '追緝警車' }),
});

const START_CLEAR_M = 140;
const CHASE_EARLIEST_M = 450;
const CHASE_JITTER_M = 15;
const FINISH_CLEAR_M = 120;
// Each obstacle's and gate's own cue stretch stays free of other demands.
const HAZARD_BEFORE_M = TELEGRAPH_RANGE_M + 10;
const HAZARD_AFTER_M = 60;
const GATE_BEFORE_M = GATE_CUE_M + 10;
const GATE_AFTER_M = 30;
// A sprint asks for full effort; a pickup there would show a second, lower cadence goal.
// Chases may share a sprint: both ask for more and the chase shows no cadence of its own.
// The stretch reserved is what a sprint covers at the top of the effort curve.
const SPRINT_LEAD_M = 40;
const SPRINT_SPAN_M = REHIT_DURATION_SEC * targetWorldSpeed(1.6);

export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hashString(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

export function sprintIntervals(sprintStarts = []) {
  return sprintStarts.map((s) => [s - SPRINT_LEAD_M, s + SPRINT_SPAN_M]);
}

/** Road stretches already taken by obstacles, gates, recovery, start and finish, over the whole race. */
export function blockedIntervals({ hazards = [], gateDistances = [], recovery = [], lapLen, laps = 1 }) {
  const out = [[0, START_CLEAR_M], [lapLen * laps - FINISH_CLEAR_M, lapLen * laps]];
  for (let lap = 0; lap < laps; lap++) {
    const o = lap * lapLen;
    for (const h of hazards) {
      const end = Math.max(h.endM ?? h.startM, h.highTrackEndM ?? 0);
      out.push([o + h.startM - HAZARD_BEFORE_M, o + end + HAZARD_AFTER_M]);
    }
    for (const g of gateDistances) out.push([o + g - GATE_BEFORE_M, o + g + GATE_AFTER_M]);
    for (const [a, b] of recovery) out.push([o + a, o + b]);
  }
  return out;
}

/** Complement of the blocked intervals inside [from, to], sorted. */
export function freeWindows(blocked, from, to) {
  const sorted = blocked.map(([a, b]) => [Math.max(from, a), Math.min(to, b)]).filter(([a, b]) => b > a)
    .sort((x, y) => x[0] - y[0]);
  const free = [];
  let cur = from;
  for (const [a, b] of sorted) {
    if (a > cur) free.push([cur, a]);
    cur = Math.max(cur, b);
  }
  if (cur < to) free.push([cur, to]);
  return free;
}

function pickKind(rand) {
  let r = rand();
  for (const [k, w] of KIND_WEIGHTS) {
    if (r < w) return k;
    r -= w;
  }
  return KIND_WEIGHTS[0][0];
}

/**
 * Plan one ride. Chases first (they need the longest free stretches), then pickups fill the
 * remaining free road, spaced by a random gap so their rhythm is not predictable.
 */
export function planRideEvents({ stageId, hazards, gateDistances, recovery = [], sprintStarts = [], lapLen, laps = 1, seed, chaseCount = 0 }) {
  const rand = mulberry32(seed);
  const raceLen = lapLen * laps;
  const blocked = blockedIntervals({ hazards, gateDistances, recovery, lapLen, laps });
  const theme = CHASE_THEMES[stageId] || { icon: '⚠️', name: '追兵' };

  const chases = [];
  for (let i = 0; i < chaseCount; i++) {
    const need = CHASE_WARN_M + CHASE_LEN_M;
    // Not right after the start: the rider is still getting up to speed there.
    const fits = freeWindows(blocked, CHASE_EARLIEST_M, raceLen).filter(([a, b]) => b - a >= need);
    if (fits.length === 0) break;
    const [a, b] = fits[Math.floor(rand() * fits.length)];
    // At one end of the window, so the rest of it stays in one piece, long enough for a pickup.
    const slack = b - a - need;
    const jitter = rand() * Math.min(slack, CHASE_JITTER_M);
    const startM = a + CHASE_WARN_M + (rand() < 0.5 ? jitter : slack - jitter);
    const chase = { id: `chase${i}`, startM, endM: startM + CHASE_LEN_M, ...theme };
    chases.push(chase);
    blocked.push([startM - CHASE_WARN_M, chase.endM + HAZARD_AFTER_M]);
  }
  chases.sort((x, y) => x.startM - y.startM);

  const pickups = [];
  for (const [a, b] of freeWindows([...blocked, ...sprintIntervals(sprintStarts)], 0, raceLen)) {
    let cursor = a + 20 + rand() * 40;
    while (cursor + PICKUP_AHEAD_M + 10 <= b) {
      pickups.push({ id: `p${pickups.length}`, kind: pickKind(rand), spawnAtM: cursor, atM: cursor + PICKUP_AHEAD_M });
      cursor += PICKUP_AHEAD_M + 40 + rand() * 100;
    }
  }
  return { chases, pickups };
}

export class RideEvents {
  constructor(plan) {
    this.pickups = plan.pickups.map((p) => ({ ...p, state: 'pending', remainingSec: 0, lifetimeSec: 0 }));
    this.chases = plan.chases.map((c) => ({ ...c, state: 'pending', gapM: CHASE_START_GAP_M, catches: 0, close: false }));
  }

  get activePickup() {
    return this.pickups.find((p) => p.state === 'active') || null;
  }

  get activeChase() {
    return this.chases.find((c) => c.state === 'warned' || c.state === 'active') || null;
  }

  /** Speed (m/s) the rider must average from now to reach the active pickup in time. */
  requiredSpeed(distanceM) {
    const p = this.activePickup;
    if (!p) return null;
    return Math.max(0, p.atM - distanceM) / Math.max(0.1, p.remainingSec);
  }

  /**
   * @param {{distanceM:number, worldSpeedMs:number, grade:number, dt:number, running:boolean,
   *   mods?:{drafting?:boolean, feverTier?:number}}} s
   *   running: false while an obstacle fail/rewind is playing; timers and the pursuer hold.
   *   useShield: called when the pursuer reaches the rider; true if a shield took the hit, which
   *   then neither counts as a catch nor can end the chase.
   *   ease: share of a pickup's effort asked of a tired rider (fatigue-assist.js).
   *   mods: the rider's lasting speed modifiers. Pickup timers and the pursuer use the same
   *   ones, so the goals stay cadence goals instead of getting easier as FEVER stacks up.
   */
  step({ distanceM, worldSpeedMs, grade = 0, dt, running, mods = {}, ease = 1, useShield = () => false }) {
    const events = [];
    if (!running) return events;

    for (const p of this.pickups) {
      if (p.state === 'pending' && distanceM >= p.spawnAtM && distanceM < p.atM) {
        const k = PICKUP_KINDS[p.kind];
        p.lifetimeSec = (p.atM - distanceM) / targetWorldSpeed(k.effort * ease, grade, mods);
        p.remainingSec = p.lifetimeSec;
        p.state = 'active';
        events.push({ type: 'pickup_spawn', pickup: p });
      } else if (p.state === 'active') {
        p.remainingSec = Math.max(0, p.remainingSec - dt);
        if (distanceM >= p.atM - PICKUP_COLLECT_RADIUS_M) {
          p.state = 'collected';
          events.push({ type: 'pickup_collect', pickup: p });
        } else if (p.remainingSec <= 0) {
          p.state = 'expired';
          events.push({ type: 'pickup_expire', pickup: p });
        }
      }
    }

    for (const c of this.chases) {
      if (c.state === 'pending' && distanceM >= c.startM - CHASE_WARN_M) {
        c.state = 'warned';
        events.push({ type: 'chase_warn', chase: c });
      }
      if (c.state === 'warned' && distanceM >= c.startM) {
        c.state = 'active';
        c.gapM = CHASE_START_GAP_M;
        events.push({ type: 'chase_start', chase: c });
      }
      if (c.state !== 'active') continue;
      const ease = Math.max(0.8, 1 - PURSUER_EASE_PER_CATCH * c.catches);
      const pursuer = targetWorldSpeed(PURSUER_EFFORT, grade, mods) * ease;
      c.gapM += (worldSpeedMs - pursuer) * dt;
      if (c.gapM <= 0 && useShield()) {
        c.gapM = CHASE_RESET_GAP_M;
        c.close = false;
        events.push({ type: 'chase_shielded', chase: c });
      } else if (c.gapM <= 0) {
        c.catches += 1;
        c.gapM = CHASE_RESET_GAP_M;
        c.close = false;
        events.push({ type: 'chase_caught', chase: c });
      } else if (!c.close && c.gapM < CHASE_CLOSE_GAP_M) {
        c.close = true;
        events.push({ type: 'chase_close', chase: c });
      } else if (c.close && c.gapM > CHASE_CLOSE_GAP_M * 1.5) {
        c.close = false;
      }
      if (c.gapM >= CHASE_GIVEUP_GAP_M || distanceM >= c.endM || c.catches >= CHASE_MAX_CATCHES) {
        const early = c.gapM >= CHASE_GIVEUP_GAP_M && distanceM < c.endM;
        c.state = 'done';
        events.push({ type: 'chase_end', chase: c, escaped: c.catches === 0, early });
      }
    }
    return events;
  }
}
