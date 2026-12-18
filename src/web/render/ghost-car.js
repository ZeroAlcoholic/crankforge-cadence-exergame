/**
 * Translucent ghost car for pace comparison. It shares the player car's shape, drawn in one
 * glowing see-through material, a lane to the side so it never hides the player's own car.
 */
import * as THREE from 'three';

export const GHOST_LANE = 1.7;
const COLOR = { pb: 0x7dd3fc, gold: 0xfacc15 };

export class GhostCar {
  constructor(parent, sourceCar) {
    this.group = new THREE.Group();
    this.materials = {};
    for (const [kind, color] of Object.entries(COLOR)) {
      this.materials[kind] = new THREE.MeshBasicMaterial({
        color, transparent: true, opacity: 0.5, depthWrite: false, blending: THREE.AdditiveBlending,
      });
    }
    if (sourceCar) {
      const body = sourceCar.clone(true);
      body.traverse((o) => {
        if (o.isMesh) {
          o.material = this.materials.pb;
          o.castShadow = false;
          o.receiveShadow = false;
        }
      });
      this.body = body;
      this.group.add(body);
    }
    this.group.visible = false;
    parent.add(this.group);
    this.kind = 'pb';
  }

  setKind(kind) {
    if (kind === this.kind || !this.materials[kind] || !this.body) return;
    this.body.traverse((o) => {
      if (o.isMesh) o.material = this.materials[kind];
    });
    this.kind = kind;
  }
}
