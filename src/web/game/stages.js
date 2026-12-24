/**
 * 4 Distinct Real-Asset Stages & Tactical Depth Architecture for CRANKFORGE v5.0.
 *
 * Every stage has:
 *  - Its own unique 3D CatmullRomCurve3 topology (completely different turns, elevation profile, climbs & descents)
 *  - Its own real 2K Poly Haven HDRI skybox & PBR environment map
 *  - Its own real Poly Haven PBR ground/road textures
 *  - Its own real 3D .glb prop set (Alpine forest, Red Rock canyon, Glacier snow, Neon urban skyscrapers)
 *  - Its own tactical mechanics (Drafting Slingshot, Cadence Gates, 2×20s REHIT Blizzard Chase, Apex Boss Duel)
 */

import * as THREE from 'three';
import { buildTrackTable } from './track-table.js';
import { RECOVERY_SEGMENT, inRecovery } from './course-plan.js';

/**
 * Lengths here are before COURSE_STRETCH. `recovery` is [start, length]: two stretches a stage
 * with nothing to answer, each after a hard part; its length is not stretched, like an
 * obstacle's. `gatesM` and `sprintsM` are where the cadence gates stand and the sprints start.
 */
const STAGE_DESIGNS = [
  {
    id: 'alpine_valley',
    index: 0,
    name: '🌲 阿爾卑斯松林環道',
    subtitle: 'Stage 1 · 斷橋飛躍・溪谷泥沼・木柵破障（含高空捷徑）',
    difficulty: '★★☆☆',
    laps: 1,
    parkourHazards: [
      { id: 's1_b1', type: 'barrier', style: 'wood', name: '🪵 倒木路障', startM: 281.8, speedMult: 0.9 },
      { id: 's1_m1', type: 'mud', style: 'mud', name: '🟤 溪谷深泥沼', startM: 365.9, endM: 410.9, speedMult: 0.92, severity: 2.8 },
      { id: 's1_g1', type: 'gap', style: 'wood', name: '🌉 溪谷斷橋飛躍', startM: 1150, endM: 1182, rampLengthM: 18, rampHeightM: 2.4, speedMult: 0.95, highMult: 1.1, hasHighTrack: true, highTrackY: 4.5, highTrackEndM: 1360 },
      { id: 's1_m2', type: 'mud', style: 'mud', name: '🟤 下層懲罰泥沼', startM: 1235, endM: 1275, speedMult: 0.92, severity: 3.3, lowerOnly: true },
      { id: 's1_b2', type: 'barrier', style: 'wood', name: '🪵 雙重木柵防線', startM: 1620.5, speedMult: 0.95 },
      { id: 's1_g2', type: 'gap', style: 'wood', name: '🌉 終點峽谷飛躍', startM: 1836.4, endM: 1870.4, rampLengthM: 18, rampHeightM: 2.6, speedMult: 0.98 },
    ],
    recovery: [[413.6, 480], [1318.2, 480]],
    gatesM: [686.4, 1286.4],
    sprintsM: [1050],
    hdri: 'stage1_alpine.hdr',
    groundTex: 'grass',
    roadRoughness: 0.78,
    roadMetalness: 0.12,
    fogColor: 0xbfdcf0,
    fogDensity: 0.0018,
    sunColor: 0xfff5e0,
    sunIntensity: 2.35,
    sunPos: [65, 85, 45],
    hemiSky: 0xdff2ff,
    hemiGround: 0x3b5936,
    exposure: 1.05,
    bloomStrength: 0.2,
    isNight: false,
    sceneryStyle: 'alpine',
    mechanics: {
      slingshotDraft: true,
      rehitSprints: 1,
      bossDuel: false,
      chases: 1,
    },
    rivalBaseOffset: [-8, -4, 0, 4, 8],
    // Flowing Alpine valley loop with sweeping S-curves & moderate rolling climbs (0m .. +44m)
    controlPoints: [
      [0, 0, 0], [0, 2, -120], [55, 5, -240], [155, 11, -310],
      [275, 19, -320], [385, 31, -250], [435, 42, -130], [405, 44, -5],
      [310, 35, 85], [190, 24, 150], [65, 18, 175], [-65, 11, 145],
      [-165, 6, 75], [-195, 3, -35], [-130, 1, -100], [-45, 0, -65],
    ],
    segments: [
      { id: 's1_valley', name: '🌲 晨霧松林直道', startFrac: 0.0, endFrac: 0.26, gearRec: '3–4 段', targetBand: [0.88, 1.12], cue: '🌲 跟緊前車尾流' },
      { id: 's1_hill',   name: '⛰️ 翠谷蜿蜒爬坡', startFrac: 0.26, endFrac: 0.56, gearRec: '5–6 段', targetBand: [0.82, 1.08], cue: '⛰️ 爬坡，穩住節奏' },
      { id: 's1_sweep',  name: '⚡ 湖畔高速下坡', startFrac: 0.56, endFrac: 0.80, gearRec: '2–3 段', targetBand: [0.96, 1.24], cue: '⚡ 下坡，拉高轉速' },
      { id: 's1_finish', name: '🏁 終點看台衝刺', startFrac: 0.80, endFrac: 1.0,  gearRec: '5–6 段', targetBand: [1.10, 1.45], cue: '🔥 終點衝刺！' },
    ],
  },
  {
    id: 'red_rock_canyon',
    index: 1,
    name: '🏜️ 紅岩大峽谷 KOM',
    subtitle: 'Stage 2 · 巨型斷崖飛躍・落石連破・KOM 流沙・崩塌橋逃生',
    difficulty: '★★★☆',
    laps: 1,
    parkourHazards: [
      { id: 's2_b1', type: 'barrier', style: 'rock', name: '🪨 紅岩落石路障', startM: 281.8, speedMult: 0.95 },
      { id: 's2_b2', type: 'barrier', style: 'rock', name: '🪨 雙連發巨岩障', startM: 390.9, speedMult: 0.98 },
      { id: 's2_g1', type: 'gap', style: 'wood', name: '🏜️ 紅岩大斷崖', startM: 1143.2, endM: 1181.2, rampLengthM: 20, rampHeightM: 2.8, speedMult: 1.0, highMult: 1.14, hasHighTrack: true, highTrackY: 4.8, highTrackEndM: 1363.2 },
      { id: 's2_m1', type: 'mud', style: 'mud', name: '🟤 下層流沙陷阱', startM: 1233.2, endM: 1278.2, speedMult: 0.95, severity: 3.6, lowerOnly: true },
      { id: 's2_m2', type: 'mud', style: 'mud', name: '🏜️ KOM 陡坡深流沙', startM: 1625, endM: 1675, speedMult: 0.98, severity: 3.4 },
      { id: 's2_c1', type: 'collapse', style: 'collapse', name: '⚠️ 崩塌紅岩吊橋逃生', startM: 1872.7, endM: 2172.7, speedMult: 1.02 },
    ],
    recovery: [[445.5, 480], [1322.7, 480]],
    gatesM: [431.8, 1284.1, 1668.2, 2050],
    sprintsM: [1040.9],
    hdri: 'stage2_canyon.hdr',
    groundTex: 'canyon',
    roadRoughness: 0.84,
    roadMetalness: 0.08,
    fogColor: 0xe6b58a,
    fogDensity: 0.0021,
    sunColor: 0xffd59e,
    sunIntensity: 2.65,
    sunPos: [90, 68, -40],
    hemiSky: 0xffe4c4,
    hemiGround: 0x6b3a24,
    exposure: 1.0,
    bloomStrength: 0.22,
    isNight: false,
    sceneryStyle: 'canyon',
    mechanics: {
      slingshotDraft: true,
      rehitSprints: 1,
      bossDuel: false,
      chases: 1,
    },
    rivalBaseOffset: [-6, -2, 2, 6, 11],
    // Dramatic switchback canyon climb to +92m mesa summit, then plunging gorge descent!
    controlPoints: [
      [0, 0, 0], [15, 4, -130], [95, 14, -230], [220, 28, -260],
      [340, 44, -200], [310, 60, -90], [420, 76, 15], [375, 92, 130], // Mesa KOM Summit!
      [255, 86, 210], [125, 68, 255], [-10, 48, 240], [-145, 29, 190],
      [-235, 15, 100], [-255, 7, -25], [-180, 3, -110], [-75, 1, -80],
    ],
    segments: [
      { id: 's2_gorge',  name: '🏜️ 峽谷熱身直道', startFrac: 0.0,  endFrac: 0.22, gearRec: '3–4 段', targetBand: [0.88, 1.12], cue: '🏜️ 進入峽谷' },
      { id: 's2_kom',    name: '⛰️ 絕壁髮夾 KOM 攻頂', startFrac: 0.22, endFrac: 0.56, gearRec: '6–7 段', targetBand: [0.78, 1.05], cue: '⛰️ 陡坡，穩住節奏' },
      { id: 's2_plunge', name: '⚡ 峽谷大俯衝',   startFrac: 0.56, endFrac: 0.80, gearRec: '1–2 段', targetBand: [0.98, 1.28], cue: '⚡ 俯衝，拉高轉速' },
      { id: 's2_finish', name: '🔥 金色砂岩衝刺', startFrac: 0.80, endFrac: 1.0,  gearRec: '5–6 段', targetBand: [1.12, 1.48], cue: '🔥 終點衝刺！' },
    ],
  },
  {
    id: 'glacier_peak',
    index: 2,
    name: '❄️ 極地冰峰衝刺',
    subtitle: 'Stage 3 · 冰牆連撞・深雪陷落・雙斷崖連跳・20s 雪崩逃生',
    difficulty: '★★★★',
    laps: 1,
    parkourHazards: [
      { id: 's3_b1', type: 'barrier', style: 'ice', name: '🧊 冰晶屏障 #1', startM: 388.6, speedMult: 0.98 },
      { id: 's3_b2', type: 'barrier', style: 'ice', name: '🧊 冰晶屏障 #2', startM: 493.2, speedMult: 1.02 },
      { id: 's3_m1', type: 'mud', style: 'snow', name: '❄️ 極地深雪陷落帶', startM: 577.3, endM: 627.3, speedMult: 1.0, severity: 3.7 },
      { id: 's3_g1', type: 'gap', style: 'wood', name: '❄️ 冰川連跳 #1', startM: 1311.4, endM: 1347.4, rampLengthM: 18, rampHeightM: 2.7, speedMult: 1.02 },
      { id: 's3_g2', type: 'gap', style: 'wood', name: '❄️ 冰川大斷崖 #2', startM: 1775, endM: 1815, rampLengthM: 20, rampHeightM: 3.0, speedMult: 1.05, highMult: 1.18, hasHighTrack: true, highTrackY: 5.0, highTrackEndM: 2005 },
      { id: 's3_c1', type: 'collapse', style: 'collapse', name: '❄️ 極地雪崩生死追擊', startM: 1936.4, endM: 2296.4, speedMult: 1.05 },
    ],
    recovery: [[650, 480], [1472.7, 480]],
    gatesM: [636.4, 1368.2, 1909.1],
    sprintsM: [1209.1, 1818.2],
    hdri: 'stage3_glacier.hdr',
    groundTex: 'snow',
    roadRoughness: 0.42, // Cold icy sheen reflecting the winter HDRI!
    roadMetalness: 0.22,
    fogColor: 0xb4cee4,
    fogDensity: 0.0017,
    sunColor: 0xeaf6ff,
    sunIntensity: 2.15,
    sunPos: [-60, 75, 55],
    hemiSky: 0xe8f6ff,
    hemiGround: 0x738fa3,
    // Snow under a bright sky: kept below white, or the slopes, the road and the car wash out.
    exposure: 0.74,
    bloomStrength: 0.16,
    bloomThreshold: 0.96,
    hemiIntensity: 0.6,
    envIntensity: 0.7,
    isNight: false,
    sceneryStyle: 'glacier',
    mechanics: {
      slingshotDraft: true,
      rehitSprints: 2, // Full 2×20s REHIT protocol!
      bossDuel: false,
      chases: 1,
    },
    rivalBaseOffset: [-4, 0, 4, 8, 13],
    // High-speed figure-like alpine ridge with fast double-apex sweepers & icy plunges
    controlPoints: [
      [0, 12, 0], [0, 18, -140], [-75, 28, -265], [15, 42, -370],
      [150, 56, -385], [275, 64, -305], [345, 52, -180], [320, 34, -40],
      [230, 20, 75], [110, 10, 155], [-20, 4, 210], [-155, 6, 185],
      [-255, 10, 95], [-240, 14, -35], [-145, 13, -105], [-55, 12, -55],
    ],
    segments: [
      { id: 's3_ridge',  name: '❄️ 冰脊高速段',   startFrac: 0.0,  endFrac: 0.28, gearRec: '3–4 段', targetBand: [0.90, 1.15], cue: '❄️ 冰原巡航' },
      { id: 's3_summit', name: '🏔️ 雪線雙急彎',   startFrac: 0.28, endFrac: 0.52, gearRec: '5–6 段', targetBand: [0.85, 1.12], cue: '🏔️ 急彎，準備衝刺' },
      { id: 's3_plunge', name: '⚡ 冰川極速俯衝', startFrac: 0.52, endFrac: 0.78, gearRec: '1–2 段', targetBand: [1.00, 1.32], cue: '⚡ 俯衝，拉高轉速' },
      { id: 's3_rehit',  name: '🔥 極光終極衝刺', startFrac: 0.78, endFrac: 1.0,  gearRec: '5–6 段', targetBand: [1.15, 1.55], cue: '🔥 終點衝刺！' },
    ],
  },
  {
    id: 'neon_harbor',
    index: 3,
    name: '🌃 霓虹港灣夜戰',
    subtitle: 'Stage 4 · 高架斷橋飛躍・霓虹屏障・Boss 對決',
    difficulty: '★★★★★',
    laps: 1,
    parkourHazards: [
      { id: 's4_b1', type: 'barrier', style: 'neon', name: '⚡ 霓虹能量牆 #1', startM: 281.8, speedMult: 1.0 },
      { id: 's4_g1', type: 'gap', style: 'wood', name: '🌃 高架斷橋飛躍', startM: 1422.7, endM: 1462.7, rampLengthM: 20, rampHeightM: 2.8, speedMult: 1.05, highMult: 1.2, hasHighTrack: true, highTrackY: 4.8, highTrackEndM: 1662.7 },
      { id: 's4_b2', type: 'barrier', style: 'neon', name: '⚡ 港灣雷射防線', startM: 975, speedMult: 1.06 },
      { id: 's4_c1', type: 'collapse', style: 'collapse', name: '🔥 跨海崩塌大橋決戰', startM: 1911.4, endM: 2311.4, speedMult: 1.08 },
    ],
    recovery: [[672.7, 480], [1609.1, 480]],
    gatesM: [322.7, 1572.7, 2134.1],
    sprintsM: [1345.5, 1927.3],
    hdri: 'stage4_neon.hdr',
    groundTex: 'urban',
    roadRoughness: 0.22, // Wet midnight asphalt reflecting real Shanghai Bund neon HDRI!
    roadMetalness: 0.42,
    fogColor: 0x11172b,
    fogDensity: 0.0028,
    sunColor: 0x7dd3fc,
    sunIntensity: 0.9,
    sunPos: [40, 65, -70],
    hemiSky: 0x4f46e5,
    hemiGround: 0x1e1b4b,
    // Night readability: only true light sources (neon, lamps, HDRI highlights) may bloom.
    // A low threshold or strong bloom turns the whole frame milky white on phone screens.
    exposure: 0.95,
    bloomStrength: 0.26,
    bloomThreshold: 0.95,
    hemiIntensity: 0.55,
    envIntensity: 0.55,
    headlightIntensity: 2.5,
    isNight: true,
    sceneryStyle: 'neon_city',
    mechanics: {
      slingshotDraft: true,
      rehitSprints: 2,
      bossDuel: true, // Apex Boss Pace Car Duel!
      chases: 2,
    },
    rivalBaseOffset: [0, 4, 8, 12, 16],
    // Fast urban street circuit with long harbor straightaways & sweeping viaduct turns
    controlPoints: [
      [0, 0, 0], [0, 0, -160], [35, 3, -310], [140, 8, -395],
      [285, 12, -395], [400, 10, -310], [440, 6, -175], [415, 2, -25],
      [330, 0, 95], [190, 2, 155], [45, 5, 175], [-105, 4, 155],
      [-225, 2, 85], [-260, 0, -45], [-195, 0, -140], [-85, 0, -90],
    ],
    segments: [
      { id: 's4_bund',   name: '🌃 港灣霓虹大直道', startFrac: 0.0,  endFrac: 0.28, gearRec: '4–5 段', targetBand: [0.92, 1.18], cue: '🌃 鎖定 BOSS' },
      { id: 's4_viaduct',name: '⚡ 跨海高架極速彎', startFrac: 0.28, endFrac: 0.56, gearRec: '4–6 段', targetBand: [0.95, 1.22], cue: '⚡ 拉近 BOSS' },
      { id: 's4_tunnel', name: '🔥 都會夜衝直線',   startFrac: 0.56, endFrac: 0.80, gearRec: '5–6 段', targetBand: [1.02, 1.32], cue: '🔥 超車時機！' },
      { id: 's4_final',  name: '👑 午夜冠軍衝線',   startFrac: 0.80, endFrac: 1.0,  gearRec: '6–7 段', targetBand: [1.18, 1.60], cue: '👑 最終衝刺！' },
    ],
  },
];

