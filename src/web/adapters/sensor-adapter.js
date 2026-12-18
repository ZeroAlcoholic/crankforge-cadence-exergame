/**
 * Passive-Safe BLE SensorAdapter v3.4 (Forensics-Hardened).
 *
 * Root-cause fixes after real DA1605 disconnect testing:
 *  - REMOVED intrusive periodic GATT readValue() keepalives/probes during active notifications
 *    (some BLE cadence peripherals / Windows WinRT stacks stall or drop when poked mid-stream!).
 *  - NEVER forcibly calls device.gatt.disconnect() on an already-dropping handle
 *    (prevents 10-20s Windows WinRT handle teardown lockup).
 *  - Fast, clean reconnect directly on `gattserverdisconnected` with exact forensic logging
 *    (uptime before drop, battery %, reconnect latency, exact DOMException message).
 */

import {
  CSC_SERVICE_UUID,
  CSC_MEASUREMENT_UUID,
  parseCscMeasurement,
} from '../signal/csc-parser.js';

const BATTERY_SERVICE_UUID = 0x180f;
const BATTERY_LEVEL_UUID = 0x2a19;

export class SensorAdapter {
  constructor({ onPacket, onStatus, onDisconnect, onReconnect }) {
    this.onPacket = onPacket;
    this.onStatus = onStatus || (() => {});
    this.onDisconnect = onDisconnect || (() => {});
    this.onReconnect = onReconnect || (() => {});

    this.mode = 'none';
    this.device = null;
    this.char = null;
    this.batteryPct = null;

    this.bleConnected = false;
    this.reconnecting = false;
    this.reconnectCount = 0;
    this.connectedAtPerf = 0;
    this.lastBlePacketPerf = 0;
    this.lastPacketIntervalMs = 0;
    this.forensicsLog = [];
    this._reconnectSession = 0;

    // Virtual keyboard crank state
    this._keys = { up: false, down: false, sprint: false };
    this._virtTargetRpm = 0;
    this._virtRevs = 100;
    this._virtTicks = 0;
    this._virtPhase = 0;
    this._virtLastPacketMs = 0;

    // Replay state
    this._replayRows = [];
    this._replayIdx = 0;
    this._replayStartPerf = 0;
    this._replayBasePerf = 0;

    this._onKeyDown = (e) => this._handleKey(e, true);
    this._onKeyUp = (e) => this._handleKey(e, false);
    this._onGattDisconnected = () => this._handleBleDisconnect();
    this._onCharValueChanged = (ev) => {
      const now = performance.now();
      if (this.lastBlePacketPerf > 0) {
        this.lastPacketIntervalMs = Math.round(now - this.lastBlePacketPerf);
      }
      this.lastBlePacketPerf = now;
      const parsed = parseCscMeasurement(ev.target.value);
      if (parsed.valid && parsed.hasCrank) {
        this._pktLogCount = (this._pktLogCount || 0) + 1;
        if (this._pktLogCount <= 3 || this._pktLogCount % 5 === 0) {
          this._log('pkt', `#${this._pktLogCount} rev=${parsed.crankRevs} ticks=${parsed.crankTime1024} iv=${this.lastPacketIntervalMs}ms`);
        }
        this.onPacket({
          crankRevs: parsed.crankRevs,
          crankTime1024: parsed.crankTime1024,
          hostMs: now,
        });
      }
    };
  }

  static isBleSupported() {
    return typeof navigator !== 'undefined' && Boolean(navigator.bluetooth);
  }

  _log(event, detail = '') {
    const entry = {
      at: new Date().toISOString().slice(11, 23),
      event,
      detail,
    };
    this.forensicsLog.push(entry);
    if (this.forensicsLog.length > 50) this.forensicsLog.shift();
    console.info(`[BLE] ${entry.at} ${event} ${detail}`);
    try {
      const host = typeof location !== 'undefined' ? location.hostname : '';
      if (host === 'localhost' || host === '127.0.0.1') {
        fetch('/api/ble-log', {
          method: 'POST',
          headers: { 'Content-Type': 'text/plain' },
          body: `[game] ${event} ${detail}`,
          keepalive: true,
        }).catch(() => {});
      }
    } catch {}
  }

  getBleHealth() {
    return {
      connected: this.bleConnected,
      reconnecting: this.reconnecting,
      reconnectCount: this.reconnectCount,
      batteryPct: this.batteryPct,
      intervalMs: this.lastPacketIntervalMs,
      deviceName: this.device?.name || 'DA1605',
      log: this.forensicsLog,
    };
  }

