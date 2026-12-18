/**
 * Downloads high-quality real assets for all 4 distinct CRANKFORGE stages into src/web/assets/:
 *  - 4 real Poly Haven HDRI skies (Alpine Dawn, Canyon Sun, Glacier Winter, Neon Night)
 *  - 4 real Poly Haven PBR texture sets (Asphalt, Grass, Canyon Red Rock, Alpine Snow, Urban Ground)
 *  - Three.js high-detail realistic Ferrari 458 .glb (with fallback to Kenney Car Kit)
 *  - Kenney CC0 3D kits: Nature Kit (trees, snow pines, rocks, cliffs, bridge),
 *    Racing Kit (arches, grandstands, tents, barriers, flags),
 *    City Kit Commercial & Roads (real skyscrapers, streetlights, buildings for Neon Night stage!)
 */

import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { embedExternalImages } from './glb-embed-textures.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ASSETS_DIR = path.resolve(__dirname, '..', 'src', 'web', 'assets');
const TMP_DIR = path.resolve(__dirname, '..', 'data', '_tmp_assets');

fs.mkdirSync(path.join(ASSETS_DIR, 'env'), { recursive: true });
fs.mkdirSync(path.join(ASSETS_DIR, 'textures'), { recursive: true });
fs.mkdirSync(path.join(ASSETS_DIR, 'models'), { recursive: true });
fs.mkdirSync(TMP_DIR, { recursive: true });

const HEADERS = { 'User-Agent': 'Mozilla/5.0 (CRANKFORGE asset fetch)' };

async function fetchJson(url) {
  const res = await fetch(url, { headers: HEADERS });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return res.json();
}

async function downloadFile(url, dest, force = false) {
  if (!force && fs.existsSync(dest) && fs.statSync(dest).size > 2048) {
    console.log(`  [cached] ${path.relative(ASSETS_DIR, dest)}`);
    return true;
  }
  try {
    const res = await fetch(url, { headers: HEADERS });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const buf = Buffer.from(await res.arrayBuffer());
    fs.writeFileSync(dest, buf);
    console.log(`  [saved]  ${path.relative(ASSETS_DIR, dest)} (${(buf.length / 1024).toFixed(0)} KB)`);
    return true;
  } catch (err) {
    console.warn(`  [warn]   failed ${path.basename(dest)} from ${url}: ${err.message}`);
    return false;
  }
}

async function downloadPolyHavenHdri(hdriList, candidates, fallbackKeyword, targetFile) {
  const dest = path.join(ASSETS_DIR, 'env', targetFile);
  if (fs.existsSync(dest) && fs.statSync(dest).size > 2048) {
    console.log(`  [cached] env/${targetFile}`);
    return;
  }
  let id = candidates.find((c) => hdriList[c]);
  if (!id && fallbackKeyword) {
    id = Object.keys(hdriList).find((k) => {
      const meta = hdriList[k];
      const tags = (meta.tags || []).join(' ').toLowerCase();
      const cats = (meta.categories || []).join(' ').toLowerCase();
      return k.includes(fallbackKeyword) || tags.includes(fallbackKeyword) || cats.includes(fallbackKeyword);
    });
  }
  if (!id) id = Object.keys(hdriList)[0];
  console.log(`  Selected HDRI (${targetFile}): ${id}`);
  const files = await fetchJson(`https://api.polyhaven.com/files/${id}`);
  const url = files?.hdri?.['2k']?.hdr?.url || files?.hdri?.['1k']?.hdr?.url;
  if (url) await downloadFile(url, dest);
}

async function downloadPolyHavenTex(texList, candidates, keyword, prefix) {
  const diffDest = path.join(ASSETS_DIR, 'textures', `${prefix}_diff.jpg`);
  const normDest = path.join(ASSETS_DIR, 'textures', `${prefix}_norm.jpg`);
  const roughDest = path.join(ASSETS_DIR, 'textures', `${prefix}_rough.jpg`);
  if (fs.existsSync(diffDest) && fs.existsSync(normDest)) {
    console.log(`  [cached] textures/${prefix}_*`);
    return;
  }
  let id = candidates.find((c) => texList[c]);
  if (!id) {
    id = Object.keys(texList).find((k) => {
      const tags = (texList[k]?.tags || []).join(' ').toLowerCase();
      return k.includes(keyword) || tags.includes(keyword);
    });
  }
  if (!id) {
    console.warn(`  [warn] No Poly Haven texture matched ${keyword}`);
    return;
  }
  console.log(`  Selected PBR (${prefix}): ${id}`);
  const f = await fetchJson(`https://api.polyhaven.com/files/${id}`);
  const diff = f?.Diffuse?.['1k']?.jpg?.url || f?.col?.['1k']?.jpg?.url;
  const norm = f?.nor_gl?.['1k']?.jpg?.url;
  const rough = f?.Rough?.['1k']?.jpg?.url;
  if (diff) await downloadFile(diff, diffDest);
  if (norm) await downloadFile(norm, normDest);
  if (rough) await downloadFile(rough, roughDest);
}

