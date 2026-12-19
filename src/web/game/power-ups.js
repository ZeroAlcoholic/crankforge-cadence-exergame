/**
 * Power-ups from timed pickups. A pickup used to give points and little else, so nothing
 * about the next stretch changed. Each kind now grants an ability that changes play for a
 * while and shows on the car and in the HUD:
 *   flag  -> shield: absorbs the next chase catch or the FEVER/combo loss of one obstacle fail
 *   medal -> double: every point earned counts twice for DOUBLE_SEC
 *   paint -> nitro:  new paint, and the nitro gauge jumps by NITRO_GAUGE_GAIN
 * Every pickup is earned by holding a cadence (ride-events.js), so the abilities reward
 * effort; none of them lowers what an obstacle or a kicker asks for. Pure logic.
 */

export const SHIELD_MAX_SEC = 40;
export const DOUBLE_SEC = 15;
export const NITRO_GAUGE_GAIN = 0.5;

export const POWER_UPS = Object.freeze({
  shield: Object.freeze({ icon: '🛡️', label: '護盾', sec: SHIELD_MAX_SEC }),
  double: Object.freeze({ icon: '⭐', label: '雙倍分數', sec: DOUBLE_SEC }),
});

export const PICKUP_POWER = Object.freeze({ flag: 'shield', medal: 'double', paint: 'nitro' });

export function powerForPickup(kind) {
  const power = PICKUP_POWER[kind];
  if (!power) throw new Error(`power-ups: no power for pickup "${kind}"`);
  return power;
}

export class PowerUps {
  constructor() {
    this.active = new Map(); // kind -> { remainingSec, totalSec }
  }

  /** Start (or refill) a timed power. */
  grant(kind) {
    const def = POWER_UPS[kind];
    if (!def) throw new Error(`power-ups: "${kind}" is not a timed power`);
    this.active.set(kind, { remainingSec: def.sec, totalSec: def.sec });
  }

  has(kind) {
    return this.active.has(kind);
  }

  /** Use up a power now (the shield when it blocks). True if it was active. */
  consume(kind) {
    return this.active.delete(kind);
  }

  /** @returns {string[]} powers that ran out this frame */
  step(dt) {
    const ended = [];
    for (const [kind, st] of this.active) {
      st.remainingSec -= dt;
      if (st.remainingSec <= 0) {
        this.active.delete(kind);
        ended.push(kind);
      }
    }
    return ended;
  }

  hud() {
    return [...this.active].map(([kind, st]) => ({
      kind, icon: POWER_UPS[kind].icon, label: POWER_UPS[kind].label,
      remainingSec: st.remainingSec, ratio: st.remainingSec / st.totalSec,
    }));
  }
}

/**
 * Score doubling without touching every place that adds points: each frame, the points
 * gained since the last frame are added once more while "double" is active.
 */
export function doubleScoreStep(score, lastScore, doubling) {
  const gain = score - lastScore;
  return doubling && gain > 0 ? score + gain : score;
}
