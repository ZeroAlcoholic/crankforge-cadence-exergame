/**
 * Medal times per stage. They are not hand-picked: scripts/gen-medal-pace.mjs rides each stage
 * in the headless game with reference riders (one who follows every cue for gold, one who holds
 * the baseline for silver) and writes medal-pace.generated.js, including the gold rider's
 * pace as a ghost for riders without a best of their own. A table made for another version
 * of a course is ignored rather than used.
 */
import { MEDAL_PACE } from './medal-pace.generated.js';
import { courseVersion } from './stage-records.js';

export const MEDALS = Object.freeze([
  Object.freeze({ id: 'gold', icon: '🥇', label: '金牌' }),
  Object.freeze({ id: 'silver', icon: '🥈', label: '銀牌' }),
  Object.freeze({ id: 'bronze', icon: '🥉', label: '銅牌' }),
]);

/** Medal times for this stage, or null when the table does not match the course. */
export function medalTable(stage) {
  const t = MEDAL_PACE[stage.id];
  if (!t || t.version !== courseVersion(stage)) return null;
  return t;
}

export function medalFor(sec, table) {
  if (!table) return null;
  for (const m of MEDALS) if (sec <= table[m.id]) return m.id;
  return null;
}

export function medalInfo(id) {
  return MEDALS.find((m) => m.id === id) || null;
}
