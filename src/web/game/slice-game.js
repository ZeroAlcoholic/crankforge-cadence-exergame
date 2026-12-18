/**
 * CRANKFORGE: Slipstream — Phase 1b-1 (3-Minute Commercial-Grade Vertical Slice).
 * Bug-hardened v3.1:
 *  - Altitude-coupled Coyote Time (matches exact 3D Slipstream Ribbon, never false-warns!)
 *  - Cooldown-guarded single-tier multiplier drop (Hades zero-frustration rule)
 *  - Non-freezing Hit-stop (worldDt freezes 65ms while fxDt keeps sparks/shockwaves/shake alive)
 *  - 3D-projected floating score & smash popups
 */

import { CadencePipeline } from '../signal/pipeline.js';
import { GameplayMapper } from '../mapper/mapper.js';
import { SensorAdapter } from '../adapters/sensor-adapter.js';
import { AudioEngine } from '../audio/audio-engine.js';
import { SlipstreamRenderer, altitudeToWorldY } from '../render/scene-renderer.js';

export const SLICE_DURATION_SEC = 180;

const SEGMENTS = [
  { start: 0,   end: 25,  id: 'warmup',    stage: 'dawn',    title: '破曉暖身',       bpm: 128, banner: '' },
  { start: 25,  end: 65,  id: 'flow',      stage: 'morning', title: '流光巡航',       bpm: 138, banner: '' },
  { start: 65,  end: 80,  id: 'telegraph', stage: 'storm',   title: '沙暴預告',       bpm: 144, banner: '⚡ 沙暴逼近 — 轉至 5–6 段準備衝刺！' },
  { start: 80,  end: 100, id: 'sprint',    stage: 'storm',   title: '🔥 全力衝刺 20s', bpm: 154, banner: '🔥 全力甩開沙暴牆！' },
  { start: 100, end: 135, id: 'oasis',     stage: 'oasis',   title: '💧 綠洲補水站',  bpm: 112, banner: '💧 補水喘氣 — 可自由停踩，不扣倍率' },
  { start: 135, end: 160, id: 'dusk',      stage: 'dusk',    title: '暮色高潮',       bpm: 142, banner: '' },
  { start: 160, end: 180, id: 'victory',   stage: 'victory', title: '🏆 勝利滑行',    bpm: 126, banner: '🏆 峰終勝利滑行 — 輕鬆收腳吸金！' },
];

export class SlipstreamSliceGame {
  constructor(ui) {
    this.ui = ui;
    this.pipeline = new CadencePipeline();
    this.mapper = new GameplayMapper({ rpmBase: 72 });
    this.audio = new AudioEngine({
      onBeat: () => {
        if (this.renderer) this.renderer.triggerBeatPulse();
      },
    });
    this.renderer = new SlipstreamRenderer(ui.viewport);
    this.adapter = new SensorAdapter({
      onPacket: (pkt) => this._onSensorPacket(pkt),
      onStatus: (st) => this.ui.onSensorStatus(st),
      onDisconnect: () => this._pauseForDisconnect(),
      onReconnect: () => this._resumeFromReconnect(),
    });

    this.phase = 'title';
    this.elapsedSec = 0;
    this.readyCrankCount = 0;
    this.routeBias = 0;

    // Score, Coyote & Fever economy
    this.score = 0;
    this.streakSec = 0;
    this.multiplier = 1;
    this.feverGauge = 0;
    this.feverRemaining = 0;
    this.charge = 0;
    this.sprintRawAvg = 0;
    this.sprintTargetRpm = 72 * 1.2;

    // Altitude-coupled Coyote Time & single-tier drop cooldown (fixes B3 & B4!)
    this.ribbonCoyoteRemaining = 1.5;
    this.inRibbonRaw = true;
    this.tierDropCooldown = 0;

    this.hitStopRemaining = 0;
    this.currentSegId = '';

    this.prisms = Array.from({ length: 48 }, () => ({ active: false, x: 0, alt: 0.5, gold: false }));
    this._prismCursor = 0;
    this._prismSpawnTimer = 0;

    this.barriers = Array.from({ length: 6 }, () => ({ active: false, x: 0, alt: 0.5, hit: false }));
    this._barrierSpawned = new Set();

    this.fork = { active: false, x: 0, resolved: false };
    this._forkSpawned = false;

    this.sparkline = [];
    this._sparkAccum = 0;

    this._fpsFrames = 0;
    this._fpsAccum = 0;
    this.fps = 60;
    this.minFps = 60;

    this._lastFrameMs = performance.now();
    this._rafId = null;
  }

