/**
 * The stage's best score during and after a ride: the HUD shows how far the rider is from
 * it, passing it is celebrated the moment it happens, and the summary names a new best.
 * Only rides on the current course and scoring rules count (stage-records.js).
 */
import { courseVersion, currentBestScore } from './stage-records.js';
import { playFeedback } from './feedback-catalog.js';

export function isSimulatedRide(game) {
  return game.adapter.mode === 'keyboard' || game.adapter.mode === 'replay';
}

export function startScoreRecord(game) {
  const stage = game.currentStage;
  game.stageBestScore = currentBestScore(game.profile.stageRecords?.[stage.id], courseVersion(stage));
  game._passedBestScore = false;
}

/** Once per ride, the frame the score goes past the stage best. */
export function stepScoreRecord(game) {
  if (game._passedBestScore || !(game.stageBestScore > 0)) return;
  if (game.score <= game.stageBestScore) return;
  game._passedBestScore = true;
  if (isSimulatedRide(game)) {
    game.ui.showToast('🏆 超過本關最高分（試玩不列入紀錄）');
    return;
  }
  playFeedback(game, 'score_record');
  game.ui.showToast(`🏆 超越本關最高分 ${game.stageBestScore.toLocaleString()}！繼續拉開`);
}

export function scoreRecordHud(game) {
  const best = Math.round(game.stageBestScore || 0);
  return { bestScore: best, bestGap: best > 0 ? Math.round(game.score) - best : null };
}
