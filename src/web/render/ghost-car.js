/**
 * Translucent ghost car for pace comparison. It shares the player car's shape, drawn a lane
 * to the side so it never hides the player's own car.
 * Drawn in two passes: a depth-only copy first, then the colour only where it is the front
 * surface. Drawing every layer of the car model (shell, cabin, glass, wheels) with additive
 * blending summed the overlaps to white and lit the bloom pass: a white blob beside the car.
 */
import * as THREE from 'three';
import { ghostKeepsPart, ghostDepthPart } from './car-parts.js';

/** Clone of `source` with only the meshes `keep` accepts. */
function prunedClone(source, keep) {
  const copy = source.clone(true);
  const drop = [];
  copy.traverse((o) => { if (o.isMesh && !keep(o.name)) drop.push(o); });
  for (const o of drop) o.removeFromParent();
  return copy;
}

export const GHOST_LANE = 1.7;
const COLOR = { pb: 0x7dd3fc, gold: 0xfacc15 };
const OPACITY = 0.45;
const FADE_NEAR_M = 2;
const FADE_FAR_M = 12;

/**
 * Opacity for a ghost aheadM in front of the player (negative = behind). Right beside the
 * player it sits next to the camera and would cover half the screen, so it fades out there.
 */
export function ghostOpacity(aheadM) {
  if (!Number.isFinite(aheadM)) throw new Error(`ghost: distance must be a number, got ${aheadM}`);
  const t = (Math.abs(aheadM) - FADE_NEAR_M) / (FADE_FAR_M - FADE_NEAR_M);
  return OPACITY * Math.max(0.12, Math.min(1, t));
}

export class GhostCar {
  constructor(parent, sourceCar) {
    this.group = new THREE.Group();
    this.materials = {};
    for (const [kind, color] of Object.entries(COLOR)) {
      // Lit, so the car's shape reads; a flat colour looked like a stain on the road.
      this.materials[kind] = new THREE.MeshStandardMaterial({
        color, emissive: color, emissiveIntensity: 0.15, metalness: 0.3, roughness: 0.35,
        transparent: true, opacity: OPACITY, depthWrite: false, depthFunc: THREE.LessEqualDepth,
      });
    }
    // Transparent, so it sorts with the transparent pass (after the road markings, particles
    // and glass at renderOrder 0): as an opaque pass it cut a car-shaped hole in all of them.
    this.depthMat = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: true, transparent: true });
    if (sourceCar) {
      const depth = prunedClone(sourceCar, ghostDepthPart);
      depth.traverse((o) => {
        if (o.isMesh) {
          o.material = this.depthMat;
          o.castShadow = false;
          o.receiveShadow = false;
          o.renderOrder = 10;
        }
      });
      this.group.add(depth);
      const body = prunedClone(sourceCar, ghostKeepsPart);
      body.traverse((o) => {
        if (o.isMesh) {
          o.material = this.materials.pb;
          o.castShadow = false;
          o.receiveShadow = false;
          o.renderOrder = 11;
        }
      });
      this.body = body;
      this.group.add(body);
    }
    this.group.visible = false;
    parent.add(this.group);
    this.kind = 'pb';
  }

  setFade(aheadM) {
    const o = ghostOpacity(aheadM);
    for (const m of Object.values(this.materials)) m.opacity = o;
  }

  setKind(kind) {
    if (kind === this.kind || !this.materials[kind] || !this.body) return;
    this.body.traverse((o) => {
      if (o.isMesh) o.material = this.materials[kind];
    });
    this.kind = kind;
  }
}
