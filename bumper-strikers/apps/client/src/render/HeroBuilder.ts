import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { BiomeId, HatId, HeroId, PlayerState } from '@bumper/shared';
import { fabricNormal, plasticNormal } from './SurfaceMaps';

/**
 * Stylized Pixar / Supercell PBR articulated 3D football heroes.
 * Physically-based materials (soft peach-sheen skin, woven athletic jerseys with
 * 512px kits + seam relief, pebble-grain clearcoat leather cleats & gauntlets,
 * plush velvet mascot hoodies, brushed brass, iridescent mirror visors, wet
 * clearcoat corneas over painted radial irises), sculpted high-segment meshes,
 * and zero dark cartoon outline hulls.
 *
 * Local forward axis = +X so bodyPivot.rotation.y = -player.aim matches simulation 1:1.
 * Local right axis = +Z, left = -Z, up = +Y, feet planted cleanly at y = 0.
 */

export type HeroFlashMaterial =
  | THREE.MeshStandardMaterial
  | THREE.MeshPhysicalMaterial
  | THREE.MeshToonMaterial;

export interface CartoonHeroRig {
  group: THREE.Group;
  hipGroup: THREE.Group;
  headGroup: THREE.Group;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  leftLeg: THREE.Group;
  rightLeg: THREE.Group;
  propTail?: THREE.Object3D;
  hammerPivot: THREE.Group;
  blasterProp: THREE.Group;
  bazookaProp: THREE.Group;
  gloveProp: THREE.Group;
  magnetProp: THREE.Group;
  bananaProp: THREE.Group;
  iceCube: THREE.Mesh;
  wingCleatsL: THREE.Mesh;
  wingCleatsR: THREE.Mesh;
  eyesNormal: THREE.Group;
  eyesDizzy: THREE.Group;
  browL: THREE.Mesh;
  browR: THREE.Mesh;
  flashMats: HeroFlashMaterial[];
  stridePhase: number;
}

const SKIN_PALETTE = [0xffd2ab, 0xf2b98a, 0xd89668, 0xa86842, 0xffe0c4, 0xc78254];
const HERO_NUMBERS: Record<HeroId, string> = {
  blaze: '07',
  bouldo: '99',
  zappy: '10',
  finley: '01',
};
const HERO_IRIS_HEX: Record<HeroId, string> = {
  blaze: '#f59e0b', // Warm amber-gold
  bouldo: '#22c55e', // Vibrant emerald
  zappy: '#06b6d4', // Electric cyan-teal
  finley: '#38bdf8', // Bright sky-hazel
};

/**
 * Shared biome rim/atmosphere tint uniforms preserved for renderer compatibility.
 */
export const HERO_RIM_UNIFORMS = {
  uRimColor: { value: new THREE.Color(0xffeaa6) },
  uRimStrength: { value: 0.52 },
  uShadowTint: { value: new THREE.Color(0x283868) },
};

export function setHeroBiomeRim(biome: BiomeId): void {
  if (biome === 'peak') {
    HERO_RIM_UNIFORMS.uRimColor.value.setHex(0xc4eeff);
    HERO_RIM_UNIFORMS.uRimStrength.value = 0.54;
    HERO_RIM_UNIFORMS.uShadowTint.value.setHex(0x1f3a75);
  } else if (biome === 'canyon') {
    HERO_RIM_UNIFORMS.uRimColor.value.setHex(0xffc278);
    HERO_RIM_UNIFORMS.uRimStrength.value = 0.58;
    HERO_RIM_UNIFORMS.uShadowTint.value.setHex(0x3a2860);
  } else {
    HERO_RIM_UNIFORMS.uRimColor.value.setHex(0xffeaa6);
    HERO_RIM_UNIFORMS.uRimStrength.value = 0.52;
    HERO_RIM_UNIFORMS.uShadowTint.value.setHex(0x283868);
  }
}

let sharedGradientMap: THREE.DataTexture | null = null;
const jerseyTexCache = new Map<string, THREE.CanvasTexture>();
const jerseyBumpCache = new Map<string, THREE.CanvasTexture>();
const headSkinTexCache = new Map<number, THREE.CanvasTexture>();
const eyeTexCache = new Map<string, THREE.CanvasTexture>();
const pbrMapCache = new Map<string, THREE.Texture>();
const geoCache = new Map<string, THREE.BufferGeometry>();

/** Caches reusable BufferGeometries marked with userData.keep so disposal passes never free them. */
function cachedGeo<T extends THREE.BufferGeometry>(key: string, factory: () => T): T {
  const hit = geoCache.get(key);
  if (hit) return hit as T;
  const g = factory();
  g.userData.keep = true;
  geoCache.set(key, g);
  return g;
}

/** Merges multiple static same-material sub-geometries into one cached BufferGeometry to cut draw calls. */
function mergeParts(key: string, builder: () => THREE.BufferGeometry[]): THREE.BufferGeometry {
  return cachedGeo(key, () => {
    const raw = builder();
    const norm = raw.map((g) => {
      const out = g.index ? g.toNonIndexed() : g;
      if (!out.getAttribute('normal')) out.computeVertexNormals();
      if (!out.getAttribute('uv')) {
        const count = out.getAttribute('position').count;
        out.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(count * 2), 2));
      }
      return out;
    });
    const merged = mergeGeometries(norm, false);
    if (!merged) throw new Error(`[HeroBuilder] mergeGeometries failed for ${key}`);
    for (let i = 0; i < raw.length; i++) {
      if (norm[i] !== raw[i]) norm[i].dispose();
      raw[i].dispose();
    }
    return merged;
  });
}

export function getToonGradientMap(): THREE.DataTexture {
  if (sharedGradientMap) return sharedGradientMap;
  const data = new Uint8Array([
    114, 114, 114, 255,
    180, 180, 180, 255,
    234, 234, 234, 255,
    255, 255, 255, 255,
  ]);
  const tex = new THREE.DataTexture(data, 4, 1, THREE.RGBAFormat);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  tex.userData.keep = true;
  sharedGradientMap = tex;
  return tex;
}

// =========================================================================
// PROCEDURAL CHARACTER PBR MAPS (CACHED + userData.keep = true)
// =========================================================================

type HeightFn = (u: number, v: number) => number;

function pHash(x: number, y: number): number {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return s - Math.floor(s);
}

function pTileNoise(u: number, v: number, period: number): number {
  const x = u * period;
  const y = v * period;
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const sx = xf * xf * (3 - 2 * xf);
  const sy = yf * yf * (3 - 2 * yf);
  const w = (i: number) => ((i % period) + period) % period;
  const a = pHash(w(xi), w(yi));
  const b = pHash(w(xi + 1), w(yi));
  const c = pHash(w(xi), w(yi + 1));
  const d = pHash(w(xi + 1), w(yi + 1));
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}

function pFbm(u: number, v: number, base: number, octaves = 3): number {
  let sum = 0;
  let amp = 0.5;
  let p = base;
  for (let i = 0; i < octaves; i++) {
    sum += pTileNoise(u, v, p) * amp;
    amp *= 0.5;
    p *= 2;
  }
  return sum;
}

function makeProceduralNormal(
  key: string,
  size: number,
  h: HeightFn,
  strength: number,
  repeatX: number,
  repeatY = repeatX,
): THREE.Texture {
  const hit = pbrMapCache.get(key);
  if (hit) return hit;

  const H = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      H[y * size + x] = h(x / size, y / size);
    }
  }
  const at = (x: number, y: number) => H[((y + size) % size) * size + ((x + size) % size)];

  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d')!;
  const img = g.createImageData(size, size);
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
      const len = Math.hypot(nx, ny, nz);
      nx /= len;
      ny /= len;
      nz /= len;
      const i = (y * size + x) * 4;
      img.data[i] = (nx * 0.5 + 0.5) * 255;
      img.data[i + 1] = (ny * 0.5 + 0.5) * 255;
      img.data[i + 2] = (nz * 0.5 + 0.5) * 255;
      img.data[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.colorSpace = THREE.NoColorSpace;
  tex.anisotropy = 4;
  tex.userData.keep = true;
  pbrMapCache.set(key, tex);
  return tex;
}