  async connectBle({ acceptAll = false } = {}) {
    if (!SensorAdapter.isBleSupported()) {
      throw new Error('此瀏覽器不支援 Web Bluetooth（請使用 Chrome 或 Edge 開啟 http://localhost:8080/）');
    }
    this.stop();
    this.onStatus({ mode: 'ble', state: 'connecting', label: '搜尋 DA1605...' });

    const requestOptions = acceptAll
      ? {
          acceptAllDevices: true,
          optionalServices: [CSC_SERVICE_UUID, BATTERY_SERVICE_UUID, 0x180a],
        }
      : {
          filters: [
            { services: [CSC_SERVICE_UUID] },
            { namePrefix: 'Bryton' },
            { namePrefix: 'BRYTON' },
            { namePrefix: 'Cadence' },
            { namePrefix: 'CAD' },
            { namePrefix: 'DA1605' },
          ],
          optionalServices: [CSC_SERVICE_UUID, BATTERY_SERVICE_UUID, 0x180a],
        };

    const device = await navigator.bluetooth.requestDevice(requestOptions);
    if (this.device && this.device !== device) {
      this.device.removeEventListener('gattserverdisconnected', this._onGattDisconnected);
    }
    this.device = device;
    device.removeEventListener('gattserverdisconnected', this._onGattDisconnected);
    device.addEventListener('gattserverdisconnected', this._onGattDisconnected);

    this.mode = 'ble';
    await this._attachGatt(device, true);
  }

  async _attachGatt(device, readBatteryOnce = false) {
    const t0 = performance.now();
    if (this.char) {
      this.char.removeEventListener('characteristicvaluechanged', this._onCharValueChanged);
      this.char = null;
    }

    const server = device.gatt.connected ? device.gatt : await device.gatt.connect();

    // Read battery ONLY once on initial connect (never poke mid-ride!)
    if (readBatteryOnce) {
      try {
        const battSvc = await server.getPrimaryService(BATTERY_SERVICE_UUID);
        const battChar = await battSvc.getCharacteristic(BATTERY_LEVEL_UUID);
        const bv = await battChar.readValue();
        this.batteryPct = bv.getUint8(0);
        this._log('battery', `${this.batteryPct}%`);
      } catch {
        this.batteryPct = null;
      }
    }

    const cscService = await server.getPrimaryService(CSC_SERVICE_UUID);
    const char = await cscService.getCharacteristic(CSC_MEASUREMENT_UUID);
    this.char = char;

    char.removeEventListener('characteristicvaluechanged', this._onCharValueChanged);
    char.addEventListener('characteristicvaluechanged', this._onCharValueChanged);
    await char.startNotifications();

    const now = performance.now();
    this.bleConnected = true;
    this.reconnecting = false;
    this.connectedAtPerf = now;
    this.lastBlePacketPerf = now;
    this._log('connected', `${device.name || 'DA1605'} in ${Math.round(now - t0)}ms`);

    const battNote =
      this.batteryPct !== null
        ? this.batteryPct <= 20
          ? `⚠️ 電量僅 ${this.batteryPct}%（CR2032 偏低易斷線）`
          : `電量 ${this.batteryPct}%`
        : 'BLE 已連線';

    this.onStatus({
      mode: 'ble',
      state: 'connected',
      label: device.name || 'DA1605',
      detail: battNote,
    });
  }

  async _handleBleDisconnect() {
    if (this.mode !== 'ble' || this.reconnecting) return;
    const uptimeSec = this.connectedAtPerf > 0
      ? ((performance.now() - this.connectedAtPerf) / 1000).toFixed(1)
      : '0';
    this._log('disconnected', `after ${uptimeSec}s uptime`);

    this.bleConnected = false;
    this.reconnecting = true;
    const session = ++this._reconnectSession;

    this.onDisconnect(`after_${uptimeSec}s`);
    this.onStatus({
      mode: 'ble',
      state: 'reconnecting',
      label: `斷線（撐了 ${uptimeSec}s）重連中...`,
      detail: '無需點擊，保持踩踏中',
    });

    // 3 backoff reconnect attempts (D18); if still unreachable, release reconnecting state
    // so the manual one-tap reconnect button becomes visible!
    const delays = [500, 1200, 2500];
    for (let attempt = 1; attempt <= delays.length; attempt++) {
      await new Promise((r) => setTimeout(r, delays[attempt - 1]));
      if (this.mode !== 'ble' || !this.device || session !== this._reconnectSession) return;

      try {
        await this._attachGatt(this.device, false);
        this.reconnectCount++;
        this._log('reconnected', `attempt #${attempt}`);
        this.onReconnect();
        return;
      } catch (err) {
        this._log('retry_fail', `#${attempt}: ${err.message}`);
      }
    }

    if (session === this._reconnectSession) {
      this.reconnecting = false;
      this.onStatus({
        mode: 'ble',
        state: 'disconnected',
        label: 'BLE 自動重連失敗',
        detail: '請點擊「手動重連」或輕踩曲柄喚醒 DA1605',
      });
    }
  }

