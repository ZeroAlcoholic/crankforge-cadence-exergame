# 跨專案技術對接規格與診斷回饋：Bryton × X-BIKE 互動系統 → Nexus 7 (2013) `K008` Agent

> **文件用途**：本文件由 Bryton × X-BIKE 互動體感系統端產出，供負責 **ASUS Nexus 7 (2013) `K008` (`flo` 32GB)** 診斷與改造的 Coding Agent 作為**架構需求輸入、診斷回饋與決策邊界參考**。
> **參考基準**：[03_master_diagnostic_report.md](../../ref/external/03_master_diagnostic_report.md)（`Tier A` 健康 32GB 機、Android 6.0.1 `MOB30X`、WebView `95.0.4638.74`、`anx7808` SlimPort 存活）。

---

## 一、上游專案現況與硬體約束（Ground Truth）

1. **感測器定案**：**Bryton Smart Cadence（`Model: DA1605`）**，無磁鐵曲柄踏頻感測器，**雙模支援 BLE（GATT CSC `0x1816 / 0x2A5B`）與 ANT+**。
   * 訊號特性：曲柄每轉或約 **1 Hz** 觸發通知（uint16 累計轉數與最後事件時間 1/1024s）；BLE 為 **1:1 獨佔連線**。
2. **載具定案**：傳統家庭摺疊磁控 **X-BIKE**（8 段手動磁控阻力旋鈕、固定式把手、可長時間穩定坐姿與雙手觸控）。
3. **系統演進路線**：
   * **Phase 1（Lv.1–2，近期）**：Windows PC / 現代主機負責連 `DA1605`（Python `bleak`）＋ 驅動客廳大電視主畫面；Nexus 7 負責車把端互動副屏。
   * **Phase 2（Lv.3，中期）**：加入 **ESP32 + AS5600 磁角度感測器**（自動感測 X-BIKE 1–8 段旋鈕），由 ESP32 統一讀取 `DA1605` 與段數，透過區網 HTTP / WebSocket 廣播（可完全免開 PC）。

---

## 二、對 `03_master_diagnostic_report.md` 的分級診斷回饋

針對貴專案實測結果，以下依對 Bryton × X-BIKE 專案的影響程度分級：

| 優先級 | 報告實測項目 | 技術影響與處置建議 |
| :--- | :--- | :--- |
| **`[CRITICAL]`** | **第 0 步：可逆去肥（停用 GMS 風暴）** | **前置硬性阻礙（Blocker）**。目前閒置寫入 `12.3MB/5s`、`IOW=37%`、`loadavg=8.14–13.11`、PC USB 淨放電 `-630mA`。未完成去肥前，任何即時 WebSocket HUD 與觸控互動均會出現卡頓與掉電問題。**要求驗收門檻：`loadavg < 1.5`、`IOW < 3%`、亮屏功耗壓低。** |
| **`[CRITICAL]`** | **原廠 Android 6.0.1（保 SlimPort）vs. 刷 LineageOS 18.1（棄 SlimPort）決策邊界** | **不可逆取捨**。請勿僅因 Bryton 專案需求而逕行刷機破壞 `anx7808` SlimPort：<br>• **保留原廠 Android 6 + 去肥**：已具備 **WebView 95**，**完全足以勝任 Role A（車把觸控副屏）與 Role D（ESP32 區網端）**；同時保留 SlimPort 給其他影音/簡報用途。<br>• **若跨專案綜合決議刷 LineageOS 18.1（無 GApps）**：Bryton 端可額外獲得 **現代瀏覽器 Web Bluetooth（支援 Role B 獨立直連 `DA1605`）、TLS 1.3、以及 Magisk ACC 75% 充電上限（長期固定車把插電護電池）**。 |
| **`[IMPORTANT]`** | **Wi-Fi 2.4GHz → 5GHz 遷移** | 目前 Wi-Fi 連於 `2437MHz`（2.4GHz），與 Bryton `DA1605` BLE 同頻段。騎乘通訊建議優先切換至 **5GHz Wi-Fi**，降低 2.4GHz RF 同頻干擾與 WebSocket 抖動。 |
| **`[IMPORTANT]`** | **亮屏供電平衡（`-630mA` 赤字）與 Qi `[UNVERIFIED]`** | 騎乘模式需螢幕常亮 15–45 分鐘。請在去肥後複測 50–60% 亮度下的 `current_now`（確認 500mA USB 或 2A 充電器是否轉正）。若實體測出 Qi 無線充（`wireless/online=1`）正常，可解鎖「X-BIKE 車把無插拔無線充支架」。 |
| **`[ACCEPTABLE]`** | **強制旋轉鎖定（`user_rotation=2`，180° 倒置）** | **不建議拆機冒險修 ZIF 排線**。X-BIKE 車把固定支架本就需要鎖死單一橫向/倒置方向（避開 Micro-USB 電源線干涉），維持軟體 `settings put system user_rotation` 鎖定即可。 |
| **`[LOW / IGNORE]`** | **前後鏡頭、GPS、NFC、3.5mm 音源、15.9GB 空間** | 本專案均無相依性，不需為 Bryton 專案投入調校成本。 |
| **`[NOT RECOMMENDED]`** | **以 Nexus 7 透過 SlimPort 作為電視端 2.5D/3D 遊戲主機** | 即使 `anx7808` 存活，Adreno 320 + 2GB RAM 渲染 60fps 2.5D 爬坡遊戲並同時處理 BLE/音訊仍偏吃力，且 SlimPort 線材屬孤兒規格。**電視主畫面由 PC／現代手機負責，Nexus 7 專責車把端介面為最佳分工。** |

