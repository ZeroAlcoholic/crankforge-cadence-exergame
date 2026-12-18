# CRANKFORGE 執行規劃（Roadmap v3）

> **2026-12-15 v3 改版**：承接 v2 的精簡純網頁單手機架構（[07](research/07_display_and_hosting_architecture_options.md)）與體感強度重設計（[08](research/08_fun_and_exertion_redesign.md)），並依 [09 商業級深度診斷與四大維度優化](research/09_commercial_grade_diagnosis_and_redesign.md) 修正 10 個結構性盲點，以**「可直接銷售的獨立遊戲品質，以自用 v1.0 為首次達成範圍」**為標準重排。
> **本檔是唯一執行正本**。研究文件 01–08 只當設計參考；與本檔衝突時以本檔與 [09](research/09_commercial_grade_diagnosis_and_redesign.md) 為準。
> 現況：只有文件，`src/`、`tests/` 尚無程式碼；尚未 `git init`。

---

## 一、架構（一句話）

**一支 Android 手機用 Chrome 開一個網頁：網頁藍牙直連 DA1605、執行「四軌並行 DSP＋2.5D 氣流遠征商業級遊戲引擎＋Lookahead 動態合成器」；要大畫面就投到電視。**

```text
DA1605 ──BLE──▶ 手機 Chrome（GitHub Pages 靜態純網頁：SensorAdapter → 四軌 DSP → 60Hz 模擬 & Canvas 2.5D & Web Audio）──（選配）投放──▶ 電視
```

不需要：電腦、Python、HDMI 線、副屏、WebSocket 伺服器、帳號伺服器、外部美術貼圖管線。

---

## 二、裁定（自行裁定，附否決欄）

### v2 既有裁定（沿用與修訂）

| # | 裁定 | 依據 | 否決後改做什麼 |
|---|---|---|---|
| D1 | 全部改用網頁（純 ES Modules JS），不寫 Python | 裝置數 3→1；Android Chrome 支援 Web Bluetooth | Phase 0 改回 Python `bleak` 版，其餘照 v3 |
| D2 | 網頁放 **GitHub Pages**，repo 公開 | 免費、自動 HTTPS（Web Bluetooth 必要條件）；無個資 | 改用 Cloudflare Pages 接私有 repo |
| D3 | **（已確認）** 自用 v1.0 **以 Pixel 3 車把橫屏直看為唯一預設螢幕**；電視投放降為未來選配（電視多半無 Cast，且 Pixel 不支援 Miracast） | 零額外花費、零 Cast 音畫延遲、最穩；備援 Xperia X 支援 Miracast，或日後加購 Chromecast | 買 Chromecast 走投放，或改用大螢幕平板 |
| D4 | 主力手機 Pixel 3，備援 Xperia X | Chrome 新、觸控正常；Pixel 7 觸控不靈且另有用途 | 改用 Pixel 7 |
| D5 | MVP 只吃踏頻；阻力段數只做畫面提示，不偵測 | 無 AS5600 讀不到段數；Phase 2 無痛升級 | MVP 加點螢幕回報段數 |
| D6 | 測試用 Node 內建 `node:test`，零外部套件 | 本機已有 Node 22；訊號與模擬核心為純函式 | 改用 Vitest |
| D7 | Nexus 7 副屏與對接規格書**暫停** | 新架構不需要副屏 | 恢復成 Phase 3 選配 |
| D8 | Phase 2 的 ESP32 改當 **BLE 裝置**，手機同時連 DA1605 與 ESP32 | 沿用同一條 Web Bluetooth，不碰混合內容問題 | ESP32 開 Wi-Fi 網頁 |
| D9 | **計分只用量得到的訊號**（踏頻、穩定度、衝刺峰值、心率）；提示段數不進計分 | 避免獎勵說謊（[08](research/08_fun_and_exertion_redesign.md) K3） | 依提示段數計分 |
| D10 | 每局 **2 次 20 秒全力「追逐衝刺」**（REHIT 劑量） | 2×20 秒提升 VO2max（08 §二）；達 200% Overcharge 有額外爽感 | 不放固定衝刺 |
| D11 | 每局結束用 **Borg CR10** 一鍵評分記錄強度 | CR10 與心率儲備 r≈0.76；搭結算曲線圖呈現 | 不量強度 |
| D12 | **（已確認無心率裝置）** 自用 v1.0 **純吃 DA1605 踏頻＋Borg CR10**；`SensorAdapter` 僅預留選配心率欄位，Phase 3 才實作 `0x180D` | 使用者目前無 BLE 心率廣播裝置，不為不存在的硬體寫死碼 | 添購心率帶後提前啟用 |
| D13 | **（v3.1 升級）** 音樂採 **Tone.js（`Tone.Transport` + Studio 合成器/效果鏈 + 選配 CC0 SFX）**；穩流/衝刺段鎖定目標 BPM，自由暖身/輕鬆日緩慢跟隨；**以 Rez/Lumines 量化音訊網格取代原 M2 嚴苛逐圈拍點判定** | 避免手刻 Web Audio 音色乾癟，同時消除 M1/M2 追尾悖論並免疫 `Δrev≥2`（[09](research/09_commercial_grade_diagnosis_and_redesign.md) G1、[10](research/10_opensource_stack_and_asset_manifest.md)） | 降級為精簡原生 Web Audio |

