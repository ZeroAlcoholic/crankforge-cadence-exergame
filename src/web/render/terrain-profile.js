/**
 * Cross-section of the ground ribbon that follows the road, shared by the ground mesh and by
 * prop placement so trees and rocks sit on the drawn surface.
 *
 * Each row is extruded sideways from the road. On a closed loop a fixed sideways extent
 * reaches across other parts of the course (start/finish, hairpins) and its hills cover
 * that road, and on the inside of a turn tighter than the extent the row folds back over
 * its own road. Both are cut the same way: a row only reaches as far as the points that are
 * still nearer to its own road sample than to any other road sample (its Voronoi cell).
 */

export const ROAD_EDGE_M = 4.65; // ROAD_HALF_WIDTH + CURB_WIDTH
export const TERRAIN_MAX_M = 105;
const NEAR_OFFSETS = [22, 52, TERRAIN_MAX_M];

/**
 * Sine that completes a whole number of cycles over the loop, so the ground's first and
 * last rows meet. A wave written as sin(s * k) leaves a step (and a see-through crack)
 * at the start line whenever k * loopLength is not a multiple of 2π.
 */
function loopWave(s, loopLen, k, fn) {
  const cycles = Math.max(1, Math.round((k * loopLen) / (2 * Math.PI)));
  return fn((2 * Math.PI * cycles * s) / loopLen);
}

/** Hill heights (m above the road) at the 22/52/105 m columns on the left and right. */
function naturalElevations(s, L) {
  const w = (k, fn) => loopWave(s, L, k, fn);
  return {
    left: [w(0.05, Math.sin) * 2.6 + 0.8, w(0.032, Math.sin) * 8 + 5, w(0.022, Math.sin) * 18 + w(0.055, Math.cos) * 6 + 15],
    right: [w(0.048, Math.cos) * 2.6 + 0.8, w(0.03, Math.cos) * 8 + 5, w(0.02, Math.cos) * 18 + w(0.052, Math.sin) * 6 + 15],
  };
}

const CITY_ELEV = [-0.15, -0.2, -0.3];
const EDGE_ELEV_NATURAL = -0.14;
const EDGE_ELEV_CITY = -0.12;

/**
 * Sideways extent of one row on one side: the distance along the horizontal normal where
 * the first other road sample becomes nearer than the row's own road point.
 * For a sample q, a point O + t*n is nearer to q than to O once
 * t > |O-q|^2 / (2 * n.(q-O)); the reach is the smallest such t. On a turn of radius R the
 * row's own neighbours give t ≈ R, which is exactly where the row would fold over.
 */
export function createRoadReach(course, sampleStepM = 3) {
  const n = Math.max(64, Math.ceil(course.totalLength / sampleStepM));
  const xs = new Float64Array(n);
  const zs = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const p = course.sampleAtDistance((i / n) * course.totalLength).pos;
    xs[i] = p.x;
    zs[i] = p.z;
  }
  return function reach(f, side) {
    const nx = f.right.x * side;
    const nz = f.right.z * side;
    const len = Math.hypot(nx, nz) || 1;
    const ux = nx / len, uz = nz / len;
    let best = TERRAIN_MAX_M;
    for (let i = 0; i < n; i++) {
      const dx = xs[i] - f.pos.x;
      const dz = zs[i] - f.pos.z;
      const along = dx * ux + dz * uz;
      if (along <= 1e-6) continue;
      const t = (dx * dx + dz * dz) / (2 * along);
      if (t < best) best = t;
    }
    return best;
  };
}

/** Ground rows (and road strips) at fixed spacing, so a longer course keeps its detail. */
export function groundRowCount(loopLen) {
  return Math.max(500, Math.ceil(loopLen / 4));
}

/** Reach may grow by at most this many metres per metre of road. */
export const REACH_SLOPE = 1.0;

/**
 * Reach per ground row for both sides, limited so it changes by at most REACH_SLOPE per
 * metre of road. The raw reach can jump from 105 m to 20 m between two rows; the triangle
 * between those rows then runs as a long thin sliver across the sky. Limiting only lowers
 * reach, so the "no ground over another road" property is kept.
 * @returns {(s: number, side: -1|1) => number} reach at road distance s (interpolated)
 */
