import test from 'node:test';
import assert from 'node:assert/strict';
import { MusicPlayer } from '../src/web/audio/music-player.js';

/** Minimal Tone stand-in: nodes record gain targets, time is a counter. */
function fakeTone() {
  const T = { t: 0, players: [] };
  const param = (v) => ({ value: v, rampTo(x) { this.value = x; }, cancelScheduledValues() {} });
  class Node { connect() { return this; } dispose() { this.disposed = true; } }
  T.Volume = class extends Node {};
  T.Gain = class extends Node { constructor(v) { super(); this.gain = param(v); } };
  T.Player = class extends Node { constructor(b) { super(); this.buf = b; T.players.push(this); } start(at) { this.at = at; } };
  T.ToneAudioBuffer = class { load() { return Promise.resolve({ duration: 2 }); } };
  T.now = () => T.t;
  T.dbToGain = (db) => 10 ** (db / 20);
  T.connect = () => {};
  return T;
}

/** Tracks open when the test says so; each records play/pause/close. */
function fakeTracks() {
  const opened = new Map(); // url -> { resolve, reject, media }
  const openTrack = (url) => new Promise((resolve, reject) => {
    const media = { node: {}, plays: 0, pauses: 0, closed: false, play() { this.plays++; return Promise.resolve(); }, pause() { this.pauses++; }, close() { this.closed = true; }, pos: 0, rate: 1, position() { return this.pos; }, setRate(r) { this.rate = r; } };
    opened.set(url, { resolve: () => resolve(media), reject: () => reject(new Error('404')), media });
  });
  const url = (n) => `./assets/audio/music/${n}.mp3`;
  return { openTrack, opened, ok: (n) => opened.get(url(n)).resolve(), fail: (n) => opened.get(url(n)).reject(), media: (n) => opened.get(url(n))?.media };
}

const tick = () => new Promise((r) => setTimeout(r, 0));

function make() {
  const tone = fakeTone();
  const tracks = fakeTracks();
  const warnings = [];
  const mp = new MusicPlayer({}, {}, { tone, openTrack: tracks.openTrack, onWarning: (m) => warnings.push(m) });
  return { mp, tone, tracks, warnings };
}

test('a stage track that fails to load leaves silence, not the old tune; the synth band takes over', async () => {
  const { mp, tracks, warnings } = make();
  const origError = console.error; console.error = () => {};
  try {
    mp.resume();
    mp.select('menu'); tracks.ok('menu'); await tick(); await tick();
    assert.equal(mp.active, true);
    mp.select('alpine-main'); tracks.fail('alpine-main'); await tick(); await tick();
    assert.equal(mp.current, null, 'menu must not keep playing in the stage');
    assert.equal(mp.active, false, 'band plays');
    assert.equal(warnings.length, 1);
  } finally { console.error = origError; }
});

test('while a new track loads, resume does not bring the old one back', async () => {
  const { mp, tracks } = make();
  mp.resume();
  mp.select('alpine-main'); tracks.ok('alpine-main'); await tick(); await tick();
  mp.pause();
  mp.select('menu'); // loading
  const plays = tracks.media('alpine-main').plays;
  mp.resume();
  assert.equal(tracks.media('alpine-main').plays, plays, 'old stage track stayed silent');
  assert.equal(mp.active, false);
  tracks.ok('menu'); await tick(); await tick();
  assert.equal(mp.current.name, 'menu');
  assert.equal(mp.active, true);
});

test('A, B, A before loads finish: one player for A, B is not played', async () => {
  const { mp, tracks } = make();
  mp.resume();
  mp.select('a'); mp.select('b'); mp.select('a');
  tracks.ok('b'); tracks.ok('a'); await tick(); await tick();
  assert.equal(mp.current.name, 'a');
  assert.equal(tracks.media('a').plays, 1);
  assert.equal(tracks.media('b').plays, 0);
});

test('pause fades out and pauses the stream; keepOnly releases other tracks', async () => {
  const { mp, tracks } = make();
  mp.resume();
  mp.select('a'); tracks.ok('a'); await tick(); await tick();
  mp.pause();
  assert.equal(mp.current.gain.gain.value, 0);
  await new Promise((r) => setTimeout(r, 900));
  assert.equal(tracks.media('a').pauses, 1);
  mp.keepOnly('a', 'x');
  tracks.ok('x'); await tick(); await tick();
  mp.keepOnly('a');
  await tick(); await tick();
  assert.equal(tracks.media('x').closed, true, 'a track no longer needed is released');
  assert.equal(tracks.media('a').closed, false);
});

test('end-of-ride clips queue one after another; in-ride clips play at once; a long wait is dropped', async () => {
  const { mp, tone } = make();
  mp.loadSamples(); await tick(); await tick();
  assert.equal(mp.playSample('finish', { queue: true }), true);
  assert.equal(mp.playSample('record', { queue: true }), true);
  assert.equal(tone.players[1].at, 2 - 0.25, 'record waits for finish (2 s clip)');
  assert.equal(mp.playSample('nitro'), true);
  assert.equal(tone.players[2].at, 0, 'an in-ride clip is not delayed');
  for (let i = 0; i < 4; i++) mp.playSample('medal', { queue: true });
  const at = tone.players.map((p) => p.at);
  assert.ok(Math.max(...at) <= 6, `nothing waits more than 6 s: ${at}`);
  assert.ok(tone.players.length < 7, 'clips that would wait too long are dropped');
  assert.throws(() => new MusicPlayer({}, {}, { tone: fakeTone(), openTrack: () => new Promise(() => {}) }).playSample('no_such_clip'));
});
