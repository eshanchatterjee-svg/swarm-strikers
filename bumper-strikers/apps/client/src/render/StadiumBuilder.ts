import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { ARENA, getGoalHalfZ, getGoalHeight, type BiomeId } from '@bumper/shared';
import { applyFarHeightFog } from './Atmosphere';
import {
  barkNormal,
  brushedMetalNormal,
  brushedMetalRoughness,
  canopyFabricNormal,
  concreteAo,
  concreteNormal,
  concreteRoughness,
  corkNormal,
  feltNormal,
  feltRoughness,
  foliageNormal,
  foliageRoughness,
  iceNormal,
  leatherRoughness,
  pitchAo,
  pitchRoughnessMap,
  plasticNormal,
  sandRippleNormal,
  sandRoughness,
  scoreboardEmissiveMask,
  snowNormal,
  vinylCushionNormal,
  woodAlbedoTint,
  woodNormal,
  woodRoughness,
} from './SurfaceMaps';

export interface StadiumBuildOptions {
  biome: BiomeId;
  teamSize: number;
  usePhysical: boolean;
  scoreboardTex: THREE.CanvasTexture;
}

export interface StadiumBuildResult {
  group: THREE.Group;
  crowdGroup: THREE.Group;
  buntingFlags: THREE.Mesh[];
  animatedClouds: THREE.Group;
  animatedExtras: { mesh: THREE.Object3D; phase: number; kind: 'flag' | 'palm' | 'torch' | 'lamp' }[];
}

interface AdBoardSpec {
  bg: string;
  bg2: string;
  fg: string;
  accent: string;
  text: string;
  icon: 'bolt' | 'shoe' | 'shield' | 'cup' | 'orange' | 'star' | 'trophy' | 'soda';
}

const AD_BOARDS: AdBoardSpec[] = [
  { bg: '#e11d48', bg2: '#be123c', fg: '#ffffff', accent: '#fde047', text: 'BONK INSURANCE', icon: 'shield' },
  { bg: '#facc15', bg2: '#eab308', fg: '#1e293b', accent: '#ef4444', text: 'TURBO CLEATS CO.', icon: 'shoe' },
  { bg: '#2563eb', bg2: '#1d4ed8', fg: '#ffffff', accent: '#38bdf8', text: 'SHIN GUARD PLUS', icon: 'shield' },
  { bg: '#16a34a', bg2: '#15803d', fg: '#ffffff', accent: '#fef08a', text: 'EXTRA-TIME ESPRESSO', icon: 'cup' },
  { bg: '#f97316', bg2: '#ea580c', fg: '#ffffff', accent: '#fef08a', text: 'HALF-TIME ORANGES', icon: 'orange' },
  { bg: '#7c3aed', bg2: '#6d28d9', fg: '#ffffff', accent: '#f472b6', text: 'TOTALLY LEGIT ENERGY', icon: 'bolt' },
  { bg: '#ec4899', bg2: '#db2777', fg: '#ffffff', accent: '#fde047', text: 'SWARM ARENA PARK', icon: 'trophy' },
  { bg: '#0d9488', bg2: '#0f766e', fg: '#ffffff', accent: '#99f6e4', text: 'SIN-BIN LOUNGE', icon: 'star' },
  { bg: '#eab308', bg2: '#ca8a04', fg: '#1e293b', accent: '#ffffff', text: 'GOALPOST REPAIR', icon: 'trophy' },
  { bg: '#3b82f6', bg2: '#2563eb', fg: '#ffffff', accent: '#fde047', text: 'SOCKS 4 LESS', icon: 'shoe' },
  { bg: '#f43f5e', bg2: '#e11d48', fg: '#ffffff', accent: '#fde047', text: 'OVERDRIVE SODA', icon: 'soda' },
  { bg: '#65a30d', bg2: '#4d7c0f', fg: '#ffffff', accent: '#fef08a', text: 'BANK-SHOT ACADEMY', icon: 'bolt' },
];

const SKIN_TONES = ['#ffd2ab', '#f0b688', '#cf8d5e', '#995c37', '#ffe2c7', '#c47e52'];

interface BiomeStadiumTheme {
  groundOuter: number;
  apronBorder: number;
  apronTrim: number;
  wallLeft: number;
  wallRight: number;
  wallCream: number;
  wallGold: number;
  wallBase: number;
  goalAccent: number;
  canopyLeftA: string;
  canopyLeftB: string;
  canopyCenterA: string;
  canopyCenterB: string;
  canopyRightA: string;
  canopyRightB: string;
  clubWall: number;
  clubTrim: number;
  clubRoof: number;
  clubAwningA: string;
  clubAwningB: string;
  clubSign: string;
  concrete: number;
  plank: number;
  steel: number;
  skyTop: number;
  skyMid: number;
  skyHor: number;
  skySun: number;
  cloudTop: number;
  cloudBot: number;
  cornerLight: number;
}

const BIOME_THEMES: Record<BiomeId, BiomeStadiumTheme> = {
  meadow: {
    groundOuter: 0x2d6826,
    apronBorder: 0x23551f,
    apronTrim: 0x303c32,
    wallLeft: 0x2563eb,
    wallRight: 0xef4444,
    wallCream: 0xe6e9ef,
    wallGold: 0xe8b630,
    wallBase: 0x242e3d,
    goalAccent: 0xe8b42a,
    canopyLeftA: '#2563eb',
    canopyLeftB: '#e8edf2',
    canopyCenterA: '#1d3566',
    canopyCenterB: '#f2cb40',
    canopyRightA: '#ef4444',
    canopyRightB: '#e8edf2',
    clubWall: 0xe0d1b8,
    clubTrim: 0x623e24,
    clubRoof: 0x204da8,
    clubAwningA: '#2563eb',
    clubAwningB: '#eef1f6',
    clubSign: 'BONK SNACKS',
    concrete: 0xc0c5ce,
    plank: 0xc7a372,
    steel: 0x7d8ea3,
    skyTop: 0x2975cf,
    skyMid: 0x64b2e8,
    skyHor: 0xd8e5ef,
    skySun: 0xf5dfa2,
    cloudTop: 0xeff4f8,
    cloudBot: 0xbad2e8,
    cornerLight: 0xffd65c,
  },
  peak: {
    groundOuter: 0x6b9dc2,
    apronBorder: 0x487aa0,
    apronTrim: 0x243b54,
    wallLeft: 0x0284c7,
    wallRight: 0xe11d48,
    wallCream: 0xdce8f4,
    wallGold: 0x6cc4ef,
    wallBase: 0x1c2f45,
    goalAccent: 0x56b9ec,
    canopyLeftA: '#0284c7',
    canopyLeftB: '#dceaf6',
    canopyCenterA: '#1e3a5f',
    canopyCenterB: '#70c5f0',
    canopyRightA: '#e11d48',
    canopyRightB: '#dceaf6',
    clubWall: 0xd5e2ee,
    clubTrim: 0x3e5873,
    clubRoof: 0x1b3c94,
    clubAwningA: '#0ea5e9',
    clubAwningB: '#e4f0fa',
    clubSign: 'FROST CAFE',
    concrete: 0xadc2d6,
    plank: 0xbaa893,
    steel: 0x7690ad,
    skyTop: 0x1e59a8,
    skyMid: 0x60a3db,
    skyHor: 0xbadbf0,
    skySun: 0xe0f0fc,
    cloudTop: 0xeaf4fc,
    cloudBot: 0xa6c8e4,
    cornerLight: 0x7ce8ff,
  },
  canyon: {
    groundOuter: 0x9f6b38,
    apronBorder: 0x925f30,
    apronTrim: 0x57331e,
    wallLeft: 0x0d9488,
    wallRight: 0xf97316,
    wallCream: 0xede0cc,
    wallGold: 0xebb130,
    wallBase: 0x3d2920,
    goalAccent: 0xeba924,
    canopyLeftA: '#0d9488',
    canopyLeftB: '#efe3d0',
    canopyCenterA: '#9a3412',
    canopyCenterB: '#f2c256',
    canopyRightA: '#f97316',
    canopyRightB: '#efe3d0',
    clubWall: 0xe0c8ad,
    clubTrim: 0x633a20,
    clubRoof: 0xc24e2d,
    clubAwningA: '#f97316',
    clubAwningB: '#f2e6d4',
    clubSign: 'TIKI JUICE',
    concrete: 0xcab294,
    plank: 0xbe8550,
    steel: 0x856a56,
    skyTop: 0x3a3b82,
    skyMid: 0xdc724d,
    skyHor: 0xe2b278,
    skySun: 0xf2ce80,
    cloudTop: 0xf0dec6,
    cloudBot: 0xd6926b,
    cornerLight: 0xffb84d,
  },
};

// Deterministic seeded PRNG so stadium layouts & textures are consistent across quality/biome rebuilds
function createRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Clones a cached SurfaceMaps texture with custom repeat and clears `keep` so disposeTree frees it. */
function cloneMap(src: THREE.Texture, rx: number, ry: number): THREE.Texture {
  const c = src.clone();
  c.userData = {};
  c.repeat.set(rx, ry);
  c.needsUpdate = true;
  return c;
}

/** Helper to attach a shadow-enabled PBR mesh cleanly with zero cartoon outline shells. */
function addPbrMesh(
  parent: THREE.Object3D,
  geo: THREE.BufferGeometry,
  mat: THREE.Material | THREE.Material[],
  castShadow = true,
  receiveShadow = true,
): THREE.Mesh {
  const m = new THREE.Mesh(geo, mat);
  m.castShadow = castShadow;
  m.receiveShadow = receiveShadow;
  parent.add(m);
  return m;
}

// ---------------------------------------------------------------------------
// Sculpted PBR Geometry Builders
// ---------------------------------------------------------------------------

/** Scales ExtrudeGeometry UVs for consistent PBR grain texel density across cushions/kerbs. */
function scaleUVs(geo: THREE.BufferGeometry, su: number, sv: number): void {
  const uv = geo.attributes.uv as THREE.BufferAttribute | undefined;
  if (!uv) return;
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, uv.getX(i) * su, uv.getY(i) * sv);
  }
  uv.needsUpdate = true;
}

/**
 * Computes clean box-projected UVs with vertical V in [0..1] from bottom to top,
 * so concreteAo() aligns bottom-crevice darkening accurately onto every bevelled riser/kerb/wall.
 */
function applyVerticalBoxUVs(geo: THREE.BufferGeometry, horizScale = 0.28): void {
  geo.computeBoundingBox();
  const bb = geo.boundingBox!;
  const minY = bb.min.y;
  const spanY = Math.max(0.001, bb.max.y - bb.min.y);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const norm = geo.attributes.normal as THREE.BufferAttribute;
  const uvs = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const nx = Math.abs(norm.getX(i));
    const ny = Math.abs(norm.getY(i));
    const nz = Math.abs(norm.getZ(i));
    if (ny >= nx && ny >= nz) {
      // Top/bottom horizontal faces: keep bright mid-upper AO range so flat steps stay clean
      uvs[i * 2] = x * horizScale;
      uvs[i * 2 + 1] = 0.62 + (Math.sin(z * 1.4) * 0.5 + 0.5) * 0.24;
    } else if (nx >= nz) {
      uvs[i * 2] = z * horizScale;
      uvs[i * 2 + 1] = Math.max(0, Math.min(1, (y - minY) / spanY));
    } else {
      uvs[i * 2] = x * horizScale;
      uvs[i * 2 + 1] = Math.max(0, Math.min(1, (y - minY) / spanY));
    }
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
}

/** Builds a clean bevelled rectangular block centered at (0,0,0) with exact outer size W x H x D. */
function makeBevelledBoxGeo(
  width: number,
  height: number,
  depth: number,
  bevel = 0.045,
  verticalAoUv = false,
): THREE.ExtrudeGeometry {
  const b = Math.min(bevel, width * 0.25, height * 0.3, depth * 0.3);
  const w = Math.max(0.02, width - 2 * b);
  const h = Math.max(0.02, height - 2 * b);
  const d = Math.max(0.02, depth - 2 * b);
  const hw = w / 2;
  const hh = h / 2;

  const shape = new THREE.Shape();
  shape.moveTo(-hw, -hh);
  shape.lineTo(hw, -hh);
  shape.lineTo(hw, hh);
  shape.lineTo(-hw, hh);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: d,
    bevelEnabled: true,
    bevelThickness: b,
    bevelSize: b,
    bevelSegments: 3,
  });
  geo.translate(0, 0, -d / 2);
  geo.computeVertexNormals();
  if (verticalAoUv) {
    applyVerticalBoxUVs(geo, 0.26);
  } else {
    scaleUVs(geo, 0.35, 0.45);
  }
  return geo;
}

/** Builds a plump sculpted bevelled leather/vinyl pillow geometry centered at (0,0,0) with exact outer size L x H x T. */
function makeRoundedPillowGeo(length: number, height: number, thickness: number, bevel = 0.14): THREE.ExtrudeGeometry {
  const b = Math.min(bevel, length * 0.24, height * 0.36, thickness * 0.36);
  const w = Math.max(0.06, length - 2 * b);
  const h = Math.max(0.06, height - 2 * b);
  const d = Math.max(0.04, thickness - 2 * b);
  const r = Math.min(0.18, w * 0.24, h * 0.36);

  const shape = new THREE.Shape();
  const hw = w / 2;
  const hh = h / 2;
  shape.moveTo(-hw + r, -hh);
  shape.lineTo(hw - r, -hh);
  shape.quadraticCurveTo(hw, -hh, hw, -hh + r);
  shape.lineTo(hw, hh - r);
  shape.quadraticCurveTo(hw, hh, hw - r, hh);
  shape.lineTo(-hw + r, hh);
  shape.quadraticCurveTo(-hw, hh, -hw, hh - r);
  shape.lineTo(-hw, -hh + r);
  shape.quadraticCurveTo(-hw, -hh, -hw + r, -hh);

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: d,
    bevelEnabled: true,
    bevelThickness: b,
    bevelSize: b,
    bevelSegments: 3,
    curveSegments: 6,
  });
  geo.translate(0, 0, -d / 2);

  // Subtle plump convex puffing across the front/back cushion belly so highlights roll organically
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const invHalfL = 1 / Math.max(0.1, length * 0.5);
  const invHalfH = 1 / Math.max(0.1, height * 0.5);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const nx = Math.min(1, Math.abs(x) * invHalfL);
    const ny = Math.min(1, Math.abs(y) * invHalfH);
    const swell = Math.cos(nx * Math.PI * 0.5) * Math.cos(ny * Math.PI * 0.5);
    pos.setZ(i, z + Math.sign(z) * swell * thickness * 0.085);
    pos.setY(i, y + (y > 0 ? swell * height * 0.035 : 0));
  }
  geo.computeVertexNormals();
  scaleUVs(geo, 0.42, 0.72);
  return geo;
}

/**
 * Builds a smooth curved corner cushion arc extruded vertically (before rotating -PI/2 around X).
 * Radial bounds after bevel match [rInner, rOuter]; vertical bounds span [0, height] when placed at y = yBase + bevel.
 */
function makeCurvedCornerGeo(
  rInner: number,
  rOuter: number,
  height: number,
  startAngle: number,
  endAngle: number,
  bevel = 0.13,
  segments = 20,
): THREE.ExtrudeGeometry {
  const b = Math.min(bevel, (rOuter - rInner) * 0.34, height * 0.34);
  const ri = rInner + b;
  const ro = rOuter - b;
  const depth = Math.max(0.05, height - 2 * b);

  const shape = new THREE.Shape();
  shape.absarc(0, 0, ro, startAngle, endAngle, false);
  shape.absarc(0, 0, ri, endAngle, startAngle, true);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: b,
    bevelSize: b,
    bevelSegments: 3,
    curveSegments: segments,
  });
  geo.computeVertexNormals();
  scaleUVs(geo, 0.38, 0.38);
  return geo;
}

/** Builds a tensioned arched canvas canopy surface (curved in depth + subtle rib tension bays across width). */
function makeArchedCanopyGeo(
  width: number,
  depth: number,
  archRise = 0.34,
  bays = 4,
  segsX = 24,
  segsZ = 10,
): THREE.BufferGeometry {
  const geo = new THREE.PlaneGeometry(width, depth, segsX, segsZ);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const u = (x + width / 2) / width; // 0..1 across width
    const v = (z + depth / 2) / depth; // 0..1 back->front
    // Smooth barrel vault arch from back to front + subtle concave canvas tension sag between steel ribs
    const arch = Math.sin(v * Math.PI) * archRise;
    const pitchDrop = (v - 0.5) * -0.45;
    const bayPhase = Math.abs(Math.sin(u * Math.PI * bays));
    const ribSag = -bayPhase * 0.065 * Math.sin(v * Math.PI);
    pos.setY(i, arch + pitchDrop + ribSag);
  }
  geo.computeVertexNormals();
  return geo;
}

/** Builds a gently scalloped canvas valance strip for stadium awnings & clubhouse snack bar. */
function makeScallopedValanceGeo(width: number, height: number, scallops = 10): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  const hw = width / 2;
  shape.moveTo(-hw, height / 2);
  shape.lineTo(hw, height / 2);
  shape.lineTo(hw, -height * 0.15);
  const step = width / scallops;
  for (let i = scallops - 1; i >= 0; i--) {
    const xMid = -hw + (i + 0.5) * step;
    const xLeft = -hw + i * step;
    shape.quadraticCurveTo(xMid, -height * 0.72, xLeft, -height * 0.15);
  }
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, { depth: 0.05, bevelEnabled: false, curveSegments: 6 });
  geo.translate(0, 0, -0.025);
  // Normalize UVs [0..1] across width & height so striped canopy texture aligns cleanly
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const uvs = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    uvs[i * 2] = (pos.getX(i) + hw) / width;
    uvs[i * 2 + 1] = 1 - (pos.getY(i) + height * 0.5) / height;
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.computeVertexNormals();
  return geo;
}

/**
 * Organically displaced sculpted foliage cluster geometry (`IcosahedronGeometry(1, 2)`
 * sculpted with multi-frequency deterministic leaf-tuft undulations so meadow crowns look
 * lush and hand-sculpted rather than smooth plastic balls).
 */
function makeOrganicFoliageClusterGeo(seedOffset = 0): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(1.0, 11, 8);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const dir = v.clone().normalize();
    // 3-frequency deterministic 3D tuft billows
    const w1 =
      Math.sin(dir.x * 3.8 + seedOffset) *
      Math.cos(dir.y * 3.4 - seedOffset * 0.7) *
      Math.sin(dir.z * 3.6 + seedOffset * 1.3);
    const w2 =
      Math.sin((dir.x + dir.z) * 6.2 + seedOffset * 2.1) *
      Math.cos((dir.y - dir.x) * 5.8 - seedOffset);
    const w3 = Math.cos(dir.x * 9.5 + dir.y * 8.7 + dir.z * 9.1 + seedOffset);
    let r = 1.0 + w1 * 0.16 + w2 * 0.085 + w3 * 0.038;
    // Slight natural gravity flattening at underside of foliage canopy
    if (dir.y < -0.2) r *= 1.0 - (-dir.y - 0.2) * 0.18;
    pos.setXYZ(i, dir.x * r, dir.y * r, dir.z * r);
  }
  geo.computeVertexNormals();
  return geo;
}

/** Gnarled tapered tree trunk with flared root buttresses and subtle organic bend. */
function makeGnarledTrunkGeo(height = 3.6, rTop = 0.34, rBot = 0.62): THREE.BufferGeometry {
  const geo = new THREE.CylinderGeometry(rTop, rBot, height, 10, 8);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    const y = pos.getY(i);
    let z = pos.getZ(i);
    const t = (y + height / 2) / height; // 0 at ground -> 1 at crown
    const ang = Math.atan2(z, x);
    // Flared buttress roots near base + subtle organic bark flutes
    const rootFlare = Math.pow(Math.max(0, 1 - t * 2.8), 2) * (0.24 + 0.14 * Math.sin(ang * 5));
    const flute = 1 + Math.sin(ang * 5 + t * 2.2) * 0.07 + rootFlare;
    x *= flute;
    z *= flute;
    // Gentle natural S-curve lean
    x += Math.sin(t * Math.PI) * 0.14;
    z += Math.sin(t * Math.PI * 1.4) * 0.08;
    pos.setXYZ(i, x, y, z);
  }
  geo.computeVertexNormals();
  return geo;
}

/** Scalloped multi-frond evergreen bough tier for sculpted snow-draped alpine pines. */
function makeScallopedPineBoughGeo(lobes = 8): THREE.BufferGeometry {
  const geo = new THREE.ConeGeometry(1.0, 1.0, lobes * 2, 4);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const t = 0.5 - y; // 0 at apex -> 1 at bottom skirt
    if (t > 0.05) {
      const ang = Math.atan2(z, x);
      const wave = Math.sin(ang * lobes) * 0.5 + 0.5;
      const radialScale = 0.88 + wave * 0.24 * Math.pow(t, 0.8);
      const droop = -wave * 0.09 * t * t;
      pos.setXYZ(i, x * radialScale, y + droop, z * radialScale);
    }
  }
  geo.computeVertexNormals();
  return geo;
}

/** Curved segmented fibrous palm trunk with tapered flared base & ringed leaf-scar bulges. */
function makeSegmentedPalmTrunkGeo(
  curve: THREE.QuadraticBezierCurve3,
  tubularSegs = 22,
  radialSegs = 9,
): THREE.BufferGeometry {
  const geo = new THREE.TubeGeometry(curve, tubularSegs, 0.26, radialSegs, false);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const center = new THREE.Vector3();
  const v = new THREE.Vector3();
  const ringStride = radialSegs + 1;
  for (let ti = 0; ti <= tubularSegs; ti++) {
    const t = ti / tubularSegs;
    curve.getPointAt(t, center);
    // Wide root flare at bottom, slim under crown, plus periodic palm ring segments!
    const taper = 1.48 - t * 0.62 + Math.pow(Math.max(0, 1 - t * 4), 2) * 0.35;
    const segRing = 1.0 + Math.pow(Math.abs(Math.sin(t * Math.PI * 11)), 2.2) * 0.14;
    const scale = taper * segRing;
    for (let ri = 0; ri < ringStride; ri++) {
      const idx = ti * ringStride + ri;
      v.fromBufferAttribute(pos, idx);
      v.sub(center).multiplyScalar(scale).add(center);
      pos.setXYZ(idx, v.x, v.y, v.z);
    }
  }
  geo.computeVertexNormals();
  return geo;
}

