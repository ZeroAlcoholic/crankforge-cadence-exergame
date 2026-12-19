/**
 * CRANKFORGE: Grand Tour 3D — Multi-Stage Deep Tactical Race Engine v5.0.
 *
 * Features:
 *  - 4 distinct real-asset stages (Alpine Valley, Red Rock Canyon KOM, Glacier Peak REHIT, Neon Harbor Boss Duel)
 *  - Instant live 3D stage hot-swapping on title screen & seamless "Next Stage" tour progression
 *  - 4 deep tactical cycling mechanics:
 *      1. Drafting Slingshot (hold slipstream for 3.0s -> explosive slingshot burst!)
 *      2. Cadence Gates (hit target cadence band through 3D arches -> instant Fever level-up & boost!)
 *      3. Fixed 2×20s REHIT Sprints with 200% Overcharge & Track C unfiltered audit
 *      4. Stage 4 Apex Boss Supercar Duel
 *  - Per-stage IndexedDB records (best grade S/A/B/C, best score, clears, EWMA RPM_base)
 */

import { CadencePipeline } from '../signal/pipeline.js';
import { GameplayMapper, updateEwmaBaseline } from '../mapper/mapper.js';
import { SensorAdapter } from '../adapters/sensor-adapter.js';
import { AudioEngine } from '../audio/audio-engine.js';
import { STAGES, getStageById, buildStageCourse } from './stages.js';
import { EffortSpeed, targetWorldSpeed, CRUISE_WORLD_SPEED } from './effort-model.js';
import { rehitTriggerDistances, computeRideGrade, REHIT_DURATION_SEC, GATE_CUE_M } from './ride-rules.js';
import { ParkourEngine } from './parkour-physics.js';
import { HapticFeedback } from './haptic-feedback.js';
import { RideSession } from './ride-session.js';
import { startRideEvents, stepRideEvents, noteCombo, rideEventsHud, pickupBand, chaseView } from './ride-events-feedback.js';
import { WarmupCalibration } from './warmup-calibration.js';
import { startKickers, stepKickers } from './kicker-feedback.js';
import { playFeedback, feedbackForEvent } from './feedback-catalog.js';
import { boostMultiplier, speedOnArrival } from './boost-speed.js';
import { startPowerUps, stepPowerUps, absorbFailWithShield, powerUpsHud, powerUpsView } from './power-up-feedback.js';
import { startScoreRecord, stepScoreRecord, scoreRecordHud } from './score-record-feedback.js';
import { startFinalStretch, stepFinalStretch } from './final-stretch.js';
import { startObjectives, briefing, stepObjectives, finishObjectives, objectivesHud } from './ride-objectives-feedback.js';
import { startPace, stepPace, paceHud, ghostDistance, finishPaceFields, nextMedalGap, announcePace } from './ride-pace-feedback.js';
import { AdaptiveQuality } from '../render/adaptive-quality.js';
import { FramePacer } from './frame-pacer.js';
import { createStandby, stepStandby, noteActivity, isPageVisible, onPageHidden, onPageVisible } from './standby-control.js';
import { RoadWorldRenderer } from '../render/road-renderer.js';
import { CrankforgeStore, getUnlockMilestone } from '../storage/store.js';

const WORLD_SPEED_SCALE = 1.9;
const AUTO_PAUSE_IDLE_SEC = 6.0;
const SLINGSHOT_CHARGE_SEC = 3.0;
// Rivals ride the same effort curve, slightly below 1 so a rider at their own baseline
// can reel in the field with clean hazard runs.
const RIVAL_PACE = 0.95;

export class GrandTourGame {
  constructor(ui) {
    this.ui = ui;
    this.stageId = STAGES[0].id;
    this.course = buildStageCourse(STAGES[0]);
    this.pipeline = new CadencePipeline();
    this.store = new CrankforgeStore();
    this.profile = { rpmBase: 74, totalRides: 0, totalKm: 0, bestScore: 0, stageRecords: {} };
    this.mapper = new GameplayMapper({ rpmBase: 74 });
    this.audio = new AudioEngine({ onWarning: (m) => this.ui.showToast(m) });
    this.renderer = new RoadWorldRenderer(ui.viewport);
    this.haptics = new HapticFeedback();
    this.session = new RideSession();
    this._navGen = 0;
    this.quality = new AdaptiveQuality();
    this.pacer = new FramePacer();
    this.standby = createStandby();
    this.userBloom = true;
    this.adapter = new SensorAdapter({
      onPacket: (pkt) => this._onSensorPacket(pkt),
      onStatus: (st) => this.ui.onSensorStatus(st),
      onDisconnect: () => this._onBleSoftDisconnect(),
      onReconnect: () => this._onBleSoftReconnect(),
    });

    this.phase = 'loading';
    this.readyCrankCount = 0;
    this._switchingStage = false;

    // Race state
    this.totalDistanceM = 0;
    this.lap = 1;
    this.speedMs = 0;
    this.worldSpeedMs = 0;
    this.watts = 0;
    this.elapsedSec = 0;
    this.laneOffset = 0;
    this.drafting = false;
    this.draftCharge = 0; // 0..1 -> Slingshot!
    this.rank = 6;
    this.score = 0;
    this.overtakes = 0;
    this.gatesCleared = 0;
    this.maxSpeedKmh = 0;
    this.lastSegId = '';
    this.komAwardedLap = 0;

    // Fever Economy (1x -> 2x -> 3x -> 4x)
    this.feverTier = 1;
    this.feverCharge = 0;
    this.inTargetBand = false;
    this.outOfBandSec = 0;

    // REHIT Sprint state
    this.rehitActive = false;
    this.rehitRemainSec = 0;
    this.rehitCompleted = 0;
    this.rehitNextTriggerDist = Infinity;
    this.rehitPeakAvgRpm = 0;
    this.rehitOvercharge = false;

    // Timers & Telemetry
    this.boostTimer = 0;
    this.nitroGauge = 0;
    this.nitroTimer = 0;
    this.bleCoastHoldSec = 0;
    this.lastValidRpmCtrl = 0;
    this.idleStopSec = 0;

    this._hudRpmDisplay = 0;
    this._hudRpmTimer = 0;
    this.sparkline = [];
    this._sparkAccum = 0;
    this._cruiseRpmSum = 0;
    this._cruiseRpmSamples = 0;
    this.lastRideId = null;

    this.rivals = [
      { name: '👑 APEX BOSS', distanceM: 460, baseRpm: 86, laneOffset: -1.4, passed: false, speedMs: 11, isBoss: true },
      { name: '爬坡王 #2', distanceM: 340, baseRpm: 80, laneOffset:  1.4, passed: false, speedMs: 10.5, isBoss: false },
      { name: '衝刺王 #3', distanceM: 235, baseRpm: 76, laneOffset: -1.3, passed: false, speedMs: 10, isBoss: false },
      { name: '巡航手 #4', distanceM: 145, baseRpm: 71, laneOffset:  1.3, passed: false, speedMs: 9.5, isBoss: false },
      { name: '破風手 #5', distanceM: 68,  baseRpm: 66, laneOffset: -1.1, passed: false, speedMs: 9, isBoss: false },
    ];

    this.boostPads = [];
    this.energyRings = [];
    this.cadenceGates = [];
    this.parkour = new ParkourEngine([], { baseWorldSpeedMs: CRUISE_WORLD_SPEED });
    this.parkourOut = {
      yOffset: 0, airborne: false, onHighTrack: false, inMud: false,
      activeCollapse: null, state: 'running', failReason: null,
    };
    this.parkourTelegraph = null;
    this._wasTelegraphReady = false;
    this.parkourClears = 0;
    this.parkourFails = 0;

    this._fpsFrames = 0;
    this._fpsAccum = 0;
    this.fps = 60;
    this.minFps = 60;
    this._lastFrameMs = performance.now();
  }

