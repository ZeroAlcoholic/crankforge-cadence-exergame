# 腳踏車與踏頻感測器深度改造調研報告

> **基礎銜接**：本報告承接既有文件 [bryton_cadence_interactive_cycling_research.pdf](../../ref/bryton_cadence_interactive_cycling_research.pdf)（實體設備研究 03），將調研範圍由「單顆 Bryton BLE 踏頻器接 PC 玩簡易遊戲／投影」，全面擴展至**硬體改裝光譜、協定橋接生態、六大應用領域、可複用參考技術架構與分階段實作路線圖**。

---

## 研究總覽與核心結論

| 維度 | 核心發現與建議 |
| :--- | :--- |
| **改造光譜** | 從「零改裝純軟體」到「馬達自動阻力改裝（SmartSpin2k）」共有四個層級，**不必一次到位**；用對中間層架構即可讓既有 Bryton 踏頻器無縫銜接後續硬體升級。 |
| **最大瓶頸與解法** | BLE 感測器多為 **1:1 獨佔連線**、更新率約 **1 Hz**，且許多遊戲不支援「兩支手把混用」。解法是在軟體端建立**單一中繼 Hub（一對多廣播 + 手把合併）**，或改用 **ESP32 獨立硬體橋接盒**。 |
| **最具性價比的升級順序** | 1. **純軟體 Hub**（解鎖 PC 遊戲、追劇控制、副屏、聲光） → 2. **把手按鍵 / 轉向**（ESP32 或藍牙鍵，解鎖完整操控） → 3. **環境連動**（智慧風扇 / 燈效） → 4. **阻力感測或 SmartSpin2k 馬達改裝**（升級真智慧訓練台）。 |
| **最容易忽略的高價值應用** | 除了自製小遊戲，**「追劇防拖延控制（Cycflix 現代版）」**、**「ESP32 模擬 Switch 手把玩瑪利歐賽車」**、**「智慧調速風扇（Homewind）」** 與 **「街景／復健雙任務」** 都是實用度極高且極易長期使用的方向。 |

---

## 一、各式改造方法全景（四大層級 × 14 種路線）

### 層級 A：純軟體／零硬體侵入（僅使用現有 Bryton 踏頻器）

不需要動烙鐵或改裝車體，核心價值在於「把單一 BLE CSC 訊號翻譯成各式作業系統與平台認得的標準輸入」。

| 編號 | 改造路線 | 核心機制 | 代表開源專案 / 工具 | 適合場景與限制 |
| :--- | :--- | :--- | :--- | :--- |
| **A1** | **虛擬手把＋手把合併 (Controller Merging)** | Python `bleak` + `pycycling` 讀取 BLE，透過 `vgamepad`（ViGEmBus）輸出虛擬 Xbox 360 手把；同時攔截實體手把輸入，**合併為單一虛擬手把**（踏頻取代 RT 油門，原手把負責轉向與按鍵）。 | `DeckDeFrance` (`sukolupo/deckdefrance`)、`Bike2Game`、`pycycling` | **解決多數 PC 遊戲不認雙手把的痛點**。適用賽車、開放世界、騎車遊戲。 |
| **A2** | **虛擬功率／虛擬訓練台橋接 (Virtual Power / FTMS / DIRCON)** | 以 RPM（或 RPM＋速度）套用功率曲線，對外廣播標準 **BLE FTMS (`0x1826`)**、**CPS (`0x1818`)** 或 **Wahoo DIRCON（TCP/mDNS）**。 | `QZ (qdomyos-zwift)`、`vpower` (`oldnapalm/vpower`)、`NordicFTMS` | 讓僅有踏頻器的車也能接入要求功率計的平台（Zwift、MyWhoosh、Incyclist、GTBikeV）。數值為估算，不適合競技比賽。 |
| **A3** | **追劇／影音防拖延控制器 (Pedal-to-Watch)** | 監聽 RPM，低於門檻持續 N 秒即透過 Windows Media Session API 或瀏覽器擴充功能（WebSocket）**自動暫停 Netflix / YouTube、畫面變暗或降音量**。 | `Cycflix` (`Roboro/Cycflix`，原版為 Arduino，可改純 BLE) | **日常黏著度最高**的實用改造，幾乎零學習成本。 |
| **A4** | **Web Bluetooth / 街景跨平台直連** | 瀏覽器直接連線 BLE CSC，免安裝程式；可搭配 Google Street View API 或本機影片控速。 | `GPedal` (`chadj/gpedal`)、`PedalScape` | 跨 Windows / Mac / Android / Chromebook；缺點是無法直接輸出系統級遊戲手把訊號。 |