---

## 三、預期多元應用角色與對應技術需求（Multi-Role Capability Matrix）

為確保 Nexus 7 改造後具備最大泛用性，請依下列四種預期角色保留對應技術能力：

| 角色 | 運作拓撲 | 所需系統能力 | 適用 ROM |
| :--- | :--- | :--- | :--- |
| **Role A（首選主力）：X-BIKE 車把觸控中控台與儀表板** | PC / 電視跑主畫面；Nexus 7 走區網 **5GHz Wi-Fi（或 `adb reverse`）** 連本機 WebSocket | • Chromium **WebView ≥95**（已達標）<br>• 明文區網 `http://` 與 `ws://` 連線（避開 Android 6 憑證過期問題）<br>• 沉浸全螢幕（隱藏導覽列）＋ 亮屏常亮（Keep-Awake）<br>• 10–20Hz DOM/SVG/輕量 Canvas 更新無掉幀 | **原廠 Android 6（去肥）** 或 LineageOS 18.1 |
| **Role B（選配進階）：免電腦獨立 2D 輕量車錶主機** | Nexus 7 直接透過 **BLE Central** 連 `DA1605`，單機顯示踏頻、區間與 2D 簡易挑戰 | • 穩定 Android BLE 4.0 GATT Client 掃描與 Notify (`0x1816 / 0x2A5B`)<br>• 若走純網頁 Web Bluetooth，需較新版 Chromium（LineageOS）；若留 Android 6，需輕量原生殼（WebView + Android `BluetoothGatt` Bridge） | **LineageOS 18.1 較佳**（原廠需原生殼） |
| **Role C（未來硬體協同）：ESP32 + AS5600 區網直連終端** | ESP32 同時讀取 `DA1605` (BLE) 與 AS5600 (1–8 段阻力)，開區網 HTTP/WS；Nexus 7 免開 PC 直接連線 | • 穩定 5GHz/2.4GHz Wi-Fi 自動重連<br>• 低延遲 `ws://<esp32-ip>/ws` 客戶端（與 Role A 完全共用同一前端） | **原廠 Android 6（去肥）** 或 LineageOS 18.1 |
| **Role D（低精力保底）：追劇／電子書同步浮動數據條** | 搭配原專案 `KOReader` 或影音播放在平板/電視進行，透過極簡狀態頁記錄今日保底圈數 | • 極低背景耗電與低記憶體佔用（`<80MB RAM`）<br>• 不觸發 eMMC 密集寫入（快取留 RAM，結算再批次寫入） | **原廠 Android 6（去肥）** 或 LineageOS 18.1 |

---

## 四、請求 Nexus 7 Coding Agent 協助驗證之技術項目

