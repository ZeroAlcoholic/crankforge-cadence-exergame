/**
 * The horizon: two rings of ridges (or a skyline) that stay centred on the camera, so the
 * ground no longer ends against the photographed sky. One mesh, one draw call, no fog and no
 * light: the haze of distance is in its colours.
 */
import * as THREE from 'three';
import { seededRandom } from './stage-props.js';

const LOOKS = {
  alpine: { near: 0x6f9a8e, far: 0x9dbfd2, height: [46, 88], base: 0xb9d5e4, snowLine: 0.62, cap: 0xf3f8fc },
  canyon: { near: 0xb8694a, far: 0xd39a78, height: [34, 60], base: 0xe3b48f, mesa: true },
  glacier: { near: 0x8fb0cc, far: 0xb4cde2, height: [62, 112], base: 0xc4d9ea, snowLine: 0.45, cap: 0xe4f0ff },
  neon_city: { near: 0x0d1430, far: 0x1b2450, height: [36, 74], base: 0x2a2a5c, skyline: true },
};
const STEPS = 120;

export function buildFarRidges(style, seed = 77) {
  const look = LOOKS[style];
  if (!look) throw new Error(`far-ridges: no horizon for style "${style}"`);
  const rand = seededRandom(seed + style.length * 101);
  const pos = [];
  const col = [];
  const at = (i, r, y) => { const a = (i / STEPS) * 2 * Math.PI; return [Math.cos(a) * r, y, Math.sin(a) * r]; };
  for (const [r, colour, top] of [[520, look.far, look.height[1]], [470, look.near, look.height[0]]]) {
    const phase = Array.from({ length: 5 }, () => rand() * 6.28);
    const h = Array.from({ length: STEPS + 1 }, (_, i) => {
      const a = ((i % STEPS) / STEPS) * 2 * Math.PI;
      const wave = 0.5 + 0.22 * Math.sin(a * 5 + phase[0]) + 0.16 * Math.sin(a * 11 + phase[1]) + 0.12 * Math.sin(a * 23 + phase[2]);
      if (look.mesa) return top * (wave > 0.52 ? 0.85 : wave > 0.36 ? 0.5 : 0.24);
      return top * Math.max(0.16, wave + (rand() - 0.5) * (look.skyline ? 0.7 : 0.14));
    });
    h[STEPS] = h[0];
    const body = new THREE.Color(colour);
    const base = new THREE.Color(look.base);
    const cap = look.cap ? new THREE.Color(look.cap) : body;
    const push = (p, c) => { pos.push(...p); col.push(c.r, c.g, c.b); };
    const quad = (i, y0, y1, h0, h1, c0, c1) => {
      const [a, b, c, d] = [at(i, r, y0), at(i + 1, r, y1), at(i + 1, r, h1), at(i, r, h0)];
      for (const [p, k] of [[a, c0], [b, c0], [c, c1], [a, c0], [c, c1], [d, c1]]) push(p, k);
    };
    for (let i = 0; i < STEPS; i++) {
      const h0 = h[i];
      const h1 = look.skyline ? h[i] : h[i + 1];
      quad(i, -70, -70, 0, 0, base, base);
      const snowAt = look.snowLine ? top * look.snowLine : Infinity;
      quad(i, 0, 0, Math.min(h0, snowAt), Math.min(h1, snowAt), base, body);
      if (h0 > snowAt || h1 > snowAt) quad(i, Math.min(h0, snowAt), Math.min(h1, snowAt), h0, h1, body.clone().lerp(cap, 0.5), cap);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  const mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, fog: false, side: THREE.DoubleSide }));
  mesh.frustumCulled = false; // it surrounds the camera
  mesh.userData.stageOwned = true;
  return mesh;
}