  get currentStage() {
    return this.course.stage;
  }

  _generateStageEntities() {
    this.boostPads = [];
    this.energyRings = [];
    this.cadenceGates = [];
    this.parkour = new ParkourEngine([], { baseWorldSpeedMs: CRUISE_WORLD_SPEED });
    this.parkourOut = {
      yOffset: 0, airborne: false, onHighTrack: false, inMud: false,
      activeCollapse: null, state: 'running', failReason: null,
    };
    this.parkourTelegraph = null;
    this._wasTelegraphReady = false;
    this.parkourClears = 0;
    this.parkourFails = 0;

    const len = this.course.totalLength;
    for (let s = 150; s < len - 100; s += 205) {
      this.boostPads.push({ distanceM: s, laneOffset: 0, cooldown: 0 });
    }
    for (let s = 80; s < len - 60; s += 88) {
      this.energyRings.push({ distanceM: s, laneOffset: 0, collected: false });
    }
    const gateCount = this.currentStage.mechanics.cadenceGates || 2;
    for (let i = 1; i <= gateCount; i++) {
      const frac = i / (gateCount + 1);
      this.cadenceGates.push({
        id: i,
        distanceM: len * frac,
        triggeredLap: 0,
      });
    }
    this.parkour = new ParkourEngine(this.currentStage.parkourHazards || [], {
      baseWorldSpeedMs: CRUISE_WORLD_SPEED,
    });
  }

  async init() {
    this.profile = await this.store.getProfile();
    this.mapper = new GameplayMapper({ rpmBase: this.profile.rpmBase || 74 });
    this._generateStageEntities();

    await this.renderer.init(this.course, (msg) => this.ui.onLoadingText(msg));
    this.renderer.syncTrackEntities(this.boostPads, this.energyRings, this.cadenceGates, this.parkour.hazards);
    this.ui.onStagesReady?.(STAGES, this.stageId, this.profile);

    this.phase = 'title';
    this.ui.onPhaseChange('title');
    this._lastFrameMs = performance.now();
    this._loop(this._lastFrameMs);
  }

  async selectStage(stageId) {
    if (this._switchingStage || stageId === this.stageId) return;
    const cfg = getStageById(stageId);
    this._switchingStage = true;
    this.stageId = cfg.id;
    this.ui.showToast(`🔄 正在切換至【${cfg.name}】真實 HDRI 與 3D 場景...`);

    try {
      this.course = buildStageCourse(cfg);
      this._generateStageEntities();
      await this.renderer.loadStage(this.course);
      this.renderer.syncTrackEntities(this.boostPads, this.energyRings, this.cadenceGates, this.parkour.hazards);
      this.totalDistanceM = 0;
    } finally {
      this._switchingStage = false;
    }
    this.ui.onStagesReady?.(STAGES, this.stageId, this.profile);
    this.ui.showToast(`✅ 已切換至【${cfg.name}】！`);
  }

  async advanceToNextStageAndPlay() {
    if (this._switchingStage) return; // a switch is already under way
    const curIdx = STAGES.findIndex((s) => s.id === this.stageId);
    const nextStage = STAGES[(curIdx + 1) % STAGES.length];
    this.session.cancelAutoContinue();
    // Any navigation during the load (restart, home) bumps the token; the stale load must then
    // not start a race on top of what the rider chose.
    const nav = ++this._navGen;
    this.ui.onStageSwitching?.(true);
    try {
      await this.selectStage(nextStage.id);
    } catch (err) {
      console.error('[Game] next-stage load failed:', err);
      this.ui.showToast(`⚠️ 載入【${nextStage.name}】失敗（${err?.message || err}）。請按「重騎本關」或回關卡選單`);
      return;
    } finally {
      this.ui.onStageSwitching?.(false);
    }
    if (nav !== this._navGen || this.phase !== 'finished') return;
    this._startRace();
  }

  toggleBloom() {
    this.userBloom = !this.userBloom;
    this._applyQuality();
    return this.userBloom;
  }

  /** Render quality = the adaptive tier, with bloom only if the rider also wants it. */
  _applyQuality() {
    this.renderer.applyQualityTier(this.quality.tier, this.userBloom);
  }

  async connectBleAndReady({ acceptAll = false } = {}) {
    try {
      await this.audio.init();
    } catch {}
    await this.adapter.connectBle({ acceptAll });
    this.phase = 'ready';
    this.readyCrankCount = 0;
    this.ui.onPhaseChange('ready');
  }

  async startKeyboardDemoAndPlay() {
    try {
      await this.audio.init();
    } catch {}
    this.adapter.startKeyboardDemo(this.profile.rpmBase || 76);
    this._beginWarmupOrRace();
  }

  /** First race of a session starts with the calibrating warm-up; later ones go straight in. */
  _beginWarmupOrRace() {
    if (this.session.rpmBase !== null) {
      this._startRace();
      return;
    }
    this._storedRpmBase = this.profile.rpmBase || 74;
    this.warmup = new WarmupCalibration();
    this.phase = 'warmup';
    this.pipeline.reset();
    this.totalDistanceM = 0;
    this.renderer.snapCamera?.();
    this.effort = new EffortSpeed();
    this.effort.reset(0);
    this.worldSpeedMs = 0;
    // Effects left from an abandoned race would otherwise render through the whole warm-up.
    this.nitroTimer = 0;
    this.boostTimer = 0;
    this.feverTier = 1;
    this.drafting = false;
    this.laneOffset = 0;
    this.parkourTelegraph = null;
    this.parkourOut = { ...this.parkourOut, yOffset: 0, airborne: false, state: 'running', activeCollapse: null };
    this.audio.setStageMusic(this.stageId);
    this.audio.start();
    this.ui.onPhaseChange('warmup');
  }

