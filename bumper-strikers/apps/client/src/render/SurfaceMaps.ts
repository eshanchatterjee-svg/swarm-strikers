import * as THREE from 'three';
import { RGBELoader } from 'three/examples/jsm/loaders/RGBELoader.js';
import type { BiomeId } from '@bumper/shared';

/**
 * Procedural PBR surface maps and HDR stadium PMREM environment builder.
 * Generates high-craft normal, roughness, AO, albedo-tint, and HDR reflection maps on canvas
 * at startup so the game ships with zero required external texture files.
 *
 * To swap in authored textures, HDRIs, or portraits, set a path in ASSET_HOOKS (relative to /public).
 * The procedural fallback is used immediately and hot-swapped once the file loads; on failure it stays.
 *
 * Data maps (normal / roughness / ao) are linear (NoColorSpace); colour maps (albedo / cookie) are sRGB.
 */
export const ASSET_HOOKS: Record<string, string | null> = {
  'felt.normal': null,       // e.g. '/assets/tex/felt_n.jpg'
  'felt.roughness': null,
  'foam.normal': null,       // quilted foam bumpers
  'wood.normal': null,       // cedar planks & clubhouse siding
  'wood.roughness': null,
  'wood.albedo': null,
  'concrete.normal': null,   // bleacher/stadium concrete
  'concrete.roughness': null,
  'concrete.ao': null,
  'cork.normal': null,       // canyon mat
  'ice.normal': null,        // peak glacier ice
  'plastic.normal': null,    // subtle moulding ripple on satin plastic
  'fabric.normal': null,     // hero jersey knit
  'metal.normal': null,      // brushed aluminum/steel
  'metal.roughness': null,
  'leather.roughness': null, // pebbled vinyl/leather cushions
  'bark.normal': null,       // tree/palm bark
  'cookie.blinds': null,     // window-blind light cookie for the key SpotLight
  'env.meadow': null,        // e.g. '/assets/env/meadow_sunlit.hdr' (2k equirect)
  'env.peak': null,          // e.g. '/assets/env/peak_alpine.hdr'
  'env.canyon': null,        // e.g. '/assets/env/canyon_sunset.hdr'
  'portrait.blaze': null,    // e.g. '/assets/ui/portrait-blaze.png'
  'portrait.bouldo': null,
  'portrait.zappy': null,
  'portrait.finley': null,
};

const cache = new Map<string, THREE.Texture>();
const loader = new THREE.TextureLoader();
const rgbeLoader = new RGBELoader();

type HeightFn = (u: number, v: number) => number;

function keep<T extends THREE.Texture>(t: T): T {
  // Shared, cached textures survive stadium rebuilds (see DioramaRenderer.disposeTree).
  t.userData.keep = true;
  return t;
}

function applyHook(key: string, tex: THREE.Texture, srgb: boolean): void {
  const url = ASSET_HOOKS[key];
  if (!url) return;
  loader.load(
    url,
    (img) => {
      tex.image = img.image;
      tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      tex.needsUpdate = true;
      img.dispose();
    },
    undefined,
    () => console.warn(`[SurfaceMaps] hook "${key}" failed to load ${url}; keeping procedural map`),
  );
}

// Periodic tileable value noise so every procedural map repeats seamlessly across seams.
function hash(x: number, y: number): number {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return s - Math.floor(s);
}
function tileNoise(u: number, v: number, period: number): number {
  const x = u * period;
  const y = v * period;
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const sx = xf * xf * (3 - 2 * xf);
  const sy = yf * yf * (3 - 2 * yf);
  const w = (i: number) => ((i % period) + period) % period;
  const a = hash(w(xi), w(yi));
  const b = hash(w(xi + 1), w(yi));
  const c = hash(w(xi), w(yi + 1));
  const d = hash(w(xi + 1), w(yi + 1));
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}
function tileNoiseAniso(u: number, v: number, px: number, py: number): number {
  const x = u * px;
  const y = v * py;
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const sx = xf * xf * (3 - 2 * xf);
  const sy = yf * yf * (3 - 2 * yf);
  const wx = (i: number) => ((i % px) + px) % px;
  const wy = (i: number) => ((i % py) + py) % py;
  const a = hash(wx(xi), wy(yi));
  const b = hash(wx(xi + 1), wy(yi));
  const c = hash(wx(xi), wy(yi + 1));
  const d = hash(wx(xi + 1), wy(yi + 1));
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}
function fbm(u: number, v: number, base: number, octaves = 4): number {
  let sum = 0;
  let amp = 0.5;
  let p = base;
  for (let i = 0; i < octaves; i++) {
    sum += tileNoise(u, v, p) * amp;
    amp *= 0.5;
    p *= 2;
  }
  return sum;
}
function fbmAniso(u: number, v: number, px: number, py: number, octaves = 3): number {
  let sum = 0;
  let amp = 0.5;
  let cx = px;
  let cy = py;
  for (let i = 0; i < octaves; i++) {
    sum += tileNoiseAniso(u, v, cx, cy) * amp;
    amp *= 0.5;
    cx *= 2;
    cy *= 2;
  }
  return sum;
}

