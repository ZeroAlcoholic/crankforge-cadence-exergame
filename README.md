# Bryton DA1605 × X-BIKE 互動體感騎乘改造專案（CRANKFORGE）

將傳統居家 8 段磁控摺疊健身車（X-BIKE）搭配 **Bryton Smart Cadence（`Model: DA1605`）**，打造成模組化、低摩擦、跨螢幕的互動體感騎乘與遊戲系統。

---

## 硬體基準（Ground Truth）

| 元件 | 實機規格 | 備註 |
| :--- | :--- | :--- |
| **踏頻感測器** | **Bryton Smart Cadence (`Model: DA1605`)** | 雙模 **BLE CSC (`0x1816 / 0x2A5B`) + ANT+**，免買 ANT+ 接收器；實拍見 [ref/hardware/](ref/hardware/) |
| **健身車載具** | 傳統 8 段磁控摺疊 **X-BIKE** | 固定把手、8 段手動鋼索磁控阻力旋鈕、坐姿穩定 |
| **主機＋畫面** | **Android 手機 Chrome（主力 Pixel 3）** | 網頁藍牙直連 `DA1605`、跑遊戲；大畫面用投放螢幕到電視。Nexus 7 副屏暫停（見 [ROADMAP](docs/ROADMAP.md) D7） |

---

## 目錄結構

```text
Bryton/
├── README.md                                  # 專案總覽與導覽
├── .gitignore                                 # 版本控制忽略規則
├── docs/
│   ├── ROADMAP.md                             # 執行正本（裁定、階段、驗收閘）
│   ├── research/                              # 依時間與深度排序之調研與設計文件
│   │   ├── 01_cycling_retrofit_deep_research.md
│   │   ├── 02_xbike_manual_resistance_and_bryton_guide.md
│   │   ├── 03_xbike_exergame_design_masterplan.md
│   │   ├── 04_xbike_ultimate_game_design_solution.md
│   │   ├── 05_ble_cadence_signal_conditioning_reference.md
│   │   ├── 06_signal_to_gameplay_curves_and_feel.md
│   │   ├── 07_display_and_hosting_architecture_options.md
│   │   └── 08_fun_and_exertion_redesign.md
│   └── handoffs/                              # 跨專案／跨 Agent 技術對接規格
│       └── nexus7_k008_agent_brief.md
├── ref/                                       # 原始參考資料與實機證據（唯讀留存）
│   ├── bryton_cadence_interactive_cycling_research.pdf
│   ├── hardware/                              # Bryton DA1605 實拍照片
│   └── external/                              # 外部裝置診斷報告（Nexus 7 K008）
├── src/                                       # 核心程式碼分層
│   ├── web/                                   # 全部網頁程式（網頁藍牙＋訊號處理＋遊戲，GitHub Pages 發布；Phase 0 建立）
│   └── firmware/                              # Phase 2 ESP32 + AS5600 阻力感測韌體
├── data/
│   └── recordings/                            # 真機錄製 .jsonl（幽靈車紀錄存手機 IndexedDB，見 ROADMAP Phase 3）
└── tests/                                     # node:test 離線回放測試（樣本放 tests/fixtures/，進版控）
```

---

## 文件導覽（建議閱讀順序）

1. [01_cycling_retrofit_deep_research.md](docs/research/01_cycling_retrofit_deep_research.md)：全光譜 4 層級改造方法、6 大應用方向與兩套參考技術架構。
2. [02_xbike_manual_resistance_and_bryton_guide.md](docs/research/02_xbike_manual_resistance_and_bryton_guide.md)：Bryton 辨識 SOP、X-BIKE 8 段手轉阻力 5 層改造與坡度障礙機制。
3. [03_xbike_exergame_design_masterplan.md](docs/research/03_xbike_exergame_design_masterplan.md)：三專家聯合診斷與三大共用核心原型收束。
4. [04_xbike_ultimate_game_design_solution.md](docs/research/04_xbike_ultimate_game_design_solution.md)：雙惰性破解、15 分鐘雙曲線關卡與《CRANKFORGE》終極最佳方案。
5. [05_ble_cadence_signal_conditioning_reference.md](docs/research/05_ble_cadence_signal_conditioning_reference.md)：無磁鐵 BLE 踏頻訊號轉換、1€ Filter、隱含上界停踩與物理慣性穩化技術手冊。
6. [06_signal_to_gameplay_curves_and_feel.md](docs/research/06_signal_to_gameplay_curves_and_feel.md)：從穩定踏頻到遊戲控制原語、非線性響應曲線、施密特遲滯與體感 Juice 設計手冊。
7. [07_display_and_hosting_architecture_options.md](docs/research/07_display_and_hosting_architecture_options.md)：架構重診，去電腦化方案比較（手機網頁藍牙、投影、Cast 接收端、GitHub Pages）。
8. [08_fun_and_exertion_redesign.md](docs/research/08_fun_and_exertion_redesign.md)：趣味性與體感強度反思強化（REHIT 追逐衝刺、節拍鎖定音樂、CR10 強度量測、零觸控）。
9. [nexus7_k008_agent_brief.md](docs/handoffs/nexus7_k008_agent_brief.md)：給 Nexus 7 Agent 的對接規格書（**已暫停**，見 ROADMAP D7）。

---

## 開發階段路線圖

**執行正本：[docs/ROADMAP.md](docs/ROADMAP.md)**（v2，2026-12-15：改為手機單機網頁架構）。

- [ ] **Phase 0**：`src/web/da1605-ble-recorder.html` 用手機 Chrome 網頁藍牙連 `DA1605`，量通知間隔、錄 `.jsonl`。
- [ ] **Phase 1**：訊號管線＋《節拍遠征》MVP（手機螢幕）＋電視投影實測。
- [ ] **Phase 2**：ESP32 + AS5600 阻力旋鈕偵測（以 BLE 裝置連手機）。
- [ ] **Phase 3**：留存功能（DDA、基地、幽靈車）。