### v3 新增商業品質裁定

| # | 裁定 | 依據 | 否決後改做什麼 |
|---|---|---|---|
| **D14** | **核心玩法升級為「2.5D 單軸空間化氣流飛行（Slipstream）」**（借鏡 *Ergatta Meteor* × *Alto's Odyssey*）：踏頻 `u` 直接控制垂直飛行高度，分岔選路改為高低空傳送門 | 根治 1D 儀表板無聊陷阱，每秒都有空間微決策與 10-Foot 遠距直覺（[09](research/09_commercial_grade_diagnosis_and_redesign.md) G4） | 退回 08 單線文字提示版 |
| **D15** | **DSP 重構為「共用防呆 → 四軌並行」**（操控即時軌 `<0.9s`、穩態 HUD 軌 2.5s M/T、原始衝刺劑量軌、60Hz 視覺物理軌）；Phase 1b 採純踏頻虛擬動能模型 | 根治串聯濾波延遲 >2s 與 Phase 1b 缺少 `P(R,RPM)` 的斷鏈（09 G2、G3） | 維持 05 單線串聯管線 |
| **D16** | **（v3.1 升級）Three.js + pmndrs/postprocessing 商業級 3D 視覺＋CC0 `.glb` 熱插拔資產管線**：半解析度 Selective Bloom、`InstancedMesh`（`<50` Draw Calls）、`FogExp2` 動態日夜色票（3 套主題）、場內 UI、DPR 鎖定 `≤1.5`、Object Pool 零 GC | 徹底避免手刻 Canvas 2D「工程師色塊」質感，直接具備獨立遊戲 3D 光影與可熱插拔 Kenney/Quaternius CC0 模型（[10](research/10_opensource_stack_and_asset_manifest.md)） | 關閉 Bloom 降為極速 3D 模式 |
| **D17** | **持久化滾動個人基準 `RPM_base`（EWMA）＋暖身靜默微調 `±8%`** | 解決開局前 3 分鐘無校準與暖身偏慢壓低門檻的問題（09 G5） | 每局前 3 分鐘重測 |
| **D18** | **誠實的兩步零摩擦啟動＋BLE 斷線看門狗＋10 秒斷點存檔**（音訊直出手機／耳機，零 Cast 延遲） | 符合 Chrome Web Bluetooth 手勢限制，確保 15 分鐘閃斷不白騎（09 G7、G8） | 日後若接 Cast 再開延遲補償設定 |
| **D19** | **商業級 Fever 經濟與騎後數據結算卡**：`1×→2×→3×→4× FEVER`（掉出僅降一階）、每 30–45 秒微段落、結算含踏頻/衝刺曲線小圖＋S/A/B 評級＋CR10＋蔡加尼克解鎖進度 | 創造街機重玩成癮循環與 Peak-End 滿足感（09 G9） | 僅顯示純文字總分 |
| **D20** | **Phase 1b 拆分為 `1b-1（3 分鐘視覺與手感切片）` → `1b-2（自用 v1.0 商業級完整版）`** | 提早在 1 週內驗證「畫面精巧＋踩踏手感超爽」，降低返工風險（09 G10） | 一次做完完整 15 分鐘 |

---

## 三、階段與驗收閘

### Phase 0：網頁藍牙實機驗證（最優先，決定 D1 生死）