/** Tileable cellular Worley distance (0 at cell center, ~1 at cell ridge) for leather grain / stone pitting. */
function tileWorley(u: number, v: number, cells: number): number {
  const x = u * cells;
  const y = v * cells;
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const w = (i: number) => ((i % cells) + cells) % cells;
  let best = 4.0;
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const cx = w(xi + dx);
      const cy = w(yi + dy);
      const rx = xi + dx + hash(cx * 1.13 + 7.1, cy * 2.31 + 3.7);
      const ry = yi + dy + hash(cx * 2.71 + 11.3, cy * 1.49 + 5.9);
      const d2 = (rx - x) * (rx - x) + (ry - y) * (ry - y);
      if (d2 < best) best = d2;
    }
  }
  return Math.min(1, Math.sqrt(best));
}

function sampleHeights(size: number, h: HeightFn): Float32Array {
  const H = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) H[y * size + x] = h(x / size, y / size);
  }
  return H;
}

function canvasTex(size: number, fill: (img: ImageData) => void, srgb: boolean, repeat: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d')!;
  const img = g.createImageData(size, size);
  fill(img);
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat, repeat);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = 4;
  return t;
}

/** Height field -> tangent-space normal map (Sobel, wraps seamlessly at edges). */
function normalFromHeight(key: string, size: number, h: HeightFn, strength: number, repeat: number): THREE.Texture {
  const hit = cache.get(key);
  if (hit) return hit;
  const H = sampleHeights(size, h);
  const at = (x: number, y: number) => H[((y + size) % size) * size + ((x + size) % size)];
  const t = canvasTex(
    size,
    (img) => {
      for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
          const dx =
            at(x + 1, y - 1) + 2 * at(x + 1, y) + at(x + 1, y + 1) -
            (at(x - 1, y - 1) + 2 * at(x - 1, y) + at(x - 1, y + 1));
          const dy =
            at(x - 1, y + 1) + 2 * at(x, y + 1) + at(x + 1, y + 1) -
            (at(x - 1, y - 1) + 2 * at(x, y - 1) + at(x + 1, y - 1));
          let nx = -dx * strength;
          let ny = dy * strength;
          let nz = 1;
          const l = Math.hypot(nx, ny, nz);
          nx /= l;
          ny /= l;
          nz /= l;
          const i = (y * size + x) * 4;
          img.data[i] = (nx * 0.5 + 0.5) * 255;
          img.data[i + 1] = (ny * 0.5 + 0.5) * 255;
          img.data[i + 2] = (nz * 0.5 + 0.5) * 255;
          img.data[i + 3] = 255;
        }
      }
    },
    false,
    repeat,
  );
  keep(t);
  applyHook(key, t, false);
  cache.set(key, t);
  return t;
}

/** Scalar field (0..1) -> greyscale linear data map. */
function scalarMap(key: string, size: number, f: HeightFn, repeat: number): THREE.Texture {
  const hit = cache.get(key);
  if (hit) return hit;
  const t = canvasTex(
    size,
    (img) => {
      for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
          const v = Math.max(0, Math.min(1, f(x / size, y / size))) * 255;
          const i = (y * size + x) * 4;
          img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
          img.data[i + 3] = 255;
        }
      }
    },
    false,
    repeat,
  );
  keep(t);
  applyHook(key, t, false);
  cache.set(key, t);
  return t;
}

// ---------------------------------------------------------------------------
// Surfaces — High-Craft PBR Texture Sets
// ---------------------------------------------------------------------------

/** Lush manicured turf / felt grass-blade normal: fine directional blades + organic lawn micro-tufts. */
export const feltNormal = () =>
  normalFromHeight(
    'felt.normal',
    256,
    (u, v) => {
      const tuft = fbm(u, v, 14, 3) * 0.34;
      const bladesA = fbmAniso(u, v, 48, 16, 3) * 0.44;
      const bladesB = fbmAniso(u + 0.37, v + 0.19, 24, 56, 2) * 0.22;
      const microCrisp = tileNoise(u, v, 96) * 0.12;
      return tuft + bladesA + bladesB + microCrisp;
    },
    3.0,
    1,
  );

export const feltRoughness = () =>
  scalarMap(
    'felt.roughness',
    256,
    (u, v) => 0.74 + fbm(u, v, 10, 3) * 0.16 + fbmAniso(u, v, 32, 16, 2) * 0.08,
    1,
  );

/** Quilted foam padding: soft rounded vinyl pillows between stitch seams with micro-pebble leather grain. */
export const foamNormal = () =>
  normalFromHeight(
    'foam.normal',
    256,
    (u, v) => {
      const pu = Math.sin(u * Math.PI * 4);
      const pv = Math.sin(v * Math.PI * 2);
      const pillow = Math.pow(Math.abs(pu * pv), 0.36);
      const pebble = (1 - tileWorley(u, v, 28)) * 0.07 + fbm(u, v, 24, 3) * 0.06;
      return pillow * 0.87 + pebble;
    },
    3.2,
    1,
  );

