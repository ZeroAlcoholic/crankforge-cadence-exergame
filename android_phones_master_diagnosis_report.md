# 全體 Android 舊手機全棧診斷、可逆調校與複用定位總報告

- **彙整基準日：** 2026-12-15 18:35
- **涵蓋裝置：** 共 5 支 Android 手機（4 支完成全棧實機診斷、多輪可逆減負與重開機真穩態驗收；1 支因硬體供電異常無法通電而列為略過紀錄）
- **工程原則：** 100% 官方驅動＋原生開源工具（ADB／PowerShell／Python）、全程非 root、零刷機／零越獄、**個人資料零損（所有媒體、簡訊、通話、聯絡人、LINE、2FA 驗證器完整保全）**、每輪變更均寫入可逆 Manifest 並實機抽測「還原 → 重套用」、嚴格區分「即時實測」、「底層遙測」、「日誌推導」與 `[未驗證]`。
- **單機唯一權威報告來源：**
  1. Google Pixel 7（`29141FDH2007G0`）：[pixel7_final_closure_report.md](pixel7_final_closure_report.md)（[R1](pixel7_diagnosis_and_tuning_report.md)／[R2](pixel7_round2_audit_and_tuning_report.md)）
  2. Google Pixel 3（`8BMX1CLDQ`）：[pixel3_complete_audit_and_tuning_report.md](pixel3_complete_audit_and_tuning_report.md)
  3. Sony Xperia X（`CB512AE2BS`）：[xperia_x_diagnosis_and_tuning_report.md](xperia_x_diagnosis_and_tuning_report.md)
  4. Sony Xperia S（`CB511XDG89`）：[xperia_s_diagnosis_and_tuning_report.md](xperia_s_diagnosis_and_tuning_report.md)
  5. altek A806（無序號）：略過（無法解決充電問題，無法通電檢測）

---

## 1. 全機群決策總覽（橫向對照矩陣）

