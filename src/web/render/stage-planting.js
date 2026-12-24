/**
 * Where a stage's scenery stands. A near row lines the road, where speed is felt; groves and
 * outcrops fill the slopes behind it, so the view is closed on both sides and opens where the
 * terrain drops. Positions come from a seeded generator: the same on every ride.
 */
import { seededRandom } from './stage-props.js';

/** Sideways distance from the road's centre at which scenery may begin. */
const CLEAR_M = 7.4;

const pick = (rand, list) => list[Math.floor(rand() * list.length)];

/**
 * @param {object} o
 * @param {string} o.style scenery style of the stage
 * @param {number} o.lengthM one lap
 * @param {number} o.seed
 * @param {object} o.props kinds of built meshes (StageProps.get)
 * @param {(s: number, side: -1|1) => number} o.reach how far the ground of this row goes
 * @param {(prop, spot) => void} o.put spot: { s, out (signed sideways m), yaw, scale, height?, sink?, shadow?, alongRoad? }
 */
export function plantScenery({ style, lengthM, seed, props, reach, put }) {
  const rand = seededRandom(seed);
  /** Put a prop of half-width `half` at `out` m, unless it would stand on other road's ground. */
  const at = (prop, s, side, out, half, spot) => {
    if (out - half < CLEAR_M - 2.2 || out + half > reach(s, side)) return;
    put(prop, { s, out: side * out, yaw: rand() * Math.PI * 2, ...spot });
  };

  if (style === 'neon_city') {
    for (let s = 14; s < lengthM - 14; s += 27) {
      for (const side of [-1, 1]) {
        at(pick(rand, props.tower), s + rand() * 6, side, 18.5 + rand() * 4, 11, { yaw: 0, alongRoad: true, scale: 0.8 + rand() * 0.35 });
        if (rand() < 0.6) at(pick(rand, props.tower), s + rand() * 14, side, 46 + rand() * 22, 14, { yaw: 0, alongRoad: true, scale: 1.1 + rand() * 0.5 });
      }
    }
    return;
  }

  for (let s = 12; s < lengthM - 12; s += 15) {
    for (const side of [-1, 1]) {
      const near = CLEAR_M + 1.2 + rand() * 7;
      if (style === 'canyon') {
        if (rand() < 0.42) {
          const r = 5 + rand() * 7;
          const out = CLEAR_M + r * 1.35 + rand() * 14;
          at(pick(rand, props.mesa), s, side, out, r * 1.3, { scale: r, height: 7 + rand() * 13, sink: 1.5, shadow: out < 18 });
        }
        if (rand() < 0.3) {
          const r = 13 + rand() * 13;
          at(pick(rand, props.mesa), s, side, 52 + rand() * 24, r * 1.3, { scale: r, height: 22 + rand() * 26, sink: 4 });
        }
        if (rand() < 0.75) at(pick(rand, props.rock), s + rand() * 12, side, near, 1.5, { scale: 0.6 + rand() * 1.5, sink: 0.2 });
        if (rand() < 0.4) at(pick(rand, props.tree), s + rand() * 12, side, near + 2, 2, { scale: 0.55 + rand() * 0.4, sink: 0.15, shadow: true });
        continue;
      }
      // Forest: thick in some places and open in others, so the light changes along the ride.
      const thick = 0.5 + 0.5 * Math.sin((s / lengthM) * 2 * Math.PI * 9 + side);
      if (rand() < 0.45 + thick * 0.5) at(pick(rand, props.tree), s, side, near, 2, { scale: 0.75 + rand() * 0.6, sink: 0.2, shadow: true });
      if (rand() < 0.4) at(pick(rand, props.rock), s + rand() * 12, side, near + rand() * 4, 1.4, { scale: 0.45 + rand() * 0.9, sink: 0.15 });
      const grove = Math.round(1 + thick * 3);
      for (let i = 0; i < grove; i++) {
        at(pick(rand, props.tree), s + rand() * 15, side, 17 + rand() * rand() * 75, 2, { scale: 0.9 + rand() * 0.85, sink: 0.4 });
      }
    }
  }
}
