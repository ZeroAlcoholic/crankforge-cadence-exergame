/**
 * Commercial-Grade 3D Slipstream Renderer powered by Three.js + pmndrs/postprocessing
 * (Roadmap v3.1 D14, D16).
 *
 * Upgraded Visual Craft (AAA-Indie Synthwave / Solar-Punk):
 *  - GLSL Synthwave Sliced Sun Shader + atmospheric glow halo
 *  - GLSL Vertex-Displaced 3D Canyon Mountain Flanks + glowing Ground Grid
 *  - GLSL Turbulent Plasma Sandstorm Wall (Sprint chase adrenaline)
 *  - InstancedMesh Speed Arches + 3D Starfield + Overdrive Wind-Streak Lines
 *  - Pooled 3D Expanding Shockwave Rings + Spark Particles + Reactive Thruster Exhaust
 *  - Safe EffectComposer fallback so any WebGL GPU renders cleanly
 *  - Strict mobile 60fps discipline: DPR <= 1.5, Half-Res Bloom, < 45 draw calls, zero GC
 */

import * as THREE from 'three';
import {
  EffectComposer,
  RenderPass,
  EffectPass,
  BloomEffect,
  VignetteEffect,
} from 'postprocessing';
import { BIOMES } from './biomes.js';
import { AssetRegistry } from './asset-registry.js';

const ALTITUDE_MIN_Y = 1.2;
const ALTITUDE_MAX_Y = 10.2;

export function altitudeToWorldY(alt01) {
  return ALTITUDE_MIN_Y + Math.max(0, Math.min(1, alt01)) * (ALTITUDE_MAX_Y - ALTITUDE_MIN_Y);
}

export class SlipstreamRenderer {
  constructor(container) {
    this.container = container;
    this.quality = 'high';
    this.postEnabled = false;
    this.biome = BIOMES.solar_canyon;
    this.currentStage = 'dawn';

    // Reusable scratch objects (zero GC per frame)
    this._dummy = new THREE.Object3D();
    this._tmpColor = new THREE.Color();
    this._projVec = new THREE.Vector3();
    this._targetColors = {
      skyTop: new THREE.Color(),
      skyHorizon: new THREE.Color(),
      fog: new THREE.Color(),
      sun: new THREE.Color(),
      grid: new THREE.Color(),
      pillar: new THREE.Color(),
      ribbon: new THREE.Color(),
    };

    this.shakeIntensity = 0;
    this.beatPulse = 0;
    this.worldScrollX = 0;

    // Pooled 3D sparks (120 slots)
    this.MAX_SPARKS = 120;
    this.sparks = Array.from({ length: this.MAX_SPARKS }, () => ({
      active: false,
      x: 0, y: 0, z: 0,
      vx: 0, vy: 0, vz: 0,
      life: 0, maxLife: 0.5,
      scale: 0.15,
    }));
    this._sparkCursor = 0;

    // Pooled 3D expanding shockwave rings (4 slots)
    this.shockwaves = Array.from({ length: 4 }, () => ({
      active: false,
      mesh: null,
      mat: null,
      life: 0,
      maxLife: 0.45,
    }));
    this._shockCursor = 0;

    // Rider trail ring buffer
    this.TRAIL_LEN = 30;
    this.trailY = new Float32Array(this.TRAIL_LEN).fill(altitudeToWorldY(0.45));
  }

