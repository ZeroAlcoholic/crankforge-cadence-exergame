/**
 * Leaving a race for a screen that does not step it (title, warm-up, cool-down): whatever the
 * race had switched on would stay on, because only the race loop ever switches it off.
 */
export function clearRideEffects(game) {
  game.nitroTimer = 0;
  game.boostTimer = 0;
  game.feverTier = 1;
  game.drafting = false;
  game.laneOffset = 0;
  game.parkourTelegraph = null;
  game.parkourOut = { ...game.parkourOut, yOffset: 0, airborne: false, state: 'running', activeCollapse: null };
}
