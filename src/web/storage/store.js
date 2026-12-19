/**
 * Lightweight IndexedDB + localStorage fallback store for CRANKFORGE v1.0.
 * Persists:
 *  - Rolling personal cadence baseline (EWMA RPM_base)
 *  - Ride session history (rank, score, grade, distance, sprint peak, CR10, wantAgain)
 *  - Personal bests (PB) & cumulative unlock distance
 *  - JSON backup export
 */

import { mergeCollection } from '../game/collectibles.js';
import { updateStageRecord, topRidesForStage } from '../game/stage-records.js';

const DB_NAME = 'crankforge_db';
const DB_VERSION = 1;
const STORE_PROFILE = 'profile';
const STORE_RIDES = 'rides';
const LS_FALLBACK_KEY = 'crankforge_profile_v1';

const DEFAULT_PROFILE = {
  id: 'default',
  rpmBase: 74,
  totalRides: 0,
  totalKm: 0,
  bestScore: 0,
  bestSprintRpm: 0,
  bestKmh: 0,
  wantAgainYes: 0,
  lastRideAt: null,
  stageRecords: {}, // { [stageId]: { bestGrade, bestScore, bestSec, clears } }
};

function hasIndexedDb() {
  return typeof indexedDB !== 'undefined';
}

export class CrankforgeStore {
  constructor() {
    this._db = null;
  }

  async open() {
    if (this._db) return this._db;
    if (!hasIndexedDb()) return null;

    return new Promise((resolve) => {
      try {
        const req = indexedDB.open(DB_NAME, DB_VERSION);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(STORE_PROFILE)) {
            db.createObjectStore(STORE_PROFILE, { keyPath: 'id' });
          }
          if (!db.objectStoreNames.contains(STORE_RIDES)) {
            db.createObjectStore(STORE_RIDES, { keyPath: 'id', autoIncrement: true });
          }
        };
        req.onsuccess = () => {
          this._db = req.result;
          resolve(this._db);
        };
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
  }

  async getProfile() {
    const db = await this.open();
    if (db) {
      try {
        const val = await new Promise((resolve, reject) => {
          const tx = db.transaction(STORE_PROFILE, 'readonly');
          const req = tx.objectStore(STORE_PROFILE).get('default');
          req.onsuccess = () => resolve(req.result || null);
          req.onerror = () => reject(req.error);
        });
        if (val) return { ...DEFAULT_PROFILE, ...val };
      } catch {}
    }

    try {
      const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(LS_FALLBACK_KEY) : null;
      if (raw) return { ...DEFAULT_PROFILE, ...JSON.parse(raw) };
    } catch {}
    return { ...DEFAULT_PROFILE };
  }

  async saveProfile(profile) {
    const merged = { ...DEFAULT_PROFILE, ...profile, id: 'default' };
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(LS_FALLBACK_KEY, JSON.stringify(merged));
      }
    } catch {}

    const db = await this.open();
    if (!db) return merged;