/**
 * Every course is stretched by this factor; obstacles move with the road but keep their
 * own size (gap width, mud length, ramp). The designs packed an obstacle, its run-up or a
 * cadence gate onto nearly every metre, which left no road for anything else (pickups,
 * chases, plain cruising) and made a stage too short to be part of a workout.
 */
export const COURSE_STRETCH = 2.2;

function shiftHazard(h, startM) {
  const out = { ...h, startM };
  if (h.endM !== undefined) out.endM = startM + (h.endM - h.startM);
  if (h.highTrackEndM !== undefined) out.highTrackEndM = startM + (h.highTrackEndM - h.startM);
  return out;
}

/**
 * A lower-road-only hazard belongs to the bridge above it: it moves with that gap, keeping its
 * offset, so it stays under the bridge. Scaling it on its own would slide it out past the
 * bridge's end and drop riders who took the high route into it.
 */
function coveringGap(h, hazards) {
  const g = hazards.find(
    (x) => x.type === 'gap' && x.highTrackEndM !== undefined && h.startM >= x.endM && h.endM <= x.highTrackEndM
  );
  if (!g) throw new Error(`stretchStage: lower-road hazard ${h.id} is not under any high track`);
  return g;
}

/** Course geometry scales in all three axes, so grades (and the climbs' feel) are unchanged. */
export function stretchStage(stage, k) {
  const hazards = stage.parkourHazards || [];
  const newStart = (h) => Math.round(h.startM * k * 10) / 10;
  return {
    ...stage,
    courseStretch: k,
    recovery: (stage.recovery || []).map(([startM, lenM]) => [startM * k, lenM]),
    gatesM: (stage.gatesM || []).map((m) => m * k),
    sprintsM: (stage.sprintsM || []).map((m) => m * k),
    controlPoints: stage.controlPoints.map(([x, y, z]) => [x * k, y * k, z * k]),
    parkourHazards: hazards.map((h) => {
      if (!h.lowerOnly) return shiftHazard(h, newStart(h));
      const g = coveringGap(h, hazards);
      return shiftHazard(h, newStart(g) + (h.startM - g.startM));
    }),
  };
}

