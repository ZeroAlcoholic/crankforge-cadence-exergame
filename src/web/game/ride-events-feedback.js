/**
 * Connects the ride-event director (ride-events.js) to the game: scoring, combo, toasts,
 * sound, vibration, car paint and the HUD view. Kept out of race-game.js so that file only
 * calls in; every rule about *when* things happen lives in ride-events.js.
 */
import { RideEvents, planRideEvents, hashString, PICKUP_KINDS, PURSUER_EFFORT } from './ride-events.js';
import { recoveryIntervals } from './course-plan.js';
import { nextPaint, paintById } from './collectibles.js';
import { playFeedback } from './feedback-catalog.js';
import { grantBoost } from './earned-boosts.js';
import { powerForPickup, NITRO_GAUGE_GAIN } from './power-ups.js';

/** Each success in a row adds this much to pickup and chase rewards, up to the cap. */
export const COMBO_STEP = 0.1;
export const COMBO_CAP = 10;
const COMBO_MILESTONES = new Set([3, 5, 10]);
const COMBO_FLASH_SEC = 1.6;
const PICKUP_BAND_WIDTH = 0.2;

export function comboMultiplier(combo) {
  return 1 + COMBO_STEP * Math.min(Math.max(0, combo), COMBO_CAP);
}

/** Cadence goal the HUD shows for a pickup kind. */
export function pickupTargetRpm(kind, rpmBase, ease = 1) {
  return PICKUP_KINDS[kind].effort * ease * rpmBase;
}

/**
 * While a pickup is up, its cadence goal becomes the band floor (as a sprint raises the band),
 * so the band hint, FEVER and the pickup bar always agree on what to do.
 */
export function pickupBand(game, band) {
  const p = game.rideEvents?.activePickup;
  if (!p) return band;
  const e = PICKUP_KINDS[p.kind].effort * (game.effortEase ?? 1);
  if (e <= band[0]) return band;
  return [e, Math.max(band[1], e + PICKUP_BAND_WIDTH)];
}

export function startRideEvents(game) {
  const stage = game.currentStage;
  // A different layout every ride: stage, lifetime ride count and position in the session.
  const seed =
    (hashString(stage.id) ^ Math.imul((game.profile.totalRides || 0) + 1, 2654435761) ^ (game.session?.stagesDone || 0)) >>> 0;
  const plan = planRideEvents({
    stageId: stage.id,
    hazards: stage.parkourHazards || [],
    gateDistances: (game.cadenceGates || []).map((g) => g.distanceM),
    recovery: recoveryIntervals(stage),
    sprintStarts: game.rehitTriggers || [],
    lapLen: game.course.totalLength,
    laps: stage.laps || 1,
    seed,
    chaseCount: stage.mechanics.chases || 0,
  });
  game.rideEvents = new RideEvents(plan);
  game.combo = 0;
  game.maxCombo = 0;
  game.comboFlashSec = 0;
  game.haul = {
    flags: 0, medals: 0, paints: 0, paintsUnlocked: [], pickupsMissed: 0,
    chasesTotal: plan.chases.length, chasesEscaped: 0, caught: 0, hoops: 0,
  };
  game.carPaint = game.profile.carPaint || paintById().id;
  game.renderer.setCarPaint?.(paintById(game.carPaint).color);
}

export function noteCombo(game, success) {
  if (!success) {
    game.combo = 0;
    return;
  }
  game.combo += 1;
  game.maxCombo = Math.max(game.maxCombo, game.combo);
  // A milestone flashes on the HUD, not as a toast: the success that caused it always shows
  // its own toast in the same frame and would replace this one.
  if (COMBO_MILESTONES.has(game.combo)) game.comboFlashSec = COMBO_FLASH_SEC;
}

function reward(game, base) {
  const pts = Math.round(base * game.feverTier * comboMultiplier(game.combo));
  game.score += pts;
  return pts;
}

function onPickupCollect(game, p) {
  const k = PICKUP_KINDS[p.kind];
  noteCombo(game, true);
  reward(game, k.points);
  const key = `pickup_${powerForPickup(p.kind)}`;
  if (p.kind === 'flag') {
    game.haul.flags += 1;
    game.powerUps.grant('shield');
    playFeedback(game, key, '🛡️ 護盾！');
  } else if (p.kind === 'medal') {
    game.haul.medals += 1;
    game.powerUps.grant('double');
    playFeedback(game, key, '⭐ 雙倍分數！');
  } else {
    game.nitroGauge = Math.min(1, (game.nitroGauge || 0) + NITRO_GAUGE_GAIN);
    const unlocked = [...(game.profile.paintsUnlocked || []), ...game.haul.paintsUnlocked];
    const { paint, isNew } = nextPaint(unlocked, game.carPaint);
    game.haul.paints += 1;
    // Only a new paint goes on the car: one the rider has chosen stays on.
    if (isNew) {
      game.carPaint = paint.id;
      game.haul.paintsUnlocked.push(paint.id);
      game.renderer.setCarPaint?.(paint.color);
    }
    playFeedback(game, key, isNew ? '🎨 新塗裝！' : '🚀 氮氣充能！');
  }
}

