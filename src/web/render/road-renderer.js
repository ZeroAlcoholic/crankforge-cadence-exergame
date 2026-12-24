/**
 * CRANKFORGE: Grand Tour 3D — Photorealistic Real-Asset Renderer v5.0.
 *
 * ZERO crude hand-drawn procedural scenery:
 *  - 100% Real 2K Poly Haven HDRI skies & PBR environment reflections per stage
 *  - 100% Real Poly Haven PBR textures (Asphalt, Grass, Red Canyon Rock, Snow, Urban Cobblestone)
 *  - High-detail realistic Ferrari 458 .glb (Draco-compressed) with clearcoat paint & spinning wheels
 *  - Real 3D .glb stage props: Alpine trees/tents, Canyon cliffs/boulders, Glacier snow pines,
 *    Neon City skyscrapers, real curved streetlights, highway signs, grandstands & start arches
 *  - Three.js EffectComposer + UnrealBloomPass + OutputPass cinematic post-processing
 *  - Dynamic hot-swappable stage loader (`loadStage(course)`) for multi-stage career & league play!
 */

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { highTrackDeckY } from '../game/parkour-physics.js';
import { RidePickupMeshes } from './ride-pickup-meshes.js';
import { KickerMeshes } from './kicker-meshes.js';
import { PursuerMesh } from './pursuer-mesh.js';
import { PowerUpFx } from './power-up-fx.js';
import { ExhaustFlames } from './exhaust-flames.js';
import { GhostCar, GHOST_LANE } from './ghost-car.js';
import { castsCarShadow } from './car-parts.js';
import { StageScopedCache } from './stage-scoped-cache.js';
import { mergeStaticScenery } from './scenery-merge.js';
import { warmUpShaders } from './shader-warmup.js';
import {
  createReachProfile, terrainRow, terrainHeightAt, groundRowCount, groundRowPoints, groundRowIndices,
} from './terrain-profile.js';

const ROAD_HALF_WIDTH = 4.0;
const CURB_WIDTH = 0.65;

export class RoadWorldRenderer {
  constructor(container) {
    this.container = container;
    this.course = null;

    this.dracoLoader = new DRACOLoader();
    this.dracoLoader.setDecoderPath('https://www.gstatic.com/draco/versioned/decoders/1.5.7/');
    this.gltfLoader = new GLTFLoader();
    this.gltfLoader.setDRACOLoader(this.dracoLoader);

    this.texLoader = new THREE.TextureLoader();
    this.rgbeLoader = new RGBELoader();

    this.models = {};
    this.hdriCache = new StageScopedCache((e) => {
      e.background.dispose();
      e.envTarget.dispose();
    });
    this.texCache = new StageScopedCache((tex) => tex.dispose());

    this.worldGroup = null;
    this.playerGroup = new THREE.Group();
    this.powerUpFx = new PowerUpFx(this.playerGroup);
    this._chaseCam = 0;
    this.playerWheels = [];
    this.rivalMeshes = [];
    this.ringMeshes = [];
    this.padMeshes = [];
    this.gateMeshes = [];
    this.barrierMeshes = [];
    this.collapseWall = null;
    this._padMat = null;

    this.bloomEnabled = true;
    this.shakeIntensity = 0;
    this._camYOff = 0;
    this.crankPulse = 0;

    // Reusable scratch vectors (zero per-frame GC)
    this._vPos = new THREE.Vector3();
    this._vLook = new THREE.Vector3();
    this._camPos = new THREE.Vector3();
    this._camLook = new THREE.Vector3();
    this._currentCamPos = new THREE.Vector3(0, 3, 8);
    this._currentCamLook = new THREE.Vector3(0, 2, -20);
    this._camInitialized = false;
    this._dummy = new THREE.Object3D();

    // Spark burst pool
    this.MAX_SPARKS = 80;
    this.sparks = Array.from({ length: this.MAX_SPARKS }, () => ({
      active: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, life: 0, maxLife: 0.45, scale: 0.25,
    }));
    this._sparkCursor = 0;

    // 3D Breakable Barrier Debris Pool (wood / rock / ice / neon chunks flying past camera!)
    this.MAX_DEBRIS = 48;
    this.debris = Array.from({ length: this.MAX_DEBRIS }, () => ({
      active: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0,
      rx: 0, ry: 0, rz: 0, vrx: 0, vry: 0, life: 0, maxLife: 1.1, scale: 0.4,
    }));
    this._debrisCursor = 0;
    this._camRoll = 0;
    this._airCamBlend = 0;
  }

  async _loadGlb(name) {
    if (this.models[name]) return this.models[name];
    try {
      const gltf = await this.gltfLoader.loadAsync(`./assets/models/${name}`);
      this.models[name] = gltf.scene;
      return gltf.scene;
    } catch (err) {
      console.warn(`[Render] Model ${name} unavailable:`, err?.message || err);
      return null;
    }
  }