export const STAGES = STAGE_DESIGNS.map((st) => stretchStage(st, COURSE_STRETCH));

export function getStageById(id) {
  return STAGES.find((s) => s.id === id) || STAGES[0];
}

/**
 * Build a closed 3D spline course from a specific Stage configuration.
 */
export function buildStageCourse(stageConfig) {
  const vectors = stageConfig.controlPoints.map(([x, y, z]) => new THREE.Vector3(x, y, z));
  const curve = new THREE.CatmullRomCurve3(vectors, true, 'centripetal', 0.5);
  const totalLength = curve.getLength();

  const _p = new THREE.Vector3();
  const _t = new THREE.Vector3();
  const _up = new THREE.Vector3(0, 1, 0);
  const _right = new THREE.Vector3();
  const sampleTable = buildTrackTable(curve, totalLength, () => new THREE.Vector3());

  function sampleAtDistance(s) {
    const wrapped = ((s % totalLength) + totalLength) % totalLength;
    const frac = wrapped / totalLength;
    sampleTable(wrapped, _p, _t);
    _right.crossVectors(_t, _up).normalize();
    const realUp = new THREE.Vector3().crossVectors(_right, _t).normalize();

    const horiz = Math.max(0.01, Math.hypot(_t.x, _t.z));
    const grade = _t.y / horiz;

    const seg = inRecovery(stageConfig, wrapped) ? RECOVERY_SEGMENT :
      stageConfig.segments.find((g) => frac >= g.startFrac && frac < g.endFrac) ||
      stageConfig.segments[0];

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

  function getUpcomingCue(s, lookaheadMeters = 85) {
    const cur = sampleAtDistance(s).segment;
    const next = sampleAtDistance(s + lookaheadMeters).segment;
    if (next.id !== cur.id) {
      return {
        isTelegraph: true,
        segment: next,
        text: `➡️ 阻力 ${next.gearRec}`,
      };
    }
    return {
      isTelegraph: false,
      segment: cur,
      text: cur.cue,
    };
  }

  return {
    stage: stageConfig,
    curve,
    totalLength,
    sampleAtDistance,
    getUpcomingCue,
  };
}
