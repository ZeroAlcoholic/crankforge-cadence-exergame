/**
 * How often the game loop does a frame's work, by phase.
 *
 * The browser asks for a frame at the screen's rate (60 Hz on most phones). While the rider
 * is not riding (title, pause, summary) nothing on screen needs that rate, and on a phone
 * every 3D frame drawn is battery. The HUD is text and bars: redrawing it 15 times a second
 * reads as live, while rewriting it 60 times a second made the browser redo its layout on
 * every frame.
 */

/** Phases with a rider pedalling: every frame the screen offers. */
const RIDING_PHASES = new Set(['playing', 'warmup', 'cooldown']);
/** Phases with no one riding. A phase in neither set is an error, not a guess. */
const IDLE_PHASES = new Set(['loading', 'title', 'ready', 'paused', 'finished']);
export const IDLE_FPS = 20;
/** Standby draws nothing; the loop only checks a few times a second whether to wake. */
export const STANDBY_FPS = 2;
/** Longest frame step the simulation takes while riding; longer gaps are hitches, not time. */
const RIDING_MAX_DT_SEC = 0.05;
export const HUD_HZ = 15;

/**
 * Due when at least 1/rate s has passed since the last due time. The small tolerance stops
 * 20 fps on a 60 Hz screen from slipping to 15 fps when a frame arrives a hair early.
 */
function isIdle(phase) {
  if (IDLE_PHASES.has(phase)) return true;
  throw new Error(`FramePacer: unknown game phase "${phase}"; add it to the riding or idle phases`);
}

function dueAt(lastMs, nowMs, rate) {
  return nowMs - lastMs >= 1000 / rate - 2;
}

export class FramePacer {
  constructor() {
    this._lastFrameMs = -Infinity;
    this._lastHudMs = -Infinity;
  }

  /** Whether the loop should run this frame. */
  frameDue(nowMs, phase) {
    if (!Number.isFinite(nowMs)) throw new Error(`FramePacer: time must be a number, got ${nowMs}`);
    const due = RIDING_PHASES.has(phase)
      || (phase === 'standby' ? dueAt(this._lastFrameMs, nowMs, STANDBY_FPS) : isIdle(phase) && dueAt(this._lastFrameMs, nowMs, IDLE_FPS));
    if (due) {
      this._lastFrameMs = nowMs;
      return true;
    }
    return false;
  }

  /**
   * Longest step a frame may advance time by. Idle frames come 50 ms apart by design, so the
   * riding limit would cut every late idle frame and slow the summary countdown.
   */
  maxDtSec(phase) {
    return RIDING_PHASES.has(phase) ? RIDING_MAX_DT_SEC : isIdle(phase) && 1.5 / IDLE_FPS;
  }

  /** Whether the HUD text should be rewritten this frame. */
  hudDue(nowMs) {
    if (!dueAt(this._lastHudMs, nowMs, HUD_HZ)) return false;
    this._lastHudMs = nowMs;
    return true;
  }
}