function makeProceduralScalar(
  key: string,
  size: number,
  fn: HeightFn,
  repeatX: number,
  repeatY = repeatX,
): THREE.Texture {
  const hit = pbrMapCache.get(key);
  if (hit) return hit;

  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d')!;
  const img = g.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const v = Math.max(0, Math.min(1, fn(x / size, y / size))) * 255;
      const i = (y * size + x) * 4;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
      img.data[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.colorSpace = THREE.NoColorSpace;
  tex.anisotropy = 4;
  tex.userData.keep = true;
  pbrMapCache.set(key, tex);
  return tex;
}

/** Subtle stylized micro-pore skin normal map for soft Pixar/Supercell lighting response. */
function skinNormal(): THREE.Texture {
  return makeProceduralNormal(
    'hero.skin.normal',
    128,
    (u, v) => pFbm(u, v, 24, 3) * 0.65 + pTileNoise(u, v, 64) * 0.35,
    0.75,
    3,
  );
}

/** Directional anisotropic-feel hair strand normal map flowing along V. */
function hairNormal(): THREE.Texture {
  return makeProceduralNormal(
    'hero.hair.normal',
    256,
    (u, v) => {
      const wave = Math.sin(v * Math.PI * 4) * 0.035;
      const strands =
        Math.sin((u + wave) * Math.PI * 44) * 0.45 +
        Math.sin((u * 2.0 - wave) * Math.PI * 44 + 1.3) * 0.25;
      const micro = pTileNoise(u * 4, v, 16) * 0.30;
      return strands * 0.55 + micro;
    },
    1.85,
    2,
    1,
  );
}

/** Hair strand roughness variation (0.34..0.54) for silken stylized highlights. */
function hairRoughness(): THREE.Texture {
  return makeProceduralScalar(
    'hero.hair.roughness',
    128,
    (u, v) => 0.38 + Math.abs(Math.sin(u * Math.PI * 28)) * 0.12 + pTileNoise(u, v, 16) * 0.06,
    2,
    1,
  );
}

/** Pebble-grain athletic leather normal map for cleats & goalkeeper gauntlets. */
function leatherNormal(): THREE.Texture {
  return makeProceduralNormal(
    'hero.leather.normal',
    256,
    (u, v) => {
      const grain = Math.pow(pFbm(u, v, 28, 3), 0.72);
      const pores = Math.sin(u * Math.PI * 40) * Math.sin(v * Math.PI * 40) * 0.08;
      return grain * 0.82 + pores;
    },
    2.1,
    3,
  );
}

/** Supple leather roughness variation (0.28..0.46) with glossy pebble crowns and matte valleys. */
function leatherRoughness(): THREE.Texture {
  return makeProceduralScalar(
    'hero.leather.roughness',
    128,
    (u, v) => 0.42 - pFbm(u, v, 24, 2) * 0.14,
    3,
  );
}

/** Woven athletic jersey knit roughness map (0.72..0.90). */
function fabricRoughness(): THREE.Texture {
  return makeProceduralScalar(
    'hero.fabric.roughness',
    128,
    (u, v) =>
      0.74 +
      Math.abs(Math.sin(u * Math.PI * 24) * Math.sin(v * Math.PI * 24)) * 0.09 +
      pFbm(u, v, 12, 2) * 0.07,
    4,
  );
}

/** Tactile plush velvet / fleece nap normal map for BRAM & RUEDA mascot hoodies. */
function plushNormal(): THREE.Texture {
  return makeProceduralNormal(
    'hero.plush.normal',
    128,
    (u, v) => pFbm(u, v, 28, 3) * 0.75 + pTileNoise(u, v, 56) * 0.25,
    2.2,
    4,
  );
}

/** Plush fleece roughness map (0.80..0.94). */
function plushRoughness(): THREE.Texture {
  return makeProceduralScalar(
    'hero.plush.roughness',
    128,
    (u, v) => 0.81 + pFbm(u, v, 16, 2) * 0.13,
    4,
  );
}

/** Fine directional brushed metal grain for brass goggles, visor frames & headlamp. */
function brushedMetalNormal(): THREE.Texture {
  return makeProceduralNormal(
    'hero.metal.brushed',
    128,
    (u, v) => pTileNoise(u, v * 0.125, 32) * 0.55 + Math.sin(v * Math.PI * 64) * 0.2,
    0.85,
    2,
  );
}

/**
 * Baked soft Pixar facial warmth + cheek blush + warm terracotta AO mapped
 * accurately onto getSculptedHeadGeo() (LatheGeometry: u=0.25 is +X front, y=0 is crown, y=512 is chin).
 */
function getHeadSkinTexture(skinHex: number): THREE.CanvasTexture {
  const hit = headSkinTexCache.get(skinHex);
  if (hit) return hit;

  const S = 512;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const g = c.getContext('2d')!;

  const baseCol = new THREE.Color(skinHex);
  const warmShadow = baseCol.clone().multiply(new THREE.Color(0.84, 0.71, 0.65));
  const cheekBlush = baseCol.clone().lerp(new THREE.Color(0xff6b6b), 0.36);
  const noseWarm = baseCol.clone().lerp(new THREE.Color(0xff8e72), 0.22);
  const foreheadGlow = baseCol.clone().lerp(new THREE.Color(0xfff4e6), 0.14);

  const toCss = (col: THREE.Color, a = 1) =>
    `rgba(${Math.round(col.r * 255)}, ${Math.round(col.g * 255)}, ${Math.round(col.b * 255)}, ${a})`;

  // Base vertical warmth gradient (brighter forehead/crown, soft warm under-chin AO)
  const vGrad = g.createLinearGradient(0, 0, 0, S);
  vGrad.addColorStop(0.0, toCss(foreheadGlow));
  vGrad.addColorStop(0.55, toCss(baseCol));
  vGrad.addColorStop(0.82, toCss(baseCol));
  vGrad.addColorStop(1.0, toCss(warmShadow));
  g.fillStyle = vGrad;
  g.fillRect(0, 0, S, S);

  // Subtle warm brow-to-eye-socket soft AO (u = 0.25 => x = 128; eyes around x = 95 & 161, y = 236)
  for (const ex of [95, 161]) {
    const sock = g.createRadialGradient(ex, 232, 6, ex, 236, 36);
    sock.addColorStop(0, toCss(warmShadow, 0.42));
    sock.addColorStop(0.65, toCss(warmShadow, 0.15));
    sock.addColorStop(1, toCss(warmShadow, 0));
    g.fillStyle = sock;
    g.fillRect(ex - 40, 194, 80, 80);
  }

  // Soft warm rosy Pixar cheek blush (aligned cleanly below eyes at x = 86 & 170, y = 286)
  for (const cx of [86, 170]) {
    const blush = g.createRadialGradient(cx, 286, 4, cx, 286, 38);
    blush.addColorStop(0, toCss(cheekBlush, 0.52));
    blush.addColorStop(0.6, toCss(cheekBlush, 0.22));
    blush.addColorStop(1, toCss(cheekBlush, 0));
    g.fillStyle = blush;
    g.fillRect(cx - 42, 244, 84, 84);
  }

  // Subtle warm peach tint across nose bridge (x = 128, y = 266)
  const noseG = g.createRadialGradient(128, 266, 3, 128, 266, 26);
  noseG.addColorStop(0, toCss(noseWarm, 0.34));
  noseG.addColorStop(1, toCss(noseWarm, 0));
  g.fillStyle = noseG;
  g.fillRect(100, 238, 56, 56);

  // Subtle warm ambient crease below lower lip / chin dimple
  const chinG = g.createRadialGradient(128, 358, 4, 128, 358, 32);
  chinG.addColorStop(0, toCss(warmShadow, 0.32));
  chinG.addColorStop(1, toCss(warmShadow, 0));
  g.fillStyle = chinG;
  g.fillRect(94, 324, 68, 68);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  tex.userData.keep = true;
  headSkinTexCache.set(skinHex, tex);
  return tex;
}

/**
 * Generates a high-craft 512x256 equirectangular eyeball texture (1:1 angular aspect
 * on SphereGeometry centered at +X pole (256, 128)) with porcelain sclera, subtle
 * upper-lid shadow, crisp dark limbal ring, radial iris fibers, deep pupil, and warm bounce!
 */
function getEyeTexture(key: string, irisHex: string, irisRadPx = 46, cartoonMascot = false): THREE.CanvasTexture {
  const cacheKey = `${key}_${irisHex}_${irisRadPx}_${cartoonMascot ? 1 : 0}`;
  const hit = eyeTexCache.get(cacheKey);
  if (hit) return hit;

  const W = 512;
  const H = 256;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d')!;

  // Warm porcelain sclera with subtle cool-blue ambient shading toward upper lid & edges
  const sclGrad = g.createLinearGradient(0, 60, 0, 200);
  sclGrad.addColorStop(0, '#c8d4e6');
  sclGrad.addColorStop(0.26, '#f6f8fc');
  sclGrad.addColorStop(0.75, '#ffffff');
  sclGrad.addColorStop(1, '#e6ecf5');
  g.fillStyle = sclGrad;
  g.fillRect(0, 0, W, H);

  const cx = W / 2;
  const cy = H / 2;
  const baseIris = new THREE.Color(irisHex);
  const darkRim = baseIris.clone().multiplyScalar(0.28);
  const brightInner = baseIris.clone().lerp(new THREE.Color(0xfff4c2), 0.36);

  const css = (col: THREE.Color, a = 1) =>
    `rgba(${Math.round(col.r * 255)}, ${Math.round(col.g * 255)}, ${Math.round(col.b * 255)}, ${a})`;

  // Soft outer corneal shadow ring around iris
  const halo = g.createRadialGradient(cx, cy, irisRadPx * 0.9, cx, cy, irisRadPx * 1.18);
  halo.addColorStop(0, 'rgba(20, 32, 58, 0.25)');
  halo.addColorStop(1, 'rgba(20, 32, 58, 0)');
  g.fillStyle = halo;
  g.beginPath();
  g.arc(cx, cy, irisRadPx * 1.18, 0, Math.PI * 2);
  g.fill();

  // Outer limbal ring + deep rich iris radial gradient
  const irisGrad = g.createRadialGradient(cx, cy + irisRadPx * 0.14, irisRadPx * 0.22, cx, cy, irisRadPx);
  irisGrad.addColorStop(0.0, css(brightInner));
  irisGrad.addColorStop(0.42, css(baseIris));
  irisGrad.addColorStop(0.84, css(baseIris.clone().multiplyScalar(0.68)));
  irisGrad.addColorStop(0.95, css(darkRim));
  irisGrad.addColorStop(1.0, '#0f172a');
  g.fillStyle = irisGrad;
  g.beginPath();
  g.arc(cx, cy, irisRadPx, 0, Math.PI * 2);
  g.fill();

  // Fine radial iris fibers for authentic Pixar / Supercell eye richness
  g.save();
  g.translate(cx, cy);
  const fiberCount = cartoonMascot ? 24 : 44;
  for (let i = 0; i < fiberCount; i++) {
    const a = (i / fiberCount) * Math.PI * 2;
    const len = irisRadPx * (0.64 + (i % 3) * 0.1);
    g.strokeStyle = i % 2 === 0 ? css(brightInner, 0.34) : css(darkRim, 0.28);
    g.lineWidth = cartoonMascot ? 2.2 : 1.5;
    g.beginPath();
    g.moveTo(Math.cos(a) * irisRadPx * 0.35, Math.sin(a) * irisRadPx * 0.35);
    g.lineTo(Math.cos(a) * len, Math.sin(a) * len);
    g.stroke();
  }
  g.restore();

  // Warm sunlit bottom-iris caustic crescent (signature Pixar backlit iris glow!)
  const bounce = g.createRadialGradient(
    cx,
    cy + irisRadPx * 0.44,
    2,
    cx,
    cy + irisRadPx * 0.44,
    irisRadPx * 0.48,
  );
  bounce.addColorStop(0, css(brightInner, 0.65));
  bounce.addColorStop(1, css(brightInner, 0));
  g.fillStyle = bounce;
  g.beginPath();
  g.arc(cx, cy, irisRadPx * 0.9, 0, Math.PI * 2);
  g.fill();

  // Deep jet-black pupil
  const pupilR = irisRadPx * (cartoonMascot ? 0.56 : 0.48);
  g.fillStyle = '#070b14';
  g.beginPath();
  g.arc(cx, cy, pupilR, 0, Math.PI * 2);
  g.fill();

  // Upper eyelid soft cast shadow across top 25% of iris
  const lidShade = g.createLinearGradient(0, cy - irisRadPx, 0, cy - irisRadPx * 0.1);
  lidShade.addColorStop(0, 'rgba(15, 23, 42, 0.42)');
  lidShade.addColorStop(1, 'rgba(15, 23, 42, 0)');
  g.fillStyle = lidShade;
  g.beginPath();
  g.arc(cx, cy, irisRadPx, 0, Math.PI * 2);
  g.fill();

  // Crisp twin studio catchlights layered cleanly over the wet cornea
  g.fillStyle = 'rgba(255, 255, 255, 0.95)';
  g.beginPath();
  g.ellipse(cx - irisRadPx * 0.34, cy - irisRadPx * 0.32, irisRadPx * 0.22, irisRadPx * 0.17, -0.4, 0, Math.PI * 2);
  g.fill();

  g.fillStyle = 'rgba(255, 255, 255, 0.78)';
  g.beginPath();
  g.arc(cx + irisRadPx * 0.30, cy + irisRadPx * 0.28, irisRadPx * 0.095, 0, Math.PI * 2);
  g.fill();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  tex.userData.keep = true;
  eyeTexCache.set(cacheKey, tex);
  return tex;
}

// =========================================================================
// PBR MATERIAL FACTORIES (WITH BACKWARD-COMPATIBLE makeToonMat EXPORT)
// =========================================================================

export interface PbrMatOptions {
  map?: THREE.Texture | null;
  normalMap?: THREE.Texture | null;
  normalScale?: number;
  bumpMap?: THREE.Texture | null;
  bumpScale?: number;
  roughness?: number;
  roughnessMap?: THREE.Texture | null;
  metalness?: number;
  clearcoat?: number;
  clearcoatRoughness?: number;
  sheen?: number;
  sheenRoughness?: number;
  sheenColor?: number;
  iridescence?: number;
  iridescenceIOR?: number;
  envMapIntensity?: number;
  emissive?: number;
  emissiveIntensity?: number;
  transparent?: boolean;
  opacity?: number;
}

/**
 * Creates a calibrated physically-based Three.js material (`MeshPhysicalMaterial`
 * when sheen, clearcoat, or iridescence is active; `MeshStandardMaterial` otherwise).
 */
export function makePbrMat(
  color: number,
  opts?: PbrMatOptions,
): THREE.MeshStandardMaterial | THREE.MeshPhysicalMaterial {
  const needsPhysical =
    (opts?.clearcoat ?? 0) > 0 ||
    (opts?.sheen ?? 0) > 0 ||
    (opts?.iridescence ?? 0) > 0;

  const normalScaleVec = opts?.normalMap
    ? new THREE.Vector2(opts.normalScale ?? 0.35, opts.normalScale ?? 0.35)
    : new THREE.Vector2(1, 1);

  if (needsPhysical) {
    return new THREE.MeshPhysicalMaterial({
      color,
      map: opts?.map ?? null,
      normalMap: opts?.normalMap ?? null,
      normalScale: normalScaleVec,
      bumpMap: opts?.bumpMap ?? null,
      bumpScale: opts?.bumpScale ?? 0.015,
      roughness: opts?.roughness ?? 0.52,
      roughnessMap: opts?.roughnessMap ?? null,
      metalness: opts?.metalness ?? 0.02,
      clearcoat: opts?.clearcoat ?? 0,
      clearcoatRoughness: opts?.clearcoatRoughness ?? 0.15,
      sheen: opts?.sheen ?? 0,
      sheenRoughness: opts?.sheenRoughness ?? 0.72,
      sheenColor: new THREE.Color(opts?.sheenColor ?? 0xffffff),
      iridescence: opts?.iridescence ?? 0,
      iridescenceIOR: opts?.iridescenceIOR ?? 1.3,
      envMapIntensity: opts?.envMapIntensity ?? 0.9,
      emissive: new THREE.Color(opts?.emissive ?? 0x000000),
      emissiveIntensity: opts?.emissiveIntensity ?? 0,
      transparent: opts?.transparent ?? false,
      opacity: opts?.opacity ?? 1,
    });
  }

  return new THREE.MeshStandardMaterial({
    color,
    map: opts?.map ?? null,
    normalMap: opts?.normalMap ?? null,
    normalScale: normalScaleVec,
    bumpMap: opts?.bumpMap ?? null,
    bumpScale: opts?.bumpScale ?? 0.015,
    roughness: opts?.roughness ?? 0.48,
    roughnessMap: opts?.roughnessMap ?? null,
    metalness: opts?.metalness ?? 0.05,
    envMapIntensity: opts?.envMapIntensity ?? 0.95,
    emissive: new THREE.Color(opts?.emissive ?? 0x000000),
    emissiveIntensity: opts?.emissiveIntensity ?? 0,
    transparent: opts?.transparent ?? false,
    opacity: opts?.opacity ?? 1,
  });
}

export interface ToonMatOptions {
  normalMap?: THREE.Texture;
  normalScale?: number;
  rim?: boolean;
  glint?: boolean;
  gloss?: number;
  skin?: boolean;
}

/**
 * Legacy-compatible PBR material helper: returns a genuine runtime PBR
 * `MeshStandardMaterial` (or `MeshPhysicalMaterial` for skin/glossy lacquer) so
 * every caller across `DioramaRenderer.ts` (pickups, barrels, soccer ball, traps)
 * blends cohesively into the PBR lighting, GTAO, and PMREM environment!
 *
 * Typed as `MeshStandardMaterial & MeshToonMaterial` strictly at compile time so
 * existing callers typed against `MeshToonMaterial` continue to typecheck cleanly
 * while Three.js renders a 100% genuine PBR material at runtime.
 */
export function makeToonMat(
  color: number,
  map?: THREE.Texture,
  opts?: ToonMatOptions,
): THREE.MeshStandardMaterial & THREE.MeshToonMaterial {
  const isSkin = !!opts?.skin;
  const gloss = opts?.gloss ?? (opts?.glint ? 0.9 : 0.35);
  const useCoat = !!opts?.glint || gloss >= 0.72;

  const mat = makePbrMat(color, {
    map: map ?? null,
    normalMap: opts?.normalMap ?? (isSkin ? skinNormal() : null),
    normalScale: opts?.normalScale ?? (isSkin ? 0.14 : 0.28),
    roughness: isSkin
      ? 0.46
      : opts?.glint
        ? 0.22
        : THREE.MathUtils.clamp(0.68 - gloss * 0.42, 0.2, 0.78),
    metalness: isSkin ? 0.0 : 0.05,
    clearcoat: useCoat ? THREE.MathUtils.clamp(gloss * 0.75, 0.35, 0.85) : 0,
    clearcoatRoughness: opts?.glint ? 0.14 : 0.24,
    sheen: isSkin ? 0.28 : 0,
    sheenRoughness: 0.72,
    sheenColor: isSkin ? 0xffb899 : 0xffffff,
    envMapIntensity: opts?.glint ? 1.15 : isSkin ? 0.75 : 0.92,
  });

  return mat as unknown as THREE.MeshStandardMaterial & THREE.MeshToonMaterial;
}

/**
 * Adds a clean shadow-casting PBR mesh to `parent` WITHOUT inverted-hull black
 * cartoon outlines (keeps signature 100% compatible across all callers while
 * delivering true sculpted PBR silhouettes and cutting draw calls nearly in half).
 */
export function addOutlinedMesh(
  parent: THREE.Object3D,
  geo: THREE.BufferGeometry,
  mat: THREE.Material,
  _outlineScale = 1.09,
  castShadow = true,
): THREE.Mesh {
  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = castShadow;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

// =========================================================================
// HIGH-CRAFT SCULPTED ANATOMY & COSTUME GEOMETRIES (CACHED + userData.keep)
// =========================================================================

/** Sculpted 24-segment athletic torso LatheGeometry with chest, waist & collarbone contour. */
function getTorsoGeo(build: 'heavy' | 'keeper' | 'athletic'): THREE.LatheGeometry {
  return cachedGeo(`hero_torso_pbr_${build}`, () => {
    const pts =
      build === 'heavy'
        ? [
            new THREE.Vector2(0.01, -0.39),
            new THREE.Vector2(0.32, -0.385), // tucked hem
            new THREE.Vector2(0.35, -0.25),  // waist taper
            new THREE.Vector2(0.41, -0.06),  // lower ribcage
            new THREE.Vector2(0.46, 0.13),   // broad sculpted chest
            new THREE.Vector2(0.44, 0.26),   // muscular deltoid/trap shelf
            new THREE.Vector2(0.34, 0.34),   // collarbone slope
            new THREE.Vector2(0.22, 0.385),  // ribbed collar rim
            new THREE.Vector2(0.01, 0.39),
          ]
        : build === 'keeper'
          ? [
              new THREE.Vector2(0.01, -0.39),
              new THREE.Vector2(0.29, -0.385),
              new THREE.Vector2(0.32, -0.22),
              new THREE.Vector2(0.38, -0.02),
              new THREE.Vector2(0.43, 0.15),
              new THREE.Vector2(0.40, 0.28),
              new THREE.Vector2(0.30, 0.35),
              new THREE.Vector2(0.20, 0.385),
              new THREE.Vector2(0.01, 0.39),
            ]
          : [
              new THREE.Vector2(0.01, -0.39),
              new THREE.Vector2(0.265, -0.385), // crisp tucked waist hem
              new THREE.Vector2(0.285, -0.21),  // sleek athletic waist
              new THREE.Vector2(0.355, 0.0),    // flared ribcage
              new THREE.Vector2(0.405, 0.16),   // sculpted pectoral fullness
              new THREE.Vector2(0.375, 0.29),   // rounded shoulder shelf
              new THREE.Vector2(0.27, 0.355),   // collarbone taper
              new THREE.Vector2(0.185, 0.385),  // clean collar opening
              new THREE.Vector2(0.01, 0.39),
            ];
    const geo = new THREE.LatheGeometry(pts, 24);
    geo.computeVertexNormals();
    return geo;
  });
}

/** Smooth 22-segment sculpted athletic shorts pelvis shell. */
function getShortsPelvisGeo(heavy: boolean): THREE.LatheGeometry {
  return cachedGeo(heavy ? 'hero_shorts_pbr_h' : 'hero_shorts_pbr_s', () => {
    const w = heavy ? 1.12 : 1.0;
    const pts = [
      new THREE.Vector2(0.01, -0.18),
      new THREE.Vector2(0.35 * w, -0.17),
      new THREE.Vector2(0.385 * w, -0.05),
      new THREE.Vector2(0.375 * w, 0.07),
      new THREE.Vector2(0.325 * w, 0.155),
      new THREE.Vector2(0.295 * w, 0.18),
      new THREE.Vector2(0.01, 0.18),
    ];
    const geo = new THREE.LatheGeometry(pts, 22);
    geo.computeVertexNormals();
    return geo;
  });
}

/**
 * Refined 24-segment Pixar/Supercell sculpted head profile:
 * subtle warm chin taper, appealing full cheeks, gentle brow transition, smooth crown.
 */
function getSculptedHeadGeo(): THREE.LatheGeometry {
  return cachedGeo('hero_head_pbr_v2', () => {
    const pts: THREE.Vector2[] = [];
    const steps = 22;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps; // 0 = chin bottom, 1 = crown top
      const angle = -Math.PI / 2 + t * Math.PI;
      const sinA = Math.sin(angle);
      const cosA = Math.cos(angle);
      // Warm appealing cheek fullness + subtle brow shelf + refined chin curve
      const cheekBoost = Math.exp(-Math.pow((t - 0.37) / 0.18, 2)) * 0.056;
      const browBoost = Math.exp(-Math.pow((t - 0.62) / 0.14, 2)) * 0.016;
      const jawTuck = t < 0.2 ? -0.032 * Math.pow(1 - t / 0.2, 1.4) : 0;
      const r = Math.max(0.004, (cosA + cheekBoost + browBoost + jawTuck) * 0.52);
      const y = sinA * 0.515;
      pts.push(new THREE.Vector2(r, y));
    }
    const geo = new THREE.LatheGeometry(pts, 24);
    geo.computeVertexNormals();
    return geo;
  });
}

/** Smooth 18-segment athletic forearm with natural bicep/elbow/forearm taper. */
function getForearmGeo(thick: boolean): THREE.LatheGeometry {
  return cachedGeo(thick ? 'hero_arm_pbr_h' : 'hero_arm_pbr_s', () => {
    const s = thick ? 1.14 : 1.0;
    const pts = [
      new THREE.Vector2(0.01, -0.21),
      new THREE.Vector2(0.082 * s, -0.20),  // slim wrist
      new THREE.Vector2(0.098 * s, -0.10),  // lower forearm
      new THREE.Vector2(0.118 * s, 0.01),   // muscular forearm swell
      new THREE.Vector2(0.114 * s, 0.10),   // elbow crease
      new THREE.Vector2(0.132 * s, 0.195),  // bicep into sleeve
      new THREE.Vector2(0.01, 0.205),
    ];
    const geo = new THREE.LatheGeometry(pts, 18);
    geo.computeVertexNormals();
    return geo;
  });
}

/** Sculpted athletic jersey short-sleeve with smooth deltoid drape (18 segs). */
function getSleeveGeo(heavy: boolean): THREE.LatheGeometry {
  return cachedGeo(heavy ? 'hero_sleeve_pbr_h' : 'hero_sleeve_pbr_s', () => {
    const s = heavy ? 1.14 : 1.0;
    const pts = [
      new THREE.Vector2(0.01, -0.13),
      new THREE.Vector2(0.146 * s, -0.12),  // ribbed hem cuff
      new THREE.Vector2(0.162 * s, -0.02),  // upper bicep drape
      new THREE.Vector2(0.170 * s, 0.06),   // rounded deltoid cap
      new THREE.Vector2(0.138 * s, 0.12),   // shoulder seam
      new THREE.Vector2(0.01, 0.13),
    ];
    const geo = new THREE.LatheGeometry(pts, 18);
    geo.computeVertexNormals();
    return geo;
  });
}

/** Sculpted athletic knee-high sock with anatomical calf taper & slim ankle (18 segs). */
function getSockCalfGeo(heavy: boolean): THREE.LatheGeometry {
  return cachedGeo(heavy ? 'hero_sock_pbr_h' : 'hero_sock_pbr_s', () => {
    const s = heavy ? 1.12 : 1.0;
    const pts = [
      new THREE.Vector2(0.01, -0.185),
      new THREE.Vector2(0.088 * s, -0.178), // slim Achilles / ankle
      new THREE.Vector2(0.106 * s, -0.08),  // lower shin
      new THREE.Vector2(0.142 * s, 0.055),  // athletic gastrocnemius calf curve
      new THREE.Vector2(0.144 * s, 0.12),   // upper calf
      new THREE.Vector2(0.135 * s, 0.18),   // ribbed sock top
      new THREE.Vector2(0.01, 0.185),
    ];
    const geo = new THREE.LatheGeometry(pts, 18);
    geo.computeVertexNormals();
    return geo;
  });
}

/** Sculpted athletic shorts leg cuff with smooth flare (18 segs). */
function getShortThighGeo(heavy: boolean): THREE.LatheGeometry {
  return cachedGeo(heavy ? 'hero_thigh_short_h' : 'hero_thigh_short_s', () => {
    const s = heavy ? 1.12 : 1.0;
    const pts = [
      new THREE.Vector2(0.01, -0.13),
      new THREE.Vector2(0.185 * s, -0.12),
      new THREE.Vector2(0.192 * s, -0.04),
      new THREE.Vector2(0.182 * s, 0.08),
      new THREE.Vector2(0.170 * s, 0.125),
      new THREE.Vector2(0.01, 0.13),
    ];
    const geo = new THREE.LatheGeometry(pts, 18);
    geo.computeVertexNormals();
    return geo;
  });
}

/** Smooth sculpted leather cleat upper shell (anatomic tapered vamp + rounded toe-box). */
function getCleatUpperGeo(): THREE.BufferGeometry {
  return cachedGeo('hero_cleat_upper_pbr', () => {
    const pts = [
      new THREE.Vector2(0.005, -0.24), // heel back
      new THREE.Vector2(0.118, -0.20), // curved heel cup
      new THREE.Vector2(0.142, -0.09), // midfoot collar base
      new THREE.Vector2(0.148, 0.03),  // vamp arch
      new THREE.Vector2(0.138, 0.14),  // broad toe box
      new THREE.Vector2(0.095, 0.22),  // rounded toe cap
      new THREE.Vector2(0.005, 0.245), // toe tip
    ];
    const geo = new THREE.LatheGeometry(pts, 18);
    geo.rotateZ(-Math.PI / 2); // align heel (-X) to toe (+X)
    geo.scale(1.06, 0.78, 1.06);
    geo.computeVertexNormals();
    return geo;
  });
}

/** Rounded pill-shaped sole plate extruded cleanly for football cleats. */
function getCleatSoleGeo(scaleX: number, scaleZ: number, height: number, key: string): THREE.ExtrudeGeometry {
  return cachedGeo(key, () => {
    const shape = new THREE.Shape();
    const rx = scaleX * 0.5;
    const rz = scaleZ * 0.5;
    shape.moveTo(-rx * 0.65, -rz * 0.84);
    shape.quadraticCurveTo(0, -rz * 0.96, rx * 0.62, -rz * 0.96);
    shape.quadraticCurveTo(rx * 1.04, -rz * 0.82, rx * 1.04, 0);
    shape.quadraticCurveTo(rx * 1.04, rz * 0.82, rx * 0.62, rz * 0.96);
    shape.quadraticCurveTo(0, rz * 0.96, -rx * 0.65, rz * 0.84);
    shape.quadraticCurveTo(-rx * 1.02, rz * 0.64, -rx * 1.02, 0);
    shape.quadraticCurveTo(-rx * 1.02, -rz * 0.64, -rx * 0.65, -rz * 0.84);

    const geo = new THREE.ExtrudeGeometry(shape, {
      depth: height,
      bevelEnabled: true,
      bevelThickness: 0.016,
      bevelSize: 0.016,
      bevelSegments: 3,
      curveSegments: 14,
    });
    geo.rotateX(Math.PI / 2);
    geo.center();
    geo.computeVertexNormals();
    return geo;
  });
}

/** Sculpted expressive curved eyebrow geometry (TubeGeometry arching upward under rx = +PI/2). */
function getSculptedBrowGeo(): THREE.BufferGeometry {
  return cachedGeo('hero_brow_pbr', () => {
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.006, -0.095, 0.012),
      new THREE.Vector3(0.014, -0.032, -0.014),
      new THREE.Vector3(0.014, 0.032, -0.016),
      new THREE.Vector3(-0.004, 0.095, 0.010),
    ]);
    const geo = new THREE.TubeGeometry(curve, 10, 0.034, 8, false);
    geo.scale(0.82, 1.0, 1.15);
    geo.computeVertexNormals();
    return geo;
  });
}