/** Plush stadium vinyl/leather bumper cushion: soft crown swell, micro-pebbled leather cells & fine grain. */
export const vinylCushionNormal = () =>
  normalFromHeight(
    'vinyl.cushion.normal',
    256,
    (u, v) => {
      const rib = Math.pow(Math.abs(Math.sin(u * Math.PI * 2)), 0.32);
      const crown = Math.pow(Math.sin(Math.min(0.999, Math.max(0.001, v)) * Math.PI), 0.38);
      const pebbleCells = 1.0 - Math.pow(tileWorley(u, v, 30), 1.4);
      const fineGrain = fbm(u, v, 40, 3) * 0.06;
      // Subtle top/bottom piping welt crease
      const seamBand = Math.min(v, 1 - v);
      const welt = seamBand < 0.05 ? -Math.sin((seamBand / 0.05) * Math.PI) * 0.14 : 0;
      return rib * crown * 0.72 + pebbleCells * 0.16 + fineGrain + welt;
    },
    2.85,
    1,
  );

/** Micro-pebbled satin leather/vinyl roughness so specular highlights roll smoothly over every pillow cushion. */
export const leatherRoughness = () =>
  scalarMap(
    'leather.roughness',
    256,
    (u, v) => {
      const cell = tileWorley(u, v, 30);
      // Cell domes are sleeker (lower roughness ~0.27); micro-pores between pebbles are matte (~0.48)
      const poreRough = Math.pow(cell, 1.35) * 0.21;
      const macroWear = fbm(u, v, 6, 3) * 0.09;
      const crease = Math.min(v, 1 - v) < 0.055 ? 0.14 : 0;
      return 0.26 + poreRough + macroWear + crease;
    },
    1,
  );

/** Directional brushed aluminum / machined steel normal for goal frames, trusses, railings & bezels. */
export const brushedMetalNormal = () =>
  normalFromHeight(
    'metal.normal',
    256,
    (u, v) => {
      const brushFine = fbmAniso(u, v, 8, 96, 3) * 0.56;
      const brushHair = tileNoiseAniso(u, v, 4, 128) * 0.24;
      const millWave = Math.sin(v * Math.PI * 10 + fbm(u, v, 4, 2) * 0.8) * 0.06;
      const microPore = fbm(u, v, 32, 2) * 0.08;
      return brushFine + brushHair + millWave + microPore;
    },
    1.35,
    1,
  );

/** Directional brushed metal roughness map (0.17..0.39) creating authentic anisotropic highlight streaks. */
export const brushedMetalRoughness = () =>
  scalarMap(
    'metal.roughness',
    256,
    (u, v) => {
      const streak = fbmAniso(u, v, 6, 80, 3);
      const hair = tileNoiseAniso(u + 0.13, v, 4, 128);
      const patina = fbm(u, v, 8, 2) * 0.06;
      return 0.17 + streak * 0.15 + hair * 0.06 + patina;
    },
    1,
  );

/** Taut woven stadium canopy canvas: curved tension panel ribs + fine cross-hatched canvas weave. */
export const canopyFabricNormal = () =>
  normalFromHeight(
    'canopy.fabric.normal',
    256,
    (u, v) => {
      const panel = Math.pow(Math.abs(Math.sin(u * Math.PI * 6)), 0.42);
      const sag = Math.sin(v * Math.PI) * 0.22;
      const warpWeave = Math.sin(u * Math.PI * 120) * 0.028 + Math.sin(v * Math.PI * 120) * 0.028;
      const clothSlub = fbm(u, v, 24, 2) * 0.05;
      return panel * 0.58 + sag + warpWeave + clothSlub;
    },
    2.2,
    1,
  );

/** Sculpted organic foliage cluster normal: layered leaf-tuft dimples catching warm dappled sunlight. */
export const foliageNormal = () =>
  normalFromHeight(
    'foliage.normal',
    256,
    (u, v) => {
      const leafCells = 1.0 - Math.pow(tileWorley(u, v, 14), 1.25);
      const clusters = fbm(u, v, 10, 3) * 0.42;
      const microLeaves = fbm(u + 0.31, v + 0.17, 32, 3) * 0.28;
      return leafCells * 0.46 + clusters + microLeaves;
    },
    3.1,
    1,
  );

/** Organic waxy foliage roughness: sun-catching upper leaf sheen with velvety matte leaf hollows. */
export const foliageRoughness = () =>
  scalarMap(
    'foliage.roughness',
    128,
    (u, v) => 0.48 + tileWorley(u, v, 14) * 0.2 + fbm(u, v, 12, 2) * 0.12,
    1,
  );

/** Gnarled vertical bark ridges & horizontal fissures for meadow tree & palm trunks. */
export const barkNormal = () =>
  normalFromHeight(
    'bark.normal',
    256,
    (u, v) => {
      const warp = fbm(u, v, 6, 3) * 0.22;
      const ridge = Math.pow(Math.sin((u * 14 + warp * 5) * Math.PI * 2) * 0.5 + 0.5, 0.72);
      const plates = fbmAniso(u, v, 24, 8, 3) * 0.38;
      const ringGroove = Math.sin(v * Math.PI * 24) * 0.06;
      return ridge * 0.54 + plates + ringGroove;
    },
    3.2,
    1,
  );

/** Wind-swept coastal beach sand ripples for Canyon biome: asymmetric windward crests + quartz grit. */
export const sandRippleNormal = () =>
  normalFromHeight(
    'sand.ripple.normal',
    256,
    (u, v) => {
      const warp = fbm(u, v, 6, 3) * 0.38;
      const phase = (u * 11 + v * 2.5 + warp * 2.8) * Math.PI * 2;
      // Asymmetric saw-softened dune ripple crest
      const wave = Math.sin(phase) * 0.5 + Math.sin(phase * 2 - 0.6) * 0.16 + 0.5;
      const grit = fbm(u, v, 44, 3) * 0.2 + tileNoise(u, v, 96) * 0.08;
      return Math.pow(Math.max(0, wave), 1.35) * 0.76 + grit;
    },
    2.9,
    1,
  );