    return new Promise((resolve) => {
      try {
        const tx = db.transaction(STORE_PROFILE, 'readwrite');
        tx.objectStore(STORE_PROFILE).put(merged);
        tx.oncomplete = () => resolve(merged);
        tx.onerror = () => resolve(merged);
      } catch {
        resolve(merged);
      }
    });
  }

  async recordRide(ride) {
    const entry = {
      at: new Date().toISOString(),
      ...ride,
    };

    const profile = await this.getProfile();
    const prevBestScore = profile.bestScore || 0;
    const isNewPb = !entry.simulated && (entry.score || 0) > prevBestScore && prevBestScore > 0;

    // Simulated rides (keyboard, replay) are not the rider's legs: they set no records.
    const stageRecords = { ...(profile.stageRecords || {}) };
    let stageResult = null;
    if (entry.stageId && !entry.simulated) {
      const up = updateStageRecord(
        stageRecords[entry.stageId],
        { grade: entry.grade, score: entry.score || 0, sec: entry.sec, medal: entry.medal ?? null, ghost: entry.ghost ?? null },
        entry.courseVersion
      );
      stageRecords[entry.stageId] = up.record;
      stageResult = { ...up, record: { ...up.record, ghost: undefined } };
    }
    // The ghost trace lives in the stage record only, not in every history entry.
    delete entry.ghost;

    const nextProfile = {
      ...profile,
      rpmBase: entry.nextRpmBase || profile.rpmBase,
      totalRides: (profile.totalRides || 0) + 1,
      totalKm: Number(((profile.totalKm || 0) + (entry.distanceKm || 0)).toFixed(2)),
      bestScore: entry.simulated ? prevBestScore : Math.max(prevBestScore, entry.score || 0),
      bestSprintRpm: entry.simulated ? profile.bestSprintRpm || 0 : Math.max(profile.bestSprintRpm || 0, entry.sprintRawAvg || 0),
      challengeStars: (profile.challengeStars || 0) + (entry.simulated ? 0 : entry.challengeStars || 0),
      bestKmh: entry.simulated ? profile.bestKmh || 0 : Math.max(profile.bestKmh || 0, entry.maxSpeedKmh || 0),
      lastRideAt: entry.at,
      stageRecords,
      ...(entry.collect ? mergeCollection(profile, entry.collect) : {}),
    };
    await this.saveProfile(nextProfile);

    let rideId = null;
    const db = await this.open();
    if (db) {
      rideId = await new Promise((resolve) => {
        try {
          const tx = db.transaction(STORE_RIDES, 'readwrite');
          const req = tx.objectStore(STORE_RIDES).add(entry);
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => resolve(null);
        } catch {
          resolve(null);
        }
      });
    }

    return { rideId, profile: nextProfile, isNewPb, stageResult, medal: entry.simulated ? null : entry.medal ?? null };
  }

  /** This stage's top rides (stage-records.topRidesForStage); [] without IndexedDB. */
  async topRides(stageId, version, n = 5) {
    const db = await this.open();
    if (!db) return [];
    const rides = await new Promise((resolve, reject) => {
      const req = db.transaction(STORE_RIDES, 'readonly').objectStore(STORE_RIDES).getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(new Error(`ride history read failed: ${req.error?.message || 'unknown'}`));
    });
    return topRidesForStage(rides, { stageId, version, n });
  }

  async updateRideFeedback(rideId, patch) {
    if (patch.wantAgain === true) {
      const p = await this.getProfile();
      await this.saveProfile({ ...p, wantAgainYes: (p.wantAgainYes || 0) + 1 });
    }
    if (!rideId) return;
    const db = await this.open();
    if (!db) return;

    return new Promise((resolve) => {
      try {
        const tx = db.transaction(STORE_RIDES, 'readwrite');
        const store = tx.objectStore(STORE_RIDES);
        const getReq = store.get(rideId);
        getReq.onsuccess = () => {
          const rec = getReq.result;
          if (rec) store.put({ ...rec, ...patch });
        };
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
  }

  async exportAllJson() {
    const profile = await this.getProfile();
    let rides = [];
    const db = await this.open();
    if (db) {
      rides = await new Promise((resolve) => {
        try {
          const tx = db.transaction(STORE_RIDES, 'readonly');
          const req = tx.objectStore(STORE_RIDES).getAll();
          req.onsuccess = () => resolve(req.result || []);
          req.onerror = () => resolve([]);
        } catch {
          resolve([]);
        }
      });
    }
    return JSON.stringify({ exportedAt: new Date().toISOString(), profile, rides }, null, 2);
  }
}

/**
 * Compute next Zeigarnik unlock milestone from cumulative km.
 */
export function getUnlockMilestone(totalKm) {
  const milestones = [
    { km: 5, title: '🌅 黃金海岸塗裝' },
    { km: 15, title: '🌌 暮光霓虹超跑' },
    { km: 35, title: '🏔️ 阿爾卑斯 KOM 冠軍徽章' },
    { km: 75, title: '⚡ 傳奇光輪引擎' },
    { km: 150, title: '👑 CRANKFORGE 環法大師' },
  ];
  for (const m of milestones) {
    if (totalKm < m.km) {
      return {
        nextTitle: m.title,
        targetKm: m.km,
        currentKm: totalKm,
        pct: Math.min(100, Math.round((totalKm / m.km) * 100)),
        remainingKm: Math.max(0, Number((m.km - totalKm).toFixed(1))),
      };
    }
  }
  return {
    nextTitle: '👑 全里程解鎖達成',
    targetKm: totalKm,
    currentKm: totalKm,
    pct: 100,
    remainingKm: 0,
  };
}