/** Sculpted curved anime hair lock with clean strand-aligned UVs! */
function getCurvedHairLockGeo(key: string, length: number, radius: number, curveBack: number): THREE.BufferGeometry {
  return cachedGeo(key, () => {
    const radialSegs = 10;
    const heightSegs = 10;
    const positions: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];

    for (let iy = 0; iy <= heightSegs; iy++) {
      const t = iy / heightSegs;
      const profile = Math.pow(1 - t, 0.7) * (0.72 + 0.42 * Math.sin(Math.min(1, t * 1.45) * Math.PI));
      const r = Math.max(0.004, radius * profile);
      const y = (t - 0.42) * length;
      const cx = -curveBack * t * t;

      for (let ix = 0; ix <= radialSegs; ix++) {
        const u = ix / radialSegs;
        const a = u * Math.PI * 2;
        const px = cx + Math.cos(a) * r;
        const pz = Math.sin(a) * r * 0.74;
        positions.push(px, y, pz);
        uvs.push(u * 2, t * 1.5);
      }
    }

    const row = radialSegs + 1;
    for (let iy = 0; iy < heightSegs; iy++) {
      for (let ix = 0; ix < radialSegs; ix++) {
        const a = iy * row + ix;
        const b = a + 1;
        const c = a + row;
        const d = c + 1;
        indices.push(a, c, b);
        indices.push(b, c, d);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
  });
}

/** Smooth tapering curved dino tail built along an organic S-curve with clean UVs. */
function getDinoTailGeo(): THREE.BufferGeometry {
  return cachedGeo('hero_dino_tail_pbr', () => {
    const segsU = 14;
    const segsV = 12;
    const positions: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];

    for (let iu = 0; iu <= segsU; iu++) {
      const t = iu / segsU; // 0 = base at hip, 1 = curved upturned tip
      const cx = -t * 0.96;
      const cy = -0.05 * Math.sin(t * Math.PI) + 0.16 * t * t;
      const r = Math.max(0.015, 0.24 * Math.pow(1 - t, 0.85));

      // Local tangent along curve in XY plane
      const tx = -0.96;
      const ty = -0.05 * Math.PI * Math.cos(t * Math.PI) + 0.32 * t;
      const tLen = Math.hypot(tx, ty);
      const nx = -ty / tLen;
      const ny = tx / tLen;

      for (let iv = 0; iv <= segsV; iv++) {
        const v = iv / segsV;
        const a = v * Math.PI * 2;
        const ca = Math.cos(a);
        const sa = Math.sin(a);
        positions.push(cx + nx * ca * r, cy + ny * ca * r, sa * r * 0.92);
        uvs.push(v * 2, t * 2);
      }
    }

    const row = segsV + 1;
    for (let iu = 0; iu < segsU; iu++) {
      for (let iv = 0; iv < segsV; iv++) {
        const a = iu * row + iv;
        const b = a + 1;
        const c = a + row;
        const d = c + 1;
        indices.push(a, b, c);
        indices.push(b, d, c);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
  });
}

/** Curved fin-shaped dorsal dino spine with smooth beveled satin edges. */
function getDinoSpineGeo(key: string, height: number, widthX: number, thickZ: number): THREE.ExtrudeGeometry {
  return cachedGeo(key, () => {
    const s = new THREE.Shape();
    s.moveTo(-widthX * 0.52, -height * 0.45);
    s.quadraticCurveTo(-widthX * 0.60, height * 0.16, -widthX * 0.16, height * 0.55);
    s.quadraticCurveTo(widthX * 0.28, height * 0.36, widthX * 0.52, -height * 0.45);
    s.closePath();
    const geo = new THREE.ExtrudeGeometry(s, {
      depth: thickZ,
      bevelEnabled: true,
      bevelThickness: thickZ * 0.42,
      bevelSize: thickZ * 0.32,
      bevelSegments: 3,
      curveSegments: 10,
    });
    geo.center();
    geo.computeVertexNormals();
    return geo;
  });
}

/** Flowing sculpted ribbon segment for NEVA's woven aviator scarf. */
function getScarfRibbonGeo(): THREE.BufferGeometry {
  return cachedGeo('hero_neva_scarf_ribbon', () => {
    const shape = new THREE.Shape();
    shape.moveTo(0, -0.028);
    shape.quadraticCurveTo(-0.34, -0.09, -0.82, -0.22);
    shape.lineTo(-0.84, -0.15);
    shape.quadraticCurveTo(-0.35, -0.015, 0, 0.036);
    shape.closePath();
    const geo = new THREE.ExtrudeGeometry(shape, {
      depth: 0.24,
      bevelEnabled: true,
      bevelThickness: 0.016,
      bevelSize: 0.012,
      bevelSegments: 2,
      curveSegments: 10,
    });
    geo.translate(0, 0, -0.12);
    geo.computeVertexNormals();
    return geo;
  });
}

/** Cheerful D-shaped stylized open-mouth ExtrudeGeometry. */
function getSmileShapeGeo(key: string, w: number, h: number, depth: number): THREE.ExtrudeGeometry {
  return cachedGeo(key, () => {
    const s = new THREE.Shape();
    const hw = w * 0.5;
    s.moveTo(-hw, h * 0.30);
    s.quadraticCurveTo(0, h * 0.48, hw, h * 0.30);
    s.quadraticCurveTo(hw * 1.04, -h * 0.54, 0, -h * 0.64);
    s.quadraticCurveTo(-hw * 1.04, -h * 0.54, -hw, h * 0.30);
    const geo = new THREE.ExtrudeGeometry(s, {
      depth,
      bevelEnabled: true,
      bevelThickness: 0.008,
      bevelSize: 0.006,
      bevelSegments: 2,
      curveSegments: 12,
    });
    geo.translate(0, 0, -depth * 0.5);
    geo.computeVertexNormals();
    return geo;
  });
}

/** Sculpted stylized Pixar nose projecting cleanly from face base (y=0) to rounded tip (y=+0.08). */
function getSculptedNoseGeo(): THREE.BufferGeometry {
  return cachedGeo('hero_nose_pbr', () => {
    const pts = [
      new THREE.Vector2(0.004, -0.020),
      new THREE.Vector2(0.046, -0.006),
      new THREE.Vector2(0.056, 0.020),
      new THREE.Vector2(0.054, 0.048),
      new THREE.Vector2(0.036, 0.070),
      new THREE.Vector2(0.004, 0.080),
    ];
    const geo = new THREE.LatheGeometry(pts, 14);
    geo.scale(0.92, 1.0, 1.06);
    geo.computeVertexNormals();
    return geo;
  });
}

/** Sculpted curved hand palm + curled finger silhouette (replaces plain ball). */
function getSculptedHandGeo(): THREE.BufferGeometry {
  return cachedGeo('hero_hand_pbr', () => {
    const pts = [
      new THREE.Vector2(0.005, -0.14), // curled fingertip ridge
      new THREE.Vector2(0.095, -0.115),
      new THREE.Vector2(0.125, -0.04), // knuckles / mid-palm
      new THREE.Vector2(0.122, 0.04),  // palm swell
      new THREE.Vector2(0.092, 0.11),  // wrist taper
      new THREE.Vector2(0.005, 0.125),
    ];
    const geo = new THREE.LatheGeometry(pts, 16);
    geo.scale(1.06, 1.0, 0.78);
    geo.computeVertexNormals();
    return geo;
  });
}

// =========================================================================
// HIGH-RES 512x512 PBR ATHLETIC JERSEY ALBEDO + SEAM RELIEF BUMP GENERATOR
// =========================================================================

/**
 * Generates crisp 512x512 PBR athletic football kits mapped accurately to LatheGeometry UVs:
 * - x = 128 (u = 0.25) -> FRONT CHEST (+X): ribbed V-collar, embroidered gold crest, sport tick, front number
 * - x = 384 (u = 0.75) -> BACK (-X): stitched back yoke, athletic nameplate bar, broadcast back number
 * - x = 0/256/512 -> breathable athletic mesh side panels (±Z) with contrast piping & seam stitching
 */
function getJerseyTexture(team: number, kitStyle: HatId, numberStr: string): THREE.CanvasTexture {
  const key = `pbr_v3_${team}_${kitStyle}_${numberStr}`;
  const existing = jerseyTexCache.get(key);
  if (existing) return existing;

  const S = 512;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const g = c.getContext('2d')!;

  const primary = team === 0 ? '#1e6ef0' : '#e63b35';
  const primaryBright = team === 0 ? '#3787ff' : '#f95a4c';
  const secondary = team === 0 ? '#12429c' : '#a11a22';
  const deepTrim = team === 0 ? '#0d2658' : '#631018';
  const gold = '#f6cc43';
  const goldHi = '#fff0a6';
  const goldShade = '#c98816';
  const stripe = team === 0 ? '#f6cc43' : '#fff6e5';
  const isKeeper = numberStr === '01';

  // Soft vertical athletic fabric lighting & subtle waist AO gradient
  const baseGrad = g.createLinearGradient(0, 0, 0, S);
  baseGrad.addColorStop(0, primaryBright);
  baseGrad.addColorStop(0.55, primary);
  baseGrad.addColorStop(0.88, secondary);
  baseGrad.addColorStop(1, deepTrim);
  g.fillStyle = baseGrad;
  g.fillRect(0, 0, S, S);

  // Subtle geometric jacquard knit pattern across jersey body (authentic pro football kit detail!)
  g.save();
  g.fillStyle = 'rgba(255, 255, 255, 0.055)';
  for (let y = 56; y < S - 44; y += 36) {
    for (let x = 0; x < S; x += 36) {
      g.beginPath();
      g.moveTo(x + 18, y);
      g.lineTo(x + 34, y + 18);
      g.lineTo(x + 18, y + 36);
      g.lineTo(x + 2, y + 18);
      g.closePath();
      g.fill();
    }
  }
  g.restore();

  // Kit pattern graphics
  if (kitStyle === 'default') {
    for (let x = 0; x < S; x += 64) {
      g.fillStyle = 'rgba(12, 24, 58, 0.24)';
      g.fillRect(x, 0, 28, S);
      g.fillStyle = stripe;
      g.fillRect(x + 28, 0, 4, S);
    }
  } else if (kitStyle === 'crown') {
    const drawSash = (cx: number) => {
      g.save();
      const poly = (dy: number, h: number, fill: string) => {
        g.beginPath();
        g.moveTo(cx - 128, dy);
        g.lineTo(cx + 128, dy + 258);
        g.lineTo(cx + 128, dy + 258 + h);
        g.lineTo(cx - 128, dy + h);
        g.closePath();
        g.fillStyle = fill;
        g.fill();
      };
      poly(74, 92, deepTrim);
      poly(82, 76, stripe);
      poly(96, 48, gold);
      g.restore();
    };
    drawSash(128);
    drawSash(384);
  } else if (kitStyle === 'cone') {
    const drawChevron = (cx: number) => {
      const layer = (yTop: number, thickness: number, fill: string) => {
        g.fillStyle = fill;
        g.beginPath();
        g.moveTo(cx - 128, yTop);
        g.lineTo(cx, yTop + 108);
        g.lineTo(cx + 128, yTop);
        g.lineTo(cx + 128, yTop + thickness);
        g.lineTo(cx, yTop + 108 + thickness);
        g.lineTo(cx - 128, yTop + thickness);
        g.closePath();
        g.fill();
      };
      layer(86, 54, deepTrim);
      layer(92, 42, stripe);
      layer(160, 22, gold);
    };
    drawChevron(128);
    drawChevron(384);
  } else {
    for (const y of [104, 294]) {
      g.fillStyle = deepTrim;
      g.fillRect(0, y - 5, S, 74);
      g.fillStyle = stripe;
      g.fillRect(0, y, S, 64);
      g.fillStyle = gold;
      g.fillRect(0, y + 6, S, 7);
      g.fillRect(0, y + 51, S, 7);
    }
  }

  // Breathable athletic mesh side panels along ±Z (x = 0, 256, 512)
  const panelW = isKeeper ? 40 : 28;
  const drawSidePanel = (x0: number, w: number) => {
    g.fillStyle = deepTrim;
    g.fillRect(x0, 74, w, S - 118);
    // Breathable micro-perforation mesh dots
    g.fillStyle = 'rgba(255, 255, 255, 0.14)';
    for (let my = 84; my < S - 52; my += 10) {
      for (let mx = x0 + 5; mx < x0 + w - 4; mx += 9) {
        g.beginPath();
        g.arc(mx, my, 1.8, 0, Math.PI * 2);
        g.fill();
      }
    }
  };
  drawSidePanel(0, panelW);
  drawSidePanel(256 - panelW, panelW * 2);
  drawSidePanel(S - panelW, panelW);

  // Piping & stitched seam highlights flanking side panels
  g.fillStyle = gold;
  for (const px of [panelW - 2, 256 - panelW - 4, 256 + panelW, S - panelW - 4]) {
    g.fillRect(px, 74, 5, S - 118);
  }
  g.strokeStyle = 'rgba(255, 255, 255, 0.35)';
  g.lineWidth = 1.5;
  g.setLineDash([4, 4]);
  for (const sx of [panelW + 5, 256 - panelW - 8, 256 + panelW + 8, S - panelW - 8]) {
    g.beginPath();
    g.moveTo(sx, 78);
    g.lineTo(sx, S - 48);
    g.stroke();
  }
  g.setLineDash([]);

  // Top shoulder yoke with piped seam & subtle knit ribbing
  g.fillStyle = deepTrim;
  g.fillRect(0, 0, S, 62);
  g.fillStyle = '#f8fafc';
  g.fillRect(0, 48, S, 8);
  g.fillStyle = gold;
  g.fillRect(0, 56, S, 6);
  // Subtle AO shadow right under yoke piping
  const yokeAo = g.createLinearGradient(0, 62, 0, 78);
  yokeAo.addColorStop(0, 'rgba(10, 18, 36, 0.34)');
  yokeAo.addColorStop(1, 'rgba(10, 18, 36, 0)');
  g.fillStyle = yokeAo;
  g.fillRect(0, 62, S, 16);

  // Sculpted Front Ribbed Athletic V-Neck Collar centered at x = 128 (+X front)
  g.save();
  const drawV = (halfW: number, depth: number, fill: string) => {
    g.beginPath();
    g.moveTo(128 - halfW, 0);
    g.lineTo(128, depth);
    g.lineTo(128 + halfW, 0);
    g.closePath();
    g.fillStyle = fill;
    g.fill();
  };
  drawV(55, 122, 'rgba(12, 20, 40, 0.45)'); // soft collar drop-shadow
  drawV(50, 114, '#f8fafc');
  drawV(38, 94, gold);
  drawV(28, 76, deepTrim);
  // Fine collar rib lines
  g.strokeStyle = 'rgba(15, 23, 42, 0.16)';
  g.lineWidth = 2;
  for (let i = -42; i <= 42; i += 8) {
    g.beginPath();
    g.moveTo(128 + i, 4);
    g.lineTo(128 + i * 0.72, 22);
    g.stroke();
  }
  g.restore();

  // Bottom waist hem trim band + stitched hem seam
  g.fillStyle = deepTrim;
  g.fillRect(0, S - 42, S, 42);
  g.fillStyle = gold;
  g.fillRect(0, S - 47, S, 6);

  // Embroidered Metallic-Gold Chest Shield Crest on hero's left pec (x = 176, y = 166)
  const drawCrest = (cx: number, cy: number) => {
    g.save();
    g.translate(cx, cy);
    const shieldPath = (sc: number) => {
      g.beginPath();
      g.moveTo(0, -28 * sc);
      g.lineTo(24 * sc, -20 * sc);
      g.lineTo(21 * sc, 8 * sc);
      g.quadraticCurveTo(14 * sc, 24 * sc, 0, 32 * sc);
      g.quadraticCurveTo(-14 * sc, 24 * sc, -21 * sc, 8 * sc);
      g.lineTo(-24 * sc, -20 * sc);
      g.closePath();
    };
    // Soft embroidered shadow onto fabric
    g.save();
    g.translate(2, 4);
    shieldPath(1.06);
    g.fillStyle = 'rgba(8, 16, 36, 0.42)';
    g.fill();
    g.restore();

    // Metallic gold embroidered outer rim
    const goldGrad = g.createLinearGradient(-24, -28, 24, 32);
    goldGrad.addColorStop(0, goldHi);
    goldGrad.addColorStop(0.5, gold);
    goldGrad.addColorStop(1, goldShade);
    shieldPath(1.0);
    g.fillStyle = goldGrad;
    g.fill();

    shieldPath(0.8);
    g.fillStyle = team === 0 ? '#0f2f73' : '#7f1119';
    g.fill();

    // Inner hero badge emblem
    g.fillStyle = '#fffdf5';
    g.beginPath();
    if (numberStr === '07') {
      g.moveTo(4, -14); g.lineTo(-7, 2); g.lineTo(1, 2); g.lineTo(-5, 16); g.lineTo(9, -2); g.lineTo(1, -2);
    } else if (numberStr === '99') {
      g.moveTo(-10, 10); g.lineTo(-12, -8); g.lineTo(-4, 0); g.lineTo(0, -13); g.lineTo(4, 0); g.lineTo(12, -8); g.lineTo(10, 10);
    } else if (numberStr === '01') {
      g.moveTo(0, -14); g.lineTo(11, 0); g.lineTo(0, 14); g.lineTo(-11, 0);
    } else {
      for (let i = 0; i < 10; i++) {
        const rad = i % 2 === 0 ? 13 : 5.5;
        const a = -Math.PI / 2 + (i * Math.PI) / 5;
        if (i === 0) g.moveTo(Math.cos(a) * rad, Math.sin(a) * rad);
        else g.lineTo(Math.cos(a) * rad, Math.sin(a) * rad);
      }
    }
    g.closePath();
    g.fill();
    g.restore();
  };
  drawCrest(176, 166);

  // Embroidered metallic-gold athletic swoosh mark on right pec (x = 80, y = 162)
  g.save();
  g.translate(80, 162);
  g.fillStyle = 'rgba(8, 16, 36, 0.35)';
  g.beginPath();
  g.moveTo(-14, 3); g.quadraticCurveTo(-3, 13, 19, -8); g.quadraticCurveTo(0, 5, -9, -2); g.closePath();
  g.fill();
  g.fillStyle = goldHi;
  g.beginPath();
  g.moveTo(-15, 0); g.quadraticCurveTo(-3, 10, 18, -11); g.quadraticCurveTo(0, 2, -9, -5); g.closePath();
  g.fill();
  g.restore();

  // Crisp heat-pressed dimensional athletic numbers (no heavy cartoon ink border!)
  const drawNumber = (cx: number, cy: number, sizePx: number, sx: number, sy: number) => {
    g.save();
    g.translate(cx, cy);
    g.scale(sx, sy);
    g.font = `900 ${sizePx}px "Impact", "Arial Black", sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';

    // Subtle fabric contact drop-shadow
    g.fillStyle = 'rgba(10, 18, 36, 0.42)';
    g.fillText(numberStr, 4, 6);

    // Crisp satin dark trim edge
    g.lineJoin = 'round';
    g.lineWidth = Math.round(sizePx * 0.085);
    g.strokeStyle = deepTrim;
    g.strokeText(numberStr, 0, 0);

    // Bright crisp athletic white-gold gradient face
    const numGrad = g.createLinearGradient(0, -sizePx * 0.5, 0, sizePx * 0.5);
    numGrad.addColorStop(0, '#ffffff');
    numGrad.addColorStop(0.7, '#fafcff');
    numGrad.addColorStop(1, '#dce5f2');
    g.fillStyle = numGrad;
    g.fillText(numberStr, 0, 0);

    // Subtle stitched gold inner accent line
    g.lineWidth = 2.2;
    g.strokeStyle = gold;
    g.strokeText(numberStr, 0, 0);
    g.restore();
  };

  // Front chest jersey number (centered at x = 128)
  drawNumber(128, 286, 106, 1.0, 0.96);

  // Back athletic nameplate bar + bold broadcast back number (centered at x = 384)
  g.fillStyle = 'rgba(12, 22, 44, 0.36)';
  g.fillRect(306, 98, 156, 28);
  g.fillStyle = gold;
  g.fillRect(322, 108, 124, 9);
  drawNumber(384, 268, 148, 1.02, 0.94);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  tex.userData.keep = true;
  jerseyTexCache.set(key, tex);
  return tex;
}

/**
 * Paired 256x256 linear seam/stitch/embroidery relief bump map for the jersey torso.
 */
function getJerseyBumpMap(isKeeper: boolean): THREE.CanvasTexture {
  const key = isKeeper ? 'bump_keeper' : 'bump_field';
  const hit = jerseyBumpCache.get(key);
  if (hit) return hit;

  const S = 256;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const g = c.getContext('2d')!;

  g.fillStyle = '#808080';
  g.fillRect(0, 0, S, S);

  // Raised shoulder yoke seam & collar ribbing
  g.fillStyle = '#b4b4b4';
  g.fillRect(0, 24, S, 5);
  g.fillStyle = '#525252';
  g.fillRect(0, 29, S, 2);

  // Raised V-neck collar edge
  g.beginPath();
  g.moveTo(38, 0);
  g.lineTo(64, 57);
  g.lineTo(90, 0);
  g.closePath();
  g.lineWidth = 6;
  g.strokeStyle = '#c8c8c8';
  g.stroke();

  // Raised side panel seams & piping
  const pw = isKeeper ? 20 : 14;
  g.fillStyle = '#bdbdbd';
  for (const px of [pw - 1, 128 - pw - 2, 128 + pw, S - pw - 2]) {
    g.fillRect(px, 37, 3, S - 59);
  }

  // Raised embroidered chest crest relief
  g.fillStyle = '#dcdcdc';
  g.beginPath();
  g.arc(88, 83, 12, 0, Math.PI * 2);
  g.fill();

  // Raised bottom hem seam
  g.fillStyle = '#b8b8b8';
  g.fillRect(0, S - 24, S, 4);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.NoColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  tex.userData.keep = true;
  jerseyBumpCache.set(key, tex);
  return tex;
}

function hashId(str: string): number {
  let h = 0;
  for (let i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) | 0;
  return Math.abs(h);
}

// =========================================================================
// MAIN SCULPTED PBR HERO RIG BUILDER
// =========================================================================

export function buildCartoonHeroRig(p: PlayerState): CartoonHeroRig {
  const group = new THREE.Group();
  const hipGroup = new THREE.Group();
  group.add(hipGroup);

  const flashMats: HeroFlashMaterial[] = [];
  const regPbr = (color: number, opts?: PbrMatOptions) => {
    const m = makePbrMat(color, opts);
    flashMats.push(m);
    return m;
  };

  const teamMainHex = p.team === 0 ? 0x1f70f0 : 0xe83d35;
  const teamDarkHex = p.team === 0 ? 0x133c8c : 0x8f1a20;
  const teamSheenHex = p.team === 0 ? 0x7cb8ff : 0xff9d96;
  const teamAccentHex = p.team === 0 ? 0xf6cc43 : 0xfff0be;
  const skinHex = SKIN_PALETTE[hashId(p.id + p.name) % SKIN_PALETTE.length];

  const knitNorm = fabricNormal();
  const knitRough = fabricRoughness();
  const vinylNorm = plasticNormal();
  const skinNorm = skinNormal();
  const hairNorm = hairNormal();
  const hairRough = hairRoughness();
  const leathNorm = leatherNormal();
  const leathRough = leatherRoughness();
  const plushNorm = plushNormal();
  const plushRough = plushRoughness();
  const metalNorm = brushedMetalNormal();

  const isHeavy = p.hero === 'bouldo';
  const isKeeper = p.hero === 'finley';
  const isPlaymaker = p.hero === 'zappy';
  // Balanced, cohesive athletic builds around uniform ~1.0 stature
  const bodyScaleW = isHeavy ? 1.08 : isKeeper ? 1.04 : isPlaymaker ? 0.96 : 0.98;

  // ---- CORE CALIBRATED PBR MATERIALS ----
  // 1. Soft Pixar stylized skin (warm peach sheen + subtle micro-pore normal)
  const skinMat = regPbr(skinHex, {
    normalMap: skinNorm,
    normalScale: 0.14,
    roughness: 0.46,
    metalness: 0.0,
    sheen: 0.28,
    sheenRoughness: 0.72,
    sheenColor: 0xffb899,
    envMapIntensity: 0.75,
  });

  // Facial skin with baked subtle blush, warm nose bridge & soft eye-socket/chin AO
  const headSkinMat = regPbr(0xffffff, {
    map: getHeadSkinTexture(skinHex),
    normalMap: skinNorm,
    normalScale: 0.13,
    roughness: 0.46,
    metalness: 0.0,
    sheen: 0.30,
    sheenRoughness: 0.70,
    sheenColor: 0xffb899,
    envMapIntensity: 0.75,
  });

  // 2. Woven athletic fabric (jerseys, shorts, sleeves, socks)
  const teamFabricMat = regPbr(teamMainHex, {
    normalMap: knitNorm,
    normalScale: 0.30,
    roughnessMap: knitRough,
    roughness: 0.88,
    metalness: 0.0,
    sheen: 0.55,
    sheenRoughness: 0.78,
    sheenColor: teamSheenHex,
    envMapIntensity: 0.65,
  });

  const teamDarkFabricMat = regPbr(teamDarkHex, {
    normalMap: knitNorm,
    normalScale: 0.28,
    roughnessMap: knitRough,
    roughness: 0.88,
    metalness: 0.0,
    sheen: 0.48,
    sheenRoughness: 0.80,
    sheenColor: teamSheenHex,
    envMapIntensity: 0.62,
  });

  const jerseyMat = regPbr(0xffffff, {
    map: getJerseyTexture(p.team, p.hat, HERO_NUMBERS[p.hero]),
    normalMap: knitNorm,
    normalScale: 0.28,
    bumpMap: getJerseyBumpMap(isKeeper),
    bumpScale: 0.016,
    roughnessMap: knitRough,
    roughness: 0.86,
    metalness: 0.0,
    sheen: 0.55,
    sheenRoughness: 0.76,
    sheenColor: teamSheenHex,
    envMapIntensity: 0.68,
  });

  const accentFabricMat = regPbr(teamAccentHex, {
    normalMap: knitNorm,
    normalScale: 0.22,
    roughness: 0.76,
    metalness: 0.02,
    sheen: 0.42,
    sheenRoughness: 0.74,
    sheenColor: 0xfff8dc,
    envMapIntensity: 0.7,
  });

  const whiteFabricMat = regPbr(0xf9f8f4, {
    normalMap: knitNorm,
    normalScale: 0.24,
    roughnessMap: knitRough,
    roughness: 0.86,
    metalness: 0.0,
    sheen: 0.45,
    sheenRoughness: 0.78,
    sheenColor: 0xffffff,
    envMapIntensity: 0.65,
  });

  const darkTrimMat = regPbr(0x1e2636, {
    normalMap: leathNorm,
    normalScale: 0.22,
    roughness: 0.46,
    metalness: 0.08,
    clearcoat: 0.25,
    clearcoatRoughness: 0.35,
    envMapIntensity: 0.85,
  });

  // 3. Machined brushed brass / gold metal
  const brushedGoldMat = regPbr(0xf2b938, {
    normalMap: metalNorm,
    normalScale: 0.22,
    metalness: 0.88,
    roughness: 0.24,
    envMapIntensity: 1.45,
  });

  // 4. Supple pebble-grain clearcoat leather for athletic cleats
  const cleatMainHex = isHeavy
    ? p.team === 0
      ? 0xf5c83b
      : 0xeb9b12
    : isPlaymaker
      ? p.team === 0
        ? 0x16b8d8
        : 0xf03d62
      : isKeeper
        ? 0x2c394d
        : p.team === 0
          ? 0x2b95e8
          : 0xeb6721;
  const cleatTrimHex = isPlaymaker
    ? 0x99e030
    : isKeeper
      ? 0xf5c425
      : p.team === 0
        ? 0xf6cc43
        : 0xfff0c4;

  const cleatLeatherMat = regPbr(cleatMainHex, {
    normalMap: leathNorm,
    normalScale: 0.30,
    roughnessMap: leathRough,
    roughness: 0.38,
    metalness: 0.04,
    clearcoat: 0.58,
    clearcoatRoughness: 0.26,
    envMapIntensity: 1.05,
  });
  const cleatTrimMat = regPbr(cleatTrimHex, {
    normalMap: leathNorm,
    normalScale: 0.20,
    roughness: 0.32,
    metalness: 0.08,
    clearcoat: 0.62,
    clearcoatRoughness: 0.22,
    envMapIntensity: 1.1,
  });
  const rubberMidsoleMat = regPbr(0xf4f6f9, {
    normalMap: vinylNorm,
    normalScale: 0.14,
    roughness: 0.84,
    metalness: 0.0,
    envMapIntensity: 0.45,
  });
  const rubberOutsoleMat = regPbr(0x1b2230, {
    roughness: 0.86,
    metalness: 0.02,
    envMapIntensity: 0.4,
  });
  const metalStudMat = regPbr(0xcbd5e1, {
    normalMap: metalNorm,
    normalScale: 0.16,
    metalness: 0.84,
    roughness: 0.24,
    envMapIntensity: 1.35,
  });

  // 5. Plush velvet mascot hoodie fabric (used by BRAM dino suit)
  const dinoPlushMat = regPbr(teamMainHex, {
    normalMap: plushNorm,
    normalScale: 0.36,
    roughnessMap: plushRough,
    roughness: 0.88,
    metalness: 0.0,
    sheen: 0.86,
    sheenRoughness: 0.66,
    sheenColor: teamSheenHex,
    envMapIntensity: 0.58,
  });

  // =========================================================================
  // LEGS + SCULPTED KNEE-HIGH SOCKS + PBR LEATHER CLEATS WITH METALLIC STUDS
  // =========================================================================
  const makeLeg = (side: -1 | 1) => {
    const leg = new THREE.Group();
    leg.position.set(0, 0.76, side * 0.245 * bodyScaleW);

    // Sculpted shorts leg cuff + woven accent piping
    const shortCuff = addOutlinedMesh(leg, getShortThighGeo(isHeavy), teamDarkFabricMat, 1.0);
    shortCuff.position.y = -0.07;

    const cuffTrim = new THREE.Mesh(
      cachedGeo(isHeavy ? 'leg_short_trim_pbr_h' : 'leg_short_trim_pbr_s', () =>
        new THREE.TorusGeometry(isHeavy ? 0.205 : 0.184, 0.022, 8, 18),
      ),
      accentFabricMat,
    );
    cuffTrim.rotation.x = Math.PI / 2;
    cuffTrim.position.y = -0.18;
    leg.add(cuffTrim);

    // Sculpted athletic knee / lower thigh
    const knee = addOutlinedMesh(
      leg,
      cachedGeo(isHeavy ? 'leg_knee_pbr_h' : 'leg_knee_pbr_s', () =>
        new THREE.CapsuleGeometry(isHeavy ? 0.138 : 0.118, 0.11, 6, 16),
      ),
      isHeavy ? dinoPlushMat : skinMat,
      1.0,
    );
    knee.position.y = -0.24;

    // Sculpted athletic knee-high sock with natural calf curve
    const sock = addOutlinedMesh(leg, getSockCalfGeo(isHeavy), whiteFabricMat, 1.0);
    sock.position.y = -0.45;

    // Crisp woven double athletic sock bands below knee
    const bandGeo = cachedGeo(isHeavy ? 'sock_band_pbr_h' : 'sock_band_pbr_s', () =>
      new THREE.TorusGeometry(isHeavy ? 0.155 : 0.138, 0.018, 8, 18),
    );
    for (const dy of [-0.30, -0.365]) {
      const band = new THREE.Mesh(bandGeo, dy === -0.30 ? teamFabricMat : accentFabricMat);
      band.rotation.x = Math.PI / 2;
      band.position.y = dy;
      leg.add(band);
    }

    // Molded glossy polycarbonate shin-guard for KAZ (#01)
    if (isKeeper) {
      const guardMat = regPbr(0x283548, {
        normalMap: vinylNorm,
        normalScale: 0.16,
        roughness: 0.24,
        metalness: 0.08,
        clearcoat: 0.78,
        clearcoatRoughness: 0.16,
        envMapIntensity: 1.15,
      });
      const guard = addOutlinedMesh(
        leg,
        cachedGeo('keeper_shinguard_pbr', () => new THREE.CapsuleGeometry(0.084, 0.16, 6, 12)),
        guardMat,
        1.0,
        false,
      );
      guard.scale.set(0.55, 1.0, 1.15);
      guard.position.set(0.112, -0.44, 0);
    }

    // ---- PBR PEBBLE-GRAIN LEATHER FOOTBALL CLEAT (planted at y = -0.76 => world y = 0) ----
    const shoeGroup = new THREE.Group();
    shoeGroup.position.set(0.075, -0.66, 0);
    leg.add(shoeGroup);

    // Sculpted anatomical leather boot vamp + rounded toe-box
    const upper = addOutlinedMesh(shoeGroup, getCleatUpperGeo(), cleatLeatherMat, 1.0);
    upper.position.set(0.055, 0.036, 0);

    // High-top athletic knit ankle collar (RUEDA) or padded leather collar
    const ankleCollar = addOutlinedMesh(
      shoeGroup,
      cachedGeo(isPlaymaker ? 'cleat_hightop_pbr' : 'cleat_collar_pbr', () =>
        new THREE.CylinderGeometry(0.125, 0.148, isPlaymaker ? 0.17 : 0.095, 16),
      ),
      isPlaymaker ? cleatTrimMat : cleatLeatherMat,
      1.0,
      false,
    );
    ankleCollar.position.set(-0.07, isPlaymaker ? 0.115 : 0.082, 0);

    // Stitched contrast leather heel counter cup
    const heelCup = new THREE.Mesh(
      cachedGeo('cleat_heel_pbr', () => new THREE.SphereGeometry(0.142, 14, 10, -Math.PI * 0.5, Math.PI)),
      darkTrimMat,
    );
    heelCup.scale.set(0.92, 0.84, 1.06);
    heelCup.position.set(-0.068, 0.035, 0);
    shoeGroup.add(heelCup);

    // Raised sculpted athletic tongue + 3 crisp lace bars
    const tongue = new THREE.Mesh(
      cachedGeo('cleat_tongue_pbr', () => new THREE.CapsuleGeometry(0.032, 0.10, 5, 10)),
      cleatTrimMat,
    );
    tongue.scale.set(0.75, 1.0, 2.2);
    tongue.position.set(0.04, 0.125, 0);
    tongue.rotation.z = -0.38;
    shoeGroup.add(tongue);

    const lacesMergedGeo = mergeParts('cleat_laces_merged_pbr', () => {
      const parts: THREE.BufferGeometry[] = [];
      for (let li = 0; li < 3; li++) {
        const lg = new THREE.CapsuleGeometry(0.014, 0.12, 4, 6);
        lg.rotateX(Math.PI / 2);
        lg.translate(0.09 + li * 0.06, 0.132 - li * 0.024, 0);
        parts.push(lg);
      }
      return parts;
    });
    shoeGroup.add(new THREE.Mesh(lacesMergedGeo, whiteFabricMat));

    // Matte molded rubber midsole + dark cleated outsole + merged metallic cleat studs
    const midsole = addOutlinedMesh(
      shoeGroup,
      getCleatSoleGeo(0.55, 0.33, 0.062, 'cleat_midsole_pbr'),
      rubberMidsoleMat,
      1.0,
      false,
    );
    midsole.position.set(0.05, -0.054, 0);

    const outsole = new THREE.Mesh(
      getCleatSoleGeo(0.53, 0.31, 0.030, 'cleat_outsole_pbr'),
      rubberOutsoleMat,
    );
    outsole.position.set(0.05, -0.086, 0);
    shoeGroup.add(outsole);

    const studsMergedGeo = mergeParts('cleat_studs_merged_pbr', () => {
      const coords: [number, number][] = [
        [0.16, -0.085],
        [0.16, 0.085],
        [-0.10, -0.075],
        [-0.10, 0.075],
      ];
      return coords.map(([sx, sz]) => {
        const sg = new THREE.CylinderGeometry(0.026, 0.022, 0.032, 8);
        sg.translate(sx, -0.102, sz);
        return sg;
      });
    });
    shoeGroup.add(new THREE.Mesh(studsMergedGeo, metalStudMat));

    // Winged Power-Up Cleat Fin (flares bright metallic gold when Turbo / Bank Cleats active!)
    const wing = new THREE.Mesh(
      cachedGeo('cleat_wing', () => new THREE.ConeGeometry(0.16, 0.48, 5)),
      new THREE.MeshStandardMaterial({
        color: 0xffe45e,
        emissive: 0xf59e0b,
        emissiveIntensity: 0.75,
        metalness: 0.5,
        roughness: 0.25,
      }),
    );
    wing.rotation.z = Math.PI * 0.62;
    wing.position.set(-0.24, -0.58, side * 0.17);
    wing.visible = false;
    leg.add(wing);

    return { leg, wing };
  };

  const legLObj = makeLeg(-1);
  const legRObj = makeLeg(1);
  hipGroup.add(legLObj.leg, legRObj.leg);

  // =========================================================================
  // SCULPTED 24-SEG ATHLETIC TORSO + RIBBED COLLAR + SHORTS PELVIS
  // =========================================================================
  const torsoBuild = isHeavy ? 'heavy' : isKeeper ? 'keeper' : 'athletic';
  const torso = addOutlinedMesh(hipGroup, getTorsoGeo(torsoBuild), jerseyMat, 1.0);
  torso.position.y = 1.24;
  torso.scale.set(isHeavy ? 0.90 : 0.86, 1.02, isHeavy ? 1.12 : isKeeper ? 1.11 : 1.08);

  // Smooth sculpted neck connecting torso cleanly into jaw/skull base
  const neck = addOutlinedMesh(
    hipGroup,
    cachedGeo(isHeavy ? 'hero_neck_pbr_h' : 'hero_neck_pbr_s', () =>
      new THREE.CylinderGeometry(isHeavy ? 0.185 : 0.15, isHeavy ? 0.215 : 0.172, 0.24, 18),
    ),
    isHeavy ? dinoPlushMat : skinMat,
    1.0,
    false,
  );
  neck.position.y = 1.62;

  // Raised 3D ribbed athletic collar ring
  const collarRing = addOutlinedMesh(
    hipGroup,
    cachedGeo(isHeavy ? 'hero_collar_pbr_h' : 'hero_collar_pbr_s', () =>
      new THREE.TorusGeometry(isHeavy ? 0.23 : 0.195, 0.044, 10, 22),
    ),
    whiteFabricMat,
    1.0,
    false,
  );
  collarRing.rotation.x = Math.PI / 2;
  collarRing.rotation.y = 0.14;
  collarRing.position.set(0.02, 1.59, 0);

  // Sculpted athletic shorts pelvis + elastic waistband
  const shorts = addOutlinedMesh(hipGroup, getShortsPelvisGeo(isHeavy), teamDarkFabricMat, 1.0);
  shorts.position.y = 0.84;
  shorts.scale.set(0.90, 1.0, 1.08);

  const beltTrim = new THREE.Mesh(
    cachedGeo(isHeavy ? 'hero_belt_pbr_h' : 'hero_belt_pbr_s', () =>
      new THREE.TorusGeometry(isHeavy ? 0.37 : 0.325, 0.034, 10, 22),
    ),
    accentFabricMat,
  );
  beltTrim.rotation.x = Math.PI / 2;
  beltTrim.scale.set(0.94, 1.11, 1.0);
  beltTrim.position.y = 0.96;
  hipGroup.add(beltTrim);

  // =========================================================================
  // SCULPTED ARTICULATED ARMS + ROUNDED SHOULDERS + PBR HANDS / GAUNTLETS
  // =========================================================================
  const makeArm = (side: -1 | 1) => {
    const arm = new THREE.Group();
    arm.position.set(0, 1.44, side * (isHeavy ? 0.54 : isKeeper ? 0.50 : 0.46));

    // Rounded articulated shoulder cap + bell sleeve (zero gap during full swing!)
    const shoulderJoint = addOutlinedMesh(
      arm,
      cachedGeo(isHeavy ? 'hero_shjoint_h' : 'hero_shjoint_s', () =>
        new THREE.SphereGeometry(isHeavy ? 0.172 : 0.152, 16, 12),
      ),
      isHeavy ? dinoPlushMat : teamFabricMat,
      1.0,
      false,
    );
    shoulderJoint.position.set(0, 0.02, -side * 0.025);

    const sleeve = addOutlinedMesh(arm, getSleeveGeo(isHeavy), isHeavy ? dinoPlushMat : teamFabricMat, 1.0);
    sleeve.position.y = -0.05;

    const sleeveCuff = new THREE.Mesh(
      cachedGeo(isHeavy ? 'sleeve_cuff_pbr_h' : 'sleeve_cuff_pbr_s', () =>
        new THREE.TorusGeometry(isHeavy ? 0.162 : 0.145, 0.024, 8, 18),
      ),
      accentFabricMat,
    );
    sleeveCuff.rotation.x = Math.PI / 2;
    sleeveCuff.position.y = -0.155;
    arm.add(sleeveCuff);

    // Molded glossy keeper forearm/elbow guards for KAZ (#01)
    if (isKeeper) {
      const shPad = addOutlinedMesh(
        arm,
        cachedGeo('keeper_shpad_pbr', () => new THREE.SphereGeometry(0.185, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.56)),
        teamDarkFabricMat,
        1.0,
      );
      shPad.position.set(0, 0.025, side * 0.025);
      shPad.rotation.x = -side * 0.30;

      const elbowPad = addOutlinedMesh(
        arm,
        cachedGeo('keeper_elbow_pbr', () => new THREE.CapsuleGeometry(0.088, 0.08, 6, 12)),
        brushedGoldMat,
        1.0,
        false,
      );
      elbowPad.scale.set(0.85, 1.0, 0.85);
      elbowPad.position.set(-0.065, -0.24, side * 0.035);
    }

    // Tapered athletic forearm (long keeper sleeve on KAZ, plush dino sleeve on BRAM, warm PBR skin on NEVA & RUEDA)
    const forearmMat = isHeavy ? dinoPlushMat : isKeeper ? teamDarkFabricMat : skinMat;
    const limb = addOutlinedMesh(arm, getForearmGeo(isHeavy), forearmMat, 1.0);
    limb.position.y = -0.29;

    // Woven athletic wristband / sport tape (taped sport wrists on RUEDA)
    const bandMain = new THREE.Mesh(
      cachedGeo(isHeavy ? 'wrist_pbr_h' : 'wrist_pbr_s', () =>
        new THREE.CylinderGeometry(isHeavy ? 0.112 : 0.100, isHeavy ? 0.108 : 0.098, isPlaymaker ? 0.125 : 0.09, 16),
      ),
      isKeeper || isPlaymaker ? whiteFabricMat : accentFabricMat,
    );
    bandMain.position.y = -0.42;
    arm.add(bandMain);

    // ---- SCULPTED HANDS / STITCHED-LEATHER GOALIE GAUNTLETS / PLUSH PAWS ----
    const handGroup = new THREE.Group();
    handGroup.position.set(0.03, -0.54, 0);
    arm.add(handGroup);

    if (isKeeper) {
      // THICK SCULPTED STITCHED-LEATHER PADDED GOALIE GAUNTLETS WITH GOLD BUCKLE STRAPS!
      const gloveLeatherMat = regPbr(0xf5c425, {
        normalMap: leathNorm,
        normalScale: 0.34,
        roughnessMap: leathRough,
        roughness: 0.36,
        metalness: 0.03,
        clearcoat: 0.56,
        clearcoatRoughness: 0.26,
        envMapIntensity: 1.05,
      });
      const palmLatexMat = regPbr(0x1f2937, {
        normalMap: leathNorm,
        normalScale: 0.26,
        roughness: 0.72,
        metalness: 0.02,
        envMapIntensity: 0.55,
      });

      const cuff = addOutlinedMesh(
        handGroup,
        cachedGeo('kg_cuff_pbr', () => new THREE.CylinderGeometry(0.152, 0.138, 0.145, 16)),
        whiteFabricMat,
        1.0,
        false,
      );
      cuff.position.y = 0.095;

      // Brushed-gold buckle strap cinching wrist cuff
      const strap = new THREE.Mesh(
        cachedGeo('kg_strap_pbr', () => new THREE.TorusGeometry(0.148, 0.028, 8, 16)),
        brushedGoldMat,
      );
      strap.rotation.x = Math.PI / 2;
      strap.position.y = 0.09;
      handGroup.add(strap);

      const buckle = new THREE.Mesh(
        cachedGeo('kg_buckle_pbr', () => new THREE.BoxGeometry(0.075, 0.068, 0.055)),
        brushedGoldMat,
      );
      buckle.position.set(0.03, 0.09, side * 0.145);
      handGroup.add(buckle);

      // Oversized sculpted padded leather gauntlet palm/backhand
      const mitt = addOutlinedMesh(
        handGroup,
        cachedGeo('kg_mitt_pbr', () => new THREE.SphereGeometry(0.22, 18, 14)),
        gloveLeatherMat,
        1.0,
      );
      mitt.scale.set(1.12, 1.18, 0.78);
      mitt.position.set(0.04, -0.05, 0);

      // Padded ribbed knuckle guard + textured dark latex grip palm
      const knuckle = new THREE.Mesh(
        cachedGeo('kg_knuckle_pbr', () => new THREE.CapsuleGeometry(0.058, 0.17, 6, 12)),
        brushedGoldMat,
      );
      knuckle.rotation.x = Math.PI / 2;
      knuckle.position.set(0.06, -0.04, side * 0.148);
      handGroup.add(knuckle);

      const grip = new THREE.Mesh(
        cachedGeo('kg_palm_pbr', () => new THREE.SphereGeometry(0.18, 14, 10)),
        palmLatexMat,
      );
      grip.scale.set(0.95, 1.05, 0.34);
      grip.position.set(0.05, -0.05, -side * 0.128);
      handGroup.add(grip);

      const thumb = addOutlinedMesh(
        handGroup,
        cachedGeo('kg_thumb_pbr', () => new THREE.CapsuleGeometry(0.082, 0.125, 6, 12)),
        gloveLeatherMat,
        1.0,
        false,
      );
      thumb.position.set(0.19, 0.01, -side * 0.075);
      thumb.rotation.z = -0.60;
    } else if (isHeavy) {
      // PLUSH VELVET DINO PAWS WITH SATIN IVORY CLAWS FOR BRAM!
      const clawMat = regPbr(0xfefcf5, {
        roughness: 0.24,
        metalness: 0.02,
        clearcoat: 0.72,
        clearcoatRoughness: 0.18,
        envMapIntensity: 1.05,
      });
      const paw = addOutlinedMesh(handGroup, getSculptedHandGeo(), dinoPlushMat, 1.0);
      paw.scale.setScalar(1.32);

      const thumb = addOutlinedMesh(
        handGroup,
        cachedGeo('dino_thumb_pbr', () => new THREE.CapsuleGeometry(0.062, 0.075, 6, 10)),
        dinoPlushMat,
        1.0,
        false,
      );
      thumb.position.set(0.13, 0.04, -side * 0.09);
      thumb.rotation.z = -0.58;

      const clawsMergedGeo = mergeParts('dino_claws_merged_pbr', () =>
        [-0.072, 0, 0.072].map((cz) => {
          const cg = new THREE.ConeGeometry(0.036, 0.11, 10);
          cg.rotateZ(-Math.PI * 0.58);
          cg.translate(0.165, -0.05, cz);
          return cg;
        }),
      );
      handGroup.add(new THREE.Mesh(clawsMergedGeo, clawMat));
    } else {
      // SCULPTED ATHLETIC HANDS WITH THUMB & FINGER CONTOUR (+ FINGERLESS SPORT GLOVES FOR RUEDA)
      const palm = addOutlinedMesh(
        handGroup,
        getSculptedHandGeo(),
        isPlaymaker ? darkTrimMat : skinMat,
        1.0,
      );
      palm.scale.setScalar(1.06);

      if (isPlaymaker) {
        const tips = new THREE.Mesh(
          cachedGeo('fg_tips_pbr', () => new THREE.SphereGeometry(0.098, 12, 10)),
          skinMat,
        );
        tips.scale.set(0.96, 0.68, 0.78);
        tips.position.set(0.02, -0.088, 0);
        handGroup.add(tips);
      }

      const thumb = addOutlinedMesh(
        handGroup,
        cachedGeo('hand_thumb_pbr', () => new THREE.CapsuleGeometry(0.046, 0.065, 6, 10)),
        skinMat,
        1.0,
        false,
      );
      thumb.position.set(0.10, 0.032, -side * 0.062);
      thumb.rotation.z = -0.6;
    }

    return arm;
  };

  const leftArm = makeArm(-1);
  const rightArm = makeArm(1);
  hipGroup.add(leftArm, rightArm);

  // =========================================================================
  // EXPRESSIVE SCULPTED PIXAR PBR HEAD & MULTI-LAYERED FACE
  // =========================================================================
  const headGroup = new THREE.Group();
  headGroup.position.set(0, 1.94, 0);
  headGroup.rotation.z = 0.09;
  hipGroup.add(headGroup);

  const headScale = isHeavy ? 1.03 : 1.0;
  const headR = 0.52 * headScale;

  const headMesh = addOutlinedMesh(headGroup, getSculptedHeadGeo(), headSkinMat, 1.0);
  headMesh.scale.set(0.96 * headScale, 1.0 * headScale, 1.08 * headScale);

  // Sculpted curved ears with recessed inner helix (visible on NEVA & KAZ; tucked in hoods on BRAM/RUEDA)
  if (!isHeavy && !isPlaymaker) {
    const earGeo = cachedGeo('hero_ear_pbr', () => new THREE.SphereGeometry(0.112, 14, 12));
    const earRimGeo = cachedGeo('hero_ear_rim_pbr', () => new THREE.TorusGeometry(0.072, 0.026, 8, 14, Math.PI * 1.45));
    const earInnerMat = regPbr(skinHex, {
      normalMap: skinNorm,
      normalScale: 0.12,
      roughness: 0.55,
      sheen: 0.25,
      sheenColor: 0xff9d80,
      envMapIntensity: 0.6,
    });
    earInnerMat.color.multiplyScalar(0.76);

    for (const sz of [-1, 1]) {
      const ear = new THREE.Mesh(earGeo, earInnerMat);
      ear.scale.set(0.55, 1.04, 0.44);
      ear.position.set(-0.04, -0.02, sz * (headR * 1.05));
      headGroup.add(ear);

      const helix = new THREE.Mesh(earRimGeo, skinMat);
      helix.rotation.y = sz > 0 ? 0 : Math.PI;
      helix.rotation.z = -0.35;
      helix.scale.set(0.85, 1.15, 0.8);
      helix.position.set(-0.04, -0.015, sz * (headR * 1.07));
      headGroup.add(helix);
    }
  }

  // Cute sculpted 3D contoured Pixar nose projecting forward with soft upward tilt
  const nose = new THREE.Mesh(getSculptedNoseGeo(), skinMat);
  nose.rotation.z = -Math.PI / 2 + 0.20;
  nose.position.set(headR * 0.90, -0.052, 0);
  headGroup.add(nose);

  // ---- GLOSSY WET-CORNEA EYES OVER PAINTED HIGH-RES RADIAL IRIS TEXTURE ----
  const eyesNormal = new THREE.Group();
  const eyeMat = new THREE.MeshPhysicalMaterial({
    map: getEyeTexture(p.hero, HERO_IRIS_HEX[p.hero], 56, false),
    roughness: 0.04,
    metalness: 0.0,
    clearcoat: 1.0,
    clearcoatRoughness: 0.02,
    envMapIntensity: 1.65,
  });
  const lashMat = regPbr(0x161d2e, { roughness: 0.52, metalness: 0.02, envMapIntensity: 0.6 });

  const eyeballGeo = cachedGeo('eye_ball_pbr', () => new THREE.SphereGeometry(0.146, 20, 16));
  const upperLidGeo = cachedGeo('eye_upper_lid_pbr', () => {
    const g = new THREE.TorusGeometry(0.145, 0.024, 8, 16, Math.PI * 1.06);
    g.rotateZ(-Math.PI * 0.03);
    return g;
  });
  const lowerLidGeo = cachedGeo('eye_lower_lid_pbr', () => {
    const g = new THREE.TorusGeometry(0.142, 0.017, 6, 14, Math.PI * 0.82);
    g.rotateZ(-Math.PI * 0.91);
    return g;
  });

  for (const sz of [-1, 1]) {
    const eyeG = new THREE.Group();
    eyeG.position.set(headR * 0.835, 0.055 * headScale, sz * 0.195 * headScale);
    eyeG.rotation.y = -sz * 0.24;

    // Single glossy wet-cornea eyeball with painted sclera, limbal ring, radial iris fibers & catchlights!
    const eyeball = new THREE.Mesh(eyeballGeo, eyeMat);
    eyeball.scale.set(0.48, 1.12, 0.96);

    // Sculpted upper lash arc + symmetric lower eyelid cheek rim hugging eyeball organically
    const lash = new THREE.Mesh(upperLidGeo, lashMat);
    lash.rotation.y = Math.PI / 2;
    lash.scale.set(0.96, 1.12, 0.72);
    lash.position.set(0.028, 0.018, 0);

    const lowerLid = new THREE.Mesh(lowerLidGeo, skinMat);
    lowerLid.rotation.y = Math.PI / 2;
    lowerLid.scale.set(0.96, 1.08, 0.65);
    lowerLid.position.set(0.024, -0.012, 0);

    eyeG.add(eyeball, lash, lowerLid);
    eyesNormal.add(eyeG);
  }
  headGroup.add(eyesNormal);

  // Dizzy X-Eyes shown during KO tumble or Stumble
  const eyesDizzy = new THREE.Group();
  const xMat = regPbr(0x111827, { roughness: 0.45 });
  const xBarGeo = cachedGeo('eye_xbar', () => new THREE.BoxGeometry(0.045, 0.22, 0.054));
  const dizzyX = isPlaymaker ? headR * 1.24 : headR * 0.98;
  for (const sz of [-1, 1]) {
    const bar1 = new THREE.Mesh(xBarGeo, xMat);
    bar1.rotation.x = Math.PI / 4;
    bar1.position.set(dizzyX, 0.055 * headScale, sz * 0.19 * headScale);
    const bar2 = new THREE.Mesh(xBarGeo, xMat);
    bar2.rotation.x = -Math.PI / 4;
    bar2.position.set(dizzyX, 0.055 * headScale, sz * 0.19 * headScale);
    eyesDizzy.add(bar1, bar2);
  }
  eyesDizzy.visible = false;
  headGroup.add(eyesDizzy);

  // Sculpted Expressive Curved Eyebrows with subtle hair strand normal!
  const browColor = isKeeper ? 0x4c2a17 : isHeavy ? 0x1e2436 : 0x1e2538;
  const browMat = regPbr(browColor, {
    normalMap: hairNorm,
    normalScale: 0.32,
    roughness: 0.50,
    sheen: 0.45,
    sheenRoughness: 0.55,
    sheenColor: isKeeper ? 0x8a5230 : 0x5c6f9c,
    envMapIntensity: 0.8,
  });
  const browGeo = getSculptedBrowGeo();
  const browL = new THREE.Mesh(browGeo, browMat);
  browL.rotation.x = Math.PI / 2;
  browL.position.set(headR * 0.91, 0.242 * headScale, -0.19 * headScale);
  headGroup.add(browL);

  const browR = new THREE.Mesh(browGeo, browMat);
  browR.rotation.x = Math.PI / 2;
  browR.position.set(headR * 0.91, 0.242 * headScale, 0.19 * headScale);
  headGroup.add(browR);

  // Expressive Sculpted Pixar Grin (recessed warm cavity + pearly enamel teeth + soft tongue)
  const mouthGroup = new THREE.Group();
  mouthGroup.position.set(headR * 0.915, -0.175 * headScale, 0);
  mouthGroup.rotation.y = Math.PI / 2;
  mouthGroup.rotation.x = 0.18;

  const mouthCavity = new THREE.Mesh(
    getSmileShapeGeo('mouth_cav_pbr', 0.245, 0.148, 0.052),
    regPbr(0x4b1224, { roughness: 0.65, envMapIntensity: 0.3 }),
  );
  const teethMat = regPbr(0xfdfeff, {
    roughness: 0.16,
    metalness: 0.0,
    clearcoat: 0.72,
    clearcoatRoughness: 0.12,
    envMapIntensity: 1.1,
  });
  const teeth = new THREE.Mesh(
    cachedGeo('mouth_teeth_pbr', () => new THREE.CapsuleGeometry(0.028, 0.145, 6, 10)),
    teethMat,
  );
  teeth.rotation.z = Math.PI / 2;
  teeth.scale.set(1.0, 1.0, 0.72);
  teeth.position.set(0, 0.032, 0.022);

  const tongue = new THREE.Mesh(
    cachedGeo('mouth_tongue_pbr', () => new THREE.SphereGeometry(0.056, 10, 8)),
    regPbr(0xe86277, { roughness: 0.35, clearcoat: 0.35, clearcoatRoughness: 0.3, envMapIntensity: 0.7 }),
  );
  tongue.scale.set(1.22, 0.52, 0.38);
  tongue.position.set(0, -0.042, 0.022);

  mouthGroup.add(mouthCavity, teeth, tongue);
  headGroup.add(mouthGroup);

  // =========================================================================
  // SHOW-STOPPING PBR HERO COSTUMES & ACCESSORIES
  // =========================================================================
  let propTail: THREE.Object3D | undefined;

  if (p.hero === 'blaze') {
    // =======================================================================
    // NEVA (#07 Aviator Striker) — Layered Glossy Hair w/ Strand Normals,
    // Woven Orange Sweatband, Brushed Brass & Reflective Sky-Glass Aviator
    // Goggles, Flowing Woven Golden Scarf!
    // =======================================================================
    const hairMat = regPbr(0x212945, {
      normalMap: hairNorm,
      normalScale: 0.44,
      roughnessMap: hairRough,
      roughness: 0.44,
      metalness: 0.03,
      sheen: 0.62,
      sheenRoughness: 0.40,
      sheenColor: 0x627cc4,
      envMapIntensity: 0.95,
    });
    const hairHiMat = regPbr(0x2d385e, {
      normalMap: hairNorm,
      normalScale: 0.44,
      roughnessMap: hairRough,
      roughness: 0.40,
      metalness: 0.04,
      sheen: 0.68,
      sheenRoughness: 0.36,
      sheenColor: 0x7c9ae8,
      envMapIntensity: 1.05,
    });

    const hairCap = addOutlinedMesh(
      headGroup,
      cachedGeo('neva_hair_cap_pbr', () => new THREE.SphereGeometry(0.555, 22, 16, 0, Math.PI * 2, 0, Math.PI * 0.48)),
      hairMat,
      1.0,
    );
    hairCap.scale.set(0.98, 1.02, 1.1);
    hairCap.rotation.z = 0.56;
    hairCap.position.set(-0.03, 0.02, 0);

    // Sculpted sideburns + 9 Layered Sweeping Anime Hair Locks merged into 2 crisp material passes
    const bigLock = getCurvedHairLockGeo('neva_lock_big_pbr', 0.56, 0.165, 0.24);
    const medLock = getCurvedHairLockGeo('neva_lock_med_pbr', 0.44, 0.135, 0.18);
    const bangLock = getCurvedHairLockGeo('neva_lock_bang_pbr', 0.34, 0.105, 0.12);
    const sbGeo = getCurvedHairLockGeo('neva_sb_pbr', 0.28, 0.072, 0.05);

    const lockPlacements: [THREE.BufferGeometry, number, number, number, number, number, number, boolean][] = [
      [bigLock, -0.04, 0.62, 0, 0.46, 0, 0, true],
      [bigLock, -0.22, 0.56, -0.22, 0.72, 0.28, -0.18, false],
      [bigLock, -0.22, 0.56, 0.22, 0.72, -0.28, 0.18, false],
      [bigLock, -0.44, 0.38, 0, 1.18, 0, 0, true],
      [medLock, -0.46, 0.18, -0.24, 1.46, 0.35, -0.24, false],
      [medLock, -0.46, 0.18, 0.24, 1.46, -0.35, 0.24, false],
      [bangLock, 0.18, 0.56, -0.16, 0.14, 0.24, -0.16, true],
      [bangLock, 0.18, 0.56, 0.16, 0.14, -0.24, 0.16, false],
      [bangLock, 0.24, 0.53, 0, 0.05, 0, 0, true],
      [sbGeo, 0.14, 0.02, -0.485, Math.PI + 0.28, 0, -0.14, false],
      [sbGeo, 0.14, 0.02, 0.485, Math.PI + 0.28, 0, 0.14, false],
    ];
    const buildLockBatch = (key: string, wantHi: boolean) =>
      mergeParts(key, () => {
        const mat4 = new THREE.Matrix4();
        const euler = new THREE.Euler();
        const pos = new THREE.Vector3();
        const scl = new THREE.Vector3(1, 1, 1);
        const quat = new THREE.Quaternion();
        const parts: THREE.BufferGeometry[] = [];
        for (const [geo, x, y, z, rz, ry, rx, hi] of lockPlacements) {
          if (hi !== wantHi) continue;
          const cl = geo.clone();
          euler.set(rx, ry, rz);
          quat.setFromEuler(euler);
          pos.set(x, y, z);
          mat4.compose(pos, quat, scl);
          cl.applyMatrix4(mat4);
          parts.push(cl);
        }
        return parts;
      });
    addOutlinedMesh(headGroup, buildLockBatch('neva_locks_base_merged', false), hairMat, 1.0);
    addOutlinedMesh(headGroup, buildLockBatch('neva_locks_hi_merged', true), hairHiMat, 1.0);

    // Woven Athletic Orange Sweatband
    const headbandMat = regPbr(0xff7619, {
      normalMap: knitNorm,
      normalScale: 0.34,
      roughnessMap: knitRough,
      roughness: 0.86,
      sheen: 0.55,
      sheenRoughness: 0.72,
      sheenColor: 0xffba78,
      envMapIntensity: 0.6,
    });
    const hb = addOutlinedMesh(
      headGroup,
      cachedGeo('neva_hb_pbr', () => new THREE.TorusGeometry(0.515, 0.060, 10, 26)),
      headbandMat,
      1.0,
      false,
    );
    hb.rotation.x = Math.PI / 2;
    hb.rotation.y = 0.20;
    hb.scale.set(1.0, 1.08, 1.0);
    hb.position.set(0.0, 0.24, 0);

    // Machined Brushed-Brass Aviator Goggles + Reflective Cyan Clearcoat Glass Lenses!
    const brassMat = regPbr(0xdba23b, {
      normalMap: metalNorm,
      normalScale: 0.24,
      metalness: 0.88,
      roughness: 0.24,
      envMapIntensity: 1.5,
    });
    const lensGlassMat = regPbr(0x28c7fa, {
      metalness: 0.15,
      roughness: 0.06,
      clearcoat: 1.0,
      clearcoatRoughness: 0.05,
      emissive: 0x0a5b7a,
      emissiveIntensity: 0.22,
      envMapIntensity: 1.85,
    });

    const gogStrap = new THREE.Mesh(
      cachedGeo('neva_gog_strap_pbr', () => new THREE.TorusGeometry(0.525, 0.040, 8, 24)),
      darkTrimMat,
    );
    gogStrap.rotation.x = Math.PI / 2;
    gogStrap.rotation.y = 0.26;
    gogStrap.scale.set(1.0, 1.08, 1.0);
    gogStrap.position.set(-0.02, 0.34, 0);
    headGroup.add(gogStrap);

    const bridge = new THREE.Mesh(
      cachedGeo('neva_bridge_pbr', () => new THREE.BoxGeometry(0.085, 0.068, 0.14)),
      brassMat,
    );
    bridge.position.set(0.44, 0.37, 0);
    bridge.rotation.z = -0.25;
    headGroup.add(bridge);

    const gogRimGeo = cachedGeo('neva_gog_rim_pbr', () => new THREE.CylinderGeometry(0.165, 0.175, 0.135, 20));
    const gogBezelGeo = cachedGeo('neva_gog_bezel_pbr', () => new THREE.TorusGeometry(0.155, 0.028, 10, 20));
    const gogLensGeo = cachedGeo('neva_gog_lens_pbr', () =>
      new THREE.SphereGeometry(0.142, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.5),
    );

    for (const sz of [-1, 1]) {
      const gog = new THREE.Group();
      gog.position.set(0.39, 0.375, sz * 0.195);
      gog.rotation.y = -sz * 0.24;
      gog.rotation.z = -0.26;

      const rim = new THREE.Mesh(gogRimGeo, brassMat);
      rim.rotation.z = Math.PI / 2;

      const bezel = new THREE.Mesh(gogBezelGeo, brushedGoldMat);
      bezel.rotation.y = Math.PI / 2;
      bezel.position.x = 0.068;

      const lens = new THREE.Mesh(gogLensGeo, lensGlassMat);
      lens.rotation.z = -Math.PI / 2;
      lens.scale.set(1.0, 0.58, 1.0);
      lens.position.x = 0.052;

      gog.add(rim, bezel, lens);
      headGroup.add(gog);
    }

    // Flowing Woven Golden Scarf with Stitched Trim!
    const scarfMat = regPbr(0xf5c831, {
      normalMap: knitNorm,
      normalScale: 0.34,
      roughnessMap: knitRough,
      roughness: 0.84,
      sheen: 0.62,
      sheenRoughness: 0.72,
      sheenColor: 0xfff3b0,
      envMapIntensity: 0.65,
    });
    const scarfCollar = addOutlinedMesh(
      hipGroup,
      cachedGeo('neva_scarf_col_pbr', () => new THREE.TorusGeometry(0.31, 0.098, 12, 22)),
      scarfMat,
      1.0,
    );
    scarfCollar.rotation.x = Math.PI / 2;
    scarfCollar.position.set(0.01, 1.56, 0);

    const scarfTail = new THREE.Group();
    scarfTail.position.set(-0.30, 1.53, 0);
    const ribbon = addOutlinedMesh(scarfTail, getScarfRibbonGeo(), scarfMat, 1.0);
    ribbon.position.set(0, 0, 0);

    const tailHem = new THREE.Mesh(
      cachedGeo('neva_scarf_hem_pbr', () => new THREE.BoxGeometry(0.09, 0.088, 0.255)),
      teamDarkFabricMat,
    );
    tailHem.position.set(-0.72, -0.17, 0);
    tailHem.rotation.z = 0.28;
    scarfTail.add(tailHem);

    hipGroup.add(scarfTail);
    propTail = scarfTail;
  } else if (p.hero === 'bouldo') {
    // =======================================================================
    // BRAM (#99 Dino Enforcer) — Sturdy Athletic Frame in Plush Quilted Velvet
    // Dino-Mascot Hoodie, Glossy Glass Dino Hood Eyes, Satin Dorsal Spines,
    // Stitched Cream Quilted Belly, Smooth Curved Dino Tail!
    // =======================================================================
    const spineMat = regPbr(p.team === 0 ? 0xa855f7 : 0xf5c528, {
      normalMap: vinylNorm,
      normalScale: 0.14,
      roughness: 0.28,
      metalness: 0.08,
      clearcoat: 0.65,
      clearcoatRoughness: 0.18,
      emissive: p.team === 0 ? 0x6b21a8 : 0x92400e,
      emissiveIntensity: 0.22,
      envMapIntensity: 1.15,
    });
    const bellyMat = regPbr(0xfbf0cc, {
      normalMap: plushNorm,
      normalScale: 0.34,
      roughnessMap: plushRough,
      roughness: 0.86,
      sheen: 0.65,
      sheenRoughness: 0.72,
      sheenColor: 0xfffbeb,
      envMapIntensity: 0.58,
    });

    // Stitched Cream Quilted Belly Panel
    const bellyPlate = addOutlinedMesh(
      hipGroup,
      cachedGeo('dino_belly_pbr', () => new THREE.SphereGeometry(0.35, 18, 14)),
      bellyMat,
      1.0,
      false,
    );
    bellyPlate.scale.set(0.34, 1.06, 0.88);
    bellyPlate.position.set(0.38, 1.15, 0);

    // Subtle quilted belly horizontal seams (symmetric flush arc, single draw call)
    const seamsMergedGeo = mergeParts('dino_seams_merged_pbr', () =>
      [1.32, 1.16, 1.00].map((sy) => {
        const sg = new THREE.TorusGeometry(0.312, 0.012, 6, 16, Math.PI * 0.76);
        sg.rotateZ(-Math.PI * 0.38);
        sg.scale(0.39, 1.0, 1.0);
        sg.rotateX(Math.PI / 2);
        sg.translate(0.38, sy, 0);
        return sg;
      }),
    );
    hipGroup.add(new THREE.Mesh(seamsMergedGeo, darkTrimMat));

    // Plush Velvet Dino Hoodie Shell wrapping cleanly around BRAM's sculpted PBR face
    const hoodShell = addOutlinedMesh(
      headGroup,
      cachedGeo('dino_hood_pbr', () =>
        new THREE.SphereGeometry(0.60, 24, 16, 0, Math.PI * 2, 0, Math.PI * 0.62),
      ),
      dinoPlushMat,
      1.0,
    );
    hoodShell.scale.set(1.04, 1.02, 1.12);
    hoodShell.rotation.z = Math.PI / 2 - 0.12;
    hoodShell.position.set(-0.05, 0.03, 0);

    // Rolled plush hood rim framing face cleanly
    const hoodRim = addOutlinedMesh(
      headGroup,
      cachedGeo('dino_hood_rim_pbr', () => new THREE.TorusGeometry(0.505, 0.084, 12, 24)),
      dinoPlushMat,
      1.0,
      false,
    );
    hoodRim.rotation.y = Math.PI / 2;
    hoodRim.scale.set(1.11, 1.02, 1.0);
    hoodRim.position.set(0.17, 0.01, 0);

    // Sculpted plush overhanging dino snout + nostrils + glossy ivory fangs (above brow!)
    const snoutMain = addOutlinedMesh(
      headGroup,
      cachedGeo('dino_snout_pbr', () => new THREE.CapsuleGeometry(0.22, 0.27, 10, 18)),
      dinoPlushMat,
      1.0,
    );
    snoutMain.rotation.z = Math.PI / 2;
    snoutMain.scale.set(0.74, 1.0, 1.34);
    snoutMain.position.set(0.44, 0.46, 0);

    const nosGeo = cachedGeo('dino_nostril_pbr', () => new THREE.SphereGeometry(0.05, 10, 8));
    for (const sz of [-1, 1]) {
      const nos = new THREE.Mesh(nosGeo, darkTrimMat);
      nos.scale.set(0.65, 0.72, 1.0);
      nos.position.set(0.68, 0.52, sz * 0.14);
      headGroup.add(nos);
    }

    const fangMat = regPbr(0xfefcf5, {
      roughness: 0.22,
      clearcoat: 0.72,
      clearcoatRoughness: 0.16,
      envMapIntensity: 1.05,
    });
    const fangsMergedGeo = mergeParts('dino_fangs_merged_pbr', () => {
      const specs: [number, number, number][] = [
        [0.60, -0.21, 1.0],
        [0.64, -0.075, 0.78],
        [0.64, 0.075, 0.78],
        [0.60, 0.21, 1.0],
      ];
      return specs.map(([fx, fz, sc]) => {
        const fg = new THREE.ConeGeometry(0.05 * sc, 0.135 * sc, 10);
        fg.rotateZ(Math.PI + 0.08);
        fg.translate(fx, 0.32, fz);
        return fg;
      });
    });
    headGroup.add(new THREE.Mesh(fangsMergedGeo, fangMat));

    // Glossy Glass Dino-Hood Eyes (1 painted wet-clearcoat dome per eye!)
    const dinoEyeMat = new THREE.MeshPhysicalMaterial({
      map: getEyeTexture('dino_hood', p.team === 0 ? '#facc15' : '#38bdf8', 64, true),
      roughness: 0.05,
      metalness: 0.0,
      clearcoat: 1.0,
      clearcoatRoughness: 0.03,
      envMapIntensity: 1.6,
    });
    const hoodEyePodGeo = cachedGeo('dino_eye_pod_pbr', () => new THREE.SphereGeometry(0.18, 16, 12));
    const hoodEyeDomeGeo = cachedGeo('dino_eye_dome_pbr', () => new THREE.SphereGeometry(0.142, 16, 12));

    for (const sz of [-1, 1]) {
      const pod = addOutlinedMesh(headGroup, hoodEyePodGeo, dinoPlushMat, 1.0, false);
      pod.scale.set(1.12, 1.04, 0.94);
      pod.position.set(0.22, 0.63, sz * 0.24);

      const eyeDome = new THREE.Mesh(hoodEyeDomeGeo, dinoEyeMat);
      eyeDome.position.set(0.35, 0.65, sz * 0.25);
      eyeDome.rotation.y = -sz * 0.14;
      headGroup.add(eyeDome);
    }

    // Satin Sculpted Dorsal Dino Spines merged into 2 clean batches (head + back)!
    const spineBig = getDinoSpineGeo('dino_spine_big_pbr', 0.33, 0.23, 0.078);
    const spineMed = getDinoSpineGeo('dino_spine_med_pbr', 0.25, 0.19, 0.068);
    const buildSpineBatch = (key: string, specs: [THREE.BufferGeometry, number, number, number][]) =>
      mergeParts(key, () =>
        specs.map(([geo, x, y, rz]) => {
          const cl = geo.clone();
          cl.rotateZ(rz);
          cl.translate(x, y, 0);
          return cl;
        }),
      );
    addOutlinedMesh(
      headGroup,
      buildSpineBatch('dino_spines_head_merged', [
        [spineMed, 0.02, 0.70, -0.08],
        [spineBig, -0.27, 0.63, 0.48],
        [spineBig, -0.52, 0.39, 1.02],
      ]),
      spineMat,
      1.0,
    );
    addOutlinedMesh(
      hipGroup,
      buildSpineBatch('dino_spines_body_merged', [
        [spineBig, -0.49, 1.43, 1.38],
        [spineBig, -0.52, 1.12, 1.50],
        [spineMed, -0.48, 0.85, 1.58],
      ]),
      spineMat,
      1.0,
    );

    // Smooth Curved Tapering Plush Dino Tail + Mini Satin Dorsal Fins
    const tailG = new THREE.Group();
    tailG.position.set(-0.42, 0.88, 0);
    addOutlinedMesh(tailG, getDinoTailGeo(), dinoPlushMat, 1.0);

    const tailSpine = getDinoSpineGeo('dino_spine_tail_pbr', 0.16, 0.125, 0.05);
    for (const [tx, ty, rz] of [
      [-0.24, 0.17, 0.14],
      [-0.56, 0.14, -0.10],
    ] as [number, number, number][]) {
      const ts = new THREE.Mesh(tailSpine, spineMat);
      ts.position.set(tx, ty, 0);
      ts.rotation.z = rz;
      tailG.add(ts);
    }

    hipGroup.add(tailG);
    propTail = tailG;
  } else if (p.hero === 'zappy') {
    // =======================================================================
    // RUEDA (#10 Frog Playmaker) — Tactile Fleece Frog Hoodie, Smooth Stitched
    // Ear-Eye Pods w/ Glossy Frog Eyes, Woven Drawstrings w/ Metallic Gold
    // Aglets, Metallic-Framed Reflective Iridescent Retro Visor Sunglasses!
    // =======================================================================
    const frogFleeceMat = regPbr(p.team === 0 ? 0x0ea5e9 : 0xec3f5d, {
      normalMap: plushNorm,
      normalScale: 0.36,
      roughnessMap: plushRough,
      roughness: 0.88,
      metalness: 0.0,
      sheen: 0.84,
      sheenRoughness: 0.68,
      sheenColor: p.team === 0 ? 0x7dd3fc : 0xffa6b8,
      envMapIntensity: 0.58,
    });
    const frogLiningMat = regPbr(p.team === 0 ? 0x4ade80 : 0xfacc15, {
      normalMap: plushNorm,
      normalScale: 0.28,
      roughness: 0.84,
      sheen: 0.70,
      sheenRoughness: 0.70,
      sheenColor: 0xf0fff4,
      envMapIntensity: 0.58,
    });
    const frogEyeMat = new THREE.MeshPhysicalMaterial({
      map: getEyeTexture('frog_hood', '#111827', 64, true),
      roughness: 0.04,
      metalness: 0.0,
      clearcoat: 1.0,
      clearcoatRoughness: 0.02,
      envMapIntensity: 1.65,
    });
    const frogBlushMat = regPbr(0xff8fab, { roughness: 0.82, sheen: 0.5, sheenColor: 0xffd1dc, envMapIntensity: 0.5 });

    // Tactile Fleece Frog Hoodie wrapping cleanly around RUEDA's face
    const hood = addOutlinedMesh(
      headGroup,
      cachedGeo('frog_hood_pbr', () =>
        new THREE.SphereGeometry(0.585, 24, 16, 0, Math.PI * 2, 0, Math.PI * 0.61),
      ),
      frogFleeceMat,
      1.0,
    );
    hood.scale.set(1.0, 1.02, 1.12);
    hood.rotation.z = Math.PI / 2 - 0.14;
    hood.position.set(-0.04, 0.03, 0);

    const hoodCuff = addOutlinedMesh(
      headGroup,
      cachedGeo('frog_hood_rim_pbr', () => new THREE.TorusGeometry(0.50, 0.070, 12, 24)),
      frogFleeceMat,
      1.0,
      false,
    );
    hoodCuff.rotation.y = Math.PI / 2;
    hoodCuff.scale.set(1.12, 1.02, 1.0);
    hoodCuff.position.set(0.16, 0.0, 0);

    const hoodLining = new THREE.Mesh(
      cachedGeo('frog_lining_pbr', () => new THREE.TorusGeometry(0.462, 0.036, 8, 22)),
      frogLiningMat,
    );
    hoodLining.rotation.y = Math.PI / 2;
    hoodLining.scale.set(1.10, 1.0, 1.0);
    hoodLining.position.set(0.20, 0.0, 0);
    headGroup.add(hoodLining);

    // Smooth Stitched Ear-Like Frog Eye Pods + Glossy Wet-Clearcoat Frog Eyes!
    const fPodGeo = cachedGeo('frog_pod_pbr', () => new THREE.SphereGeometry(0.22, 18, 14));
    const fEyeGeo = cachedGeo('frog_eye_pbr', () => new THREE.SphereGeometry(0.156, 18, 14));
    const fBlushGeo = cachedGeo('frog_blush_pbr', () => new THREE.SphereGeometry(0.062, 10, 8));

    for (const sz of [-1, 1]) {
      const pod = addOutlinedMesh(headGroup, fPodGeo, frogFleeceMat, 1.0);
      pod.position.set(0.09, 0.56, sz * 0.295);

      const fEye = new THREE.Mesh(fEyeGeo, frogEyeMat);
      fEye.position.set(0.23, 0.58, sz * 0.305);
      fEye.rotation.y = -sz * 0.12;

      const blush = new THREE.Mesh(fBlushGeo, frogBlushMat);
      blush.scale.set(0.42, 0.62, 1.15);
      blush.position.set(0.275, 0.44, sz * 0.295);
      headGroup.add(fEye, blush);
    }

    // Stitched frog smile line on forehead of hood
    const frogSmile = new THREE.Mesh(
      cachedGeo('frog_smile_pbr', () => {
        const g = new THREE.TorusGeometry(0.122, 0.018, 6, 14, Math.PI);
        g.rotateZ(Math.PI);
        return g;
      }),
      darkTrimMat,
    );
    frogSmile.rotation.y = Math.PI / 2;
    frogSmile.position.set(0.29, 0.49, 0);
    headGroup.add(frogSmile);

    // Woven Cotton Hood Drawstrings + Gleaming Metallic Gold Aglets!
    const stringGeo = cachedGeo('frog_str_pbr', () => new THREE.CapsuleGeometry(0.020, 0.26, 6, 10));
    const agletGeo = cachedGeo('frog_aglet_pbr', () => new THREE.CylinderGeometry(0.032, 0.028, 0.082, 12));
    for (const sz of [-1, 1]) {
      const str = new THREE.Mesh(stringGeo, whiteFabricMat);
      str.position.set(0.35, 1.44, sz * 0.13);
      str.rotation.z = 0.22;
      str.rotation.x = sz * 0.12;
      hipGroup.add(str);

      const aglet = new THREE.Mesh(agletGeo, brushedGoldMat);
      aglet.position.set(0.39, 1.28, sz * 0.155);
      aglet.rotation.z = 0.18;
      hipGroup.add(aglet);
    }

    // Metallic-Framed Reflective Iridescent Retro Visor Sunglasses!
    const visorFrameMat = regPbr(0xf5921d, {
      normalMap: metalNorm,
      normalScale: 0.20,
      metalness: 0.84,
      roughness: 0.22,
      envMapIntensity: 1.55,
    });
    const visorMirrorMat = regPbr(p.team === 0 ? 0x22d3ee : 0xffae24, {
      metalness: 0.42,
      roughness: 0.05,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
      iridescence: 0.85,
      iridescenceIOR: 1.35,
      emissive: p.team === 0 ? 0x083344 : 0x451a03,
      emissiveIntensity: 0.22,
      envMapIntensity: 2.0,
    });

    const visorGroup = new THREE.Group();
    visorGroup.position.set(headR * 0.96, 0.065, 0);
    headGroup.add(visorGroup);

    const visorFrameMergedGeo = mergeParts('visor_frame_merged_pbr', () => {
      const parts: THREE.BufferGeometry[] = [];
      const top = new THREE.CapsuleGeometry(0.032, 0.64, 6, 10);
      top.rotateX(Math.PI / 2);
      top.translate(0.02, 0.112, 0);
      parts.push(top);
      for (const sz of [-1, 1]) {
        const armT = new THREE.BoxGeometry(0.35, 0.052, 0.040);
        armT.translate(-0.15, 0.08, sz * 0.355);
        parts.push(armT);
        const lf = new THREE.BoxGeometry(0.088, 0.23, 0.29);
        lf.rotateY(-sz * 0.16);
        lf.translate(0.04, 0.0, sz * 0.182);
        parts.push(lf);
      }
      return parts;
    });
    visorGroup.add(new THREE.Mesh(visorFrameMergedGeo, visorFrameMat));

    const visorLensMergedGeo = mergeParts('visor_lenses_merged_pbr', () =>
      [-1, 1].map((sz) => {
        const lg = new THREE.BoxGeometry(0.104, 0.178, 0.242);
        lg.rotateY(-sz * 0.16);
        lg.translate(0.048, 0.0, sz * 0.182);
        return lg;
      }),
    );
    visorGroup.add(new THREE.Mesh(visorLensMergedGeo, visorMirrorMat));

    // Soft Fleece Frog Hood Flap bouncing behind collar
    const hoodFlap = new THREE.Group();
    hoodFlap.position.set(-0.34, 1.50, 0);
    const flapMesh = addOutlinedMesh(
      hoodFlap,
      cachedGeo('frog_flap_pbr', () => new THREE.SphereGeometry(0.23, 14, 10)),
      frogFleeceMat,
      1.0,
      false,
    );
    flapMesh.scale.set(0.75, 0.50, 1.25);
    flapMesh.position.set(-0.14, -0.02, 0);
    hipGroup.add(hoodFlap);
    propTail = hoodFlap;
  } else {
    // =======================================================================
    // KAZ (#01 Hard-Hat Keeper) — Injection-Moulded Glossy Clearcoat Hard-Hat,
    // Machined Brass Headlamp w/ Emissive Glass Bulb, Sculpted Curly Hair w/
    // Directional Strand Normals!
    // =======================================================================
    const hatColor = p.team === 0 ? 0x225ce6 : 0xf5c425;
    const hatStripeColor = p.team === 0 ? 0xf6cc43 : 0xe63b35;

    const hatShellMat = regPbr(hatColor, {
      normalMap: vinylNorm,
      normalScale: 0.12,
      roughness: 0.17,
      metalness: 0.04,
      clearcoat: 0.96,
      clearcoatRoughness: 0.09,
      envMapIntensity: 1.38,
    });
    const hatStripeMat = regPbr(hatStripeColor, {
      roughness: 0.20,
      metalness: 0.05,
      clearcoat: 0.92,
      clearcoatRoughness: 0.10,
      envMapIntensity: 1.3,
    });
    const brassLampMat = regPbr(0xdba028, {
      normalMap: metalNorm,
      normalScale: 0.22,
      metalness: 0.88,
      roughness: 0.22,
      envMapIntensity: 1.5,
    });
    const curlyHairMat = regPbr(0x5c331c, {
      normalMap: hairNorm,
      normalScale: 0.44,
      roughnessMap: hairRough,
      roughness: 0.48,
      metalness: 0.02,
      sheen: 0.60,
      sheenRoughness: 0.44,
      sheenColor: 0xb56d42,
      envMapIntensity: 0.88,
    });

    // Sculpted Curly Chestnut Hair Tufts merged into ONE cached mesh (1 draw call!)
    const curlsMergedGeo = mergeParts('kaz_curls_merged_pbr', () => {
      const curlSpots: [number, number, number, boolean][] = [
        [0.24, 0.22, -0.44, false],
        [0.24, 0.22, 0.44, false],
        [0.06, 0.16, -0.51, true],
        [0.06, 0.16, 0.51, true],
        [-0.14, 0.12, -0.49, true],
        [-0.14, 0.12, 0.49, true],
        [-0.35, 0.12, -0.34, true],
        [-0.35, 0.12, 0.34, true],
        [-0.45, 0.08, -0.14, true],
        [-0.45, 0.08, 0.14, true],
        [0.34, 0.31, -0.28, false],
        [0.34, 0.31, 0.28, false],
      ];
      return curlSpots.map(([cx, cy, cz, big]) => {
        const g = new THREE.SphereGeometry(big ? 0.145 : 0.115, big ? 14 : 12, 10);
        g.translate(cx, cy, cz);
        return g;
      });
    });
    addOutlinedMesh(headGroup, curlsMergedGeo, curlyHairMat, 1.0, false);

    // Injection-Moulded High-Gloss Clearcoat Hard-Hat Dome + Brim + Visor Peak
    const dome = addOutlinedMesh(
      headGroup,
      cachedGeo('kaz_dome_pbr', () =>
        new THREE.SphereGeometry(0.575, 24, 16, 0, Math.PI * 2, 0, Math.PI * 0.50),
      ),
      hatShellMat,
      1.0,
    );
    dome.scale.set(1.04, 0.94, 1.10);
    dome.position.set(-0.02, 0.28, 0);

    const brimRing = addOutlinedMesh(
      headGroup,
      cachedGeo('kaz_brim_pbr', () => new THREE.CylinderGeometry(0.635, 0.675, 0.070, 26)),
      hatShellMat,
      1.0,
    );
    brimRing.scale.set(1.04, 1.0, 1.08);
    brimRing.position.set(0.03, 0.295, 0);

    const visorPeak = addOutlinedMesh(
      headGroup,
      cachedGeo('kaz_peak_pbr', () => new THREE.CylinderGeometry(0.35, 0.39, 0.064, 20)),
      hatShellMat,
      1.0,
      false,
    );
    visorPeak.scale.set(0.95, 1.0, 1.32);
    visorPeak.position.set(0.45, 0.285, 0);
    visorPeak.rotation.z = -0.10;

    // Glossy Ribbed Racing Crown Ridge + Industrial Side Ribs
    const crownRidge = addOutlinedMesh(
      headGroup,
      cachedGeo('kaz_ridge_pbr', () => new THREE.TorusGeometry(0.535, 0.084, 10, 20, Math.PI * 0.88)),
      hatStripeMat,
      1.0,
    );
    crownRidge.rotation.z = Math.PI * 0.06;
    crownRidge.scale.set(1.05, 0.96, 1.0);
    crownRidge.position.set(-0.02, 0.305, 0);

    const sideRibGeo = cachedGeo('kaz_srib_pbr', () => new THREE.TorusGeometry(0.515, 0.032, 8, 16, Math.PI * 0.72));
    for (const sz of [-1, 1]) {
      const sRib = new THREE.Mesh(sideRibGeo, hatShellMat);
      sRib.rotation.z = Math.PI * 0.14;
      sRib.position.set(-0.02, 0.305, sz * 0.16);
      headGroup.add(sRib);
    }

    // Headlamp Rubber Mount Strap + Machined Brass Housing + Glowing Glass Lens Bulb
    const lampStrap = new THREE.Mesh(
      cachedGeo('kaz_strap_pbr', () => new THREE.TorusGeometry(0.575, 0.030, 8, 24)),
      darkTrimMat,
    );
    lampStrap.rotation.x = Math.PI / 2;
    lampStrap.scale.set(1.04, 1.10, 1.0);
    lampStrap.position.set(-0.02, 0.42, 0);
    headGroup.add(lampStrap);

    const lampHousing = new THREE.Mesh(
      cachedGeo('kaz_lamp_case_pbr', () => new THREE.CylinderGeometry(0.142, 0.158, 0.19, 18)),
      brassLampMat,
    );
    lampHousing.rotation.z = Math.PI / 2;
    lampHousing.position.set(0.56, 0.50, 0);
    headGroup.add(lampHousing);

    const lampBezel = new THREE.Mesh(
      cachedGeo('kaz_lamp_bezel_pbr', () => new THREE.TorusGeometry(0.144, 0.026, 10, 18)),
      brushedGoldMat,
    );
    lampBezel.rotation.y = Math.PI / 2;
    lampBezel.position.set(0.655, 0.50, 0);
    headGroup.add(lampBezel);

    const lampBulbMat = new THREE.MeshPhysicalMaterial({
      color: 0xfffce0,
      emissive: 0xffe46b,
      emissiveIntensity: 1.9,
      roughness: 0.08,
      metalness: 0.02,
      clearcoat: 1.0,
      clearcoatRoughness: 0.05,
      envMapIntensity: 1.5,
    });
    const lampBulb = new THREE.Mesh(
      cachedGeo('kaz_lamp_bulb_pbr', () =>
        new THREE.SphereGeometry(0.126, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.5),
      ),
      lampBulbMat,
    );
    lampBulb.rotation.z = -Math.PI / 2;
    lampBulb.scale.set(1.0, 0.56, 1.0);
    lampBulb.position.set(0.645, 0.50, 0);
    headGroup.add(lampBulb);
  }

  // =========================================================================
  // HELD / EQUIPPED 3D ON-FIELD POWER-UP GADGETS (PBR Upgraded)
  // =========================================================================
  // 1. GIANT BONK HAMMER
  const hammerPivot = new THREE.Group();
  hammerPivot.position.set(0.15, 1.42, 0.58);
  const handleMat = makePbrMat(0x9a4c18, { roughness: 0.56, metalness: 0.04, clearcoat: 0.25 });
  const malletHeadMat = makePbrMat(0xe63946, {
    normalMap: vinylNorm,
    normalScale: 0.14,
    roughness: 0.24,
    clearcoat: 0.85,
    clearcoatRoughness: 0.12,
  });
  const handle = addOutlinedMesh(
    hammerPivot,
    cachedGeo('prop_ham_handle_pbr', () => new THREE.CylinderGeometry(0.078, 0.09, 1.65, 12)),
    handleMat,
    1.0,
  );
  handle.position.set(0, 0.72, 0);
  const headCyl = addOutlinedMesh(
    hammerPivot,
    cachedGeo('prop_ham_head_pbr', () => new THREE.CylinderGeometry(0.46, 0.46, 1.15, 18)),
    malletHeadMat,
    1.0,
  );
  headCyl.rotation.z = Math.PI / 2;
  headCyl.position.set(0, 1.55, 0);
  const capGeo = cachedGeo('prop_ham_cap_pbr', () => new THREE.CylinderGeometry(0.48, 0.48, 0.14, 18));
  for (const sx of [-0.58, 0.58]) {
    const cap = new THREE.Mesh(capGeo, brushedGoldMat);
    cap.rotation.z = Math.PI / 2;
    cap.position.set(sx, 1.55, 0);
    hammerPivot.add(cap);
  }
  hammerPivot.visible = false;
  hipGroup.add(hammerPivot);

  // 2. FLOATING HORSESHOE U-MAGNET
  const magnetProp = new THREE.Group();
  magnetProp.position.set(0, 2.86, 0);
  const magRedMat = makePbrMat(0xe63946, { roughness: 0.22, metalness: 0.2, clearcoat: 0.85 });
  const magTipMat = makePbrMat(0xdbe4f0, { normalMap: metalNorm, metalness: 0.88, roughness: 0.20, envMapIntensity: 1.5 });
  const magArc = addOutlinedMesh(
    magnetProp,
    cachedGeo('prop_mag_arc_pbr', () => new THREE.TorusGeometry(0.34, 0.11, 10, 20, Math.PI)),
    magRedMat,
    1.0,
    false,
  );
  magArc.position.y = 0.08;
  const magTipGeo = cachedGeo('prop_mag_tip_pbr', () => new THREE.BoxGeometry(0.22, 0.28, 0.22));
  for (const sx of [-0.34, 0.34]) {
    const tip = addOutlinedMesh(magnetProp, magTipGeo, magTipMat, 1.0, false);
    tip.position.set(sx, -0.06, 0);
  }
  magnetProp.visible = false;
  hipGroup.add(magnetProp);

  // 3. FLOATING BANANA PEEL
  const bananaProp = new THREE.Group();
  bananaProp.position.set(0, 2.82, 0);
  const banMat = makePbrMat(0xf5cf38, { roughness: 0.38, clearcoat: 0.32, clearcoatRoughness: 0.35 });
  const banPetalGeo = cachedGeo('prop_ban_petal_pbr', () => new THREE.ConeGeometry(0.14, 0.52, 8));
  for (let i = 0; i < 3; i++) {
    const a = (i * Math.PI * 2) / 3;
    const petal = addOutlinedMesh(bananaProp, banPetalGeo, banMat, 1.0, false);
    petal.position.set(Math.cos(a) * 0.22, 0, Math.sin(a) * 0.22);
    petal.rotation.set(Math.sin(a) * 0.9, 0, -Math.cos(a) * 0.9);
  }
  bananaProp.visible = false;
  hipGroup.add(bananaProp);

  // 4. PLASMA ZAP BLASTER
  const blasterProp = new THREE.Group();
  blasterProp.position.set(0.34, 1.22, 0.58);
  const blBody = addOutlinedMesh(
    blasterProp,
    cachedGeo('prop_bl_body_pbr', () => new THREE.BoxGeometry(0.75, 0.28, 0.24)),
    makePbrMat(0x0ea5e9, { roughness: 0.20, clearcoat: 0.90, clearcoatRoughness: 0.10 }),
    1.0,
  );
  blBody.position.set(0.28, 0, 0);
  const blBarrel = addOutlinedMesh(
    blasterProp,
    cachedGeo('prop_bl_barrel_pbr', () => new THREE.CylinderGeometry(0.11, 0.14, 0.5, 12)),
    magTipMat,
    1.0,
  );
  blBarrel.rotation.z = Math.PI / 2;
  blBarrel.position.set(0.72, 0.04, 0);
  const blTip = new THREE.Mesh(
    cachedGeo('prop_bl_tip_pbr', () => new THREE.SphereGeometry(0.14, 12, 10)),
    new THREE.MeshStandardMaterial({ color: 0x67e8f9, emissive: 0x22d3ee, emissiveIntensity: 2.2, roughness: 0.12 }),
  );
  blTip.position.set(0.98, 0.04, 0);
  blasterProp.add(blTip);
  blasterProp.visible = false;
  hipGroup.add(blasterProp);

  // 5. BOOM BAZOOKA
  const bazookaProp = new THREE.Group();
  bazookaProp.position.set(0.12, 1.62, 0.60);
  const bzTube = addOutlinedMesh(
    bazookaProp,
    cachedGeo('prop_bz_tube_pbr', () => new THREE.CylinderGeometry(0.2, 0.22, 1.55, 14)),
    makePbrMat(0x2c384a, { normalMap: metalNorm, metalness: 0.68, roughness: 0.34 }),
    1.0,
  );
  bzTube.rotation.z = Math.PI / 2;
  bzTube.position.set(0.2, 0, 0);
  const bzBand = new THREE.Mesh(
    cachedGeo('prop_bz_band_pbr', () => new THREE.CylinderGeometry(0.23, 0.23, 0.28, 14)),
    makePbrMat(0xf43f5e, { roughness: 0.26, clearcoat: 0.72 }),
  );
  bzBand.rotation.z = Math.PI / 2;
  bzBand.position.set(0.75, 0, 0);
  const bzCone = addOutlinedMesh(
    bazookaProp,
    cachedGeo('prop_bz_cone_pbr', () => new THREE.ConeGeometry(0.22, 0.42, 12)),
    brushedGoldMat,
    1.0,
  );
  bzCone.rotation.z = -Math.PI / 2;
  bzCone.position.set(1.1, 0, 0);
  bazookaProp.add(bzBand);
  bazookaProp.visible = false;
  hipGroup.add(bazookaProp);

  // 6. MEGA POWER BOXING GLOVE
  const gloveProp = new THREE.Group();
  gloveProp.position.set(0.45, 1.24, 0.56);
  const glFist = addOutlinedMesh(
    gloveProp,
    cachedGeo('prop_gl_fist_pbr', () => new THREE.SphereGeometry(0.44, 16, 12)),
    makePbrMat(0xe63946, {
      normalMap: leathNorm,
      normalScale: 0.32,
      roughnessMap: leathRough,
      roughness: 0.36,
      clearcoat: 0.62,
      clearcoatRoughness: 0.22,
    }),
    1.0,
  );
  glFist.scale.set(1.2, 0.95, 1.0);
  const glCuff = addOutlinedMesh(
    gloveProp,
    cachedGeo('prop_gl_cuff_pbr', () => new THREE.CylinderGeometry(0.24, 0.24, 0.24, 14)),
    brushedGoldMat,
    1.0,
  );
  glCuff.rotation.z = Math.PI / 2;
  glCuff.position.set(-0.42, 0, 0);
  gloveProp.visible = false;
  hipGroup.add(gloveProp);

  // 7. TRANSLUCENT CLEARCOAT ICE CUBE
  const iceCube = new THREE.Mesh(
    cachedGeo('prop_ice_box', () => new THREE.BoxGeometry(1.9, 2.65, 1.9)),
    new THREE.MeshPhysicalMaterial({
      color: 0xbaf2ff,
      emissive: 0x38bdf8,
      emissiveIntensity: 0.38,
      transparent: true,
      opacity: 0.50,
      roughness: 0.08,
      clearcoat: 1.0,
      clearcoatRoughness: 0.05,
      envMapIntensity: 1.6,
    }),
  );
  iceCube.position.y = 1.32;
  const iceEdges = new THREE.LineSegments(
    cachedGeo('prop_ice_edges', () => new THREE.EdgesGeometry(new THREE.BoxGeometry(1.93, 2.68, 1.93))),
    new THREE.LineBasicMaterial({ color: 0xe6fbff }),
  );
  iceCube.add(iceEdges);
  iceCube.visible = false;
  group.add(iceCube);

  // Cohesive uniform hero scale (~1.0 across all 4 equal-stat heroes)
  group.scale.setScalar(1.0);

  // Performance pass: tiny face/cleat/accessory micro-details skip shadows & GTAO for locked 60 FPS
  group.traverse((obj) => {
    const m = obj as THREE.Mesh;
    if (!m.isMesh || !m.geometry) return;
    if (!m.geometry.boundingSphere) m.geometry.computeBoundingSphere();
    const r = m.geometry.boundingSphere ? m.geometry.boundingSphere.radius : 1;
    if (r < 0.24) {
      m.castShadow = false;
      m.receiveShadow = false;
      m.userData.noAo = true;
    }
  });

  // Batch static same-material meshes within each rigid articulated bone (cuts ~65 draw calls per hero)
  const animatedSubtrees = new Set<THREE.Object3D>([
    headGroup,
    leftArm,
    rightArm,
    legLObj.leg,
    legRObj.leg,
    eyesNormal,
    eyesDizzy,
    browL,
    browR,
    hammerPivot,
    blasterProp,
    bazookaProp,
    gloveProp,
    magnetProp,
    bananaProp,
    iceCube,
    legLObj.wing,
    legRObj.wing,
  ]);
  if (propTail) animatedSubtrees.add(propTail);

  group.updateMatrixWorld(true);
  const removedHeroGeos = new Set<THREE.BufferGeometry>();
  const boneRoots: THREE.Group[] = [hipGroup, headGroup, leftArm, rightArm, legLObj.leg, legRObj.leg];

  for (const bone of boneRoots) {
    const invBone = bone.matrixWorld.clone().invert();
    const relMat = new THREE.Matrix4();
    const buckets = new Map<
      string,
      {
        mat: THREE.Material;
        castShadow: boolean;
        receiveShadow: boolean;
        noAo: boolean;
        meshes: { mesh: THREE.Mesh; rel: THREE.Matrix4 }[];
      }
    >();

    const collectStatic = (node: THREE.Object3D) => {
      for (const child of node.children) {
        if (animatedSubtrees.has(child)) continue;
        const m = child as THREE.Mesh;
        if (m.isMesh && m.geometry && m.visible && !Array.isArray(m.material)) {
          const mat = m.material;
          if (!mat.transparent && mat.depthWrite && mat.blending !== THREE.AdditiveBlending) {
            relMat.multiplyMatrices(invBone, m.matrixWorld);
            const attrs = m.geometry.attributes;
            if (relMat.determinant() > 1e-6 && attrs.position && attrs.normal) {
              const attrSig = Object.keys(attrs).sort().join(',');
              const noAo = Boolean(m.userData?.noAo);
              const key = `${mat.uuid}|${m.castShadow ? 1 : 0}|${m.receiveShadow ? 1 : 0}|${noAo ? 1 : 0}|${attrSig}`;
              let b = buckets.get(key);
              if (!b) {
                b = { mat, castShadow: m.castShadow, receiveShadow: m.receiveShadow, noAo, meshes: [] };
                buckets.set(key, b);
              }
              b.meshes.push({ mesh: m, rel: relMat.clone() });
            }
          }
        }
        collectStatic(child);
      }
    };
    collectStatic(bone);

    for (const b of buckets.values()) {
      if (b.meshes.length < 2) continue;
      const baked: THREE.BufferGeometry[] = [];
      for (const item of b.meshes) {
        const g = item.mesh.geometry.index ? item.mesh.geometry.toNonIndexed() : item.mesh.geometry.clone();
        g.applyMatrix4(item.rel);
        baked.push(g);
      }
      const merged = mergeGeometries(baked, false);
      for (const g of baked) g.dispose();
      if (!merged) continue;
      const mergedMesh = new THREE.Mesh(merged, b.mat);
      mergedMesh.castShadow = b.castShadow;
      mergedMesh.receiveShadow = b.receiveShadow;
      if (b.noAo) mergedMesh.userData.noAo = true;
      bone.add(mergedMesh);
      for (const item of b.meshes) {
        removedHeroGeos.add(item.mesh.geometry);
        item.mesh.parent?.remove(item.mesh);
      }
    }
  }
  if (removedHeroGeos.size > 0) {
    const stillUsed = new Set<THREE.BufferGeometry>();
    group.traverse((obj) => {
      const m = obj as THREE.Mesh;
      if (m.isMesh && m.geometry) stillUsed.add(m.geometry);
    });
    for (const g of removedHeroGeos) {
      if (!g.userData?.keep && !stillUsed.has(g)) g.dispose();
    }
  }

  return {
    group,
    hipGroup,
    headGroup,
    leftArm,
    rightArm,
    leftLeg: legLObj.leg,
    rightLeg: legRObj.leg,
    propTail,
    hammerPivot,
    blasterProp,
    bazookaProp,
    gloveProp,
    magnetProp,
    bananaProp,
    iceCube,
    wingCleatsL: legLObj.wing,
    wingCleatsR: legRObj.wing,
    eyesNormal,
    eyesDizzy,
    browL,
    browR,
    flashMats,
    stridePhase: Math.random() * Math.PI * 2,
  };
}

export function animateCartoonHeroRig(
  rig: CartoonHeroRig,
  p: PlayerState,
  dt: number,
  time: number,
  isCelebrating: boolean,
): void {
  const spd = Math.hypot(p.vx, p.vz);
  const isKo = p.koTimer > 0;
  const isStumbled = p.stumbleTimer > 0;
  const isSliding = p.slideTimer > 0;

  rig.eyesNormal.visible = !isKo && !isStumbled;
  rig.eyesDizzy.visible = isKo || isStumbled;

  const isSuperHammer = p.equippedSuper === 'gravity_hammer' && (p.specialWindupTimer > 0 || p.hammerSwingAnim > 0);
  const showHammer = p.heldPickup === 'bonk_hammer' || p.hammerSwingAnim > 0 || isSuperHammer;
  rig.hammerPivot.visible = showHammer;
  if (showHammer) {
    rig.hammerPivot.scale.setScalar(isSuperHammer ? 1.48 : 1.0);
    if (p.hammerSwingAnim > 0) {
      const swing = Math.sin((1 - p.hammerSwingAnim) * Math.PI);
      rig.hammerPivot.rotation.z = 0.55 - swing * 2.55;
    } else if (isSuperHammer) {
      rig.hammerPivot.rotation.z = 0.95 + Math.sin(time * 28) * 0.08;
    } else {
      rig.hammerPivot.rotation.z = 0.42 + Math.sin(time * 5) * 0.08;
    }
  }

  rig.blasterProp.visible =
    p.heldPickup === 'zap_blaster' ||
    (p.equippedSuper === 'twin_blasters' && (p.specialWindupTimer > 0 || p.burstShotsLeft > 0));
  rig.bazookaProp.visible =
    p.heldPickup === 'rocket_launcher' ||
    (p.equippedSuper === 'freeze_cannon' && p.specialWindupTimer > 0);

  const isSuperGlove = p.equippedSuper === 'spring_uppercut' && (p.specialWindupTimer > 0 || p.gloveAnim > 0);
  const showGlove = p.heldPickup === 'power_glove' || p.gloveAnim > 0 || isSuperGlove;
  rig.gloveProp.visible = showGlove;
  if (showGlove) {
    const ext = p.gloveAnim > 0 ? Math.sin(p.gloveAnim * Math.PI) : 0;
    rig.gloveProp.position.set(0.45 + ext * (isSuperGlove ? 1.65 : 1.1), 1.24 + ext * 0.4, 0.56);
    rig.gloveProp.scale.setScalar((isSuperGlove ? 1.45 : 1.0) + ext * 0.75);
  }

  rig.iceCube.visible = p.frozenTimer > 0;
  if (rig.iceCube.visible) {
    rig.iceCube.position.x = Math.sin(time * 48) * 0.06;
    rig.hipGroup.position.y = 0;
    return;
  }

  const showMagnet = p.heldPickup === 'magnet_ball' || p.magnetTimer > 0;
  rig.magnetProp.visible = showMagnet;
  if (showMagnet) {
    rig.magnetProp.rotation.y = time * (p.magnetTimer > 0 ? 7.5 : 2.5);
    rig.magnetProp.position.y = 2.86 + Math.sin(time * 6) * 0.12;
  }

  rig.bananaProp.visible = p.heldPickup === 'banana_trap';
  if (rig.bananaProp.visible) {
    rig.bananaProp.rotation.y = time * 3.0;
    rig.bananaProp.position.y = 2.82 + Math.sin(time * 5.5) * 0.12;
  }

  const showWings = p.heldPickup === 'turbo_sprint' || p.speedBoostTimer > 0;
  rig.wingCleatsL.visible = showWings;
  rig.wingCleatsR.visible = showWings;
  if (showWings) {
    const flap = Math.sin(time * 24) * 0.35;
    rig.wingCleatsL.rotation.x = flap;
    rig.wingCleatsR.rotation.x = -flap;
  }

  for (const m of rig.flashMats) {
    if (isKo && p.koCause === 'beam' && p.koAge < 0.26) {
      const zapBright = Math.floor(time * 42) % 2 === 0;
      m.emissive.setHex(zapBright ? 0xffe45e : 0x38bdf8);
      m.emissiveIntensity = 1.65;
    } else if (isKo && p.koCause === 'blast') {
      m.emissive.setHex(0x451a03);
      m.emissiveIntensity = 0.25;
    } else {
      m.emissive.setHex(p.hitFlash > 0.1 ? 0xffe4b5 : 0x000000);
      m.emissiveIntensity = p.hitFlash * 0.38;
    }
  }

  const fierce =
    p.kickAnim > 0.1 ||
    p.punchAnim > 0.1 ||
    p.specialWindupTimer > 0 ||
    p.chargeTime > 0.05 ||
    isSliding ||
    p.isSprinting
      ? 0.34
      : 0.05;
  rig.browL.rotation.x = Math.PI / 2 + fierce;
  rig.browR.rotation.x = Math.PI / 2 - fierce;

  if (isKo || isStumbled) {
    const flail = Math.sin(time * 22);
    rig.leftArm.rotation.z = 2.1 + flail * 0.6;
    rig.rightArm.rotation.z = 2.1 - flail * 0.6;
    rig.leftLeg.rotation.z = flail * 0.7;
    rig.rightLeg.rotation.z = -flail * 0.7;
    rig.hipGroup.position.y = 0;
    rig.hipGroup.rotation.z = isStumbled ? 0.95 : 0;
    return;
  }

  if (p.specialWindupTimer > 0) {
    const vib = Math.sin(time * 48) * 0.06;
    rig.hipGroup.position.y = 0.08 + Math.abs(vib);
    rig.hipGroup.rotation.z = 0.24;
    rig.leftArm.rotation.z = 1.65 + vib;
    rig.rightArm.rotation.z = 1.65 - vib;
    rig.leftLeg.rotation.z = -0.35;
    rig.rightLeg.rotation.z = 0.35;
    return;
  }

  if (isSliding) {
    rig.hipGroup.position.y = -0.32;
    rig.hipGroup.rotation.z = 0.92;
    rig.rightLeg.rotation.z = 0.75;
    rig.leftLeg.rotation.z = -0.45;
    rig.leftArm.rotation.z = -0.85;
    rig.rightArm.rotation.z = 0.95;
    rig.headGroup.rotation.z = -0.45;
    return;
  }

  if (p.punchAnim > 0.05) {
    const pw = Math.sin(p.punchAnim * Math.PI);
    rig.rightArm.rotation.z = pw * 1.85;
    rig.leftArm.rotation.z = -pw * 0.7;
    rig.hipGroup.rotation.z = -0.22 * pw;
    rig.hipGroup.position.y = pw * 0.12;
    return;
  }

  if (isCelebrating) {
    const hop = Math.abs(Math.sin(time * 9 + rig.stridePhase));
    rig.hipGroup.position.y = hop * 0.55;
    rig.hipGroup.rotation.z = 0;
    rig.leftArm.rotation.z = 2.55 + Math.sin(time * 16) * 0.35;
    rig.rightArm.rotation.z = 2.55 - Math.sin(time * 16) * 0.35;
    rig.leftLeg.rotation.z = -hop * 0.3;
    rig.rightLeg.rotation.z = hop * 0.3;
    rig.headGroup.rotation.z = 0.09 + Math.sin(time * 9) * 0.12;
    return;
  }

  if (spd > 0.8) {
    rig.stridePhase += dt * Math.min(22, 7 + spd * 1.15);
    const s = Math.sin(rig.stridePhase);
    const c = Math.abs(Math.cos(rig.stridePhase));
    const amp = Math.min(1.05, spd / 10.5);

    rig.leftLeg.rotation.z = s * 0.92 * amp;
    rig.rightLeg.rotation.z = -s * 0.92 * amp;
    rig.leftArm.rotation.z = -s * 0.82 * amp;
    rig.rightArm.rotation.z = s * 0.82 * amp;
    rig.hipGroup.position.y = c * 0.16 * amp;
    rig.hipGroup.rotation.z = -Math.min(0.38, spd * 0.022);
    rig.headGroup.rotation.z = 0.09 + Math.min(0.22, spd * 0.012);
  } else {
    const breath = Math.sin(time * 4.2 + rig.stridePhase);
    rig.leftLeg.rotation.z *= 0.82;
    rig.rightLeg.rotation.z *= 0.82;
    rig.leftArm.rotation.z = breath * 0.08;
    rig.rightArm.rotation.z = -breath * 0.08;
    rig.hipGroup.position.y = breath * 0.04;
    rig.hipGroup.rotation.z *= 0.85;
    rig.headGroup.rotation.z = 0.08 + breath * 0.035;
  }

  if (p.kickAnim > 0.05) {
    const k = Math.sin(p.kickAnim * Math.PI);
    rig.rightLeg.rotation.z = k * 1.45;
    rig.leftArm.rotation.z = k * 0.95;
    rig.rightArm.rotation.z = -k * 0.65;
    rig.hipGroup.rotation.z = 0.22 * k;
  }

  if (rig.propTail) {
    rig.propTail.rotation.y = Math.sin(time * (6 + spd * 1.1)) * (0.22 + Math.min(0.35, spd * 0.03));
  }
}
