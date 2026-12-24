/**
 * One workout = several stages ridden back to back. A single stage is only a couple of
 * minutes, so a real training ride needs the stages to chain without the rider letting go
 * of the bars: when a stage ends and the rider keeps pedalling, the next stage starts by
 * itself. Stopping pedalling holds the summary screen, so resting is always one action
 * (stop) and never a tap.
 */

/** Seconds of continued pedalling on the summary screen before the next stage starts. */
export const AUTO_CONTINUE_SEC = 8;
/** Cadence that counts as "still riding" on the summary screen. */
export const AUTO_CONTINUE_MIN_RPM = 30;

export class RideSession {
  constructor() {
    this.reset();
  }

  reset() {
    this.activeSec = 0;
    this.stagesDone = 0;
    this.distanceKm = 0;
    this.countdown = null; // null = auto-continue not armed
    this.rpmBase = null;
    this.effortAvg = null; // slow average of cadence / baseline (fatigue-assist.js)
    this.cruiseRpmSum = 0;
    this.cruiseRpmSamples = 0;
  }

  /**
   * The cadence baseline stays fixed for a whole session. Updating it after every stage
   * ratchets it upward: the game asks for above-baseline effort at every obstacle, that
   * effort lands in the cruise average, and the next stage's targets rise while the rider
   * is getting more tired. The first call locks the value; later calls return it.
   */
  lockRpmBase(profileBase) {
    if (this.rpmBase === null) this.rpmBase = profileBase;
    return this.rpmBase;
  }

  addCruise(sum, samples) {
    this.cruiseRpmSum += sum;
    this.cruiseRpmSamples += samples;
  }

  /** Mean cruise cadence over every stage of the session, or null with too little data. */
  cruiseMean(minSamples) {
    return this.cruiseRpmSamples >= minSamples ? this.cruiseRpmSum / this.cruiseRpmSamples : null;
  }

  /** Riding time only: paused and summary time are not counted. */
  tickRiding(dt) {
    this.activeSec += dt;
  }

  recordStage(distanceKm) {
    this.stagesDone += 1;
    this.distanceKm += distanceKm;
  }

  armAutoContinue() {
    this.countdown = AUTO_CONTINUE_SEC;
  }

  cancelAutoContinue() {
    this.countdown = null;
  }

  /**
   * Advance the summary-screen countdown. It runs only while the rider pedals and holds
   * (does not reset) while they rest, so a short stop does not cost the progress made.
   * `fire` is true exactly once, on the frame the countdown reaches zero.
   */
  tickSummary({ rpm, dt }) {
    if (this.countdown === null) return { armed: false, pedaling: false, remainingSec: 0, fire: false };
    const pedaling = rpm >= AUTO_CONTINUE_MIN_RPM;
    if (pedaling) this.countdown = Math.max(0, this.countdown - dt);
    const fire = this.countdown === 0;
    const remainingSec = this.countdown;
    if (fire) this.countdown = null;
    return { armed: true, pedaling, remainingSec, fire };
  }
}