/** Dry honey-sand roughness with fine sparkling quartz micro-grains. */
export const sandRoughness = () =>
  scalarMap(
    'sand.roughness',
    256,
    (u, v) => {
      const base = 0.79 + fbm(u, v, 14, 3) * 0.14;
      const glint = tileNoise(u, v, 96) > 0.94 ? -0.38 : 0;
      return Math.max(0.32, Math.min(0.96, base + glint));
    },
    1,
  );

/** Soft sculpted alpine snowdrift surface with subtle wind-packed frost crust for Peak biome. */
export const snowNormal = () =>
  normalFromHeight(
    'snow.normal',
    256,
    (u, v) => fbm(u, v, 7, 3) * 0.64 + fbmAniso(u, v, 16, 8, 2) * 0.22 + tileNoise(u, v, 64) * 0.12,
    2.05,
    1,
  );

/** Bevelled cedar wood planks: crisp V-bevel plank seams, staggered joints, and rich straight/cathedral grain. */
export const woodNormal = () =>
  normalFromHeight(
    'wood.normal',
    256,
    (u, v) => {
      const planks = 6;
      const plankIdx = Math.floor(v * planks);
      const pv = (v * planks) % 1;
      const seam = Math.min(pv, 1 - pv);
      const bevel = Math.min(1, seam * 13);
      // Staggered vertical plank butt-joint
      const jointU = (u + plankIdx * 0.37) % 1;
      const buttSeam = Math.min(jointU, 1 - jointU);
      const buttBevel = Math.min(1, buttSeam * 36);
      const grainWarp = fbm(u + plankIdx * 0.19, v, 4, 3) * 0.55;
      const cathedral = Math.sin((v * 30 + grainWarp * 2.2) * Math.PI * 2) * 0.085;
      const fibres = fbmAniso(u + plankIdx * 0.23, v, 6, 48, 2) * 0.11;
      return bevel * buttBevel * 0.76 + cathedral + fibres;
    },
    2.15,
    1,
  );

/** Matching bevelled cedar roughness: matte dark plank grooves, satin-oiled wood grain faces. */
export const woodRoughness = () =>
  scalarMap(
    'wood.roughness',
    256,
    (u, v) => {
      const planks = 6;
      const plankIdx = Math.floor(v * planks);
      const pv = (v * planks) % 1;
      const seam = Math.min(pv, 1 - pv) < 0.065 ? 0.28 : 0;
      const jointU = (u + plankIdx * 0.37) % 1;
      const butt = Math.min(jointU, 1 - jointU) < 0.02 ? 0.22 : 0;
      const grainVar = fbmAniso(u + plankIdx * 0.23, v, 6, 42, 2) * 0.16;
      const plankVar = hash(plankIdx, 4.7) * 0.08;
      return 0.42 + seam + butt + grainVar + plankVar;
    },
    1,
  );

/** Subtle sRGB cedar plank albedo-tint variation map (multiplies cleanly with material color). */
export function woodAlbedoTint(): THREE.Texture {
  const key = 'wood.albedo';
  const hit = cache.get(key);
  if (hit) return hit;
  const size = 256;
  const t = canvasTex(
    size,
    (img) => {
      const planks = 6;
      for (let y = 0; y < size; y++) {
        const v = y / size;
        const plankIdx = Math.floor(v * planks);
        const pv = (v * planks) % 1;
        const seamDist = Math.min(pv, 1 - pv);
        const grooveAo = seamDist < 0.06 ? 0.56 + (seamDist / 0.06) * 0.44 : 1.0;
        const plankTone = 0.91 + hash(plankIdx, 9.3) * 0.14;
        for (let x = 0; x < size; x++) {
          const u = x / size;
          const jointU = (u + plankIdx * 0.37) % 1;
          const buttDist = Math.min(jointU, 1 - jointU);
          const buttAo = buttDist < 0.022 ? 0.65 + (buttDist / 0.022) * 0.35 : 1.0;
          const grain = fbmAniso(u + plankIdx * 0.23, v, 6, 40, 2);
          const streak = 0.9 + grain * 0.16;
          const shade = Math.min(1, plankTone * grooveAo * buttAo * streak);
          const warm = 0.98 + grain * 0.04;
          const i = (y * size + x) * 4;
          img.data[i] = Math.min(255, shade * warm * 255);
          img.data[i + 1] = Math.min(255, shade * 249);
          img.data[i + 2] = Math.min(255, shade * 238);
          img.data[i + 3] = 255;
        }
      }
    },
    true,
    1,
  );
  keep(t);
  applyHook(key, t, true);
  cache.set(key, t);
  return t;
}