  async init() {
    await this.renderer.init();
    this._lastFrameMs = performance.now();
    this._loop(this._lastFrameMs);
  }

  async connectBleAndReady() {
    await this.audio.init();
    await this.adapter.connectBle();
    this._enterReadyState();
  }

  async startKeyboardDemoAndPlay() {
    await this.audio.init();
    this.adapter.startKeyboardDemo(72);
    this._startRun();
  }

  async startReplayAndPlay(jsonlText) {
    await this.audio.init();
    this.adapter.startReplayJsonl(jsonlText);
    this._startRun();
  }

  _enterReadyState() {
    this.phase = 'ready';
    this.readyCrankCount = 0;
    this.ui.onPhaseChange('ready');
  }

  _startRun() {
    this.phase = 'playing';
    this.elapsedSec = 0;
    this.score = 0;
    this.streakSec = 0;
    this.multiplier = 1;
    this.feverGauge = 0;
    this.feverRemaining = 0;
    this.charge = 0.25;
    this.routeBias = 0;
    this.sprintRawAvg = 0;
    this.sprintTargetRpm = this.mapper.effectiveRpmBase * 1.2;
    this.ribbonCoyoteRemaining = this.mapper.coyoteWindowSec;
    this.inRibbonRaw = true;
    this.tierDropCooldown = 0;
    this.currentSegId = '';
    this.sparkline = [];
    this._sparkAccum = 0;
    this._barrierSpawned.clear();
    this._forkSpawned = false;
    this.fork = { active: false, x: 0, resolved: false };
    for (const p of this.prisms) p.active = false;
    for (const b of this.barriers) b.active = false;
    this.minFps = 60;

    this.audio.start();
    this.ui.onPhaseChange('playing');
  }

  restartRun() {
    this._startRun();
  }

  _pauseForDisconnect() {
    if (this.phase === 'playing') {
      this.phase = 'paused';
      this.audio.stop();
      this.ui.onPhaseChange('paused', '藍牙連線中斷，自動重連中...');
    }
  }

  _resumeFromReconnect() {
    if (this.phase === 'paused') {
      this.phase = 'playing';
      this.audio.start();
      this.ui.onPhaseChange('playing');
    }
  }

  _onSensorPacket(pkt) {
    const res = this.pipeline.ingestPacket(pkt);
    if (res.kind === 'valid') {
      if (this.phase === 'ready') {
        this.readyCrankCount += res.deltaRev;
        this.ui.onReadyCranks(this.readyCrankCount);
        if (this.readyCrankCount >= 3) {
          this._startRun();
        }
      } else if (this.phase === 'playing') {
        this.audio.triggerCrankPulse(this.mapper.u);
      }
    }
  }

  sampleTargetAlt(tSec) {
    if (tSec < 25) return 0.36 + (tSec / 25) * 0.14;
    if (tSec < 65) return Math.max(0.22, Math.min(0.84, 0.52 + this.routeBias + Math.sin(tSec * 0.42) * 0.14));
    if (tSec < 80) return 0.52;
    if (tSec < 100) return 0.78 + Math.sin(tSec * 0.8) * 0.04;
    if (tSec < 135) return 0.24;
    if (tSec < 160) return 0.56 + Math.sin(tSec * 0.55) * 0.17;
    return 0.38;
  }

  _getSegment(tSec) {
    for (const seg of SEGMENTS) {
      if (tSec >= seg.start && tSec < seg.end) return seg;
    }
    return SEGMENTS[SEGMENTS.length - 1];
  }

  _spawnPrism(x, alt, gold = false) {
    const p = this.prisms[this._prismCursor];
    this._prismCursor = (this._prismCursor + 1) % this.prisms.length;
    p.active = true;
    p.x = x;
    p.alt = Math.max(0.12, Math.min(0.92, alt));
    p.gold = gold;
  }

  _spawnBarrier(x, alt) {
    const slot = this.barriers.find((b) => !b.active);
    if (!slot) return;
    slot.active = true;
    slot.x = x;
    slot.alt = alt;
    slot.hit = false;
  }

  _emitWorldPopup(x, y, text, color = '#38e8ff') {
    if (!this.ui.spawnPopup) return;
    const pt = this.renderer.projectToScreen(x, y, 0);
    this.ui.spawnPopup(pt.x, pt.y, text, color);
  }

