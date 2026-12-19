/**
 * Points and directions along the track, worked out once when the stage is built.
 *
 * Every frame asks for dozens of track positions (the car, rivals, ghost, camera, pickups).
 * Asking the spline each time ran an arc-length search and the spline maths and left garbage
 * behind for the phone to collect; reading two table rows and blending them does neither.
 * The table is fine enough (half a metre) that the blend stays within 2 cm of the curve.
 */
export const TRACK_TABLE_STEP_M = 0.5;

/**
 * @param {{getPointAt: Function, getTangentAt: Function}} curve arc-length parameterised spline
 * @param {number} totalLength metres
 */
export function buildTrackTable(curve, totalLength, makeVec, stepM = TRACK_TABLE_STEP_M) {
  if (!(totalLength > 0)) throw new Error(`track table: length must be > 0, got ${totalLength}`);
  const n = Math.max(8, Math.ceil(totalLength / stepM));
  const pos = new Float64Array((n + 1) * 3);
  const tan = new Float64Array((n + 1) * 3);
  const p = makeVec();
  const t = makeVec();
  for (let i = 0; i <= n; i++) {
    const u = i === n ? 0 : i / n; // the track is closed: the last row is the first
    curve.getPointAt(u, p);
    curve.getTangentAt(u, t);
    pos.set([p.x, p.y, p.z], i * 3);
    tan.set([t.x, t.y, t.z], i * 3);
  }

  /** Writes the point and unit direction at `wrapped` metres (0 <= wrapped < length) into outP / outT. */
  return function sampleTable(wrapped, outP, outT) {
    const x = (wrapped / totalLength) * n;
    const i = Math.min(n - 1, Math.floor(x));
    const f = x - i;
    const a = i * 3;
    const b = a + 3;
    outP.set(pos[a] + (pos[b] - pos[a]) * f, pos[a + 1] + (pos[b + 1] - pos[a + 1]) * f, pos[a + 2] + (pos[b + 2] - pos[a + 2]) * f);
    outT.set(tan[a] + (tan[b] - tan[a]) * f, tan[a + 1] + (tan[b + 1] - tan[a + 1]) * f, tan[a + 2] + (tan[b + 2] - tan[a + 2]) * f).normalize();
  };
}
