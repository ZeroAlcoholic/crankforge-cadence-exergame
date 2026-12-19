/**
 * Connects ghost pace, medal times and stage records to the race: who the ghost is, the live
 * ahead/behind time, and the fields a finished ride stores. Kept out of race-game.js so that
 * file only calls in.
 */
import { GhostRecorder, GhostPlayback } from './ghost-pace.js';
import { medalTable, medalFor, MEDALS } from './medal-pace.js';
import { courseVersion, SCORING_VERSION } from './stage-records.js';
import { playFeedback } from './feedback-catalog.js';

/** The ghost to race: the rider's own best on this course, else the gold medal pace. */
export function pickGhost(stage, record) {
  const version = courseVersion(stage);
  if (record && record.version === version && record.ghost) {
    return { kind: 'pb', label: '你的最佳', playback: new GhostPlayback(record.ghost) };
  }
  const table = medalTable(stage);
  if (table?.goldTrace) return { kind: 'gold', label: '金牌配速', playback: new GhostPlayback(table.goldTrace) };
  return null;
}

export function startPace(game) {
  const stage = game.currentStage;
  game.ghostRec = new GhostRecorder();
  game.ghost = pickGhost(stage, game.profile.stageRecords?.[stage.id]);
  game.medals = medalTable(stage);
}

/** The next better medal this time missed, and by how much; null if gold or no table. */
export function nextMedalGap(sec, table) {
  if (!table) return null;
  const earned = medalFor(sec, table);
  const idx = earned ? MEDALS.findIndex((m) => m.id === earned) : MEDALS.length;
  if (idx === 0) return null;
  const target = MEDALS[idx - 1];
  return { id: target.id, label: target.label, sec: sec - table[target.id] };
}

/** Record moments are felt, not only read: a new best time or score buzzes and is announced. */
export function announcePace(game, saved) {
  const sr = saved.stageResult;
  if (sr?.newBestScore === true && sr?.newBestTime !== true) {
    playFeedback(game, 'score_record');
    game.ui.showToast(`🏆 本關新最高分 ${sr.record.bestScore.toLocaleString()}（多了 ${(sr.record.bestScore - sr.previousBestScore).toLocaleString()}）`);
  }
  if (sr?.newBestTime === true) {
    playFeedback(game, 'record_break');
    game.ui.showToast(`🏆 新紀錄！${game.currentStage.name} 快了 ${(sr.previousBestSec - sr.record.bestSec).toFixed(1)} 秒`);
  } else if (typeof saved.medal === 'string') {
    playFeedback(game, 'medal');
  }
}

export function stepPace(game) {
  game.ghostRec?.sample(game.elapsedSec, game.totalDistanceM);
}

/** Live HUD view. */
export function paceHud(game) {
  const g = game.ghost;
  if (!g) return { ghost: null };
  return {
    ghost: { kind: g.kind, label: g.label, deltaSec: g.playback.deltaSec(game.elapsedSec, game.totalDistanceM) },
  };
}

/** Ghost car position for the renderer (lap distance), or null. */
export function ghostDistance(game) {
  if (!game.ghost || (game.phase !== 'playing' && game.phase !== 'paused')) return null;
  // A finished ghost leaves the road: its finish distance wraps to the start of the lap.
  if (game.elapsedSec >= game.ghost.playback.endSec) return null;
  return game.ghost.playback.distanceAt(game.elapsedSec) % game.course.totalLength;
}

/** Fields a finished ride stores for its stage record. */
/** Race time as it is shown and judged everywhere: medal, next-medal gap and time goals. */
export function raceSec(game) {
  return Math.round(game.elapsedSec * 10) / 10;
}

export function finishPaceFields(game) {
  const sec = raceSec(game);
  return {
    courseVersion: courseVersion(game.currentStage),
    scoreVersion: SCORING_VERSION,
    sec,
    medal: medalFor(sec, game.medals),
    ghost: game.ghostRec ? game.ghostRec.finish(game.elapsedSec, game.totalDistanceM) : null,
  };
}
