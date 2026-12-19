import test from 'node:test';
import assert from 'node:assert/strict';
import { pursuerPose, PURSUER_VIEW_GAP_M } from '../src/web/render/pursuer-mesh.js';
import { chaseRumbleLevel } from '../src/web/game/ride-events-feedback.js';

// Camera offsets the chase camera uses (road-renderer): far, mid and pulled fully back.
const CAMS = [[6.1, 1.6], [8.9, 2.8], [11.6, 4.0]];

test('the pursuer never hides the car and never sits behind the camera', () => {
  for (const [back, height] of CAMS) {
    for (let gap = 0; gap <= 30; gap += 0.5) {
      const { behindM, topM } = pursuerPose(gap, back, height);
      assert.ok(behindM < back, `gap ${gap}: drawn ${behindM} m back, camera ${back} m back`);
      const sightY = 0.3 + (height - 0.3) * (behindM / back); // camera -> bottom of the car
      assert.ok(topM < sightY, `gap ${gap}: top ${topM.toFixed(2)} m over the sight line ${sightY.toFixed(2)} m`);
    }
  }
  // Counterexample: drawing it at the true gap puts it behind the camera at once.
  assert.ok(8 + 2.5 > CAMS[1][0], 'an 8 m gap at true distance is already behind the mid camera');
});

test('the pursuer rises as it closes in, is hidden when far, and the rumble follows the gap', () => {
  const [back, height] = CAMS[2];
  const tops = [15, 10, 5, 0].map((g) => pursuerPose(g, back, height).topM);
  for (let i = 1; i < tops.length; i++) assert.ok(tops[i] > tops[i - 1], `closer must be taller: ${tops}`);
  assert.equal(pursuerPose(PURSUER_VIEW_GAP_M, back, height).topM, 0);
  assert.throws(() => pursuerPose(NaN, back, height));

  assert.equal(chaseRumbleLevel(null), 0);
  assert.equal(chaseRumbleLevel({ state: 'warned', gapM: 0 }), 0, 'no rumble before the chase starts');
  assert.ok(chaseRumbleLevel({ state: 'active', gapM: 2 }) > chaseRumbleLevel({ state: 'active', gapM: 20 }));
  assert.equal(chaseRumbleLevel({ state: 'active', gapM: 40 }), 0);
});
