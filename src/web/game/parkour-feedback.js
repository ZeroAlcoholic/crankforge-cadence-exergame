/**
 * What the game does with the obstacle engine's events (parkour-physics.js): points, boosts,
 * combo, FEVER loss and what the rider is told. race-game.js only calls in.
 */
import { playFeedback, feedbackForEvent } from './feedback-catalog.js';
import { grantBoost } from './earned-boosts.js';
import { dropFever } from './fever-economy.js';
import { noteCombo } from './ride-events-feedback.js';
import { absorbFailWithShield } from './power-up-feedback.js';

const FAIL_TEXT = Object.freeze({
  fell_in_gap: '💥 太慢！再衝一次',
  barrier_crash: '💥 太慢！再衝一次',
  stuck_in_mud: '🟤 陷住了！再衝一次',
  caught_by_collapse: '⚠️ 被追上！再衝一次',
});

/** Reward per cleared obstacle: base points, boost seconds, what to say. */
const CLEARS = Object.freeze({
  gap_high_clear: { points: 1500, boostSec: 2.6, text: '🌟 高空捷徑！' },
  gap_clear: { points: 900, boostSec: 1.2, text: '✅ 飛越！' },
  barrier_smash: { points: 800, boostSec: 1.2, text: '💥 撞碎！' },
  mud_clear: { points: 600, boostSec: 0, text: '💪 脫困！' },
  collapse_escape: { points: 2000, boostSec: 3, text: '🏆 逃出生天！' },
});

function onClear(game, ev, reward) {
  noteCombo(game, true);
  game.parkourClears++;
  game.score += reward.points * game.feverTier;
  if (reward.boostSec) grantBoost(game, reward.boostSec);
  if (ev.type === 'barrier_smash') game.renderer.spawnBarrierSmash(ev.hazard.style);
  playFeedback(game, ev.type, reward.text);
}

function onFail(game, ev) {
  const text = FAIL_TEXT[ev.reason];
  if (!text) throw new Error(`parkour feedback: unknown fail reason "${ev.reason}"`);
  game.parkourFails++;
  if (absorbFailWithShield(game)) return; // it said what was kept
  noteCombo(game, false);
  dropFever(game);
  playFeedback(game, 'fail', text);
}

export function handleParkourEvents(game, events) {
  for (const ev of events) {
    if (ev.type === 'fail') onFail(game, ev);
    else if (CLEARS[ev.type]) onClear(game, ev, CLEARS[ev.type]);
    else feedbackForEvent(game, ev.type);
  }
}