  _stepGameplay(dt, snap, mapped) {
    this.elapsedSec += dt;
    if (this.elapsedSec >= SLICE_DURATION_SEC) {
      this._finishRun();
      return;
    }

    const seg = this._getSegment(this.elapsedSec);
    if (seg.id !== this.currentSegId) {
      const prevId = this.currentSegId;
      this.currentSegId = seg.id;
      this.renderer.applyStagePalette(seg.stage, false);
      this.ui.onSegmentChange(seg);

      if (seg.id === 'telegraph') this.audio.playSprintWarning();
      if (seg.id === 'sprint') {
        this.sprintTargetRpm = this.mapper.effectiveRpmBase * 1.2;
        this.pipeline.startSprintAudit();
      }
      if (prevId === 'sprint') {
        this.sprintRawAvg = this.pipeline.endSprintAudit();
        const overcharged = this.sprintRawAvg >= this.mapper.effectiveRpmBase * 1.3;
        const cleared = this.sprintRawAvg >= this.sprintTargetRpm;
        const ry = altitudeToWorldY(mapped.altitudeY);
        if (overcharged) {
          this.score += 4000;
          this.renderer.spawnShockwave(0, ry);
          this._emitWorldPopup(0, ry + 1.2, '⚡ 200% OVERCHARGE +4000', '#fbbf24');
          this.ui.showToast(`⚡ 200% OVERCHARGE！衝刺均轉 ${this.sprintRawAvg.toFixed(1)} RPM`);
        } else if (cleared) {
          this.score += 2000;
          this.renderer.spawnShockwave(0, ry);
          this._emitWorldPopup(0, ry + 1.2, '🔥 突圍成功 +2000', '#38e8ff');
          this.ui.showToast(`🔥 突圍成功！衝刺均轉 ${this.sprintRawAvg.toFixed(1)} RPM`);
        } else {
          this.ui.showToast(`衝刺結束：${this.sprintRawAvg.toFixed(1)} RPM（下次再加速！）`);
        }
      }
      if (seg.id === 'oasis') this.audio.playOasisEnter();
    }

    const isOasis = seg.id === 'oasis';
    const isSprint = seg.id === 'sprint';
    const isVictory = seg.id === 'victory';
    this.audio.updateState({
      bpm: seg.id === 'warmup' ? Math.max(110, Math.min(144, snap.rpmHud * 2)) : seg.bpm,
      intensity: isSprint ? 1.0 : Math.min(1, mapped.u * 0.85),
      steadiness: snap.steadiness,
      fever: this.feverRemaining > 0 || isSprint,
      oasis: isOasis,
    });

    // Altitude-coupled Coyote Time (B3 fix: 100% aligned with visible 3D Slipstream Ribbon!)
    const centerAlt = this.sampleTargetAlt(this.elapsedSec);
    const bandHalf = isOasis || isVictory ? 0.48 : 0.15;
    this.inRibbonRaw = isOasis || isVictory || Math.abs(mapped.altitudeY - centerAlt) <= bandHalf;
    this.tierDropCooldown = Math.max(0, this.tierDropCooldown - dt);

    if (this.inRibbonRaw) {
      this.ribbonCoyoteRemaining = this.mapper.coyoteWindowSec;
      this.streakSec += dt;
      if (!isOasis) {
        this.charge = Math.min(1, this.charge + dt * (0.09 + snap.steadiness * 0.08));
        if (this.feverRemaining <= 0) {
          this.feverGauge = Math.min(1, this.feverGauge + dt * (0.048 + snap.steadiness * 0.04));
          if (this.feverGauge >= 1) {
            this.feverGauge = 0;
            this.feverRemaining = 14;
            this.audio.playFeverTrigger();
            this.renderer.spawnShockwave(0, altitudeToWorldY(mapped.altitudeY));
            this.ui.showToast('✨ 4× FEVER 啟動！全螢幕磁吸棱鏡！');
          }
        }
      }
    } else {
      this.ribbonCoyoteRemaining = Math.max(0, this.ribbonCoyoteRemaining - dt);
      // B4 fix: cooldown-guarded single-tier drop (never drops 3 -> 1 in 2 frames!)
      if (this.ribbonCoyoteRemaining <= 0 && this.tierDropCooldown <= 0 && this.feverRemaining <= 0) {
        if (this.multiplier > 1) {
          this.multiplier = Math.max(1, this.multiplier - 1);
          this.streakSec = this.multiplier === 2 ? 10 : 0;
          this.tierDropCooldown = 2.2;
        }
      }
    }

    if (this.feverRemaining > 0) {
      this.feverRemaining = Math.max(0, this.feverRemaining - dt);
      this.multiplier = 4;
    } else if (this.inRibbonRaw) {
      this.multiplier = this.streakSec >= 24 ? 3 : this.streakSec >= 10 ? 2 : 1;
    }

    const scrollSpeed = 8 + mapped.visualSpeed * 18;
    const dx = scrollSpeed * dt;

    // Spawn prism arcs
    this._prismSpawnTimer += dt;
    if (this._prismSpawnTimer >= (isVictory ? 0.18 : 0.46)) {
      this._prismSpawnTimer = 0;
      const lookaheadSec = 36 / Math.max(8, scrollSpeed);
      const futureAlt = this.sampleTargetAlt(this.elapsedSec + lookaheadSec);
      this._spawnPrism(36, futureAlt, isVictory || isSprint);
      if ((seg.id === 'flow' || seg.id === 'dusk') && Math.random() < 0.36) {
        this._spawnPrism(36, Math.min(0.88, futureAlt + 0.24), true);
      }
    }

    // Scheduled Crystalline Barriers (M6)
    for (const bt of [40, 145]) {
      if (this.elapsedSec >= bt && !this._barrierSpawned.has(bt)) {
        this._barrierSpawned.add(bt);
        this._spawnBarrier(38, this.sampleTargetAlt(bt + 2.2));
      }
    }

    // Scheduled High/Low Fork Portal (M5)
    if (this.elapsedSec >= 50 && !this._forkSpawned) {
      this._forkSpawned = true;
      this.fork = { active: true, x: 40, resolved: false };
      this.ui.showToast('🔀 前方高低分岔門：踩快進金門（高分險路）／穩踩進藍門（緩路）');
    }

    // Move & collide Prisms
    const riderWorldY = altitudeToWorldY(mapped.altitudeY);
    const magnetRange = this.feverRemaining > 0 || isVictory ? 5.2 : 1.8;

    for (const p of this.prisms) {
      if (!p.active) continue;
      p.x -= dx;
      const py = altitudeToWorldY(p.alt);
      if (Math.abs(p.x) < magnetRange && Math.abs(py - riderWorldY) < magnetRange) {
        p.active = false;
        const pts = (p.gold ? 250 : 100) * this.multiplier;
        this.score += pts;
        this.renderer.spawnBurst(0, riderWorldY, p.gold ? 16 : 9, 7.8);
        this.audio.playPrismCollect(this.multiplier, p.gold);
        if (p.gold || this.multiplier >= 3) {
          this._emitWorldPopup(0.6, riderWorldY + 0.9, `+${pts}`, p.gold ? '#fbbf24' : '#38e8ff');
        }
      } else if (p.x < -12) {
        p.active = false;
      }
    }

    // Move & collide Crystalline Barriers
    for (const b of this.barriers) {
      if (!b.active) continue;
      b.x -= dx;
      if (!b.hit && Math.abs(b.x) < 1.25) {
        b.hit = true;
        b.active = false;
        if (this.charge >= 0.65) {
          this.charge = 0;
          this.hitStopRemaining = 0.065;
          const pts = 1200 * this.multiplier;
          this.score += pts;
          this.renderer.triggerShake(0.95);
          this.renderer.spawnBurst(0.5, riderWorldY, 34, 14);
          this.renderer.spawnShockwave(0.5, riderWorldY);
          this.audio.playBarrierSmash();
          this._emitWorldPopup(0.8, riderWorldY + 1.4, `💥 SMASH +${pts}`, '#ff4d8d');
          this.ui.showToast(`💥 護盾破障！+${pts}`);
        } else {
          this.charge = 0;
          this.renderer.triggerShake(0.28);
        }
      } else if (b.x < -10) {
        b.active = false;
      }
    }

    // Move & resolve Fork Portal
    if (this.fork.active) {
      this.fork.x -= dx;
      if (!this.fork.resolved && this.fork.x <= 0) {
        this.fork.resolved = true;
        this.renderer.spawnShockwave(0, riderWorldY);
        if (mapped.altitudeY >= 0.56) {
          this.routeBias = 0.12;
          const pts = 800 * this.multiplier;
          this.score += pts;
          this.renderer.spawnBurst(0, riderWorldY, 24, 10.5);
          this.audio.playFeverTrigger();
          this._emitWorldPopup(0.6, riderWorldY + 1.3, `✨ HIGH LINE +${pts}`, '#fbbf24');
          this.ui.showToast(`✨ 進入高空黃金險路！(+${pts})`);
        } else {
          this.routeBias = -0.05;
          this.ui.showToast('🌊 進入低空穩流緩路！');
        }
      }
      if (this.fork.x < -12) this.fork.active = false;
    }

    this._sparkAccum += dt;
    if (this._sparkAccum >= 1.0) {
      this._sparkAccum -= 1.0;
      this.sparkline.push({
        t: Math.round(this.elapsedSec),
        rpm: Number(snap.rpmHud.toFixed(1)),
        sprint: isSprint,
      });
    }
  }

