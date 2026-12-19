import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { mergeStaticScenery, MERGE_CELL_M } from '../src/web/render/scenery-merge.js';

function prop(geo, mat, x, z, { shadow = false } = {}) {
  const g = new THREE.Group();
  const m = new THREE.Mesh(geo, mat);
  m.castShadow = shadow;
  g.add(m);
  g.position.set(x, 0, z);
  g.rotation.y = 0.7;
  g.scale.setScalar(2);
  return g;
}

test('same material, same ground square: one mesh, in the same place', () => {
  const root = new THREE.Group();
  const geo = new THREE.BoxGeometry(1, 1, 1);
  const mat = new THREE.MeshStandardMaterial();
  for (let i = 0; i < 10; i++) root.add(prop(geo, mat, i * 5, 3));
  const before = new THREE.Box3().setFromObject(root);
  const r = mergeStaticScenery(root);
  assert.deepEqual(r, { before: 10, after: 1 });
  const after = new THREE.Box3().setFromObject(root);
  for (const k of ['x', 'y', 'z']) {
    assert.ok(Math.abs(after.min[k] - before.min[k]) < 1e-5 && Math.abs(after.max[k] - before.max[k]) < 1e-5, `bounds ${k}`);
  }
  assert.equal(root.children.length, 1, 'empty prop groups are removed');
  assert.equal(root.children[0].userData.stageOwned, true, 'merged geometry is freed with the stage');
});

test('different material, shadow setting or ground square stay apart', () => {
  const root = new THREE.Group();
  const geo = new THREE.BoxGeometry(1, 1, 1);
  const a = new THREE.MeshStandardMaterial();
  const b = new THREE.MeshStandardMaterial();
  root.add(prop(geo, a, 0, 0), prop(geo, a, 5, 0));                          // merge
  root.add(prop(geo, b, 0, 5), prop(geo, b, 5, 5));                          // merge, other material
  root.add(prop(geo, a, 10, 0, { shadow: true }), prop(geo, a, 12, 0, { shadow: true })); // merge, casts shadow
  root.add(prop(geo, a, MERGE_CELL_M * 3, 0));                               // alone, far square
  assert.deepEqual(mergeStaticScenery(root), { before: 7, after: 4 });
  const shadow = root.children.filter((c) => c.isMesh && c.castShadow);
  assert.equal(shadow.length, 1);
});

test('meshes that cannot be merged are left as they are', () => {
  const root = new THREE.Group();
  const geo = new THREE.BoxGeometry(1, 1, 1);
  const mats = [new THREE.MeshBasicMaterial(), new THREE.MeshBasicMaterial()];
  const multi = new THREE.Mesh(geo, mats);
  const inst = new THREE.InstancedMesh(geo, mats[0], 3);
  root.add(multi, inst);
  assert.deepEqual(mergeStaticScenery(root), { before: 2, after: 2 });
  assert.equal(multi.parent, root);
  assert.equal(inst.parent, root);
});