  _stepWarmup(dt, snap) {
    const rpm = snap.rpmCtrl || 0;
    const w = this.warmup.step({ rpm, dt });
    if (w.pedaling) this.session.tickRiding(dt);
    const frame = this.course.sampleAtDistance(this.totalDistanceM % this.course.totalLength);
    const phys = this.effort.step({ rpm, rpmBase: this._storedRpmBase, grade: frame.grade, drafting: false, feverTier: 1, dt });
    this.worldSpeedMs = phys.worldSpeedMs;
    this.totalDistanceM += this.worldSpeedMs * dt;
    this.ui.onWarmup?.({
      ...w,
      rpm: snap.rpmHud || 0,
      sessionSec: this.session.activeSec,
      mode: this.adapter.mode,
      bleConnected: this.adapter.bleConnected,
      bleReconnecting: this.adapter.reconnecting,
    });
    if (w.done) this._finishWarmup(false);
  }

  skipWarmup() {
    if (this.phase === 'warmup') this._finishWarmup(true);
  }

  _finishWarmup(skipped) {
    const stored = this._storedRpmBase;
    const r = skipped
      ? { base: stored, measured: null, reason: 'skipped' }
      : this.warmup.result({ storedBase: stored, totalRides: this.profile.totalRides || 0 });
    this.profile = { ...this.profile, rpmBase: r.base };
    this.warmup = null;
    this._startRace();
    const msg = {
      calibrated: `✅ 暖身完成！本次基準 ${Math.round(r.base)} RPM`,
      limited: `✅ 暖身完成！本次基準 ${Math.round(r.base)} RPM（量到 ${Math.round(r.measured ?? 0)}，單次調整有上限）`,
      insufficient: `⚠️ 暖身踩踏時間不足，沿用基準 ${Math.round(r.base)} RPM`,
      skipped: `⏭️ 跳過暖身，沿用基準 ${Math.round(r.base)} RPM`,
    }[r.reason];
    if (!msg) throw new Error(`_finishWarmup: unknown calibration result "${r.reason}"`);
    this.ui.showToast(msg);
  }

  async startReplayAndPlay(jsonlText) {
    try {
      await this.audio.init();
    } catch {}
    this.adapter.startReplayJsonl(jsonlText);
    this._startRace();
  }

  _startRace() {
    this.pipeline.reset();
    this.quality.resetRun();
    // Every stage of one session plays against the same baseline (see ride-session.js).
    this.profile = { ...this.profile, rpmBase: this.session.lockRpmBase(this.profile.rpmBase || 74) };
    this.mapper = new GameplayMapper({ rpmBase: this.profile.rpmBase || 74 });

    const stg = this.currentStage;
    this.phase = 'playing';
    this.totalDistanceM = 0;
    this.renderer.snapCamera?.();
    this.lap = 1;
    this.effort = new EffortSpeed();
    this.effort.reset(CRUISE_WORLD_SPEED * 0.6);
    this.worldSpeedMs = this.effort.speed;
    this.speedMs = this.worldSpeedMs / WORLD_SPEED_SCALE;
    this.watts = 0;
    this.elapsedSec = 0;
    this.laneOffset = 0;
    this.drafting = false;
    this.draftCharge = 0;
    this.rank = 6;
    this.score = 0;
    this.overtakes = 0;
    this.gatesCleared = 0;
    this.maxSpeedKmh = 0;
    this.lastSegId = '';
    this.komAwardedLap = 0;

    this.feverTier = 1;
    this.feverCharge = 0;
    this.inTargetBand = false;
    this.outOfBandSec = 0;

    this.rehitActive = false;
    this.rehitRemainSec = 0;
    this.rehitCompleted = 0;
    this.rehitAchieved = 0;
    this.rehitPeakAvgRpm = 0;
    this.rehitOvercharge = false;
    this.rehitTriggers = rehitTriggerDistances(this.course.totalLength * stg.laps, stg.mechanics.rehitSprints);
    this.rehitNextTriggerDist = this.rehitTriggers[0] ?? Infinity;

    this.boostTimer = 0;
    this.nitroGauge = 0.15;
    this.nitroTimer = 0;
    this.bleCoastHoldSec = 0;
    this.idleStopSec = 0;
    this.sparkline = [];
    this._sparkAccum = 0;
    this._cruiseRpmSum = 0;
    this._cruiseRpmSamples = 0;
    this.minFps = 60;

    // Head starts grow with the course: the rider's edge over the field builds up per metre.
    const starts = [260, 190, 130, 80, 35].map((m) => m * (stg.courseStretch || 1));
    const base = this.profile.rpmBase || 74;
    const offsets = stg.rivalBaseOffset || [-8, -4, 0, 4, 8];
    this.rivals.forEach((r, i) => {
      r.distanceM = starts[i];
      r.baseRpm = Math.max(55, base + offsets[offsets.length - 1 - i]);
      r.passed = false;
      r.speedMs = CRUISE_WORLD_SPEED * 0.6;
      r.name = i === 0 && stg.mechanics.bossDuel ? '👑 APEX BOSS' : ['領先王 #1', '爬坡王 #2', '衝刺王 #3', '巡航手 #4', '破風手 #5'][i];
    });

    for (const r of this.energyRings) r.collected = false;
    for (const p of this.boostPads) p.cooldown = 0;
    for (const g of this.cadenceGates) g.triggeredLap = 0;
    this.parkour = new ParkourEngine(this.currentStage.parkourHazards || [], {
      baseWorldSpeedMs: CRUISE_WORLD_SPEED,
    });
    this.parkourClears = 0;
    this.parkourFails = 0;
    this.parkourOut = {
      yOffset: 0, airborne: false, onHighTrack: false, inMud: false,
      activeCollapse: null, state: 'running', failReason: null,
    };
    this.renderer.syncTrackEntities(this.boostPads, this.energyRings, this.cadenceGates, this.parkour.hazards);
    startPowerUps(this);
    startScoreRecord(this);
    startFinalStretch(this);
    startRideEvents(this);
    startKickers(this);
    startPace(this);
    startObjectives(this);

    this.audio.setStageMusic(this.stageId);
    this.audio.start();
    this.ui.onPhaseChange('playing');
    // One start panel: a separate start toast would cover the ghost and goal lines.
    this.ui.onBriefing({ start: `🏁 【${stg.name}】發車！（共 ${stg.laps} 圈）`, ...briefing(this) });
    const idx = STAGES.findIndex((s) => s.id === this.stageId);
    this.renderer.prefetchStageAssets?.(STAGES[(idx + 1) % STAGES.length]);
  }

  restartRace() {
    this._navGen++;
    this.session.cancelAutoContinue();
    this._startRace();
  }

