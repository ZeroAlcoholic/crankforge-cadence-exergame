# 07 架構重診：感測器、遊戲、畫面要放在哪裡（去電腦化方案比較）

> 2026-12-15。起因：使用者指出「一定要透過電腦＋HDMI」過度工程，且電腦離電視有距離。
> 證據層級：**[文件]** 官方或規格文件；**[社群]** 論壇、部落格、測試文章；**[推論]** 由前兩者推出、未實測。本檔所有方案**都還沒有在本專案實機測過**。

---

## 一、診斷：原架構為什麼變複雜

推導鏈：

1. 研究文件一開始選了 **Python + bleak** 寫核心程式。
2. → 必須有一台 Windows 電腦連 DA1605。
3. → 遊戲畫面在電腦上，要看大螢幕就得拉 **HDMI** 到電視。
4. → 車把要操作，又多一台 **副屏**，再多一條 **WebSocket**。
5. → 想甩掉電腦，Phase 2 又排了 **ESP32**。

**根因**：第 1 步的語言選擇不是硬體限制，卻決定了後面所有裝置。DA1605 本身只需要「一個能連 BLE 的東西」加「一個能顯示的東西」。

**判準**：最少裝置數＝1（一台同時能連 BLE、跑遊戲、出畫面的裝置）。每多一台裝置都要說得出非它不可的理由。

---

## 二、可用的積木（已查證）

| 積木 | 事實 | 層級 |
|---|---|---|
| 網頁藍牙（Web Bluetooth） | Android 版 Chrome 可用；**只能在安全來源**（`https://` 或 `localhost`）使用；第一次連線要使用者點按鈕、從清單選裝置。Android WebView **不支援**。 | [文件] |
| Chrome Android 版本下限 | Chrome 139 起需要 Android 10；Android 8/9 停在 Chrome 138；Android 6 停在 Chrome 106。 | [文件] |
| 現成網頁騎乘 App | Auuki、Bfree、workin 等都是「純網頁＋網頁藍牙」連騎乘感測器，證明這條路可行。 | [社群] |
| GitHub Pages | 免費、自動 HTTPS。**免費方案只能用公開 repo**，網站本身一律公開。私有 repo 要 Pro（約 US$4/月）。 | [文件] |
| 手機投影到電視 | Android 8+ 可用 Google Home「投放螢幕」到 Chromecast／Google TV。**Pixel 不支援 Miracast**。 | [文件] |
| 投影延遲 | 理想約 100 ms，實測常見 260–650 ms，網路差時 1–3 秒。 | [社群] |
| Cast 自訂接收端（Web Receiver） | 電視（Chromecast／Google TV）自己跑一個網頁，手機只傳小訊息。需註冊 Cast 開發者帳號，**一次性 US$5**，處理最多 48 小時。 | [文件] |
| Presentation API 投任意網頁 | Android 版 Chrome 只能投「已註冊的 Cast 接收端」，**不能投任意網址**。 | [文件] |
| Android TV／Google TV 上的 Chrome | 官方沒有；可側載 APK。側載後網頁藍牙能否用 **查無證據**。 | [社群]／未知 |
| Android TV 原生 App | Android 平台有標準 BLE 連線 API，Android TV 屬同平台。個別電視盒的 BLE 支援度要逐台確認。 | [文件]＋[推論] |
| ESP32 橋接 | ESP32 當 BLE 用戶端讀踏頻，再開 WebSocket 網頁伺服器，是常見 DIY 組合，但沒有現成的完整專案。 | [社群] |
| 現成 App 只用踏頻器 | RGT 等主流騎乘 App 明說「只有速度／踏頻感測器不能用」，要智慧訓練台或功率計。沒找到只吃踏頻的 Android TV 遊戲。 | [社群] |

---

## 三、方案全覽