/** Architectural cast concrete: aggregate micro-relief, air-pocket pitting & subtle formwork panel joints. */
export const concreteNormal = () =>
  normalFromHeight(
    'concrete.normal',
    256,
    (u, v) => {
      const aggregate = fbm(u, v, 14, 4) * 0.58;
      const microGrit = tileNoise(u, v, 72) * 0.18;
      const pits = tileWorley(u, v, 18) < 0.22 ? -0.18 : 0;
      // Subtle architectural concrete formwork panel joint
      const formV = Math.min((v * 2) % 1, 1 - ((v * 2) % 1));
      const formJoint = formV < 0.025 ? -0.22 : 0;
      return aggregate + microGrit + pits + formJoint;
    },
    2.45,
    1,
  );

export const concreteRoughness = () =>
  scalarMap(
    'concrete.roughness',
    256,
    (u, v) => {
      const formV = Math.min((v * 2) % 1, 1 - ((v * 2) % 1));
      const seam = formV < 0.028 ? 0.16 : 0;
      return 0.62 + fbm(u, v, 10, 3) * 0.24 + seam;
    },
    1,
  );

/**
 * Tiered cast-concrete baked Ambient Occlusion map (UV channel 0) for stadium bleachers,
 * risers, retaining walls & kerbs so undersides and step intersections stay deeply grounded.
 */
export function concreteAo(): THREE.Texture {
  const key = 'concrete.ao';
  const hit = cache.get(key);
  if (hit) return hit;
  const t = scalarMap(
    key,
    256,
    (u, v) => {
      // Bottom-crevice contact darkening (v = 0 at base of risers/walls) + slight upper lip overhang shadow
      const bottomContact = 0.52 + 0.48 * Math.min(1, Math.pow(v / 0.34, 0.72));
      const topShadow = v > 0.88 ? 1.0 - ((v - 0.88) / 0.12) * 0.16 : 1.0;
      const formV = Math.min((v * 2) % 1, 1 - ((v * 2) % 1));
      const formCrease = formV < 0.025 ? 0.74 : 1.0;
      const edgeU = Math.min(u, 1 - u);
      const sideCrease = edgeU < 0.06 ? 0.82 + (edgeU / 0.06) * 0.18 : 1.0;
      const poreAo = 0.9 + fbm(u, v, 16, 3) * 0.1;
      return Math.max(0.38, Math.min(1, bottomContact * topShadow * formCrease * sideCrease * poreAo));
    },
    1,
  );
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.ClampToEdgeWrapping;
  t.channel = 0;
  return t;
}

/** Canyon mat: tactile pitted sandstone / cork grain. */
export const corkNormal = () =>
  normalFromHeight('cork.normal', 256, (u, v) => Math.pow(fbm(u, v, 24, 4), 1.5), 3.4, 1);

/** Peak glacier ice: smooth crystalline specular sheen broken by hairline frost cracks & skate-blade arcs. */
export const iceNormal = () =>
  normalFromHeight(
    'ice.normal',
    256,
    (u, v) => {
      const crystalFacet = fbm(u, v, 6, 3) * 0.24;
      const resurfWave = Math.sin((u * 6 + fbm(u, v, 4, 2) * 0.3) * Math.PI * 2) * 0.04;
      const skateArcA = Math.sin((u * 19 + v * 11 + fbm(u, v, 6, 2) * 0.65) * Math.PI * 4) * 0.032;
      const skateArcB = Math.sin((u * 13 - v * 17 + fbm(u + 0.4, v, 8, 2) * 0.5) * Math.PI * 4) * 0.025;
      // Subtle fractured frost veins along cellular boundaries
      const cell = tileWorley(u, v, 5);
      const crack = cell > 0.82 ? -(cell - 0.82) * 0.55 : 0;
      return crystalFacet + resurfWave + skateArcA + skateArcB + crack;
    },
    1.85,
    1,
  );

/** Smooth injection-moulded satin plastic: subtle micro-ripple catching crisp studio speculars. */
export const plasticNormal = () =>
  normalFromHeight('plastic.normal', 128, (u, v) => fbm(u, v, 4, 2) * 0.34, 0.48, 1);

/** Jersey fabric knit for heroes. */
export const fabricNormal = () =>
  normalFromHeight(
    'fabric.normal',
    128,
    (u, v) => Math.abs(Math.sin(u * Math.PI * 24 + Math.sin(v * Math.PI * 48) * 0.6)) * 0.6 + fbm(u, v, 16, 2) * 0.2,
    1.35,
    4,
  );

/**
 * Pitch-aligned roughness map matching the 18 mowed stripes so alternating bands
 * catch sunlit grazing sheen differently, plus biome-specific wear/gloss variation:
 * - meadow: velvety manicured stadium turf with distinct anisotropic mowed-stripe contrast & matte goalmouths
 * - peak: mirror-gloss glacier ice (0.07..0.20) with frosted scuffed goal creases for real sky/floodlight reflections
 * - canyon: dry tactile wind-rippled coastal sand (0.76..0.94)
 */