  /** A tap or key press on the page: keeps the game awake, or wakes it from standby. */
  noteUserActivity() {
    noteActivity(this);
  }

  /** The page left or came back on screen (app switch, screen off). */
  onVisibilityChange(visible) {
    if (visible) onPageVisible(this);
    else onPageHidden(this);
  }

  returnToTitle() {
    this.phase = 'title';
    this._navGen++;
    this.session.reset();
    if (this._storedRpmBase) this.profile = { ...this.profile, rpmBase: this._storedRpmBase };
    this.audio.stop();
    this.audio.playMenuMusic();
    if (this.adapter.mode === 'keyboard' || this.adapter.mode === 'replay') {
      this.adapter.stop();
    }
    this.ui.onStagesReady?.(STAGES, this.stageId, this.profile);
    this.ui.onPhaseChange('title');
  }

  async saveRideFeedback(patch) {
    await this.store.updateRideFeedback(this.lastRideId, patch);
    this.profile = await this.store.getProfile();
  }

  async exportHistoryJson() {
    return this.store.exportAllJson();
  }

  _onBleSoftDisconnect() {
    this.bleCoastHoldSec = 4.0;
    this.ui.showToast('📡 藍牙訊號閃斷，背景自動重連中（滑行不中斷）...');
  }

  _onBleSoftReconnect() {
    this.bleCoastHoldSec = 0;
    this.ui.showToast('✅ 藍牙已自動恢復連線！');
  }

  _onSensorPacket(pkt) {
    const res = this.pipeline.ingestPacket(pkt);
    // Any packet that shows the crank turned is activity, whatever the sanitizer made of it:
    // after standby the first one always comes back as a sleep reset, not as valid.
    if (res.deltaRev > 0) noteActivity(this);
    if (res.kind === 'valid') {
      this.bleCoastHoldSec = 0;
      if (this.phase === 'ready' && isPageVisible()) {
        // Screen off: a bumped crank must not start a ride nobody is watching.
        this.readyCrankCount += res.deltaRev;
        this.ui.onReadyCranks(this.readyCrankCount);
        if (this.readyCrankCount >= 3) this._beginWarmupOrRace();
      } else if (this.phase === 'paused' && !this.standby.active && isPageVisible()) {
        this.phase = 'playing';
        this.quality.resetRun();
        this.idleStopSec = 0;
        this.audio.start();
        this.ui.onPhaseChange('playing');
        this.ui.showToast('▶️ 偵測到踩踏，自動恢復騎乘！');
      } else if (this.phase === 'playing') {
        this.idleStopSec = 0;
        this.renderer.triggerCrankKick();
        this.audio.triggerCrankPulse(Math.min(1.5, res.rpmInst / (this.profile.rpmBase || 74)));
      }
    }
  }

  _advanceLap() {
    this.lap++;
    for (const r of this.energyRings) r.collected = false;
    for (const p of this.boostPads) p.cooldown = 0;
    for (const r of this.rivals) {
      r.baseRpm += 2.5;
      if (r.distanceM < this.totalDistanceM - 180) {
        r.distanceM = this.totalDistanceM + 75 + Math.random() * 140;
        r.passed = false;
      }
    }
    this.score += 1000 * this.feverTier;
    playFeedback(this, 'lap');
    this.ui.showToast(`🏁 進入最後決戰圈（第 ${this.lap}/${this.currentStage.laps} 圈）！對手全力提速！`);
  }

  _triggerRehitSprint() {
    this.rehitActive = true;
    this.rehitRemainSec = REHIT_DURATION_SEC;
    this.rehitOvercharge = false;
    this.pipeline.startSprintAudit();
    playFeedback(this, 'sprint_start');
    this.ui.showToast('🔥 REHIT 20 秒全力衝刺啟動！拉高轉速突破 120% 基準！');
  }

  _finishRehitSprint() {
    this.rehitActive = false;
    this.rehitCompleted++;
    const rawAvg = this.pipeline.endSprintAudit();
    this.rehitPeakAvgRpm = Math.max(this.rehitPeakAvgRpm, rawAvg);

    const targetSprintRpm = (this.profile.rpmBase || 74) * 1.2;
    const achieved = rawAvg >= targetSprintRpm;
    if (achieved) this.rehitAchieved++;
    playFeedback(this, achieved ? 'sprint_done' : 'sprint_missed');
    const bonus = achieved ? 2000 : 800;
    this.score += bonus * this.feverTier;
    this.boostTimer = Math.max(this.boostTimer, 3.0);
    this.ui.showToast(
      achieved
        ? `🏆 REHIT 達標！20s 均轉 ${rawAvg.toFixed(1)} RPM (+${bonus * this.feverTier})`
        : `⚡ REHIT 完成！20s 均轉 ${rawAvg.toFixed(1)} RPM (+${bonus * this.feverTier})`
    );

    this.rehitNextTriggerDist = this.rehitTriggers[this.rehitCompleted] ?? Infinity;
  }