| 面向 | Google Pixel 7 (`panther`) | Google Pixel 3 (`blueline`) | Sony Xperia X (`F5121`) | Sony Xperia S (`LT26i`) | altek A806 |
|---|---|---|---|---|---|
| **序號／出廠年代** | `29141FDH2007G0`（2022） | `8BMX1CLDQ`（2018） | `CB512AE2BS`（2016） | `CB511XDG89`（2012） | —（2009–2010） |
| **系統／安全修補** | Android 16（2026-03-05） | Android 12（2021-10-05，Mainline 續更） | Android 8.0（2018-09-01，停維） | Android 4.1.2（2013-07，停維） | 無法通電 |
| **SoC／RAM／儲存** | Tensor G2（8核）／8 GB／256 GB UFS | SD845（8核）／4 GB／128 GB UFS | SD650（6核）／3 GB（2.85G）／32 GB eMMC + 64 GB SD | MSM8260（雙核）／1 GB（702M）／32 GB eMMC | `[無法通電]` |
| **硬體體質分級** | **B+** | **B** | **B+**（含指紋硬體故障） | **C+** | **N/A（無法充電開機）** |
| **電池健康／循環／內阻** | 1,241 循環；化學 91.8%／AAFV+AACR 實測滿充 3,526–3,638 mAh（81.5–84.1%）；阻抗健康 **74%**（116–190 mΩ）；80% 護電生效 | **FAIL**：SoH **76.4%**（2,248/2,944 mAh）、**1,121 循環**、內阻 **225.6 mΩ**；PC USB 500 mA 滿載淨放電 | **PASS**：學習容量 2,404/2,620 mAh（**~92%**，具 Qnovo `/qns` 保護）；循環不記錄；PC USB 500 mA 滿載淨放電 | 電量計 `bq27520` 回報設計值 1,750 mAh（實際老化 `[未驗證]`）；待機可充電，開相機淨耗 −94 mA | 無法充電 |
| **儲存健康與 I/O** | **PASS**：Kioxia UFS 磨耗 **0–10%**（A `0x02`/B `0x01`）、slowio 0；寫 `346–354 MB/s`、冷讀 `906–1,224 MB/s`；**已用 97%**（剩 8.9 GB） | **WARN**：Micron UFS **Type A 磨耗 80–90%**（`0x09`）、Type B 40–50%（`0x05`）；寫 `210–219 MB/s`、冷讀 `563–602 MB/s`；已用 60%（剩 44 GB） | **PASS**（壽命 `[未驗證]`）：ext4 原生 `discard`；順序寫 `65 MB/s`、4K fsync `18.6 ms`（54 IOPS）；已用 64%（剩 7.4 GiB） | **PASS**（無壽命暫存器）：0 I/O 錯；`/data` 寫 `3.7 MB/s`、4K fsync `35.8 ms`；vfat 冷讀 `20.7–22.9 MB/s`；剩 1.1 GB／14.3 GB | — |
| **已確認硬體缺陷／硬邊界** | **副廠螢幕**：觸控不靈敏（自測逾時 15 s）＋`disp_therm=−26.4 °C` 使 `VIRTUAL-SKIN` 虛高 **+6.1 °C**；無 DP-Alt | 電池老化（76.4%）＋UFS Type A 磨耗 80–90%＋ART Mainline `331012050` 致奇數次開機 `odrefresh` 失敗重編 | **電源鍵指紋模組無回應**（`fpc_tac_transfer -11`），`init` 每 5.2 s 無限重啟 `fps_hal`（占總算力 **2.57%**，非 root 無解） | `/data/idd`（8 MB）**inode 耗盡**致 `iddd` 每 5.6 s 重啟（占 CPU **1.12%**、寫 7.6 KB/s，需 root）；缺現代 HTTPS 根憑證 | 充電故障無法通電 |
| **現代網頁／TLS／DoT 能力** | **優**：Chrome 146、TLS 1.3、Conscrypt 現代憑證、**AdGuard DoT（853 埠）實測攔截 3/3 廣告** | **良**：Chrome／WebView 158、19 個 Mainline APEX（含 `conscrypt`/`resolv`）；惟核心停留在 2021-10 | **受限**：Chrome 101（2022 上限），內建 **ISRG Root X1（至 2035）** 可信任 Let's Encrypt HTTPS | **失效**：OpenSSL 1.0.1c、缺 ISRG Root X1／GTS 等現代根憑證，僅適用**純 HTTP／區網** | — |
| **硬體影音與音訊亮點** | 4K/120Mbps H.264/HEVC/VP8/VP9 硬解硬編（H.264 實編 PASS）＋**4K120 AV1 硬解**；BT **LDAC/aptX HD/Opus/LC3** | 4K/120Mbps H.264/HEVC/VP8/VP9 硬解硬編（無 AV1）；**AAudio 1 ms MMAP**；BT **LDAC/aptX HD**；**Pixel Visual Core + Hexagon DSP NNAPI** | 1080p/4K H.264/HEVC/VP9 硬解與 HEVC/AVC 硬編；**ALAC/DSD/FLAC 硬解**＋Pro Audio；BT **LDAC/aptX** | H.264/MPEG-4 硬解硬編（無 HEVC/VP9）；具 **Micro-HDMI (`fb1` 1080p)** 與硬體 FM（均未實接線） | — |
| **調校輪數與停用總數** | 3 輪／累計停用 **235** 套件＋7 套件節流＋15 設定＋AdGuard DoT | 5 輪／累計停用 **144** 套件＋3 套件節流＋9 核心 AOT＋釋放 DozeSensors | 4 輪／累計停用 **134** 套件（本專案 115）＋0.5× 動畫＋TRIM | 4 階段／UI 自動停用 **32** 套件＋移除 65 過時第三方＋射頻斷電＋關主同步 | 略過 |
| **最核心實測改善** | 待機溫控 **Status 1→0**（電池 34.6→**27.3 °C**）、解鎖可用 RAM **1.56→3.78 GB**（鎖定 **4.78 GB**）、CPU **0.31%**、日誌 **1,511→21 行/分（0 E）**、開機 **18.2 s** | 解鎖 CPU **3.4%→1.6%**、寫入 **55.3→11.5 KB/s**、錯誤 **259→1 行/61s**；BFU 穩態 CPU **1.0%**、寫入 **0.0 KB/s**、可用 RAM **2,021 MB**、息屏感測 **3→1** | CPU **82.1%→4.6–4.9%**、寫入 **6,952→8.9–10.7 KB/s**、可用 RAM **1,237→1,546 MB**、Swap 降 **85%**、PC USB 由放電 418 mA 轉**充電 127–291 mA**、設定啟動 **540→367 ms** | 開機 **44.4→28.6 s**、開機行程啟動 **104→66**、CPU **96.8%→1.6%**、媒體掃描喚醒鎖釋放、同步錯誤 **133→0 行**、射頻雜訊 **350→2–30 行** | — |
| **首選複用定位** | ① **熄屏鎖定定時網頁自動化節點**（Chrome CDP 0.25–0.82 s）；② **原生 `pKVM` ARM64 Linux 微型主機**；③ **USB UVC 網路攝影機**（`DeviceAsWebcam`） | ① **低功耗區網儀表板／桌面終端＋2FA 專機**；② **4K 區網攝影機／NNAPI 邊緣視覺感測節點**（須 2A+ 牆充、影像外存）；③ **高解析 LDAC／USB DAC 音源** | ① **高解析無損音訊串流端**（ALAC/DSD/FLAC＋LDAC＋OTG DAC，接 2A 牆充）；② **區網 HTTPS 看板／Camera2 FULL 縮時端**；③ **Termux 輕量感測閘道** | ① **區網純 HTTP 資訊看板／電子相框**；② **離線隨身相簿／音樂／硬體 FM 與備用相機**；③ **老機感測／藍牙／NFC 實驗節點**（或驗證 Micro-HDMI 輸出） | 僅具機構／CCD 零件研究或待修供電價值 |

