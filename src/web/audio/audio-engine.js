/**
 * Adaptive Synthwave & Quantized Audio Engine powered by Tone.js (Roadmap v3.1 D13).
 *
 * Bug-hardened for commercial reliability:
 *  - Strict monotonic wall-clock scheduler (_safeTime) prevents Tone.js
 *    "Start time must be strictly greater than previous start time" exceptions
 *    when Fever/Victory magnet collects multiple prisms on the same 60Hz frame.
 *  - True wall-clock 1/8-note quantization using current BPM phase (fixes Transport-vs-AudioContext offset).
 */

import * as Tone from 'tone';
import { cueSteps } from './sfx-cues.js';
import { MusicPlayer } from './music-player.js';
import { secToNextEighth, targetRate, glideRate } from './beat-clock.js';
import { stageMusic, MENU_MUSIC } from './music-tracks.js';

const PENTATONIC = ['D4', 'F4', 'G4', 'A4', 'C5', 'D5', 'F5', 'A5'];
const BASS_SEQ = [
  'D2', 'D2', 'D2', 'F2', 'D2', 'D2', 'C2', 'D2',
  'Bb1', 'Bb1', 'Bb1', 'C2', 'G1', 'G1', 'A1', 'C2',
];
const ARP_SEQ = ['D4', 'A4', 'F5', 'A4', 'C5', 'G4', 'F4', 'A4'];

export class AudioEngine {
  constructor({ onBeat, onWarning } = {}) {
    this.onBeat = onBeat || (() => {});
    this.onWarning = onWarning || (() => {});
    this.music = null;
    this._track = null; // track asked for before init
    this.initialized = false;
    this.muted = false;
    this.running = false;

    this.targetBpm = 136;
    this.intensity = 0.3;
    this.feverActive = false;
    this.oasisActive = false;
    this._stepIdx = 0;
    this._pluckIdx = 0;

    // Monotonic timestamp guards per synth voice
    this._lastVoiceTime = {
      arp: 0,
      sfx: 0,
      pad: 0,
      kick: 0,
      whoosh: 0,
    };
    this._rumbleLevel = 0;
    this._lastPluckWall = 0;
    this._lastPrismWall = 0;
    this._lastStepAudioTime = 0;
  }

  /**
   * Guarantee strictly increasing AudioContext scheduling time per synth channel.
   */
  _safeTime(channel, desiredTime) {
    const now = Tone.now();
    const minNext = Math.max(now + 0.008, (this._lastVoiceTime[channel] || 0) + 0.015);
    const t = Math.max(minNext, desiredTime || minNext);
    this._lastVoiceTime[channel] = t;
    return t;
  }

