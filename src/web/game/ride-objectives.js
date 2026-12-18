/**
 * Ride challenges: each ride draws a few goals from a pool, so the same course asks for
 * something different each time (beat the ghost, never get caught, collect, a clean run...).
 * Only goals the ride can offer are drawn (no chase goal on a ride without a chase). Goals are
 * judged on plain facts, so the rules are testable without the game loop.
 */
import { mulberry32 } from './ride-events.js';

export const OBJECTIVES_PER_RIDE = 3;
export const OBJECTIVE_POINTS = 800;
export const ALL_CLEAR_POINTS = 1500;
const PICKUP_SHARE = 0.7;
const COMBO_TARGET = 5;

const fmt = (sec) => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;

/**
 * status(facts, target) returns 'open', 'done' or 'failed'. A goal that can only be judged at
 * the finish stays 'open' until facts.finished.
 */
export const OBJECTIVE_POOL = Object.freeze([
  {
    id: 'beat_ghost', group: 'pace',
    available: (c) => Boolean(c.ghostLabel),
    make: (c) => ({ label: `👻 贏過${c.ghostLabel}` }),
    status: (f) => (!f.finished ? 'open' : f.ghostDeltaSec < 0 ? 'done' : 'failed'),
  },
  {
    id: 'medal_time', group: 'pace',
    available: (c) => Boolean(c.medals),
    make: (c) => ({ label: `⏱ ${fmt(c.medals.silver)} 內完賽`, target: c.medals.silver }),
    status: (f, t) => (f.sec > t ? 'failed' : f.finished ? 'done' : 'open'),
  },
  {
    id: 'no_caught', group: 'chase',
    available: (c) => c.chasesTotal > 0,
    make: () => ({ label: '🛡️ 不被追兵追上' }),
    status: (f) => (f.caught > 0 ? 'failed' : f.finished ? 'done' : 'open'),
  },
  {
    id: 'escape_all', group: 'chase',
    available: (c) => c.chasesTotal > 1,
    make: (c) => ({ label: `💨 甩開全部 ${c.chasesTotal} 波追兵`, target: c.chasesTotal }),
    status: (f, t) => (f.escaped >= t ? 'done' : f.finished ? 'failed' : 'open'),
  },
  {
    id: 'pickups', group: 'collect',
    available: (c) => c.pickupsPlanned >= 3,
    make: (c) => {
      const n = Math.ceil(c.pickupsPlanned * PICKUP_SHARE);
      return { label: `🎁 拿到 ${n} 個道具`, target: n };
    },
    status: (f, t) => (f.pickupsTaken >= t ? 'done' : f.finished ? 'failed' : 'open'),
  },
  {
    id: 'medal_pickup', group: 'collect',
    available: (c) => c.medalPickups > 0,
    make: () => ({ label: '🏅 搶到一面獎章' }),
    status: (f) => (f.medalsTaken > 0 ? 'done' : f.finished ? 'failed' : 'open'),
  },
  {
    id: 'combo', group: 'flow',
    available: () => true,
    make: () => ({ label: `🔗 連擊達到 ${COMBO_TARGET}`, target: COMBO_TARGET }),
    status: (f, t) => (f.maxCombo >= t ? 'done' : f.finished ? 'failed' : 'open'),
  },
  {
    id: 'clean_run', group: 'flow',
    available: (c) => c.hazards > 0,
    make: () => ({ label: '✨ 所有機關一次過' }),
    status: (f) => (f.hazardFails > 0 ? 'failed' : f.finished ? 'done' : 'open'),
  },
  {
    id: 'all_sprints', group: 'effort',
    available: (c) => c.sprintsPlanned > 0,
    make: (c) => ({ label: `🔥 ${c.sprintsPlanned} 次衝刺全達標`, target: c.sprintsPlanned }),
    status: (f, t) => (f.sprintsMissed > 0 ? 'failed' : f.sprintsAchieved >= t ? 'done' : f.finished ? 'failed' : 'open'),
  },
  {
    id: 'podium', group: 'effort',
    available: () => true,
    make: () => ({ label: '🏁 前 3 名完賽' }),
    status: (f) => (!f.finished ? 'open' : f.rank <= 3 ? 'done' : 'failed'),
  },
]);

/** Draw goals for one ride: different groups, so one ride never asks the same thing twice. */
export function drawObjectives(ctx, seed, count = OBJECTIVES_PER_RIDE) {
  const rand = mulberry32(seed >>> 0);
  const pool = OBJECTIVE_POOL.filter((o) => o.available(ctx));
  const picked = [];
  const groups = new Set();
  while (picked.length < count && pool.length) {
    const i = Math.floor(rand() * pool.length);
    const [o] = pool.splice(i, 1);
    if (groups.has(o.group)) continue;
    groups.add(o.group);
    picked.push({ id: o.id, ...o.make(ctx), state: 'open' });
  }
  return picked;
}

/** Update goal states; returns the goals whose state changed this call. */
export function judgeObjectives(objectives, facts) {
  const changed = [];
  for (const o of objectives) {
    if (o.state !== 'open') continue;
    const def = OBJECTIVE_POOL.find((d) => d.id === o.id);
    if (!def) throw new Error(`judgeObjectives: unknown goal "${o.id}"`);
    const next = def.status(facts, o.target);
    if (next !== 'open') {
      o.state = next;
      changed.push(o);
    }
  }
  return changed;
}