---

## 2. 跨機群共通根因與工程洞見

1. **「舊機慢到不能用」絕大多數是軟體風暴，而非晶片報廢**：
   - 四支能開機的手機，調校前皆呈現「連網後過時 App／停服服務／過期帳號集體喚醒 → RAM 耗盡瘋狂換頁 → 快閃記憶體寫入壅塞 → 耗電壓垮 500 mA USB 供電」的典型雪崩（Xperia X 寫入達 `6,952 KB/s`、淨放電 `418 mA`；Xperia S 原始 CPU `96.8%`；Pixel 7 Swap 吃滿 `3.78/3.82 GB`）。
   - 經靶向可逆減負後，四機待機 CPU 全數壓回 **`0.31%–4.9%`**、系統崩潰 **`0`**，證明免刷機、免清資料即可釋放絕大多數原機可用壽命。
2. **「重開機驗證」與「獨立覆核」是抓出偽優化的唯一鐵律**：
   - **Xperia S**：前 3 階段的 `pm clear`＋`force-stop` 撐不過重開機（開機 19 分鐘 104 次復活），第 4 階段改以 UI 自動化真正停用 32 套件才持久根治。
   - **Pixel 3**：前 4 輪誤認 Active Edge 關閉已解決待機感測耗電，第 5 輪實查才抓出 `SystemUI DozeSensors` 仍開著 2 顆 24/7 喚醒感測，並透過第三次重開機揭露 ART `odrefresh` 偶／奇數次開機震盪。
   - **Pixel 7**：第一輪將 Chrome CDP 判為「鎖屏 1 分鐘必凍結」、漏設 `adaptive_charging_enabled=0` 致 80% 限充失效、測試腳本誤將 Photos 升回 `ACTIVE` 引發 32.3% CPU 洩漏，均於二／三輪獨立挑戰中逐一實證修正。
3. **非 root 壓不掉的底層殘留皆已完成量化，不再模糊帶過**：
   - Pixel 7：`wifi_ext` 占總算力 **0.035%**（熄屏 0 錯）、`cbrsnetworkmonitor` 占 99.9 MB RSS／**0% CPU**；副廠 `disp_therm` 使 `VIRTUAL-SKIN` 虛高 **+6.1 °C**（靠關 AOD＋60 Hz 壓回 `Status 0`）。
   - Pixel 3：ART `odrefresh` 奇數次重開機耗時 ~25 s／寫入 ~98 MB（以減少非必要重啟規避）。
   - Xperia X：電源鍵指紋 HAL 無限重啟占總算力 **2.57%**（穩態仍維持 42 °C、淨充 127–188 mA、0 崩潰）。
   - Xperia S：`/data/idd` inode 耗盡致 `iddd` 每 5.6 s 重啟，占 CPU **1.12%**／寫入 **7.6 KB/s**。