  async init() {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;

    this.renderer = new THREE.WebGLRenderer({
      antialias: false,
      powerPreference: 'high-performance',
      stencil: false,
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    this.renderer.setSize(w, h);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2(0x2b1d3d, 0.0108);

    this.camera = new THREE.PerspectiveCamera(56, w / h, 0.5, 240);
    this.camera.position.set(7.5, 6.0, 21.5);
    this.camera.lookAt(10.5, 5.4, 0);

    // Lightweight 3-point lighting
    this.hemiLight = new THREE.HemisphereLight(0xffd2a6, 0x1a1433, 1.2);
    this.scene.add(this.hemiLight);
    this.dirLight = new THREE.DirectionalLight(0xfff1d0, 1.15);
    this.dirLight.position.set(20, 28, 16);
    this.scene.add(this.dirLight);

    // Build stylized 3D world layers
    this._buildSkySunAndStars();
    this._buildGroundGridAndCanyon();
    this._buildSpeedArchesAndPillars();
    this._buildWindStreaks();
    this._buildSlipstreamRibbon();

    const registry = new AssetRegistry();
    this.rider = await registry.createRiderMesh();
    this.rider.group.position.set(0, altitudeToWorldY(0.45), 0);
    this.scene.add(this.rider.group);
    this._buildRiderTrail();

    this._buildPrismInstances();
    this._buildObstaclesAndStorm();
    this._buildSparkAndShockwavePools();

    // pmndrs/postprocessing with graceful fallback
    try {
      this.composer = new EffectComposer(this.renderer, {
        frameBufferType: THREE.HalfFloatType,
      });
      this.composer.addPass(new RenderPass(this.scene, this.camera));

      this.bloomEffect = new BloomEffect({
        mipmapBlur: true,
        luminanceThreshold: 0.76,
        luminanceSmoothing: 0.25,
        intensity: 1.12,
        resolutionScale: 0.5,
      });
      this.vignetteEffect = new VignetteEffect({
        eskil: false,
        offset: 0.26,
        darkness: 0.44,
      });
      this.composer.addPass(
        new EffectPass(this.camera, this.bloomEffect, this.vignetteEffect)
      );
      this.postEnabled = true;
    } catch (err) {
      console.warn('[CRANKFORGE] Postprocessing fallback to direct WebGL:', err);
      this.postEnabled = false;
    }

    this.applyStagePalette('dawn', true);
    this._onResize = () => this.resize();
    window.addEventListener('resize', this._onResize);
  }

  _buildSkySunAndStars() {
    this.skyUniforms = {
      uTopColor: { value: new THREE.Color(0x0b1536) },
      uHorizonColor: { value: new THREE.Color(0xff7b6b) },
    };
    const skyMat = new THREE.ShaderMaterial({
      uniforms: this.skyUniforms,
      side: THREE.BackSide,
      depthWrite: false,
      vertexShader: `
        varying vec3 vWorldPos;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        precision mediump float;
        uniform vec3 uTopColor;
        uniform vec3 uHorizonColor;
        varying vec3 vWorldPos;
        void main() {
          float h = clamp((vWorldPos.y + 8.0) / 76.0, 0.0, 1.0);
          vec3 col = mix(uHorizonColor, uTopColor, pow(h, 0.68));
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    this.scene.add(new THREE.Mesh(new THREE.SphereGeometry(175, 20, 12), skyMat));

    // GLSL Synthwave Sliced Sun Shader (iconic horizontal scanline cuts + HDR bloom glow!)
    this.sunUniforms = {
      uTopColor: { value: new THREE.Color(1.8, 1.5, 0.65) },
      uBotColor: { value: new THREE.Color(1.9, 0.35, 0.55) },
      uTime: { value: 0 },
      uBeat: { value: 0 },
    };
    const sunMat = new THREE.ShaderMaterial({
      uniforms: this.sunUniforms,
      transparent: true,
      depthWrite: false,
      fog: false,
      toneMapped: false,
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        precision mediump float;
        uniform vec3 uTopColor;
        uniform vec3 uBotColor;
        uniform float uTime;
        uniform float uBeat;
        varying vec2 vUv;
        void main() {
          vec2 p = vUv * 2.0 - 1.0;
          float r = length(p);
          // Soft outer atmospheric halo
          float halo = exp(-r * 2.8) * 0.55;
          float disc = smoothstep(0.62, 0.59, r);

          // Iconic retro horizontal scanline cuts on lower half
          float stripeMask = 1.0;
          if (p.y < 0.08) {
            float freq = 14.0;
            float wave = fract((p.y - uTime * 0.04) * freq);
            float cutWidth = clamp((0.08 - p.y) * 0.85, 0.06, 0.52);
            stripeMask = smoothstep(cutWidth, cutWidth + 0.08, wave);
          }

          vec3 sunCol = mix(uBotColor, uTopColor, clamp(vUv.y * 1.15, 0.0, 1.0));
          float alpha = clamp(disc * stripeMask + halo, 0.0, 1.0);
          vec3 finalCol = sunCol * (1.0 + uBeat * 0.18) * (disc * stripeMask + halo * 0.85);
          if (alpha < 0.01) discard;
          gl_FragColor = vec4(finalCol, alpha);
        }
      `,
    });
    this.sunMesh = new THREE.Mesh(new THREE.PlaneGeometry(58, 58), sunMat);
    this.sunMesh.position.set(44, 17, -86);
    this.scene.add(this.sunMesh);

    // 3D Procedural Starfield (1 draw call)
    const starCount = 260;
    const starPos = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i++) {
      starPos[i * 3 + 0] = -80 + Math.random() * 200;
      starPos[i * 3 + 1] = 14 + Math.random() * 55;
      starPos[i * 3 + 2] = -35 - Math.random() * 75;
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
    const starMat = new THREE.PointsMaterial({
      color: 0xe0f2fe,
      size: 0.45,
      transparent: true,
      opacity: 0.72,
      fog: false,
    });
    this.starPoints = new THREE.Points(starGeo, starMat);
    this.scene.add(this.starPoints);
  }

  _buildGroundGridAndCanyon() {
    // 1. Glowing Synthwave Ground Grid + Vertex-Displaced Far Canyon Ridge (single GPU draw call!)
    this.gridUniforms = {
      uScrollX: { value: 0 },
      uGridColor: { value: new THREE.Color(0x38bdf8) },
      uBaseColor: { value: new THREE.Color(0x090e20) },
      uRidgeColor: { value: new THREE.Color(0x1e1338) },
      uBeat: { value: 0 },
    };
    const groundGeo = new THREE.PlaneGeometry(220, 110, 72, 28);
    groundGeo.rotateX(-Math.PI / 2);

    const groundMat = new THREE.ShaderMaterial({
      uniforms: this.gridUniforms,
      vertexShader: `
        uniform float uScrollX;
        varying vec3 vPos;
        varying float vElev;
        float hash(vec2 p) {
          return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
        }
        float noise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          float a = hash(i);
          float b = hash(i + vec2(1.0, 0.0));
          float c = hash(i + vec2(0.0, 1.0));
          float d = hash(i + vec2(1.0, 1.0));
          return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
        }
        void main() {
          vec3 pos = position;
          // Flat glowing highway near z=0; dramatic 3D canyon mountains rise for z < -12!
          float canyonMask = smoothstep(-10.0, -34.0, pos.z);
          float n1 = noise(vec2((pos.x + uScrollX * 0.65) * 0.075, pos.z * 0.08));
          float n2 = noise(vec2((pos.x + uScrollX * 0.65) * 0.16, pos.z * 0.15)) * 0.5;
          float elev = canyonMask * (n1 + n2) * 18.0;
          pos.y += elev;
          vPos = position;
          vElev = elev;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
        }
      `,
      fragmentShader: `
        precision mediump float;
        uniform float uScrollX;
        uniform vec3 uGridColor;
        uniform vec3 uBaseColor;
        uniform vec3 uRidgeColor;
        uniform float uBeat;
        varying vec3 vPos;
        varying float vElev;
        void main() {
          float gx = abs(fract((vPos.x + uScrollX) * 0.25) - 0.5);
          float gz = abs(fract(vPos.z * 0.25) - 0.5);
          float lineX = smoothstep(0.045, 0.01, gx);
          float lineZ = smoothstep(0.045, 0.01, gz);
          float grid = max(lineX, lineZ);

          // Highlight mountain ridges with glowing neon contour lines
          float ridgeGlow = smoothstep(4.0, 16.0, vElev) * 0.55;
          float distFade = exp(-abs(vPos.z) * 0.022) * exp(-max(0.0, abs(vPos.x - 10.0) - 32.0) * 0.022);
          vec3 surface = mix(uBaseColor, uRidgeColor, clamp(vElev / 14.0, 0.0, 1.0));
          vec3 col = mix(surface, uGridColor * (1.2 + uBeat * 0.5), clamp(grid * distFade + ridgeGlow * grid, 0.0, 1.0));
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    this.groundMesh = new THREE.Mesh(groundGeo, groundMat);
    this.groundMesh.position.set(14, 0, -14);
    this.scene.add(this.groundMesh);
  }

  _buildSpeedArchesAndPillars() {
    // 1. Stylized background monoliths (InstancedMesh)
    this.PILLAR_COUNT = 28;
    const pGeo = new THREE.ConeGeometry(2.8, 15, 5);
    this.pillarMat = new THREE.MeshLambertMaterial({ color: 0x1d1633 });
    this.pillarMesh = new THREE.InstancedMesh(pGeo, this.pillarMat, this.PILLAR_COUNT);
    this.pillarData = [];
    for (let i = 0; i < this.PILLAR_COUNT; i++) {
      this.pillarData.push({
        x: -30 + (i / this.PILLAR_COUNT) * 140,
        z: -16 - (i % 4) * 9,
        scaleY: 0.75 + ((i * 37) % 100) / 70,
        scaleX: 0.75 + ((i * 19) % 100) / 110,
        rotY: (i * 1.1) % Math.PI,
      });
    }
    this.scene.add(this.pillarMesh);

    // 2. High-Speed Glowing Track Arches (dramatic 3D optic flow — 1 draw call!)
    this.ARCH_COUNT = 8;
    const archGeo = new THREE.TorusGeometry(6.8, 0.09, 6, 24, Math.PI);
    archGeo.rotateY(Math.PI / 2);
    this.archMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(0.35, 1.1, 1.5),
      transparent: true,
      opacity: 0.42,
      toneMapped: false,
    });
    this.archMesh = new THREE.InstancedMesh(archGeo, this.archMat, this.ARCH_COUNT);
    this.archX = Array.from({ length: this.ARCH_COUNT }, (_, i) => -12 + i * 16);
    this.scene.add(this.archMesh);
  }

  _buildWindStreaks() {
    // Overdrive / High-Speed horizontal wind streaks (InstancedMesh, 1 draw call)
    this.STREAK_COUNT = 26;
    const geo = new THREE.BoxGeometry(2.8, 0.04, 0.04);
    this.streakMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(0.9, 1.5, 1.9),
      transparent: true,
      opacity: 0.25,
      toneMapped: false,
    });
    this.streakMesh = new THREE.InstancedMesh(geo, this.streakMat, this.STREAK_COUNT);
    this.streaks = Array.from({ length: this.STREAK_COUNT }, () => ({
      x: -10 + Math.random() * 55,
      y: 1.5 + Math.random() * 10,
      z: -4 + Math.random() * 10,
      spd: 1.2 + Math.random() * 0.9,
    }));
    this.scene.add(this.streakMesh);
  }

  _buildSlipstreamRibbon() {
    this.RIBBON_SEGMENTS = 48;
    const vertCount = (this.RIBBON_SEGMENTS + 1) * 2;
    const positions = new Float32Array(vertCount * 3);
    const indices = [];
    for (let i = 0; i < this.RIBBON_SEGMENTS; i++) {
      const a = i * 2;
      indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setIndex(indices);

    this.ribbonMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(0.25, 1.1, 1.4),
      transparent: true,
      opacity: 0.25,
      side: THREE.DoubleSide,
      depthWrite: false,
      toneMapped: false,
    });
    this.ribbonMesh = new THREE.Mesh(geo, this.ribbonMat);
    this.ribbonMesh.position.z = -0.35;
    this.scene.add(this.ribbonMesh);

    const linePos = new Float32Array((this.RIBBON_SEGMENTS + 1) * 3);
    const lineGeo = new THREE.BufferGeometry();
    lineGeo.setAttribute('position', new THREE.BufferAttribute(linePos, 3));
    this.ribbonLineMat = new THREE.LineBasicMaterial({
      color: new THREE.Color(0.65, 1.6, 1.9),
      transparent: true,
      opacity: 0.82,
      toneMapped: false,
    });
    this.ribbonLine = new THREE.Line(lineGeo, this.ribbonLineMat);
    this.ribbonLine.position.z = -0.3;
    this.scene.add(this.ribbonLine);
  }

  _buildRiderTrail() {
    const positions = new Float32Array(this.TRAIL_LEN * 2 * 3);
    const indices = [];
    for (let i = 0; i < this.TRAIL_LEN - 1; i++) {
      const a = i * 2;
      indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setIndex(indices);
    this.trailMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(0.35, 1.4, 1.85),
      transparent: true,
      opacity: 0.7,
      side: THREE.DoubleSide,
      depthWrite: false,
      toneMapped: false,
    });
    this.trailMesh = new THREE.Mesh(geo, this.trailMat);
    this.scene.add(this.trailMesh);
  }

  _buildPrismInstances() {
    this.MAX_PRISMS = 64;
    const prismGeo = new THREE.OctahedronGeometry(0.46, 0);
    this.prismMatCyan = new THREE.MeshBasicMaterial({
      color: new THREE.Color(0.35, 1.6, 1.95),
      toneMapped: false,
    });
    this.prismMatGold = new THREE.MeshBasicMaterial({
      color: new THREE.Color(2.0, 1.4, 0.25),
      toneMapped: false,
    });
    this.prismMeshCyan = new THREE.InstancedMesh(prismGeo, this.prismMatCyan, this.MAX_PRISMS);
    this.prismMeshGold = new THREE.InstancedMesh(prismGeo, this.prismMatGold, this.MAX_PRISMS);
    this.prismMeshCyan.count = 0;
    this.prismMeshGold.count = 0;
    this.scene.add(this.prismMeshCyan, this.prismMeshGold);
  }

  _buildObstaclesAndStorm() {
    this.barrierPool = [];
    const barGeo = new THREE.BoxGeometry(0.58, 3.0, 1.7);
    const barMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(1.75, 0.35, 0.8),
      transparent: true,
      opacity: 0.84,
      toneMapped: false,
    });
    for (let i = 0; i < 6; i++) {
      const m = new THREE.Mesh(barGeo, barMat);
      m.visible = false;
      this.scene.add(m);
      this.barrierPool.push(m);
    }

    const gateGeo = new THREE.TorusGeometry(1.5, 0.15, 10, 28);
    gateGeo.rotateY(Math.PI / 2);
    this.portalHigh = new THREE.Mesh(
      gateGeo,
      new THREE.MeshBasicMaterial({ color: new THREE.Color(2.0, 1.3, 0.22), toneMapped: false })
    );
    this.portalLow = new THREE.Mesh(
      gateGeo,
      new THREE.MeshBasicMaterial({ color: new THREE.Color(0.3, 1.5, 1.9), toneMapped: false })
    );
    this.portalHigh.visible = false;
    this.portalLow.visible = false;
    this.scene.add(this.portalHigh, this.portalLow);

    // GLSL Animated Turbulent Plasma Sandstorm Wall!
    this.stormUniforms = {
      uTime: { value: 0 },
    };
    const stormMat = new THREE.ShaderMaterial({
      uniforms: this.stormUniforms,
      transparent: true,
      side: THREE.DoubleSide,
      depthWrite: false,
      toneMapped: false,
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        precision mediump float;
        uniform float uTime;
        varying vec2 vUv;
        float hash(vec2 p) {
          return fract(sin(dot(p, vec2(41.1, 289.7))) * 43758.5453);
        }
        float noise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
            mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x),
            f.y
          );
        }
        void main() {
          float n = noise(vec2(vUv.x * 5.0 - uTime * 3.2, vUv.y * 7.0 + uTime * 1.4));
          float n2 = noise(vec2(vUv.x * 11.0 - uTime * 5.5, vUv.y * 14.0));
          float edge = smoothstep(1.0, 0.55, vUv.x + (n - 0.5) * 0.28);
          float core = smoothstep(0.72, 0.0, vUv.x);
          float lightning = smoothstep(0.72, 0.92, n * 0.6 + n2 * 0.5) * edge;
          vec3 col = mix(vec3(1.8, 0.15, 0.3), vec3(2.2, 1.2, 0.3), lightning);
          float alpha = clamp(edge * (0.45 + core * 0.55 + lightning * 0.5), 0.0, 0.92);
          if (alpha < 0.02) discard;
          gl_FragColor = vec4(col, alpha);
        }
      `,
    });
    this.stormWall = new THREE.Mesh(new THREE.PlaneGeometry(11, 20), stormMat);
    this.stormWall.position.set(-22, 6, 0.6);
    this.stormWall.visible = false;
    this.scene.add(this.stormWall);
  }

  _buildSparkAndShockwavePools() {
    const geo = new THREE.OctahedronGeometry(0.16, 0);
    const mat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(2.0, 1.65, 0.55),
      toneMapped: false,
    });
    this.sparkMesh = new THREE.InstancedMesh(geo, mat, this.MAX_SPARKS);
    this.sparkMesh.count = 0;
    this.scene.add(this.sparkMesh);

    const ringGeo = new THREE.TorusGeometry(0.9, 0.09, 8, 28);
    ringGeo.rotateY(Math.PI / 2);
    for (const sw of this.shockwaves) {
      sw.mat = new THREE.MeshBasicMaterial({
        color: new THREE.Color(1.9, 1.4, 0.4),
        transparent: true,
        opacity: 0,
        toneMapped: false,
        depthWrite: false,
      });
      sw.mesh = new THREE.Mesh(ringGeo, sw.mat);
      sw.mesh.visible = false;
      this.scene.add(sw.mesh);
    }
  }