  _stepRace(dt, snap) {
    let effectiveRpm = snap.rpmCtrl;
    if (effectiveRpm > 10) {
      this.lastValidRpmCtrl = effectiveRpm;
      this.idleStopSec = 0;
    } else if (this.bleCoastHoldSec > 0) {
      this.bleCoastHoldSec = Math.max(0, this.bleCoastHoldSec - dt);
      effectiveRpm = this.lastValidRpmCtrl * 0.85;
    } else if (this.elapsedSec > 4.0) {
      this.idleStopSec += dt;
      if (this.idleStopSec >= AUTO_PAUSE_IDLE_SEC) {
        this.phase = 'paused';
        this.audio.stop();
        this.ui.onPhaseChange('paused');
        return null;
      }
    }

    this.elapsedSec += dt;
    const lapDistM = this.totalDistanceM % this.course.totalLength;
    const roadFrame = this.course.sampleAtDistance(lapDistM);
    const seg = roadFrame.segment;

    if (seg.id !== this.lastSegId) {
      const prevId = this.lastSegId;
      this.lastSegId = seg.id;
      if (prevId.includes('kom') || prevId.includes('hill')) {
        if (this.komAwardedLap < this.lap) {
          this.komAwardedLap = this.lap;
          const pts = 1400 * this.feverTier;
          this.score += pts;
          this.boostTimer = Math.max(this.boostTimer, 2.5);
          playFeedback(this, 'kom');
          this.ui.showToast(`🏔️ KOM 攻頂成功 +${pts}！`);
        }
      }
    }

    // 1. REHIT Sprint Protocol
    if (!this.rehitActive && this.totalDistanceM >= this.rehitNextTriggerDist) {
      this._triggerRehitSprint();
    }
    if (this.rehitActive) {
      this.rehitRemainSec -= dt;
      if (effectiveRpm >= (this.profile.rpmBase || 74) * 1.32 && !this.rehitOvercharge) {
        this.rehitOvercharge = true;
        this.score += 1200;
        playFeedback(this, 'overcharge');
        this.ui.showToast('⚡ 200% OVERCHARGE 觸發！火力全開 +1200！');
      }
      if (this.rehitRemainSec <= 0) this._finishRehitSprint();
    }

    // 2. GameplayMapper Target Band + Fever Economy
    const activeBand = this.rehitActive ? [1.15, 1.85] : pickupBand(this, seg.targetBand);
    const mapOut = this.mapper.step({ rpmCtrl: effectiveRpm, dt, targetBand: activeBand });
    this.inTargetBand = mapOut.inTargetBandEffective;

    const progressing = this.parkour.state === 'running';
    if (this.inTargetBand && effectiveRpm > 30 && progressing) {
      this.outOfBandSec = 0;
      this.feverCharge += dt * 0.16;
      this.score += dt * 28 * this.feverTier;
      if (this.feverCharge >= 1.0) {
        if (this.feverTier < 4) {
          this.feverTier++;
          this.feverCharge = 0;
          playFeedback(this, 'fever_up');
          this.ui.showToast(`🔥 FEVER ${this.feverTier}× 達成！`);
        } else {
          this.feverCharge = 1.0;
        }
      }
    } else if (effectiveRpm > 10) {
      this.outOfBandSec += dt;
      if (this.outOfBandSec > 3.5 && this.feverTier > 1) {
        this.feverTier--;
        this.feverCharge = 0.25;
        this.outOfBandSec = 0;
        playFeedback(this, 'fever_down');
        this.ui.showToast(`📉 離開目標踏頻太久，FEVER 降到 ${this.feverTier}×`);
      }
    }

    if (!this.rehitActive && effectiveRpm >= 45 && effectiveRpm <= 120) {
      this._cruiseRpmSum += effectiveRpm;
      this._cruiseRpmSamples++;
    }

    // 3. Boost & Nitro
    this.boostTimer = Math.max(0, this.boostTimer - dt);
    if (this.nitroTimer > 0) this.nitroTimer = Math.max(0, this.nitroTimer - dt);
    if (effectiveRpm >= (this.profile.rpmBase || 74) * 0.9 && this.nitroTimer <= 0) {
      this.nitroGauge = Math.min(1, this.nitroGauge + dt * (this.inTargetBand ? 0.11 : 0.055));
      if (this.nitroGauge >= 1) {
        this.nitroGauge = 0;
        this.nitroTimer = 6.0;
        playFeedback(this, 'nitro');
        this.ui.showToast('🚀 NITRO OVERDRIVE 啟動（6 秒極速爆發）！');
      }
    }

    // 4. AI Rivals + Drafting Slingshot!
    let nearestAheadM = Infinity;
    let draftNow = false;
    let targetLane = 0;

    for (const r of this.rivals) {
      const rFrame = this.course.sampleAtDistance(r.distanceM);
      // Boss adapts slightly to stay competitive for thrilling duels!
      let rivalRpm = r.baseRpm;
      if (r.isBoss && this.currentStage.mechanics.bossDuel) {
        const diff = this.totalDistanceM - r.distanceM;
        if (diff > 35) rivalRpm += 5;
        else if (diff < -95) rivalRpm -= 4;
      }
      const rTarget = targetWorldSpeed(rivalRpm / (this.profile.rpmBase || 74), rFrame.grade) * RIVAL_PACE;
      r.speedMs += (rTarget - r.speedMs) * Math.min(1, dt / 1.5);
      r.distanceM += r.speedMs * dt;

      const gap = r.distanceM - this.totalDistanceM;
      if (gap > 0 && gap < nearestAheadM) nearestAheadM = gap;
      if (gap > 4 && gap < 28) draftNow = true;

      if (Math.abs(gap) < 12 && Math.abs(this.laneOffset - r.laneOffset) < 1.6) {
        targetLane = r.laneOffset > 0 ? -1.5 : 1.5;
      }

      if (!r.passed && this.totalDistanceM > r.distanceM + 2.0) {
        r.passed = true;
        this.overtakes++;
        const pts = (r.isBoss ? 1200 : 400) * this.feverTier;
        this.score += pts;
        this.boostTimer = Math.max(this.boostTimer, 1.4);
        playFeedback(this, r.isBoss ? 'overtake_boss' : 'overtake');
        this.ui.showToast(`💨 破風超車！超越 ${r.name} (+${pts})`);
      } else if (r.passed && this.totalDistanceM < r.distanceM - 4.0) {
        r.passed = false;
      }
    }

    this.drafting = draftNow;
    if (this.drafting && this.currentStage.mechanics.slingshotDraft) {
      this.draftCharge = Math.min(1, this.draftCharge + dt / SLINGSHOT_CHARGE_SEC);
      if (this.draftCharge >= 1) {
        this.draftCharge = 0;
        this.boostTimer = Math.max(this.boostTimer, 3.2);
        const pts = 800 * this.feverTier;
        this.score += pts;
        playFeedback(this, 'slingshot');
        this.ui.showToast(`⚡ 尾流彈射 SLINGSHOT 爆發！+${pts}`);
      }
    } else {
      this.draftCharge = Math.max(0, this.draftCharge - dt * 0.35);
    }

    this.laneOffset += (targetLane - this.laneOffset) * Math.min(1, dt * 4.5);

    // 5. Player speed from effort (personal RPM_base); mud is handled by the parkour engine
    // Effort speed keeps integrating while failing/rewinding, so after a rewind the rider is
    // instantly back at the speed their current cadence earns (no slow re-acceleration).
    const phys = this.effort.step({
      rpm: effectiveRpm,
      rpmBase: this.profile.rpmBase || 74,
      grade: roadFrame.grade,
      drafting: this.drafting,
      feverTier: this.feverTier,
      dt,
    });
    this.watts = phys.watts;

    // Boosts scale effort speed instead of adding a flat bonus, so they reward pedalling.
    const boostMult = boostMultiplier(this.boostTimer, this.nitroTimer);
    if (this.parkour.state === 'running') {
      this.worldSpeedMs = phys.worldSpeedMs * boostMult;
    }

    // 5b. Step Kinetic Momentum Parkour Physics (Gaps, Mud, Barriers, Collapse & 1.5s Rewind!)
    const pkRes = this.parkour.step({
      distanceM: this.totalDistanceM,
      worldSpeedMs: this.worldSpeedMs,
      grade: roadFrame.grade,
      dt,
    });
    this.parkourOut = pkRes;
    this.worldSpeedMs = pkRes.worldSpeedMs;
    if (pkRes.state === 'running' && !pkRes.hitStopped) {
      this.totalDistanceM = pkRes.distanceM + this.worldSpeedMs * dt * pkRes.timeScale;
    } else {
      this.totalDistanceM = pkRes.distanceM;
    }
    stepKickers(this, dt, phys.u);
    this.speedMs = Math.max(0, this.worldSpeedMs / WORLD_SPEED_SCALE);
    stepRideEvents(this, dt, roadFrame.grade);
    stepPace(this);
    stepObjectives(this);
    this.parkourTelegraph = this.parkour.getTelegraph(this.totalDistanceM, this.worldSpeedMs, roadFrame.grade,
      (aheadM) => speedOnArrival(this.worldSpeedMs, aheadM, this.boostTimer, this.nitroTimer));

    // Tactile Audio Cue: crisp chime the instant rider hits target speed for an upcoming hazard!
    const readyNow = Boolean(this.parkourTelegraph?.isReady);
    if (readyNow && !this._wasTelegraphReady) {
      playFeedback(this, 'telegraph_ready');
    }
    this._wasTelegraphReady = readyNow;

    // Continuous physical feedback in mud/deep snow or during collapse chase
    if (pkRes.inMud && this.worldSpeedMs > 2) {
      this.renderer.triggerShake(0.14);
      if (Math.random() < 0.35) this.renderer.spawnBurstAtPlayer(3);
    } else if (pkRes.activeCollapse) {
      this.renderer.triggerShake(0.2);
    }

    for (const ev of pkRes.events) {
      feedbackForEvent(this, ev.type);
      const shielded = ev.type === 'fail' && absorbFailWithShield(this);
      if (ev.type === 'fail' && !shielded) noteCombo(this, false);
      else if (/_clear$|_smash$|_escape$/.test(ev.type)) noteCombo(this, true);
      if (ev.type === 'jump_launch') {
        this.ui.showToast(ev.willClear ? '🚀 起飛速度達標！騰空飛躍！' : '⚠️ 起飛速度偏低！');
      } else if (ev.type === 'gap_high_clear') {
        this.parkourClears++;
        const pts = 1500 * this.feverTier;
        this.score += pts;
        this.boostTimer = Math.max(this.boostTimer, 2.6);
        this.ui.showToast(`🌟 飛上高空木橋捷徑！跳過泥沼 +${pts}`);
      } else if (ev.type === 'gap_clear') {
        this.parkourClears++;
        const pts = 900 * this.feverTier;
        this.score += pts;
        this.boostTimer = Math.max(this.boostTimer, 1.8);
        this.ui.showToast(`✅ 完美飛躍斷橋！+${pts}`);
      } else if (ev.type === 'barrier_smash') {
        this.parkourClears++;
        const pts = 800 * this.feverTier;
        this.score += pts;
        this.boostTimer = Math.max(this.boostTimer, 1.6);
        this.renderer.spawnBarrierSmash(ev.hazard.style);
        this.ui.showToast(`💥 動能撞碎【${ev.hazard.name}】！+${pts}`);
      } else if (ev.type === 'mud_clear') {
        this.parkourClears++;
        const pts = 600 * this.feverTier;
        this.score += pts;
        this.ui.showToast(`💪 硬衝突破【${ev.hazard.name}】！+${pts}`);
      } else if (ev.type === 'collapse_escape') {
        this.parkourClears++;
        const pts = 2000 * this.feverTier;
        this.score += pts;
        this.boostTimer = Math.max(this.boostTimer, 3.0);
        this.ui.showToast(`🏆 逃出生天！突破【${ev.hazard.name}】+${pts}`);
      } else if (ev.type === 'fail') {
        this.parkourFails++;
        if (!shielded) this.feverTier = Math.max(1, this.feverTier - 1);
        const msgMap = {
          fell_in_gap: '💥 速度不足墜入斷崖！⏪ 1.5 秒自動倒帶重衝...',
          barrier_crash: '💥 速度不足撞上路障彈回！⏪ 倒帶助跑重衝...',
          stuck_in_mud: '🟤 徹底陷死在泥沼中！⏪ 倒帶助跑衝刺脫困...',
          caught_by_collapse: '⚠️ 被崩塌追上墜落！⏪ 倒帶回逃生起點重衝...',
        };
        // A shielded fail already said what was kept; one toast replaces the other.
        if (!shielded) this.ui.showToast(msgMap[ev.reason] || '⚠️ 機關挑戰失敗，自動倒帶重試...');
      } else if (ev.type === 'rewind_done') {
        this.ui.showToast('🔥 已回到助跑檢查點！全力踩踏再衝一次！');
      }
    }

    // 6. Pickups & Cadence Gates!
    const wrappedDist = this.totalDistanceM % this.course.totalLength;
    for (const pad of this.boostPads) {
      if (pad.cooldown > 0) pad.cooldown -= dt;
      if (pad.cooldown <= 0 && Math.abs(wrappedDist - pad.distanceM) < 4.8) {
        pad.cooldown = 12;
        this.boostTimer = Math.max(this.boostTimer, 2.4);
        const pts = 250 * this.feverTier;
        this.score += pts;
        playFeedback(this, 'boost_pad');
        this.ui.showToast(`⚡ 渦輪加速帶！+${pts}`);
      }
    }

    for (const ring of this.energyRings) {
      if (!ring.collected && Math.abs(wrappedDist - ring.distanceM) < 3.8) {
        ring.collected = true;
        this.score += 120 * this.feverTier;
        this.nitroGauge = Math.min(1, this.nitroGauge + 0.14);
        this.renderer.spawnBurstAtPlayer(10);
        this.audio.playPrismCollect(this.feverTier, this.inTargetBand);
      }
    }

    let nextGateDist = Infinity;
    for (const gate of this.cadenceGates) {
      if (gate.triggeredLap < this.lap) {
        const d = gate.distanceM - wrappedDist;
        if (d > 0 && d < nextGateDist) nextGateDist = d;
        if (Math.abs(wrappedDist - gate.distanceM) < 5.5) {
          gate.triggeredLap = this.lap;
          if (this.inTargetBand) {
            this.gatesCleared++;
            this.feverTier = Math.min(4, this.feverTier + 1);
            this.feverCharge = 0.25;
            this.boostTimer = Math.max(this.boostTimer, 2.4);
            const pts = 900 * this.feverTier;
            this.score += pts;
            playFeedback(this, 'gate_perfect');
            noteCombo(this, true);
            this.ui.showToast(`🎯 PERFECT 踏頻門！FEVER 升至 ${this.feverTier}× (+${pts})`);
          } else {
            noteCombo(this, false);
            playFeedback(this, 'gate_miss');
            this.ui.showToast('⚠️ 錯過節奏門區間，穩住目標踏頻再戰下一道！');
          }
        }
      }
    }

    const displayKmh = this.speedMs * 3.6;
    if (displayKmh > this.maxSpeedKmh) this.maxSpeedKmh = displayKmh;

    let aheadCount = 0;
    for (const r of this.rivals) {
      if (r.distanceM > this.totalDistanceM) aheadCount++;
    }
    this.rank = aheadCount + 1;

    this.audio.updateState({
      bpm: this.rehitActive || this.nitroTimer > 0 ? 156 : 134 + (this.feverTier - 1) * 4,
      intensity: Math.min(1, this.worldSpeedMs / 34),
      steadiness: snap.steadiness,
      fever: this.feverTier >= 3 || this.nitroTimer > 0 || this.rehitActive,
      oasis: false,
    });

    this._sparkAccum += dt;
    if (this._sparkAccum >= 1.0) {
      this._sparkAccum -= 1.0;
      this.sparkline.push({
        t: Math.round(this.elapsedSec),
        rpm: Number(snap.rpmHud.toFixed(1)),
        sprint: this.rehitActive,
      });
    }

    stepPowerUps(this, dt);
    stepScoreRecord(this);
    stepFinalStretch(this);
    const completedLaps = Math.floor(this.totalDistanceM / this.course.totalLength);
    if (completedLaps >= this.currentStage.laps) {
      this._finishRace();
    } else if (completedLaps + 1 > this.lap) {
      this._advanceLap();
    }

    return { roadFrame, nearestAheadM, displayKmh, activeBand, nextGateDist };
  }

