import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { STAGES, buildStageCourse } from '../src/web/game/stages.js';
import { buildTrackTable } from '../src/web/game/track-table.js';

test('the table matches the spline to within 2 cm and a degree on every stage', () => {
  for (const stage of STAGES) {
    const course = buildStageCourse(stage);
    const curve = new THREE.CatmullRomCurve3(stage.controlPoints.map(([x, y, z]) => new THREE.Vector3(x, y, z)), true, 'centripetal', 0.5);
    let worstP = 0;
    let worstT = 0;
    const p = new THREE.Vector3();
    const t = new THREE.Vector3();
    for (let s = 0.13; s < course.totalLength; s += 7.31) {
      const f = course.sampleAtDistance(s);
      curve.getPointAt(f.frac, p);
      curve.getTangentAt(f.frac, t).normalize();
      worstP = Math.max(worstP, f.pos.distanceTo(p));
      worstT = Math.max(worstT, f.tangent.angleTo(t));
    }
    assert.ok(worstP < 0.02, `${stage.id}: position off by ${worstP} m`);
    // Under a degree: the spline's own direction is a finite difference, not exact either.
    assert.ok(worstT < 0.015, `${stage.id}: direction off by ${worstT} rad`);
  }
});

test('a coarse table is caught by the same check (the check can fail)', () => {
  const stage = STAGES[0];
  const curve = new THREE.CatmullRomCurve3(stage.controlPoints.map(([x, y, z]) => new THREE.Vector3(x, y, z)), true, 'centripetal', 0.5);
  const len = curve.getLength();
  const coarse = buildTrackTable(curve, len, () => new THREE.Vector3(), 60);
  const p = new THREE.Vector3();
  const t = new THREE.Vector3();
  const q = new THREE.Vector3();
  let worst = 0;
  for (let s = 0.13; s < len; s += 7.31) {
    coarse(s, p, t);
    curve.getPointAt(s / len, q);
    worst = Math.max(worst, p.distanceTo(q));
  }
  assert.ok(worst > 0.01, `60 m rows should miss the curve, off by ${worst}`);
  assert.throws(() => buildTrackTable(curve, 0, () => new THREE.Vector3()));
});

test('the course wraps: the end and the start of the lap are the same place', () => {
  const course = buildStageCourse(STAGES[1]);
  const a = course.sampleAtDistance(course.totalLength - 1e-6).pos;
  const b = course.sampleAtDistance(0).pos;
  assert.ok(a.distanceTo(b) < 0.01);
});