---

### 層級 B：外掛模組與獨立硬體橋接（免拆車、即插即用擴充）

在不動原車機構的前提下，透過低成本微控制器（ESP32）與外掛感測器，突破 PC 限制並補足「轉向、按鍵、環境回饋」。

| 編號 | 改造路線 | 核心機制 | 代表開源專案 / 硬體 | 適合場景與限制 |
| :--- | :--- | :--- | :--- | :--- |
| **B1** | **獨立硬體轉接盒 (BLE-to-USB / BLE HID Dongle)** | 用一顆 **ESP32-S3** 或 **ESP32 + Bluepad32**：一端當 BLE Client 連 Bryton，另一端模擬 **USB 鍵盤/搖桿** 或 **Nintendo Switch Pro 藍牙手把**。 | `Bluepad32` (`bluepad32/bluepad32`)、ESP32-S3 TinyUSB HID | **完全免裝 PC 驅動**，可直接插上 **Nintendo Switch（瑪利歐賽車）、Steam Deck、PS/Xbox（搭配轉接器）、平板**。 |
| **B2** | **把手轉向改造 (DIY Steering)** | **三種實作**：① 龍頭裝電位器／磁編碼器 + ESP32 模擬 Elite Sterzo BLE 協定；② 把手放手機用陀螺儀走 UDP（或 ESP32 + MPU6050）；③ 攝影機 + MediaPipe 偵測身體左右傾斜。 | `zwift-steering-esp32` (`gertvantslot/zwift-steering-esp32`) | ① 最精準且支援 Zwift 原生轉向；②③ 適合**車把不能轉動的固定飛輪車**。 |
| **B3** | **把手按鍵與虛擬變速 (Controls & Virtual Shifting)** | 透過開放協定把廉價藍牙自拍器、藍牙媒體鍵、手把微動開關、遊戲手把或既有電變（Di2/AXS）映射成**虛擬變速、煞車、選路、遊戲按鍵**。 | `BikeControl`（原 `SwiftControl` / `OpenBikeControl/bikecontrol`）、`QZ` | 補足單純踏頻無法做到「瞬間觸發／急停／選單確認」的短板。 |
| **B4** | **智慧風扇與空間 IoT 連動 (Smart Pain Cave)** | ESP32 直連 BLE 踏頻／心率，無段控制風扇轉速（DIY 版 Wahoo Headwind）；或透過 **ESPHome BLE Proxy** 接入 **Home Assistant** 與 **WLED** 燈條。 | `Homewind` (`homewind.io`)、ESPHome、WLED | **體感提升極大**（踩越快風越大、燈光隨區間變色）；Homewind 還可兼任 BLE Bridge 解決 Apple TV 連線數上限。 |

---

### 層級 C：傳統健身車／飛輪車深度感測改造（半侵入／侵入式）

若現有的是傳統室內飛輪車或磁控健身車，可進一步取得「高更新率、正反轉方向、真實阻力與功率」。