| # | 方案 | 裝置數 | 要買 | 畫面延遲 | 難度 | 主要風險 |
|---|---|---|---|---|---|---|
| **A** | **手機單機**：手機 Chrome 開網頁，網頁藍牙連 DA1605，看手機螢幕 | 1 | 無 | 0 | ★ | 螢幕小（5–6 吋） |
| **B** | **A＋投影**：同 A，畫面用「投放螢幕」投到電視 | 1＋電視 | 電視不支援 Cast 時要買 Chromecast | 0.1–3 s | ★ | 延遲不穩；手機要一直亮著 |
| **C** | **A＋Cast 接收端**：手機讀感測器，電視自己畫遊戲，手機只傳數字 | 1＋電視 | US$5 一次 | 只有訊息延遲（[推論] 遠小於投影） | ★★★ | 要支援 Cast 的電視；要寫兩個網頁 |
| D | 平板單機：同 A，換 7 吋以上平板 | 1 | 可能要買 | 0 | ★ | Nexus 7 還沒去肥，且只到 Chrome 106 |
| E | 電視盒原生 App：Android TV 盒自己連 BLE、自己畫 | 1 | 電視盒 | 0 | ★★★★ | 要寫 Android App；BLE 支援度逐台不同 |
| F | ESP32 橋接：ESP32 連 DA1605，電視瀏覽器開 ESP32 的網頁 | 1＋電視 | ESP32（約 NT$150–300） | 小 | ★★★ | 電視瀏覽器效能；網頁要放在 ESP32 上（見四-3） |
| G | 小電腦放電視旁：舊筆電或迷你電腦，短 HDMI 線 | 1＋電視 | 視情況 | 0 | ★★ | 又多一台要開機的電腦 |
| H | 原架構：遠端電腦＋長 HDMI＋副屏 | 3 | 長線 | 0 | ★★★★ | 使用者已否決 |

---

## 四、關鍵細節

### 1. 網頁放哪裡（A–D 都要）
網頁藍牙一定要 `https`。選項：

| 放置處 | 費用 | 程式碼公開？ | 備註 |
|---|---|---|---|
| **GitHub Pages** | 免費 | 免費方案必須公開 repo | 推到 GitHub 就自動上線，最單純 |
| Cloudflare Pages／Netlify／Vercel | 免費額度 | 可接私有 repo（[社群]，未逐家核對） | 多一個平台帳號 |
| 手機本機 `localhost` | 免費 | 不上網 | 要在手機裝 Termux 開伺服器，較麻煩 |

加上 **PWA 離線快取**：第一次開過之後，沒網路也能玩（[推論]，標準 Service Worker 行為）。
**本專案沒有個資，只有程式與遊戲素材，公開 repo 可接受**；踏頻紀錄留在手機，不上傳。

### 2. 手機與電腦搶感測器
DA1605 的 BLE 同時只能連一台。這台 Windows 電腦已經看得到「Bryton Cadence」。若 Windows 自動連上，手機會掃不到。改用手機時，先關電腦藍牙或在 Windows 移除這個裝置。[推論]

### 3. 混合內容陷阱（F 方案）
`https` 網頁（例如 GitHub Pages）**不能**連區網的 `ws://`（瀏覽器會擋混合內容）。所以 F 方案的網頁必須直接放在 ESP32 上用 `http` 提供，不能放 GitHub Pages。[文件：瀏覽器混合內容規則]

### 4. 投影延遲對這個遊戲的影響（B 方案）
- 踏頻本來就約 1 秒更新一次，遊戲已設計 4–5 秒地形預告和 1.5 秒寬容判定。
- 所以 0.3 秒左右的延遲可接受；1–3 秒會讓「踩快→畫面加速」明顯脫節。[推論]
- 只能實測：在自家 Wi-Fi 投影後，用手機碼錶同時入鏡拍照比對。

### 5. 程式語言
A–D 全部用 **JavaScript**（網頁）。文件 05 的五段訊號管線、文件 06 的控制原語都是純數學，可原樣搬過來。
**Python 只剩一個用途**：離線回放測試。也可以改用 Node 跑同一份 JS，讓程式只有一份。

---

## 五、建議

**主線：A → B（必要時升級 C）。一支手機、一份網頁、放 GitHub Pages。**