- [ ] `git init`；移除空的 `src/backend/`、`src/frontend/`；建立 `src/web/` 與 `tests/`；本機用靜態伺服器在 `localhost` 開發。
- [ ] `.github/workflows/pages.yml`：用 GitHub Actions 只發布 `src/web/`。
- [ ] `src/web/da1605-ble-recorder.html`：按鈕 → `requestDevice`（篩 `0x1816`）→ 訂閱 `0x2A5B` → 依 Flags 解碼 → 顯示 RPM、通知間隔（ms）、`Δrev` 分布、原始 HEX → 「標記」按鈕 → 一鍵下載 `.jsonl`。
- [ ] 實測 `navigator.bluetooth.getDevices()` 在 Pixel 3 Chrome 的表現（決定首屏是否可靜默重連）。
- [ ] **⚠ 必先問**：建 GitHub 公開 repo、推送、開 GitHub Pages（對外發布）。
- [ ] 手機 Chrome 開 Pages 網址實測；關閉電腦藍牙避免搶連。
- [ ] 錄製測試檔：定速 70 RPM、急加速 70→100、急停 80→0、慢踩（45 RPM）、久停 65 秒後重踩（驗證回繞防護）；安全自檢通過後加錄 **5–6 段全力衝刺 20 秒 ×2**。複製到 `data/recordings/`，剪一份代表性小樣本進 `tests/fixtures/`（進版控）。

**閘 G0（全過才進 Phase 1）**
1. Pixel 3 Chrome 連上 DA1605，螢幕亮著持續收包 ≥ 15 分鐘不斷線（或斷線重連機制可恢復）。
2. 量得實際通知間隔與 `Δrev` 分布（填回本檔）。
3. 錄得含上述所有片段的 `.jsonl` 並建入 `tests/fixtures/`。

**G0 失敗時**：先用 Windows Chrome 開同一網頁區分手機或感測器問題；手機確定不行才走 D1 否決欄。

---

### Phase 1a：四軌並行訊號核心與物理模組（純邏輯，零 DOM）

- [ ] `src/web/signal/`：
  * `csc-parser.js`：`0x2A5B` 位元組解碼。
  * `sanitizer.js`：uint16 回繞展開、Stale 去重、55 秒休眠防護、10–185 RPM 生理裁切、Median-of-3。
  * `pipeline.js`：四軌並行核心（**軌 A** 即時操控 `1€ + 隱含上界`、**軌 B** 2.5s M/T HUD＋5s IQR 穩定度、**軌 C** 20s 原始衝刺稽核、**軌 D** 60Hz `SmoothDamp`＋純踏頻虛擬動能模型，見 [09 §三-B](research/09_commercial_grade_diagnosis_and_redesign.md)）。
- [ ] `src/web/mapper/`：持久化 `RPM_base`（EWMA）歸一化、精準高原曲線、施密特遲滯、1.5s Coyote Time。
- [ ] `tests/`：`node:test` 離線回放 `tests/fixtures/*.jsonl`，雙側測試（該過的過、該擋的擋）。

**閘 G1a**
1. **軌 B（HUD）定速標準差** `< 1.5 RPM`。
2. **軌 A（操控）加速 90% 響應時間** `< 1.2 s`（較 v2 的 `1.8s` 更嚴格，確保氣流飛行跟手）。
3. **停踩開始下滑** `< 1.2 s`、**歸零（`< 1 RPM`）** `2.0–3.2 s`。
4. **尖峰免疫**：注入 2 倍假尖峰，軌 A 與軌 B 波動均 `< 3 RPM`；65 秒休眠重踩波動 `0`（不噴假尖峰）。
5. **軌 C（衝刺劑量）**：與原始封包手算誤差 `< 0.1 RPM`。

---

### Phase 1b-1：視覺與手感切片（Vertical Slice & Feel Sandbox，3 分鐘可玩原型）

目標：先以最快速度證明「**畫面像商業獨立遊戲、踩起來爽度爆表、Pixel 3 穩跑 60fps**」。

- [ ] `src/web/audio/audio-engine.js`：**Tone.js** 動態合成器與混音引擎（`Tone.Transport` 鼓組＋類比貝斯＋Reverb 和弦＋Fever 琶音 Stem＋Rez 式 1/8 音符量化踏頻撥弦＋破障/衝刺/補水音效）。
- [ ] `src/web/render/`：**Three.js + pmndrs/postprocessing** 3D 氣流引擎（半解析度 `BloomEffect`＋`VignetteEffect`、太陽峽谷動態日夜天空與 `FogExp2`、發光 3D 氣流絲帶、流光光輪載具＋CC0 `.glb` 熱插拔 `AssetRegistry`、`InstancedMesh` 峽谷岩柱/棱鏡/粒子池、70ms Hit-stop＋鏡頭 FOV 推背感、極簡車把視距 HUD）。
- [ ] `src/web/game/`：3 分鐘精縮切片關卡（含暖身 → 氣流棱鏡弧線 → 蓄力破障 → 高低空分岔門 → 1 次 20 秒沙暴追逐衝刺 → 補水滑行）。
- [ ] 輸入來源抽象（`SensorAdapter`）：支援 DA1605 BLE、鍵盤模擬、`.jsonl` 離線回放，外加隱藏式即時調參面板（5 個手感參數＋FPS/幀時間監控）。