  spawnBurst(x, y, count = 14, speed = 8) {
    for (let i = 0; i < count; i++) {
      const s = this.sparks[this._sparkCursor];
      this._sparkCursor = (this._sparkCursor + 1) % this.MAX_SPARKS;
      const angle = (Math.PI * 2 * i) / count + Math.random() * 0.4;
      const spd = speed * (0.45 + Math.random() * 0.75);
      s.active = true;
      s.x = x; s.y = y; s.z = (Math.random() - 0.5) * 1.4;
      s.vx = Math.cos(angle) * spd - 2.5;
      s.vy = Math.sin(angle) * spd;
      s.vz = (Math.random() - 0.5) * 4.5;
      s.life = 0;
      s.maxLife = 0.35 + Math.random() * 0.32;
      s.scale = 0.75 + Math.random() * 0.9;
    }
  }

  spawnShockwave(x, y) {
    const sw = this.shockwaves[this._shockCursor];
    this._shockCursor = (this._shockCursor + 1) % this.shockwaves.length;
    sw.active = true;
    sw.life = 0;
    sw.mesh.visible = true;
    sw.mesh.position.set(x, y, 0);
    sw.mesh.scale.setScalar(0.5);
    sw.mat.opacity = 0.95;
  }

  /**
   * Project 3D world position to screen pixel coordinates (for floating score popups).
   */
  projectToScreen(x, y, z = 0) {
    this._projVec.set(x, y, z).project(this.camera);
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    return {
      x: (this._projVec.x * 0.5 + 0.5) * w,
      y: (-this._projVec.y * 0.5 + 0.5) * h,
    };
  }

