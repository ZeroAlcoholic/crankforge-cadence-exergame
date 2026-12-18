/**
 * 3D markers for timed ride pickups (flag / paint / medal). Each has a tall light beam so it
 * can be seen from far down the road, and it fades with its remaining time, so the
 * countdown is readable without looking at the HUD.
 */
import * as THREE from 'three';

const KIND_COLOR = { flag: 0x22c55e, paint: 0xd946ef, medal: 0xfacc15 };
const BEAM_OPACITY = 0.55;

function buildMarker(kind) {
  const color = KIND_COLOR[kind];
  if (color === undefined) throw new Error(`ride pickup: unknown kind "${kind}"`);
  const g = new THREE.Group();
  const glow = new THREE.MeshStandardMaterial({
    color, emissive: color, emissiveIntensity: 1.4, metalness: 0.3, roughness: 0.3, transparent: true,
  });
  const beamMat = new THREE.MeshBasicMaterial({
    color, transparent: true, opacity: BEAM_OPACITY, depthWrite: false, blending: THREE.AdditiveBlending,
  });
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(1.3, 1.3, 40, 12, 1, true), beamMat);
  beam.position.y = 20;
  g.add(beam);

  const icon = new THREE.Group();
  if (kind === 'flag') {
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 3.4, 8), glow);
    pole.position.y = 1.7;
    const cloth = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 1.0), glow);
    cloth.material = glow.clone();
    cloth.material.side = THREE.DoubleSide;
    cloth.position.set(0.8, 2.9, 0);
    icon.add(pole, cloth);
  } else if (kind === 'paint') {
    const orb = new THREE.Mesh(new THREE.IcosahedronGeometry(0.9, 1), glow);
    orb.position.y = 2.0;
    icon.add(orb);
  } else {
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 0.95, 0.18, 24), glow);
    disc.rotation.x = Math.PI / 2;
    disc.position.y = 2.2;
    const ribbon = new THREE.Mesh(new THREE.BoxGeometry(0.5, 1.1, 0.06), glow);
    ribbon.position.y = 3.4;
    icon.add(disc, ribbon);
  }
  icon.scale.setScalar(1.7);
  g.add(icon);
  return { group: g, icon, mats: [glow, beamMat, ...icon.children.map((c) => c.material)] };
}

function disposeMarker(it) {
  it.group.traverse((o) => {
    if (o.isMesh) {
      o.geometry.dispose();
      o.material.dispose();
    }
  });
}

export class RidePickupMeshes {
  constructor(worldGroup) {
    this.worldGroup = worldGroup;
    this.items = new Map();
  }

  clear() {
    for (const it of this.items.values()) {
      this.worldGroup.remove(it.group);
      disposeMarker(it);
    }
    this.items.clear();
  }

  /** @param pickups ride-events pickup records, or null when no race is running. */
  update(course, pickups, nowSec) {
    if (!pickups) {
      if (this.items.size) this.clear();
      return;
    }
    for (const p of pickups) {
      let it = this.items.get(p.id);
      if (p.state === 'active' && !it) {
        it = buildMarker(p.kind);
        const f = course.sampleAtDistance(p.atM);
        it.group.position.copy(f.pos);
        this.worldGroup.add(it.group);
        this.items.set(p.id, it);
      }
      if (!it) continue;
      if (p.state !== 'active') {
        this.worldGroup.remove(it.group);
        disposeMarker(it);
        this.items.delete(p.id);
        continue;
      }
      const life = p.lifetimeSec > 0 ? p.remainingSec / p.lifetimeSec : 0;
      // Last quarter of the countdown blinks so "about to vanish" reads at a glance.
      const blink = life < 0.25 ? 0.55 + 0.45 * Math.sin(nowSec * 18) : 1;
      for (const m of it.mats) m.opacity = (m.blending === THREE.AdditiveBlending ? BEAM_OPACITY : 1) * blink * (0.35 + 0.65 * life);
      it.icon.rotation.y = nowSec * 2.2;
      it.icon.position.y = Math.sin(nowSec * 3) * 0.25;
    }
  }
}
