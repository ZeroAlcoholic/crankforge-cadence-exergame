import test from 'node:test';
import assert from 'node:assert/strict';

import { CrankSanitizer } from '../src/web/signal/sanitizer.js';
import { CrankforgeStore } from '../src/web/storage/store.js';
import { nextMilestone } from '../src/web/game/milestones.js';

test('Sanitizer restores held first packet revs/ticks when sustained acceleration is confirmed', () => {
  const s = new CrankSanitizer();
  // Init at 50 RPM (1 rev per 1229 ticks)
  s.ingest({ crankRevs: 10, crankTime1024: 1000, hostMs: 0 });
  const r1 = s.ingest({ crankRevs: 11, crankTime1024: 2229, hostMs: 1200 });
  assert.equal(r1.kind, 'valid');
  assert.equal(s.unwrappedRevs, 1);

  // Sudden sustained jump to ~140 RPM (2 revs in 878 ticks => ~140 RPM, jump > +65 & > 1.75x)
  const r2 = s.ingest({ crankRevs: 13, crankTime1024: 3107, hostMs: 2050 });
  assert.equal(r2.kind, 'spike_held');
  assert.equal(s.unwrappedRevs, 1);

  // Second consecutive packet at ~140 RPM confirms real acceleration -> restores held +2 AND adds +2!
  const r3 = s.ingest({ crankRevs: 15, crankTime1024: 3985, hostMs: 2900 });
  assert.equal(r3.kind, 'valid');
  assert.equal(s.unwrappedRevs, 5);
});

test('Store gracefully falls back without IndexedDB and computes Zeigarnik unlock milestones', async () => {
  const store = new CrankforgeStore();
  const p = await store.getProfile();
  assert.equal(p.rpmBase, 74);

  const m1 = nextMilestone(2.4);
  assert.equal(m1.targetKm, 5);
  assert.equal(m1.remainingKm, 2.6);
  assert.equal(m1.pct, 48);

  const mMax = nextMilestone(200);
  assert.equal(mMax.pct, 100);
  assert.equal(mMax.remainingKm, 0);
});