async function fetchPolyHavenAssets() {
  console.log('\n1. Fetching 4 Stage HDRIs + PBR Texture Sets from Poly Haven...');
  const hdriList = await fetchJson('https://api.polyhaven.com/assets?t=hdris');

  // Stage 1: Alpine Dawn / Partly Cloudy
  await downloadPolyHavenHdri(
    hdriList,
    ['kloofendal_48d_partly_cloudy_puresky', 'kloppenheim_06_puresky', 'qwantani_puresky'],
    'morning',
    'stage1_alpine.hdr'
  );

  // Stage 2: Red Rock Canyon Golden Sun / Sunset
  await downloadPolyHavenHdri(
    hdriList,
    ['goegap', 'kiara_1_dawn', 'kloppenheim_02_puresky', 'spruit_sunrise'],
    'sunset',
    'stage2_canyon.hdr'
  );

  // Stage 3: Glacier Winter Crisp Sky
  await downloadPolyHavenHdri(
    hdriList,
    ['snowy_park_01', 'winter_evening', 'winter_forest', 'alps_field'],
    'snow',
    'stage3_glacier.hdr'
  );

  // Stage 4: Neon Urban Night / Twilight
  await downloadPolyHavenHdri(
    hdriList,
    ['shanghai_bund', 'dikhololo_night', 'moonlit_golf', 'rogland_clear_night'],
    'night',
    'stage4_neon.hdr'
  );

  const texList = await fetchJson('https://api.polyhaven.com/assets?t=textures');
  await downloadPolyHavenTex(texList, ['asphalt_02', 'asphalt_04'], 'asphalt', 'asphalt');
  await downloadPolyHavenTex(texList, ['coast_sand_rocks_02', 'aerial_grass_rock'], 'grass', 'grass');
  await downloadPolyHavenTex(texList, ['red_laterite_soil_stones', 'red_sandstone_wall', 'rock_boulder_dry'], 'sandstone', 'canyon');
  await downloadPolyHavenTex(texList, ['snow_02', 'snow_03', 'snow_01'], 'snow', 'snow');
  await downloadPolyHavenTex(texList, ['cobblestone_floor_04', 'concrete_pavement', 'dark_brick_wall'], 'pavement', 'urban');
}

async function fetchThreeJsHeroModels() {
  console.log('\n2. Fetching High-Detail Realistic Vehicle Models...');
  // Three.js official Ferrari 458 (Draco-compressed GLB, ~1.5MB, photorealistic supercar!)
  await downloadFile(
    'https://raw.githubusercontent.com/mrdoob/three.js/r172/examples/models/gltf/ferrari.glb',
    path.join(ASSETS_DIR, 'models', 'hero_supercar.glb')
  );
}

async function findKenneyZipUrl(pageUrl) {
  const res = await fetch(pageUrl, { headers: HEADERS });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${pageUrl}`);
  const html = await res.text();
  const idMatch = html.match(/data-download-id=["']([a-f0-9]+)["']/i);
  if (!idMatch) return null;
  const linkRes = await fetch(`https://kenney.nl/download-link/${idMatch[1]}`, {
    headers: { ...HEADERS, Referer: pageUrl },
  });
  if (!linkRes.ok) return null;
  const data = await linkRes.json();
  return data?.url || null;
}