  triggerShake(amount = 0.4) {
    this.shakeIntensity = Math.min(1.25, Math.max(this.shakeIntensity, amount));
  }

  triggerBeatPulse() {
    this.beatPulse = 1.0;
  }

  setQuality(mode) {
    this.quality = mode === 'fast' ? 'fast' : 'high';
  }

  setBiome(biomeId) {
    if (BIOMES[biomeId]) {
      this.biome = BIOMES[biomeId];
      this.applyStagePalette(this.currentStage, false);
    }
  }

  applyStagePalette(stageKey, immediate = false) {
    this.currentStage = stageKey;
    const p = this.biome.stages[stageKey] || this.biome.stages.dawn;
    this._targetColors.skyTop.setHex(p.skyTop);
    this._targetColors.skyHorizon.setHex(p.skyHorizon);
    this._targetColors.fog.setHex(p.fog);
    this._targetColors.sun.setHex(p.sun);
    this._targetColors.grid.setHex(p.grid);
    this._targetColors.pillar.setHex(p.pillar);
    this._targetColors.ribbon.setHex(p.ribbon);

    if (immediate) {
      this.skyUniforms.uTopColor.value.copy(this._targetColors.skyTop);
      this.skyUniforms.uHorizonColor.value.copy(this._targetColors.skyHorizon);
      this.scene.fog.color.copy(this._targetColors.fog);
      this.gridUniforms.uGridColor.value.copy(this._targetColors.grid);
      this.pillarMat.color.copy(this._targetColors.pillar);
      this.ribbonMat.color.copy(this._targetColors.ribbon);
    }
  }

