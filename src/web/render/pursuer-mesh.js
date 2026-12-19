/**
 * The chase-segment pursuer in 3D: a rolling boulder, a sand storm, an avalanche front or a
 * police car, per stage. The chase camera sits only a few metres behind the car, so the true
 * gap would put the pursuer behind the camera or the camera inside it, and anything tall
 * between camera and car hides the car. So the pursuer stays just in front of the camera and
 * rises from the bottom of the frame as the gap closes; its top stays under the line from
 * the camera to the car. The HUD bar gives the true gap in metres.
 */
import * as THREE from 'three';

function boulder() {
  const g = new THREE.Group();
  const rock = new THREE.Mesh(
    new THREE.IcosahedronGeometry(2.3, 1),
    new THREE.MeshStandardMaterial({ color: 0x6b5a4a, roughness: 0.95, flatShading: true })
  );
  rock.position.y = 2.3;
  rock.castShadow = true;
  g.add(rock);
  return { group: g, spin: rock, topM: 4.6 };
}

function wall(color, opacity) {
  const g = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({
    color, roughness: 1, transparent: true, opacity, depthWrite: false, flatShading: true,
  });
  const lumps = [];
  for (let i = 0; i < 9; i++) {
    const r = 1.6 + (i % 3) * 0.6;
    const m = new THREE.Mesh(new THREE.IcosahedronGeometry(r, 0), mat);
    m.position.set(-5.2 + i * 1.3, r * 0.8 + (i % 2) * 0.7, (i % 3) * 0.6);
    m.userData.baseY = m.position.y;
    g.add(m);
    lumps.push(m);
  }
  return { group: g, lumps, topM: 5.2 };
}

function policeCar() {
  const g = new THREE.Group();
  const body = new THREE.Mesh(
    new THREE.BoxGeometry(2.0, 0.9, 4.2),
    new THREE.MeshStandardMaterial({ color: 0x0f172a, metalness: 0.5, roughness: 0.35 })
  );
  body.position.y = 0.75;
  const cabin = new THREE.Mesh(
    new THREE.BoxGeometry(1.7, 0.6, 2.0),
    new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.3, roughness: 0.4 })
  );
  cabin.position.set(0, 1.45, -0.2);
  const red = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.2, 0.3), new THREE.MeshBasicMaterial({ color: 0xff2244 }));
  const blue = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.2, 0.3), new THREE.MeshBasicMaterial({ color: 0x2266ff }));
  red.position.set(-0.35, 1.85, -0.2);
  blue.position.set(0.35, 1.85, -0.2);
  g.add(body, cabin, red, blue);
  return { group: g, lights: [red, blue], topM: 1.95 };
}

const BUILDERS = {
  alpine_valley: boulder,
  red_rock_canyon: () => wall(0xd97706, 0.55),
  glacier_peak: () => wall(0xf1f5f9, 0.85),
  neon_harbor: policeCar,
};

/** Gap at which the pursuer starts to rise into view. */
export const PURSUER_VIEW_GAP_M = 20;
const IN_FRONT_OF_CAMERA_M = 4;
const MIN_BEHIND_CAR_M = 2.5;
const CAR_BASE_Y = 0.3; // lowest part of the car that must stay in sight
const UNDER_SIGHT_M = 0.35;

/**
 * Where and how tall to draw the pursuer.
 * @returns {{ behindM: number, topM: number }} distance behind the car; top height (0 = hidden)
 */
export function pursuerPose(gapM, camBackM, camHeightM) {
  for (const v of [gapM, camBackM, camHeightM]) {
    if (!Number.isFinite(v)) throw new Error('pursuer: gap and camera position must be numbers');
  }
  const behindM = Math.max(MIN_BEHIND_CAR_M, camBackM - IN_FRONT_OF_CAMERA_M);
  const sightY = CAR_BASE_Y + (camHeightM - CAR_BASE_Y) * Math.min(1, behindM / Math.max(0.1, camBackM));
  const closeness = Math.max(0, Math.min(1, 1 - gapM / PURSUER_VIEW_GAP_M));
  return { behindM, topM: closeness * Math.max(0, sightY - UNDER_SIGHT_M) };
}

export class PursuerMesh {
  constructor(worldGroup) {
    this.worldGroup = worldGroup;
    this.item = null;
    this.stageId = null;
  }

  _build(stageId) {
    this.dispose();
    const make = BUILDERS[stageId];
    if (!make) throw new Error(`pursuer: no model for stage "${stageId}"`);
    this.item = make();
    this.stageId = stageId;
    this.worldGroup.add(this.item.group);
  }

  dispose() {
    if (!this.item) return;
    this.worldGroup.remove(this.item.group);
    this.item.group.traverse((o) => {
      if (o.isMesh) {
        o.geometry.dispose();
        o.material.dispose();
      }
    });
    this.item = null;
    this.stageId = null;
  }

  /**
   * @param {{stageId: string, gapM: number}|null} chase
   * @param {(group: THREE.Object3D, distanceM: number) => void} place puts a group on the road
   * @param {{ camBackM: number, camHeightM: number }} cam the chase camera's offset
   */
  update(chase, playerDistanceM, place, nowSec, cam) {
    if (!chase) {
      if (this.item) this.item.group.visible = false;
      return;
    }
    if (this.stageId !== chase.stageId) this._build(chase.stageId);
    const it = this.item;
    const pose = pursuerPose(chase.gapM, cam.camBackM, cam.camHeightM);
    it.group.visible = pose.topM > 0.05;
    if (!it.group.visible) return;
    place(it.group, playerDistanceM - pose.behindM);
    it.group.scale.setScalar(pose.topM / it.topM);
    if (it.spin) it.spin.rotation.x = -nowSec * 4.5;
    if (it.lumps) it.lumps.forEach((m, i) => { m.position.y = m.userData.baseY + Math.sin(nowSec * 6 + i) * 0.3; m.rotation.y = nowSec * (0.5 + i * 0.1); });
    if (it.lights) {
      const on = Math.floor(nowSec * 6) % 2 === 0;
      it.lights[0].visible = on;
      it.lights[1].visible = !on;
    }
  }
}
