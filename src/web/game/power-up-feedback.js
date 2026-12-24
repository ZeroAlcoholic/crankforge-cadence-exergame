/**
 * Runs the power-ups (power-ups.js) inside the race: timers, score doubling, the shield on
 * an obstacle fail, and the HUD/renderer view. race-game.js only calls in.
 */
import { PowerUps, doubleScoreStep } from './power-ups.js';
import { perksFor } from './milestones.js';
import { playFeedback } from './feedback-catalog.js';

export function startPowerUps(game) {
  game.powerUps = new PowerUps();
  if (perksFor(game.profile.totalKm || 0).shield) game.powerUps.grant('shield');
  game.renderer.resetPowerUpFx?.();
  game._scoreMark = game.score;
}

/** Call once per frame after every place that adds points has run. */
export function stepPowerUps(game, dt) {
  if (!game.powerUps) return;
  game.score = doubleScoreStep(game.score, game._scoreMark, game.powerUps.has('double'));
  game._scoreMark = game.score;
  // The HUD chip shows which power ran out.
  // A power is not used up while the course asks for rest.
  for (let i = game.powerUps.step(game.recovery ? 0 : dt).length; i > 0; i--) {
    playFeedback(game, 'power_end');
  }
}

/**
 * An obstacle fail while shielded: the rewind still happens (the obstacle still asks for
 * its speed), but FEVER and the combo are kept. True when the shield took it.
 */
export function absorbFailWithShield(game) {
  if (!game.powerUps?.consume('shield')) return false;
  playFeedback(game, 'shield_block', '🛡️ 護盾擋下！');
  return true;
}

export function powerUpsHud(game) {
  return { powerUps: game.powerUps ? game.powerUps.hud() : [] };
}

/** What the renderer draws on the car. */
export function powerUpsView(game) {
  const p = game.powerUps;
  return { shield: Boolean(p?.has('shield')), double: Boolean(p?.has('double')) };
}
