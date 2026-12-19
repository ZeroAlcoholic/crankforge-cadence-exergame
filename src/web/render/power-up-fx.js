/**
 * Power-ups on the car: a cyan bubble while the shield is up (it bursts outward when it is
 * used up), and a pulsing gold halo under the car while points count double.
 */
import * as THREE from 'three';

const POP_SEC = 0.45;

export class PowerUpFx {
  constructor(carGroup) {
    this.shield = new THREE.Mesh(
      new THREE.SphereGeometry(2.9, 24, 16),
      new THREE.MeshBasicMaterial({
        color: 0x67e8f9, transparent: true, opacity: 0.22, depthWrite: false, blending: THREE.AdditiveBlending,
      })
    );
    this.shield.position.y = 0.9;
    this.shield.scale.set(1, 0.62, 1.35);
    this.shield.visible = false;
    // A bright lattice on the bubble: a plain transparent sphere vanishes against snow and sky.
    this.lattice = new THREE.Mesh(
      new THREE.IcosahedronGeometry(2.95, 1),
      new THREE.MeshBasicMaterial({ color: 0xa5f3fc, wireframe: true, transparent: true, opacity: 0.55, depthWrite: false })
    );
    this.shield.add(this.lattice);

    this.halo = new THREE.Mesh(
      new THREE.RingGeometry(1.6, 2.5, 40),
      new THREE.MeshBasicMaterial({
        color: 0xfbbf24, transparent: true, opacity: 0.6, depthWrite: false,
        blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      })
    );
    this.halo.rotation.x = -Math.PI / 2;
    this.halo.position.y = 0.12;
    this.halo.scale.set(1, 1.6, 1);
    this.halo.visible = false;

    carGroup.add(this.shield, this.halo);
    this._hadShield = false;
    this._popSec = 0;
  }

  /** New ride: a shield from the last ride must not burst at the start of this one. */
  reset() {
    this._hadShield = false;
    this._popSec = 0;
  }

  /** @param {{shield: boolean, double: boolean}|null} view */
  update(view, dt, nowSec) {
    const shield = Boolean(view?.shield);
    if (this._hadShield && !shield && view) this._popSec = POP_SEC; // used up or ran out
    this._hadShield = shield;

    if (this._popSec > 0) {
      this._popSec = Math.max(0, this._popSec - dt);
      const t = 1 - this._popSec / POP_SEC;
      this.shield.visible = true;
      this.shield.material.opacity = 0.5 * (1 - t);
      this.lattice.material.opacity = 0.8 * (1 - t);
      const k = 1 + t * 0.8;
      this.shield.scale.set(k, 0.62 * k, 1.35 * k);
    } else {
      this.shield.visible = shield;
      this.shield.material.opacity = 0.18 + 0.08 * Math.sin(nowSec * 5);
      this.lattice.material.opacity = 0.45 + 0.2 * Math.sin(nowSec * 5);
      this.lattice.rotation.y = nowSec * 0.6;
      this.shield.scale.set(1, 0.62, 1.35);
    }

    this.halo.visible = Boolean(view?.double);
    if (this.halo.visible) {
      this.halo.material.opacity = 0.45 + 0.25 * Math.sin(nowSec * 9);
      this.halo.rotation.z = nowSec * 1.5;
    }
  }
}
