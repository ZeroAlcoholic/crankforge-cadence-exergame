/**
 * The car as the title screen shows it: the paint and flame the profile has earned, choosing
 * another owned paint, and drawing the title again when the profile or the day has changed.
 */
import { STAGES } from './stages.js';
import { paintById } from './collectibles.js';
import { ownedPaints, perksFor } from './milestones.js';

/** Car paint and flame colour as the profile has them. */
export function applyLook(game) {
  game.renderer.setCarPaint?.(paintById(game.profile.carPaint).color);
  game.renderer.setFlamePalette?.(perksFor(game.profile.totalKm || 0).flame);
}

/** Put a paint the rider owns on the car and keep it. */
export async function choosePaint(game, id) {
  if (!ownedPaints(game.profile).some((p) => p.id === id)) throw new Error(`choosePaint: "${id}" is not unlocked`);
  game.profile = { ...game.profile, carPaint: id };
  applyLook(game);
  // The stored profile, not this one: this one may carry the session's locked baseline.
  await game.store.saveProfile({ ...(await game.store.getProfile()), carPaint: id });
}

/** Redraw what the title shows of the profile and of today (nothing in other phases). */
export function refreshTitle(game) {
  if (game.phase !== 'title') return;
  applyLook(game); // a paint picked up on a ride that was left does not stay on
  game.ui.onStagesReady?.(STAGES, game.stageId, game.profile);
}