  async init() {
    if (this.initialized) {
      if (Tone.getContext().state !== 'running') {
        await Tone.start();
      }
      return;
    }

    await Tone.start();
    Tone.getDestination().volume.value = -6;
    Tone.getDestination().mute = this.muted; // the button may have been used before the first sound

    // Last stage: a peak guard after the limiter, which alone let a fanfare over a music
    // crossfade overshoot to clipping. Unity below 0.7 (the mix is untouched), then a tanh
    // knee to full scale. A plain tanh curve raised and coloured the whole mix.
    this.softClip = new Tone.WaveShaper((x) => {
      const a = Math.abs(x);
      return a <= 0.7 ? x : Math.sign(x) * (0.7 + 0.3 * Math.tanh((a - 0.7) / 0.3));
    }, 4096).toDestination();
    this.softClip.oversample = '2x';
    this.limiter = new Tone.Limiter(-4).connect(this.softClip);
    // Feedback cues skip the effort filter: the music may go dull when the rider eases off,
    // a cue telling them what happened must not.
    this.cueBus = new Tone.Volume(8).connect(this.limiter);
    this.masterFilter = new Tone.Filter({
      type: 'lowpass',
      frequency: 4400,
      rolloff: -12,
    }).connect(this.limiter);

    this.reverb = new Tone.Reverb({ decay: 1.8, wet: 0.22 }).connect(this.masterFilter);
    this.delay = new Tone.FeedbackDelay({
      delayTime: '8n',
      feedback: 0.2,
      wet: 0.18,
    }).connect(this.reverb);

    // Stem 1: Punchy Kick
    this.kick = new Tone.MembraneSynth({
      pitchDecay: 0.045,
      octaves: 5,
      oscillator: { type: 'sine' },
      envelope: { attack: 0.002, decay: 0.24, sustain: 0.0, release: 0.12 },
      volume: -3,
    }).connect(this.limiter);

    // Stem 2: Driving Analog Bass
    this.bass = new Tone.MonoSynth({
      oscillator: { type: 'sawtooth' },
      filter: { Q: 2.2, type: 'lowpass', rolloff: -12 },
      envelope: { attack: 0.008, decay: 0.14, sustain: 0.25, release: 0.12 },
      filterEnvelope: {
        attack: 0.01,
        decay: 0.12,
        sustain: 0.2,
        release: 0.1,
        baseFrequency: 180,
        octaves: 2.6,
      },
      volume: -10,
    }).connect(this.masterFilter);

    // Stem 3: Crisp Hi-Hat
    this.hatFilter = new Tone.Filter({ type: 'highpass', frequency: 6500 }).connect(this.masterFilter);
    this.hat = new Tone.NoiseSynth({
      noise: { type: 'white' },
      envelope: { attack: 0.001, decay: 0.045, sustain: 0 },
      volume: -18,
    }).connect(this.hatFilter);

    // Stem 4: Fever Arpeggio
    this.arpSynth = new Tone.PolySynth(Tone.Synth, {
      maxPolyphony: 6,
      oscillator: { type: 'triangle' },
      envelope: { attack: 0.01, decay: 0.22, sustain: 0.1, release: 0.42 },
      volume: -11,
    }).connect(this.delay);

    // Dedicated SFX chime synth (isolated from Arp so prism magnet bursts never collide with music!)
    this.sfxSynth = new Tone.PolySynth(Tone.Synth, {
      maxPolyphony: 6,
      oscillator: { type: 'sine' },
      envelope: { attack: 0.005, decay: 0.16, sustain: 0.05, release: 0.35 },
      volume: -9,
    }).connect(this.cueBus);

    // Warm Pad Synth (Oasis / Sprint Telegraph)
    this.padSynth = new Tone.PolySynth(Tone.Synth, {
      maxPolyphony: 4,
      oscillator: { type: 'sine' },
      envelope: { attack: 0.25, decay: 0.5, sustain: 0.5, release: 1.2 },
      volume: -14,
    }).connect(this.cueBus);

    // SFX whoosh: its own noise voice, so cues never steal the music's hi-hat.
    this.whooshFilter = new Tone.Filter({ type: 'bandpass', frequency: 1800, Q: 0.8 }).connect(this.cueBus);
    this.whoosh = new Tone.NoiseSynth({
      noise: { type: 'pink' },
      envelope: { attack: 0.02, decay: 0.2, sustain: 0.1, release: 0.15 },
      volume: -12,
    }).connect(this.whooshFilter);

    // Chase rumble: a low noise bed whose level follows how close the pursuer is.
    this.rumbleGain = new Tone.Gain(0).connect(this.masterFilter);
    this.rumbleFilter = new Tone.Filter({ type: 'lowpass', frequency: 180 }).connect(this.rumbleGain);
    this.rumble = new Tone.Noise('brown').connect(this.rumbleFilter);

    // Recorded music goes through the effort filter; clips go straight to the limiter.
    this.music = new MusicPlayer(this.masterFilter, this.limiter, { onWarning: (m) => this.onWarning(m) });
    this.music.loadSamples();
    if (this._track) this.music.select(this._track);
    this.rumble.start();

    const transport = Tone.getTransport();
    transport.bpm.value = this.targetBpm;

    this.seqEventId = transport.scheduleRepeat((time) => {
      this._lastStepAudioTime = time;
      const step = this._stepIdx % 16;
      this._stepIdx++;

      // With a recorded track playing, the synth band would clash with its tempo: only the
      // beat callback and the rider's own crank plucks stay.
      const band = !this.music?.active;
      if (step % 2 === 0) {
        const beatIdx = step / 2;
        if (band && !this.oasisActive && this.intensity > 0.08) {
          this.kick.triggerAttackRelease('C1', '8n', Math.max(time, this._lastVoiceTime.kick + 0.01));
          this._lastVoiceTime.kick = Math.max(time, this._lastVoiceTime.kick + 0.01);
        }
        Tone.getDraw().schedule(() => {
          this.onBeat(beatIdx);
        }, time);
      }

      if (band && !this.oasisActive && step % 2 === 1 && this.intensity > 0.35) {
        this.hat.triggerAttackRelease('32n', time, 0.35 + this.intensity * 0.5);
      }

      if (band && !this.oasisActive && this.intensity > 0.18) {
        const note = BASS_SEQ[step];
        const vel = step % 2 === 0 ? 0.85 : 0.55;
        this.bass.triggerAttackRelease(note, '16n', time, vel);
      }

      if (band && this.feverActive && !this.oasisActive) {
        const arpNote = ARP_SEQ[step % ARP_SEQ.length];
        this.arpSynth.triggerAttackRelease(arpNote, '16n', time, 0.5);
      }
    }, '8n');

    this.initialized = true;
  }

