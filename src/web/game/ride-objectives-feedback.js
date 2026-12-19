/**
 * Connects ride challenges to the race: draw them at the start, judge them as the ride goes,
 * and make each result felt (toast, buzz, points). Kept out of race-game.js so that file only
 * calls in.
 */
import { hashString } from './ride-events.js';
import { raceSec } from './ride-pace-feedback.js';
import { drawObjectives, judgeObjectives, OBJECTIVE_POINTS, ALL_CLEAR_POINTS } from './ride-objectives.js';
import { playFeedback } from './feedback-catalog.js';

export function startObjectives(game) {
  const stage = game.currentStage;
  const plan = game.rideEvents;
  const ctx = {
    ghostLabel: game.ghost?.label ?? null,
    medals: game.medals,
    chasesTotal: game.haul?.chasesTotal ?? 0,
    pickupsPlanned: plan?.pickups.length ?? 0,
    medalPickups: plan?.pickups.filter((p) => p.kind === 'medal').length ?? 0,
    hazards: (stage.parkourHazards || []).length,
    sprintsPlanned: game.rehitTriggers?.length ?? 0,
  };
  // Not the ride-events seed: the goals and the pickup layout vary independently. Every race
  // start counts, so a restart or a return to the title draws new goals.
  game.raceStarts = (game.raceStarts || 0) + 1;
  const seed = hashString(`goals:${stage.id}:${game.profile.totalRides || 0}:${game.raceStarts}`);
  game.objectives = drawObjectives(ctx, seed);
  game.objectivesAllClear = false;
}

/** What the rider is up against this ride, shown once at the start. */
export function briefing(game) {
  const g = game.ghost;
  return {
    ghost: g ? { label: g.label, sec: g.playback.endSec } : null,
    goals: (game.objectives || []).map((o) => o.label),
  };
}

export function objectiveFacts(game, finished) {
  const h = game.haul || {};
  return {
    finished,
    rank: game.rank,
    sec: raceSec(game),
    ghostDeltaSec: game.ghost ? game.ghost.playback.deltaSec(game.elapsedSec, game.totalDistanceM) : Infinity,
    caught: h.caught || 0,
    escaped: h.chasesEscaped || 0,
    pickupsTaken: (h.flags || 0) + (h.medals || 0) + (h.paints || 0),
    medalsTaken: h.medals || 0,
    maxCombo: game.maxCombo || 0,
    hazardFails: game.parkourFails || 0,
    sprintsAchieved: game.rehitAchieved || 0,
    sprintsMissed: (game.rehitCompleted || 0) - (game.rehitAchieved || 0),
  };
}

function settle(game, changed) {
  for (const o of changed) {
    if (o.state === 'done') {
      game.score += OBJECTIVE_POINTS;
      playFeedback(game, 'objective_done');
      game.ui.showToast(`🎯 挑戰達成：${o.label} +${OBJECTIVE_POINTS}`);
    } else {
      playFeedback(game, 'objective_failed');
      game.ui.showToast(`🎯 挑戰失敗：${o.label}`);
    }
  }
}

export function stepObjectives(game) {
  if (!game.objectives?.length) return;
  settle(game, judgeObjectives(game.objectives, objectiveFacts(game, false)));
}

/** Judge the goals left open at the finish; adds their points. Returns the summary view. */
export function finishObjectives(game) {
  if (!game.objectives) return null;
  settle(game, judgeObjectives(game.objectives, objectiveFacts(game, true)));
  const done = game.objectives.filter((o) => o.state === 'done').length;
  const allClear = game.objectives.length > 0 && done === game.objectives.length;
  if (allClear) {
    game.score += ALL_CLEAR_POINTS;
    game.objectivesAllClear = true;
  }
  return { list: game.objectives.map((o) => ({ label: o.label, state: o.state })), done, allClear };
}

export function objectivesHud(game) {
  const list = game.objectives || [];
  return { goals: { done: list.filter((o) => o.state === 'done').length, total: list.length } };
}