/** Handle one frame of ride events. Call after the player's speed and distance are final. */
export function stepRideEvents(game, dt, grade) {
  if (!game.rideEvents) return;
  game.comboFlashSec = Math.max(0, (game.comboFlashSec || 0) - dt);
  const base = game.profile.rpmBase || 74;
  const events = game.rideEvents.step({
    distanceM: game.totalDistanceM,
    worldSpeedMs: game.worldSpeedMs,
    grade,
    dt,
    running: game.parkourOut?.state === 'running',
    ease: game.effortEase,
    mods: { drafting: game.drafting, feverTier: game.feverTier },
    useShield: () => Boolean(game.powerUps?.consume('shield')),
  });
  for (const ev of events) {
    // A new pickup shows in the HUD bar and on the road; only sound and vibration announce it,
    // so toasts stay for results.
    if (ev.type === 'pickup_spawn') {
      playFeedback(game, 'pickup_spawn');
    } else if (ev.type === 'pickup_collect') {
      onPickupCollect(game, ev.pickup);
    } else if (ev.type === 'pickup_expire') {
      noteCombo(game, false);
      playFeedback(game, 'pickup_expire');
      game.haul.pickupsMissed += 1;
    } else if (ev.type === 'chase_warn') {
      playFeedback(game, 'chase_warn', `${ev.chase.icon} 踩到 ${Math.round(PURSUER_EFFORT * base)} 甩開！`);
    } else if (ev.type === 'chase_start') {
      playFeedback(game, 'chase_start');
    } else if (ev.type === 'chase_close') {
      playFeedback(game, 'chase_close');
    } else if (ev.type === 'chase_shielded') {
      playFeedback(game, 'shield_block', '🛡️ 護盾擋下！');
    } else if (ev.type === 'chase_caught') {
      noteCombo(game, false);
      game.haul.caught += 1;
      game.feverTier = 1;
      game.feverCharge = 0;
      game.nitroGauge = (game.nitroGauge || 0) * 0.5;
      playFeedback(game, 'chase_caught', '💥 被追上！');
    } else if (ev.type === 'chase_end') {
      if (ev.escaped) {
        noteCombo(game, true);
        game.haul.chasesEscaped += 1;
        reward(game, ev.early ? 2000 : 1500);
        grantBoost(game, 2.4);
        playFeedback(game, 'chase_escape', '🏃 甩開了！');
      } else {
        playFeedback(game, 'chase_survived');
      }
    }
  }
  game.audio.setChaseRumble(chaseRumbleLevel(game.rideEvents.activeChase));
}

/** Distance at which the pursuer's rumble starts to be heard. */
const RUMBLE_START_GAP_M = 30;

/** Rumble level 0..1 for the active chase: louder the closer the pursuer is. */
export function chaseRumbleLevel(chase) {
  if (!chase || chase.state !== 'active') return 0;
  return Math.max(0, Math.min(1, 1 - chase.gapM / RUMBLE_START_GAP_M));
}

/** Renderer view of the pursuer, or null when no chase is running. */
export function chaseView(game) {
  const c = game.rideEvents?.activeChase;
  if (!c || c.state !== 'active') return null;
  return { stageId: game.currentStage.id, gapM: c.gapM };
}

/** HUD view of the active pickup and chase. */
export function rideEventsHud(game) {
  const re = game.rideEvents;
  if (!re) return { pickup: null, chase: null, combo: 0, comboFlash: false, comboMult: 1 };
  const base = game.profile.rpmBase || 74;
  let pickup = null;
  const p = re.activePickup;
  if (p) {
    const k = PICKUP_KINDS[p.kind];
    const need = re.requiredSpeed(game.totalDistanceM);
    pickup = {
      kind: p.kind,
      icon: k.icon,
      label: k.label,
      distM: Math.max(0, p.atM - game.totalDistanceM),
      remainingSec: p.remainingSec,
      ratio: p.lifetimeSec > 0 ? p.remainingSec / p.lifetimeSec : 0,
      targetRpm: Math.round(pickupTargetRpm(p.kind, base, game.effortEase)),
      reachable: game.worldSpeedMs >= need,
    };
  }
  let chase = null;
  const c = re.activeChase;
  if (c) chase = { icon: c.icon, name: c.name, state: c.state, gapM: c.gapM, catches: c.catches };
  return { pickup, chase, combo: game.combo, comboFlash: game.comboFlashSec > 0, comboMult: comboMultiplier(game.combo) };
}