  resize() {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    if (this.composer) this.composer.setSize(w, h);
  }

  /**
   * Render one 60Hz frame.
   * @param {number} worldDt frozen during Hit-stop
   * @param {number} fxDt real un-frozen dt so sparks, shockwaves & shake explode during Hit-stop!
   */
  renderFrame(worldDt, fxDt, nowSec, state) {
    const lerpRate = Math.min(1, fxDt * 1.4);
    this.skyUniforms.uTopColor.value.lerp(this._targetColors.skyTop, lerpRate);
    this.skyUniforms.uHorizonColor.value.lerp(this._targetColors.skyHorizon, lerpRate);
    this.scene.fog.color.lerp(this._targetColors.fog, lerpRate);
    this.gridUniforms.uGridColor.value.lerp(this._targetColors.grid, lerpRate);
    this.gridUniforms.uRidgeColor.value.lerp(this._targetColors.pillar, lerpRate);
    this.pillarMat.color.lerp(this._targetColors.pillar, lerpRate);
    this.ribbonMat.color.lerp(this._targetColors.ribbon, lerpRate);
    this.archMat.color.lerp(this._targetColors.grid, lerpRate);

    this.sunUniforms.uTopColor.value.copy(this._targetColors.sun).multiplyScalar(1.45);
    this.sunUniforms.uBotColor.value.copy(this._targetColors.skyHorizon).multiplyScalar(1.35);
    this.sunUniforms.uTime.value = nowSec;
    this.sunUniforms.uBeat.value = this.beatPulse;
    this.stormUniforms.uTime.value = nowSec;

    this.beatPulse = Math.max(0, this.beatPulse - fxDt * 4.2);
    this.gridUniforms.uBeat.value = this.beatPulse;

    const scrollSpeed = 8 + state.visualSpeed * 18;
    this.worldScrollX += scrollSpeed * worldDt;
    this.gridUniforms.uScrollX.value = this.worldScrollX;

    // 1. Background Pillars
    for (let i = 0; i < this.PILLAR_COUNT; i++) {
      const p = this.pillarData[i];
      p.x -= scrollSpeed * 0.32 * worldDt;
      if (p.x < -38) p.x += 140;
      this._dummy.position.set(p.x, p.scaleY * 6.5 - 1, p.z);
      this._dummy.rotation.set(0, p.rotY, 0);
      this._dummy.scale.set(p.scaleX, p.scaleY * (1 + this.beatPulse * 0.04), p.scaleX);
      this._dummy.updateMatrix();
      this.pillarMesh.setMatrixAt(i, this._dummy.matrix);
    }
    this.pillarMesh.instanceMatrix.needsUpdate = true;

    // 2. High-Speed Track Arches (optic flow!)
    for (let i = 0; i < this.ARCH_COUNT; i++) {
      this.archX[i] -= scrollSpeed * worldDt;
      if (this.archX[i] < -14) this.archX[i] += this.ARCH_COUNT * 16;
      this._dummy.position.set(this.archX[i], 0.2, 0);
      this._dummy.rotation.set(0, 0, 0);
      this._dummy.scale.setScalar(1 + this.beatPulse * 0.03);
      this._dummy.updateMatrix();
      this.archMesh.setMatrixAt(i, this._dummy.matrix);
    }
    this.archMesh.instanceMatrix.needsUpdate = true;

    // 3. Overdrive Wind-Streak Lines
    const streakBoost = state.stormActive ? 2.1 : state.fever ? 1.7 : 0.7 + state.u * 0.5;
    this.streakMat.opacity = Math.min(0.75, 0.12 + Math.max(0, state.u - 0.6) * 0.45);
    for (let i = 0; i < this.STREAK_COUNT; i++) {
      const st = this.streaks[i];
      st.x -= scrollSpeed * 1.45 * st.spd * worldDt;
      if (st.x < -16) {
        st.x = 42 + Math.random() * 14;
        st.y = 1.5 + Math.random() * 10;
      }
      this._dummy.position.set(st.x, st.y, st.z);
      this._dummy.rotation.set(0, 0, 0);
      this._dummy.scale.set(streakBoost, 1, 1);
      this._dummy.updateMatrix();
      this.streakMesh.setMatrixAt(i, this._dummy.matrix);
    }
    this.streakMesh.instanceMatrix.needsUpdate = true;

    // 4. Rider Hover-Cycle, Thruster Flame, PointLight & Trail
    const riderY = altitudeToWorldY(state.altitudeY);
    const prevY = this.rider.group.position.y;
    const vy = (riderY - prevY) / Math.max(worldDt, 1 / 120);
    this.rider.group.position.y = riderY;
    this.rider.group.rotation.z = Math.max(-0.32, Math.min(0.32, vy * 0.045));
    this.rider.group.rotation.x = Math.sin(nowSec * 3.5) * 0.05;

    const wheelSpin = (state.rpmCtrl / 60) * Math.PI * 2 * worldDt * 2.4;
    if (this.rider.wheelFront) this.rider.wheelFront.rotation.z -= wheelSpin;
    if (this.rider.wheelRear) this.rider.wheelRear.rotation.z -= wheelSpin;

    if (state.fever) {
      this._tmpColor.setRGB(2.0, 1.4, 0.25);
    } else if (state.coyoteWarning) {
      this._tmpColor.setRGB(1.9, 0.42, 0.22);
    } else {
      this._tmpColor.setRGB(0.35, 1.5, 1.95);
    }
    if (this.rider.bodyGlowMat) this.rider.bodyGlowMat.color.lerp(this._tmpColor, fxDt * 8);
    this.trailMat.color.lerp(this._tmpColor, fxDt * 8);
    this.rider.thrusterMat.color.lerp(this._tmpColor, fxDt * 8);
    this.rider.riderLight.color.lerp(this._tmpColor, fxDt * 6);

    // Thruster flame stretches with effort & pulses with beat!
    const flameLen = Math.max(0.25, state.u * 1.15 + (state.fever ? 0.55 : 0) + Math.sin(nowSec * 36) * 0.12);
    this.rider.thrusterMesh.scale.set(flameLen, 0.8 + state.u * 0.3, 0.8 + state.u * 0.3);

    this.rider.shieldMat.opacity = state.charge >= 0.99
      ? 0.58 + Math.sin(nowSec * 14) * 0.16
      : state.charge * 0.35;

    if (worldDt > 0.001) {
      for (let i = this.TRAIL_LEN - 1; i > 0; i--) {
        this.trailY[i] = this.trailY[i - 1];
      }
      this.trailY[0] = riderY;
    }
    const tPos = this.trailMesh.geometry.attributes.position.array;
    for (let i = 0; i < this.TRAIL_LEN; i++) {
      const frac = i / (this.TRAIL_LEN - 1);
      const x = -0.9 - frac * 10.0;
      const halfH = (1 - frac) * (state.fever ? 0.52 : 0.3);
      const y = this.trailY[i];
      tPos[i * 6 + 0] = x; tPos[i * 6 + 1] = y + halfH; tPos[i * 6 + 2] = 0;
      tPos[i * 6 + 3] = x; tPos[i * 6 + 4] = y - halfH; tPos[i * 6 + 5] = 0;
    }
    this.trailMesh.geometry.attributes.position.needsUpdate = true;

    // 5. Slipstream Energy Ribbon
    const rPos = this.ribbonMesh.geometry.attributes.position.array;
    const lPos = this.ribbonLine.geometry.attributes.position.array;
    const bandHalfWorld = (state.bandHalfHeight || 0.12) * (ALTITUDE_MAX_Y - ALTITUDE_MIN_Y);
    for (let i = 0; i <= this.RIBBON_SEGMENTS; i++) {
      const frac = i / this.RIBBON_SEGMENTS;
      const worldX = -6 + frac * 44;
      const lookaheadSec = Math.max(0, worldX) / Math.max(8, scrollSpeed);
      const centerAlt = state.sampleTargetAlt(state.elapsedSec + lookaheadSec);
      const cy = altitudeToWorldY(centerAlt);

      rPos[i * 6 + 0] = worldX; rPos[i * 6 + 1] = cy + bandHalfWorld; rPos[i * 6 + 2] = 0;
      rPos[i * 6 + 3] = worldX; rPos[i * 6 + 4] = cy - bandHalfWorld; rPos[i * 6 + 5] = 0;
      lPos[i * 3 + 0] = worldX; lPos[i * 3 + 1] = cy; lPos[i * 3 + 2] = 0;
    }
    this.ribbonMesh.geometry.attributes.position.needsUpdate = true;
    this.ribbonLine.geometry.attributes.position.needsUpdate = true;

    // 6. Energy Prisms
    let cyanCount = 0;
    let goldCount = 0;
    for (let i = 0; i < state.prisms.length; i++) {
      const pr = state.prisms[i];
      if (!pr.active) continue;
      this._dummy.position.set(pr.x, altitudeToWorldY(pr.alt), 0);
      this._dummy.rotation.set(nowSec * 1.8 + i, nowSec * 2.5 + i, 0);
      const sc = pr.gold ? 1.28 : 0.96;
      this._dummy.scale.setScalar(sc * (1 + this.beatPulse * 0.14));
      this._dummy.updateMatrix();
      if (pr.gold && goldCount < this.MAX_PRISMS) {
        this.prismMeshGold.setMatrixAt(goldCount++, this._dummy.matrix);
      } else if (!pr.gold && cyanCount < this.MAX_PRISMS) {
        this.prismMeshCyan.setMatrixAt(cyanCount++, this._dummy.matrix);
      }
    }
    this.prismMeshCyan.count = cyanCount;
    this.prismMeshGold.count = goldCount;
    this.prismMeshCyan.instanceMatrix.needsUpdate = true;
    this.prismMeshGold.instanceMatrix.needsUpdate = true;

    // 7. Barriers, Fork Portals & Plasma Storm Wall
    for (let i = 0; i < this.barrierPool.length; i++) {
      const m = this.barrierPool[i];
      const b = state.barriers[i];
      if (b && b.active) {
        m.visible = true;
        m.position.set(b.x, altitudeToWorldY(b.alt), 0);
      } else {
        m.visible = false;
      }
    }

    if (state.fork && state.fork.active) {
      this.portalHigh.visible = true;
      this.portalLow.visible = true;
      this.portalHigh.position.set(state.fork.x, altitudeToWorldY(0.76), 0);
      this.portalLow.position.set(state.fork.x, altitudeToWorldY(0.32), 0);
      this.portalHigh.rotation.x = nowSec * 2.2;
      this.portalLow.rotation.x = -nowSec * 1.8;
    } else {
      this.portalHigh.visible = false;
      this.portalLow.visible = false;
    }

    if (state.stormActive) {
      this.stormWall.visible = true;
      const targetStormX = -2.8 - state.stormGap * 9.5;
      this.stormWall.position.x += (targetStormX - this.stormWall.position.x) * Math.min(1, fxDt * 4.2);
    } else {
      this.stormWall.visible = false;
      this.stormWall.position.x = -22;
    }

    // 8. Sparks & Shockwaves (run on un-frozen fxDt so Hit-stop feels explosive!)
    let sparkCount = 0;
    for (let i = 0; i < this.MAX_SPARKS; i++) {
      const s = this.sparks[i];
      if (!s.active) continue;
      s.life += fxDt;
      if (s.life >= s.maxLife) {
        s.active = false;
        continue;
      }
      s.x += s.vx * fxDt;
      s.y += s.vy * fxDt;
      s.z += s.vz * fxDt;
      const remain = 1 - s.life / s.maxLife;
      this._dummy.position.set(s.x, s.y, s.z);
      this._dummy.rotation.set(s.life * 8, s.life * 6, 0);
      this._dummy.scale.setScalar(s.scale * remain);
      this._dummy.updateMatrix();
      this.sparkMesh.setMatrixAt(sparkCount++, this._dummy.matrix);
    }
    this.sparkMesh.count = sparkCount;
    this.sparkMesh.instanceMatrix.needsUpdate = true;

    for (const sw of this.shockwaves) {
      if (!sw.active) continue;
      sw.life += fxDt;
      if (sw.life >= sw.maxLife) {
        sw.active = false;
        sw.mesh.visible = false;
        continue;
      }
      const p = sw.life / sw.maxLife;
      sw.mesh.scale.setScalar(0.5 + p * 5.2);
      sw.mat.opacity = (1 - p) * 0.9;
    }

    // 9. Dynamic Camera FOV + Damped Impact Shake
    const targetFov = state.stormActive ? 70 : state.fever ? 65 : 56 + state.u * 4.5;
    this.camera.fov += (targetFov - this.camera.fov) * Math.min(1, fxDt * 3.5);
    this.camera.updateProjectionMatrix();

    this.shakeIntensity = Math.max(0, this.shakeIntensity - fxDt * 3.2);
    const sx = (Math.random() - 0.5) * this.shakeIntensity * 0.9;
    const sy = (Math.random() - 0.5) * this.shakeIntensity * 0.9;
    const camY = 5.4 + (riderY - 5.4) * 0.22;
    this.camera.position.set(7.5 + sx, camY + sy, 21.5);
    this.camera.lookAt(10.5, camY - 0.3, 0);

    if (this.vignetteEffect) {
      this.vignetteEffect.darkness = state.coyoteWarning ? 0.68 : state.stormActive ? 0.58 : 0.42;
    }

    if (this.quality === 'high' && this.postEnabled && this.composer) {
      this.composer.render(fxDt);
    } else {
      this.renderer.render(this.scene, this.camera);
    }
  }
}