**閘 G1b-1（手感與畫面閘，全過才進 1b-2）**
1. Pixel 3 Chrome 實跑 3 分鐘切片（含 BLE）：平均幀率 `≥ 55 fps`、最低 1 秒幀率 `≥ 45 fps`、肉眼無明顯 GC 卡頓。
2. 視覺主觀檢查（手機直看＋3 公尺遠距檢視）：氣流帶、目標高度、棱鏡、沙暴預告一眼可辨，無須細讀文字。
3. 實騎體感確認：氣流高度跟手不飄、量化音樂無不公平斷拍、破障與衝刺有明確爽感。

---

### Phase 1b-2：自用 v1.0 商業級完整版（Self-Use Commercial Polish）

- [ ] **完整三模式與資料驅動主題**：
  * 遠征日（15 分鐘完整六段天色弧線＋2×20s REHIT 追逐衝刺＋2 次綠洲補水＋高低分岔）。
  * 衝刺日（10 分鐘純 REHIT）與輕鬆日（自由時長 Zen Flow）。
  * 3 套完整資料驅動色票與音階主題：《太陽峽谷》《極光雪嶺》《霓虹穹頂》。
- [ ] **Fever 經濟與個人基準**：`1×→2×→3×→4× FEVER`（超時僅降一階）、200% Overcharge 衝刺、首次 90 秒巡航校準＋跨日 EWMA 自動進化。
- [ ] **UX 與商業級韌性**：
  * 兩步啟動儀式（首屏全畫幅連接按鈕 → 踩 3 圈起飛；若 `getDevices()` 可用則靜默直連）。
  * BLE 斷線看門狗（自動凍結＋3 次退避重連＋一鍵續玩）與 10 秒 `IndexedDB` 斷點存檔。
  * 停踩 > 6 秒自動暫停；`navigator.wakeLock` 螢幕恆亮＋失效提示。
  * 橫屏車把視距（40–60 cm）專屬排版最佳化，同時保留高對比場內 UI 供未來平板／大螢幕相容。
- [ ] **商業級結算卡**：
  * 單屏視覺結算卡：S/A/B 評級、整局踏頻與衝刺峰值 Sparkline 曲線圖、個人最佳對比、一鍵 Borg CR10（0–10）、「明天還想騎嗎？」、蔡加尼克下個主題解鎖條、JSON 匯出備份。
- [ ] **PWA 離線快取**：`manifest.json`＋Service Worker，手機主畫面一鍵全螢幕啟動。

**閘 G1b-2（自用 v1.0 驗收閘）**
1. **效能與穩定**：實騎完整 15 分鐘，平均幀率 `≥ 50 fps`、最低 1 秒幀率 `≥ 30 fps`、藍牙斷線 0 次（或人為關閉再開啟感測器可無損續玩）。
2. **趣味性驗證**：在 3 個不同日子各騎 1 次，結束詢問「明天還想騎嗎？」至少 2 次為「是」。
3. **強度執行（全力衝刺模式）**：3 次中每次 2 回衝刺的軌 C 原始平均踏頻皆 `≥ RPM_base × 1.20`（依 Phase 0 實錄資料微調定案後鎖定）。
4. **主觀強度與紀錄**：衝刺日 CR10 `≥ 7`；所有紀錄、結算曲線與 EWMA 基準成功寫入 `IndexedDB`。

---

### Phase 1c（選配）：大畫面擴充（不擋自用 v1.0 結案）

> 已確認電視多半不支援 Cast 且 Pixel 不支援 Miracast；自用 v1.0 直接以 Pixel 3 車把橫屏完成。日後若想上大螢幕，可從以下三擇一：
- [ ] **選項 1**：改用大螢幕平板開同一網址（零改動、零延遲）。
- [ ] **選項 2**：備援機 Xperia X（支援 Miracast）或加購 Chromecast 投放，並實測延遲 `≤ 0.5 s`（必要時開啟音畫延遲補償）。
- [ ] **選項 3**：Phase 2 導入 ESP32 時一併評估大畫面方案。

---

### Phase 2：阻力旋鈕偵測（ESP32 + AS5600）

