/**
 * Hot-Swappable CC0 GLB Asset Registry (Roadmap v3.1 D16).
 * Reads ./assets/models/manifest.json (zero 404 console noise).
 * If a CC0 .glb (Kenney / Quaternius / KayKit) is configured, loads it via GLTFLoader;
 * otherwise builds a sleek glowing Light-Cycle with reactive thruster exhaust & dynamic PointLight.
 */

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

export class AssetRegistry {
  constructor() {
    this.loader = new GLTFLoader();
    this.manifest = null;
  }

  async _loadManifest() {
    if (this.manifest !== null) return this.manifest;
    try {
      const resp = await fetch('./assets/models/manifest.json');
      this.manifest = resp.ok ? await resp.json() : {};
    } catch {
      this.manifest = {};
    }
    return this.manifest;
  }

  async tryLoadConfiguredGlb(key) {
    const manifest = await this._loadManifest();
    const filename = manifest[key];
    if (!filename) return null;
    try {
      const gltf = await this.loader.loadAsync(`./assets/models/${filename}`);
      return gltf.scene;
    } catch {
      return null;
    }
  }

  async createRiderMesh() {
    const group = new THREE.Group();
    const external = await this.tryLoadConfiguredGlb('rider');

    let wheelFront = null;
    let wheelRear = null;
    let bodyGlowMat = null;

    if (external) {
      external.scale.setScalar(0.8);
      group.add(external);
    } else {
      const chassisMat = new THREE.MeshLambertMaterial({
        color: 0x141b30,
        emissive: 0x0b152c,
      });
      bodyGlowMat = new THREE.MeshBasicMaterial({
        color: new THREE.Color(0.35, 1.45, 1.9), // HDR > 1.0 triggers Bloom
        toneMapped: false,
      });
      const canopyMat = new THREE.MeshBasicMaterial({
        color: new THREE.Color(1.7, 1.05, 0.25),
        toneMapped: false,
      });

      const bodyGeo = new THREE.ConeGeometry(0.42, 2.4, 6);
      bodyGeo.rotateZ(-Math.PI / 2);
      const body = new THREE.Mesh(bodyGeo, chassisMat);
      body.position.set(0.15, 0.12, 0);
      group.add(body);

      const fin = new THREE.Mesh(new THREE.BoxGeometry(1.55, 0.08, 0.08), bodyGlowMat);
      fin.position.set(-0.05, 0.44, 0);
      group.add(fin);

      for (const z of [-0.36, 0.36]) {
        const strip = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.07, 0.06), bodyGlowMat);
        strip.position.set(0.05, 0.08, z);
        group.add(strip);
      }

      const visor = new THREE.Mesh(new THREE.OctahedronGeometry(0.24, 0), canopyMat);
      visor.scale.set(1.5, 0.65, 0.85);
      visor.position.set(0.24, 0.32, 0);
      group.add(visor);

      const wheelGeo = new THREE.TorusGeometry(0.34, 0.068, 8, 22);
      const hubGeo = new THREE.CylinderGeometry(0.12, 0.12, 0.18, 8);
      hubGeo.rotateX(Math.PI / 2);

      wheelFront = new THREE.Group();
      wheelFront.add(new THREE.Mesh(wheelGeo, bodyGlowMat));
      wheelFront.add(new THREE.Mesh(hubGeo, chassisMat));
      wheelFront.position.set(0.84, -0.22, 0);
      group.add(wheelFront);

      wheelRear = new THREE.Group();
      wheelRear.add(new THREE.Mesh(wheelGeo, bodyGlowMat));
      wheelRear.add(new THREE.Mesh(hubGeo, chassisMat));
      wheelRear.position.set(-0.78, -0.22, 0);
      group.add(wheelRear);
    }

    // Reactive Plasma Thruster Exhaust Cone (stretches with cadence & Overdrive!)
    const thrusterGeo = new THREE.ConeGeometry(0.24, 1.6, 8, 1, true);
    thrusterGeo.rotateZ(Math.PI / 2);
    thrusterGeo.translate(-0.8, 0, 0);
    const thrusterMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(0.5, 1.5, 2.0),
      transparent: true,
      opacity: 0.72,
      side: THREE.DoubleSide,
      toneMapped: false,
      depthWrite: false,
    });
    const thrusterMesh = new THREE.Mesh(thrusterGeo, thrusterMat);
    thrusterMesh.position.set(-1.02, 0.06, 0);
    group.add(thrusterMesh);

    // Diegetic Charge Shield (arcs in front of rider, brightens as M6 charge builds)
    const shieldMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(0.4, 1.5, 1.9),
      transparent: true,
      opacity: 0.0,
      side: THREE.DoubleSide,
      toneMapped: false,
      depthWrite: false,
    });
    const shieldGeo = new THREE.SphereGeometry(
      1.18,
      16,
      12,
      -Math.PI * 0.4,
      Math.PI * 0.8,
      Math.PI * 0.25,
      Math.PI * 0.5
    );
    const shieldMesh = new THREE.Mesh(shieldGeo, shieldMat);
    shieldMesh.position.set(0.22, 0.05, 0);
    group.add(shieldMesh);

    // Dynamic glowing underlight (illuminates canyon flanks & track!)
    const riderLight = new THREE.PointLight(0x38e8ff, 3.5, 18, 1.6);
    riderLight.position.set(0, -0.5, 1.5);
    group.add(riderLight);

    return {
      group,
      wheelFront,
      wheelRear,
      bodyGlowMat,
      thrusterMesh,
      thrusterMat,
      shieldMesh,
      shieldMat,
      riderLight,
    };
  }
}