| 步驟 | 內容 | 要買 |
|---|---|---|
| 1 | Phase 0 改成網頁：手機 Chrome 開 GitHub Pages 上的驗證頁，連 DA1605，顯示 RPM 與通知間隔，可下載 `.jsonl`。 | 無 |
| 2 | 遊戲原型照樣是網頁，先在手機螢幕上玩（方案 A）。 | 無 |
| 3 | 想看電視：電視支援 Cast 就直接投放螢幕（方案 B），實測延遲。 | 看電視 |
| 4 | 延遲太大才做 Cast 接收端（方案 C）。 | US$5 |

**手機**：Pixel 3（Android 12、Chrome 新、觸控正常，接 2 A 以上充電器）或 Pixel 7（效能最強，但另一專案在用、觸控不靈）。Xperia X 停在 Chrome 138，可當備援。

**不建議**：E（要寫原生 App，成本最高）、H（已否決）。F 留到 Phase 2 真的要做 AS5600 旋鈕感測時再評估，那時 ESP32 本來就在。

---

## 六、待使用者決定

1. **電視型號／有沒有 Cast（Chromecast 內建或 Google TV）**：決定 B、C 能不能走。
2. **接受 repo 公開嗎**：決定用 GitHub Pages，還是用可接私有 repo 的平台。
3. **同意放棄 Python 核心、改純網頁嗎**：這會改寫 `docs/ROADMAP.md` 的 Phase 0–1 與 README 的路線圖。

---

## 來源

- Chrome 開發者文件：Web Bluetooth（安全來源、Android 支援、WebView 不支援）— https://developer.chrome.com/docs/capabilities/bluetooth
- MDN：Web Bluetooth API — https://developer.mozilla.org/en-US/docs/Web/API/Web_Bluetooth_API
- Chrome 139 起需 Android 10 — https://9to5google.com/2025/06/26/google-chrome-android-versions-no-longer-supported-2025/ ；https://groups.google.com/a/chromium.org/g/chromium-dev/c/vEZz0721rUY
- Chrome 106 為 Android 6 最後版本 — https://groups.google.com/a/chromium.org/g/chromium-dev/c/z_RvoPoIeoM
- 網頁騎乘 App：Auuki — https://awesome.ecosyste.ms/projects/github.com%2Fdvmarinoff%2FAuuki ；Bfree — https://github.com/OlliV/bfree ；workin — https://www.github.com/jsmolka/workin
- GitHub Pages 方案限制 — https://docs.github.com/en/get-started/learning-about-github/githubs-plans ；HTTPS — https://docs.github.com/en/pages/getting-started-with-github-pages/securing-your-github-pages-site-with-https
- Android 投放螢幕 — https://support.google.com/chromecast/answer/6059461 ；Pixel 不支援 Miracast — https://www.googlenestcommunity.com/t5/Streaming/Pixel-9-fails-to-connect-with-my-Chromecast/m-p/716560/highlight/true
- 投影延遲 — https://www.androidpolice.com/2014/07/11/this-one-simple-trick-calculating-your-chromecast-screen-casting-latency-is-as-easy-as-pulling-out-your-camera/ ；https://us.ktcplay.com/blogs/product-comparisons/miracast-vs-airplay-vs-chromecast-latency
- Cast 註冊費 — https://developers.google.com/cast/docs/registration ；自訂接收端 — https://developers.google.com/cast/docs/caf_receiver/
- Presentation API（Android 只能投已註冊接收端）— https://developer.chrome.com/blog/presentation-api ；https://groups.google.com/a/chromium.org/g/blink-dev/c/HZ_ZHEE9oDo
- Android TV 側載瀏覽器 — https://androidtvnews.com/android-tv-web-browser/
- Android BLE API — https://developer.android.com/guide/topics/connectivity/bluetooth-le
- ESP32 WebSocket 伺服器 — https://randomnerdtutorials.com/esp32-websocket-server-sensor/
- 主流 App 不支援只用踏頻器（RGT）：僅見於搜尋結果摘要，未開原文頁確認。