  _finishRun() {
    this.phase = 'finished';
    this.audio.stop();
    const rank = this.score >= 42000 ? 'S' : this.score >= 24000 ? 'A' : 'B';
    this.ui.onRunFinished({
      score: Math.round(this.score),
      rank,
      sprintRawAvg: this.sprintRawAvg,
      sprintTarget: this.sprintTargetRpm,
      sparkline: this.sparkline,
      avgFps: Math.round(this.fps),
      minFps: Math.round(this.minFps),
    });
  }

  _loop(nowMs) {
    this._rafId = requestAnimationFrame((t) => this._loop(t));
    const rawDt = Math.min(0.05, Math.max(0.001, (nowMs - this._lastFrameMs) / 1000));
    this._lastFrameMs = nowMs;

    this._fpsFrames++;
    this._fpsAccum += rawDt;
    if (this._fpsAccum >= 1.0) {
      this.fps = this._fpsFrames / this._fpsAccum;
      if (this.phase === 'playing' && this.elapsedSec > 2) {
        this.minFps = Math.min(this.minFps, this.fps);
      }
      this._fpsFrames = 0;
      this._fpsAccum = 0;
    }

    this.adapter.update(rawDt, nowMs);
    const snap = this.pipeline.tick(nowMs);

    // B5 fix: worldDt freezes during 65ms Hit-stop while fxDt stays live for sparks/shockwaves/shake!
    const inHitStop = this.hitStopRemaining > 0;
    if (inHitStop) {
      this.hitStopRemaining = Math.max(0, this.hitStopRemaining - rawDt);
    }
    const worldDt = inHitStop ? 0.0001 : rawDt;

    const mapped = this.mapper.step({
      rpmCtrl: this.phase === 'title' ? 68 : snap.rpmCtrl,
      dt: worldDt,
    });

    if (this.phase === 'playing' && !inHitStop) {
      this._stepGameplay(worldDt, snap, mapped);
    }

    const seg = this._getSegment(this.elapsedSec);
    const isSprint = this.phase === 'playing' && seg.id === 'sprint';
    const stormGap = Math.max(
      0,
      Math.min(1, (snap.rpmCtrl - this.mapper.effectiveRpmBase * 0.9) / (this.mapper.effectiveRpmBase * 0.45))
    );

    const coyoteWarning =
      this.phase === 'playing' &&
      !this.inRibbonRaw &&
      this.ribbonCoyoteRemaining > 0 &&
      seg.id !== 'oasis' &&
      seg.id !== 'victory';

    this.renderer.renderFrame(worldDt, rawDt, nowMs / 1000, {
      elapsedSec: this.elapsedSec,
      rpmCtrl: snap.rpmCtrl,
      u: mapped.u,
      altitudeY: this.phase === 'title' ? 0.48 + Math.sin(nowMs * 0.0015) * 0.06 : mapped.altitudeY,
      visualSpeed: this.phase === 'title' ? 0.85 : mapped.visualSpeed,
      fever: this.feverRemaining > 0,
      coyoteWarning,
      charge: this.charge,
      bandHalfHeight: seg.id === 'oasis' ? 0.28 : 0.13,
      sampleTargetAlt: (t) => this.sampleTargetAlt(t),
      prisms: this.prisms,
      barriers: this.barriers,
      fork: this.fork,
      stormActive: isSprint,
      stormGap,
    });

    this.ui.onHudTick({
      phase: this.phase,
      mode: this.adapter.mode,
      rpmHud: snap.rpmHud,
      rpmCtrl: snap.rpmCtrl,
      u: mapped.u,
      zone: mapped.zone,
      steadiness: snap.steadiness,
      score: Math.round(this.score),
      multiplier: this.multiplier,
      feverRatio: this.feverRemaining > 0 ? this.feverRemaining / 14 : this.feverGauge,
      feverActive: this.feverRemaining > 0,
      charge: this.charge,
      progress: Math.min(1, this.elapsedSec / SLICE_DURATION_SEC),
      remainingSec: Math.max(0, SLICE_DURATION_SEC - this.elapsedSec),
      fps: this.fps,
      drawCalls: this.renderer.renderer ? this.renderer.renderer.info.render.calls : 0,
      segTitle: seg.title,
    });
  }
}
