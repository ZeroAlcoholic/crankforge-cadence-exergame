/**
 * Recorded background music and sound clips on top of the synth engine.
 *
 * The music runs through the engine's master filter, so it keeps answering the legs: the
 * filter closes when the rider eases off and opens when they hold the target cadence, and
 * the music fades out on auto-pause and back in when pedalling starts again. The final
 * stretch crossfades to the faster version of the stage's tune.
 *
 * Tracks stream through <audio> elements instead of decoded buffers: decoded, the tracks of
 * one stage and the menu take about 140 MB, which gets a phone tab killed next to the 3D
 * scene; streamed they take a few MB each.
 *
 * A track or clip that fails to load is reported once (console and onWarning) and nothing
 * plays in its place: while no recorded track is active the synth band plays, so the ride
 * is never silent and never stuck on the wrong tune.
 */
import * as ToneLib from 'tone';
import { musicUrl, sampleUrl, SAMPLES, trackBpm } from './music-tracks.js';

const FADE_SEC = 0.8;
const XFADE_SEC = 1.6;
const MUSIC_DB = 3;
const SAMPLE_DB = 1;
const DUCK_DB = -9;
/** A queued clip that would have to wait longer than this behind the others is dropped. */
const CLIP_MAX_WAIT_SEC = 6;
const CLIP_OVERLAP_SEC = 0.25;

/** Streams a track: an <audio> element routed into the Tone graph. */
function openStreamedTrack(Tone, url) {
  return new Promise((resolve, reject) => {
    const el = new Audio();
    el.preload = 'auto';
    el.loop = true;
    // Pitch follows speed: keeping the pitch needs a time-stretcher running on the phone.
    el.preservesPitch = false;
    const ok = () => { cleanup(); resolve(el); };
    const fail = () => { cleanup(); reject(new Error(`${url}: ${el.error?.message || 'media error'}`)); };
    const cleanup = () => { el.removeEventListener('canplay', ok); el.removeEventListener('error', fail); };
    el.addEventListener('canplay', ok);
    el.addEventListener('error', fail);
    el.src = url;
  }).then((el) => {
    const node = Tone.getContext().rawContext.createMediaElementSource(el);
    return {
      node,
      play: () => el.play(),
      pause: () => el.pause(),
      position: () => el.currentTime,
      setRate: (rate) => { el.playbackRate = rate; },
      close: () => { el.pause(); el.removeAttribute('src'); el.load(); node.disconnect(); },
    };
  });
}

export class MusicPlayer {
  /**
   * @param musicOut where music goes (through the effort filter)
   * @param sampleOut where clips go (clean, after the filter)
   * @param {{ onWarning?: Function, tone?: object, openTrack?: (url: string) => Promise<object> }} [opts]
   *   tone and openTrack are for tests
   */
  constructor(musicOut, sampleOut, { onWarning = () => {}, tone = ToneLib, openTrack } = {}) {
    this.Tone = tone;
    this.openTrack = openTrack || ((url) => openStreamedTrack(tone, url));
    this.onWarning = onWarning;
    this.bus = new tone.Volume(MUSIC_DB).connect(musicOut);
    this.duck = new tone.Gain(1).connect(this.bus);
    this.sampleBus = new tone.Volume(SAMPLE_DB).connect(sampleOut);
    this.pending = new Map(); // name -> Promise<track|null>, opened but not yet playing
    this.current = null; // { name, media, gain }
    this.wanted = null;
    this.playing = false;
    this._seq = 0;
    this.rate = 1;
    this.samples = new Map(); // name -> ToneAudioBuffer (null while loading)
    this._clipEnd = 0;
    this._warned = new Set();
  }

  _warn(what, err) {
    if (this._warned.has(what)) return;
    this._warned.add(what);
    console.error(`[audio] ${what} failed to load:`, err);
    this.onWarning(`🎵 ${what} 載入失敗，改用合成音樂（檢查網路後重新整理）`);
  }

  _open(name) {
    if (!this.pending.has(name)) {
      this.pending.set(name, this.openTrack(musicUrl(name)).then((media) => {
        const gain = new this.Tone.Gain(0).connect(this.duck);
        this.Tone.connect(media.node, gain);
        return { name, media, gain };
      }).catch((err) => {
        this._warn(`背景音樂 ${name}`, err);
        this.pending.delete(name); // a later select may try again
        return null;
      }));
    }
    return this.pending.get(name);
  }