/** Arched ribbed palm frond with raised central midrib ridge, feathered leaflet edge & graceful droop. */
function makeRibbedPalmFrondGeo(): THREE.BufferGeometry {
  const segsLen = 14;
  const segsW = 4; // -2, -1, 0 (midrib), +1, +2
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const length = 3.45;

  for (let iy = 0; iy <= segsLen; iy++) {
    const t = iy / segsLen; // 0 at stem -> 1 at tip
    const baseW = Math.sin(Math.pow(t, 0.72) * Math.PI) * 0.68;
    // Slight feathered leaflet serration along outer edges
    const feather = iy > 1 && iy < segsLen ? (iy % 2 === 0 ? 1.0 : 0.78) : 1.0;
    const halfW = baseW * feather;
    const yForward = t * length;
    // Graceful upward arch then tropical droop at tip
    const archY = Math.sin(t * Math.PI * 0.85) * 0.55 - t * t * 1.15;

    for (let ix = 0; ix <= segsW; ix++) {
      const s = (ix / segsW) * 2 - 1; // -1..+1
      const x = s * halfW;
      // Raised crisp central midrib ridge + subtle V-trough fold down leaflets
      const ridge = (1 - Math.abs(s)) * 0.11 * (1 - t * 0.55) - s * s * 0.09 * Math.sin(t * Math.PI);
      positions.push(x, archY + ridge, yForward);
      uvs.push(ix / segsW, t);
    }
  }

  const rowStride = segsW + 1;
  for (let iy = 0; iy < segsLen; iy++) {
    for (let ix = 0; ix < segsW; ix++) {
      const a = iy * rowStride + ix;
      const b = a + 1;
      const c = a + rowStride;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/** Sculpted curved 10-panel beach parasol dome with subtle scalloped droop between ribs. */
function makeCurvedParasolGeo(radius = 2.25, height = 0.82, panels = 10): THREE.BufferGeometry {
  const rings = 5;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const segsAng = panels * 2;

  for (let ir = 0; ir <= rings; ir++) {
    const v = ir / rings; // 0 apex -> 1 rim
    const r = radius * v;
    const domeY = height * (1 - Math.pow(v, 1.55));
    for (let ia = 0; ia <= segsAng; ia++) {
      const u = ia / segsAng;
      const ang = u * Math.PI * 2;
      const betweenRibs = ia % 2 === 1 ? 1 : 0;
      const sag = betweenRibs * 0.055 * v * v;
      const rScallop = r * (1 - betweenRibs * 0.03 * v);
      positions.push(Math.cos(ang) * rScallop, domeY - sag, Math.sin(ang) * rScallop);
      uvs.push(u, v);
    }
  }
  const stride = segsAng + 1;
  for (let ir = 0; ir < rings; ir++) {
    for (let ia = 0; ia < segsAng; ia++) {
      const a = ir * stride + ia;
      const b = a + 1;
      const c = a + stride;
      const d = c + 1;
      indices.push(a, b, c, b, d, c);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

// ---------------------------------------------------------------------------
// Procedural Canvas Textures (fresh per rebuild -> disposed cleanly by disposeTree)
// ---------------------------------------------------------------------------

function makeRichPitchTexture(biome: BiomeId, teamSize: number): THREE.CanvasTexture {
  const w = 2048;
  const h = 1200;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d')!;
  const rng = createRng(biome === 'meadow' ? 101 : biome === 'peak' ? 202 : 303);

  const pitchW = ARENA.halfW * 2 + 2.8;
  const pitchD = ARENA.halfZ * 2 + 2.8;
  const pxPerUnitX = w / pitchW;
  const pxPerUnitZ = h / pitchD;
  const padX = Math.round(1.4 * pxPerUnitX);
  const padY = Math.round(1.4 * pxPerUnitZ);
  const fw = w - padX * 2;
  const fh = h - padY * 2;
  const cornerPx = Math.round(ARENA.cornerR * pxPerUnitX);

  // 1. Outer perimeter turf/ice/sand apron under bumper walls
  g.fillStyle = biome === 'peak' ? '#366082' : biome === 'canyon' ? '#875529' : '#1e4d1b';
  g.fillRect(0, 0, w, h);

  // 2. Mowed / groomed 18 alternating stripes clipped inside arena pad (soft feathered seams on meadow)
  const stripes = 18;
  const stripeCols =
    biome === 'peak'
      ? ['#6da6ca', '#5c94b8']
      : biome === 'canyon'
        ? ['#be8a50', '#b17e46']
        : ['#367f34', '#2e732d'];

  g.save();
  g.beginPath();
  g.rect(padX - 18, padY - 18, fw + 36, fh + 36);
  g.clip();
  const stripeW = (fw + 36) / stripes;
  for (let i = 0; i < stripes; i++) {
    const sx = padX - 18 + i * stripeW;
    g.fillStyle = stripeCols[i % 2];
    g.fillRect(sx, padY - 18, stripeW + 2, fh + 36);
    if (biome === 'meadow' && i > 0) {
      // Soft mown transition feather so stripe edges feel velvety rather than razor-sharp
      const fg = g.createLinearGradient(sx - 10, 0, sx + 10, 0);
      fg.addColorStop(0, stripeCols[(i - 1) % 2]);
      fg.addColorStop(1, stripeCols[i % 2]);
      g.fillStyle = fg;
      g.fillRect(sx - 10, padY - 18, 20, fh + 36);
    }
  }

  // Soft sunlit center luminance roll-off across pitch
  const sunGlow = g.createRadialGradient(w * 0.5, h * 0.48, 80, w * 0.5, h * 0.5, w * 0.54);
  if (biome === 'meadow') {
    sunGlow.addColorStop(0, 'rgba(255, 248, 196, 0.06)');
    sunGlow.addColorStop(0.65, 'rgba(255, 244, 180, 0.02)');
    sunGlow.addColorStop(1, 'rgba(10, 40, 12, 0.28)');
  } else if (biome === 'peak') {
    sunGlow.addColorStop(0, 'rgba(230, 246, 255, 0.10)');
    sunGlow.addColorStop(0.6, 'rgba(155, 208, 240, 0.04)');
    sunGlow.addColorStop(1, 'rgba(16, 48, 84, 0.30)');
  } else {
    sunGlow.addColorStop(0, 'rgba(255, 232, 175, 0.08)');
    sunGlow.addColorStop(0.65, 'rgba(240, 182, 108, 0.02)');
    sunGlow.addColorStop(1, 'rgba(88, 42, 14, 0.28)');
  }
  g.fillStyle = sunGlow;
  g.fillRect(0, 0, w, h);

  // 3. Biome-specific rich organic surface detail
  if (biome === 'meadow') {
    // Broad soft painterly grass tonal clouds (velvety manicured stadium lawn, zero harsh noise)
    for (let i = 0; i < 160; i++) {
      const bx = rng() * w;
      const by = rng() * h;
      const br = 48 + rng() * 110;
      const gr = g.createRadialGradient(bx, by, 8, bx, by, br);
      const warm = rng() > 0.48;
      gr.addColorStop(0, warm ? 'rgba(96, 162, 62, 0.045)' : 'rgba(18, 58, 20, 0.052)');
      gr.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = gr;
      g.fillRect(bx - br, by - br, br * 2, br * 2);
    }
    // Delicate ultra-soft organic lawn texture (replaces jarring high-contrast pixel speckles)
    for (let i = 0; i < 4500; i++) {
      const gx = rng() * w;
      const gy = rng() * h;
      const bright = rng() > 0.5;
      g.fillStyle = bright ? 'rgba(146, 196, 108, 0.022)' : 'rgba(14, 44, 14, 0.026)';
      g.fillRect(gx, gy, 3 + rng() * 3, 4 + rng() * 5);
    }
    const addEarthWear = (cx: number, cy: number, rx: number, ry: number, alpha: number) => {
      for (let k = 0; k < 4; k++) {
        const ox = (rng() - 0.5) * rx * 0.22;
        const oy = (rng() - 0.5) * ry * 0.22;
        const gr = g.createRadialGradient(cx + ox, cy + oy, rx * 0.1, cx + ox, cy + oy, rx);
        gr.addColorStop(0, `rgba(116, 84, 48, ${alpha})`);
        gr.addColorStop(0.55, `rgba(98, 72, 38, ${alpha * 0.5})`);
        gr.addColorStop(1, 'rgba(98, 72, 38, 0)');
        g.save();
        g.translate(cx + ox, cy + oy);
        g.scale(1, ry / rx);
        g.fillStyle = gr;
        g.beginPath();
        g.arc(0, 0, rx, 0, Math.PI * 2);
        g.fill();
        g.restore();
      }
    };
    addEarthWear(padX + 52, h / 2, 86, 155, 0.16);
    addEarthWear(w - padX - 52, h / 2, 86, 155, 0.16);
    addEarthWear(padX + 220, h / 2, 26, 26, 0.18);
    addEarthWear(w - padX - 220, h / 2, 26, 26, 0.18);
    addEarthWear(w / 2, h / 2, 34, 34, 0.12);
  } else if (biome === 'peak') {
    for (let i = 0; i < 180; i++) {
      const bx = rng() * w;
      const by = rng() * h;
      const br = 34 + rng() * 94;
      const gr = g.createRadialGradient(bx, by, 4, bx, by, br);
      gr.addColorStop(0, rng() > 0.45 ? 'rgba(198, 232, 252, 0.11)' : 'rgba(28, 76, 122, 0.16)');
      gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr;
      g.fillRect(bx - br, by - br, br * 2, br * 2);
    }
    // Crisp subsurface fractured glacial ice cracks (deep glacial crevice + crisp upper fracture)
    for (let i = 0; i < 46; i++) {
      let cx = rng() * w;
      let cy = rng() * h;
      const pts: [number, number][] = [[cx, cy]];
      for (let s = 0; s < 5; s++) {
        cx += (rng() - 0.5) * 68;
        cy += (rng() - 0.5) * 54;
        pts.push([cx, cy]);
      }
      g.strokeStyle = 'rgba(20, 56, 92, 0.34)';
      g.lineWidth = 3.4;
      g.beginPath();
      pts.forEach(([px, py], idx) => (idx === 0 ? g.moveTo(px + 2, py + 2) : g.lineTo(px + 2, py + 2)));
      g.stroke();
      g.strokeStyle = 'rgba(220, 244, 255, 0.36)';
      g.lineWidth = 1.6;
      g.beginPath();
      pts.forEach(([px, py], idx) => (idx === 0 ? g.moveTo(px, py) : g.lineTo(px, py)));
      g.stroke();
    }
    g.strokeStyle = 'rgba(228, 246, 255, 0.24)';
    g.lineWidth = 1.5;
    for (let i = 0; i < 280; i++) {
      const sx = rng() * w;
      const sy = rng() * h;
      const sr = 24 + rng() * 75;
      const sa = rng() * Math.PI * 2;
      g.beginPath();
      g.arc(sx, sy, sr, sa, sa + 0.5 + rng() * 0.9);
      g.stroke();
    }
  } else {
    // Soft sun-baked coastal sand swells (gentle wind ripples, zero harsh zebra lines)
    for (let y = 0; y < h; y += 44) {
      g.strokeStyle = y % 88 === 0 ? 'rgba(232, 194, 134, 0.045)' : 'rgba(116, 66, 26, 0.042)';
      g.lineWidth = 14;
      g.beginPath();
      for (let x = 0; x <= w; x += 80) {
        const wy = y + Math.sin(x * 0.006 + y * 0.018) * 8;
        if (x === 0) g.moveTo(x, wy);
        else g.lineTo(x, wy);
      }
      g.stroke();
    }
    for (let i = 0; i < 4500; i++) {
      g.fillStyle = rng() > 0.5 ? 'rgba(236, 204, 148, 0.025)' : 'rgba(98, 52, 18, 0.028)';
      g.fillRect(rng() * w, rng() * h, 3, 3);
    }
    for (const gx of [padX + 64, w - padX - 64]) {
      const gr = g.createRadialGradient(gx, h / 2, 12, gx, h / 2, 130);
      gr.addColorStop(0, 'rgba(116, 62, 22, 0.18)');
      gr.addColorStop(1, 'rgba(116, 62, 22, 0)');
      g.fillStyle = gr;
      g.fillRect(gx - 130, h / 2 - 150, 260, 300);
    }
  }

  // 4. Subtle painted midfield stadium emblem watermark
  g.save();
  g.translate(w / 2, h / 2);
  g.fillStyle =
    biome === 'peak'
      ? 'rgba(24, 68, 108, 0.16)'
      : biome === 'canyon'
        ? 'rgba(148, 72, 26, 0.14)'
        : 'rgba(225, 240, 200, 0.075)';
  const pts = biome === 'peak' ? 6 : biome === 'canyon' ? 10 : 8;
  g.beginPath();
  for (let i = 0; i < pts * 2; i++) {
    const a = (i * Math.PI) / pts - Math.PI / 2;
    const rad = i % 2 === 0 ? 116 : 60;
    const px = Math.cos(a) * rad;
    const py = Math.sin(a) * rad;
    if (i === 0) g.moveTo(px, py);
    else g.lineTo(px, py);
  }
  g.closePath();
  g.fill();
  g.beginPath();
  g.arc(0, 0, 44, 0, Math.PI * 2);
  g.fillStyle =
    biome === 'peak'
      ? 'rgba(215, 240, 255, 0.12)'
      : biome === 'canyon'
        ? 'rgba(242, 214, 165, 0.085)'
        : 'rgba(225, 240, 200, 0.085)';
  g.fill();
  g.restore();

  // 5. Crisp Biome-Styled Organic Field Markings
  const traceRoundedPitch = () => {
    const x0 = padX;
    const y0 = padY;
    const x1 = w - padX;
    const y1 = h - padY;
    const cr = cornerPx;
    g.beginPath();
    g.moveTo(x0 + cr, y0);
    g.lineTo(x1 - cr, y0);
    g.quadraticCurveTo(x1, y0, x1, y0 + cr);
    g.lineTo(x1, y1 - cr);
    g.quadraticCurveTo(x1, y1, x1 - cr, y1);
    g.lineTo(x0 + cr, y1);
    g.quadraticCurveTo(x0, y1, x0, y1 - cr);
    g.lineTo(x0, y0 + cr);
    g.quadraticCurveTo(x0, y0, x0 + cr, y0);
    g.closePath();
  };

  const mainLineColor =
    biome === 'peak'
      ? 'rgba(236, 246, 255, 0.86)'
      : biome === 'canyon'
        ? 'rgba(248, 238, 218, 0.86)'
        : 'rgba(248, 250, 245, 0.88)';
  const underHaloColor =
    biome === 'peak'
      ? 'rgba(18, 58, 96, 0.38)'
      : biome === 'canyon'
        ? 'rgba(148, 62, 24, 0.36)'
        : 'rgba(14, 46, 12, 0.30)';

  const boxW = 300;
  const boxH = teamSize >= 4 ? 720 : 590;
  const sixW = 122;
  const sixH = teamSize >= 4 ? 465 : 325;

  if (biome === 'peak') {
    g.fillStyle = 'rgba(34, 96, 152, 0.26)';
    g.beginPath();
    g.arc(padX, h / 2, sixH * 0.44, -Math.PI / 2, Math.PI / 2);
    g.closePath();
    g.fill();
    g.beginPath();
    g.arc(w - padX, h / 2, sixH * 0.44, Math.PI / 2, Math.PI * 1.5);
    g.closePath();
    g.fill();
  }

  const drawFieldMarkings = (strokeCol: string, lineW: number) => {
    g.strokeStyle = strokeCol;
    g.lineWidth = lineW;
    g.lineCap = 'round';
    g.lineJoin = 'round';

    traceRoundedPitch();
    g.stroke();

    g.beginPath();
    g.moveTo(w / 2, padY);
    g.lineTo(w / 2, h - padY);
    g.stroke();

    g.beginPath();
    g.arc(w / 2, h / 2, 168, 0, Math.PI * 2);
    g.stroke();

    g.strokeRect(padX, (h - boxH) / 2, boxW, boxH);
    g.strokeRect(w - padX - boxW, (h - boxH) / 2, boxW, boxH);
    g.strokeRect(padX, (h - sixH) / 2, sixW, sixH);
    g.strokeRect(w - padX - sixW, (h - sixH) / 2, sixW, sixH);

    g.beginPath();
    g.arc(padX + 220, h / 2, 134, -0.88, 0.88);
    g.stroke();
    g.beginPath();
    g.arc(w - padX - 220, h / 2, 134, Math.PI - 0.88, Math.PI + 0.88);
    g.stroke();

    const crArc = 42;
    g.beginPath();
    g.arc(padX + cornerPx * 0.36, padY + cornerPx * 0.36, crArc, 0, Math.PI / 2);
    g.stroke();
    g.beginPath();
    g.arc(w - padX - cornerPx * 0.36, padY + cornerPx * 0.36, crArc, Math.PI / 2, Math.PI);
    g.stroke();
    g.beginPath();
    g.arc(padX + cornerPx * 0.36, h - padY - cornerPx * 0.36, crArc, -Math.PI / 2, 0);
    g.stroke();
    g.beginPath();
    g.arc(w - padX - cornerPx * 0.36, h - padY - cornerPx * 0.36, crArc, Math.PI, Math.PI * 1.5);
    g.stroke();
  };

  drawFieldMarkings(underHaloColor, 15);
  drawFieldMarkings(mainLineColor, 9);

  if (biome === 'peak') {
    g.strokeStyle = 'rgba(196, 42, 54, 0.78)';
    g.lineWidth = 10;
    g.beginPath();
    g.moveTo(w / 2, padY + 6);
    g.lineTo(w / 2, h - padY - 6);
    g.stroke();

    g.strokeStyle = 'rgba(22, 78, 138, 0.68)';
    g.lineWidth = 7;
    g.beginPath();
    g.arc(w / 2, h / 2, 168, 0, Math.PI * 2);
    g.stroke();
    g.beginPath();
    g.arc(padX, h / 2, sixH * 0.44, -Math.PI / 2, Math.PI / 2);
    g.stroke();
    g.beginPath();
    g.arc(w - padX, h / 2, sixH * 0.44, Math.PI / 2, Math.PI * 1.5);
    g.stroke();
  }

  g.fillStyle = mainLineColor;
  for (const [sx, sy, sr] of [
    [w / 2, h / 2, 14],
    [padX + 220, h / 2, 10],
    [w - padX - 220, h / 2, 10],
  ]) {
    g.beginPath();
    g.arc(sx, sy, sr, 0, Math.PI * 2);
    g.fill();
  }

  if (biome === 'meadow') {
    for (let i = 0; i < 4800; i++) {
      g.fillStyle = 'rgba(42, 114, 34, 0.18)';
      g.fillRect(padX + rng() * fw, padY + rng() * fh, 2, 5);
    }
  }

  g.restore();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function makeDiamondNetTexture(alpha = 0.86, strokeRgb = '248, 250, 252', lineW = 5): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const g = c.getContext('2d')!;
  g.clearRect(0, 0, 256, 256);

  const step = 32;
  const drawGrid = (col: string, w: number, off: number) => {
    g.strokeStyle = col;
    g.lineWidth = w;
    for (let i = -256; i <= 512; i += step) {
      g.beginPath();
      g.moveTo(i + off, off);
      g.lineTo(i + 256 + off, 256 + off);
      g.stroke();
      g.beginPath();
      g.moveTo(i + off, 256 + off);
      g.lineTo(i + 256 + off, off);
      g.stroke();
    }
  };
  drawGrid(`rgba(20, 32, 48, ${alpha * 0.28})`, lineW + 2, 2);
  drawGrid(`rgba(${strokeRgb}, ${alpha})`, lineW, 0);

  g.fillStyle = `rgba(${strokeRgb}, ${Math.min(1, alpha + 0.1)})`;
  for (let y = 0; y <= 256; y += step / 2) {
    for (let x = 0; x <= 256; x += step / 2) {
      if ((Math.round(x / (step / 2)) + Math.round(y / (step / 2))) % 2 === 0) {
        g.beginPath();
        g.arc(x, y, lineW * 0.55, 0, Math.PI * 2);
        g.fill();
      }
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3.2, 1.8);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeAdBoardTexture(spec: AdBoardSpec): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 128;
  const g = c.getContext('2d')!;

  const grad = g.createLinearGradient(0, 0, 512, 128);
  grad.addColorStop(0, spec.bg);
  grad.addColorStop(1, spec.bg2);
  g.fillStyle = grad;
  g.fillRect(0, 0, 512, 128);

  // Subtle satin diagonal graphic ribbons
  g.fillStyle = 'rgba(255,255,255,0.14)';
  g.beginPath();
  g.moveTo(0, 0);
  g.lineTo(145, 0);
  g.lineTo(88, 128);
  g.lineTo(0, 128);
  g.closePath();
  g.fill();
  g.fillStyle = 'rgba(255,255,255,0.07)';
  g.beginPath();
  g.moveTo(165, 0);
  g.lineTo(200, 0);
  g.lineTo(143, 128);
  g.lineTo(108, 128);
  g.closePath();
  g.fill();

  // Clean top/bottom accent stripes
  g.fillStyle = spec.accent;
  g.fillRect(0, 6, 512, 6);
  g.fillRect(0, 116, 512, 6);

  // Emblem badge
  g.save();
  g.translate(50, 64);
  g.fillStyle = spec.accent;
  g.beginPath();
  g.arc(0, 0, 26, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = 'rgba(15, 23, 42, 0.85)';
  if (spec.icon === 'bolt') {
    g.beginPath();
    g.moveTo(4, -16);
    g.lineTo(-10, 2);
    g.lineTo(0, 2);
    g.lineTo(-5, 16);
    g.lineTo(11, -3);
    g.lineTo(1, -3);
    g.closePath();
    g.fill();
  } else if (spec.icon === 'star') {
    g.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = (i * Math.PI) / 5 - Math.PI / 2;
      const r = i % 2 === 0 ? 15 : 7;
      if (i === 0) g.moveTo(Math.cos(a) * r, Math.sin(a) * r);
      else g.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    g.closePath();
    g.fill();
  } else {
    g.beginPath();
    g.arc(0, 0, 10, 0, Math.PI * 2);
    g.fill();
  }
  g.restore();

  // Crisp subtle metallic inset shadow border (replaces heavy cartoon black box)
  g.strokeStyle = 'rgba(255, 255, 255, 0.28)';
  g.lineWidth = 4;
  g.strokeRect(4, 4, 504, 120);

  // Clean sponsor typography with soft drop shadow
  g.font = '900 37px "Trebuchet MS", sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.shadowColor = 'rgba(15, 23, 42, 0.42)';
  g.shadowBlur = 5;
  g.shadowOffsetY = 3;
  g.fillStyle = spec.fg;
  g.fillText(spec.text, 284, 66);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function makeStripedCanopyTexture(colA: string, colB: string, stripeCount = 8): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 256;
  const g = c.getContext('2d')!;
  const sw = c.width / stripeCount;

  for (let i = 0; i < stripeCount; i++) {
    g.fillStyle = i % 2 === 0 ? colA : colB;
    g.fillRect(i * sw, 0, sw + 1, c.height);
    // Subtle woven stitch seam shading along stripe join
    g.fillStyle = 'rgba(15, 23, 42, 0.09)';
    g.fillRect(i * sw, 0, 3, c.height);
  }
  const lg = g.createLinearGradient(0, 0, 0, c.height);
  lg.addColorStop(0, 'rgba(255,255,255,0.18)');
  lg.addColorStop(0.7, 'rgba(255,255,255,0)');
  lg.addColorStop(1, 'rgba(15,23,42,0.22)');
  g.fillStyle = lg;
  g.fillRect(0, 0, c.width, c.height);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function makeBannerTexture(title: string, bg: string, fg: string, border = '#ffd84a'): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 128;
  const g = c.getContext('2d')!;
  const grad = g.createLinearGradient(0, 0, 0, 128);
  grad.addColorStop(0, bg);
  grad.addColorStop(1, '#0f172a');
  g.fillStyle = grad;
  g.fillRect(0, 0, 512, 128);
  g.strokeStyle = border;
  g.lineWidth = 8;
  g.strokeRect(8, 8, 496, 112);

  g.font = '900 46px "Trebuchet MS", sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.shadowColor = 'rgba(0, 0, 0, 0.45)';
  g.shadowBlur = 6;
  g.shadowOffsetY = 3;
  g.fillStyle = fg;
  g.fillText(title, 256, 66);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function makeSoftGlowDiscTexture(innerHex: string, midHex: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const g = c.getContext('2d')!;
  const gr = g.createRadialGradient(64, 64, 4, 64, 64, 62);
  gr.addColorStop(0, innerHex);
  gr.addColorStop(0.42, midHex);
  gr.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeOceanSurfTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 128;
  const g = c.getContext('2d')!;
  g.clearRect(0, 0, 512, 128);
  const grad = g.createLinearGradient(0, 0, 0, 128);
  grad.addColorStop(0, 'rgba(255,250,240,0)');
  grad.addColorStop(0.35, 'rgba(220,250,255,0.45)');
  grad.addColorStop(0.65, 'rgba(255,252,245,0.88)');
  grad.addColorStop(0.88, 'rgba(255,248,232,0.55)');
  grad.addColorStop(1, 'rgba(255,248,232,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 512, 128);

  // Organic scalloped surf foam lace
  g.fillStyle = 'rgba(255, 255, 255, 0.72)';
  for (let i = 0; i < 42; i++) {
    const x = (i / 42) * 512;
    const y = 74 + Math.sin(i * 0.9) * 14;
    const rx = 14 + (i % 4) * 5;
    const ry = 5 + (i % 3) * 2;
    g.beginPath();
    g.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
    g.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.repeat.set(8, 1);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// ---------------------------------------------------------------------------
// Stylized Multi-Blade Grass Tuft & Starfish Geometries
// ---------------------------------------------------------------------------

function makeGrassTuftGeo(): THREE.BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const blades = [
    { rot: 0, lean: 0.22, h: 0.58, w: 0.14 },
    { rot: 1.55, lean: 0.26, h: 0.46, w: 0.12 },
    { rot: 3.1, lean: 0.28, h: 0.52, w: 0.13 },
    { rot: 4.7, lean: 0.24, h: 0.44, w: 0.12 },
  ];
  for (const b of blades) {
    const ca = Math.cos(b.rot);
    const sa = Math.sin(b.rot);
    const px = -sa * b.w * 0.5;
    const pz = ca * b.w * 0.5;
    const tx = ca * b.lean;
    const tz = sa * b.lean;
    positions.push(-px, 0, -pz, px, 0, pz, tx, b.h, tz);
    positions.push(px, 0, pz, -px, 0, -pz, tx, b.h, tz);
    for (let k = 0; k < 6; k++) normals.push(ca * 0.35, 0.9, sa * 0.35);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  return geo;
}

function makeStarfishGeo(): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const a = (i * Math.PI) / 5;
    const r = i % 2 === 0 ? 0.38 : 0.16;
    const x = Math.cos(a) * r;
    const y = Math.sin(a) * r;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.08,
    bevelEnabled: true,
    bevelThickness: 0.045,
    bevelSize: 0.035,
    bevelSegments: 3,
  });
  geo.rotateX(-Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

// ---------------------------------------------------------------------------
// Main Stadium Builder
// ---------------------------------------------------------------------------

export function buildToyboxStadium(opts: StadiumBuildOptions): StadiumBuildResult {
  const { biome, teamSize, usePhysical, scoreboardTex } = opts;
  const theme = BIOME_THEMES[biome];
  const rng = createRng(biome === 'meadow' ? 777 : biome === 'peak' ? 888 : 999);

  const group = new THREE.Group();
  group.name = `ToyboxStadium_${biome}`;
  const crowdGroup = new THREE.Group();
  crowdGroup.name = 'StadiumCrowd';
  const buntingFlags: THREE.Mesh[] = [];
  const animatedClouds = new THREE.Group();
  animatedClouds.name = 'AnimatedClouds';
  const animatedExtras: StadiumBuildResult['animatedExtras'] = [];

  // Shared cached procedural PBR maps (all marked userData.keep = true in SurfaceMaps!)
  const woodNorm = woodNormal();
  const woodRough = woodRoughness();
  const woodAlbedo = woodAlbedoTint();
  const concNorm = concreteNormal();
  const concRough = concreteRoughness();
  const concAoMap = concreteAo();
  const plastNorm = plasticNormal();
  const cushionNorm = vinylCushionNormal();
  const cushionRough = leatherRoughness();
  const canopyNorm = canopyFabricNormal();
  const leafNorm = foliageNormal();
  const leafRough = foliageRoughness();
  const metalNorm = brushedMetalNormal();
  const metalRough = brushedMetalRoughness();
  const barkNorm = barkNormal();

  // --- Rich PBR Material Factories (Zero cartoon outlines, authentic specular/roughness/AO) ---

  const makeBrushedMetal = (
    color: number,
    metalness = 0.85,
    roughness = 0.26,
    normalScale = 0.35,
    clearcoat = 0.0,
  ): THREE.MeshStandardMaterial => {
    if (usePhysical && clearcoat > 0) {
      return new THREE.MeshPhysicalMaterial({
        color,
        metalness,
        roughness,
        clearcoat,
        clearcoatRoughness: 0.14,
        normalMap: metalNorm,
        normalScale: new THREE.Vector2(normalScale, normalScale),
        roughnessMap: metalRough,
        envMapIntensity: 1.45,
      });
    }
    return new THREE.MeshStandardMaterial({
      color,
      metalness,
      roughness,
      normalMap: metalNorm,
      normalScale: new THREE.Vector2(normalScale, normalScale),
      roughnessMap: metalRough,
      envMapIntensity: 1.35,
    });
  };

  const makePaddedLeather = (color: number, normalScale = 0.52): THREE.MeshStandardMaterial => {
    if (usePhysical) {
      return new THREE.MeshPhysicalMaterial({
        color,
        roughness: 1.0,
        roughnessMap: cushionRough,
        metalness: 0.02,
        clearcoat: 0.58,
        clearcoatRoughness: 0.28,
        sheen: 0.18,
        sheenRoughness: 0.68,
        sheenColor: new THREE.Color(0xffffff),
        normalMap: cushionNorm,
        normalScale: new THREE.Vector2(normalScale, normalScale),
        envMapIntensity: 0.88,
      });
    }
    return new THREE.MeshStandardMaterial({
      color,
      roughness: 1.0,
      roughnessMap: cushionRough,
      metalness: 0.02,
      normalMap: cushionNorm,
      normalScale: new THREE.Vector2(normalScale, normalScale),
      envMapIntensity: 0.8,
    });
  };

  const makeCedarWood = (color: number, roughness = 0.92, normalScale = 0.42): THREE.MeshStandardMaterial =>
    new THREE.MeshStandardMaterial({
      color,
      map: woodAlbedo,
      roughness,
      metalness: 0.02,
      normalMap: woodNorm,
      normalScale: new THREE.Vector2(normalScale, normalScale),
      roughnessMap: woodRough,
      envMapIntensity: 0.82,
    });

  const makeCastConcrete = (color: number, withBakedAo = true): THREE.MeshStandardMaterial =>
    new THREE.MeshStandardMaterial({
      color,
      roughness: 0.95,
      metalness: 0.03,
      normalMap: concNorm,
      normalScale: new THREE.Vector2(0.38, 0.38),
      roughnessMap: concRough,
      aoMap: withBakedAo ? concAoMap : null,
      aoMapIntensity: withBakedAo ? 0.78 : 0.0,
      envMapIntensity: 0.72,
    });

  const makeCanopyCanvas = (map: THREE.Texture): THREE.MeshStandardMaterial => {
    if (usePhysical) {
      return new THREE.MeshPhysicalMaterial({
        map,
        normalMap: canopyNorm,
        normalScale: new THREE.Vector2(0.38, 0.38),
        roughness: 0.76,
        metalness: 0.0,
        sheen: 0.54,
        sheenRoughness: 0.74,
        sheenColor: new THREE.Color(0xfff8ed),
        side: THREE.DoubleSide,
        envMapIntensity: 0.85,
      });
    }
    return new THREE.MeshStandardMaterial({
      map,
      normalMap: canopyNorm,
      normalScale: new THREE.Vector2(0.36, 0.36),
      roughness: 0.74,
      metalness: 0.0,
      side: THREE.DoubleSide,
    });
  };

  const makeSatinPbr = (color: number, roughness = 0.28, clearcoat = 0.65): THREE.MeshStandardMaterial => {
    if (usePhysical) {
      return new THREE.MeshPhysicalMaterial({
        color,
        roughness,
        metalness: 0.05,
        clearcoat,
        clearcoatRoughness: 0.18,
        normalMap: plastNorm,
        normalScale: new THREE.Vector2(0.12, 0.12),
        envMapIntensity: 1.15,
      });
    }
    return new THREE.MeshStandardMaterial({
      color,
      roughness: Math.min(0.45, roughness + 0.08),
      metalness: 0.05,
      normalMap: plastNorm,
      normalScale: new THREE.Vector2(0.12, 0.12),
    });
  };

  const makeReflectiveGlass = (tint = 0xe8f6ff, opacity = 0.28): THREE.MeshStandardMaterial => {
    if (usePhysical) {
      return new THREE.MeshPhysicalMaterial({
        color: tint,
        metalness: 0.22,
        roughness: 0.06,
        clearcoat: 1.0,
        clearcoatRoughness: 0.04,
        transparent: true,
        opacity,
        depthWrite: false,
        envMapIntensity: 1.85,
      });
    }
    return new THREE.MeshStandardMaterial({
      color: tint,
      metalness: 0.28,
      roughness: 0.1,
      transparent: true,
      opacity,
      depthWrite: false,
      envMapIntensity: 1.5,
    });
  };

  // =========================================================================
  // 1. VIBRANT SKY DOME + SMOOTH SCULPTED PUFFY CLOUDS
  // =========================================================================
  const skyGeo = new THREE.SphereGeometry(156, 32, 20);
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uTop: { value: new THREE.Color(theme.skyTop) },
      uMid: { value: new THREE.Color(theme.skyMid) },
      uHor: { value: new THREE.Color(theme.skyHor) },
      uSunCol: { value: new THREE.Color(theme.skySun) },
      uSunDir: { value: new THREE.Vector3(0.42, 0.58, 0.48).normalize() },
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
      uniform vec3 uSunCol;
      uniform vec3 uSunDir;
      varying vec3 vDir;
      void main() {
        float h = clamp(vDir.y, 0.0, 1.0);
        vec3 col = mix(uHor, uMid, smoothstep(0.0, 0.24, h));
        col = mix(col, uTop, smoothstep(0.22, 0.78, h));
        float sunDot = max(dot(normalize(vDir), uSunDir), 0.0);
        col += uSunCol * (pow(sunDot, 12.0) * 0.16 + pow(sunDot, 80.0) * 0.42);
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const skyDome = new THREE.Mesh(skyGeo, skyMat);
  skyDome.renderOrder = -10;
  skyDome.userData.noAo = true;
  group.add(skyDome);

  // Ring of 14 smooth sculpted cumulus clouds (instanced)
  const cloudPuffGeo = new THREE.SphereGeometry(1.0, 10, 8);
  const cloudTopMat = new THREE.MeshStandardMaterial({
    color: theme.cloudTop,
    emissive: theme.cloudBot,
    emissiveIntensity: 0.08,
    roughness: 0.88,
    metalness: 0.0,
    fog: false,
  });
  const cloudCount = 14;
  const puffsPerCloud = 5;
  const cloudInst = new THREE.InstancedMesh(cloudPuffGeo, cloudTopMat, cloudCount * puffsPerCloud);
  cloudInst.castShadow = false;
  cloudInst.receiveShadow = false;
  cloudInst.userData.noAo = true;
  const tmpObj = new THREE.Object3D();
  const tmpCol = new THREE.Color();
  const puffOffsets: [number, number, number, number, number, number][] = [
    [0, 0.35, 0, 3.6, 2.2, 2.6],
    [-2.8, -0.1, 0.4, 2.5, 1.65, 2.1],
    [2.7, -0.05, -0.3, 2.6, 1.7, 2.1],
    [-1.2, 0.9, -0.5, 2.2, 1.8, 2.0],
    [1.3, 0.75, 0.6, 2.1, 1.6, 1.9],
  ];
  let cIdx = 0;
  for (let i = 0; i < cloudCount; i++) {
    const ang = (i / cloudCount) * Math.PI * 2 + (rng() - 0.5) * 0.18;
    const dist = 76 + rng() * 38;
    const cy = 15 + rng() * 14;
    const scale = 0.85 + rng() * 0.65;
    const cxPos = Math.cos(ang) * dist;
    const czPos = Math.sin(ang) * dist;
    for (let p = 0; p < puffsPerCloud; p++) {
      const [ox, oy, oz, sx, sy, sz] = puffOffsets[p];
      const cosA = Math.cos(-ang);
      const sinA = Math.sin(-ang);
      tmpObj.position.set(
        cxPos + (ox * cosA - oz * sinA) * scale,
        cy + oy * scale,
        czPos + (ox * sinA + oz * cosA) * scale,
      );
      tmpObj.rotation.set(0, -ang + p * 0.4, 0);
      tmpObj.scale.set(sx * scale, sy * scale, sz * scale);
      tmpObj.updateMatrix();
      cloudInst.setMatrixAt(cIdx, tmpObj.matrix);
      tmpCol.setHex(p === 0 || p >= 3 ? theme.cloudTop : theme.cloudBot);
      cloudInst.setColorAt(cIdx, tmpCol);
      cIdx++;
    }
  }
  cloudInst.instanceColor!.needsUpdate = true;
  animatedClouds.add(cloudInst);
  group.add(animatedClouds);

  // =========================================================================
  // 2. SURROUNDING PARK GROUND + BEVELLED STADIUM DECK + RICH PBR PITCH
  // =========================================================================
  const outerGroundNorm = cloneMap(
    biome === 'peak' ? snowNormal() : biome === 'canyon' ? sandRippleNormal() : feltNormal(),
    20,
    16,
  );
  const outerGroundRough = cloneMap(
    biome === 'canyon' ? sandRoughness() : feltRoughness(),
    16,
    12,
  );
  const parkGroundMat = new THREE.MeshStandardMaterial({
    color: theme.groundOuter,
    roughness: biome === 'peak' ? 0.62 : 0.94,
    metalness: 0.0,
    normalMap: outerGroundNorm,
    normalScale: new THREE.Vector2(biome === 'meadow' ? 0.16 : 0.34, biome === 'meadow' ? 0.16 : 0.34),
    roughnessMap: biome === 'peak' ? null : outerGroundRough,
    envMapIntensity: biome === 'peak' ? 0.62 : 0.45,
  });
  applyFarHeightFog(parkGroundMat);
  const parkGround = new THREE.Mesh(new THREE.PlaneGeometry(280, 220), parkGroundMat);
  parkGround.rotation.x = -Math.PI / 2;
  parkGround.position.y = -0.14;
  parkGround.receiveShadow = true;
  group.add(parkGround);

  // Raised Bevelled Stadium Apron Deck surrounding pitch & stands
  const apronW = ARENA.halfW * 2 + 17.5;
  const apronD = ARENA.halfZ * 2 + 19.5;
  const apronMat =
    biome === 'peak' && usePhysical
      ? new THREE.MeshPhysicalMaterial({
          color: theme.apronBorder,
          roughness: 0.34,
          metalness: 0.04,
          clearcoat: 0.48,
          clearcoatRoughness: 0.2,
          normalMap: cloneMap(snowNormal(), 12, 8),
          normalScale: new THREE.Vector2(0.38, 0.38),
          envMapIntensity: 0.68,
        })
      : new THREE.MeshStandardMaterial({
          color: theme.apronBorder,
          roughness: biome === 'peak' ? 0.46 : 0.9,
          metalness: 0.0,
          normalMap: cloneMap(
            biome === 'peak' ? snowNormal() : biome === 'canyon' ? sandRippleNormal() : feltNormal(),
            14,
            9,
          ),
          normalScale: new THREE.Vector2(0.46, 0.46),
          roughnessMap: biome === 'canyon' ? cloneMap(sandRoughness(), 12, 8) : null,
          envMapIntensity: 0.48,
        });
  const apronDeck = addPbrMesh(group, makeBevelledBoxGeo(apronW, 0.16, apronD, 0.05), apronMat, false, true);
  apronDeck.position.set(0, -0.075, -3.2);

  // Bevelled architectural stone/concrete outer stadium deck kerb collar
  const trimMat = makeCastConcrete(theme.apronTrim, false);
  const trimRim = addPbrMesh(group, makeBevelledBoxGeo(apronW + 0.75, 0.12, apronD + 0.75, 0.04), trimMat, false, true);
  trimRim.position.set(0, -0.095, -3.2);

  // Rich PBR Playmat Pitch (2048x1200 albedo + anisotropic mowed roughness + deep contact AO + sheen/clearcoat)
  const pitchW = ARENA.halfW * 2 + 2.8;
  const pitchD = ARENA.halfZ * 2 + 2.8;
  const pitchGeo = new THREE.PlaneGeometry(pitchW, pitchD);
  pitchGeo.setAttribute('uv1', pitchGeo.attributes.uv);

  const pitchColorTex = makeRichPitchTexture(biome, teamSize);
  const pitchNorm = cloneMap(
    biome === 'peak' ? iceNormal() : biome === 'canyon' ? sandRippleNormal() : feltNormal(),
    biome === 'peak' ? 7 : biome === 'canyon' ? 8 : 8,
    biome === 'peak' ? 4 : biome === 'canyon' ? 5 : 5,
  );
  const pitchRough = pitchRoughnessMap(biome);
  const pitchAoTex = pitchAo(pitchW, pitchD);

  let pitchMat: THREE.MeshStandardMaterial;
  if (usePhysical && biome === 'meadow') {
    pitchMat = new THREE.MeshPhysicalMaterial({
      map: pitchColorTex,
      normalMap: pitchNorm,
      normalScale: new THREE.Vector2(0.18, 0.18),
      roughnessMap: pitchRough,
      roughness: 1.0,
      metalness: 0.0,
      aoMap: pitchAoTex,
      aoMapIntensity: 0.96,
      sheen: 0.34,
      sheenRoughness: 0.86,
      sheenColor: new THREE.Color(0x8cbf68),
      envMapIntensity: 0.50,
    });
  } else if (usePhysical && biome === 'peak') {
    pitchMat = new THREE.MeshPhysicalMaterial({
      map: pitchColorTex,
      normalMap: pitchNorm,
      normalScale: new THREE.Vector2(0.24, 0.24),
      roughnessMap: pitchRough,
      roughness: 1.0,
      metalness: 0.06,
      aoMap: pitchAoTex,
      aoMapIntensity: 0.96,
      clearcoat: 0.72,
      clearcoatRoughness: 0.11,
      envMapIntensity: 0.85,
    });
  } else if (biome === 'canyon') {
    pitchMat = new THREE.MeshStandardMaterial({
      map: pitchColorTex,
      normalMap: pitchNorm,
      normalScale: new THREE.Vector2(0.14, 0.14),
      roughnessMap: pitchRough,
      roughness: 1.0,
      metalness: 0.0,
      aoMap: pitchAoTex,
      aoMapIntensity: 0.96,
      envMapIntensity: 0.50,
    });
  } else {
    pitchMat = new THREE.MeshStandardMaterial({
      map: pitchColorTex,
      normalMap: pitchNorm,
      normalScale: new THREE.Vector2(biome === 'peak' ? 0.24 : 0.18, biome === 'peak' ? 0.24 : 0.18),
      roughnessMap: pitchRough,
      roughness: 1.0,
      metalness: biome === 'peak' ? 0.08 : 0.0,
      aoMap: pitchAoTex,
      aoMapIntensity: 0.95,
      envMapIntensity: biome === 'peak' ? 0.82 : 0.50,
    });
  }
  const pitch = new THREE.Mesh(pitchGeo, pitchMat);
  pitch.rotation.x = -Math.PI / 2;
  pitch.position.y = 0.02;
  pitch.receiveShadow = true;
  group.add(pitch);

  // =========================================================================
  // 3. SCULPTED PADDED LEATHER/VINYL PERIMETER BUMPER WALLS + METALLIC CORNER LIGHTS
  // =========================================================================
  const wallGroup = new THREE.Group();
  const goalHalfZ = getGoalHalfZ(teamSize);
  const goalH = getGoalHeight(teamSize);
  const wallOffset = 0.36;
  const cx = ARENA.halfW - ARENA.cornerR; // 30.4
  const cz = ARENA.halfZ - ARENA.cornerR; // 15.9
  const cornerInnerR = ARENA.cornerR + wallOffset; // 3.96

  const wallMatLeft = makePaddedLeather(theme.wallLeft, 0.54);
  const wallMatRight = makePaddedLeather(theme.wallRight, 0.54);
  const wallMatCream = makePaddedLeather(theme.wallCream, 0.5);
  const wallMatGold = makeBrushedMetal(theme.wallGold, 0.84, 0.22, 0.34, 0.65);
  const wallPlinthMat = makeCastConcrete(theme.wallBase, false);
  const rubberSeamMat = new THREE.MeshStandardMaterial({
    color: 0x1e2633,
    roughness: 0.64,
    metalness: 0.12,
    normalMap: cushionNorm,
    normalScale: new THREE.Vector2(0.25, 0.25),
  });
  const chromeBezelMat = makeBrushedMetal(0xe8eef5, 0.9, 0.18, 0.32, 0.5);
  const brushedSteelMat = makeBrushedMetal(theme.steel, 0.85, 0.26, 0.38);

  const pickWallMat = (xPos: number, idx: number): THREE.Material => {
    if (Math.abs(xPos) < 5.2) return wallMatCream;
    if (xPos < 0) return idx % 2 === 0 ? wallMatLeft : wallMatCream;
    return idx % 2 === 0 ? wallMatCream : wallMatRight;
  };

  // --- NORTH PADDED WALL (plump sculpted multi-segment leather cushions on bevelled concrete kerb!) ---
  const northWallH = 1.48;
  const northWallT = 0.9;
  const northPlinthH = 0.21;
  const northZ = -(ARENA.halfZ + wallOffset + northWallT / 2);
  const northSegs = 8;
  const northSpan = cx * 2;
  const northSegLen = northSpan / northSegs;
  const northPillowGeo = makeRoundedPillowGeo(northSegLen - 0.08, northWallH, northWallT, 0.15);

  const northPlinth = addPbrMesh(
    wallGroup,
    makeBevelledBoxGeo(northSpan + 0.24, northPlinthH, northWallT + 0.12, 0.045, true),
    wallPlinthMat,
    true,
    true,
  );
  northPlinth.position.set(0, northPlinthH / 2, northZ);

  const seamCapGeoN = makeBevelledBoxGeo(0.11, northWallH * 0.88, northWallT * 0.86, 0.025);
  for (let i = 0; i < northSegs; i++) {
    const segX = -cx + northSegLen * (i + 0.5);
    const pad = addPbrMesh(wallGroup, northPillowGeo, pickWallMat(segX, i), true, true);
    pad.position.set(segX, northPlinthH + northWallH / 2 - 0.02, northZ);
    if (i > 0) {
      const isCenter = i === northSegs / 2;
      const seam = addPbrMesh(wallGroup, seamCapGeoN, isCenter ? wallMatGold : rubberSeamMat, false, true);
      seam.position.set(-cx + i * northSegLen, northPlinthH + northWallH * 0.44, northZ);
    }
  }

  // --- SOUTH PADDED WALL (low & sleek height 0.56 <= 0.58 so camera sightlines stay 100% open!) ---
  const southWallH = 0.43;
  const southWallT = 0.74;
  const southPlinthH = 0.13;
  const southZ = ARENA.halfZ + wallOffset + southWallT / 2;
  const southSegs = 8;
  const southSegLen = northSpan / southSegs;
  const southPillowGeo = makeRoundedPillowGeo(southSegLen - 0.08, southWallH, southWallT, 0.1);

  const southPlinth = addPbrMesh(
    wallGroup,
    makeBevelledBoxGeo(northSpan + 0.24, southPlinthH, southWallT + 0.1, 0.035, true),
    wallPlinthMat,
    false,
    true,
  );
  southPlinth.position.set(0, southPlinthH / 2, southZ);

  const seamCapGeoS = makeBevelledBoxGeo(0.1, southWallH * 0.84, southWallT * 0.84, 0.02);
  for (let i = 0; i < southSegs; i++) {
    const segX = -cx + southSegLen * (i + 0.5);
    const pad = addPbrMesh(wallGroup, southPillowGeo, pickWallMat(segX, i), false, true);
    pad.position.set(segX, southPlinthH + southWallH / 2 - 0.01, southZ);
    if (i > 0) {
      const seam = addPbrMesh(
        wallGroup,
        seamCapGeoS,
        i === southSegs / 2 ? wallMatGold : rubberSeamMat,
        false,
        true,
      );
      seam.position.set(-cx + i * southSegLen, southPlinthH + southWallH * 0.42, southZ);
    }
  }

  // --- WEST & EAST SIDE PADDED WALLS (alternating sculpted leather pillows flanking each goal!) ---
  const sideGapStart = goalHalfZ + 0.42;
  const sideSegSpan = Math.max(1.2, cz - sideGapStart);
  const sideT = 0.84;
  const sideNorthH = 1.38;
  const sideSouthH = 0.64;
  const sideHalfLen = sideSegSpan / 2;
  const sideNorthGeo = makeRoundedPillowGeo(sideHalfLen - 0.08, sideNorthH, sideT, 0.14);
  const sideSouthGeo = makeRoundedPillowGeo(sideHalfLen - 0.08, sideSouthH, sideT, 0.11);
  const sidePlinthNGeo = makeBevelledBoxGeo(sideT + 0.1, 0.19, sideSegSpan + 0.08, 0.04, true);
  const sidePlinthSGeo = makeBevelledBoxGeo(sideT + 0.1, 0.14, sideSegSpan + 0.08, 0.035, true);

  for (const side of [-1, 1] as const) {
    const sx = side * (ARENA.halfW + wallOffset + sideT / 2);
    const teamWallMat = side === -1 ? wallMatLeft : wallMatRight;

    const zNorthMid = -(sideGapStart + sideSegSpan / 2);
    const plinthN = addPbrMesh(wallGroup, sidePlinthNGeo, wallPlinthMat, true, true);
    plinthN.position.set(sx, 0.095, zNorthMid);

    for (let k = 0; k < 2; k++) {
      const zc = -(sideGapStart + sideHalfLen * (k + 0.5));
      const padN = addPbrMesh(wallGroup, sideNorthGeo, k === 0 ? teamWallMat : wallMatCream, true, true);
      padN.rotation.y = Math.PI / 2;
      padN.position.set(sx, 0.18 + sideNorthH / 2, zc);
    }

    const zSouthMid = sideGapStart + sideSegSpan / 2;
    const plinthS = addPbrMesh(wallGroup, sidePlinthSGeo, wallPlinthMat, false, true);
    plinthS.position.set(sx, 0.07, zSouthMid);

    for (let k = 0; k < 2; k++) {
      const zc = sideGapStart + sideHalfLen * (k + 0.5);
      const padS = addPbrMesh(wallGroup, sideSouthGeo, k === 0 ? teamWallMat : wallMatCream, false, true);
      padS.rotation.y = Math.PI / 2;
      padS.position.set(sx, 0.13 + sideSouthH / 2, zc);
    }
  }

  // --- 4 CURVED ROUNDED CORNER CUSHION WALLS + CHROME-BEZELLED RECESSED CORNER LIGHTS ---
  const cornerGlowTex = makeSoftGlowDiscTexture(
    biome === 'peak' ? 'rgba(180,245,255,0.95)' : 'rgba(255,244,175,0.95)',
    biome === 'peak' ? 'rgba(56,189,248,0.38)' : 'rgba(255,196,64,0.42)',
  );
  const cornerLightCoreMat = new THREE.MeshStandardMaterial({
    color: 0xfffaf0,
    emissive: theme.cornerLight,
    emissiveIntensity: 2.8,
    roughness: 0.12,
    metalness: 0.0,
  });
  const cornerLensGlassMat = makeReflectiveGlass(0xfffbe6, 0.42);
  const cornerHaloMat = new THREE.MeshBasicMaterial({
    map: cornerGlowTex,
    transparent: true,
    opacity: 0.86,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const cornerFlagLeftMat = makeCanopyCanvas(makeStripedCanopyTexture(theme.canopyLeftA, theme.canopyLeftA, 2));
  const cornerFlagRightMat = makeCanopyCanvas(makeStripedCanopyTexture(theme.canopyRightA, theme.canopyRightA, 2));

  const cornerSpecs: {
    sx: -1 | 1;
    sz: -1 | 1;
    startAng: number;
    endAng: number;
    height: number;
    plinthH: number;
    thick: number;
    mat: THREE.Material;
  }[] = [
    { sx: -1, sz: -1, startAng: Math.PI * 0.5, endAng: Math.PI, height: 1.48, plinthH: 0.21, thick: 0.88, mat: wallMatCream },
    { sx: 1, sz: -1, startAng: 0, endAng: Math.PI * 0.5, height: 1.48, plinthH: 0.21, thick: 0.88, mat: wallMatCream },
    { sx: -1, sz: 1, startAng: Math.PI, endAng: Math.PI * 1.5, height: 0.44, plinthH: 0.13, thick: 0.78, mat: wallMatCream },
    { sx: 1, sz: 1, startAng: Math.PI * 1.5, endAng: Math.PI * 2, height: 0.44, plinthH: 0.13, thick: 0.78, mat: wallMatCream },
  ];

  const bezelOuterGeo = new THREE.CylinderGeometry(0.96, 1.06, 0.065, 28);
  const bezelRimGeo = new THREE.TorusGeometry(0.84, 0.065, 10, 28);
  const lensRingGeo = new THREE.TorusGeometry(0.71, 0.045, 10, 24);
  const ledCoreGeo = new THREE.CylinderGeometry(0.64, 0.64, 0.072, 24);
  const glassDomeGeo = new THREE.SphereGeometry(0.66, 20, 10, 0, Math.PI * 2, 0, Math.PI * 0.35);

  for (let i = 0; i < cornerSpecs.length; i++) {
    const cs = cornerSpecs[i];
    const ccx = cs.sx * cx;
    const ccz = cs.sz * cz;
    const bevel = cs.sz === -1 ? 0.14 : 0.095;

    // Curved cast-concrete kerb plinth
    const cPlinthGeo = makeCurvedCornerGeo(
      cornerInnerR - 0.05,
      cornerInnerR + cs.thick + 0.06,
      cs.plinthH,
      cs.startAng,
      cs.endAng,
      0.035,
      18,
    );
    const cPlinth = addPbrMesh(wallGroup, cPlinthGeo, wallPlinthMat, cs.sz === -1, true);
    cPlinth.rotation.x = -Math.PI / 2;
    cPlinth.position.set(ccx, 0.035, ccz);

    // Plump curved leather/vinyl corner pillow
    const cPadGeo = makeCurvedCornerGeo(
      cornerInnerR,
      cornerInnerR + cs.thick,
      cs.height,
      cs.startAng,
      cs.endAng,
      bevel,
      20,
    );
    const cPad = addPbrMesh(wallGroup, cPadGeo, cs.mat, cs.sz === -1, true);
    cPad.rotation.x = -Math.PI / 2;
    cPad.position.set(ccx, cs.plinthH + bevel - 0.015, ccz);

    // Anodized gold accent strip nestled atop each corner cushion
    const cCapGeo = makeCurvedCornerGeo(
      cornerInnerR + 0.2,
      cornerInnerR + cs.thick - 0.2,
      0.09,
      cs.startAng + 0.14,
      cs.endAng - 0.14,
      0.03,
      14,
    );
    const cCap = addPbrMesh(wallGroup, cCapGeo, wallMatGold, false, true);
    cCap.rotation.x = -Math.PI / 2;
    cCap.position.set(ccx, cs.plinthH + cs.height + 0.005, ccz);

    // Recessed Brushed-Chrome Corner Light Housing + Glass Lens Ring + HDR LED Core
    const padDist = 2.22;
    const lx = ccx + cs.sx * padDist * 0.7071;
    const lz = ccz + cs.sz * padDist * 0.7071;

    const bezelOuter = addPbrMesh(wallGroup, bezelOuterGeo, chromeBezelMat, false, true);
    bezelOuter.position.set(lx, 0.033, lz);

    const bezelRim = addPbrMesh(wallGroup, bezelRimGeo, chromeBezelMat, false, true);
    bezelRim.rotation.x = Math.PI / 2;
    bezelRim.position.set(lx, 0.064, lz);

    const lensRing = addPbrMesh(wallGroup, lensRingGeo, cornerLensGlassMat, false, false);
    lensRing.rotation.x = Math.PI / 2;
    lensRing.position.set(lx, 0.072, lz);
    lensRing.userData.noAo = true;

    const ledCore = new THREE.Mesh(ledCoreGeo, cornerLightCoreMat);
    ledCore.position.set(lx, 0.042, lz);
    ledCore.userData.noAo = true;
    wallGroup.add(ledCore);

    const glassCover = new THREE.Mesh(glassDomeGeo, cornerLensGlassMat);
    glassCover.scale.set(1, 0.22, 1);
    glassCover.position.set(lx, 0.055, lz);
    glassCover.userData.noAo = true;
    wallGroup.add(glassCover);

    const halo = new THREE.Mesh(new THREE.CircleGeometry(2.05, 24), cornerHaloMat);
    halo.rotation.x = -Math.PI / 2;
    halo.position.set(lx, 0.048, lz);
    halo.userData.noAo = true;
    wallGroup.add(halo);
    animatedExtras.push({ mesh: halo, phase: i * 1.4, kind: 'lamp' });

    // Brushed-steel corner flagpole + finial ball + waving cloth pennant
    const flagRad = cornerInnerR + cs.thick * 0.5;
    const fx = ccx + cs.sx * flagRad * 0.7071;
    const fz = ccz + cs.sz * flagRad * 0.7071;
    const poleH = cs.sz === -1 ? 2.15 : 1.15;
    const baseH = cs.plinthH + cs.height;

    const poleMount = addPbrMesh(wallGroup, new THREE.CylinderGeometry(0.11, 0.14, 0.12, 12), chromeBezelMat, false, true);
    poleMount.position.set(fx, baseH + 0.05, fz);

    const pole = addPbrMesh(wallGroup, new THREE.CylinderGeometry(0.048, 0.06, poleH, 10), chromeBezelMat, true, true);
    pole.position.set(fx, baseH + poleH / 2, fz);

    const finial = addPbrMesh(wallGroup, new THREE.SphereGeometry(0.095, 10, 8), wallMatGold, false, false);
    finial.position.set(fx, baseH + poleH + 0.05, fz);

    const flagPivot = new THREE.Group();
    flagPivot.position.set(fx, baseH + poleH - 0.18, fz);
    const flagShape = new THREE.Shape();
    flagShape.moveTo(0, 0.24);
    flagShape.quadraticCurveTo(0.45, 0.16, 0.9, 0.02);
    flagShape.quadraticCurveTo(0.45, -0.14, 0, -0.24);
    flagShape.closePath();
    const flagMesh = new THREE.Mesh(
      new THREE.ExtrudeGeometry(flagShape, { depth: 0.03, bevelEnabled: false }),
      cs.sx === -1 ? cornerFlagLeftMat : cornerFlagRightMat,
    );
    flagMesh.position.z = -0.015;
    if (cs.sx === 1) flagMesh.rotation.y = Math.PI;
    flagPivot.add(flagMesh);
    wallGroup.add(flagPivot);
    animatedExtras.push({ mesh: flagPivot, phase: i * 1.7, kind: 'flag' });
  }

  group.add(wallGroup);

  // =========================================================================
  // 4. BRUSHED-ALUMINUM FRAMED NORTH SPONSOR AD-BOARDS
  // =========================================================================
  const boardCount = 12;
  const totalBoardW = cx * 2 - 0.8;
  const boardW = totalBoardW / boardCount;
  const boardH = 1.32;
  const boardZ = -ARENA.halfZ - 1.72;
  const boardBackMat = makeBrushedMetal(theme.wallBase, 0.68, 0.34, 0.3);
  const boardRailMat = makeBrushedMetal(0xe2e8f0, 0.86, 0.24, 0.32, 0.45);

  const topBoardRail = addPbrMesh(
    group,
    makeBevelledBoxGeo(totalBoardW + 0.34, 0.14, 0.3, 0.035),
    boardRailMat,
    true,
    true,
  );
  topBoardRail.position.set(0, 1.48 + boardH + 0.04, boardZ - 0.06);

  const botBoardRail = addPbrMesh(
    group,
    makeBevelledBoxGeo(totalBoardW + 0.34, 0.11, 0.28, 0.03),
    boardRailMat,
    false,
    true,
  );
  botBoardRail.position.set(0, 1.45, boardZ + 0.08);

  const boardGeo = new THREE.BoxGeometry(boardW - 0.08, boardH, 0.2);
  const legGeo = new THREE.CylinderGeometry(0.075, 0.085, 1.65, 10);
  for (let i = 0; i < boardCount; i++) {
    const spec = AD_BOARDS[i % AD_BOARDS.length];
    const tex = makeAdBoardTexture(spec);
    const bx = -totalBoardW / 2 + boardW * (i + 0.5);
    const faceMat = usePhysical
      ? new THREE.MeshPhysicalMaterial({
          map: tex,
          roughness: 0.28,
          metalness: 0.04,
          clearcoat: 0.72,
          clearcoatRoughness: 0.16,
          normalMap: plastNorm,
          normalScale: new THREE.Vector2(0.08, 0.08),
          envMapIntensity: 1.15,
        })
      : new THREE.MeshStandardMaterial({
          map: tex,
          roughness: 0.32,
          metalness: 0.05,
          normalMap: plastNorm,
          normalScale: new THREE.Vector2(0.08, 0.08),
        });
    const board = addPbrMesh(
      group,
      boardGeo,
      [boardBackMat, boardBackMat, boardBackMat, boardBackMat, faceMat, boardBackMat],
      true,
      true,
    );
    board.position.set(bx, 1.48 + boardH / 2, boardZ);
    board.rotation.x = -0.14;

    if (i % 2 === 0) {
      const leg = addPbrMesh(group, legGeo, boardBackMat, false, true);
      leg.position.set(bx, 0.82, boardZ - 0.12);
    }
  }

  // =========================================================================
  // 5. SCULPTED BRUSHED-ALUMINUM & ANODIZED GOLD GOAL FRAMES + BOLTED FLANGES
  // =========================================================================
  const netTex = makeDiamondNetTexture(0.86, '250, 252, 255', 5);
  const netMat = new THREE.MeshStandardMaterial({
    map: netTex,
    roughness: 0.72,
    metalness: 0.0,
    transparent: true,
    opacity: 0.84,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  // Satin brushed metallic ivory-aluminum main goal tube
  const goalIvoryAlumMat = usePhysical
    ? new THREE.MeshPhysicalMaterial({
        color: 0xf7f8fb,
        metalness: 0.45,
        roughness: 0.22,
        clearcoat: 0.85,
        clearcoatRoughness: 0.12,
        normalMap: metalNorm,
        normalScale: new THREE.Vector2(0.24, 0.24),
        envMapIntensity: 1.42,
      })
    : new THREE.MeshStandardMaterial({
        color: 0xf7f8fb,
        metalness: 0.45,
        roughness: 0.24,
        normalMap: metalNorm,
        normalScale: new THREE.Vector2(0.24, 0.24),
        envMapIntensity: 1.35,
      });

  // Machined anodized gold metallic outer arch ribs & elbow sleeves
  const goalGoldMat = makeBrushedMetal(theme.goalAccent, 0.82, 0.22, 0.34, 0.72);
  // Brushed aluminum rear support stanchions
  const goalSupportMat = makeBrushedMetal(0xd8e1eb, 0.82, 0.24, 0.34, 0.4);

  const catchNetTex = makeDiamondNetTexture(0.36, '218, 232, 248', 4);
  catchNetTex.repeat.set(6, 2.2);
  const catchNetMat = new THREE.MeshBasicMaterial({
    map: catchNetTex,
    transparent: true,
    opacity: 0.46,
    side: THREE.DoubleSide,
    depthWrite: false,
  });

  const makeGoalArchPath = (
    halfZ: number,
    h: number,
    cornerRadius: number,
    xOff: number,
  ): THREE.CurvePath<THREE.Vector3> => {
    const r = Math.min(cornerRadius, halfZ * 0.35, h * 0.35);
    const path = new THREE.CurvePath<THREE.Vector3>();
    path.add(new THREE.LineCurve3(new THREE.Vector3(xOff, 0, halfZ), new THREE.Vector3(xOff, h - r, halfZ)));
    path.add(
      new THREE.QuadraticBezierCurve3(
        new THREE.Vector3(xOff, h - r, halfZ),
        new THREE.Vector3(xOff, h, halfZ),
        new THREE.Vector3(xOff, h, halfZ - r),
      ),
    );
    path.add(new THREE.LineCurve3(new THREE.Vector3(xOff, h, halfZ - r), new THREE.Vector3(xOff, h, -halfZ + r)));
    path.add(
      new THREE.QuadraticBezierCurve3(
        new THREE.Vector3(xOff, h, -halfZ + r),
        new THREE.Vector3(xOff, h, -halfZ),
        new THREE.Vector3(xOff, h - r, -halfZ),
      ),
    );
    path.add(new THREE.LineCurve3(new THREE.Vector3(xOff, h - r, -halfZ), new THREE.Vector3(xOff, 0, -halfZ)));
    return path;
  };

  const flangePlateGeo = new THREE.CylinderGeometry(0.46, 0.52, 0.12, 18);
  const baseSleeveGeo = new THREE.CylinderGeometry(0.3, 0.36, 0.72, 16);
  const boltGeo = new THREE.CylinderGeometry(0.048, 0.048, 0.08, 6);
  const elbowCollarGeo = new THREE.TorusGeometry(0.275, 0.055, 10, 20);
  const catchFootGeo = new THREE.CylinderGeometry(0.22, 0.28, 0.24, 12);

  for (const side of [-1, 1] as const) {
    const gGroup = new THREE.Group();
    const x0 = side * ARENA.halfW;
    gGroup.position.set(x0, 0, 0);

    const teamCol = side === -1 ? theme.wallLeft : theme.wallRight;
    const castFlangeMat = makeBrushedMetal(teamCol, 0.52, 0.28, 0.3, 0.55);
    const goalGlowColor = side === -1 ? 0x38bdf8 : 0xfb7185;

    // 1) Smooth high-segment brushed ivory-aluminum continuous tubular goal frame (radialSegs: 16, tubular: 48)
    const mainPath = makeGoalArchPath(goalHalfZ, goalH, 0.72, 0);
    const mainTubeGeo = new THREE.TubeGeometry(mainPath, 48, 0.25, 16, false);
    addPbrMesh(gGroup, mainTubeGeo, goalIvoryAlumMat, true, true);

    // 2) Machined anodized-gold metallic outer arch rib wrapping behind/outside main frame
    const outerPath = makeGoalArchPath(goalHalfZ + 0.34, goalH + 0.32, 0.85, side * 0.22);
    const outerTubeGeo = new THREE.TubeGeometry(outerPath, 44, 0.165, 14, false);
    addPbrMesh(gGroup, outerTubeGeo, goalGoldMat, true, true);

    // 3) Machined gold corner elbow rings, cast bolted team base flanges & curved rear stanchions
    for (const sz of [-1, 1] as const) {
      // Heavy cast base mounting flange bolted to apron
      const flangePlate = addPbrMesh(gGroup, flangePlateGeo, castFlangeMat, true, true);
      flangePlate.position.set(0, 0.06, sz * goalHalfZ);

      for (let b = 0; b < 4; b++) {
        const ba = (b * Math.PI) / 2 + Math.PI / 4;
        const bolt = addPbrMesh(gGroup, boltGeo, chromeBezelMat, false, true);
        bolt.position.set(Math.cos(ba) * 0.36, 0.13, sz * goalHalfZ + Math.sin(ba) * 0.36);
      }

      const baseSleeve = addPbrMesh(gGroup, baseSleeveGeo, castFlangeMat, true, true);
      baseSleeve.position.set(0, 0.42, sz * goalHalfZ);

      const goldRing = addPbrMesh(gGroup, elbowCollarGeo, goalGoldMat, false, true);
      goldRing.rotation.x = Math.PI / 2;
      goldRing.position.set(0, 0.79, sz * goalHalfZ);

      // Machined gold corner elbow accent rings framing the top crossbar bends
      const topPostCollar = addPbrMesh(gGroup, elbowCollarGeo, goalGoldMat, false, true);
      topPostCollar.rotation.x = Math.PI / 2;
      topPostCollar.position.set(0, goalH - 0.74, sz * goalHalfZ);

      const crossbarCollar = addPbrMesh(gGroup, elbowCollarGeo, goalGoldMat, false, true);
      crossbarCollar.position.set(0, goalH, sz * (goalHalfZ - 0.74));

      // Curved brushed-steel rear support stanchion
      const rearCurve = new THREE.QuadraticBezierCurve3(
        new THREE.Vector3(0, goalH - 0.18, sz * goalHalfZ),
        new THREE.Vector3(side * ARENA.goalDepth * 0.94, goalH * 0.9, sz * goalHalfZ),
        new THREE.Vector3(side * ARENA.goalDepth, 0.15, sz * goalHalfZ),
      );
      const rearTube = addPbrMesh(
        gGroup,
        new THREE.TubeGeometry(rearCurve, 22, 0.13, 12, false),
        goalSupportMat,
        true,
        true,
      );
      rearTube.castShadow = true;

      // Ground side rail
      const sideBar = addPbrMesh(
        gGroup,
        new THREE.CylinderGeometry(0.12, 0.12, ARENA.goalDepth, 12),
        castFlangeMat,
        true,
        true,
      );
      sideBar.rotation.z = Math.PI / 2;
      sideBar.position.set(side * (ARENA.goalDepth / 2), 0.12, sz * goalHalfZ);

      // Taut Side Net Panel
      const sideNet = new THREE.Mesh(new THREE.PlaneGeometry(ARENA.goalDepth, goalH - 0.08), netMat);
      sideNet.position.set(side * (ARENA.goalDepth / 2), (goalH - 0.08) / 2, sz * goalHalfZ);
      sideNet.userData.noAo = true;
      gGroup.add(sideNet);
    }

    // Rear Top Tie-Bar & Weighted Ground Bar
    const backGroundBar = addPbrMesh(
      gGroup,
      new THREE.CylinderGeometry(0.14, 0.14, goalHalfZ * 2 + 0.24, 12),
      castFlangeMat,
      true,
      true,
    );
    backGroundBar.rotation.x = Math.PI / 2;
    backGroundBar.position.set(side * ARENA.goalDepth, 0.14, 0);

    const backTopBar = addPbrMesh(
      gGroup,
      new THREE.CylinderGeometry(0.11, 0.11, goalHalfZ * 2, 12),
      goalSupportMat,
      true,
      true,
    );
    backTopBar.rotation.x = Math.PI / 2;
    backTopBar.position.set(side * ARENA.goalDepth * 0.88, goalH * 0.84, 0);

    // Back & Top Taut Diamond Nets
    const backNet = new THREE.Mesh(new THREE.PlaneGeometry(goalHalfZ * 2, goalH * 0.92), netMat);
    backNet.rotation.y = Math.PI / 2;
    backNet.position.set(side * ARENA.goalDepth, goalH * 0.46, 0);
    backNet.userData.noAo = true;
    gGroup.add(backNet);

    const topNet = new THREE.Mesh(new THREE.PlaneGeometry(ARENA.goalDepth, goalHalfZ * 2), netMat);
    topNet.rotation.x = Math.PI / 2;
    topNet.position.set(side * (ARENA.goalDepth / 2), goalH - 0.06, 0);
    topNet.userData.noAo = true;
    gGroup.add(topNet);

    // Flush glowing goal-line strip
    const goalStripMat = new THREE.MeshStandardMaterial({
      color: goalGlowColor,
      emissive: goalGlowColor,
      emissiveIntensity: 1.55,
      roughness: 0.22,
    });
    const goalStrip = new THREE.Mesh(new THREE.PlaneGeometry(0.24, goalHalfZ * 2 - 0.3), goalStripMat);
    goalStrip.rotation.x = -Math.PI / 2;
    goalStrip.position.set(0, 0.036, 0);
    goalStrip.userData.noAo = true;
    gGroup.add(goalStrip);

    // Airy Brushed-Steel Behind-Goal Safety Catch Net
    const catchX = side * (ARENA.goalDepth + 2.2);
    const catchW = goalHalfZ * 2 + 8.5;
    const catchH = 5.4;
    const catchPanel = new THREE.Mesh(new THREE.PlaneGeometry(catchW, catchH), catchNetMat);
    catchPanel.rotation.y = Math.PI / 2;
    catchPanel.position.set(catchX, catchH / 2 + 0.2, 0);
    catchPanel.userData.noAo = true;
    gGroup.add(catchPanel);

    for (const pz of [-catchW / 2, -goalHalfZ - 0.8, goalHalfZ + 0.8, catchW / 2]) {
      const foot = addPbrMesh(gGroup, catchFootGeo, wallPlinthMat, false, true);
      foot.position.set(catchX, 0.12, pz);
      const cp = addPbrMesh(gGroup, new THREE.CylinderGeometry(0.095, 0.115, catchH + 0.3, 10), brushedSteelMat, true, true);
      cp.position.set(catchX, (catchH + 0.3) / 2, pz);
    }
    const catchTopBar = addPbrMesh(
      gGroup,
      new THREE.CylinderGeometry(0.075, 0.075, catchW, 10),
      brushedSteelMat,
      false,
      true,
    );
    catchTopBar.rotation.x = Math.PI / 2;
    catchTopBar.position.set(catchX, catchH + 0.2, 0);

    group.add(gGroup);
  }

  // =========================================================================
  // 6. GRAND TIERED STADIUM BOWL + CEDAR BENCHES + BRUSHED-STEEL RAILS + ARCHED CANOPIES
  // =========================================================================
  const concMat = makeCastConcrete(theme.concrete, true);
  const concTrimMat = makeCastConcrete(0xd2d7df, false);
  const plankMat = makeCedarWood(theme.plank, 0.9, 0.44);
  const steelMat = brushedSteelMat;
  const railSteelMat = makeBrushedMetal(0xdce4ee, 0.86, 0.24, 0.34, 0.35);
  const stairCarpetMat = new THREE.MeshStandardMaterial({
    color: theme.wallRight,
    roughness: 0.86,
    metalness: 0.0,
    normalMap: feltNormal(),
    normalScale: new THREE.Vector2(0.35, 0.35),
  });
  const stairGoldMat = makeBrushedMetal(theme.wallGold, 0.82, 0.26, 0.3);

  const standW = 28.4;
  const standFrontZ = -22.6;
  const standGroup = new THREE.Group();

  // Sculpted bevelled team-colored front parapet fascia + cast-concrete top coping
  const fasciaLeft = addPbrMesh(
    standGroup,
    makeBevelledBoxGeo(standW / 2 - 0.06, 1.55, 0.54, 0.055),
    wallMatLeft,
    true,
    true,
  );
  fasciaLeft.position.set(-standW / 4, 0.78, standFrontZ);
  const fasciaRight = addPbrMesh(
    standGroup,
    makeBevelledBoxGeo(standW / 2 - 0.06, 1.55, 0.54, 0.055),
    wallMatRight,
    true,
    true,
  );
  fasciaRight.position.set(standW / 4, 0.78, standFrontZ);

  // Crisp bevelled cast-concrete parapet coping + brushed-steel safety bar
  const fasciaCoping = addPbrMesh(
    standGroup,
    makeBevelledBoxGeo(standW + 0.36, 0.18, 0.74, 0.045, true),
    concTrimMat,
    true,
    true,
  );
  fasciaCoping.position.set(0, 1.62, standFrontZ);

  // 4 Bevelled Cast-Concrete Stadium Bowl Tiers (with concreteAo!) + Warm Cedar Bench Planks
  const benchBracketMat = makeBrushedMetal(0x364252, 0.82, 0.32, 0.3);
  const bracketGeo = new THREE.BoxGeometry(0.14, 0.24, 0.76);
  for (let r = 0; r < 4; r++) {
    const tierH = 1.08 + r * 0.92;
    const tierZ = standFrontZ - 1.0 - r * 1.48;
    const concreteStep = addPbrMesh(
      standGroup,
      makeBevelledBoxGeo(standW, tierH, 1.54, 0.05, true),
      concMat,
      true,
      true,
    );
    concreteStep.position.set(0, tierH / 2, tierZ);

    // Subtle cantilevered step lip shadow nosing along front edge of each concrete tier
    const stepLip = addPbrMesh(
      standGroup,
      makeBevelledBoxGeo(standW + 0.04, 0.11, 0.18, 0.025),
      concTrimMat,
      false,
      true,
    );
    stepLip.position.set(0, tierH - 0.05, tierZ + 0.74);

    const benchSpans: [number, number][] = [
      [-13.8, -8.1],
      [-6.3, -0.9],
      [0.9, 6.3],
      [8.1, 13.8],
    ];
    for (const [x0, x1] of benchSpans) {
      const bw = x1 - x0;
      const midX = (x0 + x1) / 2;
      const bench = addPbrMesh(standGroup, makeBevelledBoxGeo(bw, 0.2, 0.94, 0.045), plankMat, true, true);
      bench.position.set(midX, tierH + 0.16, tierZ + 0.05);
      // Dark steel seat-support brackets grounding each cedar bench onto the concrete riser
      for (const boff of [-bw * 0.36, bw * 0.36]) {
        const br = addPbrMesh(standGroup, bracketGeo, benchBracketMat, false, true);
        br.position.set(midX + boff, tierH + 0.04, tierZ + 0.05);
      }
    }
  }

  // Solid Bevelled Cast-Concrete Rear Retaining Wall & Side Wing Cheeks
  const rearWallZ = standFrontZ - 1.0 - 3 * 1.48 - 0.95; // ~ -29.0
  const rearWall = addPbrMesh(
    standGroup,
    makeBevelledBoxGeo(standW + 0.68, 5.1, 0.58, 0.06, true),
    concMat,
    true,
    true,
  );
  rearWall.position.set(0, 2.55, rearWallZ);

  const rearCoping = addPbrMesh(
    standGroup,
    makeBevelledBoxGeo(standW + 0.84, 0.18, 0.76, 0.045),
    concTrimMat,
    true,
    true,
  );
  rearCoping.position.set(0, 5.14, rearWallZ);

  for (const sx of [-1, 1]) {
    const cheek = addPbrMesh(standGroup, makeBevelledBoxGeo(0.48, 4.45, 6.65, 0.05, true), concMat, true, true);
    cheek.position.set(sx * (standW / 2 + 0.16), 2.22, standFrontZ - 3.2);

    // Brushed-steel sloped side safety handrail + vertical stanchion posts
    const railX = sx * (standW / 2 + 0.16);
    const railCurve = new THREE.LineCurve3(
      new THREE.Vector3(railX, 2.38, standFrontZ),
      new THREE.Vector3(railX, 5.75, rearWallZ),
    );
    addPbrMesh(standGroup, new THREE.TubeGeometry(railCurve, 8, 0.075, 10, false), railSteelMat, true, true);

    for (let st = 0; st <= 3; st++) {
      const f = st / 3;
      const sz = standFrontZ + (rearWallZ - standFrontZ) * f;
      const syTop = 2.38 + (5.75 - 2.38) * f;
      const post = addPbrMesh(
        standGroup,
        new THREE.CylinderGeometry(0.052, 0.058, 0.9, 8),
        railSteelMat,
        false,
        true,
      );
      post.position.set(railX, syTop - 0.45, sz);
    }
  }

  // Brushed-steel continuous rear guard rail + stanchions
  const backTopRail = addPbrMesh(
    standGroup,
    new THREE.CylinderGeometry(0.07, 0.07, standW + 0.52, 10),
    railSteelMat,
    false,
    true,
  );
  backTopRail.rotation.z = Math.PI / 2;
  backTopRail.position.set(0, 5.75, rearWallZ);

  const backMidRail = addPbrMesh(
    standGroup,
    new THREE.CylinderGeometry(0.048, 0.048, standW + 0.52, 8),
    railSteelMat,
    false,
    true,
  );
  backMidRail.rotation.z = Math.PI / 2;
  backMidRail.position.set(0, 5.45, rearWallZ);

  // 3 Stepped Stair Aisles with Brushed-Gold Anti-Slip Nosing Trim + Center Handrail
  for (const ax of [-7.2, 0, 7.2]) {
    for (let s = 0; s < 8; s++) {
      const sy = 0.62 + s * 0.46;
      const sz = standFrontZ - 0.65 - s * 0.74;
      const tread = addPbrMesh(
        standGroup,
        makeBevelledBoxGeo(1.45, 0.14, 0.74, 0.025),
        ax === 0 ? stairCarpetMat : concMat,
        false,
        true,
      );
      tread.position.set(ax, sy, sz);

      const nose = addPbrMesh(standGroup, new THREE.BoxGeometry(1.48, 0.055, 0.08), stairGoldMat, false, true);
      nose.position.set(ax, sy + 0.06, sz + 0.35);
    }
  }

  // --- 3 TENSIONED CURVED CANVAS STRIPED STADIUM CANOPIES (with arched steel ribs underneath!) ---
  const buildTensionedCanopy = (
    parent: THREE.Object3D,
    cxPos: number,
    yRear: number,
    zRear: number,
    width: number,
    depth: number,
    colA: string,
    colB: string,
    bannerTitle?: string,
  ) => {
    const cg = new THREE.Group();
    cg.position.set(cxPos, 0, zRear);

    // Brushed-steel support columns + diagonal knee braces
    const colXs = [-width / 2 + 0.48, width / 2 - 0.48];
    for (const px of colXs) {
      const col = addPbrMesh(
        cg,
        new THREE.CylinderGeometry(0.13, 0.155, yRear + 0.2, 12),
        railSteelMat,
        true,
        true,
      );
      col.position.set(px, (yRear + 0.2) / 2, 0.15);

      const baseFlange = addPbrMesh(cg, new THREE.CylinderGeometry(0.24, 0.26, 0.1, 12), steelMat, false, true);
      baseFlange.position.set(px, 0.05, 0.15);

      // Diagonal cantilever support strut under canopy
      const braceCurve = new THREE.LineCurve3(
        new THREE.Vector3(px, yRear - 1.35, 0.2),
        new THREE.Vector3(px, yRear - 0.1, depth * 0.65),
      );
      addPbrMesh(cg, new THREE.TubeGeometry(braceCurve, 6, 0.065, 8, false), steelMat, true, true);
    }

    // Arched brushed-steel rib struts hugging cleanly underneath the tensioned canvas
    const ribCount = width > 8 ? 5 : 4;
    for (let ri = 0; ri < ribCount; ri++) {
      const rx = -width / 2 + 0.4 + (ri / (ribCount - 1)) * (width - 0.8);
      const ribCurve = new THREE.QuadraticBezierCurve3(
        new THREE.Vector3(rx, yRear + 0.18, 0.08),
        new THREE.Vector3(rx, yRear + 0.62, depth * 0.5),
        new THREE.Vector3(rx, yRear - 0.26, depth - 0.04),
      );
      addPbrMesh(cg, new THREE.TubeGeometry(ribCurve, 14, 0.055, 8, false), steelMat, false, true);
    }

    // Front brushed-steel tension purlin bar
    const frontBar = addPbrMesh(
      cg,
      new THREE.CylinderGeometry(0.055, 0.055, width, 10),
      railSteelMat,
      false,
      true,
    );
    frontBar.rotation.z = Math.PI / 2;
    frontBar.position.set(0, yRear - 0.26, depth - 0.04);

    // Tensioned curved striped canvas canopy roof (MeshPhysicalMaterial w/ sheen + canopyFabricNormal)
    const stripeTex = makeStripedCanopyTexture(colA, colB, width > 7 ? 10 : 6);
    const canopyMat = makeCanopyCanvas(stripeTex);
    const canopyGeo = makeArchedCanopyGeo(width, depth, 0.34, ribCount - 1, 24, 10);
    const awning = addPbrMesh(cg, canopyGeo, canopyMat, true, true);
    awning.position.set(0, yRear + 0.02, depth / 2);

    // Sculpted scalloped hanging front valance fringe
    const valanceGeo = makeScallopedValanceGeo(width, 0.56, width > 7 ? 10 : 6);
    const valance = addPbrMesh(cg, valanceGeo, canopyMat, true, true);
    valance.position.set(0, yRear - 0.5, depth - 0.02);

    // Optional front Championship Banner Plaque framed in anodized gold
    if (bannerTitle) {
      const bTex = makeBannerTexture(bannerTitle, colA, '#ffffff', colB);
      const bMat = usePhysical
        ? new THREE.MeshPhysicalMaterial({
            map: bTex,
            roughness: 0.28,
            metalness: 0.08,
            clearcoat: 0.65,
            clearcoatRoughness: 0.18,
            envMapIntensity: 1.2,
          })
        : new THREE.MeshStandardMaterial({ map: bTex, roughness: 0.34, metalness: 0.08 });
      const plaqueFrame = addPbrMesh(
        cg,
        makeBevelledBoxGeo(width * 0.8, 1.24, 0.22, 0.04),
        wallMatGold,
        true,
        true,
      );
      plaqueFrame.position.set(0, yRear + 0.56, depth - 0.18);

      const plaqueFace = new THREE.Mesh(new THREE.PlaneGeometry(width * 0.76, 1.08), bMat);
      plaqueFace.position.set(0, yRear + 0.56, depth - 0.055);
      cg.add(plaqueFace);
    }

    parent.add(cg);
  };

  buildTensionedCanopy(
    standGroup,
    -9.6,
    6.45,
    rearWallZ + 0.2,
    8.6,
    3.65,
    theme.canopyLeftA,
    theme.canopyLeftB,
  );
  buildTensionedCanopy(
    standGroup,
    0,
    6.85,
    rearWallZ + 0.2,
    9.4,
    3.95,
    theme.canopyCenterA,
    theme.canopyCenterB,
    'SWARM ARENA',
  );
  buildTensionedCanopy(
    standGroup,
    9.6,
    6.45,
    rearWallZ + 0.2,
    8.6,
    3.65,
    theme.canopyRightA,
    theme.canopyRightB,
  );

  group.add(standGroup);

  // --- 2 ANGLED CORNER FAN WINGS (NW & NE stadium bowl curve!) ---
  const fanCoords: { x: number; y: number; z: number; yaw: number; bias: number }[] = [];

  const seatSpans: [number, number][] = [
    [-13.4, -8.35],
    [-6.05, -1.15],
    [1.15, 6.05],
    [8.35, 13.4],
  ];
  for (let r = 0; r < 4; r++) {
    const fy = 1.52 + r * 0.92;
    const fz = standFrontZ - 0.95 - r * 1.48;
    for (const [x0, x1] of seatSpans) {
      for (let fx = x0 + 0.45; fx <= x1 - 0.35; fx += 1.42) {
        if (rng() < 0.12) continue;
        fanCoords.push({
          x: fx + (rng() - 0.5) * 0.2,
          y: fy,
          z: fz + (rng() - 0.5) * 0.12,
          yaw: (rng() - 0.5) * 0.3,
          bias: fx,
        });
      }
    }
  }

  for (const side of [-1, 1] as const) {
    const wg = new THREE.Group();
    const wx = side * 32.0;
    const wz = -23.6;
    const yaw = -side * 0.46;
    wg.position.set(wx, 0, wz);
    wg.rotation.y = yaw;

    const wingW = 7.4;
    const wingWallMat = side === -1 ? wallMatLeft : wallMatRight;
    const wingFascia = addPbrMesh(wg, makeBevelledBoxGeo(wingW, 1.35, 0.48, 0.05), wingWallMat, true, true);
    wingFascia.position.set(0, 0.68, 1.8);
    const wingCap = addPbrMesh(wg, makeBevelledBoxGeo(wingW + 0.22, 0.16, 0.6, 0.035), concTrimMat, true, true);
    wingCap.position.set(0, 1.42, 1.8);

    for (let r = 0; r < 3; r++) {
      const th = 0.98 + r * 0.88;
      const tz = 0.9 - r * 1.38;
      const step = addPbrMesh(wg, makeBevelledBoxGeo(wingW, th, 1.44, 0.045, true), concMat, true, true);
      step.position.set(0, th / 2, tz);

      const bench = addPbrMesh(wg, makeBevelledBoxGeo(wingW - 0.4, 0.2, 0.88, 0.04), plankMat, true, true);
      bench.position.set(0, th + 0.14, tz + 0.05);

      for (let i = 0; i < 4; i++) {
        if (rng() < 0.12) continue;
        const lx = -wingW / 2 + 1.0 + i * 1.75 + (rng() - 0.5) * 0.2;
        const lz = tz + 0.05;
        const cosY = Math.cos(yaw);
        const sinY = Math.sin(yaw);
        fanCoords.push({
          x: wx + lx * cosY + lz * sinY,
          y: th + 0.44,
          z: wz - lx * sinY + lz * cosY,
          yaw: yaw + (rng() - 0.5) * 0.25,
          bias: side,
        });
      }
    }

    const wingBack = addPbrMesh(wg, makeBevelledBoxGeo(wingW + 0.34, 4.05, 0.48, 0.05, true), concMat, true, true);
    wingBack.position.set(0, 2.02, -2.7);

    // Side brushed-steel wing handrails
    for (const sx of [-1, 1]) {
      const rc = new THREE.LineCurve3(
        new THREE.Vector3(sx * (wingW / 2 + 0.12), 2.1, 1.8),
        new THREE.Vector3(sx * (wingW / 2 + 0.12), 4.6, -2.7),
      );
      addPbrMesh(wg, new THREE.TubeGeometry(rc, 6, 0.068, 8, false), railSteelMat, false, true);
    }

    buildTensionedCanopy(
      wg,
      0,
      5.2,
      -2.5,
      wingW + 0.2,
      2.85,
      side === -1 ? theme.canopyLeftA : theme.canopyRightA,
      side === -1 ? theme.canopyLeftB : theme.canopyRightB,
    );

    group.add(wg);
  }

  // =========================================================================
  // 7. BRUSHED-STEEL FLOODLIGHT TOWERS (Cross-Braced Mounts + Reflector Housings + Glass + HDR LEDs)
  // =========================================================================
  const towerPositions: [number, number, number][] = [
    [-35.6, -20.8, 8.2],
    [35.6, -20.8, 8.2],
    [-39.2, 10.5, 8.8],
    [39.2, 10.5, 8.8],
  ];

  const bulbGeo = new THREE.SphereGeometry(0.18, 10, 8);
  const bulbEmissiveMat = new THREE.MeshStandardMaterial({
    color: 0xfffef2,
    emissive: biome === 'peak' ? 0xdbf4ff : 0xffe49e,
    emissiveIntensity: 3.3,
    roughness: 0.12,
  });
  const bulbsPerTower = 12; // 4x3 LED array
  const bulbInst = new THREE.InstancedMesh(bulbGeo, bulbEmissiveMat, towerPositions.length * bulbsPerTower);
  bulbInst.userData.noAo = true;

  const towerHoodMat = makeBrushedMetal(0x273447, 0.82, 0.28, 0.36);
  const towerGlassMat = makeReflectiveGlass(0xf4faff, 0.24);
  const floodGlowTex = makeSoftGlowDiscTexture('rgba(255,248,215,0.68)', 'rgba(255,222,135,0.18)');
  const floodGlowMat = new THREE.MeshBasicMaterial({
    map: floodGlowTex,
    transparent: true,
    opacity: 0.7,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  const pedBaseGeo = new THREE.CylinderGeometry(0.62, 0.82, 0.92, 12);
  const steelFlangeGeo = new THREE.CylinderGeometry(0.5, 0.56, 0.16, 12);
  const reflectorCupGeo = new THREE.CylinderGeometry(0.24, 0.15, 0.14, 12, 1, true);
  let bIdx = 0;

  for (let t = 0; t < towerPositions.length; t++) {
    const [tx, tz, th] = towerPositions[t];
    const tg = new THREE.Group();
    tg.position.set(tx, 0, tz);

    // Cast-concrete stepped pedestal + bolted steel base flange
    const ped = addPbrMesh(tg, pedBaseGeo, concMat, true, true);
    ped.position.y = 0.46;
    const baseFlange = addPbrMesh(tg, steelFlangeGeo, towerHoodMat, false, true);
    baseFlange.position.y = 0.96;

    // Tapered brushed-steel structural column
    const mast = addPbrMesh(
      tg,
      new THREE.CylinderGeometry(0.21, 0.38, th, 14),
      steelMat,
      true,
      true,
    );
    mast.position.y = th / 2 + 0.5;

    // Bolted structural collar rings along mast
    for (const fy of [th * 0.36, th * 0.68, th * 0.94]) {
      const rCollar = 0.38 - (fy / th) * 0.15 + 0.06;
      const collar = addPbrMesh(
        tg,
        new THREE.CylinderGeometry(rCollar, rCollar, 0.2, 14),
        chromeBezelMat,
        false,
        true,
      );
      collar.position.y = fy + 0.4;
    }

    // Cross-braced head mount yoke aimed at pitch center
    const head = new THREE.Group();
    head.position.set(0, th + 0.62, 0);
    const yawToCenter = Math.atan2(-tx, -tz);
    head.rotation.y = yawToCenter;

    // Cross-braced steel V-struts from mast upper collar to lamp bank corners
    for (const sx of [-1.25, 1.25]) {
      const strutCurve = new THREE.LineCurve3(
        new THREE.Vector3(0, -1.25, 0),
        new THREE.Vector3(sx, -0.35, -0.15),
      );
      addPbrMesh(head, new THREE.TubeGeometry(strutCurve, 6, 0.065, 8, false), steelMat, true, true);
    }
    const crossArm = addPbrMesh(head, new THREE.CylinderGeometry(0.08, 0.08, 2.7, 10), steelMat, false, true);
    crossArm.rotation.z = Math.PI / 2;
    crossArm.position.set(0, -0.35, -0.15);

    const headTilt = new THREE.Group();
    headTilt.rotation.x = 0.42;

    // Bevelled dark-steel lamp housing + brushed-chrome outer visor bezel
    const housing = addPbrMesh(headTilt, makeBevelledBoxGeo(3.2, 2.08, 0.56, 0.07), towerHoodMat, true, true);
    housing.position.set(0, 0, 0);

    const trimBezel = addPbrMesh(headTilt, makeBevelledBoxGeo(3.32, 2.2, 0.14, 0.04), chromeBezelMat, false, true);
    trimBezel.position.set(0, 0, 0.24);

    // Metallic louver divider bars inside lamp housing
    for (const ly of [-0.3, 0.3]) {
      const hBar = addPbrMesh(headTilt, new THREE.BoxGeometry(3.04, 0.06, 0.14), chromeBezelMat, false, false);
      hBar.position.set(0, ly, 0.28);
    }
    for (const lx of [-0.7, 0, 0.7]) {
      const vBar = addPbrMesh(headTilt, new THREE.BoxGeometry(0.06, 1.94, 0.14), chromeBezelMat, false, false);
      vBar.position.set(lx, 0, 0.28);
    }

    // Protective reflective glass cover pane in front of bulbs
    const glassPane = new THREE.Mesh(new THREE.PlaneGeometry(3.04, 1.94), towerGlassMat);
    glassPane.position.set(0, 0, 0.38);
    glassPane.userData.noAo = true;
    headTilt.add(glassPane);

    // Soft additive warm glare halo
    const glare = new THREE.Mesh(new THREE.PlaneGeometry(5.6, 3.8), floodGlowMat);
    glare.position.set(0, 0, 0.44);
    glare.userData.noAo = true;
    headTilt.add(glare);

    head.add(headTilt);
    tg.add(head);
    group.add(tg);

    // Populate 4x3 parabolic reflector cups + world-space instanced HDR LED bulbs
    tg.updateMatrixWorld(true);
    const localPos = new THREE.Vector3();
    for (let row = 0; row < 3; row++) {
      for (let col = 0; col < 4; col++) {
        const bx = -1.05 + col * 0.7;
        const by = -0.58 + row * 0.58;
        const cup = new THREE.Mesh(reflectorCupGeo, chromeBezelMat);
        cup.rotation.x = Math.PI / 2;
        cup.position.set(bx, by, 0.28);
        headTilt.add(cup);

        localPos.set(bx, by, 0.32);
        localPos.applyMatrix4(headTilt.matrixWorld);
        tmpObj.position.copy(localPos);
        tmpObj.rotation.set(0, 0, 0);
        tmpObj.scale.setScalar(1);
        tmpObj.updateMatrix();
        bulbInst.setMatrixAt(bIdx++, tmpObj.matrix);
      }
    }
  }
  bulbInst.instanceMatrix.needsUpdate = true;
  group.add(bulbInst);

  // =========================================================================
  // 8. HIGH-CRAFT PBR PARK CLUBHOUSE (Cedar Clapboard, Standing-Seam Roof, Reflective Glass)
  // =========================================================================
  const club = new THREE.Group();
  club.position.set(-22.2, 0, -26.5);
  club.rotation.y = 0.14;

  // Stepped bevelled cast-stone plinth + front patio landing
  const clubPlinth = addPbrMesh(club, makeBevelledBoxGeo(10.8, 0.58, 6.2, 0.055, true), concMat, true, true);
  clubPlinth.position.y = 0.29;
  const clubStep = addPbrMesh(club, makeBevelledBoxGeo(7.2, 0.28, 1.35, 0.04, true), concTrimMat, false, true);
  clubStep.position.set(0, 0.14, 3.6);

  // Cedar clapboard timber siding + dark bevelled corner timber trim posts!
  const clubWallMat = makeCedarWood(theme.clubWall, 0.92, 0.46);
  const clubTrimMat = makeCedarWood(theme.clubTrim, 0.84, 0.38);
  const clubBody = addPbrMesh(club, makeBevelledBoxGeo(9.8, 3.7, 5.2, 0.05), clubWallMat, true, true);
  clubBody.position.y = 2.38;

  // Bevelled corner timber trim posts & horizontal wainscot belt rail
  const cornerPostGeo = makeBevelledBoxGeo(0.32, 3.78, 0.32, 0.035);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const cp = addPbrMesh(club, cornerPostGeo, clubTrimMat, true, true);
      cp.position.set(sx * 4.86, 2.4, sz * 2.56);
    }
  }
  const beltRail = addPbrMesh(club, makeBevelledBoxGeo(10.02, 0.18, 5.42, 0.03), clubTrimMat, false, true);
  beltRail.position.y = 1.65;

  // Solid gable attic infill
  const gableShape = new THREE.Shape();
  gableShape.moveTo(-2.6, 0);
  gableShape.lineTo(2.6, 0);
  gableShape.lineTo(0, 1.3);
  gableShape.closePath();
  const gableGeo = new THREE.ExtrudeGeometry(gableShape, { depth: 9.76, bevelEnabled: false });
  gableGeo.rotateY(Math.PI / 2);
  gableGeo.translate(-9.76 / 2, 4.2, 0);
  scaleUVs(gableGeo, 0.36, 0.42);
  addPbrMesh(club, gableGeo, clubWallMat, true, true);

  // Pitched Standing-Seam Metal Roof with Fascia Overhang & Raised Seam Ribs!
  const clubRoofMat = makeBrushedMetal(theme.clubRoof, 0.42, 0.3, 0.28, 0.65);
  const roofPitch = 0.42;
  const roofPanelGeo = makeBevelledBoxGeo(11.3, 0.24, 3.78, 0.045);
  const seamRibGeo = new THREE.BoxGeometry(0.08, 0.1, 3.74);
  for (const s of [-1, 1] as const) {
    const slopeGroup = new THREE.Group();
    slopeGroup.position.set(0, 4.82, s * 1.6);
    slopeGroup.rotation.x = s * roofPitch;
    addPbrMesh(slopeGroup, roofPanelGeo, clubRoofMat, true, true);
    // 11 raised standing-seam ribs running cleanly down each roof slope
    for (let r = -5; r <= 5; r++) {
      const rib = addPbrMesh(slopeGroup, seamRibGeo, clubRoofMat, false, true);
      rib.position.set(r * 1.04, 0.14, 0);
    }
    // Crisp timber fascia trim along front & back eaves
    const eaveTrim = addPbrMesh(slopeGroup, makeBevelledBoxGeo(11.4, 0.28, 0.14, 0.03), clubTrimMat, false, true);
    eaveTrim.position.set(0, -0.04, s * 1.88);
    club.add(slopeGroup);
  }
  const ridgeBeam = addPbrMesh(club, makeBevelledBoxGeo(11.5, 0.3, 0.4, 0.05), railSteelMat, true, true);
  ridgeBeam.position.set(0, 5.54, 0);

  // Textured Cast-Stone Chimney with Bevelled Cap
  const chimneyStoneMat = makeCastConcrete(0x8e5c4d, true);
  const chimney = addPbrMesh(club, makeBevelledBoxGeo(0.98, 2.05, 0.98, 0.05, true), chimneyStoneMat, true, true);
  chimney.position.set(-3.4, 5.56, -0.8);
  const chimneyCap = addPbrMesh(
    club,
    makeBevelledBoxGeo(1.22, 0.24, 1.22, 0.045),
    biome === 'peak' ? concTrimMat : concMat,
    true,
    true,
  );
  chimneyCap.position.set(-3.4, 6.64, -0.8);

  // Warm Illuminated Interior Counter Recess + Mullioned Reflective Glass Window!
  const windowGlowMat = new THREE.MeshStandardMaterial({
    color: 0xffe4a0,
    emissive: 0xffc660,
    emissiveIntensity: 1.5,
    roughness: 0.25,
  });
  const winPane = new THREE.Mesh(new THREE.PlaneGeometry(5.8, 1.65), windowGlowMat);
  winPane.position.set(0, 2.66, 2.61);
  winPane.userData.noAo = true;
  club.add(winPane);

  // Glossy Reflective Counter Glass Layer catching HDR sky & floodlight reflections!
  const clubGlassMat = makeReflectiveGlass(0xdcf2ff, 0.34);
  const glassFront = new THREE.Mesh(new THREE.PlaneGeometry(5.86, 1.7), clubGlassMat);
  glassFront.position.set(0, 2.66, 2.68);
  glassFront.userData.noAo = true;
  club.add(glassFront);

  // Bevelled Timber Window Surround & Mullions
  for (const mx of [-2.95, -1.0, 1.0, 2.95]) {
    const mullion = addPbrMesh(club, makeBevelledBoxGeo(0.14, 1.82, 0.16, 0.025), clubTrimMat, false, true);
    mullion.position.set(mx, 2.66, 2.68);
  }
  const winTopFrame = addPbrMesh(club, makeBevelledBoxGeo(6.14, 0.18, 0.2, 0.03), clubTrimMat, false, true);
  winTopFrame.position.set(0, 3.55, 2.69);

  // Tensioned Scalloped Striped Canvas Snack-Bar Awning + Brushed-Steel Brackets!
  const clubAwningTex = makeStripedCanopyTexture(theme.clubAwningA, theme.clubAwningB, 10);
  const clubAwningMat = makeCanopyCanvas(clubAwningTex);
  const clubAwning = addPbrMesh(club, makeArchedCanopyGeo(6.9, 2.1, 0.18, 5, 20, 8), clubAwningMat, true, true);
  clubAwning.position.set(0, 3.84, 3.6);
  clubAwning.rotation.x = 0.24;

  const clubValance = addPbrMesh(club, makeScallopedValanceGeo(6.9, 0.44, 10), clubAwningMat, true, true);
  clubValance.position.set(0, 3.16, 4.62);

  for (const bx of [-3.25, 3.25]) {
    const bStrut = new THREE.LineCurve3(new THREE.Vector3(bx, 2.9, 2.65), new THREE.Vector3(bx, 3.44, 4.55));
    addPbrMesh(club, new THREE.TubeGeometry(bStrut, 5, 0.042, 8, false), steelMat, false, true);
  }

  // Metallic-Framed Overhead Fascia Sign ("BONK SNACKS" / "FROST CAFE" / "TIKI JUICE")
  const clubSignMat = makeSatinPbr(0xffffff, 0.34, 0.45);
  clubSignMat.map = makeBannerTexture(theme.clubSign, '#1e293b', '#ffe45e', '#f8fafc');
  const clubSignFrame = addPbrMesh(club, makeBevelledBoxGeo(5.76, 1.06, 0.24, 0.04), wallMatGold, true, true);
  clubSignFrame.position.set(0, 4.86, 3.12);
  const clubSignFace = new THREE.Mesh(new THREE.PlaneGeometry(5.52, 0.9), clubSignMat);
  clubSignFace.position.set(0, 4.86, 3.25);
  club.add(clubSignFace);

  // Warm Cedar Serving Counter + Miniature Espresso Machine & Colorful Soda Cups!
  const counterTop = addPbrMesh(
    club,
    makeBevelledBoxGeo(6.7, 0.26, 1.18, 0.045),
    makeCedarWood(0xc8742e, 0.72, 0.32),
    true,
    true,
  );
  counterTop.position.set(0, 1.75, 2.98);

  // Miniature chrome espresso machine sitting on left side of counter
  const espressoBody = addPbrMesh(club, makeBevelledBoxGeo(0.62, 0.56, 0.45, 0.04), chromeBezelMat, false, true);
  espressoBody.position.set(-2.6, 2.14, 2.96);

  const cupCols = [0xef4444, 0x38bdf8, 0xfacc15, 0x4ade80];
  for (let c = 0; c < 4; c++) {
    const cup = addPbrMesh(
      club,
      new THREE.CylinderGeometry(0.115, 0.088, 0.34, 10),
      makeSatinPbr(cupCols[c], 0.22, 0.8),
      false,
      true,
    );
    cup.position.set(-1.55 + c * 1.25, 2.04, 3.18);
    const straw = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.24, 6), railSteelMat);
    straw.position.set(-1.55 + c * 1.25 + 0.04, 2.26, 3.18);
    straw.rotation.z = -0.25;
    club.add(straw);
  }

  // Stone-Rimmed Flower Planter Boxes with Organic Multi-Lobe Bushes & Blooms!
  const bushGeo = makeOrganicFoliageClusterGeo(1.2);
  const bushMat = new THREE.MeshStandardMaterial({
    color: biome === 'peak' ? 0x5ba39b : biome === 'canyon' ? 0x65a30d : 0x49b236,
    roughness: 0.74,
    roughnessMap: leafRough,
    normalMap: leafNorm,
    normalScale: new THREE.Vector2(0.45, 0.45),
  });
  const soilMat = new THREE.MeshStandardMaterial({ color: 0x3e2a1d, roughness: 0.96 });
  const blossomMat = makeSatinPbr(biome === 'peak' ? 0xe0f2fe : 0xfb7185, 0.35, 0.4);
  for (const px of [-3.95, 3.95]) {
    const box = addPbrMesh(club, makeBevelledBoxGeo(1.82, 0.74, 1.02, 0.045, true), concMat, true, true);
    box.position.set(px, 0.85, 3.04);
    const rim = addPbrMesh(club, makeBevelledBoxGeo(1.94, 0.12, 1.14, 0.03), concTrimMat, false, true);
    rim.position.set(px, 1.24, 3.04);
    const soil = new THREE.Mesh(new THREE.PlaneGeometry(1.62, 0.82), soilMat);
    soil.rotation.x = -Math.PI / 2;
    soil.position.set(px, 1.31, 3.04);
    club.add(soil);

    for (let b = -1; b <= 1; b++) {
      const bush = addPbrMesh(club, bushGeo, bushMat, true, true);
      bush.scale.setScalar(b === 0 ? 0.44 : 0.36);
      bush.position.set(px + b * 0.44, 1.48 + (b === 0 ? 0.1 : 0), 3.04);
      const fl = new THREE.Mesh(new THREE.SphereGeometry(0.11, 8, 6), blossomMat);
      fl.position.set(px + b * 0.44, 1.82 + (b === 0 ? 0.1 : 0), 3.26);
      club.add(fl);
    }
  }
  group.add(club);

  // Standing patio fans chatting outside Clubhouse
  for (let i = 0; i < 8; i++) {
    fanCoords.push({
      x: -25.4 + i * 1.15 + (rng() - 0.5) * 0.25,
      y: 0.65,
      z: -21.8 + (rng() - 0.5) * 0.7,
      yaw: (rng() - 0.5) * 0.5,
      bias: -1,
    });
  }

  // =========================================================================
  // 9. GRAND LIVE SCOREBOARD (Brushed-Steel Truss, Anodized Gold Crest, Glossy Glass Cover)
  // =========================================================================
  const sbGroup = new THREE.Group();
  sbGroup.position.set(22.2, 0, -25.8);
  sbGroup.rotation.y = -0.2;

  const sbTrussMat = makeBrushedMetal(0x2d3a4d, 0.82, 0.28, 0.38);
  const sbNavyMat = makeBrushedMetal(0x1b2d52, 0.48, 0.26, 0.3, 0.75);
  const sbGoldMat = makeBrushedMetal(0xf4c430, 0.85, 0.24, 0.34, 0.75);

  // Concrete Footers + Bolted Steel Base Plates + Brushed Dark-Steel Cross-Braced Truss Frame
  for (const sx of [-2.85, 2.85]) {
    const footer = addPbrMesh(sbGroup, makeBevelledBoxGeo(1.18, 0.64, 1.38, 0.05, true), concMat, true, true);
    footer.position.set(sx, 0.32, 0);

    const plate = addPbrMesh(sbGroup, makeBevelledBoxGeo(0.76, 0.12, 0.76, 0.025), sbTrussMat, false, true);
    plate.position.set(sx, 0.68, 0);

    const mainLeg = addPbrMesh(sbGroup, new THREE.CylinderGeometry(0.2, 0.24, 5.4, 12), sbTrussMat, true, true);
    mainLeg.position.set(sx, 3.0, 0);

    const rearBrace = addPbrMesh(sbGroup, new THREE.CylinderGeometry(0.11, 0.11, 3.8, 10), sbTrussMat, true, true);
    rearBrace.position.set(sx * 0.86, 2.15, -0.78);
    rearBrace.rotation.x = 0.42;
  }

  // Horizontal & Diagonal X-Truss Cross-Bracing between main steel columns
  for (const ty of [1.45, 3.1]) {
    const hTie = addPbrMesh(sbGroup, new THREE.CylinderGeometry(0.095, 0.095, 5.7, 10), sbTrussMat, true, true);
    hTie.rotation.z = Math.PI / 2;
    hTie.position.set(0, ty, 0);
  }
  const diagA = new THREE.LineCurve3(new THREE.Vector3(-2.8, 1.45, 0), new THREE.Vector3(2.8, 3.1, 0));
  const diagB = new THREE.LineCurve3(new THREE.Vector3(2.8, 1.45, 0), new THREE.Vector3(-2.8, 3.1, 0));
  addPbrMesh(sbGroup, new THREE.TubeGeometry(diagA, 6, 0.068, 8, false), sbTrussMat, false, true);
  addPbrMesh(sbGroup, new THREE.TubeGeometry(diagB, 6, 0.068, 8, false), sbTrussMat, false, true);

  // Bevelled Metallic Navy Chassis + Anodized Gold Frame + Live LED Screen + Reflective Glass Cover
  const sbFaceMat = new THREE.MeshStandardMaterial({
    map: scoreboardTex,
    roughness: 0.34,
    metalness: 0.05,
    emissive: new THREE.Color(0xfff1c4),
    emissiveMap: scoreboardEmissiveMask(),
    emissiveIntensity: 0.24,
  });
  const sbChassis = addPbrMesh(sbGroup, makeBevelledBoxGeo(8.24, 4.34, 0.72, 0.09), sbNavyMat, true, true);
  sbChassis.position.set(0, 5.48, 0);

  const sbGoldRim = addPbrMesh(sbGroup, makeBevelledBoxGeo(8.56, 4.64, 0.44, 0.08), sbGoldMat, true, true);
  sbGoldRim.position.set(0, 5.48, -0.08);

  const sbScreen = new THREE.Mesh(new THREE.PlaneGeometry(7.52, 3.76), sbFaceMat);
  sbScreen.position.set(0, 5.48, 0.37);
  sbGroup.add(sbScreen);

  // Glossy protective glass cover sheet over scoreboard screen (authentic stadium reflections!)
  const sbGlassCover = new THREE.Mesh(new THREE.PlaneGeometry(7.58, 3.82), makeReflectiveGlass(0xf0f8ff, 0.16));
  sbGlassCover.position.set(0, 5.48, 0.4);
  sbGlassCover.userData.noAo = true;
  sbGroup.add(sbGlassCover);

  // Bevelled Metallic-Gold Arched Crest Header + Crown Spikes
  const crestShape = new THREE.Shape();
  crestShape.absarc(0, 0, 1.88, 0, Math.PI, false);
  crestShape.closePath();
  const crestGeo = new THREE.ExtrudeGeometry(crestShape, {
    depth: 0.48,
    bevelEnabled: true,
    bevelThickness: 0.09,
    bevelSize: 0.09,
    bevelSegments: 4,
    curveSegments: 22,
  });
  crestGeo.translate(0, 0, -0.24);
  scaleUVs(crestGeo, 0.3, 0.3);
  const crestArch = addPbrMesh(sbGroup, crestGeo, sbGoldMat, true, true);
  crestArch.position.set(0, 7.56, 0.02);

  const crestMedallion = new THREE.Mesh(new THREE.CircleGeometry(1.14, 20, 0, Math.PI), sbNavyMat);
  crestMedallion.position.set(0, 7.62, 0.35);
  sbGroup.add(crestMedallion);

  for (const [cxOff, ch] of [
    [-0.68, 0.78],
    [0, 1.06],
    [0.68, 0.78],
  ]) {
    const spike = addPbrMesh(sbGroup, new THREE.ConeGeometry(0.24, ch, 6), sbGoldMat, true, true);
    spike.position.set(cxOff, 9.56 + (ch - 0.78) * 0.5, 0.04);
  }

  // Glowing Marquee Bulbs in Brushed-Chrome Sockets around Bezel (Instanced!)
  const mqCoords: [number, number][] = [];
  for (let i = 0; i < 8; i++) {
    const mx = -3.82 + i * (7.64 / 7);
    mqCoords.push([mx, 7.58], [mx, 3.38]);
  }
  for (const my of [4.42, 5.48, 6.54]) {
    mqCoords.push([-3.96, my], [3.96, my]);
  }
  const mqMat = new THREE.MeshStandardMaterial({
    color: 0xfff8d6,
    emissive: 0xffd54f,
    emissiveIntensity: 2.55,
    roughness: 0.14,
  });
  const mqInst = new THREE.InstancedMesh(new THREE.SphereGeometry(0.14, 10, 8), mqMat, mqCoords.length);
  mqInst.userData.noAo = true;
  const mqSocketInst = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.17, 0.18, 0.1, 10),
    chromeBezelMat,
    mqCoords.length,
  );
  for (let i = 0; i < mqCoords.length; i++) {
    tmpObj.position.set(mqCoords[i][0], mqCoords[i][1], 0.4);
    tmpObj.rotation.set(0, 0, 0);
    tmpObj.scale.setScalar(1);
    tmpObj.updateMatrix();
    mqInst.setMatrixAt(i, tmpObj.matrix);

    tmpObj.position.set(mqCoords[i][0], mqCoords[i][1], 0.35);
    tmpObj.rotation.set(Math.PI / 2, 0, 0);
    tmpObj.updateMatrix();
    mqSocketInst.setMatrixAt(i, tmpObj.matrix);
  }
  sbGroup.add(mqSocketInst, mqInst);
  group.add(sbGroup);

  // =========================================================================
  // 10. SMOOTH SCULPTED PBR SPECTATOR CROWD (7 InstancedMeshes -> ~90 Fans!)
  // =========================================================================
  for (let i = 0; i < 6; i++) {
    fanCoords.push({
      x: 18.2 + i * 1.25 + (rng() - 0.5) * 0.25,
      y: 0.65,
      z: -21.8 + (rng() - 0.5) * 0.6,
      yaw: -0.2 + (rng() - 0.5) * 0.35,
      bias: 1,
    });
  }

  const fanCount = fanCoords.length;
  const bodyGeo = new THREE.CapsuleGeometry(0.28, 0.36, 6, 12);
  const headGeo = new THREE.SphereGeometry(0.32, 14, 10);
  const hairGeo = new THREE.SphereGeometry(0.345, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.58);
  const armGeo = new THREE.CapsuleGeometry(0.09, 0.31, 5, 8);
  const pennantGeo = new THREE.ConeGeometry(0.22, 0.74, 4);
  const foamGeo = makeBevelledBoxGeo(0.24, 0.44, 0.12, 0.03);

  // Smooth satin-matte sculpted character PBR material (soft sheen + clearcoat rim, never greasy plastic!)
  const crowdCharMat = usePhysical
    ? new THREE.MeshPhysicalMaterial({
        color: 0xffffff,
        roughness: 0.46,
        metalness: 0.02,
        clearcoat: 0.28,
        clearcoatRoughness: 0.34,
        sheen: 0.36,
        sheenRoughness: 0.68,
        sheenColor: new THREE.Color(0xfff5e8),
        envMapIntensity: 0.95,
      })
    : new THREE.MeshStandardMaterial({
        color: 0xffffff,
        roughness: 0.5,
        metalness: 0.02,
      });
  const crowdPropMat = makeSatinPbr(0xffffff, 0.26, 0.68);

  const bodyInst = new THREE.InstancedMesh(bodyGeo, crowdCharMat, fanCount);
  const headInst = new THREE.InstancedMesh(headGeo, crowdCharMat, fanCount);
  const hairInst = new THREE.InstancedMesh(hairGeo, crowdCharMat, fanCount);
  const armLInst = new THREE.InstancedMesh(armGeo, crowdCharMat, fanCount);
  const armRInst = new THREE.InstancedMesh(armGeo, crowdCharMat, fanCount);

  const pennantIndices: number[] = [];
  const foamIndices: number[] = [];
  for (let i = 0; i < fanCount; i++) {
    if (i % 4 === 0) pennantIndices.push(i);
    else if (i % 5 === 2) foamIndices.push(i);
  }
  const pennantInst = new THREE.InstancedMesh(pennantGeo, crowdPropMat, Math.max(1, pennantIndices.length));
  const foamInst = new THREE.InstancedMesh(foamGeo, crowdPropMat, Math.max(1, foamIndices.length));

  bodyInst.castShadow = true;
  bodyInst.receiveShadow = true;
  headInst.castShadow = true;
  headInst.receiveShadow = true;
  hairInst.castShadow = true;

  const shirtPalette = [theme.wallLeft, theme.wallRight, 0xffe45e, 0x8b5cf6, 0x38bdf8, 0xfb923c, 0x4ade80, 0xf8fafc];
  const hairPalette = [0x261c16, 0x6b3e24, 0xd9a94c, 0x993a1d, 0x1e293b, 0xec4899, 0x475569];

  let pPtr = 0;
  let fPtr = 0;
  for (let i = 0; i < fanCount; i++) {
    const f = fanCoords[i];
    const sc = 0.88 + rng() * 0.2;
    const teamBiasHex = f.bias < 0 ? theme.wallLeft : theme.wallRight;
    const shirtHex = rng() < 0.62 ? teamBiasHex : shirtPalette[i % shirtPalette.length];
    const skinStr = SKIN_TONES[i % SKIN_TONES.length];
    const hairHex = hairPalette[i % hairPalette.length];

    tmpObj.position.set(f.x, f.y, f.z);
    tmpObj.scale.setScalar(sc);
    tmpObj.rotation.set(0, f.yaw, 0);
    tmpObj.updateMatrix();
    bodyInst.setMatrixAt(i, tmpObj.matrix);

    tmpObj.position.set(f.x, f.y + 0.54 * sc, f.z);
    tmpObj.updateMatrix();
    headInst.setMatrixAt(i, tmpObj.matrix);

    tmpObj.position.set(f.x, f.y + 0.59 * sc, f.z - 0.02);
    tmpObj.updateMatrix();
    hairInst.setMatrixAt(i, tmpObj.matrix);

    const cheerL = i % 3 === 0 || i % 4 === 0 ? 2.55 : 0.38;
    const cheerR = i % 3 === 0 || i % 5 === 2 ? 2.6 : 0.42;
    tmpObj.position.set(f.x - 0.34 * sc, f.y + 0.22 * sc, f.z);
    tmpObj.rotation.set(0, f.yaw, cheerL);
    tmpObj.updateMatrix();
    armLInst.setMatrixAt(i, tmpObj.matrix);

    tmpObj.position.set(f.x + 0.34 * sc, f.y + 0.22 * sc, f.z);
    tmpObj.rotation.set(0, f.yaw, -cheerR);
    tmpObj.updateMatrix();
    armRInst.setMatrixAt(i, tmpObj.matrix);

    bodyInst.setColorAt(i, tmpCol.setHex(shirtHex));
    headInst.setColorAt(i, tmpCol.set(skinStr));
    hairInst.setColorAt(i, tmpCol.setHex(hairHex));
    armLInst.setColorAt(i, tmpCol.setHex(shirtHex));
    armRInst.setColorAt(i, tmpCol.setHex(shirtHex));

    if (i % 4 === 0 && pPtr < pennantIndices.length) {
      tmpObj.position.set(f.x - 0.42 * sc, f.y + 0.88 * sc, f.z + 0.12);
      tmpObj.rotation.set(0, f.yaw, -0.35);
      tmpObj.scale.setScalar(sc);
      tmpObj.updateMatrix();
      pennantInst.setMatrixAt(pPtr, tmpObj.matrix);
      pennantInst.setColorAt(pPtr, tmpCol.setHex(i % 8 === 0 ? theme.wallGold : teamBiasHex));
      pPtr++;
    } else if (i % 5 === 2 && fPtr < foamIndices.length) {
      tmpObj.position.set(f.x + 0.44 * sc, f.y + 0.78 * sc, f.z + 0.12);
      tmpObj.rotation.set(0, f.yaw, 0.22);
      tmpObj.scale.setScalar(sc);
      tmpObj.updateMatrix();
      foamInst.setMatrixAt(fPtr, tmpObj.matrix);
      foamInst.setColorAt(fPtr, tmpCol.setHex(teamBiasHex));
      fPtr++;
    }
  }
  bodyInst.instanceColor!.needsUpdate = true;
  headInst.instanceColor!.needsUpdate = true;
  hairInst.instanceColor!.needsUpdate = true;
  armLInst.instanceColor!.needsUpdate = true;
  armRInst.instanceColor!.needsUpdate = true;
  if (pennantInst.instanceColor) pennantInst.instanceColor.needsUpdate = true;
  if (foamInst.instanceColor) foamInst.instanceColor.needsUpdate = true;

  crowdGroup.add(bodyInst, headInst, hairInst, armLInst, armRInst, pennantInst, foamInst);
  group.add(crowdGroup);

  // =========================================================================
  // 11. FESTIVE FLUTTERING BUNTING FLAGS ON BRUSHED-STEEL POLES
  // =========================================================================
  const buntingSpans: [number, number, number, number][] = [
    [-34.2, -21.2, -26.8, -23.6],
    [-17.4, -23.6, -14.0, -24.2],
    [14.0, -24.2, 18.0, -24.0],
    [26.4, -23.6, 34.2, -21.2],
  ];
  const flagCols = [theme.wallLeft, theme.wallGold, theme.wallRight, 0x4ade80, 0x38bdf8, 0xf472b6];
  const flagMats = flagCols.map((hex) =>
    usePhysical
      ? new THREE.MeshPhysicalMaterial({
          color: hex,
          roughness: 0.65,
          sheen: 0.45,
          sheenRoughness: 0.7,
          normalMap: canopyNorm,
          normalScale: new THREE.Vector2(0.2, 0.2),
        })
      : new THREE.MeshStandardMaterial({ color: hex, roughness: 0.62 }),
  );
  const flagTriGeo = new THREE.ConeGeometry(0.28, 0.56, 3);
  const buntingWireMat = new THREE.LineBasicMaterial({ color: 0x334155 });

  for (let s = 0; s < buntingSpans.length; s++) {
    const [x0, z0, x1, z1] = buntingSpans[s];
    for (const [px, pz] of [
      [x0, z0],
      [x1, z1],
    ]) {
      const p = addPbrMesh(group, new THREE.CylinderGeometry(0.075, 0.095, 6.2, 10), railSteelMat, true, true);
      p.position.set(px, 3.1, pz);
      const finial = addPbrMesh(group, new THREE.SphereGeometry(0.15, 10, 8), wallMatGold, false, false);
      finial.position.set(px, 6.25, pz);
    }

    const spanDist = Math.hypot(x1 - x0, z1 - z0);
    const steps = Math.max(5, Math.round(spanDist * 1.15));
    const linePts: THREE.Vector3[] = [];
    for (let k = 0; k <= steps; k++) {
      const t = k / steps;
      const x = x0 + (x1 - x0) * t;
      const z = z0 + (z1 - z0) * t;
      const y = 6.05 - Math.sin(t * Math.PI) * Math.min(1.15, spanDist * 0.14);
      linePts.push(new THREE.Vector3(x, y, z));
      if (k > 0 && k < steps) {
        const tri = new THREE.Mesh(flagTriGeo, flagMats[(s * 5 + k) % flagMats.length]);
        tri.rotation.z = Math.PI;
        tri.position.set(x, y - 0.28, z);
        group.add(tri);
        buntingFlags.push(tri);
      }
    }
    const wire = new THREE.Line(new THREE.BufferGeometry().setFromPoints(linePts), buntingWireMat);
    wire.userData.noAo = true;
    group.add(wire);
  }

  // =========================================================================
  // 12. SCULPTED PBR FLORA, COASTAL SURF, ALPINE CRYSTALS & PARK DETAILS
  // =========================================================================
  if (biome === 'meadow') {
    buildMeadowFloraAndDetails(
      group,
      rng,
      usePhysical,
      leafNorm,
      leafRough,
      barkNorm,
      woodRough,
      makeSatinPbr,
      makeCedarWood,
    );
  } else if (biome === 'peak') {
    buildPeakFloraAndDetails(
      group,
      rng,
      usePhysical,
      concMat,
      barkNorm,
      woodRough,
      steelMat,
      makeReflectiveGlass,
      animatedExtras,
    );
  } else {
    buildCanyonFloraAndDetails(
      group,
      rng,
      usePhysical,
      leafNorm,
      leafRough,
      barkNorm,
      woodRough,
      makeCanopyCanvas,
      makeSatinPbr,
      makeCedarWood,
      makeBrushedMetal,
      animatedExtras,
    );
  }

  // Performance pass: small non-structural decorations skip shadow & GTAO passes while staying crisp in main pass
  group.traverse((obj) => {
    const m = obj as THREE.Mesh;
    if (!m.isMesh || (m as THREE.InstancedMesh).isInstancedMesh || !m.geometry) return;
    if (!m.geometry.boundingSphere) m.geometry.computeBoundingSphere();
    const r = m.geometry.boundingSphere ? m.geometry.boundingSphere.radius : 1;
    if (r < 0.55) {
      m.castShadow = false;
      m.userData.noAo = true;
    }
  });

  // Batch static same-material stadium meshes into merged draw calls (zero visual change, ~900 fewer calls/frame)
  const protectedObjs = new Set<THREE.Object3D>();
  const protectSubtree = (root: THREE.Object3D) => {
    protectedObjs.add(root);
    root.traverse((c) => protectedObjs.add(c));
  };
  protectSubtree(crowdGroup);
  protectSubtree(animatedClouds);
  protectSubtree(skyDome);
  for (const f of buntingFlags) protectSubtree(f);
  for (const ex of animatedExtras) protectSubtree(ex.mesh);

  group.updateMatrixWorld(true);
  const buckets = new Map<
    string,
    {
      mat: THREE.Material;
      castShadow: boolean;
      receiveShadow: boolean;
      noAo: boolean;
      meshes: THREE.Mesh[];
    }
  >();
  group.traverse((obj) => {
    if (protectedObjs.has(obj)) return;
    const m = obj as THREE.Mesh;
    if (!m.isMesh || (m as THREE.InstancedMesh).isInstancedMesh || !m.geometry || !m.visible) return;
    if (Array.isArray(m.material)) return;
    const mat = m.material;
    if (mat.transparent || mat.blending === THREE.AdditiveBlending || !mat.depthWrite) return;
    if (m.matrixWorld.determinant() <= 1e-6) return;
    const attrs = m.geometry.attributes;
    if (!attrs.position || !attrs.normal) return;
    const attrSig = Object.keys(attrs).sort().join(',');
    const noAo = Boolean(m.userData?.noAo);
    const key = `${mat.uuid}|${m.castShadow ? 1 : 0}|${m.receiveShadow ? 1 : 0}|${noAo ? 1 : 0}|${attrSig}`;
    let b = buckets.get(key);
    if (!b) {
      b = { mat, castShadow: m.castShadow, receiveShadow: m.receiveShadow, noAo, meshes: [] };
      buckets.set(key, b);
    }
    b.meshes.push(m);
  });

  const removedSourceGeos = new Set<THREE.BufferGeometry>();
  for (const b of buckets.values()) {
    if (b.meshes.length < 2) continue;
    const baked: THREE.BufferGeometry[] = [];
    for (const m of b.meshes) {
      const g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
      g.applyMatrix4(m.matrixWorld);
      baked.push(g);
    }
    const merged = mergeGeometries(baked, false);
    for (const g of baked) g.dispose();
    if (!merged) continue;
    const mergedMesh = new THREE.Mesh(merged, b.mat);
    mergedMesh.castShadow = b.castShadow;
    mergedMesh.receiveShadow = b.receiveShadow;
    if (b.noAo) mergedMesh.userData.noAo = true;
    group.add(mergedMesh);
    for (const m of b.meshes) {
      removedSourceGeos.add(m.geometry);
      m.parent?.remove(m);
    }
  }
  if (removedSourceGeos.size > 0) {
    const stillUsedGeos = new Set<THREE.BufferGeometry>();
    group.traverse((obj) => {
      const m = obj as THREE.Mesh;
      if (m.isMesh && m.geometry) stillUsedGeos.add(m.geometry);
    });
    for (const g of removedSourceGeos) {
      if (!g.userData?.keep && !stillUsedGeos.has(g)) g.dispose();
    }
  }

  return {
    group,
    crowdGroup,
    buntingFlags,
    animatedClouds,
    animatedExtras,
  };
}

// ===========================================================================
// BIOME 1: MEADOW — Organically Sculpted Multi-Cluster Trees, Hedges, Cedar Fence & Grass
// ===========================================================================

function buildMeadowFloraAndDetails(
  group: THREE.Group,
  rng: () => number,
  usePhysical: boolean,
  leafNorm: THREE.Texture,
  leafRough: THREE.Texture,
  barkNorm: THREE.Texture,
  woodRough: THREE.Texture,
  makeSatinPbr: (color: number, roughness?: number, clearcoat?: number) => THREE.MeshStandardMaterial,
  makeCedarWood: (color: number, roughness?: number, normalScale?: number) => THREE.MeshStandardMaterial,
): void {
  const tmp = new THREE.Object3D();
  const col = new THREE.Color();

  // 1) 22 Organically Sculpted Multi-Cluster PBR Trees (gnarled bark trunks + vertex-displaced foliage clusters!)
  const treeCoords: [number, number, number][] = [
    [-38, -28, 1.35], [-31, -33, 1.25], [-23, -34, 1.38], [-15, -34, 1.22],
    [-6, -34.5, 1.42], [4, -34.5, 1.3], [14, -34, 1.35], [24, -33.5, 1.28],
    [32, -32.5, 1.36], [39, -27.5, 1.3],
    [-42, -16, 1.18], [-44, -6, 1.32], [-43.5, 5, 1.22], [-42.5, 16, 1.15],
    [42, -15, 1.24], [44, -4, 1.3], [43.5, 6, 1.2], [42.5, 16.5, 1.14],
    [-35, -39, 1.55], [-10, -40, 1.5], [12, -40, 1.48], [34, -39, 1.52],
  ];

  const trunkMat = new THREE.MeshStandardMaterial({
    color: 0x6f4727,
    roughness: 0.9,
    metalness: 0.0,
    normalMap: barkNorm,
    normalScale: new THREE.Vector2(0.55, 0.55),
    roughnessMap: woodRough,
  });
  applyFarHeightFog(trunkMat);

  const makeLeafMat = (hex: number, sheenHex: number) => {
    const m = usePhysical
      ? new THREE.MeshPhysicalMaterial({
          color: hex,
          roughness: 0.95,
          roughnessMap: leafRough,
          metalness: 0.0,
          normalMap: leafNorm,
          normalScale: new THREE.Vector2(0.55, 0.55),
          sheen: 0.34,
          sheenRoughness: 0.72,
          sheenColor: new THREE.Color(sheenHex),
          envMapIntensity: 0.78,
        })
      : new THREE.MeshStandardMaterial({
          color: hex,
          roughness: 0.85,
          roughnessMap: leafRough,
          metalness: 0.0,
          normalMap: leafNorm,
          normalScale: new THREE.Vector2(0.52, 0.52),
        });
    applyFarHeightFog(m);
    return m;
  };
  const leafSunMat = makeLeafMat(0x88dc46, 0xe8ff9e);
  const leafMidMat = makeLeafMat(0x4cb036, 0xa8ec78);
  const leafDeepMat = makeLeafMat(0x2a762f, 0x5ea856);

  const trunkGeo = makeGnarledTrunkGeo(3.7, 0.36, 0.68);
  const lobeGeoA = makeOrganicFoliageClusterGeo(0.4);
  const lobeGeoB = makeOrganicFoliageClusterGeo(2.3);
  const lobeGeoC = makeOrganicFoliageClusterGeo(4.1);

  const trunkInst = new THREE.InstancedMesh(trunkGeo, trunkMat, treeCoords.length);
  const sunInst = new THREE.InstancedMesh(lobeGeoA, leafSunMat, treeCoords.length * 2);
  const midInst = new THREE.InstancedMesh(lobeGeoB, leafMidMat, treeCoords.length * 2);
  const deepInst = new THREE.InstancedMesh(lobeGeoC, leafDeepMat, treeCoords.length * 2);
  for (const im of [trunkInst, sunInst, midInst, deepInst]) {
    im.castShadow = true;
    im.receiveShadow = true;
  }

  let sPtr = 0;
  let mPtr = 0;
  let dPtr = 0;
  for (let i = 0; i < treeCoords.length; i++) {
    const [tx, tz, sc] = treeCoords[i];
    const yaw = rng() * Math.PI * 2;
    const tiltX = (rng() - 0.5) * 0.12;
    const tiltZ = (rng() - 0.5) * 0.12;

    tmp.position.set(tx, 1.72 * sc, tz);
    tmp.rotation.set(tiltX, yaw, tiltZ);
    tmp.scale.setScalar(sc);
    tmp.updateMatrix();
    trunkInst.setMatrixAt(i, tmp.matrix);

    const placeLobe = (
      inst: THREE.InstancedMesh,
      ptr: number,
      ox: number,
      oy: number,
      oz: number,
      rx: number,
      ry: number,
      rz: number,
      tintShift: number,
    ) => {
      const ca = Math.cos(yaw);
      const sa = Math.sin(yaw);
      tmp.position.set(tx + (ox * ca - oz * sa) * sc, oy * sc, tz + (ox * sa + oz * ca) * sc);
      tmp.rotation.set(rng() * 0.6, yaw + rng() * Math.PI, rng() * 0.6);
      tmp.scale.set(rx * sc, ry * sc, rz * sc);
      tmp.updateMatrix();
      inst.setMatrixAt(ptr, tmp.matrix);
      col.setRGB(1 + tintShift, 1 + tintShift * 0.78, 1 - tintShift * 0.45);
      inst.setColorAt(ptr, col);
    };

    placeLobe(deepInst, dPtr++, -1.18, 3.65, -0.58, 1.7, 1.32, 1.6, (rng() - 0.5) * 0.11);
    placeLobe(deepInst, dPtr++, 0.98, 3.55, -0.76, 1.6, 1.28, 1.52, (rng() - 0.5) * 0.11);
    placeLobe(midInst, mPtr++, -0.55, 4.48, 0.72, 1.88, 1.52, 1.76, (rng() - 0.5) * 0.13);
    placeLobe(midInst, mPtr++, 1.2, 4.22, 0.54, 1.66, 1.4, 1.58, (rng() - 0.5) * 0.13);
    placeLobe(sunInst, sPtr++, 0.25, 5.38, 0.34, 1.75, 1.38, 1.65, (rng() - 0.5) * 0.12);
    placeLobe(sunInst, sPtr++, -0.84, 5.08, 0.22, 1.38, 1.16, 1.32, (rng() - 0.5) * 0.12);
  }
  sunInst.instanceColor!.needsUpdate = true;
  midInst.instanceColor!.needsUpdate = true;
  deepInst.instanceColor!.needsUpdate = true;
  group.add(trunkInst, sunInst, midInst, deepInst);

  // 2) Sculpted Flowering Park Hedges framing Clubhouse, Scoreboard & Side Aprons
  const hedgeSpots: [number, number, number, number][] = [
    [-15.8, -24.5, 2.2, 0], [-15.8, -27.2, 2.2, 0],
    [16.2, -24.5, 2.4, 0], [16.2, -27.2, 2.4, 0],
    [-27.6, -24.8, 2.0, 0.3], [27.6, -24.8, 2.0, -0.3],
    [-38.8, -14.2, 3.2, Math.PI / 2], [-38.8, 14.2, 3.2, Math.PI / 2],
    [38.8, -14.2, 3.2, Math.PI / 2], [38.8, 14.2, 3.2, Math.PI / 2],
  ];
  const hedgeInst = new THREE.InstancedMesh(lobeGeoB, leafMidMat, hedgeSpots.length * 2);
  hedgeInst.castShadow = true;
  hedgeInst.receiveShadow = true;
  const hedgeFlowerInst = new THREE.InstancedMesh(
    new THREE.SphereGeometry(0.14, 8, 6),
    makeSatinPbr(0xffffff, 0.38, 0.3),
    hedgeSpots.length * 4,
  );
  const flowerHexes = [0xfef08a, 0xfb7185, 0xffffff, 0xf472b6, 0x38bdf8];
  let hi = 0;
  let hf = 0;
  for (let i = 0; i < hedgeSpots.length; i++) {
    const [hx, hz, len, rotY] = hedgeSpots[i];
    const cosY = Math.cos(rotY);
    const sinY = Math.sin(rotY);
    for (const sideOff of [-0.42, 0.42]) {
      tmp.position.set(hx + cosY * sideOff * len * 0.4, 0.62, hz - sinY * sideOff * len * 0.4);
      tmp.rotation.set(0, rotY + sideOff, 0);
      tmp.scale.set(len * 0.38, 0.72, 0.78);
      tmp.updateMatrix();
      hedgeInst.setMatrixAt(hi++, tmp.matrix);
    }
    for (let k = 0; k < 4; k++) {
      const off = (k - 1.5) * 0.45;
      tmp.position.set(
        hx + cosY * off + (rng() - 0.5) * 0.35,
        1.14 + rng() * 0.16,
        hz - sinY * off + (rng() - 0.5) * 0.35,
      );
      tmp.rotation.set(0, 0, 0);
      tmp.scale.setScalar(0.85 + rng() * 0.45);
      tmp.updateMatrix();
      hedgeFlowerInst.setMatrixAt(hf, tmp.matrix);
      hedgeFlowerInst.setColorAt(hf, col.setHex(flowerHexes[hf % flowerHexes.length]));
      hf++;
    }
  }
  hedgeFlowerInst.instanceColor!.needsUpdate = true;
  hedgeFlowerInst.userData.noAo = true;
  group.add(hedgeInst, hedgeFlowerInst);

  // 3) Bevelled Painted Cedar Park Perimeter Fence along East & West Outer Walkways
  const fenceWoodMat = makeCedarWood(0xf5f2ea, 0.82, 0.32);
  const fencePostPositions: [number, number][] = [];
  for (const sx of [-1, 1]) {
    const fx = sx * 41.2;
    for (let z = -19; z <= 19; z += 3.8) {
      fencePostPositions.push([fx, z]);
    }
    for (const ry of [0.55, 1.05]) {
      const rail = addPbrMesh(group, makeBevelledBoxGeo(0.13, 0.15, 38.2, 0.02), fenceWoodMat, true, true);
      rail.position.set(fx, ry, 0);
    }
  }
  const postInst = new THREE.InstancedMesh(
    makeBevelledBoxGeo(0.24, 1.42, 0.24, 0.03),
    fenceWoodMat,
    fencePostPositions.length,
  );
  postInst.castShadow = true;
  postInst.receiveShadow = true;
  for (let i = 0; i < fencePostPositions.length; i++) {
    tmp.position.set(fencePostPositions[i][0], 0.71, fencePostPositions[i][1]);
    tmp.rotation.set(0, 0, 0);
    tmp.scale.setScalar(1);
    tmp.updateMatrix();
    postInst.setMatrixAt(i, tmp.matrix);
  }
  group.add(postInst);

  // 4) ~320 3D Multi-Blade Grass Tufts + ~110 Daisies scattered around outer stadium perimeter
  const tuftCount = 320;
  const tuftGeo = makeGrassTuftGeo();
  const tuftMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.78 });
  const tuftInst = new THREE.InstancedMesh(tuftGeo, tuftMat, tuftCount);
  tuftInst.receiveShadow = true;
  const tuftGreens = [0x76d448, 0x5bb83a, 0x459c2d, 0x8ae052, 0x3b8a28];

  const isClearScatter = (x: number, z: number): boolean => {
    if (Math.abs(x) < 14.8 && z > -29.6 && z < -22.0) return false;
    if (x > -27.6 && x < -16.8 && z > -29.8 && z < -23.0) return false;
    if (x > 18.0 && x < 26.5 && z > -28.0 && z < -23.8) return false;
    if (Math.abs(x) > 28.0 && Math.abs(x) < 36.2 && z > -26.8 && z < -20.5) return false;
    if (Math.abs(x) < 37.8 && Math.abs(z) < 7.2) return false;
    return true;
  };

  const sampleOuterPerimeter = (): [number, number] => {
    for (let attempt = 0; attempt < 16; attempt++) {
      const zone = rng();
      let x = 0;
      let z = 0;
      if (zone < 0.34) {
        x = (rng() - 0.5) * 82;
        z = -21.2 - rng() * 14.0;
      } else if (zone < 0.68) {
        const side = rng() < 0.5 ? -1 : 1;
        x = side * (35.8 + rng() * 7.8);
        z = (rng() - 0.5) * 44;
      } else {
        x = (rng() - 0.5) * 76;
        z = 21.0 + rng() * 4.8;
      }
      if (isClearScatter(x, z)) return [x, z];
    }
    return [(rng() - 0.5) * 72, 21.4 + rng() * 3.8];
  };

  for (let i = 0; i < tuftCount; i++) {
    const [gx, gz] = sampleOuterPerimeter();
    const sc = 0.72 + rng() * 0.75;
    tmp.position.set(gx, -0.02, gz);
    tmp.rotation.set(0, rng() * Math.PI * 2, 0);
    tmp.scale.set(sc, sc * (0.85 + rng() * 0.45), sc);
    tmp.updateMatrix();
    tuftInst.setMatrixAt(i, tmp.matrix);
    tuftInst.setColorAt(i, col.setHex(tuftGreens[i % tuftGreens.length]));
  }
  tuftInst.instanceColor!.needsUpdate = true;
  tuftInst.userData.noAo = true;
  group.add(tuftInst);

  const daisyCount = 110;
  const petalInst = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.18, 0.14, 0.06, 7),
    makeSatinPbr(0xffffff, 0.44, 0.25),
    daisyCount,
  );
  const centerInst = new THREE.InstancedMesh(
    new THREE.SphereGeometry(0.08, 7, 6),
    makeSatinPbr(0xfacc15, 0.38, 0.35),
    daisyCount,
  );
  for (let i = 0; i < daisyCount; i++) {
    const [dx, dz] = sampleOuterPerimeter();
    const sc = 0.75 + rng() * 0.55;
    tmp.position.set(dx, 0.14, dz);
    tmp.rotation.set((rng() - 0.5) * 0.25, rng() * Math.PI * 2, (rng() - 0.5) * 0.25);
    tmp.scale.setScalar(sc);
    tmp.updateMatrix();
    petalInst.setMatrixAt(i, tmp.matrix);
    petalInst.setColorAt(i, col.setHex(i % 5 === 0 ? 0xfef08a : 0xffffff));

    tmp.position.set(dx, 0.18, dz);
    tmp.updateMatrix();
    centerInst.setMatrixAt(i, tmp.matrix);
  }
  petalInst.instanceColor!.needsUpdate = true;
  petalInst.userData.noAo = true;
  centerInst.userData.noAo = true;
  group.add(petalInst, centerInst);
}

// ===========================================================================
// BIOME 2: PEAK — Sculpted Multi-Tier Snow-Draped Alpine Pines, Faceted Ice Shards & Lanterns
// ===========================================================================

function buildPeakFloraAndDetails(
  group: THREE.Group,
  rng: () => number,
  usePhysical: boolean,
  concMat: THREE.MeshStandardMaterial,
  barkNorm: THREE.Texture,
  woodRough: THREE.Texture,
  steelMat: THREE.MeshStandardMaterial,
  makeReflectiveGlass: (tint?: number, opacity?: number) => THREE.MeshStandardMaterial,
  animatedExtras: StadiumBuildResult['animatedExtras'],
): void {
  const tmp = new THREE.Object3D();
  const col = new THREE.Color();

  // 1) 24 Sculpted 4-Tier Snow-Draped Alpine Pines (scalloped bough silhouettes + icy specular snow caps!)
  const pineCoords: [number, number, number][] = [
    [-39, -27, 1.35], [-33, -33, 1.4], [-25, -34, 1.28], [-17, -34.5, 1.42],
    [-9, -35, 1.3], [0, -35.5, 1.48], [9, -35, 1.32], [17, -34.5, 1.38],
    [25, -34, 1.26], [33, -33, 1.42], [39, -27, 1.32],
    [-42, -16, 1.22], [-43.5, -7, 1.34], [-43.5, 3, 1.24], [-42, 15, 1.18],
    [42, -15, 1.25], [43.5, -5, 1.32], [43.5, 5, 1.22], [42, 16, 1.16],
    [-35, -39, 1.55], [-16, -40, 1.5], [0, -41, 1.58], [16, -40, 1.52], [35, -39, 1.55],
  ];

  const trunkMat = new THREE.MeshStandardMaterial({
    color: 0x5c3e2a,
    roughness: 0.9,
    normalMap: barkNorm,
    normalScale: new THREE.Vector2(0.5, 0.5),
    roughnessMap: woodRough,
  });
  applyFarHeightFog(trunkMat);

  const spruceMat = new THREE.MeshStandardMaterial({
    color: 0x225f58,
    roughness: 0.74,
    normalMap: foliageNormal(),
    normalScale: new THREE.Vector2(0.35, 0.35),
  });
  applyFarHeightFog(spruceMat);

  const snowCapMat = usePhysical
    ? new THREE.MeshPhysicalMaterial({
        color: 0xd8e8f4,
        roughness: 0.42,
        metalness: 0.02,
        clearcoat: 0.36,
        clearcoatRoughness: 0.28,
        normalMap: snowNormal(),
        normalScale: new THREE.Vector2(0.34, 0.34),
        envMapIntensity: 0.76,
      })
    : new THREE.MeshStandardMaterial({
        color: 0xd8e8f4,
        roughness: 0.46,
        normalMap: snowNormal(),
        normalScale: new THREE.Vector2(0.32, 0.32),
        envMapIntensity: 0.68,
      });
  applyFarHeightFog(snowCapMat);

  const pTrunkGeo = makeGnarledTrunkGeo(2.3, 0.26, 0.46);
  const boughGeo = makeScallopedPineBoughGeo(8);
  const pTrunkInst = new THREE.InstancedMesh(pTrunkGeo, trunkMat, pineCoords.length);
  const pBoughInst = new THREE.InstancedMesh(boughGeo, spruceMat, pineCoords.length * 4);
  const pSnowInst = new THREE.InstancedMesh(boughGeo, snowCapMat, pineCoords.length * 4);
  for (const im of [pTrunkInst, pBoughInst, pSnowInst]) {
    im.castShadow = true;
    im.receiveShadow = true;
  }

  let bPtr = 0;
  let snPtr = 0;
  const tiers: [number, number, number][] = [
    [2.25, 2.25, 2.1],
    [3.55, 1.85, 1.95],
    [4.75, 1.42, 1.8],
    [5.82, 0.96, 1.6],
  ];
  for (let i = 0; i < pineCoords.length; i++) {
    const [px, pz, sc] = pineCoords[i];
    const yaw = rng() * Math.PI * 2;
    tmp.position.set(px, 1.05 * sc, pz);
    tmp.rotation.set(0, yaw, 0);
    tmp.scale.setScalar(sc);
    tmp.updateMatrix();
    pTrunkInst.setMatrixAt(i, tmp.matrix);

    for (let t = 0; t < tiers.length; t++) {
      const [ty, tr, th] = tiers[t];
      tmp.position.set(px, ty * sc, pz);
      tmp.rotation.set(0, yaw + t * 0.48, 0);
      tmp.scale.set(tr * sc, th * sc, tr * sc);
      tmp.updateMatrix();
      pBoughInst.setMatrixAt(bPtr, tmp.matrix);
      pBoughInst.setColorAt(bPtr, col.setHex(t === 0 ? 0x1b524f : t === 1 ? 0x246761 : t === 2 ? 0x2e7a72 : 0x398c82));
      bPtr++;

      tmp.position.set(px, (ty + th * 0.25) * sc, pz);
      tmp.scale.set(tr * 0.86 * sc, th * 0.62 * sc, tr * 0.86 * sc);
      tmp.updateMatrix();
      pSnowInst.setMatrixAt(snPtr++, tmp.matrix);
    }
  }
  pBoughInst.instanceColor!.needsUpdate = true;
  group.add(pTrunkInst, pBoughInst, pSnowInst);

  // 2) Sculpted Faceted Glacier Rock Outcrops with Snow Caps
  const glacierMat = new THREE.MeshStandardMaterial({
    color: 0x5c8ab5,
    roughness: 0.44,
    metalness: 0.1,
    normalMap: concreteNormal(),
    normalScale: new THREE.Vector2(0.4, 0.4),
    flatShading: true,
    envMapIntensity: 1.15,
  });
  applyFarHeightFog(glacierMat);
  const rockSpots: [number, number, number, number][] = [
    [-29, -35, 3.2, 2.8], [-12, -36.5, 3.8, 3.4], [8, -36.5, 3.6, 3.1], [28, -35.5, 3.4, 2.9],
    [-42.5, -22, 2.8, 2.5], [42.5, -22, 2.9, 2.6], [-44, 10, 2.4, 2.2], [44, 10, 2.5, 2.3],
  ];
  const rockGeo = new THREE.DodecahedronGeometry(1.0, 0);
  for (const [rx, rz, sx, sy] of rockSpots) {
    const rotY = rng() * Math.PI;
    const r = addPbrMesh(group, rockGeo, glacierMat, true, true);
    r.position.set(rx, sy * 0.45, rz);
    r.scale.set(sx, sy, sx * 0.82);
    r.rotation.set(0.2, rotY, 0.15);

    const cap = addPbrMesh(group, rockGeo, snowCapMat, false, true);
    cap.position.set(rx, sy * 0.96, rz);
    cap.scale.set(sx * 0.72, sy * 0.34, sx * 0.62);
    cap.rotation.set(0.18, rotY + 0.3, 0.12);
  }

  // 3) Warm Brushed-Iron & Timber Alpine Lantern Posts with Reflective Glass Panes
  const lanternCoords: [number, number][] = [
    [-16.2, -23.6], [16.2, -23.6], [-38.2, -13.5], [38.2, -13.5], [-38.2, 14.5], [38.2, 14.5],
  ];
  const lanternCoreMat = new THREE.MeshStandardMaterial({
    color: 0xfff5cc,
    emissive: 0xffb84d,
    emissiveIntensity: 2.8,
    roughness: 0.16,
  });
  const lanternGlass = makeReflectiveGlass(0xfff4d6, 0.38);
  for (let i = 0; i < lanternCoords.length; i++) {
    const [lx, lz] = lanternCoords[i];
    const post = addPbrMesh(group, new THREE.CylinderGeometry(0.1, 0.14, 2.9, 10), trunkMat, true, true);
    post.position.set(lx, 1.45, lz);
    const collar = addPbrMesh(group, new THREE.CylinderGeometry(0.2, 0.16, 0.18, 8), steelMat, false, true);
    collar.position.set(lx, 2.66, lz);
    const cap = addPbrMesh(group, new THREE.ConeGeometry(0.46, 0.36, 6), concMat, true, true);
    cap.position.set(lx, 3.32, lz);
    const glassCage = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.22, 0.54, 6), lanternGlass);
    glassCage.position.set(lx, 2.98, lz);
    glassCage.userData.noAo = true;
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.15, 8, 6), lanternCoreMat);
    bulb.position.set(lx, 2.98, lz);
    bulb.userData.noAo = true;
    group.add(glassCage, bulb);
    animatedExtras.push({ mesh: bulb, phase: i * 1.1, kind: 'lamp' });
  }

  // 4) ~120 Faceted Crystalline Clearcoat Ice Shards + ~75 Sculpted Snowdrifts
  const crystalCount = 120;
  const crystalGeo = new THREE.CylinderGeometry(0.02, 0.24, 1.12, 6);
  const crystalMat = usePhysical
    ? new THREE.MeshPhysicalMaterial({
        color: 0xa8ecff,
        roughness: 0.08,
        metalness: 0.1,
        clearcoat: 1.0,
        clearcoatRoughness: 0.05,
        flatShading: true,
        envMapIntensity: 1.7,
      })
    : new THREE.MeshStandardMaterial({
        color: 0xa8ecff,
        roughness: 0.14,
        metalness: 0.14,
        flatShading: true,
        envMapIntensity: 1.45,
      });
  const crystalInst = new THREE.InstancedMesh(crystalGeo, crystalMat, crystalCount);
  crystalInst.castShadow = true;
  crystalInst.receiveShadow = true;
  const crystalHexes = [0xbae6fd, 0x7dd3fc, 0xe0f2fe, 0x38bdf8];

  const isClearIce = (x: number, z: number): boolean => {
    if (Math.abs(x) < 14.8 && z > -29.6 && z < -22.0) return false;
    if (x > -27.6 && x < -16.8 && z > -29.8 && z < -23.0) return false;
    if (x > 18.0 && x < 26.5 && z > -28.0 && z < -23.8) return false;
    if (Math.abs(x) > 28.0 && Math.abs(x) < 36.2 && z > -26.8 && z < -20.5) return false;
    if (Math.abs(x) < 37.8 && Math.abs(z) < 7.2) return false;
    return true;
  };

  const sampleOuterIce = (): [number, number] => {
    for (let attempt = 0; attempt < 16; attempt++) {
      const z = rng();
      let rx = 0;
      let rz = 0;
      if (z < 0.36) {
        rx = (rng() - 0.5) * 80;
        rz = -21.3 - rng() * 13.5;
      } else if (z < 0.7) {
        rx = (rng() < 0.5 ? -1 : 1) * (36.0 + rng() * 7.5);
        rz = (rng() - 0.5) * 44;
      } else {
        rx = (rng() - 0.5) * 74;
        rz = 21.1 + rng() * 4.6;
      }
      if (isClearIce(rx, rz)) return [rx, rz];
    }
    return [(rng() - 0.5) * 70, 21.4 + rng() * 3.6];
  };

  for (let i = 0; i < crystalCount; i++) {
    const [ix, iz] = sampleOuterIce();
    const sc = 0.55 + rng() * 0.98;
    tmp.position.set(ix, 0.38 * sc, iz);
    tmp.rotation.set((rng() - 0.5) * 0.55, rng() * Math.PI * 2, (rng() - 0.5) * 0.55);
    tmp.scale.set(sc * 0.85, sc, sc * 0.85);
    tmp.updateMatrix();
    crystalInst.setMatrixAt(i, tmp.matrix);
    crystalInst.setColorAt(i, col.setHex(crystalHexes[i % crystalHexes.length]));
  }
  crystalInst.instanceColor!.needsUpdate = true;
  group.add(crystalInst);

  const moundCount = 75;
  const moundGeo = new THREE.SphereGeometry(1.0, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.52);
  const moundInst = new THREE.InstancedMesh(moundGeo, snowCapMat, moundCount);
  moundInst.receiveShadow = true;
  for (let i = 0; i < moundCount; i++) {
    const [mx, mz] = sampleOuterIce();
    const rad = 0.85 + rng() * 1.45;
    tmp.position.set(mx, -0.06, mz);
    tmp.rotation.set(0, rng() * Math.PI * 2, 0);
    tmp.scale.set(rad, rad * (0.35 + rng() * 0.2), rad * (0.75 + rng() * 0.4));
    tmp.updateMatrix();
    moundInst.setMatrixAt(i, tmp.matrix);
  }
  group.add(moundInst);
}

// ===========================================================================
// BIOME 3: CANYON — Segmented Palms, Ribbed Fronds, Glossy Turquoise Ocean Cove, Parasols & Tikis
// ===========================================================================

function buildCanyonFloraAndDetails(
  group: THREE.Group,
  rng: () => number,
  usePhysical: boolean,
  leafNorm: THREE.Texture,
  leafRough: THREE.Texture,
  barkNorm: THREE.Texture,
  woodRough: THREE.Texture,
  makeCanopyCanvas: (map: THREE.Texture) => THREE.MeshStandardMaterial,
  makeSatinPbr: (color: number, roughness?: number, clearcoat?: number) => THREE.MeshStandardMaterial,
  makeCedarWood: (color: number, roughness?: number, normalScale?: number) => THREE.MeshStandardMaterial,
  makeBrushedMetal: (
    color: number,
    metalness?: number,
    roughness?: number,
    normalScale?: number,
    clearcoat?: number,
  ) => THREE.MeshStandardMaterial,
  animatedExtras: StadiumBuildResult['animatedExtras'],
): void {
  const tmp = new THREE.Object3D();
  const col = new THREE.Color();

  // 1) Realistic Glossy Clearcoat Turquoise Ocean Surf Cove behind north beach!
  const waterNorm = cloneMap(sandRippleNormal(), 18, 5);
  const oceanMat = usePhysical
    ? new THREE.MeshPhysicalMaterial({
        color: 0x0fb8c8,
        roughness: 0.08,
        metalness: 0.14,
        clearcoat: 1.0,
        clearcoatRoughness: 0.05,
        normalMap: waterNorm,
        normalScale: new THREE.Vector2(0.28, 0.28),
        envMapIntensity: 1.65,
      })
    : new THREE.MeshStandardMaterial({
        color: 0x0fb8c8,
        roughness: 0.1,
        metalness: 0.18,
        normalMap: waterNorm,
        normalScale: new THREE.Vector2(0.25, 0.25),
        envMapIntensity: 1.4,
      });
  applyFarHeightFog(oceanMat);
  const ocean = new THREE.Mesh(new THREE.PlaneGeometry(240, 46), oceanMat);
  ocean.rotation.x = -Math.PI / 2;
  ocean.position.set(0, -0.09, -56);
  group.add(ocean);

  const foamSurfTex = makeOceanSurfTexture();
  const foamSurfMat = new THREE.MeshBasicMaterial({
    map: foamSurfTex,
    transparent: true,
    opacity: 0.88,
    depthWrite: false,
  });
  const foamSurf = new THREE.Mesh(new THREE.PlaneGeometry(220, 4.4), foamSurfMat);
  foamSurf.rotation.x = -Math.PI / 2;
  foamSurf.position.set(0, -0.075, -34.2);
  foamSurf.userData.noAo = true;
  group.add(foamSurf);

  // 2) 16 Sculpted Curving Segmented Palm Trees + Ribbed Fronds + Glossy Coconuts!
  const palmCoords: [number, number, number, number][] = [
    [-38, -26.5, 1.18, 0.4], [-30, -32, 1.25, 0.8], [-20, -33.5, 1.15, 1.4], [-9, -33.5, 1.28, 2.1],
    [7, -33.5, 1.22, -1.8], [19, -33, 1.26, -1.1], [31, -31.5, 1.2, -0.5], [38.5, -26, 1.16, -0.9],
    [-41.5, -14, 1.12, 0.2], [-42.5, -3, 1.22, 0.5], [-41.8, 12, 1.1, -0.3],
    [41.5, -14, 1.15, 2.9], [42.5, -2, 1.2, 2.6], [41.8, 13, 1.12, 3.2],
    [-25, -38, 1.38, 1.2], [25, -38, 1.36, -1.4],
  ];

  const palmTrunkMat = new THREE.MeshStandardMaterial({
    color: 0xa26b3d,
    roughness: 0.88,
    normalMap: barkNorm,
    normalScale: new THREE.Vector2(0.62, 0.62),
    roughnessMap: woodRough,
  });
  applyFarHeightFog(palmTrunkMat);

  const makeFrondMat = (hex: number) =>
    usePhysical
      ? new THREE.MeshPhysicalMaterial({
          color: hex,
          roughness: 0.54,
          roughnessMap: leafRough,
          clearcoat: 0.28,
          clearcoatRoughness: 0.36,
          normalMap: leafNorm,
          normalScale: new THREE.Vector2(0.42, 0.42),
          side: THREE.DoubleSide,
          envMapIntensity: 0.9,
        })
      : new THREE.MeshStandardMaterial({
          color: hex,
          roughness: 0.56,
          normalMap: leafNorm,
          normalScale: new THREE.Vector2(0.38, 0.38),
          side: THREE.DoubleSide,
        });
  const frondMatA = makeFrondMat(0x52b035);
  const frondMatB = makeFrondMat(0x72c83d);
  const coconutMat = makeSatinPbr(0x593419, 0.36, 0.42);
  coconutMat.normalMap = barkNorm;
  coconutMat.normalScale = new THREE.Vector2(0.28, 0.28);

  const frondGeo = makeRibbedPalmFrondGeo();
  const cocoGeo = new THREE.SphereGeometry(0.24, 10, 8);

  for (let i = 0; i < palmCoords.length; i++) {
    const [px, pz, sc, leanDir] = palmCoords[i];
    const pg = new THREE.Group();
    pg.position.set(px, 0, pz);
    pg.scale.setScalar(sc);

    const leanX = Math.cos(leanDir) * 1.48;
    const leanZ = Math.sin(leanDir) * 1.48;
    const topY = 5.45;
    const trunkCurve = new THREE.QuadraticBezierCurve3(
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(leanX * 0.42, topY * 0.56, leanZ * 0.42),
      new THREE.Vector3(leanX, topY, leanZ),
    );
    const trunkMesh = addPbrMesh(pg, makeSegmentedPalmTrunkGeo(trunkCurve, 22, 9), palmTrunkMat, true, true);
    trunkMesh.castShadow = true;

    const crown = new THREE.Group();
    crown.position.set(leanX, topY, leanZ);
    for (let f = 0; f < 8; f++) {
      const ang = (f / 8) * Math.PI * 2 + rng() * 0.2;
      const frond = addPbrMesh(crown, frondGeo, f % 2 === 0 ? frondMatA : frondMatB, true, true);
      frond.rotation.y = ang;
      frond.rotation.x = f % 2 === 0 ? -0.06 : 0.1;
    }
    for (let c = 0; c < 3; c++) {
      const ca = (c / 3) * Math.PI * 2;
      const coco = addPbrMesh(crown, cocoGeo, coconutMat, false, true);
      coco.scale.set(0.95, 1.15, 0.95);
      coco.position.set(Math.cos(ca) * 0.34, -0.26, Math.sin(ca) * 0.34);
    }
    pg.add(crown);
    group.add(pg);
    animatedExtras.push({ mesh: crown, phase: i * 0.9, kind: 'palm' });
  }

  // 3) 6 Sculpted Curved Striped Canvas Beach Parasols
  const parasolSpots: [number, number, string, string, number][] = [
    [-16.2, -23.5, '#ef4444', '#fff7e8', 0.16],
    [16.2, -23.5, '#0d9488', '#fff7e8', -0.18],
    [-38.5, -10.5, '#f59e0b', '#ffffff', 0.2],
    [38.5, -10.5, '#ec4899', '#fff7e8', -0.2],
    [-38.5, 13.5, '#0ea5e9', '#ffffff', 0.15],
    [38.5, 13.5, '#f97316', '#fff7e8', -0.16],
  ];
  const poleWoodMat = makeCedarWood(0xd2a86e, 0.78, 0.32);
  const brassFinialMat = makeBrushedMetal(0xe8b848, 0.84, 0.24, 0.28);
  const umbrellaGeo = makeCurvedParasolGeo(2.2, 0.82, 10);
  for (const [ux, uz, cA, cB, tilt] of parasolSpots) {
    const ug = new THREE.Group();
    ug.position.set(ux, 0, uz);
    ug.rotation.z = tilt;
    const pole = addPbrMesh(ug, new THREE.CylinderGeometry(0.08, 0.1, 3.3, 10), poleWoodMat, true, true);
    pole.position.y = 1.65;
    const canopyMat = makeCanopyCanvas(makeStripedCanopyTexture(cA, cB, 10));
    const dome = addPbrMesh(ug, umbrellaGeo, canopyMat, true, true);
    dome.position.y = 2.68;
    const finial = addPbrMesh(ug, new THREE.SphereGeometry(0.11, 8, 6), brassFinialMat, false, false);
    finial.position.y = 3.55;
    group.add(ug);
  }

  // 4) 8 Warm Glowing Carved Wooden Tiki Torches with Bronze Fire Bowls
  const tikiCoords: [number, number][] = [
    [-27.5, -21.8], [-15.2, -21.8], [15.2, -21.8], [27.5, -21.8],
    [-37.8, -16.5], [37.8, -16.5], [-37.8, 16.5], [37.8, 16.5],
  ];
  const tikiWoodMat = makeCedarWood(0x6b3e22, 0.85, 0.45);
  const bronzeBowlMat = makeBrushedMetal(0x9a6434, 0.82, 0.34, 0.32);
  const flameMat = new THREE.MeshStandardMaterial({
    color: 0xffe47a,
    emissive: 0xff7b1c,
    emissiveIntensity: 3.0,
    roughness: 0.18,
  });
  for (let i = 0; i < tikiCoords.length; i++) {
    const [tx, tz] = tikiCoords[i];
    const post = addPbrMesh(group, new THREE.CylinderGeometry(0.105, 0.15, 2.5, 9), tikiWoodMat, true, true);
    post.position.set(tx, 1.25, tz);
    const band = addPbrMesh(group, new THREE.TorusGeometry(0.13, 0.03, 6, 12), brassFinialMat, false, true);
    band.rotation.x = Math.PI / 2;
    band.position.set(tx, 2.18, tz);
    const cup = addPbrMesh(group, new THREE.CylinderGeometry(0.28, 0.14, 0.44, 10), bronzeBowlMat, true, true);
    cup.position.set(tx, 2.54, tz);
    const flame = new THREE.Mesh(new THREE.ConeGeometry(0.21, 0.62, 8), flameMat);
    flame.position.set(tx, 2.98, tz);
    flame.userData.noAo = true;
    group.add(flame);
    animatedExtras.push({ mesh: flame, phase: i * 1.3, kind: 'torch' });
  }

  // 5) Warm Textured Sandstone Canyon Boulders along flanks
  const sandstoneMat = new THREE.MeshStandardMaterial({
    color: 0xc97343,
    roughness: 0.88,
    normalMap: corkNormal(),
    normalScale: new THREE.Vector2(0.55, 0.55),
    flatShading: true,
  });
  applyFarHeightFog(sandstoneMat);
  const boulderGeo = new THREE.DodecahedronGeometry(1.0, 0);
  for (const [bx, bz, sx, sy] of [
    [-44, -20, 3.1, 2.3], [44, -20, 3.2, 2.4], [-45, 4, 2.7, 2.1], [45, 4, 2.8, 2.0],
    [-33, -35.5, 3.4, 2.5], [33, -35.5, 3.5, 2.6],
  ]) {
    const b = addPbrMesh(group, boulderGeo, sandstoneMat, true, true);
    b.position.set(bx, sy * 0.42, bz);
    b.scale.set(sx, sy, sx * 0.85);
    b.rotation.set(0.1, rng() * Math.PI, 0.1);
  }

  // 6) ~65 Sculpted Bevelled Starfish + ~75 Smooth Coastal Pebbles + ~60 Dune Rosettes (Instanced!)
  const isClearSand = (x: number, z: number): boolean => {
    if (Math.abs(x) < 14.8 && z > -29.6 && z < -22.0) return false;
    if (x > -27.6 && x < -16.8 && z > -29.8 && z < -23.0) return false;
    if (x > 18.0 && x < 26.5 && z > -28.0 && z < -23.8) return false;
    if (Math.abs(x) > 28.0 && Math.abs(x) < 36.2 && z > -26.8 && z < -20.5) return false;
    if (Math.abs(x) < 37.8 && Math.abs(z) < 7.2) return false;
    return true;
  };

  const sampleOuterSand = (): [number, number] => {
    for (let attempt = 0; attempt < 16; attempt++) {
      const z = rng();
      let rx = 0;
      let rz = 0;
      if (z < 0.36) {
        rx = (rng() - 0.5) * 80;
        rz = -21.3 - rng() * 11.5;
      } else if (z < 0.7) {
        rx = (rng() < 0.5 ? -1 : 1) * (35.8 + rng() * 7.5);
        rz = (rng() - 0.5) * 44;
      } else {
        rx = (rng() - 0.5) * 74;
        rz = 21.1 + rng() * 4.6;
      }
      if (isClearSand(rx, rz)) return [rx, rz];
    }
    return [(rng() - 0.5) * 70, 21.4 + rng() * 3.6];
  };

  const starCount = 65;
  const starInst = new THREE.InstancedMesh(makeStarfishGeo(), makeSatinPbr(0xffffff, 0.42, 0.45), starCount);
  const starHexes = [0xf97316, 0xfb7185, 0xfacc15, 0x38bdf8, 0xf43f5e];
  for (let i = 0; i < starCount; i++) {
    const [sx, sz] = sampleOuterSand();
    const sc = 0.7 + rng() * 0.65;
    tmp.position.set(sx, 0.02, sz);
    tmp.rotation.set(0, rng() * Math.PI * 2, 0);
    tmp.scale.setScalar(sc);
    tmp.updateMatrix();
    starInst.setMatrixAt(i, tmp.matrix);
    starInst.setColorAt(i, col.setHex(starHexes[i % starHexes.length]));
  }
  starInst.instanceColor!.needsUpdate = true;
  starInst.userData.noAo = true;
  group.add(starInst);

  const pebCount = 75;
  const pebMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.42,
    metalness: 0.02,
    normalMap: concreteNormal(),
    normalScale: new THREE.Vector2(0.18, 0.18),
  });
  const pebInst = new THREE.InstancedMesh(new THREE.SphereGeometry(0.28, 10, 7), pebMat, pebCount);
  pebInst.receiveShadow = true;
  const pebHexes = [0xe7d6bd, 0xc9ab87, 0x99877a, 0xf5e8d0];
  for (let i = 0; i < pebCount; i++) {
    const [px, pz] = sampleOuterSand();
    const sc = 0.65 + rng() * 0.95;
    tmp.position.set(px, 0.06, pz);
    tmp.rotation.set(0, rng() * Math.PI * 2, 0);
    tmp.scale.set(sc * 1.25, sc * 0.45, sc * 0.95);
    tmp.updateMatrix();
    pebInst.setMatrixAt(i, tmp.matrix);
    pebInst.setColorAt(i, col.setHex(pebHexes[i % pebHexes.length]));
  }
  pebInst.instanceColor!.needsUpdate = true;
  pebInst.userData.noAo = true;
  group.add(pebInst);

  const agaveCount = 60;
  const agaveInst = new THREE.InstancedMesh(makeGrassTuftGeo(), frondMatA, agaveCount);
  for (let i = 0; i < agaveCount; i++) {
    const [ax, az] = sampleOuterSand();
    const sc = 1.05 + rng() * 0.75;
    tmp.position.set(ax, -0.02, az);
    tmp.rotation.set(0, rng() * Math.PI * 2, 0);
    tmp.scale.set(sc, sc * 0.9, sc);
    tmp.updateMatrix();
    agaveInst.setMatrixAt(i, tmp.matrix);
  }
  agaveInst.userData.noAo = true;
  group.add(agaveInst);
}