4. **供電與快閃記憶體磨耗為跨世代長期插電複用的兩大紅線**：
   - **高載供電**：Pixel 3、Xperia X、Xperia S 接 PC USB 500 mA 在高載或開相機時均會淨放電，長期高載用途須改接 **5V/2A+ 或 USB-PD 變壓器**；Pixel 7 接支援 5V/3A 的 USB-C PD 埠時則能由 USB 直供 SoC 負載，且已啟用 **80% 硬體充電上限**保護 1,241 循環老電池。
   - **快閃記憶體保護**：Pixel 3 的 UFS Type A 已達 **80–90% 磨耗**，Xperia X／S 無法讀取 eMMC 磨耗暫存器，三者皆禁止作為高頻隨機寫入或本機錄影寫盤節點（影像／日誌應導流至區網主機或 NAS）。

---

## 3. 各裝置精要檔案（實測底牌、處置與結案狀態）

### 3.1 Google Pixel 7（`29141FDH2007G0`，panther）— 體質 **B+**（三輪結案）
- **核心病根與突破**：記憶體 Swap 吃滿（3.78 GB）、儲存 97% 滿、副廠螢幕 `disp_therm=−26.4 °C` 造成 `VIRTUAL-SKIN` 虛高 +6.1 °C 提早降頻、AOD＋90 Hz 造成 34 次/時喚醒與 2,730 次 HWC missed frames、第一輪 80% 充電上限設定衝突與 Photos 32.3% 背景洩漏。
- **處置與驗證**：累計可逆停用 **235** 套件（R3 動態鎖定 51 核心相依後再停 25 套件）、7 套件背景節流（含 Play 商店、Photos、GSA、TTS、Contacts）、修通 80% 充電上限（實測轉 `Not charging` `-171 mA`）、關 AOD／觸控喚醒／藍牙、鎖 60 Hz、啟用 **AdGuard Private DNS（`dns.adguard-dns.com`）** 實測攔截 3/3 廣告追蹤網域、`sm fstrim`（TRIM 32.1 MB）與 Chrome ART 預編譯；三輪還原抽測全數 `PASS`。
- **最終穩態**：解鎖態 `Thermal Status 1→0`、可用 RAM `1.56→3.78 GB`、排程 `228→69`、熄屏鎖定 Chrome CDP `0.25–0.82 s`（90 秒零凍結）；R3 重開機鎖定真穩態（零高寫入）開機 **`18.2 s`**、CPU **`0.31%`**、可用 RAM **`4.78 GB`**、Swap **`0.09 GB`**、電池 **`27.3 °C`**、日誌 **`0 E / 4 W / 21 行/分`**、**`0 crash`**。
- **個人資料保全**：相片 26,420、影片 2,541、簡訊 4,771、通話 725、聯絡人 177、LINE 7.96 GB、Google Authenticator 全數核對零損（另盤點出 ~18 GB 非個人遊戲／離線影音／舊 APK 供日後可選釋放）。

### 3.2 Google Pixel 3（`8BMX1CLDQ`，blueline）— 體質 **B**（五輪結案）
- **核心病根與突破**：SD845＋4 GB RAM＋完整 AI／影音硬體（Pixel Visual Core `paintbox`＋Hexagon 685 DSP NNAPI＋4K/120Mbps 硬編解碼＋AAudio 1 ms MMAP＋LEVEL_3 OIS/RAW 相機），但受限於 **電池老化（SoH 76.4%、1,121 循環、225.6 mΩ）**、**UFS Type A 磨耗 80–90%**、5 組過期帳號與 ART `odrefresh` 開機震盪；第五輪補抓 `SystemUI DozeSensors` 2 顆常駐喚醒感測與 16 個遺漏系統套件。
- **處置與驗證**：五輪累計可逆停用 **144** 套件、關閉 Play 自動更新與 OTA、壓制 Google 相簿（連續 3 次重開機維持 `stopped=true`）、9 個核心套件定向 AOT（經第 3 次重開機全數留存）、清空 Doze 白名單、關閉行動射頻（保留 Wi-Fi／BT）、顯式關閉 `doze_pulse_on_pick_up/double_tap` 使息屏感測連線由 **3 → 1**；4 類實機往返抽測全 `PASS`。
- **最終穩態**：解鎖態 CPU `3.4%→1.6%`、寫入 `55.3→11.5 KB/s`、錯誤日誌 `259→1 行/61s`；第五輪第三次重開機 BFU 穩態 CPU **`1.0%`**、寫入 **`0.0 KB/s`**、可用 RAM **`2,021 MB`**、Swap **`0 MB`**、CPU 最高溫 **`32.1 °C`**、電池 **`26.6 °C`**、Wi-Fi 自動重連 0% 遺失、0 殘留程序、0 FATAL／ANR。
- **個人資料保全**：簡訊 2,667、通話 502、聯絡人 177、相片 6,513、影片 582、DCIM 25 GB、LINE 7.9 GB、TimeHut 1.85 GB 與 Authenticator 完整保全。