| 編號 | 改造路線 | 核心機制 | 代表開源專案 / 元件 | 適合場景與限制 |
| :--- | :--- | :--- | :--- | :--- |
| **C1** | **高解析度轉速與正反轉感測** | 讀取原車磁簧開關（Reed Switch）或加裝霍爾感測器（A3144）／光學槽型感測器（LM393）／旋轉編碼器至 ESP32，輸出標準 BLE FTMS 或高速 Serial/UDP。 | `ESP32-FTMS-Bike` (`Rafaday/ESP32-FTMS-Bike`) | 飛輪裝多顆磁鐵或編碼器可**突破 1Hz 限制**並**辨識倒踩**，適合節奏遊戲與時間軸倒帶。 |
| **C2** | **飛輪阻力感測改造** | 在阻力旋鈕加裝電位器／旋轉編碼器，或在磁控煞車連桿旁裝設 **VL53L0X（ToF 雷射測距）** 或線性霍爾感測器，將「轉速 × 阻力位置」查表換算成較準確的功率。 | ESPHome 自訂設定、VL53L0X + ESP32 | 解決「同 RPM 不同阻力無法區分強度」的問題；需針對自家車型做一次校準查表。 |
| **C3** | **DIY 曲柄應變規功率計** | 在曲柄正反面貼上 4 片應變規組成惠斯登電橋，透過 **HX711** 放大器接 ESP32，廣播標準 BLE Cycling Power Service (`0x1818`)。 | `cycling-power-meter` (`btotr/cycling-power-meter`)、`ble-ftms` (`kswiorek/ble-ftms`) | 硬核硬體路線；貼片膠合、溫度漂移與砝碼校準門檻高，僅推薦對電子製作有興趣者嘗試。 |

---

### 層級 D：雙向回饋與全智慧訓練台改造（閉環控制）

從「車控制軟體」進化為「軟體反過來控制車的阻力」，實現真正的上坡變重、下坡變輕與 ERG 訓練模式。

| 編號 | 改造路線 | 核心機制 | 代表開源專案 | 適合場景與限制 |
| :--- | :--- | :--- | :--- | :--- |
| **D1** | **馬達自動阻力改裝 (Motorized Resistance)** | 在普通飛輪車阻力旋鈕套上 3D 列印轉接座，由 **NEMA 17 步進馬達 + TMC2225 + ESP32** 自動旋轉旋鈕，完整支援 **BLE FTMS（自動坡度＋ERG 模式）**。 | `SmartSpin2k` (`doudar/SmartSpin2k`) | **把平價飛輪車直接升級成高階智慧訓練台的最強開源方案**；需 3D 列印與基礎組裝。 |
| **D2** | **封閉品牌健身車解鎖橋接** | 針對 Peloton、Flywheel、Keiser、Echelon、Domyos 等封閉協定車款，以 Raspberry Pi 或手機 App 攔截車端串列／BLE 資料，轉譯為開放 FTMS／ANT+。 | `Gymnasticon`、`QZ (qdomyos-zwift)` | 保留舊車硬體並脫離高價月費綁定。 |

---

## 二、六大多元應用方向與落地情境

跳脫「只做一個小遊戲」的框架，以下六大領域皆可共用同一套底層感測與事件架構：

### 1. 現成 PC / 家用主機遊戲改造（最快的成就感）
* **開放世界騎乘**：**GTBikeV**（在 *GTA V* 洛杉磯街頭真實騎車，支援 GPX 路線、坡度回饋與 Strava 上傳）、**BikeBinderVR**（控制 *Riders Republic* 等極限運動遊戲）。
* **賽車與競速**：用 `vgamepad` 把踏頻映射到油門（RT 類比軸），搭配原手把轉向，直接玩 *Forza Horizon*、*ETS2（歐卡）* 或 *Assetto Corsa*。
* **任天堂 Switch 連動**：用 ESP32 + `Bluepad32` 模擬 Switch Pro Controller，踩踏控制 *瑪利歐賽車 8* 加速（A 鍵或右類比），右手握 Joy-Con 轉向與丟道具。
* **開放世界探索／步行模擬**：*Minecraft*、*Skyrim*、*Death Stranding*，以踏頻區間決定「停止／行走／衝刺」。

### 2. 免費開源虛擬騎乘與街景環遊世界
* **Incyclist**（免費開源，支援實景影片 RLV、Google 街景與 GPX 路線）。
* **GPedal**（網頁版 Google Street View 騎乘）。
* **MyWhoosh**（免費 3D 虛擬騎乘平台；若僅有 Bryton 踏頻器，搭配層級 A2 的虛擬功率橋接器即可進入騎乘）。

