/**
 * Exhaust flames from the car's tail pipes.
 *
 * A car does not burn at its pipes while cruising, so a flame that is always on reads as fake.
 * Flames here exist only while a boost or nitro is running, with a burst as it kicks in and a
 * couple of backfire pops as it ends. Each pipe has a short bright core inside a longer outer
 * flame; colour runs hot-white at the pipe to a transparent tip, additively blended, with a
 * per-frame flicker in length and width.
 */
import * as THREE from 'three';

/** Pipe openings in the player car's local frame (rear is -Z). */
export const PIPE_POSITIONS = Object.freeze([
  Object.freeze([-0.103, 0.412, -2.27]),
  Object.freeze([0.0, 0.412, -2.27]),
  Object.freeze([0.113, 0.412, -2.27]),
]);

const LEVEL = { none: 0, boost: 0.75, nitro: 1 };
const ATTACK_PER_SEC = 9;
const RELEASE_PER_SEC = 5;
const KICK_BURST = 0.7;
const POP_STRENGTH = 0.55;
const POP_GAP_SEC = 0.16;
const BURST_DECAY_PER_SEC = 5;

/**
 * Flame strength over time from the car's boost state. Pure, so the timing rules are testable
 * without a renderer.
 */
export class ExhaustDriver {
  constructor() {
    this.level = 0;
    this.burst = 0;
    this.mode = 'none';
    this._popsLeft = 0;
    this._popTimer = 0;
  }

  /** @returns {{intensity:number, nitro:boolean}} */
  step({ nitro = false, boost = false, dt }) {
    if (!Number.isFinite(dt)) throw new Error(`ExhaustDriver.step: non-finite dt ${dt}`);
    const mode = nitro ? 'nitro' : boost ? 'boost' : 'none';
    if (mode !== 'none' && this.mode === 'none') this.burst = Math.max(this.burst, KICK_BURST);
    if (mode === 'none' && this.mode !== 'none') {
      this._popsLeft = 2;
      this._popTimer = POP_GAP_SEC;
    }
    if (mode !== 'none') this._lastMode = mode;
    this.mode = mode;

    const target = LEVEL[mode];
    const rate = target > this.level ? ATTACK_PER_SEC : RELEASE_PER_SEC;
    this.level += (target - this.level) * Math.min(1, rate * dt);

    if (this._popsLeft > 0) {
      this._popTimer -= dt;
      if (this._popTimer <= 0) {
        this.burst = Math.max(this.burst, POP_STRENGTH);
        this._popsLeft -= 1;
        this._popTimer = POP_GAP_SEC;
      }
    }
    this.burst *= Math.exp(-BURST_DECAY_PER_SEC * dt);
    if (this.burst < 0.01) this.burst = 0;
    const intensity = Math.min(1.4, this.level + this.burst);
    return { intensity: intensity < 0.02 ? 0 : intensity, nitro: (this._lastMode || 'boost') === 'nitro' };
  }
}

const VERT = /* glsl */ `
  varying float vT;
  void main() {
    vT = uv.y;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;
const FRAG = /* glsl */ `
  uniform vec3 uHot;
  uniform vec3 uMid;
  uniform vec3 uTip;
  uniform float uAlpha;
  varying float vT;
  void main() {
    vec3 c = vT < 0.35 ? mix(uHot, uMid, vT / 0.35) : mix(uMid, uTip, (vT - 0.35) / 0.65);
    float a = pow(1.0 - vT, 1.6) * uAlpha;
    gl_FragColor = vec4(c * a, a);
  }
`;

const PALETTE = {
  fire: { hot: 0xfff2c4, mid: 0xff9a2e, tip: 0xc2310c },
  violet: { hot: 0xfdf4ff, mid: 0xc026d3, tip: 0x4c1d95 },
  nitro: { hot: 0xeaf6ff, mid: 0x60a5fa, tip: 0x1e3a8a },
};

function flameMaterial(alpha) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uHot: { value: new THREE.Color() },
      uMid: { value: new THREE.Color() },
      uTip: { value: new THREE.Color() },
      uAlpha: { value: alpha },
    },
    vertexShader: VERT,
    fragmentShader: FRAG,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
  });
}

/** Cone pointing backwards (-Z) from its base at the origin; uv.y runs 0 at the pipe to 1 at the tip. */
function flameCone(radius, length) {
  const g = new THREE.ConeGeometry(radius, length, 16, 4, true);
  g.rotateX(-Math.PI / 2);
  g.translate(0, 0, -length / 2);
  return g;
}

export class ExhaustFlames {
  constructor(parent) {
    this.driver = new ExhaustDriver();
    this.outerMat = flameMaterial(0.55);
    this.coreMat = flameMaterial(0.9);
    const outerGeo = flameCone(0.09, 1.7);
    const coreGeo = flameCone(0.045, 0.7);
    this.flames = PIPE_POSITIONS.map((p) => {
      const g = new THREE.Group();
      g.position.set(p[0], p[1], p[2]);
      g.add(new THREE.Mesh(outerGeo, this.outerMat), new THREE.Mesh(coreGeo, this.coreMat));
      g.visible = false;
      parent.add(g);
      return g;
    });
    this._palette = null;
    this.boostPalette = 'fire';
  }

  /** Colour of an ordinary boost; NITRO keeps its blue so it still stands out. */
  setBoostPalette(name) {
    if (!PALETTE[name]) throw new Error(`exhaust: no flame palette "${name}"`);
    this.boostPalette = name;
  }

  _setPalette(name) {
    if (this._palette === name) return;
    const p = PALETTE[name];
    for (const m of [this.outerMat, this.coreMat]) {
      m.uniforms.uHot.value.setHex(p.hot);
      m.uniforms.uMid.value.setHex(p.mid);
      m.uniforms.uTip.value.setHex(p.tip);
    }
    this._palette = name;
  }

  update(dt, nowSec, { nitro, boost }) {
    const { intensity, nitro: isNitro } = this.driver.step({ nitro, boost, dt });
    this._setPalette(isNitro ? 'nitro' : this.boostPalette);
    this.flames.forEach((g, i) => {
      g.visible = intensity > 0;
      if (!g.visible) return;
      const flick = 0.82 + 0.18 * Math.sin(nowSec * 47 + i * 2.1) * Math.sin(nowSec * 31 + i * 5.3);
      const width = 0.9 + 0.12 * Math.sin(nowSec * 59 + i * 3.7);
      g.scale.set(width * (0.6 + 0.5 * intensity), width * (0.6 + 0.5 * intensity), intensity * flick);
    });
  }
}
