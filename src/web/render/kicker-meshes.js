/**
 * 3D kicker ramps. The lip of the next kicker glows in the colour of the tier the rider's
 * cadence earns right now, so "pedal harder to fly higher" reads on the road itself with no
 * HUD text. A hoop hangs where the high jump peaks: the goal is visible before the lip.
 */
import * as THREE from 'three';
import { KICKER_RAMP_M, KICKER_LIP_Y, kickerArc, hoopLeadM } from '../game/kicker-jumps.js';

const TIER_COLOR = { hop: 0x94a3b8, air: 0x38bdf8, big: 0xfbbf24 };
const IDLE_COLOR = 0x64748b;
const RAMP_HALF_W = 3.7;
const STEPS = 6;
/** Hoop of a kicker that is neither next nor in flight: placed for a typical big-jump speed. */
const HOOP_IDLE_SPEED_MS = 23;
const HOOP_HEIGHT_OVER_APEX = 0.5;

function rampGeometry(course, lipM) {
  const pos = [], idx = [];
  for (let i = 0; i <= STEPS; i++) {
    const t = i / STEPS;
    const f = course.sampleAtDistance(lipM - KICKER_RAMP_M + t * KICKER_RAMP_M);
    const y = t * KICKER_LIP_Y + 0.08;
    const l = f.pos.clone().addScaledVector(f.right, -RAMP_HALF_W);
    const r = f.pos.clone().addScaledVector(f.right, RAMP_HALF_W);
    pos.push(l.x, l.y + y, l.z, r.x, r.y + y, r.z);
    if (i < STEPS) {
      const a = i * 2;
      idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }
  // Front face under the lip, so the ramp is a solid wedge and not a floating sheet.
  const f = course.sampleAtDistance(lipM);
  const base = pos.length / 3;
  const l = f.pos.clone().addScaledVector(f.right, -RAMP_HALF_W);
  const r = f.pos.clone().addScaledVector(f.right, RAMP_HALF_W);
  pos.push(l.x, l.y, l.z, r.x, r.y, r.z);
  const top = STEPS * 2;
  idx.push(top, base, top + 1, top + 1, base, base + 1);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

export class KickerMeshes {
  constructor(worldGroup) {
    this.worldGroup = worldGroup;
    this.items = [];
    this.rampMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.6, metalness: 0.2, side: THREE.DoubleSide });
  }

  clear() {
    for (const it of this.items) {
      for (const m of [it.ramp, it.lip, it.hoop]) {
        this.worldGroup.remove(m);
        m.geometry.dispose();
        if (m.material !== this.rampMat) m.material.dispose();
      }
    }
    this.items = [];
  }

  /** Stage unload: meshes and the shared ramp material. */
  dispose() {
    this.clear();
    this.rampMat.dispose();
  }

  sync(course, kickers) {
    this.clear();
    this.course = course;
    this.hoopY = kickerArc('big').apexY + HOOP_HEIGHT_OVER_APEX;
    for (const k of kickers) {
      const ramp = new THREE.Mesh(rampGeometry(course, k.lipM), this.rampMat);
      ramp.receiveShadow = true;

      const lf = course.sampleAtDistance(k.lipM);
      const lip = new THREE.Mesh(
        new THREE.BoxGeometry(RAMP_HALF_W * 2, 0.16, 0.45),
        new THREE.MeshStandardMaterial({ color: IDLE_COLOR, emissive: IDLE_COLOR, emissiveIntensity: 0.6 })
      );
      lip.position.copy(lf.pos).addScaledVector(lf.up, KICKER_LIP_Y + 0.1);
      lip.rotation.y = Math.atan2(lf.tangent.x, lf.tangent.z);

      const hoop = new THREE.Mesh(
        new THREE.TorusGeometry(1.7, 0.12, 8, 28),
        new THREE.MeshBasicMaterial({ color: TIER_COLOR.big, transparent: true, opacity: 0.35, depthWrite: false })
      );
      const idleHoopM = k.lipM + hoopLeadM(HOOP_IDLE_SPEED_MS);
      this._placeHoop(hoop, idleHoopM);

      for (const m of [ramp, lip, hoop]) this.worldGroup.add(m);
      this.items.push({ id: k.id, ramp, lip, hoop, idleHoopM, hoopM: idleHoopM, takenSec: null });
    }
  }

  _placeHoop(hoop, s) {
    const hf = this.course.sampleAtDistance(s);
    hoop.position.copy(hf.pos).addScaledVector(hf.up, this.hoopY);
    hoop.rotation.y = Math.atan2(hf.tangent.x, hf.tangent.z);
  }

  /**
   * @param ahead KickerRun.ahead() result, or null
   * @param flight the kicker the car is flying from: { id, hoopM, hoopTaken, tier }, or null
   */
  update(ahead, flight, nowSec) {
    for (const it of this.items) {
      // The next hoop follows the rider's speed, so it hangs where their jump will peak; at
      // takeoff it stops there. A hoop flown through flares out, then hangs again for the next lap.
      const flying = flight && flight.id === it.id;
      const hoopM = flying ? flight.hoopM : ahead && ahead.kicker.id === it.id ? ahead.hoopM : it.idleHoopM;
      if (Math.abs(hoopM - it.hoopM) > 0.05) {
        this._placeHoop(it.hoop, hoopM);
        it.hoopM = hoopM;
      }
      if (flying && flight.hoopTaken && it.takenSec === null) it.takenSec = nowSec;
      if (!flying && it.takenSec !== null && nowSec - it.takenSec > 1) it.takenSec = null;
      const next = ahead && ahead.kicker.id === it.id;
      const color = next ? TIER_COLOR[ahead.tier] : IDLE_COLOR;
      if (color === undefined) throw new Error(`kicker meshes: unknown tier "${ahead.tier}"`);
      it.lip.material.color.setHex(color);
      it.lip.material.emissive.setHex(color);
      it.lip.material.emissiveIntensity = next ? 1.2 + 0.6 * Math.sin(nowSec * 10) : 0.6;
      if (it.takenSec !== null) {
        const t = Math.min(1, (nowSec - it.takenSec) / 0.4);
        it.hoop.visible = t < 1;
        it.hoop.scale.setScalar(1 + t * 1.5);
        it.hoop.material.opacity = 1 - t;
        continue;
      }
      it.hoop.visible = true;
      const lit = (next && ahead.tier === 'big') || (flying && flight.tier === 'big');
      it.hoop.material.opacity = lit ? 0.85 : 0.3;
      it.hoop.scale.setScalar(lit ? 1 + 0.08 * Math.sin(nowSec * 8) : 1);
    }
  }
}
