/**
 * Which parts of the player's car model take part in the extra render passes.
 *
 * The car model is detailed down to seats, brake calipers and the steering wheel. Every part
 * drawn again in the shadow pass and in the ghost car is paid for on every frame, and on a
 * phone that work is battery. Only the parts that change the result stay in those passes:
 * the shadow's outline comes from the body and the tyres; a translucent ghost shows its
 * outer shape, never its cabin.
 */

/** Parts whose shadow on the road you can see (glass too, or the cabin shadow has holes). */
export function castsCarShadow(meshName) {
  return /^(body|glass|tire(_\d+)?)$/.test(meshName || '');
}

/** Parts the ghost car keeps: the outer shape. */
export function ghostKeepsPart(meshName) {
  return /^(body|glass|tire(_\d+)?|rim_(fl|fr|rl|rr))$/.test(meshName || '');
}

/** Parts of the ghost that write depth: the shell that hides the ghost's own far side. */
export function ghostDepthPart(meshName) {
  return /^(body|glass)$/.test(meshName || '');
}
