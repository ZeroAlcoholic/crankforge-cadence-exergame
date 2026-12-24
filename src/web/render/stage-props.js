/**
 * Scenery built in code: conifers, broadleaf trees, boulders, layered mesas and lit towers.
 *
 * The downloaded low-poly models had two or three flat materials each, and every material is
 * another draw call per patch of ground. Everything here carries its colours per vertex (the
 * towers share one window texture), so a stage's scenery is a single material and the ground
 * can hold several times as many props for the same number of draw calls.
 *
 * Shapes are seeded: the same stage looks the same on every ride.
 */
import * as THREE from 'three';

export function seededRandom(seed) {
  let s = seed;
  return () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; };
}

/** Collects triangles with a colour and a normal per corner. */
class Shape {
  constructor() { this.pos = []; this.norm = []; this.col = []; this.uv = []; }

  tri(points, colours, normals = null, uvs = null) {
    const [a, b, c] = points;
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const len = Math.hypot(...n) || 1;
    for (let i = 0; i < 3; i++) {
      this.pos.push(...points[i]);
      this.norm.push(...(normals ? normals[i] : n.map((x) => x / len)));
      this.col.push(...colours[i]);
      this.uv.push(...(uvs ? uvs[i] : [0, 0]));
    }
  }

  quad(a, b, c, d, ca, cb, cc, cd, uv = null) {
    this.tri([a, b, c], [ca, cb, cc], null, uv && [uv[0], uv[1], uv[2]]);
    this.tri([a, c, d], [ca, cc, cd], null, uv && [uv[0], uv[2], uv[3]]);
  }

  geometry(withUv = false) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.norm, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    if (withUv) g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    return g;
  }
}

const rgb = (hex) => new THREE.Color(hex).toArray();
const mix = (a, b, t) => a.map((x, i) => x + (b[i] - x) * t);
const shade = (c, k) => c.map((x) => x * k);
const unit = (v) => { const l = Math.hypot(...v) || 1; return v.map((x) => x / l); };

function trunk(shape, height, radius, colour) {
  const n = 3;
  for (let i = 0; i < n; i++) {
    const at = (k, y, r) => [Math.cos((k / n) * 2 * Math.PI) * r, y, Math.sin((k / n) * 2 * Math.PI) * r];
    const dark = shade(colour, 0.6);
    shape.quad(at(i, 0, radius), at(i, height, radius * 0.7), at(i + 1, height, radius * 0.7), at(i + 1, 0, radius), dark, colour, colour, dark);
  }
}

/** Conifer: skirts of drooping branches, dark inside and light at the tips. About 8 m tall. */
export function pine(seed, { leaf, tip, bark, snow = 0 }) {
  const rand = seededRandom(seed);
  const s = new Shape();
  trunk(s, 1.6, 0.22, rgb(bark));
  const tiers = 4;
  const n = 8;
  const inner = shade(rgb(leaf), 0.45);
  const outer = mix(rgb(leaf), rgb(tip), 0.4 + rand() * 0.5);
  const white = rgb(0xeef6ff).map((x) => x * 1.25);
  for (let t = 0; t < tiers; t++) {
    const k = t / tiers;
    const base = 1.0 + k * 5.7;
    const top = base + 2.9 - k * 0.7;
    const r = 2.0 * (1 - k * 0.78);
    const turn = rand() * 6.28;
    const edge = Array.from({ length: n }, (_, i) => {
      const a = turn + (i / n) * 2 * Math.PI;
      const rr = r * (i % 2 ? 0.72 : 1) * (0.88 + rand() * 0.24);
      return [Math.cos(a) * rr, base - (i % 2 ? 0 : 0.35), Math.sin(a) * rr];
    });
    const apex = [0, top, 0];
    const cap = snow ? mix(outer, white, snow) : outer;
    for (let i = 0; i < n; i++) {
      const a = edge[i];
      const b = edge[(i + 1) % n];
      const na = unit([a[0], r * 0.75, a[2]]);
      const nb = unit([b[0], r * 0.75, b[2]]);
      s.tri([apex, b, a], [mix(inner, cap, snow ? 0.25 : 0.55), cap, cap], [[0, 1, 0], nb, na]);
    }
  }
  return s.geometry();
}

/** Lumpy ball of facets around a centre; used for crowns and boulders. */
function blob(s, centre, radius, squash, rough, rand, colourAt, soft, detail = 1) {
  const ico = new THREE.IcosahedronGeometry(1, detail);
  const p = ico.attributes.position;
  const bump = new Map();
  const point = (i) => {
    const v = [p.getX(i), p.getY(i), p.getZ(i)];
    const key = v.map((x) => x.toFixed(3)).join();
    if (!bump.has(key)) bump.set(key, 1 - rough / 2 + rand() * rough);
    const k = bump.get(key) * radius;
    return { at: [centre[0] + v[0] * k, centre[1] + v[1] * k * squash, centre[2] + v[2] * k], dir: v };
  };
  for (let i = 0; i < p.count; i += 3) {
    const q = [point(i), point(i + 1), point(i + 2)];
    s.tri(q.map((x) => x.at), q.map((x) => colourAt(x.dir)), soft ? q.map((x) => x.dir) : null);
  }
  ico.dispose();
}

