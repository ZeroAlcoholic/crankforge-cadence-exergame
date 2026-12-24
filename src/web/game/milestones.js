/**
 * What riding on, week after week, earns: each distance milestone gives something the rider can
 * use from then on. They used to be names only.
 *   paint  - a car paint that no pickup gives, chosen on the title screen
 *   shield - every ride starts with the shield up
 *   flame  - the exhaust burns in this palette (exhaust-flames.js)
 *   title  - shown next to the rider's totals
 */
import { MILESTONE_PAINTS, PAINTS, DEFAULT_PAINT } from './collectibles.js';

export const MILESTONES = Object.freeze([
  Object.freeze({ km: 5, title: '🌅 黃金海岸塗裝', gives: Object.freeze({ paint: 'coast' }) }),
  Object.freeze({ km: 15, title: '🌌 暮光霓虹塗裝', gives: Object.freeze({ paint: 'dusk' }) }),
  Object.freeze({ km: 35, title: '🛡️ 起跑護盾', gives: Object.freeze({ shield: true }) }),
  Object.freeze({ km: 75, title: '⚡ 紫電尾焰', gives: Object.freeze({ flame: 'violet' }) }),
  Object.freeze({ km: 150, title: '👑 環法大師塗裝', gives: Object.freeze({ paint: 'master', title: '👑 環法大師' }) }),
]);

/** Everything a total distance has earned. */
export function perksFor(totalKm) {
  const perks = { paints: [], shield: false, flame: null, title: null };
  for (const m of MILESTONES) {
    if (totalKm < m.km) break;
    if (m.gives.paint) perks.paints.push(m.gives.paint);
    if (m.gives.shield) perks.shield = true;
    if (m.gives.flame) perks.flame = m.gives.flame;
    if (m.gives.title) perks.title = m.gives.title;
  }
  return perks;
}

/** Milestones passed between two totals (one ride). */
export function milestonesPassed(beforeKm, afterKm) {
  return MILESTONES.filter((m) => beforeKm < m.km && afterKm >= m.km);
}

/** Summary screen: the next milestone, and the titles this ride earned. */
export function unlockSummary(beforeKm, afterKm) {
  return { ...nextMilestone(afterKm), earned: milestonesPassed(beforeKm, afterKm).map((m) => m.title) };
}

/** Paints the rider may choose: found ones first, then the milestone ones. */
export function ownedPaints(profile) {
  const found = new Set([DEFAULT_PAINT, ...(profile.paintsUnlocked || [])]);
  const earned = new Set(perksFor(profile.totalKm || 0).paints);
  return [...PAINTS.filter((p) => found.has(p.id)), ...MILESTONE_PAINTS.filter((p) => earned.has(p.id))];
}

/** The next milestone and how far along the way to it the rider is. */
export function nextMilestone(totalKm) {
  const m = MILESTONES.find((x) => totalKm < x.km);
  if (!m) return { nextTitle: '👑 全部解鎖', targetKm: totalKm, currentKm: totalKm, pct: 100, remainingKm: 0 };
  return {
    nextTitle: m.title,
    targetKm: m.km,
    currentKm: totalKm,
    pct: Math.min(100, Math.round((totalKm / m.km) * 100)),
    remainingKm: Math.ceil(Number(((m.km - totalKm) * 10).toFixed(4))) / 10, // rounded up: 0 only once it is reached,
  };
}