  async _finishRace() {
    this.phase = 'finished';
    if (this.rehitActive) {
      this.rehitActive = false;
      this.rehitPeakAvgRpm = Math.max(this.rehitPeakAvgRpm, this.pipeline.endSprintAudit());
    }
    this.audio.stop();
    playFeedback(this, 'race_finish');
    this.audio.playMenuMusic();

    if (this.currentStage.mechanics.bossDuel && this.rank === 1) {
      this.score += 3000;
    }

    // The next session's baseline: one update from this session's locked baseline and all of
    // its cruise data so far. Each stage overwrites it, so the last stage holds the full session.
    this.session.addCruise(this._cruiseRpmSum, this._cruiseRpmSamples);
    const sessionBase = this.session.lockRpmBase(this.profile.rpmBase || 74);
    const avgCruiseRpm = this.session.cruiseMean(11) ?? sessionBase;
    // Keyboard and replay rides are not the rider's legs: they must not move the stored baseline.
    const simulated = this.adapter.mode === 'keyboard' || this.adapter.mode === 'replay';
    const nextRpmBase = simulated
      ? (this._storedRpmBase ?? sessionBase)
      : Number(updateEwmaBaseline(sessionBase, avgCruiseRpm, 0.15).toFixed(1));
    const distanceKm = Number((this.totalDistanceM / 1000).toFixed(2));
    this.session.recordStage(distanceKm);
    const objectives = finishObjectives(this);
    const finalScore = Math.round(this.score);

    const grade = computeRideGrade({
      rank: this.rank,
      hazardClears: this.parkourClears,
      hazardFails: this.parkourFails,
      sprintsAchieved: this.rehitAchieved,
      sprintsPlanned: this.currentStage.mechanics.rehitSprints || 0,
    });

    const navAtFinish = this._navGen;
    const pace = finishPaceFields(this);
    const saved = await this.store.recordRide({
      stageId: this.stageId,
      rank: this.rank,
      score: finalScore,
      grade,
      elapsedSec: Math.round(this.elapsedSec),
      distanceKm,
      maxSpeedKmh: Number(this.maxSpeedKmh.toFixed(1)),
      overtakes: this.overtakes,
      gatesCleared: this.gatesCleared,
      sprintRawAvg: Number(this.rehitPeakAvgRpm.toFixed(1)),
      nextRpmBase,
      simulated,
      ...pace,
      challengeStars: objectives?.done ?? 0,
      collect: this.haul
        ? { flags: this.haul.flags, medals: this.haul.medals, paintsUnlocked: this.haul.paintsUnlocked, carPaint: this.carPaint }
        : null,
    });
    this.lastRideId = saved.rideId;
    // Keep playing this session on the locked baseline; the stored profile already holds the next one.
    this._storedRpmBase = saved.profile.rpmBase;
    if (navAtFinish !== this._navGen) {
      // The rider left (home / restart) while the ride was being saved: keep the stored
      // result, but do not restore this session's baseline or arm its auto-continue.
      this.profile = { ...saved.profile };
      return;
    }
    this.profile = { ...saved.profile, rpmBase: sessionBase };
    announcePace(this, saved);
    let topRides = [];
    try {
      topRides = await this.store.topRides(this.stageId, pace.courseVersion);
    } catch (err) {
      console.error('[records] leaderboard unavailable:', err);
    }
    if (navAtFinish !== this._navGen) return; // left during the leaderboard read
    const unlock = getUnlockMilestone(this.profile.totalKm);

    const curIdx = STAGES.findIndex((s) => s.id === this.stageId);
    const nextStage = STAGES[(curIdx + 1) % STAGES.length];

    this.ui.onRaceFinished({
      stageName: this.currentStage.name,
      nextStageName: nextStage.name,
      grade,
      isNewPb: saved.isNewPb,
      stageResult: saved.stageResult ?? null,
      topRides,
      rideId: saved.rideId,
      medal: pace.medal,
      objectives,
      simulated,
      nextMedalGap: nextMedalGap(pace.sec, this.medals),
      ghostKind: this.ghost?.kind ?? null,
      bestScore: this.profile.bestScore,
      nextRpmBase,
      rank: this.rank,
      totalRacers: this.rivals.length + 1,
      score: finalScore,
      elapsedSec: this.elapsedSec,
      distanceKm,
      maxSpeedKmh: this.maxSpeedKmh,
      overtakes: this.overtakes,
      gatesCleared: this.gatesCleared,
      sprintRawAvg: this.rehitPeakAvgRpm,
      sparkline: this.sparkline,
      unlock,
      avgFps: Math.round(this.fps),
      minFps: Math.round(this.minFps),
      haul: this.haul,
      maxCombo: this.maxCombo,
      session: {
        activeSec: this.session.activeSec,
        stagesDone: this.session.stagesDone,
        distanceKm: this.session.distanceKm,
      },
    });
    this.session.armAutoContinue();
  }