  start() {
    if (!this.initialized || this.running) return;
    this._stepIdx = 0;
    this._lastStepAudioTime = Tone.now();
    Tone.getTransport().start('+0.05');
    this.running = true;
    this.music?.resume();
  }

  stop() {
    if (!this.initialized) return;
    // Pause, finish and title all stop here: a chase rumble must not outlive the ride.
    this._rumbleLevel = 0;
    this.rumbleGain.gain.rampTo(0, 0.2);
    this.music?.pause();
    if (!this.running) return;
    Tone.getTransport().stop();
    this.running = false;
  }

  setMuted(muted) {
    this.muted = muted;
    if (this.initialized) {
      Tone.getDestination().mute = muted;
    }
  }

  /** @returns {boolean} whether the game is silent now */
  toggleMute() {
    this.setMuted(!this.muted);
    return this.muted;
  }

  updateState({ bpm, intensity, steadiness, fever, oasis, push = false, dt = 0 }) {
    if (!this.initialized) return;
    this.music.setRate(glideRate(this.music.rate, targetRate({ rest: oasis, push }), dt));
    const clampedBpm = Math.max(96, Math.min(164, bpm));
    if (Math.abs(clampedBpm - this.targetBpm) > 0.5) {
      this.targetBpm = clampedBpm;
      Tone.getTransport().bpm.rampTo(clampedBpm, 0.8);
    }
    this.intensity = intensity;
    this.feverActive = fever;
    this.oasisActive = oasis;

    const targetFreq = oasis
      ? 1400
      : 1200 + Math.min(1, intensity * 0.65 + steadiness * 0.45) * 6800;
    this.masterFilter.frequency.rampTo(targetFreq, 0.25);
  }

  /**
   * A crank stroke as a note on the next eighth of what is being heard: the recorded track, or
   * the synth band while there is none.
   */
  triggerCrankPulse(u = 1.0) {
    if (!this.initialized || !this.running || this.muted) return;
    const now = Tone.now();
    if (now - this._lastPluckWall < 0.24) return;
    this._lastPluckWall = now;

    const beat = this.music?.beat ?? {
      positionSec: Math.max(0, now - this._lastStepAudioTime), bpm: Math.max(60, this.targetBpm), rate: 1,
    };
    const quantizedWallTime = now + secToNextEighth(beat.positionSec, beat.bpm, beat.rate);

    const baseIdx = Math.min(
      PENTATONIC.length - 1,
      Math.max(0, Math.floor(u * 4) + (this._pluckIdx % 3))
    );
    this._pluckIdx++;
    const t = this._safeTime('sfx', quantizedWallTime);
    // The music's pitch moves with its speed; the note moves along so it stays in tune with it.
    const freq = Tone.Frequency(PENTATONIC[baseIdx]).toFrequency() * beat.rate;
    this.sfxSynth.triggerAttackRelease(freq, '16n', t, 0.28);
  }

  playPrismCollect(comboTier = 1, isGold = false) {
    if (!this.initialized || this.muted) return;
    const now = Tone.now();
    // Throttle magnet multi-collects on the same frame (45ms min spacing)
    if (now - this._lastPrismWall < 0.045) return;
    this._lastPrismWall = now;

    const idx = Math.min(PENTATONIC.length - 1, Math.max(0, comboTier + (isGold ? 3 : 1)));
    const t = this._safeTime('sfx', now + 0.008);
    this.sfxSynth.triggerAttackRelease(PENTATONIC[idx], '16n', t, isGold ? 0.6 : 0.45);
  }