### 3.3 Sony Xperia X（`CB512AE2BS`，F5121 / suzu）— 體質 **B+**（四輪結案）
- **核心病根與突破**：電池健康佳（~92%、Qnovo `/qns` 保護）且具備 **ALAC/DSD/FLAC 硬解、LDAC/aptX、Camera2 FULL 與 ISRG Root X1（至 2035）**，但首次連網時上百個過時套件與動態桌布造成 CPU 82%、寫入 6.9 MB/s、PC USB 淨放電 418 mA（證實先前開機充電循環根因）；唯一硬體故障為**電源鍵指紋模組無回應**（`init` 每 5.2 s 重啟 `fps_hal`，占 2.57% 總算力，非 root 無解，不建議拆機冒破屏風險或解鎖毀 DRM）。
- **處置與驗證**：四輪累計停用 **134** 套件（本專案 115 個，含第四輪停用 Gmail／日曆／Play 商店等 7 項 Google 服務徹底阻斷自動更新）、動畫 0.5×、清快取 255 MB、`fstrim`；四輪均完成實機還原抽測 `PASS`。
- **最終穩態**：穩態 CPU `82.1%→4.6–4.9%`、eMMC 寫入 `6,952→8.9–10.7 KB/s`、可用 RAM `1,237→1,546 MB`（全紀錄最高）、Swap 壓至 `103 MB`（−85%）、服務數降至 `87`、SoC `42 °C`、PC USB 由放電轉為**充電 127–291 mA**、設定冷啟動 `540→367 ms`（快 32%）、重開機 `58.3–59.9 s`、0 復活、0 崩潰。
- **個人資料保全**：LINE 資料目錄、microSD 7,662 張相機檔、內部相簿、簡訊、聯絡人與 ColorNote 零損。

### 3.4 Sony Xperia S（`CB511XDG89`，LT26i / nozomi）— 體質 **C+**（四階段結案）
- **核心病根與突破**：硬體全數在線（0 mmc/EXT4 錯、雙核 1.5 GHz 滿載 53 °C 無降頻、前後鏡頭實測可用、14 個感測器就緒），但受限於 702 MB RAM（無 swap）、eMMC 寫入 3.7 MB/s、缺現代 HTTPS 根憑證與 `/data/idd` inode 耗盡（`iddd` 每 5.6 s 報錯占 1.12% CPU）；Phase 4 揪出前 3 階段 `StopClear` 重開機必復活盲點，改採 UI 自動化真正停用 32 套件並斷電無 SIM 行動射頻、停用過期同步配接器與取消插電恆亮。
- **處置與驗證**：Phase 1–3 移除 65 過時第三方（含 54 個 APK+SHA256 備份）、回退系統更新、`.nomedia`；Phase 4 介面停用 32 系統套件＋關主同步＋行動射頻斷電＋關插電恆亮；抽測 YouTube 與恆亮還原 `PASS`。
- **最終穩態**：開機耗時 `44.4→28.6–30.5 s`、開機 19 分鐘行程啟動 `104→66`、總 PSS `292.2→264.5 MB`、待機 CPU `96.8%→1.6%`、媒體掃描喚醒鎖提前釋放、同步錯誤 `133→0 行`、射頻雜訊 `350→2–30 行`、Wi-Fi 自動重連 0% 遺失、0 FATAL／ANR。
- **個人資料保全**：`/storage/sdcard0` 11.5 GB 個人資料（含 `DCIM` 396 檔與行事曆 64 筆文字備份）、簡訊、聯絡人與 Email 原封保留。

### 3.5 altek A806 — 略過（無法通電）
- **狀態**：因供電／充電問題無法解決，無法通電進入系統檢測；目前保留於研究清單，未執行任何軟體探測或變更。

---

## 4. `[Reviewer]` 全機群稽核總結：無殘留退場與共同 `[未驗證]` 邊界