  async manualReconnectBle() {
    this._reconnectSession++;
    this.reconnecting = false;
    if (!this.device) return this.connectBle();
    this.mode = 'ble';
    await this._attachGatt(this.device, false);
    this.reconnectCount++;
    this.onReconnect();
  }

  startKeyboardDemo(initialRpm = 76) {
    this.stop();
    this.mode = 'keyboard';
    this._virtTargetRpm = initialRpm;
    this._virtRevs = 100;
    this._virtTicks = 0;
    this._virtPhase = 0;
    this._virtLastPacketMs = performance.now();

    window.addEventListener('keydown', this._onKeyDown);
    window.addEventListener('keyup', this._onKeyUp);

    this.onPacket({
      crankRevs: this._virtRevs,
      crankTime1024: this._virtTicks,
      hostMs: this._virtLastPacketMs,
    });
    this.onStatus({
      mode: 'keyboard',
      state: 'connected',
      label: '鍵盤模擬模式',
      detail: '↑/W 加速 · ↓/S 減速 · Shift 渦輪衝刺 · Q/E 切阻力',
    });
  }

  setVirtualTargetRpm(rpm) {
    this._virtTargetRpm = Math.max(0, Math.min(145, rpm));
  }

  getVirtualTargetRpm() {
    return this._virtTargetRpm;
  }

  _handleKey(e, isDown) {
    if (e.code === 'ArrowUp' || e.code === 'KeyW') this._keys.up = isDown;
    if (e.code === 'ArrowDown' || e.code === 'KeyS') this._keys.down = isDown;
    if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') this._keys.sprint = isDown;
    if (e.code === 'Space' && isDown) {
      e.preventDefault();
      this._virtTargetRpm = this._virtTargetRpm > 5 ? 0 : 76;
    }
  }

  startReplayJsonl(jsonlText) {
    this.stop();
    const rows = jsonlText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean)
      .map((l) => {
        try { return JSON.parse(l); } catch { return null; }
      })
      .filter((r) => r && r.type === 'csc' && typeof r.rev === 'number');

    if (rows.length < 2) {
      throw new Error('.jsonl 檔案內沒有足夠的 CSC 封包');
    }

    this.mode = 'replay';
    this._replayRows = rows;
    this._replayIdx = 0;
    this._replayStartPerf = performance.now();
    this._replayBasePerf = rows[0].perfMs ?? rows[0].hostMs ?? 0;

    this.onStatus({
      mode: 'replay',
      state: 'connected',
      label: `回放中 (${rows.length} 包)`,
    });
  }

  update(dt, nowMs) {
    if (this.mode === 'keyboard') {
      if (this._keys.sprint) {
        this._virtTargetRpm = Math.min(132, this._virtTargetRpm + 58 * dt);
      } else if (this._keys.up) {
        this._virtTargetRpm = Math.min(125, this._virtTargetRpm + 38 * dt);
      } else if (this._keys.down) {
        this._virtTargetRpm = Math.max(0, this._virtTargetRpm - 40 * dt);
      }

      const rpm = this._virtTargetRpm;
      if (rpm > 0) {
        this._virtPhase += (rpm / 60) * dt;
        while (this._virtPhase >= 1) {
          this._virtPhase -= 1;
          this._virtRevs = (this._virtRevs + 1) & 0xffff;
          const jitter = 1 + (Math.random() - 0.5) * 0.04;
          const periodTicks = Math.round(((60 * 1024) / rpm) * jitter);
          this._virtTicks = (this._virtTicks + periodTicks) & 0xffff;
        }
      }

      if (nowMs - this._virtLastPacketMs >= 950) {
        this._virtLastPacketMs = nowMs;
        this.onPacket({
          crankRevs: this._virtRevs,
          crankTime1024: this._virtTicks,
          hostMs: nowMs,
        });
      }
    } else if (this.mode === 'replay') {
      const elapsed = nowMs - this._replayStartPerf;
      while (this._replayIdx < this._replayRows.length) {
        const row = this._replayRows[this._replayIdx];
        const rowTime = (row.perfMs ?? row.hostMs ?? 0) - this._replayBasePerf;
        if (rowTime > elapsed) break;
        this.onPacket({
          crankRevs: row.rev,
          crankTime1024: row.ticks1024,
          hostMs: nowMs,
        });
        this._replayIdx++;
      }
    }
  }

  stop() {
    this._reconnectSession++;
    window.removeEventListener('keydown', this._onKeyDown);
    window.removeEventListener('keyup', this._onKeyUp);
    if (this.char) {
      this.char.removeEventListener('characteristicvaluechanged', this._onCharValueChanged);
      this.char = null;
    }
    this.mode = 'none';
    this.bleConnected = false;
    this.reconnecting = false;
  }
}
