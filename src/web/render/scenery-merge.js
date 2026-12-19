/**
 * Merges a stage's static scenery into a few large meshes.
 *
 * Each tree, rock and street light was its own set of meshes, about a thousand per stage, and
 * the phone's CPU paid a draw call for every one of them each frame. Meshes that share a
 * material and shadow settings are merged per square of ground, so the far squares are still
 * skipped when out of view (one mesh for the whole track would always be drawn).
 *
 * Only call this on props nothing refers to afterwards: merged meshes cannot move or change.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export const MERGE_CELL_M = 120;

/** Bucket key, or null for a mesh that must stay as it is. */
export function mergeKey(mesh, worldPos) {
  if (!mesh.isMesh || mesh.isInstancedMesh || mesh.isSkinnedMesh) return null;
  if (Array.isArray(mesh.material) || !mesh.geometry) return null; // one material: geometry groups do not matter
  if (mesh.geometry.morphAttributes && Object.keys(mesh.geometry.morphAttributes).length) return null;
  const g = mesh.geometry;
  const attrs = Object.keys(g.attributes).sort().map((k) => `${k}${g.attributes[k].itemSize}`).join(',');
  const cx = Math.floor(worldPos.x / MERGE_CELL_M);
  const cz = Math.floor(worldPos.z / MERGE_CELL_M);
  return [mesh.material.uuid, mesh.castShadow, mesh.receiveShadow, mesh.renderOrder, attrs, g.index ? 'i' : 'n', cx, cz].join('|');
}

/** Merge the meshes under `root` (in place). Returns counts before and after. */
export function mergeStaticScenery(root) {
  root.updateMatrixWorld(true);
  const toLocal = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const buckets = new Map();
  const p = new THREE.Vector3();
  let before = 0;
  root.traverse((o) => {
    if (!o.isMesh) return;
    before += 1;
    const key = mergeKey(o, p.setFromMatrixPosition(o.matrixWorld));
    if (!key) return;
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push(o);
  });

  for (const meshes of buckets.values()) {
    if (meshes.length < 2) continue;
    const parts = meshes.map((m) => m.geometry.clone().applyMatrix4(new THREE.Matrix4().multiplyMatrices(toLocal, m.matrixWorld)));
    const merged = mergeGeometries(parts, false);
    for (const part of parts) part.dispose();
    if (!merged) {
      // Same attribute names and sizes are checked in the key, so this means a geometry
      // three.js cannot merge: those meshes stay separate, which only costs draw calls.
      console.warn(`[scenery-merge] ${meshes.length} meshes could not be merged; drawn separately`);
      continue;
    }
    const src = meshes[0];
    const mesh = new THREE.Mesh(merged, src.material);
    mesh.castShadow = src.castShadow;
    mesh.receiveShadow = src.receiveShadow;
    mesh.renderOrder = src.renderOrder;
    mesh.userData.stageOwned = true; // disposed with the stage
    root.add(mesh);
    for (const m of meshes) m.removeFromParent();
  }
  pruneEmpty(root);
  let after = 0;
  root.traverse((o) => { if (o.isMesh) after += 1; });
  return { before, after };
}

function pruneEmpty(node) {
  for (const child of [...node.children]) {
    pruneEmpty(child);
    if (!child.isMesh && !child.isLight && child.children.length === 0) child.removeFromParent();
  }
}