- [ ] `src/firmware/`：ESP32 讀 AS5600 → 換算 1–8 段 → BLE 廣播（D8）。
- [ ] `SensorAdapter` 同時接 DA1605 與 ESP32：
  * 軌 D 虛擬動能升級為真實 $P(R, \text{RPM})$。
  * 玩法無縫疊加「阻力＝護盾裝甲 / 2.5D 深度車道」，高阻擊碎裝甲障礙並享倍率加乘，**保留原有氣流高度肌肉記憶**。

**閘 G2**：轉旋鈕時畫面段數即時同步，誤差 `< 0.2 段`。

---

### Phase 3：長期留存與商業擴充

- [ ] 自我幽靈車（從 `IndexedDB` 載入個人最佳軌跡，半透明光影並排領跑）。
- [ ] 每日種子關卡（日期 PRNG 產生當日路線）、敘事章節解鎖（Zombies, Run! 懸念收尾）、每週 Boss 關卡、Silent DDA。
- [ ] 選配手錶心率（BLE `0x180D`）：心率強化道具＋心率超限自動轉恢復段。
- [ ] 補水站「踏頻選升級」（高空／低空飛進不同升級傳送門，維持全程零觸控）。
- [ ] 極簡追劇模式頁（底部輕量 RPM＋進度光條，累積能源一樣算入主題解鎖）。

**閘 G3**：14 天內至少騎 10 天（`IndexedDB` 自動統計）。

---

## 四、目錄結構（v3）

```text
src/web/                    # 全部網頁程式（GitHub Pages 發布這一層）
  crankforge-grand-tour.html  # 主遊戲入口（PWA）
  da1605-ble-recorder.html  # Phase 0 BLE 實機驗證與錄製工具
  manifest.json / sw.js     # PWA 離線快取
  adapters/                 # SensorAdapter（BLE CSC / HR / ESP32 / Keyboard / Replay）
  signal/                   # 純函式四軌並行 DSP（零 DOM）
  mapper/                   # EWMA 基準、高原曲線、施密特遲滯、Coyote Time
  audio/                    # Chris Wilson Lookahead 合成器與量化網格
  render/                   # Canvas 2D 5層視差、色票主題、粒子池、Diegetic UI
  game/                     # 60Hz 氣流模擬、關卡腳本、Fever 經濟、結算卡
  storage/                  # IndexedDB（EWMA、紀錄、10s 斷點、JSON 匯出）
src/firmware/               # Phase 2 ESP32 + AS5600
tests/                      # node:test 離線回放與雙側單元測試
  fixtures/                 # Phase 0 代表性 .jsonl 小樣本（進版控）
.github/workflows/pages.yml # 只發布 src/web/
data/recordings/            # 完整實錄 .jsonl（gitignored）
```

---

## 五、未知與風險

| 項目 | 狀態 | 緩解對策 | 何時關閉 |
|---|---|---|---|
| DA1605 在 Android Chrome Web BLE 穩定度 | 未測 | BLE 看門狗＋3 次退避自動重連＋10s 斷點存檔 | G0 / G1b-2 |
| DA1605 實際通知間隔與 `Δrev` 分布 | 未測 | D13 量化音訊網格已免疫 `Δrev≥2` | G0 |
| Pixel 3 亮屏＋BLE＋Canvas 耗電與發熱 | 未測 | DPR 鎖 `≤1.5`、Object Pool 零 GC、停用 `shadowBlur`、建議接 ≥2A 充電器 | G1b-1 / G1b-2 |
| 電視無 Cast 且 Pixel 不支援 Miracast | **已確認** | 自用 v1.0 鎖定 Pixel 3 車把橫屏直看（零延遲）；Phase 1c 降為選配 | 已收斂 |
| `getDevices()` 免選單重連可用性 | 未測 | 預設採「兩步啟動儀式」，可用即自動跳過第一步 | G0 |
| Web BLE 同時連兩個裝置（D8） | 推論可行 | `SensorAdapter` 獨立管理多條 GATT 連線 | Phase 2 |

---

## 六、文件一致性處置

- **唯一執行正本**：本檔（Roadmap v3）與 [09 商業級深度診斷與優化](research/09_commercial_grade_diagnosis_and_redesign.md)。
- 研究文件 01–08：不改歷史內文；凡與本檔或 09 衝突者（例如 05 串聯管線、08 M1/M2 逐圈判定、04 Python/副屏架構），一律以本檔為準。
- `docs/handoffs/nexus7_k008_agent_brief.md`：維持暫停（D7）。
- `src/backend/`、`src/frontend/`：於 Phase 0 建立 `src/web/` 時移除。