export function pitchRoughnessMap(biome: BiomeId): THREE.Texture {
  const key = `pitch.roughness.${biome}`;
  const hit = cache.get(key);
  if (hit) return hit;

  const w = 512;
  const h = 300;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d')!;

  const stripes = 18;
  const sw = w / stripes;
  for (let i = 0; i < stripes; i++) {
    let rVal = 0.84;
    if (biome === 'meadow') rVal = i % 2 === 0 ? 0.64 : 0.90;
    else if (biome === 'peak') rVal = i % 2 === 0 ? 0.08 : 0.19;
    else rVal = i % 2 === 0 ? 0.77 : 0.92;
    const ch = Math.round(rVal * 255);
    g.fillStyle = `rgb(${ch},${ch},${ch})`;
    g.fillRect(i * sw, 0, sw + 1, h);
  }

  // Natural macro turf/ice moisture & grooming patches
  for (let i = 0; i < 160; i++) {
    const px = hash(i * 1.7, 3.1) * w;
    const py = hash(i * 2.3, 7.9) * h;
    const rad = 18 + hash(i * 4.1, 1.3) * 46;
    const gr = g.createRadialGradient(px, py, 2, px, py, rad);
    const bright = i % 2 === 0;
    const alpha = biome === 'peak' ? 0.22 : 0.09;
    gr.addColorStop(0, bright ? `rgba(255,255,255,${alpha})` : `rgba(0,0,0,${alpha})`);
    gr.addColorStop(1, 'rgba(128,128,128,0)');
    g.fillStyle = gr;
    g.fillRect(px - rad, py - rad, rad * 2, rad * 2);
  }

  // Worn rougher goalmouth creases on meadow & skate-scratched frosty creases on peak
  if (biome === 'meadow' || biome === 'peak') {
    const scuff = (cx: number, cy: number, rx: number, ry: number) => {
      const gr = g.createRadialGradient(cx, cy, 4, cx, cy, rx);
      gr.addColorStop(0, biome === 'peak' ? 'rgba(170,170,170,0.68)' : 'rgba(250,250,250,0.62)');
      gr.addColorStop(1, 'rgba(250,250,250,0)');
      g.save();
      g.translate(cx, cy);
      g.scale(1, ry / rx);
      g.fillStyle = gr;
      g.beginPath();
      g.arc(0, 0, rx, 0, Math.PI * 2);
      g.fill();
      g.restore();
    };
    scuff(28, h / 2, 34, 54);
    scuff(w - 28, h / 2, 34, 54);
  }

  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.NoColorSpace;
  t.anisotropy = 4;
  keep(t);
  cache.set(key, t);
  return t;
}

/**
 * Window-blind light cookie for the key SpotLight. Warm sunlit slats with soft
 * penumbras and a subtle window mullion; never goes dark (floor ~72%) so the
 * pitch stays bright, readable, and inviting.
 */
export function blindsCookie(): THREE.Texture {
  const key = 'cookie.blinds';
  const hit = cache.get(key);
  if (hit) return hit;
  const size = 512;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d')!;

  const rg = g.createRadialGradient(size / 2, size / 2, size * 0.2, size / 2, size / 2, size * 0.5);
  rg.addColorStop(0, '#fffaf0');
  rg.addColorStop(0.78, '#fff2db');
  rg.addColorStop(0.93, '#cbbca0');
  rg.addColorStop(1, '#000000');
  g.fillStyle = rg;
  g.fillRect(0, 0, size, size);

  g.save();
  g.globalCompositeOperation = 'multiply';
  g.translate(size / 2, size / 2);
  g.rotate(-0.34);
  g.translate(-size / 2, -size / 2);
  const slats = 7;
  for (let i = -2; i < slats + 2; i++) {
    const y = (i + 0.5) * (size / slats);
    const lg = g.createLinearGradient(0, y - 18, 0, y + 18);
    lg.addColorStop(0, '#ffffff');
    lg.addColorStop(0.5, '#a8a299');
    lg.addColorStop(1, '#ffffff');
    g.fillStyle = lg;
    g.fillRect(-120, y - 18, size + 240, 36);
  }
  const sashX = size * 0.36;
  const mg = g.createLinearGradient(sashX - 20, 0, sashX + 20, 0);
  mg.addColorStop(0, '#ffffff');
  mg.addColorStop(0.5, '#afa89c');
  mg.addColorStop(1, '#ffffff');
  g.fillStyle = mg;
  g.fillRect(sashX - 20, -120, 40, size + 240);
  g.restore();

  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  keep(t);
  applyHook(key, t, true);
  cache.set(key, t);
  return t;
}

/**
 * Pitch baked contact AO: deep, physically grounded contact darkening along all 4
 * padded perimeter bumper walls, curved arena corners, and goalmouth edges.
 */
