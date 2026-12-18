/**
 * Forward 3D Winding, Climbing & Plunging Cycling Course Engine v4.0.
 *
 * Upgrades:
 *  - 3 distinct playable modes (Grand Prix 3-Lap Day-to-Neon, REHIT Sprint, Zen Endless)
 *  - Per-lap visual Atmosphere / Time-of-Day progression (Morning -> High Noon -> Sunset -> Neon Twilight)
 *  - Target Cadence Zones per segment (normalized to personal RPM_base, D9/D17 compliant:
 *    speed & score are purely cadence/drafting/fever driven — resistance cues are advisory only!)
 *  - Pure cycling speed physics with realistic visual-to-km/h alignment.
 */

import * as THREE from 'three';

export const RACE_MODES = {
  grand_prix: {
    id: 'grand_prix',
    name: '🏆 3 圈大獎賽',
    subtitle: '晨光 → 烈日 → 暮光霓虹・含 2×20s REHIT 衝刺',
    laps: 3,
    rehitSprints: 2,
    endless: false,
  },
  rehit: {
    id: 'rehit',
    name: '🔥 REHIT 衝刺特訓',
    subtitle: '2 圈高強度・2×20s 全力衝刺爆發＋200% Overcharge',
    laps: 2,
    rehitSprints: 2,
    endless: false,
  },
  zen: {
    id: 'zen',
    name: '🌿 自由巡航漫遊',
    subtitle: '無限圈數日夜循環・無壓力累積里程與節奏',
    laps: Infinity,
    rehitSprints: 0,
    endless: true,
  },
};

/**
 * Time-of-day / Lap visual themes so every single lap looks & feels radically different!
 */
export const LAP_THEMES = [
  {
    id: 'dawn',
    label: '🌅 晨光清透',
    skyZenith: 0x2b6cb0,
    skyHorizon: 0xfbd3a8,
    sunColor: 0xfff0d4,
    hemiSky: 0xdbf0ff,
    hemiGround: 0x3b5239,
    fogColor: 0xcfe7f5,
    fogDensity: 0.0024,
    sunElevDeg: 28,
    sunAzimDeg: 35,
    sunIntensity: 2.3,
    exposure: 1.08,
    nightFactor: 0.0,
  },
  {
    id: 'noon',
    label: '☀️ 烈日峽谷',
    skyZenith: 0x1652a8,
    skyHorizon: 0x99d6f8,
    sunColor: 0xfff9ea,
    hemiSky: 0xe6f6ff,
    hemiGround: 0x5c4632,
    fogColor: 0xb7dcf2,
    fogDensity: 0.0020,
    sunElevDeg: 58,
    sunAzimDeg: 115,
    sunIntensity: 2.7,
    exposure: 1.12,
    nightFactor: 0.0,
  },
  {
    id: 'twilight',
    label: '🌆 暮光霓虹決戰',
    skyZenith: 0x0d1236,
    skyHorizon: 0xf06543,
    sunColor: 0xff8c42,
    hemiSky: 0x52489c,
    hemiGround: 0x1c1830,
    fogColor: 0x31234a,
    fogDensity: 0.0031,
    sunElevDeg: 8,
    sunAzimDeg: 235,
    sunIntensity: 1.65,
    exposure: 1.18,
    nightFactor: 1.0,
  },
];

export const COURSE_SEGMENTS = [
  {
    id: 'forest',
    name: '翠綠松林公路',
    biome: 'forest',
    startFrac: 0.0,
    endFrac: 0.28,
    gearRec: '3–4 段',
    gearNum: 3,
    targetBand: [0.88, 1.12], // Normalized to RPM_base
    cue: '🌲 松林節奏巡航 — 建議阻力 3–4 段，穩踩目標區間累積 Fever',
  },
  {
    id: 'climb',
    name: '⛰️ 紅岩峽谷 KOM 攻頂',
    biome: 'canyon',
    startFrac: 0.28,
    endFrac: 0.56,
    gearRec: '5–7 段',
    gearNum: 6,
    targetBand: [0.80, 1.06],
    cue: '⛰️ 峽谷陡坡！建議手轉 5–7 段，穩定扭力抽車攻頂！',
  },
  {
    id: 'downhill',
    name: '⚡ 高山高速俯衝',
    biome: 'alpine',
    startFrac: 0.56,
    endFrac: 0.78,
    gearRec: '1–2 段',
    gearNum: 2,
    targetBand: [0.96, 1.24],
    cue: '⚡ 衝過山頂！建議退至 1–2 段高轉速極速俯衝！',
  },
  {
    id: 'sprint',
    name: '🔥 終點黃金衝刺段',
    biome: 'stadium',
    startFrac: 0.78,
    endFrac: 1.0,
    gearRec: '5–6 段',
    gearNum: 5,
    targetBand: [1.10, 1.45],
    cue: '🔥 終點衝刺區！拉高轉速全力破風衝線！',
  },
];

/**
 * Build a closed 3D scenic cycling circuit (~2,400m arc length).
 * Coordinates in meters: X/Z = horizontal loop, Y = real elevation (0m .. +68m peak).
 */