### 3. VR / MR 混合實境騎乘
* **Quest 3 / Pico 4 獨立頭顯**：利用頭顯內建瀏覽器的 WebXR + Web Bluetooth，或 Unity/Godot 自製 **MR Passthrough（透視混合實境）** 場景——看得到真實客廳與車把，同時眼前浮現虛擬賽道、數據 HUD 或懸浮目標，大幅降低 VR 暈眩感。
* **PC VR 移動驅動**：將踏頻映射為 OpenVR / SteamVR 搖桿前進量，在 VR 開放世界內用騎車代替推搖桿移動。

### 4. 生活駭客、追劇防拖延與智慧家居（最容易養成每日習慣）
* **追劇／YouTube 踩踏鎖（Cycflix 現代版）**：設定目標區間（例如 60 RPM），停踩 3 秒後畫面漸暗、5 秒後自動暫停，踩起來 1 秒內恢復播放；另設「喝水暫停鍵」避免干擾。
* **智慧調速風扇（Homewind / MQTT）**：依踏頻或心率無段調整風扇檔位，踩越快風越強，體感最直接。
* **辦公桌下踏板機（Under-desk Bike）整合**：結合番茄鐘（Pomodoro）與 Home Assistant，自動統計每日專注騎乘時間、卡路里與里程到 Grafana 儀表板。

### 5. 互動藝術、音樂創作與空間聲光裝置
* **MIDI 音樂控制器**：將 RPM 轉為 **MIDI CC** 送入 Ableton Live / VCV Rack / Sonic Pi。例如：踏頻越高，低通濾波器（Low-pass Filter）越開、自動疊加鼓組與貝斯音軌（Stem Mixing），把騎車變成即時 DJ 演出。
* **空間光影跑馬燈（WLED）**：沿著牆面或地板鋪設可定址 LED 燈條（WS2812B），踩踏讓光點往前衝刺，支援「幽靈車（Ghost Pacer）」光點陪跑或雙人競速。
* **TouchDesigner / Godot 動態畫布**：如既有報告中的 *cyclescape* 與 *Data Ride*，以「區間穩定度」而非瞬時速度觸發視覺演化。

### 6. 復健、銀髮樂齡與雙任務認知訓練（Dual-Task Exergaming）
* 臨床研究（如 CyberCycle、iPACES）指出，**「低強度穩定踩踏＋同步認知任務」**對長輩執行功能與復健效果優於單純運動。
* **低成本 DIY 方案**：Bryton 踏頻器 + 大電視／舊平板，設計「維持輕鬆節奏（如 45–60 RPM）前進，同時在螢幕上做紅綠燈煞車反應、記憶配對、或漫遊家鄉 Google 街景」，並加入過速提醒與防疲勞機制。

---

## 三、參考技術架構

### 架構一：PC 端「解耦式四層事件匯流排」架構（最推薦作為軟體開發主幹）

**設計原則**：
1. **單一 BLE 連線，多端同時消費**：解決 Bryton BLE 1:1 獨佔問題，讓遊戲、副螢幕、追劇外掛、燈條與資料記錄同時收到同一份資料。
2. **硬體與應用徹底解耦**：今天用 Bryton BLE，明天換 ANT+、ESP32 或純鍵盤模擬器，上層遊戲與應用**一行程式碼都不用改**。
3. **內建錄製與回放（Record & Replay）**：把真機騎乘資料錄成 JSONL，開發階段不必每次上車踩就能做自動化測試。

