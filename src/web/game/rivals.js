/**
 * The five cars the rider races: how they start, their pace, being passed, and drafting.
 *
 * On a recovery stretch the field eases off with the rider: gaps stay as they were, so
 * nobody is punished for breathing and nobody gains by skipping the rest.
 */
import { targetWorldSpeed, CRUISE_WORLD_SPEED } from './effort-model.js';
import { grantBoost } from './earned-boosts.js';
import { playFeedback } from './feedback-catalog.js';
import { startRivalDuels, stepRivalDuels, duelSpeed, notePass } from './rival-duel.js';

/** Rivals ride the same effort curve a little below 1, so a rider at their baseline can reel them in. */
const RIVAL_PACE = 0.89;
const SLINGSHOT_CHARGE_SEC = 3;
const DRAFT_MIN_M = 4;
const DRAFT_MAX_M = 28;
/** Head starts before COURSE_STRETCH; they grow with the course, as the rider's edge does. */
const HEAD_START_M = [260, 190, 130, 80, 35];
const NAMES = ['領先王 #1', '爬坡王 #2', '衝刺王 #3', '巡航手 #4', '破風手 #5'];

export function startRivals(game) {
  const stage = game.currentStage;
  const base = game.profile.rpmBase || 74;
  const offsets = stage.rivalBaseOffset;
  game.rivals.forEach((r, i) => {
    r.distanceM = HEAD_START_M[i] * (stage.courseStretch || 1);
    r.baseRpm = Math.max(55, base + offsets[offsets.length - 1 - i]);
    r.passed = false;
    r.answered = false;
    r.speedMs = CRUISE_WORLD_SPEED * 0.6;
    r.name = i === 0 && stage.mechanics.bossDuel ? '👑 APEX BOSS' : NAMES[i];
  });
  game.slingshotUsed = false;
  startRivalDuels(game);
}

function ownPace(game, r) {
  let rpm = r.baseRpm;
  if (r.isBoss && game.currentStage.mechanics.bossDuel) {
    // The boss gives a little when far ahead and pushes when passed, so the duel stays open.
    const lead = r.distanceM - game.totalDistanceM;
    if (lead < -35) rpm += 5;
    else if (lead > 95) rpm -= 4;
  }
  const grade = game.course.sampleAtDistance(r.distanceM).grade;
  return targetWorldSpeed(rpm / (game.profile.rpmBase || 74), grade) * RIVAL_PACE;
}

/** Move the field, settle who passed whom, and charge the slipstream. Returns the gap ahead (m). */
export function stepRivals(game, dt) {
  let nearestAheadM = Infinity;
  let drafting = false;
  let targetLane = 0;
  stepRivalDuels(game, dt);
  for (const r of game.rivals) {
    const duel = game.recovery ? game.worldSpeedMs : duelSpeed(game, r);
    r.speedMs += ((duel ?? ownPace(game, r)) - r.speedMs) * Math.min(1, dt / (duel === null ? 1.5 : 0.3));
    r.distanceM += r.speedMs * dt;

    const gap = r.distanceM - game.totalDistanceM;
    if (gap > 0 && gap < nearestAheadM) nearestAheadM = gap;
    if (gap > DRAFT_MIN_M && gap < DRAFT_MAX_M) drafting = true;
    if (Math.abs(gap) < 12 && Math.abs(game.laneOffset - r.laneOffset) < 1.6) targetLane = r.laneOffset > 0 ? -1.5 : 1.5;

    if (!r.passed && gap < -2) {
      r.passed = true;
      notePass(game, r);
      game.overtakes++;
      game.score += (r.isBoss ? 1200 : 400) * game.feverTier;
      if (!r.answered) grantBoost(game, 1.4);
      playFeedback(game, r.isBoss ? 'overtake_boss' : 'overtake', r.isBoss ? '👑 超越 BOSS！' : '💨 超車！');
    } else if (r.passed && gap > 4) {
      r.passed = false;
    }
  }
  stepSlipstream(game, dt, drafting);
  game.laneOffset += (targetLane - game.laneOffset) * Math.min(1, dt * 4.5);
  return nearestAheadM;
}

function stepSlipstream(game, dt, drafting) {
  game.drafting = drafting;
  if (game.recovery) return; // resting in the slipstream is fine; it does not fire anything
  if (!drafting) game.slingshotUsed = false;
  if (!drafting || game.slingshotUsed || !game.currentStage.mechanics.slingshotDraft) {
    game.draftCharge = Math.max(0, game.draftCharge - dt * 0.35);
    return;
  }
  game.draftCharge = Math.min(1, game.draftCharge + dt / SLINGSHOT_CHARGE_SEC);
  if (game.draftCharge < 1) return;
  game.draftCharge = 0;
  game.slingshotUsed = true; // one shot per tow: to charge again, get out of the slipstream first
  grantBoost(game, 2.4);
  game.score += 800 * game.feverTier;
  playFeedback(game, 'slingshot', '⚡ 尾流彈射！');
}