export function pitchAo(widthUnits: number, depthUnits: number): THREE.CanvasTexture {
  const w = 512;
  const h = Math.round((512 * depthUnits) / widthUnits);
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d')!;
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, w, h);

  const edge = (x0: number, y0: number, x1: number, y1: number, len: number, alpha: number) => {
    const lg = g.createLinearGradient(x0, y0, x1, y1);
    lg.addColorStop(0, `rgba(0,0,0,${alpha})`);
    lg.addColorStop(0.38, `rgba(0,0,0,${alpha * 0.42})`);
    lg.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = lg;
    if (x0 === x1) g.fillRect(0, Math.min(y0, y1), w, len);
    else g.fillRect(Math.min(x0, x1), 0, len, h);
  };

  // Rich two-stage contact AO under north tall cushions, curved corners, and flanking bumpers
  edge(0, 0, 0, Math.round(h * 0.125), Math.round(h * 0.125), 0.62);
  edge(0, h, 0, h - Math.round(h * 0.095), Math.round(h * 0.095), 0.46);
  edge(0, 0, Math.round(w * 0.075), 0, Math.round(w * 0.075), 0.48);
  edge(w, 0, w - Math.round(w * 0.075), 0, Math.round(w * 0.075), 0.48);

  // Tight crisp crevice shadow right at the concrete kerb / cushion base
  edge(0, 0, 0, Math.round(h * 0.032), Math.round(h * 0.032), 0.42);
  edge(0, h, 0, h - Math.round(h * 0.028), Math.round(h * 0.028), 0.34);

  // Soft curved corner cushion contact darkening around the 4 rounded arena corners
  const cornerRad = Math.round(w * 0.11);
  for (const [cx, cy] of [
    [0, 0],
    [w, 0],
    [0, h],
    [w, h],
  ]) {
    const cg = g.createRadialGradient(cx, cy, cornerRad * 0.16, cx, cy, cornerRad);
    cg.addColorStop(0, 'rgba(0,0,0,0.58)');
    cg.addColorStop(0.5, 'rgba(0,0,0,0.24)');
    cg.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = cg;
    g.fillRect(cx - cornerRad, cy - cornerRad, cornerRad * 2, cornerRad * 2);
  }

  // Subtle recessed AO pooling around left & right goal post bases
  for (const gx of [18, w - 18]) {
    const gg = g.createRadialGradient(gx, h * 0.5, 8, gx, h * 0.5, Math.round(h * 0.22));
    gg.addColorStop(0, 'rgba(0,0,0,0.22)');
    gg.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gg;
    g.fillRect(gx - 60, h * 0.25, 120, h * 0.5);
  }

  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.NoColorSpace;
  t.channel = 0;
  return t;
}