  _loop(nowMs) {
    requestAnimationFrame((t) => this._loop(t));
    if (!this.pacer.frameDue(nowMs, this.standby.active ? 'standby' : this.phase)) return;
    if (stepStandby(this, nowMs)) {
      // Nothing is drawn, but the sensor keeps being read: pedalling must wake the game.
      this.adapter.update(Math.min(0.5, (nowMs - this._lastFrameMs) / 1000), nowMs);
      this._lastFrameMs = nowMs; // no game time passes in standby
      return;
    }
    const dt = Math.min(this.pacer.maxDtSec(this.phase), Math.max(0.001, (nowMs - this._lastFrameMs) / 1000));
    this._lastFrameMs = nowMs;

    // FPS is measured over riding frames only: a window that spans a pause would mix in
    // the slower idle frames and could cost render quality for nothing.
    if (this.phase === 'playing') {
      this._fpsFrames++;
      this._fpsAccum += dt;
    } else {
      this._fpsFrames = 0;
      this._fpsAccum = 0;
    }
    if (this._fpsAccum >= 1.0) {
      this.fps = this._fpsFrames / this._fpsAccum;
      if (this.phase === 'playing' && this.elapsedSec > 2) {
        this.minFps = Math.min(this.minFps, this.fps);
        const tier = this.quality.sample(this.fps);
        if (tier) {
          this._applyQuality();
          this.ui.onQualityChange?.(tier);
        }
      }
      this._fpsFrames = 0;
      this._fpsAccum = 0;
    }

    this.adapter.update(dt, nowMs);
    const snap = this.pipeline.tick(nowMs);

    this._hudRpmTimer += dt;
    if (this._hudRpmTimer >= 0.25) {
      this._hudRpmTimer = 0;
      this._hudRpmDisplay = snap.rpmHud;
    }

    let nearestAheadM = Infinity;
    let nextGateDist = Infinity;
    let displayKmh = 0;
    let activeBand = [0.88, 1.12];

    if (this.phase === 'title') {
      this.totalDistanceM += 20 * dt;
      this.worldSpeedMs = 20;
    } else if (this.phase === 'finished') {
      const ac = this.session.tickSummary({ rpm: snap.rpmCtrl, dt });
      if (ac.armed) this.ui.onAutoContinue?.(ac);
      if (ac.fire) this.advanceToNextStageAndPlay();
    } else if (this.phase === 'warmup') {
      this._stepWarmup(dt, snap);
    } else if (this.phase === 'playing') {
      this.session.tickRiding(dt);
      const res = this._stepRace(dt, snap);
      if (res) {
        nearestAheadM = res.nearestAheadM;
        nextGateDist = res.nextGateDist;
        displayKmh = res.displayKmh;
        activeBand = res.activeBand;
      }
    }

    const lapDistM = this.totalDistanceM % this.course.totalLength;
    const curFrame = this.course.sampleAtDistance(lapDistM);
    const cue = this.course.getUpcomingCue(lapDistM, 85);
    const totalTargetM = this.course.totalLength * this.currentStage.laps;
    const progress = Math.min(1, this.totalDistanceM / totalTargetM);

    this.renderer.renderFrame(dt, nowMs / 1000, {
      distanceM: lapDistM,
      speedMs: this.worldSpeedMs,
      laneOffset: this.laneOffset,
      yOffset: this.parkourOut.yOffset || 0,
      vy: this.parkour.vy || 0,
      airborne: this.parkourOut.airborne,
      parkourState: this.parkourOut.state,
      isReady: Boolean(this.parkourTelegraph?.isReady),
      isHighReady: Boolean(this.parkourTelegraph?.isHighReady),
      activeCollapse: this.parkourOut.activeCollapse,
      ridePickups: this.phase === 'playing' ? this.rideEvents?.pickups : null,
      kickerAhead: this.phase === 'playing' ? this.kickerAhead : null,
      kickerFlight: this.phase === 'playing' ? this.kickerFlight : null,
      powerUps: this.phase === 'playing' ? powerUpsView(this) : null,
      chase: this.phase === 'playing' ? chaseView(this) : null,
      ghostDistanceM: ghostDistance(this),
      ghostKind: this.ghost?.kind,
      drafting: this.drafting,
      nitroActive: this.nitroTimer > 0,
      boostTimer: this.boostTimer,
      feverTier: this.feverTier,
      rivals: this.phase === 'warmup' ? [] : this.rivals,
    });

    if (!this.pacer.hudDue(nowMs)) return;
    const base = this.profile.rpmBase || 74;
    this.ui.onHudTick({
      phase: this.phase,
      mode: this.adapter.mode,
      stageName: this.currentStage.name,
      lap: this.lap,
      totalLaps: this.currentStage.laps,
      bleHealth: this.adapter.getBleHealth(),
      bleConnected: this.adapter.bleConnected,
      bleReconnecting: this.adapter.reconnecting,
      kmh: displayKmh,
      rpmHud: this._hudRpmDisplay,
      rpmBase: base,
      targetRpmLo: Math.round(activeBand[0] * base),
      targetRpmHi: Math.round(activeBand[1] * base),
      inTargetBand: this.inTargetBand,
      feverTier: this.feverTier,
      feverCharge: this.feverCharge,
      draftCharge: this.draftCharge,
      nextGateDist,
      rehitActive: this.rehitActive,
      rehitRemainSec: Math.max(0, this.rehitRemainSec),
      watts: this.watts,
      gearRec: curFrame.segment.gearRec,
      gradePct: curFrame.grade * 100,
      segName: curFrame.segment.name,
      cueText: this.rehitActive
        ? `🔥 REHIT 全力衝刺！剩餘 ${Math.ceil(this.rehitRemainSec)} 秒 — 衝破 ${Math.round(base * 1.2)} RPM！`
        : nextGateDist < GATE_CUE_M
        ? `🎯 前方 ${Math.round(nextGateDist)}m【踏頻節奏門】！保持 ${Math.round(activeBand[0] * base)}–${Math.round(activeBand[1] * base)} RPM 穿門！`
        : cue.text,
      isTelegraph: this.rehitActive || nextGateDist < 90 || cue.isTelegraph,
      rank: this.rank,
      totalRacers: this.rivals.length + 1,
      score: Math.round(this.score),
      nitroRatio: this.nitroTimer > 0 ? this.nitroTimer / 6.0 : this.nitroGauge,
      nitroActive: this.nitroTimer > 0 || this.boostTimer > 0,
      drafting: this.drafting,
      nearestAheadM,
      progress,
      distKm: this.totalDistanceM / 1000,
      totalKm: totalTargetM / 1000,
      parkourTelegraph: this.parkourTelegraph,
      parkourState: this.parkourOut.state,
      parkourInMud: this.parkourOut.inMud,
      parkourOnHighTrack: this.parkourOut.onHighTrack,
      fps: this.fps,
      sessionSec: this.session.activeSec,
      ...rideEventsHud(this),
      ...powerUpsHud(this),
      ...scoreRecordHud(this),
      ...paceHud(this),
      ...objectivesHud(this),
    });
  }
}