  /** Start loading tracks before they are needed; tracks not named are released. */
  keepOnly(...names) {
    for (const [name, p] of this.pending) {
      if (names.includes(name)) continue;
      this.pending.delete(name);
      p.then((t) => t && this._close(t));
    }
    for (const n of names) if (n !== this.current?.name) this._open(n);
  }

  /** Make `name` the track; crossfades if music is playing. Fails to silence, never to the old tune. */
  async select(name) {
    if (this.wanted === name) return;
    this.wanted = name;
    const seq = ++this._seq;
    const track = await this._open(name);
    if (seq !== this._seq) return; // another track was asked for meanwhile; this one stays pending
    this.pending.delete(name);
    const old = this.current;
    if (!track) {
      this.current = null;
      if (old) this._retire(old, FADE_SEC);
      return;
    }
    this.current = track;
    track.media.setRate(this.rate);
    if (this.playing) this._fadeIn(track, old ? XFADE_SEC : FADE_SEC);
    if (old) this._retire(old, XFADE_SEC);
  }

  _fadeIn(track, sec) {
    track.media.play().catch((err) => this._warn(`背景音樂 ${track.name}`, err));
    track.gain.gain.rampTo(1, sec);
  }

  _retire(track, sec) {
    track.gain.gain.rampTo(0, sec);
    setTimeout(() => this._close(track), sec * 1000 + 100);
  }

  _close(track) {
    track.media.close();
    track.gain.dispose();
  }

  /** Music on (ride running). After a pause it carries on where it stopped. */
  resume() {
    if (this.playing) return;
    this.playing = true;
    // Only the track asked for comes back: an old one must not play while the new one loads.
    if (this.current && this.current.name === this.wanted) this._fadeIn(this.current, FADE_SEC);
  }

  /** Music off (pause, finish, title): fades out, then the stream pauses at its position. */
  pause() {
    if (!this.playing) return;
    this.playing = false;
    const c = this.current;
    if (!c) return;
    c.gain.gain.rampTo(0, FADE_SEC);
    setTimeout(() => {
      if (!this.playing && this.current === c) c.media.pause();
    }, FADE_SEC * 1000 + 50);
  }

  /** Speed of the music, 1 = as recorded. A new track takes it over. */
  setRate(rate) {
    if (rate === this.rate) return;
    this.rate = rate;
    this.current?.media.setRate(rate);
  }

  /** { positionSec, bpm, rate } of the track being heard, or null while there is none. */
  get beat() {
    if (!this.active) return null;
    return { positionSec: this.current.media.position(), bpm: trackBpm(this.current.name), rate: this.rate };
  }

  /** True while the recorded track asked for is playing (the synth band stays quiet then). */
  get active() {
    return this.playing && Boolean(this.current) && this.current.name === this.wanted;
  }

  /** Load every sound clip once; until a clip is ready its synth cue plays instead. */
  loadSamples() {
    for (const name of SAMPLES) {
      if (this.samples.has(name)) continue;
      this.samples.set(name, null);
      new this.Tone.ToneAudioBuffer().load(sampleUrl(name))
        .then((b) => this.samples.set(name, b))
        .catch((err) => this._warn(`音效 ${name}`, err));
    }
  }

  /**
   * Play a clip. In-ride clips play at once: they are short, and a late one would no longer
   * match what happened. Queued clips (the end-of-ride run: finish, record, medal) play one
   * after the other instead of on top of each other, which distorted; one that would wait
   * too long is dropped. True if the clip was handled (played, queued or dropped), false if
   * it is not loaded yet (the caller plays the synth cue).
   */
  playSample(name, { queue = false } = {}) {
    const buf = this.samples.get(name);
    if (!buf) {
      if (!SAMPLES.includes(name)) throw new Error(`audio: no sound clip "${name}"`);
      return false;
    }
    const T = this.Tone;
    const now = T.now();
    const at = queue ? Math.max(now, this._clipEnd - CLIP_OVERLAP_SEC) : now;
    if (at - now > CLIP_MAX_WAIT_SEC) return true;
    this._clipEnd = Math.max(this._clipEnd, at + buf.duration);
    const p = new T.Player(buf).connect(this.sampleBus);
    p.onstop = () => p.dispose();
    p.start(at);
    // Clips are the moments that matter: the music steps back while they play.
    this.duck.gain.cancelScheduledValues(at);
    this.duck.gain.rampTo(T.dbToGain(DUCK_DB), 0.05, at);
    this.duck.gain.rampTo(1, 0.6, at + Math.min(2.5, buf.duration));
    return true;
  }
}