```mermaid
flowchart LR
    subgraph L1["Layer 1: 感測與輸入適配層 (Adapters)"]
        S1["Bryton BLE CSC (Bleak)"]
        S2["ANT+ USB / ESP32 Serial"]
        S3["轉向 / 按鍵 / 手機陀螺儀"]
        S4["模擬器 / JSONL 錄製回放"]
    end

    subgraph L2["Layer 2: 訊號處理與狀態機核心 (Telemetry Engine)"]
        P1["CSC 解碼 & uint16 回繞處理"]
        P2["停踩衰減 Watchdog 狀態機"]
        P3["EMA 平滑濾波 & 區間穩定度偵測"]
        P4["虛擬速度 / 虛擬功率估算模型"]
    end

    subgraph L3["Layer 3: 本機事件匯流排 (Event Bus)"]
        BUS["統一標準化 Telemetry Stream (10-60Hz)"]
    end

    subgraph L4["Layer 4: 可插拔輸出外掛 (Output Sinks)"]
        O1["vgamepad / ViGEmBus (手把合併 -> PC 遊戲)"]
        O2["WebSocket / HTTP (追劇外掛 / 舊平板副屏 / Web 遊戲)"]
        O3["UDP / OSC (Godot / Unity / TouchDesigner)"]
        O4["MIDI / MQTT / WLED (Ableton / 智慧風扇 / 燈條)"]
        O5["BLE FTMS / DIRCON (Zwift / MyWhoosh / Incyclist)"]
    end

    S1 & S2 & S3 & S4 --> P1
    P1 --> P2 --> P3 --> P4 --> BUS
    BUS --> O1 & O2 & O3 & O4 & O5
```

#### 統一 Telemetry 資料格式建議（JSON Schema 範例）
```json
{
  "ts": 1733920000.125,
  "source": "bryton_ble_csc",
  "state": "ACTIVE",
  "rpm_raw": 82.4,
  "rpm_smooth": 80.1,
  "crank_revs": 1420,
  "zone": 3,
  "steadiness": 0.92,
  "virtual_speed_kph": 26.5,
  "virtual_power_w": 165,
  "steering": -0.15,
  "buttons": { "brake": false, "shift_up": false, "action": false }
}
```
> **關鍵設計**：Layer 2 內部以固定頻率（例如 30Hz 或 60Hz）推送 `rpm_smooth` 與衰減後的數值給 Layer 3，即使底層 Bryton 每 1 秒才送一次 BLE 封包，所有下游應用（遊戲油門、動畫、燈條）依然能獲得絲滑的連續曲線。

---

### 架構二：獨立硬體橋接盒架構（跨主機／免驅動方案）

當目標裝置是 **Nintendo Switch、Steam Deck、電視盒、公司鎖定權限的電腦（不能裝 ViGEmBus 驅動）** 時，改用 ESP32 獨立硬體架構：

```mermaid
flowchart LR
    B["Bryton Smart Cadence (BLE CSC)"] -- "BLE Central" --> ESP["ESP32-S3 / ESP32 (雙角色或 USB-HID)"]
    BTN["把手微動按鍵 / 轉向電位器"] -- "GPIO / ADC" --> ESP
    ESP -- "USB HID (鍵盤/搖桿)" --> PC["Windows / Mac / Steam Deck (免驅動)"]
    ESP -- "BT HID (Bluepad32)" --> SW["Nintendo Switch / 手機 / 平板"]
    ESP -- "Wi-Fi UDP / HTTP" --> IOT["WLED 燈條 / Homewind 風扇 / Home Assistant"]
```

| 比較項目 | 架構一：PC Python 中繼 Hub | 架構二：ESP32 獨立硬體盒 |
| :--- | :--- | :--- |
| **開發速度與除錯** | 極快（Python、即時 log、易做 UI 與錄製回放） | 中等（需 C++/Arduino/ESP-IDF 燒錄與除錯） |
| **適用終端** | Windows / Linux / Mac PC、區網副屏 | **任何支援 USB/藍牙手把的裝置（含 Switch）** |
| **驅動依賴** | 虛擬手把需裝 ViGEmBus | **完全免驅動** |
| **無線電穩定度** | 仰賴 PC 藍牙網卡（偶有干擾） | 注意：單顆 ESP32 同時跑 BLE Client + BT Classic HID 需謹慎排程；**建議用 ESP32-S3 走 BLE 收 + USB HID 出**最穩定 |

---

## 四、關鍵工程細節與實戰避坑指南

1. **手把合併（Controller Merging）的必要性**
   * 多數 PC 賽車／動作遊戲一次只會鎖定「一支手把」作為玩家 1 輸入。若踏頻輸出成「虛擬手把 2」，實體手把 1 往往會失效。
   * **解法**：中繼程式使用 `inputs` / `pygame` / `HidHide`（隱藏實體手把避免雙重輸入）讀取實體手把全部按鈕與左搖桿，僅將右扳機（RT）替換成踏頻映射值，再統一經由 `vgamepad` 輸出為單一虛擬 Xbox 360 手把。