/** Broadleaf tree: two overlapping crowns, lit from above. About 6 m tall. */
export function broadleaf(seed, { leaf, tip, bark }) {
  const rand = seededRandom(seed);
  const s = new Shape();
  trunk(s, 2.6, 0.24, rgb(bark));
  // Mostly seen from below, so the underside must still read as leaves.
  const low = shade(rgb(leaf), 0.85);
  const high = mix(rgb(leaf), rgb(tip), 0.4 + rand() * 0.6);
  const colourAt = (d) => mix(low, high, 0.5 + 0.5 * d[1]);
  blob(s, [0, 4.0, 0], 1.9, 0.9, 0.3, rand, colourAt, true);
  blob(s, [1.2, 3.3, 0.5 - rand()], 1.3, 0.85, 0.3, rand, colourAt, true, 0);
  return s.geometry();
}

/** Boulder about 2 m across; `top` is what lies on it (moss, dust, snow). */
export function boulder(seed, { stone, top }) {
  const rand = seededRandom(seed);
  const s = new Shape();
  const dark = shade(rgb(stone), 0.55);
  const body = rgb(stone);
  const cap = rgb(top);
  blob(s, [0, 0.35, 0], 1.15, 0.72, 0.45, rand, (d) => (d[1] > 0.45 ? cap : mix(dark, body, 0.5 + d[1] * 0.5)), false, 0);
  return s.geometry();
}

/** Mesa: stepped cliffs in bands of colour over a talus slope. Base radius about 1, height 1. */
export function mesa(seed, bands) {
  const rand = seededRandom(seed);
  const s = new Shape();
  const n = 9;
  const colours = bands.map(rgb);
  // Profile from the ground up: [height, radius]; near-vertical walls between narrow ledges.
  const profile = [[-0.12, 1.3], [0.12, 0.92], [0.38, 0.84], [0.43, 0.74], [0.7, 0.68], [0.75, 0.6], [1, 0.52]];
  const lobe = Array.from({ length: n }, () => 0.78 + rand() * 0.44);
  const ring = profile.map(([y, r], j) => Array.from({ length: n }, (_, i) => {
    const a = (i / n) * 2 * Math.PI;
    const rr = r * (lobe[i] * 0.75 + 0.25) * (0.96 + rand() * 0.08);
    return [Math.cos(a) * rr, y + (j > 1 ? (rand() - 0.5) * 0.02 : 0), Math.sin(a) * rr];
  }));
  for (let j = 0; j + 1 < ring.length; j++) {
    const c = colours[j % colours.length];
    for (let i = 0; i < n; i++) {
      const k = (i + 1) % n;
      const tone = shade(c, 0.86 + rand() * 0.22);
      s.quad(ring[j][i], ring[j + 1][i], ring[j + 1][k], ring[j][k], shade(tone, 0.8), tone, tone, shade(tone, 0.8));
    }
  }
  const topRing = ring[ring.length - 1];
  const topColour = colours[colours.length - 1];
  for (let i = 0; i < n; i++) s.tri([[0, 1.01, 0], topRing[(i + 1) % n], topRing[i]], [topColour, topColour, topColour]);
  return s.geometry();
}

/** Facades in the window texture, side by side. */
const FACADES = 4;

/** Tower of one or two boxes, w x h x d metres; `facade` picks the window pattern. */
export function tower(seed, { w, h, d, facade }) {
  const rand = seededRandom(seed);
  const s = new Shape();
  const box = (bw, y0, y1, bd) => {
    const x = bw / 2;
    const z = bd / 2;
    const c = [[-x, z], [x, z], [x, -z], [-x, -z]];
    const u0 = (facade + 0.01) / FACADES;
    const u1 = (facade + 0.99) / FACADES;
    const one = [1, 1, 1];
    for (let i = 0; i < 4; i++) {
      const [ax, az] = c[i];
      const [bx, bz] = c[(i + 1) % 4];
      const v0 = y0 / h;
      const v1 = y1 / h;
      s.quad([ax, y0, az], [bx, y0, bz], [bx, y1, bz], [ax, y1, az], one, one, one, one, [[u0, v0], [u1, v0], [u1, v1], [u0, v1]]);
    }
    // The roof takes a point of the wall between windows.
    const uv = Array(4).fill([u0, 0.001]);
    s.quad([-x, y1, z], [x, y1, z], [x, y1, -z], [-x, y1, -z], one, one, one, one, uv);
  };
  const step = 0.55 + rand() * 0.25;
  box(w, -1, h * step, d);
  box(w * 0.74, h * step, h, d * 0.74);
  return s.geometry(true);
}