  /** Play a named cue from sfx-cues.js. An unknown name throws: a typo must not go silent. */
  /** Music for a stage (main loop); its final-lap version starts loading too. */
  setStageMusic(stageId) {
    this.music?.setRate(1);
    const m = stageMusic(stageId);
    this._selectTrack(m.main);
    // Only this stage's tracks and the menu stay open; others are released.
    this.music?.keepOnly(m.main, m.final, MENU_MUSIC);
  }

  /** Last lap: crossfade to the faster version of the stage's tune. */
  setFinalLapMusic(stageId) {
    this._selectTrack(stageMusic(stageId).final);
  }

  /**
   * Standby: silence everything and suspend the audio context, so the audio thread stops
   * processing (reverb and filters keep running on silence otherwise).
   */
  sleep() {
    if (!this.initialized) return;
    this.stop();
    Tone.getContext().rawContext.suspend().catch((err) => console.warn('[audio] suspend failed:', err));
  }

  wake() {
    if (!this.initialized) return;
    Tone.getContext().rawContext.resume().catch((err) => {
      console.error('[audio] resume after standby failed:', err);
      this.onWarning('🔇 待機後聲音沒有恢復，點一下螢幕再試');
    });
  }

  /** Title and summary screens. */
  playMenuMusic() {
    this.music?.setRate(1);
    this._selectTrack(MENU_MUSIC);
    // The effort filter is only driven during a ride; it may be shut from a stop.
    this.masterFilter?.frequency.rampTo(4400, 0.5);
    this.music?.resume();
  }

  _selectTrack(name) {
    this._track = name;
    this.music?.select(name);
  }

  /**
   * @param {string} name synth cue (sfx-cues.js)
   * @param {string} [sample] recorded clip to play instead, once it is loaded
   * @param {boolean} [queue] wait for the clip before it (end-of-ride run) instead of overlapping
   */
  playCue(name, sample, queue = false) {
    const steps = cueSteps(name);
    if (!this.initialized || this.muted) return;
    if (sample && this.music.playSample(sample, { queue })) return;
    const now = Tone.now() + 0.01;
    for (const st of steps) {
      const t = this._safeTime(st.v, now + st.t);
      if (st.v === 'sfx') this.sfxSynth.triggerAttackRelease(st.n, st.d, t, st.g);
      else if (st.v === 'kick') this.kick.triggerAttackRelease(st.n, st.d, t, st.g);
      else if (st.v === 'pad') this.padSynth.triggerAttackRelease(st.n, st.d, t, st.g);
      else if (st.v === 'whoosh') this.whoosh.triggerAttackRelease(st.d, t, st.g);
      else throw new Error(`sfx: cue "${name}" uses unknown voice "${st.v}"`);
    }
  }

  /** Chase rumble level 0..1 (0 = silent); ramps so it never clicks. */
  setChaseRumble(level) {
    if (!this.initialized) return;
    const target = this.muted ? 0 : Math.max(0, Math.min(1, level)) * 0.9;
    if (Math.abs(target - this._rumbleLevel) < 0.02) return;
    this._rumbleLevel = target;
    this.rumbleGain.gain.rampTo(target, 0.25);
  }

  playBarrierSmash() {
    if (!this.initialized || this.muted) return;
    const tKick = this._safeTime('kick', Tone.now() + 0.008);
    const tSfx = this._safeTime('sfx', Tone.now() + 0.02);
    this.kick.triggerAttackRelease('G0', '4n', tKick, 1.0);
    this.sfxSynth.triggerAttackRelease(['D4', 'A4', 'D5', 'F5'], '8n', tSfx, 0.72);
  }

  playSprintWarning() {
    if (!this.initialized || this.muted) return;
    const t = this._safeTime('pad', Tone.now() + 0.01);
    this.padSynth.triggerAttackRelease(['D3', 'A3', 'E4'], '2n', t, 0.7);
  }

  playOasisEnter() {
    if (!this.initialized || this.muted) return;
    const t = this._safeTime('pad', Tone.now() + 0.01);
    this.padSynth.triggerAttackRelease(['F3', 'A3', 'C4', 'E4'], '1n', t, 0.55);
  }

  playFeverTrigger() {
    if (!this.initialized || this.muted) return;
    const base = Tone.now() + 0.01;
    ['D4', 'F4', 'A4', 'D5', 'F5'].forEach((n, i) => {
      const t = this._safeTime('sfx', base + i * 0.055);
      this.sfxSynth.triggerAttackRelease(n, '16n', t, 0.65);
    });
  }
}
