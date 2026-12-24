import test from 'node:test';
import assert from 'node:assert/strict';
import { STAGES, buildStageCourse } from '../src/web/game/stages.js';
import { StageProps } from '../src/web/render/stage-props.js';
import { plantScenery } from '../src/web/render/stage-planting.js';
import { buildFarRidges } from '../src/web/render/far-ridges.js';
import { groundTone, edgeTone } from '../src/web/render/ground-tones.js';
import { recoveryIntervals } from '../src/web/game/course-plan.js';
import { createReachProfile, groundRowCount, ROAD_EDGE_M } from '../src/web/render/terrain-profile.js';

globalThis.document ??= { createElement: () => ({ getContext: () => ({ fillRect() {} }) }) };
const built = new StageProps();

function planted(stage) {
  const course = buildStageCourse(stage);
  const reach = createReachProfile(course, groundRowCount(course.totalLength));
  const spots = [];
  plantScenery({ style: stage.sceneryStyle, lengthM: course.totalLength, seed: 5, props: built.get(stage.sceneryStyle), reach, put: (prop, spot) => spots.push({ prop, ...spot }) });
  return { course, reach, spots };
}

for (const stage of STAGES) {
  test(`${stage.id}: scenery is one material, stays off every road, and is the same each time`, () => {
    const kinds = Object.values(built.get(stage.sceneryStyle)).flat();
    assert.equal(new Set(kinds.map((m) => m.material.uuid)).size, 1, 'one material, so patches merge into one draw call');
    const { reach, spots } = planted(stage);
    assert.ok(spots.length > 100);
    for (const { prop, s, out, scale } of spots) {
      prop.geometry.computeBoundingBox();
      const b = prop.geometry.boundingBox;
      // Nearest a turned prop can come to the road's centre line.
      const half = Math.max(b.max.x, -b.min.x) * scale;
      assert.ok(Math.abs(out) - half > ROAD_EDGE_M - 0.5, `${half.toFixed(1)} m wide at ${out.toFixed(1)} m`);
      assert.ok(Math.abs(out) <= reach(s, Math.sign(out)) + 6, 'on this row\'s own ground');
    }
    const again = planted(stage).spots;
    assert.deepEqual(again.map((x) => [x.s, x.out]), spots.map((x) => [x.s, x.out]));
  });

  test(`${stage.id}: finite shapes, a horizon, and green edge lines exactly on the rests`, () => {
    for (const m of [...Object.values(built.get(stage.sceneryStyle)).flat(), buildFarRidges(stage.sceneryStyle)]) {
      for (const a of Object.values(m.geometry.attributes)) assert.ok(a.array.every(Number.isFinite));
    }
    const [[a, b]] = recoveryIntervals(stage);
    assert.deepEqual(edgeTone(stage, (a + b) / 2), edgeTone(stage, a));
    assert.notDeepEqual(edgeTone(stage, a - 1), edgeTone(stage, a));
    const L = 5000;
    groundTone(stage.sceneryStyle, 0, L, 9, 1).forEach((v, i) => assert.ok(Math.abs(v - groundTone(stage.sceneryStyle, L, L, 9, 1)[i]) < 1e-9, 'meets at the start line'));
  });
}

test('a style nobody has drawn fails loudly', () => {
  assert.throws(() => built.get('nope'));
  assert.throws(() => buildFarRidges('nope'));
  assert.throws(() => groundTone('nope', 0, 1, 0, 0));
});
