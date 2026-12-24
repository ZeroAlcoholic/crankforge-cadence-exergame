/**
 * Long-term collection: car paints unlocked by paint pickups, plus lifetime flag and medal
 * counts. A pickup changes the car on the spot (visible, immediate reward); the unlocked set
 * persists, so every ride can add to something the rider keeps.
 */
export const PAINTS = Object.freeze([
  Object.freeze({ id: 'crimson', name: '烈焰紅', color: 0xe11d48 }),
  Object.freeze({ id: 'aurora', name: '極光藍', color: 0x0ea5e9 }),
  Object.freeze({ id: 'lime', name: '螢光綠', color: 0x84cc16 }),
  Object.freeze({ id: 'sunset', name: '夕陽橘', color: 0xf97316 }),
  Object.freeze({ id: 'violet', name: '霓虹紫', color: 0xa855f7 }),
  Object.freeze({ id: 'gold', name: '冠軍金', color: 0xeab308 }),
  Object.freeze({ id: 'pearl', name: '珍珠白', color: 0xf1f5f9 }),
  Object.freeze({ id: 'carbon', name: '碳纖黑', color: 0x1f2937 }),
]);
export const DEFAULT_PAINT = PAINTS[0].id;

/** Paints that distance earns (milestones.js); pickups never give them. */
export const MILESTONE_PAINTS = Object.freeze([
  Object.freeze({ id: 'coast', name: '黃金海岸', color: 0xffb347 }),
  Object.freeze({ id: 'dusk', name: '暮光霓虹', color: 0xd946ef }),
  Object.freeze({ id: 'master', name: '環法大師', color: 0xffe08a }),
]);
const ALL_PAINTS = [...PAINTS, ...MILESTONE_PAINTS];

export function paintById(id) {
  return ALL_PAINTS.find((p) => p.id === id) || PAINTS[0];
}

/**
 * The paint a paint pickup gives: the first one not yet unlocked; once all are unlocked,
 * the next one after the current paint (the car still changes, so the pickup still matters).
 */
export function nextPaint(unlockedIds, currentId) {
  // The default paint is always owned, even before anything was saved.
  const unlocked = new Set([DEFAULT_PAINT, ...unlockedIds]);
  const fresh = PAINTS.find((p) => !unlocked.has(p.id));
  if (fresh) return { paint: fresh, isNew: true };
  const i = PAINTS.findIndex((p) => p.id === currentId);
  return { paint: PAINTS[(i + 1) % PAINTS.length], isNew: false };
}

/** Merge one ride's haul into the stored collection. Unknown paint ids are rejected loudly. */
export function mergeCollection(profile, haul) {
  const known = new Set(PAINTS.map((p) => p.id));
  for (const id of haul.paintsUnlocked || []) {
    if (!known.has(id)) throw new Error(`mergeCollection: unknown paint id "${id}"`);
  }
  const unlocked = new Set([DEFAULT_PAINT, ...(profile.paintsUnlocked || []), ...(haul.paintsUnlocked || [])]);
  return {
    paintsUnlocked: PAINTS.map((p) => p.id).filter((id) => unlocked.has(id)),
    carPaint: ALL_PAINTS.some((p) => p.id === haul.carPaint) ? haul.carPaint : profile.carPaint || DEFAULT_PAINT,
    medals: (profile.medals || 0) + (haul.medals || 0),
    flags: (profile.flags || 0) + (haul.flags || 0),
  };
}