export function buildCyclingCourse() {
  const rawPts = [
    // 1. Emerald Forest Start (gentle sweeping S-turns, 0m -> 7m)
    [0, 0, 0],
    [0, 1, -110],
    [45, 3, -220],
    [130, 5, -300],
    [230, 4, -340],
    [335, 7, -310],

    // 2. Red Rock Canyon KOM Climb (dramatic sweeping climb 7m -> 68m!)
    [420, 16, -240],
    [475, 29, -140],
    [460, 43, -30],
    [385, 56, 55],
    [290, 66, 115],
    [195, 68, 175], // KOM Summit Arch

    // 3. Alpine Downhill Rush (fast plunging sweepers 68m -> 6m!)
    [95, 58, 225],
    [-15, 42, 240],
    [-125, 26, 210],
    [-215, 14, 145],
    [-245, 6, 55],

    // 4. Golden Sunset Sprint Finish (fast stadium straightaway back to start)
    [-210, 3, -35],
    [-145, 2, -95],
    [-70, 1, -75],
    [-20, 0, -35],
  ];

  const vectors = rawPts.map(([x, y, z]) => new THREE.Vector3(x, y, z));
  const curve = new THREE.CatmullRomCurve3(vectors, true, 'centripetal', 0.5);
  const totalLength = curve.getLength();

  const _p = new THREE.Vector3();
  const _t = new THREE.Vector3();
  const _up = new THREE.Vector3(0, 1, 0);
  const _right = new THREE.Vector3();

  /**
   * Sample road frame at distance s (meters, wraps seamlessly).
   */
  function sampleAtDistance(s) {
    const wrapped = ((s % totalLength) + totalLength) % totalLength;
    const frac = wrapped / totalLength;
    curve.getPointAt(frac, _p);
    curve.getTangentAt(frac, _t).normalize();
    _right.crossVectors(_t, _up).normalize();
    const realUp = new THREE.Vector3().crossVectors(_right, _t).normalize();

    const horiz = Math.max(0.01, Math.hypot(_t.x, _t.z));
    const grade = _t.y / horiz;

    const seg =
      COURSE_SEGMENTS.find((g) => frac >= g.startFrac && frac < g.endFrac) ||
      COURSE_SEGMENTS[0];

    return {
      s: wrapped,
      frac,
      pos: _p.clone(),
      tangent: _t.clone(),
      right: _right.clone(),
      up: realUp,
      grade,
      segment: seg,
    };
  }

  /**
   * Look ahead ~65m to warn rider BEFORE a climb/descent/sprint starts!
   */
  function getUpcomingCue(s, lookaheadMeters = 85) {
    const cur = sampleAtDistance(s).segment;
    const next = sampleAtDistance(s + lookaheadMeters).segment;
    if (next.id !== cur.id) {
      return {
        isTelegraph: true,
        segment: next,
        text: `前方即將進入【${next.name}】— 建議阻力 ${next.gearRec}`,
      };
    }
    return {
      isTelegraph: false,
      segment: cur,
      text: cur.cue,
    };
  }

  return {
    curve,
    totalLength,
    sampleAtDistance,
    getUpcomingCue,
  };
}

/**
 * Pure-cadence cycling physics (D5 / D9 compliant — zero manual-gear cheating!).
 * Uses normalized cadence (rpm / rpmBase), terrain slope, drafting, and Fever/Nitro.
 *
 * @param {{
 *   speedMs: number,
 *   rpm: number,
 *   rpmBase?: number,
 *   grade: number,
 *   drafting: boolean,
 *   feverTier?: number,
 *   dt: number
 * }} state
 * @returns {{ speedMs: number, watts: number }}
 */
export function stepCyclingPhysics({
  speedMs,
  rpm,
  rpmBase = 74,
  grade,
  drafting,
  feverTier = 1,
  dt,
}) {
  const safeRpm = Math.max(0, rpm);
  const base = Math.max(45, rpmBase);
  const u = safeRpm / base;

  // Virtual power P(u) purely from measured cadence (D9):
  // u = 1.0 (~74 RPM) => ~185W; u = 1.35 (~100 RPM sprint) => ~325W
  const feverBonus = 1 + Math.max(0, feverTier - 1) * 0.04;
  const watts = safeRpm > 8 ? 185 * Math.pow(u, 1.55) * feverBonus : 0;

  const massKg = 76;
  const g = 9.81;
  const crr = 0.0045;
  const cda = drafting ? 0.23 : 0.33; // Slipstream drafting reduces aero drag by 30%!
  const rho = 1.225;

  const vEff = Math.max(speedMs, 2.2);
  const fDrive = watts / vEff;
  const fAero = 0.5 * rho * cda * speedMs * speedMs;
  const fRoll = speedMs > 0.05 ? crr * massKg * g : 0;
  const fGrav = massKg * g * Math.max(-0.08, Math.min(0.09, grade)) * 0.55;

  const accel = (fDrive - fAero - fRoll - fGrav) / massKg;
  const minPedalSpeed = safeRpm > 20 ? 3.5 : 0;
  const nextSpeed = Math.max(minPedalSpeed, Math.min(23.5, speedMs + accel * dt));

  return { speedMs: nextSpeed, watts: Math.round(watts) };
}