2. **BLE 1:1 獨佔 vs ANT+ 廣播**
   * Bryton Smart Cadence 為雙模（BLE + ANT+）。BLE 連線後手機 App（如 Bryton Active / Zwift）若在背景自動搶連，PC 端就會掃不到或連不上；**實測前務必關閉手機藍牙或取消自動配對**。
   * 若未來有多裝置同時獨立接收需求（例如車錶＋PC＋風扇），**ANT+ 天生支援一對多廣播**，PC 端補一支約 NT$300–500 的 ANT+ USB Dongle 往往比處理 BLE 多重代理更省心。
3. **1Hz 訊號的「手感設計法則」**
   * 不要拿 1Hz 踏頻去做「音遊精準打擊」或「躲避高速子彈」。
   * 正確映射方式：**目標區間維持（Zone Holding）**、**緩動追蹤（Target + Lerp/Spring）**、**累計積分（距離／充能）**、**連續參數調變（油門／音量／濾波／風速）**。
4. **安全與防暴衝機制（Failsafe Watchdog）**
   * 若踏頻器休眠、斷線或電池沒電，最後收到的封包可能停留在 `90 RPM`。
   * 務必在核心引擎強制實作 **Data Age Watchdog**：超過 `2.5–3.0 秒` 無新曲柄事件即進入 `COASTING` 線性衰減歸零；BLE 斷線事件觸發時於 `0.5 秒` 內強制歸中立，避免遊戲角色或賽車失控暴衝。
5. **虛擬功率的合理期待**
   * 只靠踏頻（無阻力感測）推算的功率屬於「線性／多項式假設值」（例如 `P = a * RPM^2 + b * RPM`），適合單機遊戲、街景與個人娛樂，但不具備運動科學精準度；若要追求真實訓練數據，應進入層級 C2（加阻力感測）或層級 D1（SmartSpin2k）。

---

## 五、接下來的改造方向建議與分階段路線圖

### 依你的核心興趣，快速選定第一條改造路線

| 如果你最想獲得的是…… | 建議優先路線 | 第一步最小可行驗證 (MVP) |
| :--- | :--- | :--- |
| **馬上能每天用、最容易堅持運動** | **A3 追劇防拖延 + B4 智慧風扇** | Python `bleak` 讀 Bryton → 低於 55 RPM 發送 Windows 媒體暫停鍵。 |
| **用腳踏車玩現成 PC 大作 / Switch** | **A1 手把合併**（PC）或 **B1 ESP32-S3 USB HID**（Switch/免驅） | Python `bleak` + `vgamepad` 把 RPM 映射到 Xbox RT 軸，開賽車遊戲實測。 |
| **打造專屬互動遊戲／投影／聲光作品** | **架構一 Hub + Godot / TouchDesigner / WLED** | 先寫出標準化 Telemetry Hub + 錄製回放器，再接 Godot UDP 或 WLED HTTP API。 |
| **把現有普通飛輪車升級成真智慧訓練台** | **C1/C2 感測改造 → D1 SmartSpin2k** | 先用 ESP32 跑 `ESP32-FTMS-Bike` 接上免費的 Incyclist / MyWhoosh，再評估加裝步進馬達。 |

### 建議的四階段演進路線圖（避免重工）

* **Phase 0：真機驗收與資料錄製（1–2 小時）**
  * 用現有 Bryton 踏頻器在 Windows 上跑一支最小 Python `bleak` 腳本，驗證：**喚醒 → 掃描 → 訂閱 `0x2A5B` → 印出實際通知間隔（ms）與 RPM**。
  * 錄製 3 段真實騎乘資料（慢踩、快踩、急停、斷線）存成 `.jsonl`，作為後續所有專案的離線測試集。
* **Phase 1：建立核心 Telemetry Hub（1 個週末）**
  * 實作「架構一」的 Layer 1–3（含 `uint16` 回繞、Watchdog 歸零、EMA 平滑、鍵盤模擬模式），先掛載 **1 個最想用的 Output Sink**（例如 `vgamepad` 或「追劇暫停器」或 `WebSocket` 副屏）。