  _loadTex(file, repeatX = 1, repeatY = 1, isColor = true) {
    const key = `${file}_${repeatX}_${repeatY}_${isColor}`;
    if (this.texCache.has(key)) return this.texCache.get(key);
    const tex = this.texLoader.load(
      `./assets/textures/${file}`,
      undefined,
      undefined,
      (err) => console.warn(`[Render] Texture ${file} failed:`, err?.message || err)
    );
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeatX, repeatY);
    if (isColor) tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    this.texCache.set(key, tex);
    return tex;
  }

  /**
   * Download the next stage's sky into the HTTP cache during the current ride, so the
   * auto-continue switch does not stall on a phone connection. Bytes only: decoding and the
   * environment-map build happen at stage load, because doing GPU work mid-ride causes a hitch.
   */
  prefetchStageAssets(stageCfg) {
    const file = stageCfg?.hdri;
    if (!file || this.hdriCache.has(file)) return;
    fetch(`./assets/env/${file}`, { priority: 'low' }).catch((err) => {
      console.warn(`[Render] prefetch of ${file} failed; it will load at stage switch:`, err?.message || err);
    });
  }

  async _loadHdri(filename) {
    if (this.hdriCache.has(filename)) return this.hdriCache.get(filename);
    try {
      const hdrTex = await this.rgbeLoader.loadAsync(`./assets/env/${filename}`);
      hdrTex.mapping = THREE.EquirectangularReflectionMapping;
      const pmrem = new THREE.PMREMGenerator(this.renderer);
      const envRT = pmrem.fromEquirectangular(hdrTex);
      pmrem.dispose();
      const entry = { background: hdrTex, environment: envRT.texture, envTarget: envRT };
      this.hdriCache.set(filename, entry);
      return entry;
    } catch (err) {
      console.warn(`[Render] HDRI ${filename} fallback:`, err?.message || err);
      return null;
    }
  }

  async init(initialCourse, onProgress) {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    this.renderer.setSize(w, h);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2(0xbfdcf0, 0.0018);

    this.camera = new THREE.PerspectiveCamera(64, w / h, 0.35, 560);

    // Cinematic Post-Processing (UnrealBloomPass + OutputPass)
    this.composer = new EffectComposer(this.renderer);
    this.renderPass = new RenderPass(this.scene, this.camera);
    this.bloomPass = new UnrealBloomPass(new THREE.Vector2(w, h), 0.32, 0.45, 0.85);
    this.outputPass = new OutputPass();
    this.composer.addPass(this.renderPass);
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(this.outputPass);

    // Lights
    this.hemiLight = new THREE.HemisphereLight(0xdff2ff, 0x3b5936, 1.0);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xfff5e0, 2.3);
    this.sunLight.position.set(65, 85, 45);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(1024, 1024);
    this.sunLight.shadow.camera.near = 10;
    this.sunLight.shadow.camera.far = 210;
    this.sunLight.shadow.camera.left = -45;
    this.sunLight.shadow.camera.right = 45;
    this.sunLight.shadow.camera.top = 45;
    this.sunLight.shadow.camera.bottom = -45;
    this.sunLight.shadow.bias = -0.0005;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    onProgress?.('載入真實寫實法拉利超跑與 3D 場景模型庫...');
    await this._preloadAllModels();
    this._setupVehiclesAndEffects();

    await this.loadStage(initialCourse, onProgress);

    this._onResize = () => this.resize();
    window.addEventListener('resize', this._onResize);
  }

  async _preloadAllModels() {
    const names = [
      'hero_supercar.glb',
      'racer_player.glb', 'racer_rival1.glb', 'racer_rival2.glb', 'racer_boss.glb',
      'tree_pine.glb', 'tree_snow.glb', 'tree_oak.glb', 'tree_autumn.glb',
      'rock_large.glb', 'cliff_block.glb', 'cliff_large.glb', 'bush.glb', 'bridge.glb', 'tent_camp.glb',
      'building_a.glb', 'building_b.glb', 'building_c.glb', 'building_d.glb',
      'streetlight.glb', 'sign_arrow.glb',
      'arch_start.glb', 'barrier_red.glb', 'grandstand.glb', 'flag_checkered.glb', 'pit_tent.glb',
    ];
    await Promise.all(names.map((n) => this._loadGlb(n)));
  }

  /**
   * Hot-swap to any of the 4 distinct real-asset stages!
   */
  async loadStage(course, onProgress) {
    this.course = course;
    const cfg = course.stage;
    this.texCache.beginStage();
    this.hdriCache.beginStage();

    onProgress?.(`載入【${cfg.name}】真實 2K HDRI 天空與 PBR 材質...`);
    const hdri = await this._loadHdri(cfg.hdri);
    if (hdri) {
      this.scene.background = hdri.background;
      this.scene.environment = hdri.environment;
    } else {
      this.scene.background = new THREE.Color(cfg.fogColor);
      // The previous stage's reflections are released once this stage is built: drop them now.
      this.scene.environment = null;
    }

    this.scene.fog.color.setHex(cfg.fogColor);
    this.scene.fog.density = cfg.fogDensity;
    this.sunLight.color.setHex(cfg.sunColor);
    this.sunLight.intensity = cfg.sunIntensity;
    this.hemiLight.color.setHex(cfg.hemiSky);
    this.hemiLight.groundColor.setHex(cfg.hemiGround);
    this.renderer.toneMappingExposure = cfg.exposure;
    this.bloomPass.strength = cfg.bloomStrength;
    // Optional per-stage overrides; every stage resets them so one stage's look never leaks into the next.
    this.bloomPass.threshold = cfg.bloomThreshold ?? 0.85;
    this.hemiLight.intensity = cfg.hemiIntensity ?? 1.0;
    this.scene.environmentIntensity = cfg.envIntensity ?? 1.0;
    if (this.headlight) this.headlight.intensity = cfg.isNight ? (cfg.headlightIntensity ?? 8.5) : 0;

    // Remove previous stage geometry cleanly
    if (this.worldGroup) {
      this.kickerMeshes?.dispose();
      this.pursuer?.dispose();
      this.scene.remove(this.worldGroup);
      this.worldGroup.traverse((obj) => {
        if (obj.isMesh && obj.geometry && obj.userData.stageOwned) {
          obj.geometry.dispose();
        }
      });
    }
    this.worldGroup = new THREE.Group();
    this.scene.add(this.worldGroup);
    this.ridePickupMeshes = new RidePickupMeshes(this.worldGroup);
    this.kickerMeshes = new KickerMeshes(this.worldGroup);
    this.pursuer = new PursuerMesh(this.worldGroup);
    this.padMeshes = [];
    this.ringMeshes = [];
    this.gateMeshes = [];
    this.barrierMeshes = [];
    this.collapseWall = null;
    this._camYOff = 0;
    this._airCamBlend = 0;
    this._camInitialized = false;

    onProgress?.(`建構【${cfg.name}】3D 賽道與真實場景模型...`);
    this._buildStageRoadAndTerrain(cfg);
    this._populateStageScenery(cfg);
  }

  /** Ground cross-section at road frame f, cut back where it would reach over other road. */
  _terrainRowAt(cfg, f) {
    // A gap hazard gets a -24 m abyss under the broken bridge.
    const abyss = (cfg.parkourHazards || []).some(
      (h) => h.type === 'gap' && f.s >= h.startM - 2 && f.s <= h.endM + 2
    );
    return terrainRow(f.s, this.course.totalLength, {
      isCity: cfg.sceneryStyle === 'neon_city',
      reachL: this._roadReach(f.s, -1),
      reachR: this._roadReach(f.s, 1),
      abyss,
    });
  }

  /** Puts a scenery prop on the ground surface; false when that spot is another road's ground. */
  _dropOntoTerrain(cfg, f, p, lateral) {
    const h = terrainHeightAt(this._terrainRowAt(cfg, f), lateral);
    if (h === null) return false;
    p.y = f.pos.y + h;
    return true;
  }

  _buildStageRoadAndTerrain(cfg) {
    const SEGMENTS = groundRowCount(this.course.totalLength);
    this._roadReach = createReachProfile(this.course, SEGMENTS);
    const totalLen = this.course.totalLength;

    const roadPos = [], roadNorm = [], roadUv = [], roadIdx = [];
    const linePos = [], lineUv = [], lineIdx = [];
    const edgePos = [], edgeIdx = [];
    const curbPos = [], curbUv = [], curbIdx = [];
    const groundPos = [], groundUv = [], groundIdx = [];

    for (let i = 0; i <= SEGMENTS; i++) {
      const s = (i / SEGMENTS) * totalLen;
      const f = this.course.sampleAtDistance(s);
      const vRoad = s / 6.0;

      // 1. Asphalt Road
      const rL = f.pos.clone().addScaledVector(f.right, -ROAD_HALF_WIDTH);
      const rR = f.pos.clone().addScaledVector(f.right, ROAD_HALF_WIDTH);
      roadPos.push(rL.x, rL.y + 0.06, rL.z, rR.x, rR.y + 0.06, rR.z);
      roadNorm.push(f.up.x, f.up.y, f.up.z, f.up.x, f.up.y, f.up.z);
      roadUv.push(0, vRoad, 1, vRoad);

      // 2. Center Dashed Line
      const cL = f.pos.clone().addScaledVector(f.right, -0.14);
      const cR = f.pos.clone().addScaledVector(f.right, 0.14);
      linePos.push(cL.x, cL.y + 0.09, cL.z, cR.x, cR.y + 0.09, cR.z);
      lineUv.push(0, s / 4.2, 1, s / 4.2);

      // 3. Crisp White Edge Lines
      const eL0 = f.pos.clone().addScaledVector(f.right, -(ROAD_HALF_WIDTH - 0.12));
      const eL1 = f.pos.clone().addScaledVector(f.right, -(ROAD_HALF_WIDTH - 0.28));
      const eR0 = f.pos.clone().addScaledVector(f.right, ROAD_HALF_WIDTH - 0.28);
      const eR1 = f.pos.clone().addScaledVector(f.right, ROAD_HALF_WIDTH - 0.12);
      edgePos.push(
        eL0.x, eL0.y + 0.085, eL0.z,
        eL1.x, eL1.y + 0.085, eL1.z,
        eR0.x, eR0.y + 0.085, eR0.z,
        eR1.x, eR1.y + 0.085, eR1.z
      );

      // 4. Racing Curbs
      const cOutL = f.pos.clone().addScaledVector(f.right, -(ROAD_HALF_WIDTH + CURB_WIDTH));
      const cOutR = f.pos.clone().addScaledVector(f.right, ROAD_HALF_WIDTH + CURB_WIDTH);
      curbPos.push(
        cOutL.x, cOutL.y + 0.08, cOutL.z,
        rL.x, rL.y + 0.08, rL.z,
        rR.x, rR.y + 0.08, rR.z,
        cOutR.x, cOutR.y + 0.08, cOutR.z
      );
      const vCurb = s / 3.0;
      curbUv.push(0, vCurb, 1, vCurb, 0, vCurb, 1, vCurb);

      // 5. Sculpted PBR Terrain Mesh (flat urban deck for city stage, dramatic relief for nature stages)
      const row = this._terrainRowAt(cfg, f);
      for (const gp of groundRowPoints(f, row)) {
        groundPos.push(gp.x, gp.y, gp.z);
        groundUv.push(gp.lateral / 12, s / 12);
      }

      if (i < SEGMENTS) {
        // Real physical gap cut-out! Skip road triangles inside gap hazards so the canyon chasm is truly open!
        const sMid = ((i + 0.5) / SEGMENTS) * totalLen;
        const inGap = (cfg.parkourHazards || []).some(
          (h) => h.type === 'gap' && sMid >= h.startM && sMid <= h.endM
        );
        if (!inGap) {
          const a = i * 2;
          roadIdx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
          lineIdx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);

          const e0 = i * 4, e1 = (i + 1) * 4;
          edgeIdx.push(e0, e0 + 1, e1, e0 + 1, e1 + 1, e1);
          edgeIdx.push(e0 + 2, e0 + 3, e1 + 2, e0 + 3, e1 + 3, e1 + 2);

          const cb0 = i * 4, cb1 = (i + 1) * 4;
          curbIdx.push(cb0, cb0 + 1, cb1, cb0 + 1, cb1 + 1, cb1);
          curbIdx.push(cb0 + 2, cb0 + 3, cb1 + 2, cb0 + 3, cb1 + 3, cb1 + 2);
        }

        groundIdx.push(...groundRowIndices(i));
      }
    }

    // Asphalt Road with real Poly Haven PBR maps (wet reflective mirror look in Neon Night!)
    const roadGeo = new THREE.BufferGeometry();
    roadGeo.setAttribute('position', new THREE.Float32BufferAttribute(roadPos, 3));
    roadGeo.setAttribute('normal', new THREE.Float32BufferAttribute(roadNorm, 3));
    roadGeo.setAttribute('uv', new THREE.Float32BufferAttribute(roadUv, 2));
    roadGeo.setIndex(roadIdx);
    const roadMesh = new THREE.Mesh(
      roadGeo,
      new THREE.MeshStandardMaterial({
        map: this._loadTex('asphalt_diff.jpg', 1, 1, true),
        normalMap: this._loadTex('asphalt_norm.jpg', 1, 1, false),
        roughnessMap: this._loadTex('asphalt_rough.jpg', 1, 1, false),
        roughness: cfg.roadRoughness,
        metalness: cfg.roadMetalness,
        envMapIntensity: cfg.isNight ? 2.2 : 1.0,
      })
    );
    roadMesh.receiveShadow = true;
    roadMesh.userData.stageOwned = true;
    this.worldGroup.add(roadMesh);

    // Center Dashed Line
    const lineGeo = new THREE.BufferGeometry();
    lineGeo.setAttribute('position', new THREE.Float32BufferAttribute(linePos, 3));
    lineGeo.setAttribute('uv', new THREE.Float32BufferAttribute(lineUv, 2));
    lineGeo.setIndex(lineIdx);
    const dashCanvas = document.createElement('canvas');
    dashCanvas.width = 16; dashCanvas.height = 64;
    const dctx = dashCanvas.getContext('2d');
    dctx.clearRect(0, 0, 16, 64);
    dctx.fillStyle = cfg.isNight ? '#38bdf8' : '#fde047';
    dctx.fillRect(0, 0, 16, 36);
    const dashTex = new THREE.CanvasTexture(dashCanvas);
    dashTex.wrapS = dashTex.wrapT = THREE.RepeatWrapping;
    dashTex.colorSpace = THREE.SRGBColorSpace;
    const lineMesh = new THREE.Mesh(
      lineGeo,
      new THREE.MeshBasicMaterial({ map: dashTex, transparent: true })
    );
    lineMesh.userData.stageOwned = true;
    this.worldGroup.add(lineMesh);

    // Edge Lines
    const edgeGeo = new THREE.BufferGeometry();
    edgeGeo.setAttribute('position', new THREE.Float32BufferAttribute(edgePos, 3));
    edgeGeo.setIndex(edgeIdx);
    const edgeMesh = new THREE.Mesh(
      edgeGeo,
      new THREE.MeshBasicMaterial({ color: cfg.isNight ? 0x7dd3fc : 0xf8fafc, transparent: true, opacity: 0.9 })
    );
    edgeMesh.userData.stageOwned = true;
    this.worldGroup.add(edgeMesh);

    // Racing Curbs
    const curbGeo = new THREE.BufferGeometry();
    curbGeo.setAttribute('position', new THREE.Float32BufferAttribute(curbPos, 3));
    curbGeo.setAttribute('uv', new THREE.Float32BufferAttribute(curbUv, 2));
    curbGeo.setIndex(curbIdx);
    curbGeo.computeVertexNormals();
    const curbCanvas = document.createElement('canvas');
    curbCanvas.width = 16; curbCanvas.height = 64;
    const cctx = curbCanvas.getContext('2d');
    cctx.fillStyle = cfg.isNight ? '#06b6d4' : '#ef4444'; cctx.fillRect(0, 0, 16, 32);
    cctx.fillStyle = '#f8fafc'; cctx.fillRect(0, 32, 16, 32);
    const curbTex = new THREE.CanvasTexture(curbCanvas);
    curbTex.wrapS = curbTex.wrapT = THREE.RepeatWrapping;
    curbTex.colorSpace = THREE.SRGBColorSpace;
    const curbMesh = new THREE.Mesh(
      curbGeo,
      new THREE.MeshStandardMaterial({
        map: curbTex,
        roughness: 0.55,
        emissive: new THREE.Color(cfg.isNight ? 0x0ea5e9 : 0x000000),
        emissiveIntensity: cfg.isNight ? 0.65 : 0,
      })
    );
    curbMesh.receiveShadow = true;
    curbMesh.userData.stageOwned = true;
    this.worldGroup.add(curbMesh);

    // Ground Terrain with stage-specific real Poly Haven PBR texture set (Grass / Canyon / Snow / Urban)!
    const groundGeo = new THREE.BufferGeometry();
    groundGeo.setAttribute('position', new THREE.Float32BufferAttribute(groundPos, 3));
    groundGeo.setAttribute('uv', new THREE.Float32BufferAttribute(groundUv, 2));
    groundGeo.setIndex(groundIdx);
    groundGeo.computeVertexNormals();

    const gPrefix = cfg.groundTex;
    const groundMat = new THREE.MeshStandardMaterial({
      map: this._loadTex(`${gPrefix}_diff.jpg`, 1, 1, true),
      normalMap: this._loadTex(`${gPrefix}_norm.jpg`, 1, 1, false),
      roughness: gPrefix === 'snow' ? 0.72 : gPrefix === 'urban' ? 0.45 : 0.9,
      metalness: gPrefix === 'urban' ? 0.15 : 0.02,
    });
    const groundMesh = new THREE.Mesh(groundGeo, groundMat);
    groundMesh.receiveShadow = true;
    groundMesh.userData.stageOwned = true;
    this.worldGroup.add(groundMesh);
  }

  _placeStageProp(modelKey, pos, yaw = 0, scale = 1, castShadow = false, tintHex = null) {
    const proto = this.models[modelKey];
    if (!proto) return null;
    const clone = proto.clone(true);
    clone.position.copy(pos);
    clone.rotation.y = yaw;
    clone.scale.setScalar(scale);
    if (castShadow || tintHex !== null) {
      const tint = tintHex !== null ? new THREE.Color(tintHex) : null;
      clone.traverse((child) => {
        if (child.isMesh) {
          if (castShadow) child.castShadow = true;
          if (tint && child.material) child.material = this._tintedMaterial(child.material, tintHex, tint);
        }
      });
    }
    (this._propTarget || this.worldGroup).add(clone);
    return clone;
  }

  /** One tinted copy per material and tint, shared by every prop with that tint (so they can be merged). */
  _tintedMaterial(material, tintHex, tint) {
    this._tintCache ??= new Map();
    const key = `${material.uuid}|${tintHex}`;
    if (!this._tintCache.has(key)) {
      const m = material.clone();
      if (m.color) m.color.lerp(tint, 0.52);
      this._tintCache.set(key, m);
    }
    return this._tintCache.get(key);
  }

  _populateStageScenery(cfg) {
    // Props go into their own group and are merged at the end (see scenery-merge.js).
    const scenery = new THREE.Group();
    this.worldGroup.add(scenery);
    this._propTarget = scenery;
    try {
      this._placeStageScenery(cfg);
    } finally {
      this._propTarget = null;
    }
    this.sceneryStats = mergeStaticScenery(scenery);
  }

  _placeStageScenery(cfg) {
    const totalLen = this.course.totalLength;
    let seed = 1337 + cfg.index * 997;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    const style = cfg.sceneryStyle;

    // 1. Real 3D Streetlights along Urban Neon stage (and Start/Finish zones of other stages)
    if (this.models['streetlight.glb']) {
      const step = style === 'neon_city' ? 26 : 95;
      for (let s = 18; s < totalLen - 18; s += step) {
        const f = this.course.sampleAtDistance(s);
        const yaw = Math.atan2(f.tangent.x, f.tangent.z);
        for (const side of [-1, 1]) {
          const lp = f.pos.clone().addScaledVector(f.right, side * (ROAD_HALF_WIDTH + 1.4));
          this._placeStageProp('streetlight.glb', lp, yaw + (side > 0 ? Math.PI : 0), 3.4, false);
        }
      }
    }

    // 2. Stage-Specific Real 3D .glb Worlds!
    // A stretched course widens the prop spacing, so the prop count (draw calls on a phone)
    // grows more slowly than the road length.
    const spacing = (style === 'neon_city' ? 18 : 14) * Math.sqrt(cfg.courseStretch || 1);
    for (let s = 12; s < totalLen - 12; s += spacing) {
      const f = this.course.sampleAtDistance(s);
      const roadYaw = Math.atan2(f.tangent.x, f.tangent.z);

      for (const side of [-1, 1]) {
        if (style === 'alpine') {
          const distOut = ROAD_HALF_WIDTH + 3.8 + rand() * 16;
          const p = f.pos.clone().addScaledVector(f.right, side * distOut);
          const key = rand() < 0.65 ? 'tree_pine.glb' : 'tree_oak.glb';
          const treeYaw = rand() * Math.PI * 2;
          const treeScale = 3.8 + rand() * 2.4;
          if (this._dropOntoTerrain(cfg, f, p, side * distOut)) this._placeStageProp(key, p, treeYaw, treeScale, distOut < 11);
          if (rand() < 0.4) {
            const bOut = ROAD_HALF_WIDTH + 2.1 + rand() * 2.2;
            const bp = f.pos.clone().addScaledVector(f.right, side * bOut);
            const bushYaw = rand() * Math.PI * 2;
            const bushScale = 2.0 + rand() * 0.8;
            if (this._dropOntoTerrain(cfg, f, bp, side * bOut)) this._placeStageProp('bush.glb', bp, bushYaw, bushScale);
          }
          if (rand() < 0.08) {
            const tOut = ROAD_HALF_WIDTH + 7.5;
            const tp = f.pos.clone().addScaledVector(f.right, side * tOut);
            if (this._dropOntoTerrain(cfg, f, tp, side * tOut)) this._placeStageProp('tent_camp.glb', tp, roadYaw + Math.PI / 2, 2.8, true);
          }
        } else if (style === 'canyon') {
          const distOut = ROAD_HALF_WIDTH + 3.5 + rand() * 18;
          const p = f.pos.clone().addScaledVector(f.right, side * distOut);
          const rPick = rand();
          const key = rPick < 0.4 ? 'cliff_large.glb' : rPick < 0.75 ? 'cliff_block.glb' : 'rock_large.glb';
          const rockYaw = rand() * Math.PI * 2;
          const rockScale = 4.2 + rand() * 4.5;
          if (this._dropOntoTerrain(cfg, f, p, side * distOut)) this._placeStageProp(key, p, rockYaw, rockScale, distOut < 12, 0xc85a32);
          if (rand() < 0.28) {
            const tOut = ROAD_HALF_WIDTH + 5.5 + rand() * 6;
            const tp = f.pos.clone().addScaledVector(f.right, side * tOut);
            const treeYaw = rand() * Math.PI * 2;
            const treeScale = 3.2 + rand() * 1.4;
            if (this._dropOntoTerrain(cfg, f, tp, side * tOut)) this._placeStageProp('tree_autumn.glb', tp, treeYaw, treeScale);
          }
          if (s % 70 < spacing && side === 1) {
            const sp = f.pos.clone().addScaledVector(f.right, ROAD_HALF_WIDTH + 1.8);
            this._placeStageProp('sign_arrow.glb', sp, roadYaw, 2.6);
          }
        } else if (style === 'glacier') {
          const gp = f.pos.clone().addScaledVector(f.right, side * (ROAD_HALF_WIDTH + 1.1));
          if (s % 28 < spacing) {
            this._placeStageProp('barrier_red.glb', gp, roadYaw + Math.PI / 2, 2.1);
          }
          const distOut = ROAD_HALF_WIDTH + 4.2 + rand() * 16;
          const p = f.pos.clone().addScaledVector(f.right, side * distOut);
          const onGround = this._dropOntoTerrain(cfg, f, p, side * distOut);
          const isTree = rand() < 0.65;
          const yaw = rand() * Math.PI * 2;
          const scale = isTree ? 4.0 + rand() * 2.2 : 4.0 + rand() * 3.0;
          if (onGround && isTree) {
            this._placeStageProp('tree_snow.glb', p, yaw, scale, distOut < 11, 0xe8f4ff);
          } else if (onGround) {
            this._placeStageProp('rock_large.glb', p, yaw, scale, false, 0xd8ecff);
          }
        } else if (style === 'neon_city') {
          // Real skyscrapers & urban grandstands lining both sides of the wet harbor circuit!
          const gp = f.pos.clone().addScaledVector(f.right, side * (ROAD_HALF_WIDTH + 1.05));
          this._placeStageProp('barrier_red.glb', gp, roadYaw + Math.PI / 2, 2.2);

          const bKeys = ['building_a.glb', 'building_b.glb', 'building_c.glb', 'building_d.glb'];
          const bKey = bKeys[Math.floor(rand() * bKeys.length)];
          const distOut = ROAD_HALF_WIDTH + 9.5 + rand() * 12;
          const bp = f.pos.clone().addScaledVector(f.right, side * distOut);
          this._placeStageProp(
            bKey,
            bp,
            roadYaw + (side > 0 ? -Math.PI / 2 : Math.PI / 2),
            6.5 + rand() * 5.0,
            false
          );
          if (s % 90 < spacing && this.models['grandstand.glb']) {
            const sp = f.pos.clone().addScaledVector(f.right, side * (ROAD_HALF_WIDTH + 6.5));
            this._placeStageProp('grandstand.glb', sp, roadYaw + (side > 0 ? -Math.PI / 2 : Math.PI / 2), 2.6);
          }
        }
      }
    }

    // 3. Landmark Start/Finish Arch + Grandstands + Pit Tents
    const startF = this.course.sampleAtDistance(0);
    const startYaw = Math.atan2(startF.tangent.x, startF.tangent.z);
    this._placeStageProp('arch_start.glb', startF.pos.clone(), startYaw, 3.4, true);
    for (const side of [-1, 1]) {
      this._placeStageProp('flag_checkered.glb', startF.pos.clone().addScaledVector(startF.right, side * (ROAD_HALF_WIDTH + 1.8)), startYaw, 3.6);
      this._placeStageProp('grandstand.glb', startF.pos.clone().addScaledVector(startF.right, side * (ROAD_HALF_WIDTH + 8.5)), startYaw + (side > 0 ? -Math.PI / 2 : Math.PI / 2), 2.8, true);
    }
  }

  /** Called after the stage's hazards are built: the previous stages' textures and sky go. */
  _releasePreviousStageResources() {
    this.texCache.releaseUnused();
    this.hdriCache.releaseUnused();
  }

  syncTrackEntities(boostPads, energyRings, cadenceGates, parkourHazards = []) {
    for (const m of this.padMeshes) this.worldGroup.remove(m);
    for (const item of this.ringMeshes) this.worldGroup.remove(item.mesh);
    for (const g of this.gateMeshes) this.worldGroup.remove(g.mesh);
    for (const b of this.barrierMeshes) this.worldGroup.remove(b.mesh);
    if (this.collapseWall) this.worldGroup.remove(this.collapseWall);
    this.padMeshes = [];
    this.ringMeshes = [];
    this.gateMeshes = [];
    this.barrierMeshes = [];
    this.collapseWall = null;

    // --- Real PBR Parkour Hazards (Launch Ramps, Sonic Skybridges, Mud Pits, Breakable Barriers) ---
    // Each material is made on first use: a stage downloads only the textures of the hazards
    // it has (making all of them fetched every stage's wood, mud and snow at start-up).
    const lazy = (make) => { let m = null; return () => (m ??= make()); };
    const woodMat = lazy(() => new THREE.MeshStandardMaterial({
      map: this._loadTex('wood_diff.jpg', 2, 4, true),
      normalMap: this._loadTex('wood_norm.jpg', 2, 4, false),
      roughnessMap: this._loadTex('wood_rough.jpg', 2, 4, false),
      roughness: 0.78,
    }));
    const mudMat = lazy(() => new THREE.MeshStandardMaterial({
      map: this._loadTex('mud_diff.jpg', 2, 8, true),
      normalMap: this._loadTex('mud_norm.jpg', 2, 8, false),
      roughnessMap: this._loadTex('mud_rough.jpg', 2, 8, false),
      roughness: 0.35, // Wet glistening mud!
      metalness: 0.1,
    }));
    const deepSnowMat = lazy(() => new THREE.MeshStandardMaterial({
      map: this._loadTex('snow_diff.jpg', 2, 8, true),
      normalMap: this._loadTex('snow_norm.jpg', 2, 8, false),
      roughness: 0.85,
    }));
    const iceWallMat = new THREE.MeshPhysicalMaterial({
      color: 0x7dd3fc,
      emissive: 0x0284c7,
      emissiveIntensity: 0.45,
      roughness: 0.12,
      metalness: 0.1,
      // No transmission: see the car glass, it doubled the scene's draw cost.
      transparent: true,
      opacity: 0.8,
    });
    const neonWallMat = new THREE.MeshStandardMaterial({
      color: 0xf43f5e,
      emissive: 0xf43f5e,
      emissiveIntensity: 1.4,
      roughness: 0.2,
      transparent: true,
      opacity: 0.85,
    });

    for (const h of parkourHazards) {
      if (h.type === 'gap') {
        // 1. Launch Ramp leading up to the chasm edge
        const rLen = h.rampLengthM || 18;
        const rH = h.rampHeightM || 2.5;
        const rampSteps = 10;
        const rPos = [], rUv = [], rIdx = [];
        for (let i = 0; i <= rampSteps; i++) {
          const t = i / rampSteps;
          const s = h.startM - rLen + t * rLen;
          const f = this.course.sampleAtDistance(s);
          const yOff = t * rH + 0.1;
          const l = f.pos.clone().addScaledVector(f.right, -ROAD_HALF_WIDTH * 0.92);
          const r = f.pos.clone().addScaledVector(f.right, ROAD_HALF_WIDTH * 0.92);
          rPos.push(l.x, l.y + yOff, l.z, r.x, r.y + yOff, r.z);
          rUv.push(0, t * 3, 1, t * 3);
          if (i < rampSteps) {
            const a = i * 2;
            rIdx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
          }
        }
        const rampGeo = new THREE.BufferGeometry();
        rampGeo.setAttribute('position', new THREE.Float32BufferAttribute(rPos, 3));
        rampGeo.setAttribute('uv', new THREE.Float32BufferAttribute(rUv, 2));
        rampGeo.setIndex(rIdx);
        rampGeo.computeVertexNormals();
        const rampMesh = new THREE.Mesh(rampGeo, woodMat());
        rampMesh.castShadow = true;
        rampMesh.receiveShadow = true;
        rampMesh.userData.stageOwned = true;
        this.worldGroup.add(rampMesh);

        // Glowing Yellow Takeoff Lip Bar
        const lipF = this.course.sampleAtDistance(h.startM);
        const lip = new THREE.Mesh(
          new THREE.BoxGeometry(ROAD_HALF_WIDTH * 1.9, 0.25, 0.6),
          new THREE.MeshBasicMaterial({ color: 0xfde047 })
        );
        lip.position.copy(lipF.pos);
        lip.position.y += rH + 0.2;
        lip.rotation.y = Math.atan2(lipF.tangent.x, lipF.tangent.z);
        this.worldGroup.add(lip);

        // 2. Optional Sonic-Style High-Track Skybridge Shortcut!
        if (h.hasHighTrack && h.highTrackEndM) {
          const steps = 48;
          const bPos = [], bUv = [], bIdx = [];
          const deckY = h.highTrackY || 4.5;
          for (let i = 0; i <= steps; i++) {
            const t = i / steps;
            const s = h.endM + t * (h.highTrackEndM - h.endM);
            const f = this.course.sampleAtDistance(s);
            const dy = highTrackDeckY(h, s); // same profile the car rides on
            const l = f.pos.clone().addScaledVector(f.right, -ROAD_HALF_WIDTH * 0.78);
            const r = f.pos.clone().addScaledVector(f.right, ROAD_HALF_WIDTH * 0.78);
            bPos.push(l.x, l.y + dy, l.z, r.x, r.y + dy, r.z);
            bUv.push(0, t * 8, 1, t * 8);
            if (i < steps) {
              const a = i * 2;
              bIdx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
            }
          }
          const bGeo = new THREE.BufferGeometry();
          bGeo.setAttribute('position', new THREE.Float32BufferAttribute(bPos, 3));
          bGeo.setAttribute('uv', new THREE.Float32BufferAttribute(bUv, 2));
          bGeo.setIndex(bIdx);
          bGeo.computeVertexNormals();
          const bMesh = new THREE.Mesh(bGeo, woodMat());
          bMesh.castShadow = true;
          bMesh.receiveShadow = true;
          bMesh.userData.stageOwned = true;
          this.worldGroup.add(bMesh);

          // Structural support pillars underneath the Sonic High-Track skybridge (no floating deck!)
          for (let ps = h.endM + 6; ps <= h.highTrackEndM - 4; ps += 22) {
            const py = highTrackDeckY(h, ps);
            if (py < 1.2) continue; // the descent ramp rests on the road
            const pillarGeo = new THREE.CylinderGeometry(0.28, 0.36, py + 1.0, 6);
            const pf = this.course.sampleAtDistance(ps);
            for (const side of [-1, 1]) {
              const pMesh = new THREE.Mesh(pillarGeo, woodMat());
              pMesh.position.copy(pf.pos).addScaledVector(pf.right, side * (ROAD_HALF_WIDTH * 0.72));
              pMesh.position.y += (py - 0.5) * 0.5;
              pMesh.userData.stageOwned = true;
              this.worldGroup.add(pMesh);
            }
          }

          // Glowing Golden High-Track Entry Beacon so riders spot the Sonic shortcut 150m ahead!
          const entryF = this.course.sampleAtDistance(h.endM);
          const entryYaw = Math.atan2(entryF.tangent.x, entryF.tangent.z);
          const beacon = new THREE.Mesh(
            new THREE.TorusGeometry(ROAD_HALF_WIDTH * 0.85, 0.22, 10, 28, Math.PI),
            new THREE.MeshBasicMaterial({ color: 0xfbbf24 })
          );
          beacon.position.copy(entryF.pos);
          beacon.position.y += deckY + 0.1;
          beacon.rotation.y = entryYaw;
          this.worldGroup.add(beacon);
        }
      } else if (h.type === 'mud') {
        // Real Poly Haven Mud / Deep Snow Pit overlaying road surface!
        const steps = 18;
        const mPos = [], mUv = [], mIdx = [];
        for (let i = 0; i <= steps; i++) {
          const t = i / steps;
          const s = h.startM + t * (h.endM - h.startM);
          const f = this.course.sampleAtDistance(s);
          const l = f.pos.clone().addScaledVector(f.right, -ROAD_HALF_WIDTH * 0.96);
          const r = f.pos.clone().addScaledVector(f.right, ROAD_HALF_WIDTH * 0.96);
          mPos.push(l.x, l.y + 0.14, l.z, r.x, r.y + 0.14, r.z);
          mUv.push(0, t * 6, 1, t * 6);
          if (i < steps) {
            const a = i * 2;
            mIdx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
          }
        }
        const mGeo = new THREE.BufferGeometry();
        mGeo.setAttribute('position', new THREE.Float32BufferAttribute(mPos, 3));
        mGeo.setAttribute('uv', new THREE.Float32BufferAttribute(mUv, 2));
        mGeo.setIndex(mIdx);
        mGeo.computeVertexNormals();
        const mMesh = new THREE.Mesh(mGeo, h.style === 'snow' ? deepSnowMat() : mudMat());
        mMesh.receiveShadow = true;
        mMesh.userData.stageOwned = true;
        this.worldGroup.add(mMesh);
      } else if (h.type === 'barrier') {
        // Speed-Gated Breakable Barrier spanning across the road!
        const f = this.course.sampleAtDistance(h.startM);
        const yaw = Math.atan2(f.tangent.x, f.tangent.z);
        const grp = new THREE.Group();
        grp.position.copy(f.pos);
        grp.rotation.y = yaw;

        if (h.style === 'rock' && this.models['rock_large.glb']) {
          for (const xOff of [-2.4, 0, 2.4]) {
            const rk = this.models['rock_large.glb'].clone(true);
            rk.position.set(xOff, 0, 0);
            rk.scale.setScalar(2.2);
            grp.add(rk);
          }
        } else {
          const mat = h.style === 'ice' ? iceWallMat : h.style === 'neon' ? neonWallMat : woodMat();
          const wall = new THREE.Mesh(new THREE.BoxGeometry(ROAD_HALF_WIDTH * 1.9, 2.3, 0.75), mat);
          wall.position.y = 1.15;
          wall.castShadow = true;
          grp.add(wall);
        }
        this.worldGroup.add(grp);
        this.barrierMeshes.push({ mesh: grp, data: h });
      }
    }

    // Dynamic Animated Collapse / Avalanche Storm Wall Shader!
    const isSnow = this.course.stage.sceneryStyle === 'glacier';
    this._collapseMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: {
        uTime: { value: 0 },
        uColorA: { value: new THREE.Color(isSnow ? 0xe0f2fe : 0xf43f5e) },
        uColorB: { value: new THREE.Color(isSnow ? 0x38bdf8 : 0xf97316) },
      },
      vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
      fragmentShader: `
        uniform float uTime; uniform vec3 uColorA; uniform vec3 uColorB; varying vec2 vUv;
        void main() {
          float n = sin(vUv.x * 18.0 + uTime * 7.0) * cos(vUv.y * 12.0 - uTime * 9.0) * 0.5 + 0.5;
          float edge = smoothstep(0.0, 0.25, vUv.x) * smoothstep(1.0, 0.75, vUv.x) * smoothstep(1.0, 0.35, vUv.y);
          vec3 col = mix(uColorB, uColorA, n);
          gl_FragColor = vec4(col * 1.35, edge * (0.55 + n * 0.35));
        }
      `,
    });
    const cw = new THREE.Mesh(new THREE.PlaneGeometry(26, 15), this._collapseMat);
    cw.visible = false;
    this.worldGroup.add(cw);
    this.collapseWall = cw;

    // Turbo Boost Pads
    const padGeo = new THREE.PlaneGeometry(3.2, 8.8);
    padGeo.rotateX(-Math.PI / 2);
    this._padMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { uTime: { value: 0 } },
      vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
      fragmentShader: `
        uniform float uTime; varying vec2 vUv;
        void main(){
          float y = fract(vUv.y * 3.0 - uTime * 3.4);
          float cx = abs(vUv.x - 0.5) * 2.0;
          float chev = smoothstep(0.08, 0.0, abs(y - (1.0 - cx * 0.65)));
          vec3 col = mix(vec3(0.05, 0.9, 1.0), vec3(1.0, 0.85, 0.2), chev);
          float alpha = (chev * 0.95 + 0.18) * smoothstep(1.0, 0.82, cx);
          gl_FragColor = vec4(col, alpha);
        }
      `,
    });
    for (const pad of boostPads) {
      const f = this.course.sampleAtDistance(pad.distanceM);
      const m = new THREE.Mesh(padGeo, this._padMat);
      m.position.copy(f.pos).addScaledVector(f.right, pad.laneOffset);
      m.position.y += 0.13;
      const ahead = this.course.sampleAtDistance(pad.distanceM + 4);
      m.lookAt(ahead.pos.clone().addScaledVector(ahead.right, pad.laneOffset).add(new THREE.Vector3(0, 0.13, 0)));
      this.worldGroup.add(m);
      this.padMeshes.push(m);
    }

    // Golden Energy Rings
    const ringGeo = new THREE.TorusGeometry(1.18, 0.15, 10, 24);
    const ringMat = new THREE.MeshStandardMaterial({
      color: 0xffd12a,
      emissive: 0xff9500,
      emissiveIntensity: 1.25,
      metalness: 0.75,
      roughness: 0.18,
    });
    for (const r of energyRings) {
      const f = this.course.sampleAtDistance(r.distanceM);
      const m = new THREE.Mesh(ringGeo, ringMat);
      m.position.copy(f.pos).addScaledVector(f.right, r.laneOffset);
      m.position.y += 1.48;
      this.worldGroup.add(m);
      this.ringMeshes.push({ mesh: m, data: r });
    }

    // Cadence Gate Arches (using real 3D arch_start.glb!)
    for (const gate of cadenceGates) {
      const f = this.course.sampleAtDistance(gate.distanceM);
      const yaw = Math.atan2(f.tangent.x, f.tangent.z);
      const arch = this._placeStageProp('arch_start.glb', f.pos.clone(), yaw, 3.25, false, 0x38bdf8);
      if (arch) this.gateMeshes.push({ mesh: arch, data: gate });
    }
    this._releasePreviousStageResources();
    // With bloom the frame is drawn into the composer's buffer first (see shader-warmup.js).
    warmUpShaders(this.renderer, this.scene, this.camera, this.bloomEnabled ? this.composer.readBuffer : null);
  }

  _polishVehicle(root, hexColor = null) {
    const tint = hexColor !== null ? new THREE.Color(hexColor) : null;
    root.traverse((child) => {
      if (child.isMesh && child.material) {
        child.castShadow = true;
        child.receiveShadow = true;
        child.material = child.material.clone();
        if (tint && child.material.color) child.material.color.lerp(tint, 0.58);
        if (child.material.isMeshStandardMaterial) {
          child.material.metalness = Math.max(child.material.metalness ?? 0, 0.55);
          child.material.roughness = Math.min(child.material.roughness ?? 0.5, 0.22);
          child.material.envMapIntensity = 1.65;
        }
      }
    });
  }

  _setupVehiclesAndEffects() {
    // 1. Photorealistic Ferrari 458 Hero Supercar (with clearcoat paint & spinning wheels!)
    const ferrari = this.models['hero_supercar.glb'];
    if (ferrari) {
      const car = ferrari.clone(true);
      // Ferrari model faces -Z in Three.js examples; rotate Y by PI so it faces +Z (lookAt forward)
      car.rotation.y = Math.PI;
      car.scale.setScalar(1.0);

      const bodyMat = new THREE.MeshPhysicalMaterial({
        color: this._carPaintColor ?? 0xe11d48,
        metalness: 0.9,
        roughness: 0.16,
        clearcoat: 1.0,
        clearcoatRoughness: 0.04,
        envMapIntensity: 1.8,
      });
      // Plain see-through glass. Transmission (refraction) made three.js draw every opaque
      // object a second time, each frame, into a texture for the glass to sample.
      const glassMat = new THREE.MeshPhysicalMaterial({
        color: 0x0f172a,
        metalness: 0.25,
        roughness: 0.05,
        transparent: true,
        opacity: 0.45,
      });

      this.playerBodyMat = bodyMat;
      this.playerWheels = [];
      car.traverse((child) => {
        if (child.isMesh) {
          child.castShadow = castsCarShadow(child.name);
          child.receiveShadow = true;
          const n = (child.name || '').toLowerCase();
          if (n.includes('body')) child.material = bodyMat;
          else if (n.includes('glass')) child.material = glassMat;
        }
        if (/wheel_(fl|fr|rl|rr)/i.test(child.name || '')) {
          this.playerWheels.push(child);
        }
      });
      this.playerGroup.add(car);
      this.ghostCar = new GhostCar(this.scene, car);
    } else if (this.models['racer_player.glb']) {
      const m = this.models['racer_player.glb'].clone(true);
      m.scale.setScalar(1.22);
      this._polishVehicle(m, null);
      this.playerGroup.add(m);
    }

    this.exhaust = new ExhaustFlames(this.playerGroup);

    // Diegetic Kinetic Ramming Shield (lights up on nose of Ferrari when speed meets upcoming hazard!)
    const shieldGeo = new THREE.SphereGeometry(1.55, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.55);
    shieldGeo.rotateX(Math.PI / 2);
    this.ramShieldMat = new THREE.MeshBasicMaterial({
      color: 0x34d399,
      transparent: true,
      opacity: 0.0,
      wireframe: false,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.ramShield = new THREE.Mesh(shieldGeo, this.ramShieldMat);
    this.ramShield.position.set(0, 0.72, 1.45);
    this.ramShield.scale.set(0.95, 0.65, 1.15);
    this.playerGroup.add(this.ramShield);

    this.headlight = new THREE.PointLight(0xfff4d6, 0, 32, 1.5);
    this.headlight.position.set(0, 1.0, 3.6);
    this.playerGroup.add(this.headlight);
    this.scene.add(this.playerGroup);

    // 2. Rival Pack (including Apex Boss Supercar!)
    const rivalColors = [0xfbbf24, 0x38bdf8, 0xa855f7, 0x22c55e, 0xf97316];
    for (let i = 0; i < 5; i++) {
      const g = new THREE.Group();
      const key = i === 0 ? 'racer_boss.glb' : i % 2 === 1 ? 'racer_rival1.glb' : 'racer_rival2.glb';
      const proto = this.models[key] || this.models['racer_rival1.glb'] || this.models['racer_player.glb'];
      if (proto) {
        const m = proto.clone(true);
        m.scale.setScalar(i === 0 ? 1.32 : 1.2);
        this._polishVehicle(m, rivalColors[i]);
        g.add(m);
      }
      this.scene.add(g);
      this.rivalMeshes.push(g);
    }

    // 3. Burst Sparks Pool
    const sGeo = new THREE.OctahedronGeometry(0.16, 0);
    const sMat = new THREE.MeshBasicMaterial({ color: 0xffe066 });
    this.sparkMesh = new THREE.InstancedMesh(sGeo, sMat, this.MAX_SPARKS);
    this.sparkMesh.count = 0;
    this.sparkMesh.frustumCulled = false;
    this.scene.add(this.sparkMesh);

    // 3b. 3D Barrier Smash Debris Chunks Pool
    const dGeo = new THREE.DodecahedronGeometry(0.45, 0);
    this.debrisMat = new THREE.MeshStandardMaterial({ color: 0xc2783a, roughness: 0.65, metalness: 0.15 });
    this.debrisMesh = new THREE.InstancedMesh(dGeo, this.debrisMat, this.MAX_DEBRIS);
    this.debrisMesh.count = 0;
    this.debrisMesh.frustumCulled = false;
    this.scene.add(this.debrisMesh);

    // 4. Drafting Slipstream Tether
    const beamGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(),
      new THREE.Vector3(0, 0, -1),
    ]);
    this.draftBeam = new THREE.Line(
      beamGeo,
      new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.9 })
    );
    this.draftBeam.visible = false;
    this.draftBeam.frustumCulled = false;
    this.scene.add(this.draftBeam);
  }

  setBloomEnabled(enabled) {
    this.bloomEnabled = Boolean(enabled);
  }

  /** Apply a render-cost tier (see adaptive-quality.js). */
  applyQualityTier(tier, userBloom) {
    const pr = Math.min(window.devicePixelRatio || 1, tier.pixelRatioCap);
    this.renderer.setPixelRatio(pr);
    this.composer.setPixelRatio(pr);
    this.resize();
    this.bloomEnabled = Boolean(userBloom && tier.bloom);
  }

  spawnBurstAtPlayer(count = 18) {
    const base = this.playerGroup.position;
    for (let i = 0; i < count; i++) {
      const s = this.sparks[this._sparkCursor];
      this._sparkCursor = (this._sparkCursor + 1) % this.MAX_SPARKS;
      const ang = (Math.PI * 2 * i) / count + Math.random() * 0.4;
      const spd = 5 + Math.random() * 8;
      s.active = true;
      s.x = base.x + (Math.random() - 0.5) * 1.2;
      s.y = base.y + 0.7 + Math.random() * 0.6;
      s.z = base.z + (Math.random() - 0.5) * 1.2;
      s.vx = Math.cos(ang) * spd;
      s.vy = 2.5 + Math.random() * 5;
      s.vz = Math.sin(ang) * spd;
      s.life = 0;
      s.maxLife = 0.4 + Math.random() * 0.25;
      s.scale = 0.7 + Math.random() * 0.8;
    }
  }

  spawnBarrierSmash(style = 'wood') {
    const styleColors = { wood: 0xb46932, rock: 0xb85a3a, ice: 0x7dd3fc, neon: 0xf43f5e };
    if (this.debrisMat) this.debrisMat.color.setHex(styleColors[style] || 0xb46932);
    const base = this.playerGroup.position;
    for (let i = 0; i < 28; i++) {
      const d = this.debris[this._debrisCursor];
      this._debrisCursor = (this._debrisCursor + 1) % this.MAX_DEBRIS;
      const ang = (Math.PI * 2 * i) / 28 + (Math.random() - 0.5) * 0.5;
      const spd = 8 + Math.random() * 14;
      d.active = true;
      d.x = base.x + (Math.random() - 0.5) * 4.5;
      d.y = base.y + 0.6 + Math.random() * 1.8;
      d.z = base.z + (Math.random() - 0.5) * 2.0;
      d.vx = Math.cos(ang) * spd;
      d.vy = 4.5 + Math.random() * 9.0;
      d.vz = Math.sin(ang) * spd;
      d.rx = Math.random() * 6;
      d.ry = Math.random() * 6;
      d.rz = Math.random() * 6;
      d.vrx = (Math.random() - 0.5) * 14;
      d.vry = (Math.random() - 0.5) * 14;
      d.life = 0;
      d.maxLife = 0.75 + Math.random() * 0.45;
      d.scale = 0.55 + Math.random() * 0.85;
    }
    this.spawnBurstAtPlayer(30);
  }

  triggerCrankKick() { this.crankPulse = 1.0; }
  triggerShake(amount = 0.45) { this.shakeIntensity = Math.min(1.0, Math.max(this.shakeIntensity, amount)); }

  resize() {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    this.composer.setSize(w, h);
  }

  resetPowerUpFx() {
    this.powerUpFx.reset();
  }

  _placeOnRoad(group, s, laneOffset, yOffset = 0, pitchRad = 0) {
    const f = this.course.sampleAtDistance(s);
    this._vPos.copy(f.pos).addScaledVector(f.right, laneOffset);
    this._vPos.y += 0.08 + yOffset;
    group.position.copy(this._vPos);

    const ahead = this.course.sampleAtDistance(s + 4.5);
    this._vLook.copy(ahead.pos).addScaledVector(ahead.right, laneOffset);
    this._vLook.y += 0.08 + yOffset + Math.sin(pitchRad) * 4.5;
    group.lookAt(this._vLook);
    return f;
  }

  /** The car is about to jump (title roll -> start line): place the camera, do not sweep. */
  snapCamera() {
    this._camInitialized = false;
  }

  /** Body colour of the player's car; kept for a car that is built later. */
  /** @param {string|null} name earned flame palette, or null for the ordinary fire */
  setFlamePalette(name) {
    this.exhaust.setBoostPalette(name || 'fire');
  }

  setCarPaint(hex) {
    this._carPaintColor = hex;
    this.playerBodyMat?.color.setHex(hex);
  }

  /** Kicker ramps of the ride that is starting (kicker-jumps.js plan). */
  syncKickers(kickers) {
    this.kickerMeshes.sync(this.course, kickers);
  }

  renderFrame(dt, nowSec, state) {
    if (!this.course) return;
    this.ridePickupMeshes?.update(this.course, state.ridePickups, nowSec);
    this.kickerMeshes?.update(state.kickerAhead, state.kickerFlight, nowSec);
    if (this.ghostCar) {
      const show = Number.isFinite(state.ghostDistanceM);
      this.ghostCar.group.visible = show;
      if (show) {
        this.ghostCar.setKind(state.ghostKind || 'pb');
        this.ghostCar.setFade(state.ghostDistanceM - state.distanceM);
        this._placeOnRoad(this.ghostCar.group, state.ghostDistanceM, GHOST_LANE);
      }
    }
    const pitch = state.airborne ? Math.max(-0.28, Math.min(0.28, (state.vy || 0) * 0.025)) : 0;
    const f = this._placeOnRoad(this.playerGroup, state.distanceM, state.laneOffset, state.yOffset || 0, pitch);
    const pp = this.playerGroup.position;
    // Last frame's camera offset: the pursuer is drawn just in front of the camera.
    this.pursuer?.update(state.chase, state.distanceM, (g, s) => this._placeOnRoad(g, s, 0), nowSec,
      { camBackM: this._camBackM ?? 6, camHeightM: this._camHeightM ?? 1.6 });
    this.powerUpFx.update(state.powerUps, dt, nowSec);

    // Sync Breakable Barriers visibility & Collapse/Avalanche Chase Wall
    for (const b of this.barrierMeshes) {
      b.mesh.visible = !b.data.broken;
    }
    if (this.collapseWall) {
      if (state.activeCollapse) {
        if (this._collapseMat) this._collapseMat.uniforms.uTime.value = nowSec;
        const cf = this.course.sampleAtDistance(state.activeCollapse.collapseFrontM);
        this.collapseWall.position.copy(cf.pos);
        this.collapseWall.position.y += 6.5;
        this.collapseWall.rotation.y = Math.atan2(cf.tangent.x, cf.tangent.z);
        this.collapseWall.visible = true;
      } else {
        this.collapseWall.visible = false;
      }
    }

    // Diegetic Kinetic Ramming Shield glow when speed is ready for upcoming parkour hazard!
    if (this.ramShieldMat) {
      const targetOp = state.isHighReady ? 0.42 : state.isReady ? 0.28 : 0.0;
      this.ramShieldMat.opacity += (targetOp - this.ramShieldMat.opacity) * Math.min(1, dt * 10);
      this.ramShieldMat.color.setHex(state.isHighReady ? 0xfbbf24 : 0x34d399);
      this.ramShield.visible = this.ramShieldMat.opacity > 0.01;
    }

    // Spin realistic Ferrari wheels proportional to forward speed!
    const wheelSpin = state.speedMs * dt * 2.2;
    for (const w of this.playerWheels) w.rotation.x -= wheelSpin;

    const sp = this.course.stage.sunPos;
    this.sunLight.position.set(pp.x + sp[0], pp.y + sp[1], pp.z + sp[2]);
    this.sunLight.target.position.copy(pp);

    if (this._padMat) this._padMat.uniforms.uTime.value = nowSec;

    this.crankPulse = Math.max(0, this.crankPulse - dt * 3.8);
    const isNitro = state.nitroActive || state.boostTimer > 0;
    const moving = state.speedMs > 2;
    this.exhaust?.update(dt, nowSec, { nitro: moving && Boolean(state.nitroActive), boost: moving && state.boostTimer > 0 });

    // Place Rivals & Drafting Tether
    let draftTargetPos = null;
    let bestDraftGap = Infinity;
    for (let i = 0; i < this.rivalMeshes.length; i++) {
      const r = state.rivals[i];
      this.rivalMeshes[i].visible = Boolean(r);
      if (!r) continue;
      this._placeOnRoad(this.rivalMeshes[i], r.distanceM, r.laneOffset);
      const gap = r.distanceM - state.distanceM;
      if (state.drafting && gap > 3 && gap < 28 && gap < bestDraftGap) {
        bestDraftGap = gap;
        draftTargetPos = this.rivalMeshes[i].position;
      }
    }

    if (draftTargetPos) {
      const arr = this.draftBeam.geometry.attributes.position.array;
      arr[0] = pp.x; arr[1] = pp.y + 0.75; arr[2] = pp.z;
      arr[3] = draftTargetPos.x; arr[4] = draftTargetPos.y + 0.75; arr[5] = draftTargetPos.z;
      this.draftBeam.geometry.attributes.position.needsUpdate = true;
      this.draftBeam.visible = true;
    } else {
      this.draftBeam.visible = false;
    }

    for (const item of this.ringMeshes) {
      item.mesh.visible = !item.data.collected;
      if (!item.data.collected) item.mesh.rotation.y = nowSec * 2.8;
    }

    let sc = 0;
    for (let i = 0; i < this.MAX_SPARKS; i++) {
      const s = this.sparks[i];
      if (!s.active) continue;
      s.life += dt;
      if (s.life >= s.maxLife) { s.active = false; continue; }
      s.x += s.vx * dt; s.y += s.vy * dt; s.z += s.vz * dt;
      s.vy -= 14 * dt;
      const rem = 1 - s.life / s.maxLife;
      this._dummy.position.set(s.x, s.y, s.z);
      this._dummy.rotation.set(s.life * 8, s.life * 6, 0);
      this._dummy.scale.setScalar(s.scale * rem);
      this._dummy.updateMatrix();
      this.sparkMesh.setMatrixAt(sc++, this._dummy.matrix);
    }
    this.sparkMesh.count = sc;
    this.sparkMesh.instanceMatrix.needsUpdate = true;

    // Update 3D Barrier Debris Chunks Pool
    let dc = 0;
    for (let i = 0; i < this.MAX_DEBRIS; i++) {
      const d = this.debris[i];
      if (!d.active) continue;
      d.life += dt;
      if (d.life >= d.maxLife) { d.active = false; continue; }
      d.x += d.vx * dt; d.y += d.vy * dt; d.z += d.vz * dt;
      d.vy -= 22 * dt;
      d.rx += d.vrx * dt; d.ry += d.vry * dt;
      const rem = 1 - d.life / d.maxLife;
      this._dummy.position.set(d.x, d.y, d.z);
      this._dummy.rotation.set(d.rx, d.ry, d.rz);
      this._dummy.scale.setScalar(d.scale * (0.4 + rem * 0.6));
      this._dummy.updateMatrix();
      this.debrisMesh.setMatrixAt(dc++, this._dummy.matrix);
    }
    this.debrisMesh.count = dc;
    this.debrisMesh.instanceMatrix.needsUpdate = true;

    // Cinematic Dynamic Chase Camera (Airborne Hero Pullback + Abyss Watch + Corner Banking!)
    const speedRatio = Math.min(1, state.speedMs / 44);
    const airTarget = state.airborne && state.parkourState === 'running' ? 1.0 : 0.0;
    this._airCamBlend += (airTarget - this._airCamBlend) * Math.min(1, dt * 5.5);

    // Low, close chase camera (runner-game framing): the road rushes past right under the
    // lens, so speed reads from the ground itself. The speed term pulls it back a little so
    // a sprint still shows more road ahead.
    // A closing pursuer pulls the camera back and up so it comes into the bottom of the frame.
    const chaseTarget = state.chase ? Math.max(0, Math.min(1, 1 - state.chase.gapM / 20)) : 0;
    this._chaseCam += (chaseTarget - this._chaseCam) * Math.min(1, dt * 3);
    const camBack = 4.6 + speedRatio * 1.5 - this.crankPulse * 0.25 + this._airCamBlend * 2.6 + this._chaseCam * 5.5;
    const camHeight = 1.6 - Math.max(-0.08, Math.min(0.08, f.grade)) * 3.0 + this._airCamBlend * 1.35 + this._chaseCam * 2.4;


    // The camera follows the car's height slowly while it is airborne, so a jump visibly lifts
    // the car in the frame. Following it at the same rate kept the car fixed on screen and a jump looked like
    // driving on flat road. On the ground (ramp, bridge deck) it catches up quickly.
    const yOff = state.yOffset || 0;
    const camYRate = state.airborne ? 1.6 : 6;
    this._camYOff += (yOff - this._camYOff) * Math.min(1, dt * camYRate);
    const roadY = pp.y - yOff;
    const camBaseY =
      state.parkourState === 'failing' && yOff < -0.5
        ? roadY + 2.6 // keep watching from the cliff edge while the car falls
        : roadY + Math.max(0, this._camYOff);

    this._camPos
      .set(pp.x, camBaseY, pp.z)
      .addScaledVector(f.tangent, -camBack)
      .addScaledVector(f.up, camHeight);

    const lookAhead = this.course.sampleAtDistance(state.distanceM + 28);
    if (state.parkourState === 'failing' && state.yOffset < -0.5) {
      this._camLook.copy(pp);
    } else {
      this._camLook.copy(lookAhead.pos).addScaledVector(lookAhead.up, 1.0 + Math.max(0, this._camYOff) * 0.8);
    }

    if (!this._camInitialized) {
      this._currentCamPos.copy(this._camPos);
      this._currentCamLook.copy(this._camLook);
      this._camInitialized = true;
    } else {
      const followRate = Math.min(1, dt * 10);
      this._currentCamPos.lerp(this._camPos, followRate);
      this._currentCamLook.lerp(this._camLook, followRate);
    }

    // Subtle corner-banking camera roll for kinetic cornering feel!
    const fAhead = this.course.sampleAtDistance(state.distanceM + 18);
    const turnCurvature = f.tangent.x * fAhead.tangent.z - f.tangent.z * fAhead.tangent.x;
    const targetRoll = Math.max(-0.06, Math.min(0.06, turnCurvature * 0.55));
    this._camRoll += (targetRoll - this._camRoll) * Math.min(1, dt * 5);

    this.shakeIntensity = Math.max(0, this.shakeIntensity - dt * 3.0);
    const sx = (Math.random() - 0.5) * this.shakeIntensity * 0.35;
    const sy = (Math.random() - 0.5) * this.shakeIntensity * 0.35;

    this.camera.position.set(this._currentCamPos.x + sx, this._currentCamPos.y + sy, this._currentCamPos.z);
    // Where the camera really is (it trails its target at speed): the pursuer is kept in sight by this.
    this._vPos.copy(pp).sub(this._currentCamPos);
    this._camBackM = Math.max(0.5, this._vPos.dot(f.tangent));
    this._camHeightM = -this._vPos.dot(f.up) + yOff; // above the road, not above a jumping car
    this.camera.lookAt(this._currentCamLook);
    this.camera.rotateZ(this._camRoll);

    const targetFov =
      66 + speedRatio * 20 + this.crankPulse * 1.8 + this._airCamBlend * 6 + (isNitro ? 6 : 0) + (state.drafting ? 3 : 0);
    const nextFov = this.camera.fov + (targetFov - this.camera.fov) * Math.min(1, dt * 6);
    if (Math.abs(nextFov - this.camera.fov) > 0.02) {
      this.camera.fov = nextFov;
      this.camera.updateProjectionMatrix();
    }

    if (this.bloomEnabled) {
      this.composer.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }
  }

  dispose() {
    if (this._onResize) window.removeEventListener('resize', this._onResize);
    this.dracoLoader.dispose();
    this.renderer?.dispose();
    this.renderer?.domElement?.remove();
  }
}
