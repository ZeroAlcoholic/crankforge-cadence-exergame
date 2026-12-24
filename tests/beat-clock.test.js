import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { secToNextEighth, glideRate, targetRate, REST_RATE, PUSH_RATE } from '../src/web/audio/beat-clock.js';
import { STAGE_MUSIC, MENU_MUSIC, TRACK_BPM, trackBpm, musicUrl } from '../src/web/audio/music-tracks.js';
import { MusicPlayer } from '../src/web/audio/music-player.js';

const TRACKS = [MENU_MUSIC, ...Object.values(STAGE_MUSIC).flatMap((m) => [m.main, m.final])];

/** Length of an MP3 (MPEG-1 layer III) from its Xing/Info frame, without encoder delay and padding. */
function mp3Sec(file) {
  const b = readFileSync(file);
  let i = b.toString('latin1', 0, 3) === 'ID3' ? 10 + ((b[6] << 21) | (b[7] << 14) | (b[8] << 7) | b[9]) : 0;
  while (!(b[i] === 0xff && (b[i + 1] & 0xe0) === 0xe0)) i++;
  const sampleRate = [44100, 48000, 32000][(b[i + 2] >> 2) & 3];
  const tag = Math.max(b.indexOf('Xing', i, 'latin1'), b.indexOf('Info', i, 'latin1'));
  assert.ok(tag > 0 && tag < i + 200, `${file}: no length tag`);
  const frames = b.readUInt32BE(tag + 8);
  const lame = tag + 120 + 21;
  const delay = (b[lame] << 4) | (b[lame + 1] >> 4);
  const pad = ((b[lame + 1] & 15) << 8) | b[lame + 2];
  return (frames * 1152 - delay - pad) / sampleRate;
}

test('every track has a tempo, and its file is a whole number of beats long at that tempo', () => {
  for (const n of TRACKS) {
    const beats = (mp3Sec(`src/web/${musicUrl(n).replace('./', '')}`) * trackBpm(n)) / 60;
    assert.ok(Math.abs(beats - Math.round(beats)) < 0.05, `${n}: ${beats.toFixed(3)} beats at ${trackBpm(n)} BPM`);
  }
  assert.deepEqual(Object.keys(TRACK_BPM).sort(), [...TRACKS].sort());
  assert.throws(() => trackBpm('no_such_track'));
});

test('a crank note lands on an eighth of the track, wherever the track is and whatever its speed', () => {
  for (const n of TRACKS) {
    const eighth = 30 / trackBpm(n);
    for (const rate of [REST_RATE, 1, PUSH_RATE]) {
      for (let pos = 0; pos < 3; pos += 0.0371) {
        const wait = secToNextEighth(pos, trackBpm(n), rate);
        const landsAt = (pos + wait * rate) / eighth;
        assert.ok(Math.abs(landsAt - Math.round(landsAt)) < 1e-6, `${n} at ${pos}: ${landsAt}`);
        assert.ok(wait >= 0.02 && wait <= eighth / rate + 0.021);
      }
    }
  }
  assert.throws(() => secToNextEighth(1, 0));
});

test('the player reports the beat of the track being heard, and a new track takes over the speed', async () => {
  const node = () => ({ connect() { return this; }, dispose() {}, gain: { rampTo() {} } });
  const tone = { Volume: function () { return node(); }, Gain: function () { return node(); }, connect() {} };
  const media = {};
  const mp = new MusicPlayer({}, {}, {
    tone,
    openTrack: async (url) => (media[url] = { node: {}, play: async () => {}, pause() {}, close() {}, position: () => 12.5, setRate(r) { this.rate = r; } }),
  });
  assert.equal(mp.beat, null, 'nothing is playing');
  mp.resume();
  await mp.select('neon-main');
  assert.deepEqual(mp.beat, { positionSec: 12.5, bpm: 145, rate: 1 });
  mp.setRate(PUSH_RATE);
  await mp.select('neon-final');
  assert.equal(media[musicUrl('neon-final')].rate, PUSH_RATE);
  assert.equal(mp.beat.bpm, 160);
  mp.pause();
  assert.equal(mp.beat, null);
});

test('the music glides to its new speed and stops there', () => {
  let r = 1;
  const target = targetRate({ rest: true, push: true });
  assert.equal(target, REST_RATE, 'rest wins');
  for (let i = 0; i < 120; i++) {
    const next = glideRate(r, target, 1 / 60);
    assert.ok(Math.abs(next - r) < 0.01);
    r = next;
  }
  assert.equal(r, target);
});
