/**
 * Colour laid over the ground texture and the road's edge lines, per vertex, so it costs no
 * draw call. The texture repeats every 12 m; without a larger pattern over it the slopes read
 * as one flat sheet.
 */
import { inRecovery } from '../game/course-plan.js';

const TONES = {
  alpine: { low: [0.46, 0.86, 0.4], high: [0.74, 1.0, 0.52], top: 26 },
  canyon: { low: [0.82, 0.7, 0.66], high: [1.12, 0.94, 0.78], top: 26 },
  glacier: { low: [0.7, 0.82, 0.98], high: [1, 1, 1], top: 22 },
  neon_city: { low: [0.34, 0.38, 0.56], high: [0.46, 0.46, 0.68], top: 1 },
};

/** Multiplier for the ground texture at road distance s, `lateral` m to the side, `rise` m above the road. */
export function groundTone(style, s, lengthM, lateral, rise) {
  const t = TONES[style];
  if (!t) throw new Error(`ground-tones: no tones for style "${style}"`);
  // Whole cycles per lap, so the pattern meets itself at the start line.
  const w = (cycles, shift) => Math.sin((s / lengthM) * 2 * Math.PI * cycles + shift + lateral * 0.07);
  const patch = 0.5 + 0.25 * w(37, 0) + 0.15 * w(91, 2) + 0.1 * w(173, 4);
  const k = Math.max(0, Math.min(1, 0.55 * patch + 0.45 * Math.max(0, rise / t.top)));
  return t.low.map((x, i) => x + (t.high[i] - x) * k);
}

const WHITE = [0.94, 0.96, 0.98];
const NIGHT = [0.2, 0.65, 0.97];
/** The edge lines turn green where the ride asks to rest: seen without reading anything. */
const REST = [0.05, 0.85, 0.4];

export function edgeTone(stage, s) {
  if (inRecovery(stage, s)) return REST;
  return stage.isNight ? NIGHT : WHITE;
}