async function fetchKenneyKit(name, pageUrl, wantedFiles) {
  console.log(`\n3. Fetching Kenney ${name}...`);
  try {
    const zipUrl = await findKenneyZipUrl(pageUrl);
    if (!zipUrl) {
      console.warn(`  [warn] Could not locate zip link on ${pageUrl}`);
      return;
    }
    const zipPath = path.join(TMP_DIR, `${name}.zip`);
    const extractDir = path.join(TMP_DIR, name);
    const ok = await downloadFile(zipUrl, zipPath);
    if (!ok) return;

    if (!fs.existsSync(extractDir)) {
      fs.mkdirSync(extractDir, { recursive: true });
      // Windows tar cannot read zip archives; use the platform-neutral extractor.
      try {
        execSync('python -c "import zipfile"', { stdio: 'ignore' });
      } catch {
        throw new Error('python is required to unpack Kenney zip archives; install Python 3 and put it on PATH');
      }
      execSync(`python -c "import zipfile,sys; zipfile.ZipFile(sys.argv[1]).extractall(sys.argv[2])" "${zipPath}" "${extractDir}"`, { stdio: 'inherit' });
    }

    const allGlbs = [];
    function walk(dir) {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (path.extname(entry.name).toLowerCase() === '.glb') allGlbs.push(full);
      }
    }
    walk(extractDir);
    console.log(`  Found ${allGlbs.length} .glb models in ${name}`);

    for (const [targetName, pattern] of Object.entries(wantedFiles)) {
      const match = allGlbs.find((p) => pattern.test(path.basename(p).toLowerCase()));
      if (match) {
        const dest = path.join(ASSETS_DIR, 'models', targetName);
        fs.copyFileSync(match, dest);
        // Kits share one models folder but each has its own Textures/colormap.png.
        const n = embedExternalImages(dest, path.join(path.dirname(match), 'Textures'));
        console.log(`  [copied] ${path.basename(match)} -> models/${targetName}${n ? ` (+${n} texture embedded)` : ''}`);
      } else {
        console.warn(`  [miss]   no match for ${targetName} (${pattern})`);
      }
    }
  } catch (err) {
    console.warn(`  [warn] Kenney ${name} failed: ${err.message}`);
  }
}

async function main() {
  await fetchPolyHavenAssets();
  await fetchThreeJsHeroModels();

  // Stage 1/2/3 Nature & Snow props
  await fetchKenneyKit('nature-kit', 'https://kenney.nl/assets/nature-kit', {
    'tree_pine.glb': /^tree_pine.*default.*\.glb$|^tree_pine.*\.glb$/,
    'tree_snow.glb': /^tree_pine.*tall.*a\.glb$|^tree_pine.*round.*\.glb$/,
    'tree_oak.glb': /^tree_oak\.glb$|^tree_default\.glb$/,
    'tree_autumn.glb': /^tree_plateau.*\.glb$|^tree_fat\.glb$/,
    'rock_large.glb': /^rock_largea\.glb$|^rock_tall.*\.glb$/,
    'cliff_block.glb': /^cliff_block_rock\.glb$|^cliff_half.*\.glb$/,
    'cliff_large.glb': /^cliff_large.*rock\.glb$|^rock_largec\.glb$|^rock_largeb\.glb$/,
    'bush.glb': /^plant_bushlarge\.glb$|^plant_bush\.glb$/,
    'bridge.glb': /^bridge_wood\.glb$|^bridge.*\.glb$/,
    'tent_camp.glb': /^tent_detailedopen\.glb$|^tent.*\.glb$/,
  });

  // Stage 4 Neon Urban Night skyscrapers & real streetlights!
  await fetchKenneyKit('city-kit-commercial', 'https://kenney.nl/assets/city-kit-commercial', {
    'building_a.glb': /^building-skyscraper-a\.glb$|^building-a\.glb$/,
    'building_b.glb': /^building-skyscraper-b\.glb$|^building-b\.glb$/,
    'building_c.glb': /^building-skyscraper-c\.glb$|^building-c\.glb$/,
    'building_d.glb': /^building-skyscraper-d\.glb$|^building-d\.glb$/,
  });

  await fetchKenneyKit('city-kit-roads', 'https://kenney.nl/assets/city-kit-roads', {
    'streetlight.glb': /^light-curved\.glb$|^light-square\.glb$|^light.*\.glb$/,
    'sign_arrow.glb': /^sign-highway.*\.glb$|^sign.*\.glb$/,
  });

  // Racing props & rival cars
  await fetchKenneyKit('car-kit', 'https://kenney.nl/assets/car-kit', {
    'racer_player.glb': /^race\.glb$|^race-future\.glb$/,
    'racer_rival1.glb': /^race-future\.glb$|^sedan-sports\.glb$/,
    'racer_rival2.glb': /^sedan-sports\.glb$|^hatchback-sports\.glb$/,
    'racer_boss.glb': /^police\.glb$|^race-future\.glb$/,
  });

  await fetchKenneyKit('racing-kit', 'https://kenney.nl/assets/racing-kit', {
    'arch_start.glb': /^overheadlights\.glb$|^overhang.*\.glb$|^arch.*\.glb$/,
    'barrier_red.glb': /^barrierred\.glb$|^barrier.*red.*\.glb$/,
    'grandstand.glb': /^grandstand.*\.glb$|^tent.*\.glb$/,
    'flag_checkered.glb': /^flagcheckered\.glb$|^flag.*\.glb$/,
    'pit_tent.glb': /^tentroof\.glb$|^tent.*\.glb$|^pit.*\.glb$/,
  });

  fs.rmSync(TMP_DIR, { recursive: true, force: true });
  console.log('\nAll real 4-stage assets ready in src/web/assets/!');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