* **Phase 2：補足操作自由度與環境回饋（依需求擴充）**
  * 加上**把手按鍵**（藍牙媒體鍵或 ESP32 按鈕）與**轉向**（手機陀螺儀 / 電位器 / 身體傾斜），解除「只能前進不能轉彎與互動」的限制；可同步接入 **WLED** 或 **智慧風扇** 提升沉浸感。
* **Phase 3：進階硬體化或閉環阻力（長期升級）**
  * 若要脫離 PC 接 Switch/平板，將核心邏輯移植到 **ESP32-S3（USB HID / Bluepad32）**；若想玩真實坡度與訓練課表，導入 **SmartSpin2k** 步進馬達改造。

---

## 六、已驗證開源專案與技術資源索引

| 專案名稱 | 類型 | 網址 / Repository | 核心用途 |
| :--- | :--- | :--- | :--- |
| **pycycling** | Python 函式庫 | `zacharyedwardbull/pycycling` | 封裝 Bleak 解析 BLE CSC / CPS / FTMS 封包 |
| **DeckDeFrance** | PC 遊戲橋接 | `sukolupo/deckdefrance` | FastAPI + Bleak + vgamepad（含手把合併參考） |
| **BikeControl (SwiftControl)** | 控制器橋接 | `OpenBikeControl/bikecontrol` | 把各式藍牙按鈕、手把、電變轉成騎乘控制與虛擬變速 |
| **QZ (qdomyos-zwift)** | 萬用協定橋接 | `cagnulein/qdomyos-zwift` | 舊車／封閉車款橋接、虛擬變速、Wahoo DIRCON 支援 |
| **SmartSpin2k** | 硬體馬達改裝 | `doudar/SmartSpin2k` | ESP32 + 步進馬達，把傳統飛輪車改造成 FTMS 智慧訓練台 |
| **ESP32-FTMS-Bike** | 韌體參考 | `Rafaday/ESP32-FTMS-Bike` | ESP32 讀磁簧開關廣播標準 BLE FTMS |
| **zwift-steering-esp32** | 轉向硬體改裝 | `gertvantslot/zwift-steering-esp32` | ESP32 + 電位器模擬 Elite Sterzo BLE 轉向 |
| **Bluepad32** | 跨主機 HID 韌體 | `bluepad32/bluepad32` | ESP32 模擬 Switch / 主機藍牙手把框架 |
| **Incyclist** | 免費虛擬騎乘 | `incyclist.com` | 開源免費室內騎乘軟體（支援實景影片、街景、GPX） |
| **GPedal** | 街景騎乘 | `chadj/gpedal` | Web Bluetooth + Google Street View 網頁騎乘 |
| **GTBikeV** | PC 遊戲模組 | `gtbikev.com` | *GTA V* 騎車模組（支援 BLE/ANT+ 與自訂路線） |
| **BikeBinderVR** | PC/VR 遊戲橋接 | `Holydh/BikeBinderVR` | 將訓練台／踏頻映射到 PC 與 VR 遊戲控制 |
| **Cycflix** | 影音防拖延 | `Roboro/Cycflix` | 停踩自動暫停 Netflix 的經典實作概念 |
| **Homewind** | 智慧風扇 | `homewind.io` | ESP32 讀 BLE 感測器控制小米風扇並兼任 BLE Bridge |
| **ble-ftms** | 功率計/FTMS 範例 | `kswiorek/ble-ftms` | ESP32 實作 BLE FTMS / 功率計 GATT 服務參考 |
| **cycling-power-meter** | DIY 功率計 | `btotr/cycling-power-meter` | MicroPython + ESP32 + HX711 應變規功率計 |
| **wahoo-fitness-tnp** | 協定逆向文件 | `elfrances/wahoo-fitness-tnp` | Wahoo DIRCON (TCP/mDNS) 社群協定規格 |
| **Control_Surface** | MIDI 函式庫 | `tttapa/Control-Surface` | Arduino/ESP32 轉 USB-MIDI 控制 Ableton 等 DAW |