export function createReachProfile(course, rows) {
  const L = course.totalLength;
  const raw = createRoadReach(course);
  const ds = L / rows;
  const sides = { [-1]: new Float64Array(rows), [1]: new Float64Array(rows) };
  for (let i = 0; i < rows; i++) {
    const f = course.sampleAtDistance(i * ds);
    sides[-1][i] = raw(f, -1);
    sides[1][i] = raw(f, 1);
  }
  const step = REACH_SLOPE * ds;
  for (const r of Object.values(sides)) {
    // Closed loop: two laps each way let a low value spread across the start line too.
    for (let k = 1; k < 2 * rows; k++) {
      const i = k % rows, p = (k - 1) % rows;
      r[i] = Math.min(r[i], r[p] + step);
    }
    for (let k = 2 * rows - 2; k >= 0; k--) {
      const i = k % rows, n = (k + 1) % rows;
      r[i] = Math.min(r[i], r[n] + step);
    }
  }
  return (s, side) => {
    const r = sides[side];
    if (!r) throw new Error(`terrain reach: side must be -1 or 1, got ${side}`);
    const x = ((((s % L) + L) % L) / ds);
    const i = Math.floor(x) % rows;
    const t = x - Math.floor(x);
    return r[i] + (r[(i + 1) % rows] - r[i]) * t;
  };
}

/**
 * One ground row: 8 signed sideways offsets (left to right) and heights above the road.
 * `reachL`/`reachR` shrink a side (offsets and hill heights scale together, so the slopes
 * keep their shape). `abyss` drops the inner columns for a gap hazard.
 */
export function terrainRow(s, loopLen, { isCity = false, reachL = TERRAIN_MAX_M, reachR = TERRAIN_MAX_M, abyss = false } = {}) {
  const nat = isCity ? null : naturalElevations(s, loopLen);
  const sideCols = (reach, elevs) => {
    const ratio = Math.min(1, Math.max(0, reach) / TERRAIN_MAX_M);
    return NEAR_OFFSETS.map((o, j) => ({
      // Columns stay strictly outside the road edge and in order even for a tiny reach.
      off: Math.max(ROAD_EDGE_M + 0.3 * (j + 1), o * ratio),
      y: elevs[j] * (isCity ? 1 : ratio),
    }));
  };
  const L = sideCols(reachL, isCity ? CITY_ELEV : nat.left);
  const R = sideCols(reachR, isCity ? CITY_ELEV : nat.right);
  const edgeY = isCity ? EDGE_ELEV_CITY : EDGE_ELEV_NATURAL;
  const offsets = [-L[2].off, -L[1].off, -L[0].off, -ROAD_EDGE_M, ROAD_EDGE_M, R[0].off, R[1].off, R[2].off];
  const elev = [L[2].y, L[1].y, L[0].y, edgeY, edgeY, R[0].y, R[1].y, R[2].y];
  if (abyss) for (let k = 2; k <= 5; k++) elev[k] = -24.0;
  return { offsets, elev };
}

/**
 * Height above the road of the row's surface at a signed sideways offset, or null when the
 * offset lies outside the row (that ground belongs to another part of the course).
 */
export function terrainHeightAt(row, lateral) {
  const { offsets, elev } = row;
  if (lateral < offsets[0] || lateral > offsets[offsets.length - 1]) return null;
  for (let k = 0; k < offsets.length - 1; k++) {
    if (lateral <= offsets[k + 1]) {
      const t = (lateral - offsets[k]) / (offsets[k + 1] - offsets[k]);
      return elev[k] + (elev[k + 1] - elev[k]) * t;
    }
  }
  return elev[elev.length - 1];
}

/**
 * Depth of the wall hung under each outer edge. A row cut back to its Voronoi cell ends in
 * mid-air where the neighbouring part of the course is at another height; without the wall
 * the sky shows through the step as a thin floating sliver. The wall stands on the cell
 * boundary, so it is never over a road.
 */
export const SKIRT_DEPTH_M = 40;
export const GROUND_ROW_VERTS = 10;

/**
 * World positions of one ground row, left to right: left skirt foot, the 8 surface columns,
 * right skirt foot. `lateral` is the signed sideways offset, used as a texture coordinate;
 * on a skirt foot it continues past the edge by the wall's depth, so the texture runs down
 * the wall instead of smearing into vertical stripes.
 */
export function groundRowPoints(f, row) {
  const pts = row.offsets.map((o, k) => ({
    x: f.pos.x + f.right.x * o,
    y: f.pos.y + f.right.y * o + row.elev[k],
    z: f.pos.z + f.right.z * o,
    lateral: o,
  }));
  const foot = (p) => ({ ...p, y: p.y - SKIRT_DEPTH_M, lateral: p.lateral + Math.sign(p.lateral) * SKIRT_DEPTH_M });
  return [foot(pts[0]), ...pts, foot(pts[pts.length - 1])];
}

/** Triangle indices joining ground row i to row i + 1 (GROUND_ROW_VERTS vertices each). */
export function groundRowIndices(i) {
  const a = i * GROUND_ROW_VERTS, b = (i + 1) * GROUND_ROW_VERTS;
  const idx = [];
  for (let k = 0; k < GROUND_ROW_VERTS - 1; k++) idx.push(a + k, a + k + 1, b + k, a + k + 1, b + k + 1, b + k);
  return idx;
}