/** Soft dot-matrix LED emissive mask for physical stadium scoreboard. */
export function scoreboardEmissiveMask(): THREE.Texture {
  const key = 'scoreboard.led';
  const hit = cache.get(key);
  if (hit) return hit;
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const g = c.getContext('2d')!;
  g.fillStyle = '#383838';
  g.fillRect(0, 0, 64, 64);
  g.fillStyle = '#ffffff';
  for (let y = 4; y < 64; y += 8) {
    for (let x = 4; x < 64; x += 8) {
      g.beginPath();
      g.arc(x, y, 2.5, 0, Math.PI * 2);
      g.fill();
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(8, 4);
  t.colorSpace = THREE.NoColorSpace;
  keep(t);
  cache.set(key, t);
  return t;
}

/**
 * Builds a rich HDR-intensity procedural stadium PMREM environment map per biome:
 * - Vibrant zenith-to-horizon sky dome + biome ground bounce
 * - Blazing HDR solar disk (multiplyScalar(7.5)) + warm solar corona
 * - 4 bright overhead stadium floodlight light-banks (multiplyScalar(4.8))
 * - Opposite sky-fill softbox + turf/ice/sand ground bounce reflector
 * Gives brushed aluminum goal frames, anodized gold trims, reflective glass windows,
 * clearcoat leather bumpers, glacier ice, and hero gear authentic PBR studio/stadium reflections.
 *
 * If ASSET_HOOKS['env.' + biome] is populated with an .hdr path, loads it asynchronously and
 * invokes onHdrOverride with the generated PMREM texture.
 */
export function makeProceduralEnvMap(
  renderer: THREE.WebGLRenderer,
  biome: BiomeId,
  onHdrOverride?: (envTex: THREE.Texture) => void,
): THREE.Texture {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  const envScene = new THREE.Scene();
  const disposables: { dispose(): void }[] = [];
  const track = <T extends { dispose(): void }>(x: T): T => {
    disposables.push(x);
    return x;
  };

  const palette =
    biome === 'peak'
      ? {
          top: 0x22569e,
          mid: 0x5a91bd,
          horizon: 0xa4c4d9,
          ground: 0x3d688a,
          sun: 0xfffdf8,
          flood: 0xdff5ff,
          fill: 0x82b2d4,
          bounce: 0x5282a6,
        }
      : biome === 'canyon'
        ? {
            top: 0x2a3875,
            mid: 0xba6a45,
            horizon: 0xc9a36f,
            ground: 0x7a4e26,
            sun: 0xffe39e,
            flood: 0xffdfb0,
            fill: 0xc4915e,
            bounce: 0x8f5f30,
          }
        : {
            top: 0x1d5ea8,
            mid: 0x5c9dc4,
            horizon: 0xc2b89e,
            ground: 0x2a5c1f,
            sun: 0xfff6d8,
            flood: 0xfff3cc,
            fill: 0x92bdd6,
            bounce: 0x3b782a,
          };

  // 1. Sculpted high-contrast procedural sky dome + grounded lower hemisphere (~35% lower diffuse ambient)
  const domeGeo = track(new THREE.SphereGeometry(42, 32, 24));
  const domeMat = track(
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      uniforms: {
        uTop: { value: new THREE.Color(palette.top) },
        uMid: { value: new THREE.Color(palette.mid) },
        uHor: { value: new THREE.Color(palette.horizon) },
        uGnd: { value: new THREE.Color(palette.ground) },
        uSun: { value: new THREE.Color(palette.sun) },
        uSunDir: { value: new THREE.Vector3(0.48, 0.64, 0.44).normalize() },
      },
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uTop;
        uniform vec3 uMid;
        uniform vec3 uHor;
        uniform vec3 uGnd;
        uniform vec3 uSun;
        uniform vec3 uSunDir;
        varying vec3 vDir;
        void main() {
          vec3 d = normalize(vDir);
          float h = d.y;
          vec3 col;
          if (h >= 0.0) {
            col = mix(uHor, uMid, smoothstep(0.0, 0.28, h));
            col = mix(col, uTop, smoothstep(0.24, 0.85, h));
          } else {
            col = mix(uHor, uGnd, pow(clamp(-h, 0.0, 1.0), 0.36));
          }
          float sDot = max(dot(d, uSunDir), 0.0);
          col += uSun * (pow(sDot, 14.0) * 0.24 + pow(sDot, 72.0) * 1.45);
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    }),
  );
  envScene.add(new THREE.Mesh(domeGeo, domeMat));

  // 2. Blazing HDR solar disk (7.5x) + focused glowing corona ring (2.4x) for crisp clearcoat/metal highlights
  const sunDir = new THREE.Vector3(0.48, 0.64, 0.44).normalize();
  const sunDiskGeo = track(new THREE.CircleGeometry(4.2, 24));
  const sunDiskMat = track(
    new THREE.MeshBasicMaterial({
      color: new THREE.Color(palette.sun).multiplyScalar(7.5),
      side: THREE.DoubleSide,
    }),
  );
  const sunDisk = new THREE.Mesh(sunDiskGeo, sunDiskMat);
  sunDisk.position.copy(sunDir).multiplyScalar(32);
  sunDisk.lookAt(0, 0, 0);
  envScene.add(sunDisk);

  const sunCoronaGeo = track(new THREE.RingGeometry(4.0, 8.2, 24));
  const sunCoronaMat = track(
    new THREE.MeshBasicMaterial({
      color: new THREE.Color(palette.sun).multiplyScalar(2.4),
      side: THREE.DoubleSide,
    }),
  );
  const sunCorona = new THREE.Mesh(sunCoronaGeo, sunCoronaMat);
  sunCorona.position.copy(sunDir).multiplyScalar(33.2);
  sunCorona.lookAt(0, 0, 0);
  envScene.add(sunCorona);

  // 3. Four bright overhead stadium floodlight light-banks (5.0x HDR) for crisp metallic specular highlights
  const floodGeo = track(new THREE.PlaneGeometry(7.2, 4.2));
  const floodMat = track(
    new THREE.MeshBasicMaterial({
      color: new THREE.Color(palette.flood).multiplyScalar(5.0),
      side: THREE.DoubleSide,
    }),
  );
  const floodPositions: [number, number, number][] = [
    [-22, 17, -14],
    [22, 17, -14],
    [-24, 15, 11],
    [24, 15, 11],
  ];
  for (const [fx, fy, fz] of floodPositions) {
    const bank = new THREE.Mesh(floodGeo, floodMat);
    bank.position.set(fx, fy, fz);
    bank.lookAt(0, 0, 0);
    envScene.add(bank);
  }

  // 4. Restrained opposite sky-fill softbox (1.15x) so shadow sides stay dimensional, not washed out
  const fillGeo = track(new THREE.PlaneGeometry(24, 10));
  const fillMat = track(
    new THREE.MeshBasicMaterial({
      color: new THREE.Color(palette.fill).multiplyScalar(biome === 'peak' ? 1.12 : 1.15),
      side: THREE.DoubleSide,
    }),
  );
  const fillPanel = new THREE.Mesh(fillGeo, fillMat);
  fillPanel.position.set(-18, 13, -15);
  fillPanel.lookAt(0, 0, 0);
  envScene.add(fillPanel);

  // 5. Grounded lower-hemisphere bounce reflector (0.6x) keeping ambient crevices deep
  const bounceGeo = track(new THREE.CircleGeometry(24, 24));
  const bounceMat = track(
    new THREE.MeshBasicMaterial({
      color: new THREE.Color(palette.bounce).multiplyScalar(biome === 'peak' ? 0.58 : 0.62),
      side: THREE.DoubleSide,
    }),
  );
  const bounceDisc = new THREE.Mesh(bounceGeo, bounceMat);
  bounceDisc.rotation.x = -Math.PI / 2;
  bounceDisc.position.set(0, -14, 0);
  envScene.add(bounceDisc);

  const rt = pmrem.fromScene(envScene, 0.02);

  // Dispose every temporary scene resource cleanly
  for (const d of disposables) d.dispose();

  // Optional external HDRI asset hook
  const hdrUrl = ASSET_HOOKS[`env.${biome}`];
  if (hdrUrl && onHdrOverride) {
    rgbeLoader.load(
      hdrUrl,
      (hdrTex) => {
        const hdrRt = pmrem.fromEquirectangular(hdrTex);
        hdrTex.dispose();
        pmrem.dispose();
        onHdrOverride(hdrRt.texture);
      },
      undefined,
      () => {
        console.warn(`[SurfaceMaps] env hook "${biome}" failed to load ${hdrUrl}; keeping procedural PMREM`);
        pmrem.dispose();
      },
    );
  } else {
    pmrem.dispose();
  }

  return rt.texture;
}
