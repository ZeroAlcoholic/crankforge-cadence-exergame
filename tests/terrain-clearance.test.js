import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';

import { STAGES, buildStageCourse } from '../src/web/game/stages.js';
import {
  createRoadReach, createReachProfile, groundRowCount, terrainRow, terrainHeightAt,
  TERRAIN_MAX_M, ROAD_EDGE_M, REACH_SLOPE, groundRowPoints, groundRowIndices,
} from '../src/web/render/terrain-profile.js';

/** Same ground mesh as road-renderer (shared row builders), one row every ~4 m of road. */
function groundMesh(course, cfg, { cut }) {
  const L = course.totalLength;
  const rows = groundRowCount(L);
  const reach = createReachProfile(course, rows);
  const pos = [], idx = [];
  for (let i = 0; i <= rows; i++) {
    const f = course.sampleAtDistance((i / rows) * L);
    const row = terrainRow(f.s, L, {
      isCity: cfg.sceneryStyle === 'neon_city',
      reachL: cut ? reach(f.s, -1) : TERRAIN_MAX_M,
      reachR: cut ? reach(f.s, 1) : TERRAIN_MAX_M,
    });
    for (const p of groundRowPoints(f, row)) pos.push(p.x, p.y, p.z);
    if (i < rows) idx.push(...groundRowIndices(i));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  return new THREE.Mesh(g, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
}

/** Metres of road (2 m steps, 3 lanes) with ground within 12 m straight above the surface. */
function coveredRoadMetres(course, mesh) {
  const ray = new THREE.Raycaster();
  ray.far = 12;
  const up = new THREE.Vector3(0, 1, 0);
  let covered = 0;
  for (let s = 0; s < course.totalLength; s += 2) {
    const f = course.sampleAtDistance(s);
    for (const lat of [-3, 0, 3]) {
      const o = f.pos.clone().addScaledVector(f.right, lat);
      o.y += 0.3;
      ray.set(o, up);
      if (ray.intersectObject(mesh).length) { covered += 2; break; }
    }
  }
  return covered;
}

for (const cfg of STAGES) {
  test(`${cfg.id}: no ground hangs over the road`, () => {
    const course = buildStageCourse(cfg);
    assert.equal(coveredRoadMetres(course, groundMesh(course, cfg, { cut: true })), 0);
  });
}

test('the clearance check catches ground over the road when rows are not cut back', () => {
  const cfg = STAGES.find((s) => s.id === 'alpine_valley');
  const course = buildStageCourse(cfg);
  assert.ok(coveredRoadMetres(course, groundMesh(course, cfg, { cut: false })) > 100);
});

function circleCourse(radius) {
  const L = 2 * Math.PI * radius;
  return {
    totalLength: L,
    sampleAtDistance(s) {
      const a = (((s % L) + L) % L) / radius;
      const pos = new THREE.Vector3(radius * Math.cos(a), 0, radius * Math.sin(a));
      const tangent = new THREE.Vector3(-Math.sin(a), 0, Math.cos(a));
      const right = new THREE.Vector3().crossVectors(tangent, new THREE.Vector3(0, 1, 0)).normalize();
      return { s, pos, tangent, right };
    },
  };
}

test('reach stops at the turn centre on the inside and keeps full width outside', () => {
  const course = circleCourse(40);
  const reach = createRoadReach(course);
  const f = course.sampleAtDistance(10);
  const inward = f.right.dot(f.pos) < 0 ? 1 : -1;
  assert.ok(Math.abs(reach(f, inward) - 40) < 1.5, `inside reach ${reach(f, inward)}`);
  assert.equal(reach(f, -inward), TERRAIN_MAX_M);
});

test('a wide loop keeps the full 105 m hills', () => {
  const course = circleCourse(1000);
  const reach = createRoadReach(course);
  const f = course.sampleAtDistance(0);
  assert.equal(Math.min(reach(f, -1), reach(f, 1)), TERRAIN_MAX_M);
});

test('ground rows meet at the start line and heights stay inside the row', () => {
  const L = 4264;
  assert.deepEqual(terrainRow(0, L).elev.map((v) => v.toFixed(6)), terrainRow(L, L).elev.map((v) => v.toFixed(6)));
  const row = terrainRow(100, L, { reachL: 30 });
  assert.equal(terrainHeightAt(row, -31), null);
  assert.ok(Math.abs(terrainHeightAt(row, ROAD_EDGE_M) - -0.14) < 1e-9);
  assert.ok(row.offsets.every((o, k) => k === 0 || o > row.offsets[k - 1]));
});

test('smoothed reach never changes faster than REACH_SLOPE and never exceeds the raw reach', () => {
  const cfg = STAGES.find((s) => s.id === 'alpine_valley');
  const course = buildStageCourse(cfg);
  const L = course.totalLength;
  const rows = groundRowCount(L);
  const smooth = createReachProfile(course, rows);
  const raw = createRoadReach(course);
  const ds = L / rows;
  let rawJump = 0;
  for (let i = 0; i < rows; i++) {
    const f = course.sampleAtDistance(i * ds);
    const g = course.sampleAtDistance(((i + 1) % rows) * ds);
    for (const side of [-1, 1]) {
      assert.ok(smooth(i * ds, side) <= raw(f, side) + 1e-6);
      assert.ok(Math.abs(smooth(((i + 1) % rows) * ds, side) - smooth(i * ds, side)) <= REACH_SLOPE * ds + 1e-6);
      rawJump = Math.max(rawJump, Math.abs(raw(g, side) - raw(f, side)));
    }
  }
  // The raw reach does jump (that is what made the sky sliver), so the slope check has teeth.
  assert.ok(rawJump > REACH_SLOPE * ds * 3, `raw max jump ${rawJump}`);
});
