# 10 開源引擎、套件與 CC0 素材選型清單（取代純 JS 手刻）

> **日期**：2026-12-15
> **修訂緣由**：使用者明確指出「純 JS 手刻畫面與音效依過往經驗相當不漂亮，應妥善調用 Three.js 等成熟開源套件與公開素材」。本檔確立 CRANKFORGE 的**商業級開源技術棧、CC0 美術/音效資產來源，以及 Pixel 3（Adreno 630）鎖定 60fps 的 WebGL2 效能規範**。

---

## 一、核心開源套件選型（全部 MIT 授權、可商用、零後端）

| 層級 | 選用套件 | 取代原本手刻 | 關鍵商業級能力 | 載入方式 |
|---|---|---|---|---|
| **3D 渲染引擎** | **Three.js** (`three@0.172.0`) | 手刻 Canvas 2D 多邊形與偽視差 | 真 3D 透視速度感、`CatmullRomCurve3` / `TubeGeometry` 氣流絲帶、`THREE.InstancedMesh`（百個發光棱鏡與峽谷柱單一 Draw Call）、`FogExp2` 大氣霧化、`GLTFLoader` 載入外部 `.glb` 模型 | Native ES Import Map（零打包摩擦，未來可無痛切 Vite） |
| **後製光影** | **pmndrs/postprocessing** (`postprocessing@6.36.7`) | 手刻 Canvas 2D 光暈與震動 | **半解析度 `BloomEffect`（`resolutionScale: 0.5`）** 打造霓虹／太陽朋克發光質感、`VignetteEffect`（衝刺與 Coyote Time 柔和邊框提示），效能遠勝 Three 內建 `EffectComposer` | Native ES Import Map |
| **動態音樂與音效** | **Tone.js** (`tone@15.0.4`) | 手刻原生 Web Audio 震盪器與排程器 | 樣本級精準 `Tone.Transport`、`Tone.Draw.schedule()` 音畫同步、`Tone.PolySynth` / `Tone.MonoSynth` / `Tone.MembraneSynth` / `Tone.NoiseSynth` 搭配 `Tone.Reverb`、`Tone.FeedbackDelay`、`Tone.Filter`、`Tone.Limiter`，同時支援 `Tone.Player` 載入外部音效 | Native ES Import Map |
| **感測與物理核心** | 自研純 JS（`src/web/signal/`、`src/web/mapper/`） | — | 四軌並行 DSP、EWMA 基準、高原曲線、施密特遲滯、Coyote Time（已通過 7/7 `node:test`） | 原生 ESM（零 DOM） |

---

## 二、CC0（公眾領域，可免費商用）外部素材來源與熱插拔規範

透過 `src/web/render/asset-registry.js` 的 **GLB 熱插拔架構**：開局先嘗試載入 `src/web/assets/models/*.glb`；若尚未放入外部模型，自動降級為精緻的低多邊形發光程序化 3D 載具／棱鏡／遺跡，**隨時將下載的 CC0 `.glb` 放進資料夾即可一秒換裝，零程式碼改動**。

| 素材類型 | 推薦來源（全 CC0，可直接商業販售） | 建議取用包 | 對應本遊戲物件 |
|---|---|---|---|
| **3D 載具與科幻場景** | **[Kenney.nl](https://kenney.nl/assets)** | *Space Kit*、*Racing Kit*、*Sci-Fi Base* | `rider.glb`（懸浮光輪車）、`gate.glb`（高低空分岔傳送門）、`barrier.glb`（蓄力結晶牆） |
| **風格化低多邊形角色／自然** | **[Quaternius](https://quaternius.com/)** | *Stylized Nature MegaKit*、*Sci-Fi Essentials* | `rock.glb`（峽谷岩柱）、`crystal.glb`（氣流棱鏡） |
| **風格化建築與道具** | **[KayKit](https://kaykit.itch.io/)** | *Space Base Bits*、*City Builder Bits* | 中遠景遺跡、能量塔、綠洲建築 |
| **社群 CC0 GLB 搜尋** | **[Poly Pizza](https://poly.pizza/)**（篩選 CC0） | 單品 `.glb` 挑選 | 特殊 Boss / 沙暴巨獸 / 獎盃 |
| **音效 SFX（CC0）** | **[Kenney Audio](https://kenney.nl/assets/category:Audio)** | *Sci-Fi Sounds*、*Impact Sounds*、*UI Audio* | 吃棱鏡、破障撞擊、衝刺點火、補水綠洲（由 `Tone.Player` 播放） |

---

## 三、Pixel 3（Snapdragon 845 / Adreno 630）鎖定 60fps 渲染紀律

參考商業行動端 Three.js 跑酷最佳實踐，實作嚴守以下 6 條硬標準：
1. **DPR 鎖定 `Math.min(window.devicePixelRatio, 1.5)`**：減少行動 GPU 70% 像素填充負荷。
2. **Half-Resolution Bloom（`resolutionScale: 0.5`, `mipmapBlur: true`）**：保留電影級發光質感，同時把後製成本壓到最低；並在除錯面板提供一鍵切換畫質（高 / 中 / 極速關閉 Bloom）。
3. **Draw Calls `< 50`**：棱鏡、峽谷柱、地面光格線、粒子全部採 **`THREE.InstancedMesh`**（每類物件僅 1 次 Draw Call）。
4. **禁用昂貴實時陰影與 PBR**：發光元素用 `MeshBasicMaterial`（支援 HDR 超過 `1.0` 觸發 Bloom），環境幾何用輕量 `MeshLambertMaterial`＋三點方向/半球光＋`FogExp2` 大氣透視。
5. **零每幀 GC**：所有粒子、棱鏡與障礙採預配置固定物件池（Object Pool），渲染迴圈內零 `new THREE.Vector3()` 或材質建立。
6. **PWA 離線快取**：Service Worker 同步快取 Import Map 的 ESM 套件與本地 `.glb` 模型，首次載入後即可完全離線暢玩。