請在完成「第 0 步：可逆去肥」後（維持零破壞原則），協助產出以下實測數據並回報：

1. **去肥後亮屏功耗與熱平衡基準**
   * 條件：去肥完成、Wi-Fi 連線、螢幕常亮（亮度 50% 與 70% 各測 3 分鐘）、開啟一個輕量 15Hz 更新網頁。
   * 回報指標：`loadavg`、`IOW%`、`/proc/diskstats` 5 秒寫入量、電池溫度、`current_now`（於 500mA USB vs 2A AC 充電器下的淨電流）。
2. **WebView 95 / 瀏覽器渲染與通訊驗證**
   * 確認在免刷機狀態下，透過 `adb reverse` 或區網 `http://<lan-ip>:<port>` 開啟含 **ES6 + CSS Grid + WebSocket (`ws://`) + Web Audio API** 的測試頁，無憑證錯誤、無崩潰，且觸控回應延遲 `< 50ms`。
3. **5GHz Wi-Fi 穩定度與 RTT**
   * 切換至 5GHz AP 後，量測區網 `ping` / WebSocket 往復延遲與抖動（目標平均 `< 20ms`，無休眠斷線）。
4. **沉浸 Kiosk 模式控制指令驗證**
   * 驗證可透過 ADB 一鍵切換「騎乘全螢幕常亮模式」與「復原正常模式」：
     * 例如：`settings put global policy_control immersive.full=*`、`svc power stayon usb|ac|true`（或輕量 Kiosk WebView 殼）。
5. **BLE Central 基礎可用性探查（選配，針對 Role B）**
   * 確認 BT HAL (`D8:50:E6:8D:5A:95`) 在去肥後能正常啟用 BLE Scan（無需連線特定感測器，僅確認系統未因停用 GMS 套件而連帶破壞藍牙服務 `com.android.bluetooth`）。
   * **⚠️ 停用套件警告**：執行第 0 步去肥時，請**保留** `com.android.bluetooth`、系統 WebView (`com.google.android.webview` / `com.android.webview`) 與 Wi-Fi/網路堆疊，切勿誤停。

---

## 五、標準化跨裝置通訊介面契約（Interface Contract Preview）

為了讓 Nexus 7 端與 Bryton 主機端（PC 或未來 ESP32）完全解耦，雙方約定透過單一 **LAN WebSocket（JSON）** 溝通：

### 1. 下行遙測流（Host → Nexus 7，節流至 `10–20Hz` 以降低舊機負擔）
```json
{
  "type": "telemetry",
  "ts": 1733920000.125,
  "state": "ACTIVE",
  "rpm_smooth": 76.4,
  "zone": 3,
  "resistance_level": 5,
  "resistance_source": "manual",
  "terrain": { "type": "UPHILL", "slope_pct": 6.5, "next_prompt": "5 秒後轉至 6 段" },
  "event": { "kind": "UPGRADE_CHOICE", "cards": ["渦輪冷卻", "重踩護盾", "雙倍吸金"] }
}
```

### 2. 上行觸控事件（Nexus 7 → Host，事件驅動）
```json
{ "type": "cmd", "action": "SET_RESISTANCE", "level": 6 }
{ "type": "cmd", "action": "SELECT_CARD", "index": 1 }
{ "type": "cmd", "action": "TOGGLE_PAUSE" }
{ "type": "cmd", "action": "EMERGENCY_STOP" }
```

---

## 六、給 Nexus 7 Agent 的決策總結

1. **優先執行「第 0 步：可逆去肥」**（務必保留 `WebView 95` 與 `com.android.bluetooth`），並回報上述 5 項實測指標。
2. **暫緩不可逆刷機（LineageOS）**：在 Bryton 專案視角下，**原廠 Android 6 + 去肥 + WebView 95 已能滿足 90% 的主力需求（Role A / C / D）**；是否刷機放棄 SlimPort，請依使用者對另一專案（影音輸出 vs Home Assistant / Android 11）的優先序決定。
3. **零寫入與護機原則一致**：Bryton 前端將以純 RAM 狀態渲染為主，不會對 Nexus 7 的 eMMC 進行高頻寫入。