- **退場清潔度（4/4 實測裝置全數 PASS）**：四支實測手機退場前皆核驗 `/data/local/tmp` 清空、`stay_on_while_plugged_in=0`、無殘留 `adb forward` 或探針程序、測試拍錄之樣本媒體全數移除且原個人媒體數前後一致，主機端僅保留正式腳本、原始採證資料、KPI JSON 與可逆 Manifest。
- **共同客觀 `[未驗證]` 邊界（受物理條件、系統權限或鎖屏限制，非漏測）**：
  - 實體聲學與機械互動（喇叭實聽音質、聽筒、耳機孔、實體按鍵觸感、全螢幕人工觸控格點與 OLED 肉眼烙印）。
  - 實體射頻與外部實體配件（室外 GNSS 鎖星、實體 NFC 讀卡、有效門號通話與行動上網、實體 USB OTG／HDMI／Qi 配件實接）。
  - 權限硬邊界（Pixel 7 Android 16 shell 無法關 NFC 與查 Widevine L1/L3；Pixel 3 BFU PIN 鎖狀態下之前景冷啟動與 OEM 解鎖開關 UI 狀態；Xperia X eMMC 壽命暫存器遭 SELinux 阻擋；Xperia S 2011 年 eMMC 無壽命暫存器與電量計僅回報設計值）。

---

## 5. 全機群一鍵可逆還原索引（免重置）

| 裝置 | 還原 Manifest 與指令（多份 Manifest 須依時間倒序還原） |
|---|---|
| **Pixel 7** | ① `.venv\Scripts\python.exe scripts\pixel7\r3_tuning.py restore --manifest reports\29141FDH2007G0\29141FDH2007G0_r2_manifest_20261215_174232.json`<br>② `.venv\Scripts\python.exe scripts\pixel7\pixel7_tuning.py restore --manifest reports\29141FDH2007G0\29141FDH2007G0_tuning_manifest_20261215_154902.json` |
| **Pixel 3** | 依序還原 Phase 5 → Phase 4 → Phase 3 → Phase 2 → Phase 1（完整 5 行指令見 [pixel3_complete_audit_and_tuning_report.md](pixel3_complete_audit_and_tuning_report.md#L106-L121)） |
| **Xperia X** | `.\scripts\Invoke-Tuning.ps1 -Serial CB512AE2BS -Mode Restore -Manifest reports\CB512AE2BS\CB512AE2BS_tuning_manifest_20261213_172212.json -AdbPath <adb>`（四輪整合於單一主清單，含 `.round1–3.bak.json`） |
| **Xperia S** | 依序還原 Phase 4（`Invoke-LegacyPhase4Tuning.ps1`）→ Phase 3 → Phase 2 → Phase 1（完整指令見 [xperia_s_diagnosis_and_tuning_report.md](xperia_s_diagnosis_and_tuning_report.md#L152-L171)） |

---

## 6. 跨裝置組合分工建議（務實複用藍圖）

立足各機實測強項與殘值，**全部不建議投入拆機維修（換原廠螢幕／電池／指紋排線均高於舊機殘值）**，建議直接採「分層專職」部署：

1. **Pixel 7（主力運算／自動化層）**：擔任**插電熄屏定時網頁自動化節點**（`adb` + Chrome CDP＋AdGuard DoT＋80% 充電上限＋USB-PD 直供 SoC），並保留原生 `pKVM` ARM64 Linux VM 與 `DeviceAsWebcam` USB 視訊攝影機彈性，同時兼任完整現代備用機與 2FA。
2. **Pixel 3（高畫質視覺／桌控層）**：搭配 2A+ 牆充與定時插座，擔任**低功耗 OLED 區網儀表板／2FA 備援機**或 **4K OIS 區網事件攝影機／NNAPI 邊緣視覺節點**（影像直寫 NAS，避開 Type A 80–90% 磨耗寫入）。
3. **Xperia X（專職無損音訊／監看層）**：接 5V/2A 牆充擔任**高解析音訊串流播放器**（ALAC/DSD/FLAC 硬解＋LDAC／aptX＋USB OTG DAC）或 **Camera2 FULL 縮時／HTTPS 區網看板**（ISRG Root X1 有效至 2035）。
4. **Xperia S（純離線／區網看板層）**：維持純 HTTP 區網或離線使用，擔任**固定式電子相框／區網文字看板**（可另接 Micro-HDMI 線驗證 1080p 輸出）或**離線相簿／音樂／硬體 FM 隨身機**。