/** Night windows: warm and cool rooms, dark ones between, and one neon edge per facade. */
function drawFacades() {
  const cell = 128;
  const canvas = document.createElement('canvas');
  canvas.width = cell * FACADES;
  canvas.height = 512;
  const c = canvas.getContext('2d');
  c.fillStyle = '#05070f';
  c.fillRect(0, 0, canvas.width, canvas.height);
  const rand = seededRandom(4242);
  const rooms = ['#ffd9a0', '#ffc070', '#bfe3ff', '#8fb8e8'];
  const neon = ['#ff3d9a', '#22d3ee', '#a855f7', '#fbbf24'];
  for (let f = 0; f < FACADES; f++) {
    const cols = [8, 6, 10, 5][f];
    const rows = [32, 24, 36, 20][f];
    const cw = (cell - 16) / cols;
    const rh = canvas.height / rows;
    for (let y = 0; y < rows; y++) {
      const litFloor = rand() < 0.12;
      for (let x = 0; x < cols; x++) {
        const lit = litFloor || rand() < 0.34;
        c.globalAlpha = lit ? 0.45 + rand() * 0.4 : 0.1;
        c.fillStyle = lit ? rooms[Math.floor(rand() * rooms.length)] : '#4a6a9a';
        c.fillRect(f * cell + 8 + x * cw + cw * 0.18, y * rh + rh * 0.25, cw * 0.64, rh * 0.5);
      }
    }
    c.globalAlpha = 1;
    c.fillStyle = neon[f];
    c.fillRect(f * cell + 2, 0, 2, canvas.height);
    c.fillRect((f + 1) * cell - 4, 0, 2, canvas.height);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

const variants = (n, make) => Array.from({ length: n }, (_, i) => make(i));

/** What each scenery style is made of. */
const RECIPES = {
  alpine: () => ({
    tree: [
      ...variants(4, (i) => pine(11 + i * 7, { leaf: 0x2f6b34, tip: 0x7fae4a, bark: 0x5a4030 })),
      ...variants(2, (i) => broadleaf(71 + i * 5, { leaf: 0x4b8a38, tip: 0xb4cf5a, bark: 0x6a4c36 })),
    ],
    rock: variants(3, (i) => boulder(31 + i * 3, { stone: 0x8d8f8c, top: 0x7c9a58 })),
  }),
  canyon: () => ({
    tree: variants(3, (i) => broadleaf(131 + i * 5, { leaf: 0x8a8a3c, tip: 0xd8b04c, bark: 0x5d4334 })),
    rock: variants(3, (i) => boulder(151 + i * 3, { stone: 0xb0552e, top: 0xd98a52 })),
    mesa: variants(4, (i) => mesa(171 + i * 9, [0xa8522c, 0xc9703c, 0x8f3f24, 0xd98d55, 0xb55a30, 0xe0a06a, 0x9c4728, 0xcf7c46])),
  }),
  glacier: () => ({
    tree: variants(5, (i) => pine(211 + i * 7, { leaf: 0x1f4a4a, tip: 0x3f7a72, bark: 0x4a3a34, snow: 0.35 + i * 0.11 })),
    rock: variants(3, (i) => boulder(231 + i * 3, { stone: 0x5f7387, top: 0xf2f8ff })),
  }),
  neon_city: () => ({
    tower: variants(8, (i) => {
      const r = seededRandom(311 + i * 13);
      return tower(331 + i * 7, { w: 11 + r() * 7, h: 24 + r() * 46, d: 11 + r() * 7, facade: i % FACADES });
    }),
  }),
};

/** Builds and keeps the props of a style; each kind is a list of meshes to pick from. */
export class StageProps {
  constructor() { this._styles = new Map(); }

  get(style) {
    if (!this._styles.has(style)) this._styles.set(style, this._build(style));
    return this._styles.get(style);
  }

  _build(style) {
    const recipe = RECIPES[style];
    if (!recipe) throw new Error(`stage-props: no scenery for style "${style}"`);
    const material = style === 'neon_city' ? this._towerMaterial() : new THREE.MeshLambertMaterial({ vertexColors: true });
    return Object.fromEntries(Object.entries(recipe()).map(([kind, geos]) => [kind, geos.map((g) => new THREE.Mesh(g, material))]));
  }

  _towerMaterial() {
    const windows = drawFacades();
    return new THREE.MeshStandardMaterial({ color: 0x1a2136, roughness: 0.6, metalness: 0.1, emissive: 0xffffff, emissiveMap: windows, emissiveIntensity: 0.85, vertexColors: true });
  }
}
