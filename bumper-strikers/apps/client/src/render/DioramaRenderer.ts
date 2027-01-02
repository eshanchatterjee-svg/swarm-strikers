import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { FXAAShader } from 'three/examples/jsm/shaders/FXAAShader.js';
import {
  ARENA,
  BIOMES,
  HEROES,
  SUPER_ATTACK_META,
  type BeamState,
  type BiomeId,
  type DestructibleState,
  type HatId,
  type HeroId,
  type MeteorState,
  type PickupType,
  type PlayerState,
  type ProjectileState,
  type SimEvent,
  type SimSnapshot,
} from '@bumper/shared';
import {
  animateCartoonHeroRig,
  buildCartoonHeroRig,
  setHeroBiomeRim,
  type CartoonHeroRig,
} from './HeroBuilder';
import {
  ComicVfxManager,
  buildConcentricRing,
  createFresnelBlastMaterial,
  getBlastWaveTexture,
} from './ComicVfxManager';
import { QualityManager, type QualityMode, type QualityPreset } from './Quality';
import { makeProceduralEnvMap, plasticNormal } from './SurfaceMaps';
import { BIOME_GRADES, GradeVignetteTiltShader, SafeGTAOPass, TiltShiftHShader } from './GradeShader';
import { BIOME_ATMO, ToyboxAtmosphere } from './Atmosphere';
import { buildToyboxStadium, type StadiumBuildResult } from './StadiumBuilder';

interface PlayerVisual {
  root: THREE.Group;
  bodyPivot: THREE.Group;
  heroRig: CartoonHeroRig;
  shieldDome: THREE.Group;
  magnetAura: THREE.Mesh;
  telegraphLane: THREE.Group;
  telegraphOuterMat: THREE.MeshBasicMaterial;
  telegraphInnerMat: THREE.MeshBasicMaterial;
  telegraphOrb: THREE.Mesh;
  telegraphCircle: THREE.Mesh;
  telegraphCircleMat: THREE.MeshBasicMaterial;
  dizzyRing: THREE.Group;
  teamRing: THREE.Object3D;
  localRing: THREE.Object3D;
  poiseArc: THREE.Mesh;
  aimArrow: THREE.Group;
  aimArrowMat: THREE.MeshBasicMaterial;
  shadow: THREE.Mesh;
  hero: HeroId;
  hat: HatId;
  team: number;
  koPingFired: boolean;
  trailAccum: number;
}

interface BarrelVisual {
  group: THREE.Group;
  body: THREE.Group;
  bodyMat: THREE.MeshPhysicalMaterial;
  coreBandMat: THREE.MeshStandardMaterial;
  capMat: THREE.MeshStandardMaterial;
  fuseRing: THREE.Group;
  fuseDiscMat: THREE.ShaderMaterial;
  fuseTorusMat: THREE.MeshStandardMaterial;
  ghostRing: THREE.Mesh;
  sparkAccum: number;
}

interface SoccerBallPbrMaps {
  albedo: THREE.CanvasTexture;
  normal: THREE.CanvasTexture;
  roughness: THREE.CanvasTexture;
  metalness: THREE.CanvasTexture;
  ao: THREE.CanvasTexture;
}

let cachedSoccerBallMaps: SoccerBallPbrMaps | null = null;
let cachedLavaMaps: {
  albedo: THREE.CanvasTexture;
  emissive: THREE.CanvasTexture;
  normal: THREE.CanvasTexture;
} | null = null;

/**
 * Generates synchronized 512x256 equirectangular PBR maps for a classic 32-panel
 * truncated-icosahedron stitched-leather match soccer ball (12 obsidian pentagons +
 * 20 pearl-ivory hexagons, pillowed leather cushions, recessed thread-stitched seams,
 * metallic-gold pentagon trim piping, calfskin pebble micro-grain, and seam AO).
 * Evaluated directly in 3D on the unit sphere so poles and UV seams are 100% distortion-free.
 */
function getSoccerBallPbrMaps(): SoccerBallPbrMaps {
  if (cachedSoccerBallMaps) return cachedSoccerBallMaps;

  const phi = (1 + Math.sqrt(5)) / 2;
  const rawIco: [number, number, number][] = [
    [0, 1, phi], [0, -1, phi], [0, 1, -phi], [0, -1, -phi],
    [1, phi, 0], [-1, phi, 0], [1, -phi, 0], [-1, -phi, 0],
    [phi, 0, 1], [-phi, 0, 1], [phi, 0, -1], [-phi, 0, -1],
  ];
  const pentSites = rawIco.map(([x, y, z]) => {
    const l = Math.hypot(x, y, z);
    return [x / l, y / l, z / l] as [number, number, number];
  });

  // Exact 20 hexagon centers = normalized centroids of the 20 icosahedron faces
  const hexSites: [number, number, number][] = [];
  for (let i = 0; i < 12; i++) {
    const a = pentSites[i];
    for (let j = i + 1; j < 12; j++) {
      const b = pentSites[j];
      if (a[0] * b[0] + a[1] * b[1] + a[2] * b[2] < 0.4) continue;
      for (let k = j + 1; k < 12; k++) {
        const c = pentSites[k];
        if (
          a[0] * c[0] + a[1] * c[1] + a[2] * c[2] > 0.4 &&
          b[0] * c[0] + b[1] * c[1] + b[2] * c[2] > 0.4
        ) {
          const sx = a[0] + b[0] + c[0];
          const sy = a[1] + b[1] + c[1];
          const sz = a[2] + b[2] + c[2];
          const sl = Math.hypot(sx, sy, sz);
          hexSites.push([sx / sl, sy / sl, sz / sl]);
        }
      }
    }
  }

  // Exact truncated-icosahedron plane distances so pentagons and hexagons have equal edge lengths
  const INV_R_PENT = 1 / 0.9392336;
  const INV_R_HEX = 1 / 0.9149584;
  const sites: { x: number; y: number; z: number; invR: number; isPent: boolean }[] = [
    ...pentSites.map(([x, y, z]) => ({ x, y, z, invR: INV_R_PENT, isPent: true })),
    ...hexSites.map(([x, y, z]) => ({ x, y, z, invR: INV_R_HEX, isPent: false })),
  ];
  const siteCount = sites.length;

  const w = 512;
  const h = 256;
  const makeCanvas = () => {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
  };
  const cAlb = makeCanvas();
  const cNrm = makeCanvas();
  const cRgh = makeCanvas();
  const cMtl = makeCanvas();
  const cAo = makeCanvas();

  const gAlb = cAlb.getContext('2d')!;
  const gNrm = cNrm.getContext('2d')!;
  const gRgh = cRgh.getContext('2d')!;
  const gMtl = cMtl.getContext('2d')!;
  const gAo = cAo.getContext('2d')!;

  const dAlb = gAlb.createImageData(w, h);
  const dNrm = gNrm.createImageData(w, h);
  const dRgh = gRgh.createImageData(w, h);
  const dMtl = gMtl.createImageData(w, h);
  const dAo = gAo.createImageData(w, h);

  const heightBuf = new Float32Array(w * h);
  const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
  const smoothstep = (e0: number, e1: number, x: number) => {
    const t = clamp01((x - e0) / (e1 - e0));
    return t * t * (3 - 2 * t);
  };

  for (let y = 0; y < h; y++) {
    const theta = ((y + 0.5) / h) * Math.PI;
    const sinT = Math.sin(theta);
    const cosT = Math.cos(theta);
    for (let x = 0; x < w; x++) {
      const phiAng = ((x + 0.5) / w) * Math.PI * 2;
      // Match Three.js SphereGeometry unit-sphere orientation
      const px = -Math.cos(phiAng) * sinT;
      const py = cosT;
      const pz = Math.sin(phiAng) * sinT;

      let best = -1e9;
      let second = -1e9;
      let bestIdx = 0;
      let secondIdx = 1;
      for (let s = 0; s < siteCount; s++) {
        const st = sites[s];
        const sc = (px * st.x + py * st.y + pz * st.z) * st.invR;
        if (sc > best) {
          second = best;
          secondIdx = bestIdx;
          best = sc;
          bestIdx = s;
        } else if (sc > second) {
          second = sc;
          secondIdx = s;
        }
      }

      const seamDist = best - second;
      const primary = sites[bestIdx];
      const neighbor = sites[secondIdx];
      const isPent = primary.isPent;

      // Isotropic 3D micro-pebbled leather grain (zero UV stretching at poles)
      const g1 = Math.sin(px * 108 + Math.sin(py * 96) * 1.35) * Math.cos(pz * 108 + Math.cos(px * 88) * 1.35);
      const g2 = Math.sin(py * 194 - pz * 162) * Math.cos(px * 184 + py * 142);
      const pebble = (g1 * 0.65 + g2 * 0.35) * 0.5 + 0.5;

      // Recessed seam groove + pillowed pressurized leather cushion profile
      const grooveT = smoothstep(0.0, 0.016, seamDist);
      const cushion = Math.pow(smoothstep(0.008, 0.095, seamDist), 0.44);
      let heightVal = 0.08 + grooveT * 0.24 + cushion * 0.60 + (pebble - 0.5) * 0.045;

      // Alternating thread stitches along the seam tangent vector (constant physical pitch!)
      let tx = primary.y * neighbor.z - primary.z * neighbor.y;
      let ty = primary.z * neighbor.x - primary.x * neighbor.z;
      let tz = primary.x * neighbor.y - primary.y * neighbor.x;
      const tl = Math.hypot(tx, ty, tz) || 1;
      tx /= tl;
      ty /= tl;
      tz /= tl;
      const stitchWave = Math.sin((px * tx + py * ty + pz * tz) * 86.0);
      const isGroove = seamDist < 0.015;
      const isThread = seamDist < 0.013 && stitchWave > 0.28;
      if (isThread) heightVal += 0.08;

      // Metallic-gold accent trim piping framing every black pentagon
      const goldBand = isPent && seamDist >= 0.015 && seamDist <= 0.038;
      let goldMask = 0;
      if (goldBand) {
        const uBand = (seamDist - 0.015) / 0.023;
        const bead = Math.sin(uBand * Math.PI);
        goldMask = smoothstep(0.0, 0.22, uBand) * smoothstep(1.0, 0.78, uBand);
        heightVal += bead * 0.14;
      }

      heightBuf[y * w + x] = heightVal;

      // Albedo + Roughness + Metalness + AO
      let r: number;
      let g: number;
      let b: number;
      let rough: number;
      let metal: number;

      if (isPent) {
        // Rich charcoal-obsidian calfskin leather pentagon
        const grainShade = (pebble - 0.5) * 14 + cushion * 10;
        r = 25 + grainShade;
        g = 31 + grainShade;
        b = 44 + grainShade;
        rough = 0.29 + (1 - pebble) * 0.09;
        metal = 0.04;
      } else {
        // Crisp warm pearl-ivory calfskin leather hexagon
        const grainShade = (pebble - 0.5) * 10 - (1 - cushion) * 14;
        r = 249 + grainShade;
        g = 246 + grainShade;
        b = 238 + grainShade;
        rough = 0.27 + (1 - pebble) * 0.08;
        metal = 0.03;
      }

      // Blend metallic-gold piping bead cleanly around each pentagon
      if (goldMask > 0) {
        r = r + (244 - r) * goldMask;
        g = g + (198 - g) * goldMask;
        b = b + (78 - b) * goldMask;
        rough = rough + (0.18 - rough) * goldMask;
        metal = metal + (0.88 - metal) * goldMask;
      }

      // Darken deep stitched seam groove & add crisp contrasting stitch threads
      if (isGroove) {
        const depth = 1 - seamDist / 0.015;
        const seamR = isThread ? (isPent ? 185 : 158) : 20;
        const seamG = isThread ? (isPent ? 168 : 152) : 24;
        const seamB = isThread ? (isPent ? 132 : 140) : 34;
        const blend = clamp01(depth * 0.92 + (isThread ? 0.3 : 0));
        r = r + (seamR - r) * blend;
        g = g + (seamG - g) * blend;
        b = b + (seamB - b) * blend;
        rough = rough + (0.84 - rough) * blend;
        metal = metal * (1 - blend);
      }

      const aoVal = 0.36 + 0.64 * smoothstep(0.0, 0.038, seamDist);

      const idx = (y * w + x) * 4;
      dAlb.data[idx] = Math.max(0, Math.min(255, Math.round(r)));
      dAlb.data[idx + 1] = Math.max(0, Math.min(255, Math.round(g)));
      dAlb.data[idx + 2] = Math.max(0, Math.min(255, Math.round(b)));
      dAlb.data[idx + 3] = 255;

      const rv = Math.round(clamp01(rough) * 255);
      dRgh.data[idx] = dRgh.data[idx + 1] = dRgh.data[idx + 2] = rv;
      dRgh.data[idx + 3] = 255;

      const mv = Math.round(clamp01(metal) * 255);
      dMtl.data[idx] = dMtl.data[idx + 1] = dMtl.data[idx + 2] = mv;
      dMtl.data[idx + 3] = 255;

      const av = Math.round(clamp01(aoVal) * 255);
      dAo.data[idx] = dAo.data[idx + 1] = dAo.data[idx + 2] = av;
      dAo.data[idx + 3] = 255;
    }
  }

  // Sobel tangent-space normal map from exact 3D height buffer (longitude-compensated near poles)
  const atH = (x: number, y: number) => {
    const wx = ((x % w) + w) % w;
    const cy = y < 0 ? 0 : y >= h ? h - 1 : y;
    return heightBuf[cy * w + wx];
  };
  const normalStrength = 2.6;
  for (let y = 0; y < h; y++) {
    const theta = ((y + 0.5) / h) * Math.PI;
    const lonScale = 1 / Math.max(0.32, Math.sin(theta));
    for (let x = 0; x < w; x++) {
      const dx =
        (atH(x + 1, y - 1) + 2 * atH(x + 1, y) + atH(x + 1, y + 1) -
          (atH(x - 1, y - 1) + 2 * atH(x - 1, y) + atH(x - 1, y + 1))) *
        lonScale *
        0.5;
      const dy =
        atH(x - 1, y + 1) + 2 * atH(x, y + 1) + atH(x + 1, y + 1) -
        (atH(x - 1, y - 1) + 2 * atH(x, y - 1) + atH(x + 1, y - 1));
      let nx = -dx * normalStrength;
      let ny = dy * normalStrength;
      let nz = 1;
      const len = Math.hypot(nx, ny, nz);
      nx /= len;
      ny /= len;
      nz /= len;
      const idx = (y * w + x) * 4;
      dNrm.data[idx] = Math.round((nx * 0.5 + 0.5) * 255);
      dNrm.data[idx + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      dNrm.data[idx + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      dNrm.data[idx + 3] = 255;
    }
  }

  gAlb.putImageData(dAlb, 0, 0);
  gNrm.putImageData(dNrm, 0, 0);
  gRgh.putImageData(dRgh, 0, 0);
  gMtl.putImageData(dMtl, 0, 0);
  gAo.putImageData(dAo, 0, 0);

  const finishTex = (c: HTMLCanvasElement, srgb: boolean) => {
    const t = new THREE.CanvasTexture(c);
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.ClampToEdgeWrapping;
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.anisotropy = 4;
    t.userData.keep = true;
    return t;
  };

  cachedSoccerBallMaps = {
    albedo: finishTex(cAlb, true),
    normal: finishTex(cNrm, false),
    roughness: finishTex(cRgh, false),
    metalness: finishTex(cMtl, false),
    ao: finishTex(cAo, false),
  };
  cachedSoccerBallMaps.ao.channel = 0;
  return cachedSoccerBallMaps;
}

interface ShockwaveVFX {
  group: THREE.Group;
  torusMesh: THREE.Mesh;
  torusMat: THREE.MeshStandardMaterial;
  domeMesh: THREE.Mesh;
  domeMat: THREE.ShaderMaterial;
  waveMesh: THREE.Mesh;
  waveMat: THREE.MeshBasicMaterial;
  bolts: THREE.Mesh[];
  age: number;
  maxLife: number;
  maxRadius: number;
}

interface ImpactLightSlot {
  light: THREE.PointLight;
  age: number;
  duration: number;
  peakIntensity: number;
  isBeam: boolean;
}

interface BeamVisual {
  group: THREE.Group;
  coreMesh: THREE.Mesh;
  mantleMesh: THREE.Mesh;
  mantleMat: THREE.ShaderMaterial;
  helixGroup: THREE.Group;
  rings: THREE.Mesh[];
  muzzleCore: THREE.Mesh;
  muzzleRingA: THREE.Mesh;
  muzzleRingB: THREE.Mesh;
  tipFlare: THREE.Mesh;
  tipDomeMat: THREE.ShaderMaterial;
  length: number;
  width: number;
  colorHex: number;
  sparkAccum: number;
}

interface MeteorVisual {
  group: THREE.Group;
  rock: THREE.Group;
  asteroidMesh: THREE.Mesh;
  bowShockMat: THREE.ShaderMaterial;
  wakeMat: THREE.ShaderMaterial;
  dangerCylMat: THREE.ShaderMaterial;
  shrinkRing: THREE.Mesh;
  outerRing: THREE.Mesh;
  radius: number;
  trailAccum: number;
}

interface ProjectileVisual {
  group: THREE.Group;
  kind: ProjectileState['kind'];
  spinParts: THREE.Object3D[];
  flameGroup?: THREE.Object3D;
  shellMat?: THREE.ShaderMaterial;
  haloMat?: THREE.ShaderMaterial;
  trailAccum: number;
}

interface SharedVfxGeos {
  beamCoreCyl: THREE.CylinderGeometry;
  beamMantleCyl: THREE.CylinderGeometry;
  beamRingTorus: THREE.TorusGeometry;
  beamMuzzleSphere: THREE.SphereGeometry;
  beamMuzzleRing: THREE.TorusGeometry;
  beamTipSphere: THREE.SphereGeometry;
  zapCoreGeo: THREE.CapsuleGeometry;
  zapShellGeo: THREE.CapsuleGeometry;
  zapRingGeo: THREE.TorusGeometry;
  plasmaCoreGeo: THREE.CapsuleGeometry;
  plasmaShellGeo: THREE.CapsuleGeometry;
  rocketBodyGeo: THREE.CylinderGeometry;
  rocketNoseGeo: THREE.LatheGeometry;
  rocketBandGeo: THREE.CylinderGeometry;
  rocketFinGeo: THREE.BoxGeometry;
  rocketNozzleGeo: THREE.CylinderGeometry;
  rocketFlameInnerGeo: THREE.ConeGeometry;
  rocketFlameOuterGeo: THREE.ConeGeometry;
  boomerangFrameGeo: THREE.TorusGeometry;
  boomerangRimGeo: THREE.TorusGeometry;
  boomerangHubGeo: THREE.SphereGeometry;
  boomerangCollarGeo: THREE.TorusGeometry;
  boomerangStrutGeo: THREE.BoxGeometry;
  boomerangHaloGeo: THREE.PlaneGeometry;
  cryoSpearGeo: THREE.LatheGeometry;
  cryoSideShardGeo: THREE.LatheGeometry;
  cryoRingGeo: THREE.TorusGeometry;
  meteorRockGeo: THREE.BufferGeometry;
  meteorBowShockGeo: THREE.SphereGeometry;
  meteorWakeGeo: THREE.ConeGeometry;
  meteorDangerCylGeo: THREE.CylinderGeometry;
  meteorRingTorusGeo: THREE.TorusGeometry;
  barrelKegGeo: THREE.LatheGeometry;
  barrelHoopGeo: THREE.TorusGeometry;
  barrelCoreBandGeo: THREE.CylinderGeometry;
  barrelCapGeo: THREE.CylinderGeometry;
  shieldSphereGeo: THREE.SphereGeometry;
  shieldArcGeo: THREE.TorusGeometry;
  shockTorusGeo: THREE.TorusGeometry;
  shockDomeGeo: THREE.SphereGeometry;
  shockWavePlaneGeo: THREE.PlaneGeometry;
  unitDiscGeo: THREE.PlaneGeometry;
}

let cachedVfxGeos: SharedVfxGeos | null = null;

function keepGeo<T extends THREE.BufferGeometry>(geo: T): T {
  geo.userData.keep = true;
  geo.userData.shared = true;
  return geo;
}

function getSharedVfxGeos(): SharedVfxGeos {
  if (cachedVfxGeos) return cachedVfxGeos;

  // Sculpted rocket ogive warhead cone
  const nosePts: THREE.Vector2[] = [];
  for (let i = 0; i <= 10; i++) {
    const t = i / 10;
    const r = Math.max(0.001, 0.25 * Math.pow(1 - t * t, 0.56));
    nosePts.push(new THREE.Vector2(r, t * 0.56));
  }
  const rocketNoseGeo = new THREE.LatheGeometry(nosePts, 16);
  rocketNoseGeo.rotateZ(-Math.PI / 2);

  // Multi-faceted cryo crystal spearhead & side shards
  const cryoSpearGeo = new THREE.LatheGeometry(
    [
      new THREE.Vector2(0.001, -0.78),
      new THREE.Vector2(0.28, -0.42),
      new THREE.Vector2(0.42, 0.14),
      new THREE.Vector2(0.001, 1.25),
    ],
    6,
  );
  cryoSpearGeo.rotateZ(-Math.PI / 2);

  const cryoSideShardGeo = new THREE.LatheGeometry(
    [
      new THREE.Vector2(0.001, -0.35),
      new THREE.Vector2(0.16, -0.08),
      new THREE.Vector2(0.18, 0.18),
      new THREE.Vector2(0.001, 0.72),
    ],
    6,
  );
  cryoSideShardGeo.rotateZ(-Math.PI / 2);

  // Multi-crater sculpted volcanic asteroid (high smooth detail, zero blocky dodecahedron look!)
  const meteorRockGeo = new THREE.IcosahedronGeometry(1.85, 3);
  const mPos = meteorRockGeo.getAttribute('position') as THREE.BufferAttribute;
  const craters: [number, number, number, number, number][] = [
    [0.72, 0.55, 0.42, 0.62, 0.32],
    [-0.68, 0.35, 0.64, 0.55, 0.28],
    [0.15, -0.82, 0.55, 0.58, 0.30],
    [-0.45, -0.52, -0.72, 0.64, 0.34],
    [0.64, -0.25, -0.72, 0.52, 0.26],
    [-0.18, 0.88, -0.44, 0.50, 0.25],
  ];
  for (let i = 0; i < mPos.count; i++) {
    const vx = mPos.getX(i);
    const vy = mPos.getY(i);
    const vz = mPos.getZ(i);
    const len = Math.hypot(vx, vy, vz) || 1;
    const nx = vx / len;
    const ny = vy / len;
    const nz = vz / len;
    let disp =
      1.0 +
      0.08 * Math.sin(nx * 5.2 + ny * 3.7) * Math.cos(nz * 4.8) +
      0.045 * Math.cos(ny * 8.4 - nz * 6.2);
    for (const [cx, cy, cz, cr, depth] of craters) {
      const d = Math.hypot(nx - cx, ny - cy, nz - cz);
      if (d < cr) {
        const u = d / cr;
        // Raised crater rim around u=0.82, depressed bowl inside
        const bowl = Math.cos(u * Math.PI * 0.5);
        const rim = Math.exp(-Math.pow((u - 0.82) * 5.5, 2)) * 0.14;
        disp -= bowl * bowl * depth - rim;
      }
    }
    mPos.setXYZ(i, vx * disp, vy * disp, vz * disp);
  }
  mPos.needsUpdate = true;
  meteorRockGeo.computeVertexNormals();

  // Sculpted bulged banded hazard keg profile
  const kegPts: THREE.Vector2[] = [];
  for (let i = 0; i <= 14; i++) {
    const t = i / 14;
    const y = t * 1.92;
    const bulge = Math.sin(t * Math.PI);
    const r = 0.86 + bulge * 0.15;
    kegPts.push(new THREE.Vector2(r, y));
  }
  const barrelKegGeo = new THREE.LatheGeometry(kegPts, 24);

  cachedVfxGeos = {
    beamCoreCyl: keepGeo(new THREE.CylinderGeometry(0.32, 0.32, 1, 18, 1, true)),
    beamMantleCyl: keepGeo(new THREE.CylinderGeometry(0.68, 0.68, 1, 24, 1, true)),
    beamRingTorus: keepGeo(new THREE.TorusGeometry(0.62, 0.085, 10, 26)),
    beamMuzzleSphere: keepGeo(new THREE.SphereGeometry(0.52, 18, 14)),
    beamMuzzleRing: keepGeo(new THREE.TorusGeometry(0.88, 0.072, 10, 28)),
    beamTipSphere: keepGeo(new THREE.SphereGeometry(0.68, 16, 12)),
    zapCoreGeo: keepGeo(new THREE.CapsuleGeometry(0.18, 0.72, 8, 14)),
    zapShellGeo: keepGeo(new THREE.CapsuleGeometry(0.34, 0.86, 8, 14)),
    zapRingGeo: keepGeo(new THREE.TorusGeometry(0.36, 0.042, 8, 20)),
    plasmaCoreGeo: keepGeo(new THREE.CapsuleGeometry(0.24, 1.38, 8, 16)),
    plasmaShellGeo: keepGeo(new THREE.CapsuleGeometry(0.44, 1.56, 8, 16)),
    rocketBodyGeo: keepGeo(new THREE.CylinderGeometry(0.24, 0.25, 1.05, 16)),
    rocketNoseGeo: keepGeo(rocketNoseGeo),
    rocketBandGeo: keepGeo(new THREE.CylinderGeometry(0.258, 0.258, 0.22, 16)),
    rocketFinGeo: keepGeo(new THREE.BoxGeometry(0.36, 0.045, 0.25)),
    rocketNozzleGeo: keepGeo(new THREE.CylinderGeometry(0.17, 0.28, 0.26, 14)),
    rocketFlameInnerGeo: keepGeo(new THREE.ConeGeometry(0.18, 0.78, 12)),
    rocketFlameOuterGeo: keepGeo(new THREE.ConeGeometry(0.32, 1.22, 14, 1, true)),
    boomerangFrameGeo: keepGeo(new THREE.TorusGeometry(0.92, 0.135, 14, 34)),
    boomerangRimGeo: keepGeo(new THREE.TorusGeometry(1.14, 0.082, 10, 36)),
    boomerangHubGeo: keepGeo(new THREE.SphereGeometry(0.34, 16, 12)),
    boomerangCollarGeo: keepGeo(new THREE.TorusGeometry(0.38, 0.055, 10, 24)),
    boomerangStrutGeo: keepGeo(new THREE.BoxGeometry(1.78, 0.09, 0.17)),
    boomerangHaloGeo: keepGeo(new THREE.PlaneGeometry(2.95, 2.95)),
    cryoSpearGeo: keepGeo(cryoSpearGeo),
    cryoSideShardGeo: keepGeo(cryoSideShardGeo),
    cryoRingGeo: keepGeo(new THREE.TorusGeometry(0.58, 0.055, 10, 24)),
    meteorRockGeo: keepGeo(meteorRockGeo),
    meteorBowShockGeo: keepGeo(
      new THREE.SphereGeometry(2.12, 24, 14, 0, Math.PI * 2, Math.PI * 0.44, Math.PI * 0.56),
    ),
    meteorWakeGeo: keepGeo(new THREE.ConeGeometry(2.05, 6.4, 20, 1, true)),
    meteorDangerCylGeo: keepGeo(new THREE.CylinderGeometry(1, 1, 3.8, 36, 1, true)),
    meteorRingTorusGeo: keepGeo(new THREE.TorusGeometry(1, 0.055, 10, 44)),
    barrelKegGeo: keepGeo(barrelKegGeo),
    barrelHoopGeo: keepGeo(new THREE.TorusGeometry(0.98, 0.054, 10, 28)),
    barrelCoreBandGeo: keepGeo(new THREE.CylinderGeometry(1.015, 1.015, 0.24, 24)),
    barrelCapGeo: keepGeo(new THREE.CylinderGeometry(0.56, 0.60, 0.18, 20)),
    shieldSphereGeo: keepGeo(new THREE.SphereGeometry(2.05, 32, 22)),
    shieldArcGeo: keepGeo(new THREE.TorusGeometry(2.15, 0.048, 10, 48)),
    shockTorusGeo: keepGeo(new THREE.TorusGeometry(1, 0.058, 10, 44)),
    shockDomeGeo: keepGeo(new THREE.SphereGeometry(1, 24, 14, 0, Math.PI * 2, 0, Math.PI * 0.55)),
    shockWavePlaneGeo: keepGeo(new THREE.PlaneGeometry(2.15, 2.15)),
    unitDiscGeo: keepGeo(new THREE.PlaneGeometry(2, 2)),
  };
  return cachedVfxGeos;
}

/** Custom GLSL scrolling swirling plasma mantle for Hyper-Beam & energy cannons */
function createBeamMantleShader(colorHex: number, length: number): THREE.ShaderMaterial {
  const edgeCol = new THREE.Color(colorHex);
  const coreCol = edgeCol.clone().lerp(new THREE.Color(0xe0f9ff), 0.72);
  return new THREE.ShaderMaterial({
    uniforms: {
      uCoreColor: { value: coreCol },
      uEdgeColor: { value: edgeCol },
      uTime: { value: 0 },
      uOpacity: { value: 0.92 },
      uLengthScale: { value: Math.max(4.0, length * 0.65) },
      uIntensity: { value: 2.8 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewDir;
      void main() {
        vUv = uv;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vNormalView = normalize(normalMatrix * normal);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uCoreColor;
      uniform vec3 uEdgeColor;
      uniform float uTime;
      uniform float uOpacity;
      uniform float uLengthScale;
      uniform float uIntensity;
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewDir;
      void main() {
        float ndotv = clamp(abs(dot(normalize(vNormalView), normalize(vViewDir))), 0.0, 1.0);
        float a = vUv.x * 6.2831853;
        float z = vUv.y * uLengthScale;
        float w1 = sin(a * 3.0 + z * 1.45 - uTime * 24.0) * 0.5 + 0.5;
        float w2 = sin(a * 5.0 - z * 2.25 - uTime * 34.0 + w1 * 2.2) * 0.5 + 0.5;
        float w3 = cos(a * 2.0 + z * 3.60 - uTime * 19.0) * 0.5 + 0.5;
        float plasma = w1 * 0.45 + w2 * 0.35 + w3 * 0.20;
        float edgeSoft = smoothstep(0.0, 0.56, ndotv);
        float coreHot = pow(max(0.0001, ndotv), 2.1);
        float endFade = smoothstep(0.0, 0.04, vUv.y) * smoothstep(1.0, 0.94, vUv.y);
        vec3 col = mix(uEdgeColor, uCoreColor, clamp(plasma * 0.68 + coreHot * 0.58, 0.0, 1.0)) * uIntensity;
        float alpha = clamp(edgeSoft * (0.36 + 0.64 * plasma) * endFade * uOpacity, 0.0, 1.0);
        gl_FragColor = vec4(col, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
}

/** Custom GLSL translucent hexagonal Fresnel energy barrier sphere for player shield domes */
function createHexShieldShader(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uColorA: { value: new THREE.Color(0x38bdf8) },
      uColorB: { value: new THREE.Color(0xe0f7ff) },
      uTime: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vNormalView;
      varying vec3 vViewDir;
      varying vec3 vLocalPos;
      void main() {
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vNormalView = normalize(normalMatrix * normal);
        vViewDir = normalize(-mvPos.xyz);
        vLocalPos = position;
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColorA;
      uniform vec3 uColorB;
      uniform float uTime;
      varying vec3 vNormalView;
      varying vec3 vViewDir;
      varying vec3 vLocalPos;

      float hexEdge(vec2 p) {
        p *= 3.8;
        vec2 r = vec2(1.0, 1.7320508);
        vec2 h = r * 0.5;
        vec2 a = mod(p, r) - h;
        vec2 b = mod(p - h, r) - h;
        vec2 gv = dot(a, a) < dot(b, b) ? a : b;
        float edgeDist = 0.5 - max(abs(gv.x), dot(abs(gv), normalize(r)));
        return 1.0 - smoothstep(0.03, 0.12, edgeDist);
      }

      void main() {
        vec3 n = normalize(vNormalView);
        vec3 v = normalize(vViewDir);
        float ndotv = clamp(abs(dot(n, v)), 0.0, 1.0);
        float fresnel = pow(max(0.0001, 1.0 - ndotv), 2.15);

        vec3 p = normalize(vLocalPos);
        vec2 sphUv = vec2(atan(p.z, p.x) * 0.85, asin(clamp(p.y, -1.0, 1.0)) * 1.15);
        float hex = hexEdge(sphUv + vec2(uTime * 0.12, 0.0));

        float scanY = sin(uTime * 2.8) * 0.82;
        float scan = exp(-pow((p.y - scanY) * 4.5, 2.0));
        float groundCut = smoothstep(-0.62, -0.25, p.y);

        vec3 col = mix(uColorA, uColorB, clamp(fresnel * 0.72 + hex * 0.45 + scan * 0.45, 0.0, 1.0)) * (1.75 + fresnel * 1.35);
        float alpha = clamp((0.06 + fresnel * 0.78 + hex * (0.18 + fresnel * 0.42) + scan * 0.28) * groundCut, 0.0, 0.92);
        gl_FragColor = vec4(col, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.FrontSide,
  });
}

/** Custom GLSL soft tapering volumetric energy ribbon trail behind the soccer ball */
function createBallRibbonShader(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(0x38bdf8) },
      uTime: { value: 0 },
      uOpacity: { value: 0.78 },
      uIntensity: { value: 1.85 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uTime;
      uniform float uOpacity;
      uniform float uIntensity;
      varying vec2 vUv;
      void main() {
        float edge = clamp(1.0 - abs(vUv.y * 2.0 - 1.0), 0.0, 1.0);
        float softW = pow(max(0.0001, edge), 1.45);
        float hotSpine = pow(max(0.0001, edge), 3.8);
        float tailFade = pow(max(0.0001, vUv.x), 1.35) * smoothstep(1.0, 0.94, vUv.x);
        float streak = 0.82 + 0.18 * sin(vUv.x * 20.0 - uTime * 28.0 + edge * 5.0);
        vec3 col = mix(uColor, vec3(1.0, 0.98, 0.92), hotSpine * 0.72) * uIntensity * streak;
        float alpha = clamp(softW * tailFade * uOpacity, 0.0, 1.0);
        gl_FragColor = vec4(col, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
}

/** Custom GLSL pulsing volumetric warning cylinder for falling Meteors */
function createMeteorDangerCylShader(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(0xff4d1a) },
      uHotColor: { value: new THREE.Color(0xffe066) },
      uTime: { value: 0 },
      uProgress: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewDir;
      void main() {
        vUv = uv;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vNormalView = normalize(normalMatrix * normal);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform vec3 uHotColor;
      uniform float uTime;
      uniform float uProgress;
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewDir;
      void main() {
        float ndotv = clamp(abs(dot(normalize(vNormalView), normalize(vViewDir))), 0.0, 1.0);
        float fresnel = pow(max(0.0001, 1.0 - ndotv), 1.6);
        float vFade = pow(max(0.0001, 1.0 - vUv.y), 2.1);
        float bands = 0.72 + 0.28 * sin(vUv.y * 22.0 - uTime * (12.0 + uProgress * 18.0));
        float pulse = 0.78 + 0.22 * sin(uTime * (10.0 + uProgress * 22.0));
        vec3 col = mix(uColor, uHotColor, clamp(fresnel * 0.65 + uProgress * 0.45, 0.0, 1.0)) * (1.7 + uProgress * 0.9);
        float alpha = clamp((0.18 + fresnel * 0.62) * vFade * bands * pulse, 0.0, 0.85);
        gl_FragColor = vec4(col, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
}

/** Custom GLSL radial spinning glow disc (for Boomerang halo & Barrel fuse danger ground zone) */
function createRadialDiscGlowShader(colorHex: number, rimHex: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(colorHex) },
      uRimColor: { value: new THREE.Color(rimHex) },
      uTime: { value: 0 },
      uOpacity: { value: 0.55 },
      uSpinFreq: { value: 4.0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform vec3 uRimColor;
      uniform float uTime;
      uniform float uOpacity;
      uniform float uSpinFreq;
      varying vec2 vUv;
      void main() {
        vec2 p = vUv * 2.0 - 1.0;
        float r = length(p);
        if (r > 1.0) discard;
        float ang = atan(p.y, p.x);
        float swirl = 0.78 + 0.22 * sin(ang * uSpinFreq - uTime * 14.0 + r * 8.0);
        float rim = smoothstep(0.68, 0.96, r) * (1.0 - smoothstep(0.96, 1.0, r));
        float fill = (1.0 - smoothstep(0.75, 1.0, r)) * (0.28 + 0.35 * r);
        vec3 col = mix(uColor, uRimColor, clamp(rim * 1.4, 0.0, 1.0)) * (1.5 + rim * 1.4) * swirl;
        float alpha = clamp((fill + rim * 0.85) * uOpacity, 0.0, 0.95);
        gl_FragColor = vec4(col, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
}

const BANK_COLORS = [0x38bdf8, 0xffe45e, 0xff8a2b, 0xf472b6];

export class DioramaRenderer {
  public readonly renderer: THREE.WebGLRenderer;
  public readonly canvas: HTMLCanvasElement;
  public readonly scene: THREE.Scene;
  public readonly camera: THREE.PerspectiveCamera;
  public readonly quality: QualityManager;

  private container: HTMLElement;
  private composer!: EffectComposer;
  private renderPass!: RenderPass;
  private gtaoPass!: SafeGTAOPass;
  private bloomPass!: UnrealBloomPass;
  private outputPass!: OutputPass;
  private tiltShiftHPass!: ShaderPass;
  private gradePass!: ShaderPass;
  private fxaaPass!: ShaderPass;
  private currentMsaa = -1;
  private currentPhysical = true;
  private currentGtaoSamples = -1;
  private bloomUserStrength = 0.24;
  private tiltShiftUserEnabled = true;

  private keyLight: THREE.DirectionalLight;
  private floodLightL: THREE.SpotLight;
  private floodLightR: THREE.SpotLight;
  private bounceLight: THREE.DirectionalLight;
  private hemiLight: THREE.HemisphereLight;
  private impactLights: ImpactLightSlot[] = [];
  private envMap: THREE.Texture | null = null;
  private envBiome: BiomeId | null = null;
  private atmosphere: ToyboxAtmosphere;
  private stadiumGroup = new THREE.Group();
  private crowdGroup: THREE.Group | null = null;
  private buntingFlags: THREE.Mesh[] = [];
  private animatedClouds: THREE.Group | null = null;
  private animatedExtras: StadiumBuildResult['animatedExtras'] = [];
  private boostPads: THREE.Group[] = [];
  private blobShadowTex: THREE.CanvasTexture;

  // Live physical flip-scoreboard in the stadium background!
  private scoreboardCanvas: HTMLCanvasElement;
  private scoreboardCtx: CanvasRenderingContext2D;
  private scoreboardTex: THREE.CanvasTexture;
  private lastBoardScore = '';

  private playerVisuals = new Map<string, PlayerVisual>();
  private pickupMeshes = new Map<string, THREE.Group>();
  private trapMeshes = new Map<string, THREE.Group>();
  private projectileMeshes = new Map<string, ProjectileVisual>();
  private beamMeshes = new Map<string, BeamVisual>();
  private meteorMeshes = new Map<string, MeteorVisual>();
  private barrelVisuals = new Map<string, BarrelVisual>();
  private decoyMeshes: THREE.Mesh[] = [];
  private passTargetRing: THREE.Group;
  private magnetBeamMesh: THREE.Mesh;
  private magnetBeamMat: THREE.MeshBasicMaterial;
  private mouseReticleGroup: THREE.Group;
  private mouseReticleMat: THREE.MeshBasicMaterial;
  private mouseReticleInner: THREE.Mesh;
  private mouseSightMesh: THREE.Mesh;
  private mouseSightMat: THREE.MeshBasicMaterial;

  private ballGroup = new THREE.Group();
  private ballCore: THREE.Group;
  private ballGlow: THREE.Mesh;
  private ballShadow: THREE.Mesh;
  private ballPhoenix: THREE.Group;
  private phoenixWingL: THREE.Group;
  private phoenixWingR: THREE.Group;
  private ballBoulder: THREE.Mesh;
  private ballBanana: THREE.Mesh;
  private ballFish: THREE.Group;

  // Smooth tapering volumetric energy ribbon trail behind ball
  private ballRibbonGeo: THREE.BufferGeometry;
  private ballRibbonMat: THREE.ShaderMaterial;
  private ballRibbonMesh: THREE.Mesh;
  private trailPoints: THREE.Vector3[] = [];
  private readonly trailMaxPts = 22;
  private ballTrailSparkAccum = 0;

  // Volumetric 3D Stylized Pixar/Supercell PBR VFX Manager + Shockwaves
  public readonly comicVfx: ComicVfxManager;
  private shockwaves: ShockwaveVFX[] = [];

  private currentBiome: BiomeId = 'meadow';
  private currentTeamSize = 3;
  private raycaster = new THREE.Raycaster();
  private groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private rayHit = new THREE.Vector3();

  // Live Dev Panel visual knobs
  public cameraHeight = 25.0;
  public cameraDist = 33.5;
  private shake = 0;
  private time = 0;
  private smoothCamTarget = new THREE.Vector3(0, 0, -3.8);

  constructor(container: HTMLElement) {
    this.container = container;
    this.quality = new QualityManager();
    const initW = container.clientWidth || window.innerWidth;
    const initH = container.clientHeight || window.innerHeight;
    const preset = this.quality.preset;
    this.currentPhysical = preset.physical;

    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.info.autoReset = false;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, preset.dpr));
    this.renderer.setSize(initW, initH);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.90;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    container.appendChild(this.renderer.domElement);
    this.canvas = this.renderer.domElement;

    this.scene = new THREE.Scene();
    this.comicVfx = new ComicVfxManager(this.scene);
    this.camera = new THREE.PerspectiveCamera(34, initW / initH, 0.5, 360);
    this.camera.position.set(0, this.cameraHeight, this.cameraDist);
    this.camera.lookAt(0, 0, -1.5);

    // Post-processing pipeline: MSAA Render -> Half-res SafeGTAO (High & Med) -> Restrained Bloom -> ACES Output -> Tilt-Shift -> Grade+Vignette -> (FXAA on Low)
    this.renderPass = new RenderPass(this.scene, this.camera);
    this.gtaoPass = new SafeGTAOPass(this.scene, this.camera, Math.max(2, initW >> 1), Math.max(2, initH >> 1));
    this.gtaoPass.output = SafeGTAOPass.OUTPUT.Default;
    this.gtaoPass.blendIntensity = preset.level === 'high' ? 1.0 : preset.level === 'medium' ? 0.90 : 0;
    this.gtaoPass.updateGtaoMaterial({
      radius: 1.65,
      distanceExponent: 1.5,
      thickness: 1.45,
      distanceFallOff: 0.92,
      scale: 1.55,
      samples: preset.gtaoSamples || 8,
    });
    this.gtaoPass.updatePdMaterial({
      lumaPhi: 8,
      depthPhi: 2,
      normalPhi: 3,
      radius: preset.level === 'high' ? 4.0 : 3.5,
      radiusExponent: 1.2,
      rings: 1,
      samples: preset.gtaoPdSamples || 8,
    });
    this.currentGtaoSamples = preset.gtaoSamples || 8;
    this.bloomPass = new UnrealBloomPass(new THREE.Vector2(initW, initH), this.bloomUserStrength, 0.38, 1.08);
    this.outputPass = new OutputPass();
    this.tiltShiftHPass = new ShaderPass(TiltShiftHShader);
    this.gradePass = new ShaderPass(GradeVignetteTiltShader);
    this.fxaaPass = new ShaderPass(FXAAShader);
    this.rebuildComposer(initW, initH, preset.msaa);

    // Sculpted, Rich, Grounded 4-Light PBR Stadium Rig (zero milky washout!):
    // 1) Restrained Cool Sky / Deep Ground Hemisphere Fill (preserves shadow depth & GTAO)
    this.hemiLight = new THREE.HemisphereLight(0x9cc8f0, 0x25441d, 0.45);
    this.scene.add(this.hemiLight);

    // 2) Dramatic Afternoon Sun DirectionalLight (longer sculpted shadows across heroes, ball, goals, bleachers)
    this.keyLight = new THREE.DirectionalLight(0xffeed0, 2.05);
    this.keyLight.position.set(28, 36, 22);
    this.keyLight.target.position.set(0, 0, -2);
    this.keyLight.castShadow = true;
    this.keyLight.shadow.mapSize.set(preset.shadowMap, preset.shadowMap);
    this.keyLight.shadow.camera.left = -46;
    this.keyLight.shadow.camera.right = 46;
    this.keyLight.shadow.camera.top = 30;
    this.keyLight.shadow.camera.bottom = -30;
    this.keyLight.shadow.camera.near = 10;
    this.keyLight.shadow.camera.far = 135;
    this.keyLight.shadow.camera.updateProjectionMatrix();
    this.keyLight.shadow.bias = -0.00035;
    this.keyLight.shadow.normalBias = 0.03;
    this.keyLight.shadow.radius = 2.8;
    this.scene.add(this.keyLight, this.keyLight.target);

    // 3) Subtle Angled Stadium Floodlight SpotLights (rim gleam without washing out pitch diffuse)
    this.floodLightL = new THREE.SpotLight(0xfff1cc, 0.35, 110, Math.PI * 0.34, 0.72, 0);
    this.floodLightL.position.set(-34, 18, -24);
    this.floodLightL.target.position.set(-10, 0, 2);
    this.floodLightL.castShadow = false;
    this.floodLightR = new THREE.SpotLight(0xfff1cc, 0.35, 110, Math.PI * 0.34, 0.72, 0);
    this.floodLightR.position.set(34, 18, -24);
    this.floodLightR.target.position.set(10, 0, 2);
    this.floodLightR.castShadow = false;
    this.scene.add(this.floodLightL, this.floodLightL.target, this.floodLightR, this.floodLightR.target);

    // 4) Restrained Opposite Bounce Rim DirectionalLight (keeps shadows sculptural & dimensional)
    this.bounceLight = new THREE.DirectionalLight(0xffd9a0, 0.24);
    this.bounceLight.position.set(-28, 16, -22);
    this.scene.add(this.bounceLight);

    // 5) 2-Light Dynamic Impact PointLight Pool (illuminates surrounding PBR grass, ice, sand & characters on blasts/beams!)
    for (let i = 0; i < 2; i++) {
      const pt = new THREE.PointLight(0xffffff, 0, 26, 1.5);
      pt.castShadow = false;
      this.scene.add(pt);
      this.impactLights.push({ light: pt, age: 0, duration: 0, peakIntensity: 0, isBeam: false });
    }

    this.atmosphere = new ToyboxAtmosphere();
    this.scene.add(this.atmosphere.group);

    this.blobShadowTex = this.makeBlobShadowTexture();
    this.blobShadowTex.userData.keep = true;

    // Live Mechanical Flip-Scoreboard Canvas
    this.scoreboardCanvas = document.createElement('canvas');
    this.scoreboardCanvas.width = 512;
    this.scoreboardCanvas.height = 256;
    this.scoreboardCtx = this.scoreboardCanvas.getContext('2d')!;
    this.scoreboardTex = new THREE.CanvasTexture(this.scoreboardCanvas);
    this.scoreboardTex.colorSpace = THREE.SRGBColorSpace;
    this.scoreboardTex.userData.keep = true;
    this.updatePhysicalScoreboard(0, 0);

    this.scene.add(this.stadiumGroup);

    // True Sculpted Stitched-Leather PBR Match Soccer Ball (32 truncated-icosahedron panels,
    // recessed stitched grooves, metallic-gold pentagon trim piping, clearcoat calfskin leather — NO black outline!)
    this.ballCore = new THREE.Group();
    const ballMaps = getSoccerBallPbrMaps();
    const ballMat = new THREE.MeshPhysicalMaterial({
      map: ballMaps.albedo,
      normalMap: ballMaps.normal,
      normalScale: new THREE.Vector2(1.18, 1.18),
      roughnessMap: ballMaps.roughness,
      roughness: 1.0,
      metalnessMap: ballMaps.metalness,
      metalness: 1.0,
      aoMap: ballMaps.ao,
      aoMapIntensity: 0.78,
      clearcoat: 0.68,
      clearcoatRoughness: 0.22,
      envMapIntensity: 1.35,
    });
    const ballSphere = new THREE.Mesh(new THREE.SphereGeometry(0.66, 36, 28), ballMat);
    ballSphere.castShadow = true;
    ballSphere.receiveShadow = true;
    this.ballCore.add(ballSphere);
    this.ballGroup.add(this.ballCore);

    this.ballGlow = new THREE.Mesh(
      new THREE.SphereGeometry(0.92, 16, 12),
      new THREE.MeshBasicMaterial({ color: 0xffa62b, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }),
    );
    this.ballGlow.userData.noAo = true;
    this.ballGroup.add(this.ballGlow);

    // Gleaming Metallic PBR Fiery Phoenix Special Shot
    this.ballPhoenix = new THREE.Group();
    const phCoreMat = new THREE.MeshPhysicalMaterial({
      color: 0xff8a24,
      emissive: 0xff5200,
      emissiveIntensity: 2.3,
      metalness: 0.42,
      roughness: 0.22,
      clearcoat: 0.85,
      clearcoatRoughness: 0.16,
      envMapIntensity: 1.45,
    });
    const phGoldMat = new THREE.MeshPhysicalMaterial({
      color: 0xffe45e,
      emissive: 0xffb800,
      emissiveIntensity: 2.1,
      metalness: 0.58,
      roughness: 0.18,
      clearcoat: 0.9,
      clearcoatRoughness: 0.14,
      envMapIntensity: 1.55,
    });
    const phTorso = new THREE.Mesh(new THREE.SphereGeometry(0.66, 18, 14), phCoreMat);
    phTorso.scale.set(1.62, 0.78, 0.78);
    phTorso.position.set(0.25, 1.15, 0);
    phTorso.castShadow = true;
    const phHead = new THREE.Mesh(new THREE.SphereGeometry(0.36, 14, 12), phGoldMat);
    phHead.position.set(1.22, 1.5, 0);
    phHead.castShadow = true;
    const phCrest = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.52, 6), phCoreMat);
    phCrest.position.set(0.95, 1.82, 0);
    phCrest.rotation.z = 0.72;
    this.ballPhoenix.add(phTorso, phHead, phCrest);

    const makeWing = (sign: number) => {
      const wg = new THREE.Group();
      wg.position.set(0.15, 1.25, 0);
      for (let i = 0; i < 5; i++) {
        const len = 2.35 - i * 0.2;
        const feather = new THREE.Mesh(
          new THREE.ConeGeometry(0.26 - i * 0.02, len, 8),
          i % 2 === 0 ? phCoreMat : phGoldMat,
        );
        feather.rotation.x = sign * (Math.PI * 0.46);
        feather.rotation.z = 0.2 + i * 0.2;
        feather.position.set(-0.1 - i * 0.24, 0.12, sign * (1.1 + i * 0.16));
        feather.castShadow = true;
        wg.add(feather);
      }
      return wg;
    };
    this.phoenixWingL = makeWing(-1);
    this.phoenixWingR = makeWing(1);
    this.ballPhoenix.add(this.phoenixWingL, this.phoenixWingR);
    this.ballPhoenix.visible = false;
    this.ballGroup.add(this.ballPhoenix);

    // Tactile Volcanic Basalt PBR Lava Mega Boulder (normal-mapped basalt crust + molten HDR veins)
    const lavaTex = this.makeLavaTexture();
    this.ballBoulder = new THREE.Mesh(
      new THREE.DodecahedronGeometry(1.12, 1),
      new THREE.MeshStandardMaterial({
        map: lavaTex.albedo,
        normalMap: lavaTex.normal,
        normalScale: new THREE.Vector2(1.4, 1.4),
        emissive: 0xff5a0c,
        emissiveMap: lavaTex.emissive,
        emissiveIntensity: 2.35,
        roughness: 0.78,
        metalness: 0.12,
        envMapIntensity: 1.15,
        flatShading: true,
      }),
    );
    this.ballBoulder.castShadow = true;
    this.ballBoulder.receiveShadow = true;
    this.ballBoulder.visible = false;
    this.ballGroup.add(this.ballBoulder);

    // Clearcoat Lacquered PBR Banana Bender (NO cartoon outline)
    const bananaPbrMat = this.makePropPbrMat(0xffe03d, {
      roughness: 0.24,
      metalness: 0.04,
      clearcoat: 0.82,
      clearcoatRoughness: 0.16,
      envMapIntensity: 1.4,
    });
    this.ballBanana = new THREE.Mesh(
      new THREE.TorusGeometry(0.76, 0.25, 16, 26, Math.PI * 1.18),
      bananaPbrMat,
    );
    this.ballBanana.rotation.x = Math.PI / 2;
    this.ballBanana.castShadow = true;
    this.ballBanana.receiveShadow = true;
    this.ballBanana.visible = false;
    this.ballGroup.add(this.ballBanana);

    // Iridescent Metallic-Cyan PBR Flying Fish Torpedo (NO cartoon outline)
    this.ballFish = new THREE.Group();
    const fishBodyMat = this.makePropPbrMat(0x16b8f3, {
      roughness: 0.2,
      metalness: 0.34,
      clearcoat: 0.92,
      clearcoatRoughness: 0.12,
      envMapIntensity: 1.5,
    });
    const fishFinMat = this.makePropPbrMat(0x9beeff, {
      roughness: 0.22,
      metalness: 0.28,
      clearcoat: 0.85,
      clearcoatRoughness: 0.15,
      envMapIntensity: 1.45,
    });
    const fBody = new THREE.Mesh(new THREE.SphereGeometry(0.68, 22, 16), fishBodyMat);
    fBody.scale.set(1.62, 0.95, 0.72);
    fBody.castShadow = true;
    fBody.receiveShadow = true;
    const fTail = new THREE.Mesh(new THREE.ConeGeometry(0.58, 0.98, 6), fishFinMat);
    fTail.position.x = -1.22;
    fTail.rotation.z = -Math.PI / 2;
    fTail.castShadow = true;
    const fDorsal = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.62, 5), fishFinMat);
    fDorsal.position.set(-0.1, 0.74, 0);
    fDorsal.rotation.z = 0.38;
    const fEyeMat = this.makePropPbrMat(0xffffff, { roughness: 0.12, clearcoat: 1.0, clearcoatRoughness: 0.08 });
    const fPupilMat = this.makePropPbrMat(0x0f172a, { roughness: 0.1, clearcoat: 1.0 });
    for (const sz of [-1, 1]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 8), fEyeMat);
      eye.position.set(0.72, 0.16, sz * 0.34);
      const pupil = new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 8), fPupilMat);
      pupil.position.set(0.84, 0.16, sz * 0.39);
      this.ballFish.add(eye, pupil);
    }
    this.ballFish.add(fBody, fTail, fDorsal);
    this.ballFish.visible = false;
    this.ballGroup.add(this.ballFish);

    this.scene.add(this.ballGroup);

    this.ballShadow = new THREE.Mesh(
      new THREE.PlaneGeometry(1.65, 1.65),
      new THREE.MeshBasicMaterial({ map: this.blobShadowTex, transparent: true, opacity: 0.62, depthWrite: false }),
    );
    this.ballShadow.rotation.x = -Math.PI / 2;
    this.ballShadow.position.y = 0.04;
    this.ballShadow.userData.noAo = true;
    this.scene.add(this.ballShadow);

    // Smooth Tapering Volumetric Energy Ribbon Trail (alpha-faded soft glow shader!)
    this.ballRibbonGeo = new THREE.BufferGeometry();
    const vertCount = this.trailMaxPts * 2;
    this.ballRibbonGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(vertCount * 3), 3));
    const ribbonUvs = new Float32Array(vertCount * 2);
    for (let i = 0; i < this.trailMaxPts; i++) {
      const u = i / Math.max(1, this.trailMaxPts - 1);
      ribbonUvs[i * 4] = u;
      ribbonUvs[i * 4 + 1] = 0;
      ribbonUvs[i * 4 + 2] = u;
      ribbonUvs[i * 4 + 3] = 1;
    }
    this.ballRibbonGeo.setAttribute('uv', new THREE.BufferAttribute(ribbonUvs, 2));
    const idxArr: number[] = [];
    for (let i = 0; i < this.trailMaxPts - 1; i++) {
      const a = i * 2;
      idxArr.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    this.ballRibbonGeo.setIndex(idxArr);
    this.ballRibbonMat = createBallRibbonShader();
    this.ballRibbonMesh = new THREE.Mesh(this.ballRibbonGeo, this.ballRibbonMat);
    this.ballRibbonMesh.frustumCulled = false;
    this.ballRibbonMesh.castShadow = false;
    this.ballRibbonMesh.userData.noAo = true;
    this.scene.add(this.ballRibbonMesh);

    // Emerald Teammate Smart-Pass Target Ring!
    this.passTargetRing = new THREE.Group();
    this.passTargetRing.userData.noAo = true;
    const passOuter = new THREE.Mesh(
      new THREE.RingGeometry(1.15, 1.45, 24),
      new THREE.MeshBasicMaterial({ color: 0x34d399, side: THREE.DoubleSide, transparent: true, opacity: 0.9 }),
    );
    passOuter.rotation.x = -Math.PI / 2;
    passOuter.position.y = 0.07;
    const passChev = new THREE.Mesh(
      new THREE.ConeGeometry(0.32, 0.72, 4),
      new THREE.MeshBasicMaterial({ color: 0x34d399 }),
    );
    passChev.rotation.x = Math.PI;
    passChev.position.y = 3.25;
    this.passTargetRing.add(passOuter, passChev);
    this.passTargetRing.visible = false;
    this.scene.add(this.passTargetRing);

    // Live Cyan Magnetic Tether Beam connecting Magnet Ball hero <-> soccer ball!
    this.magnetBeamMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.85,
    });
    this.magnetBeamMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 1, 8), this.magnetBeamMat);
    this.magnetBeamMesh.visible = false;
    this.magnetBeamMesh.userData.noAo = true;
    this.scene.add(this.magnetBeamMesh);

    // Crisp 3D Tactical Mouse Weapon Reticle + Aim Sightline on Turf!
    this.mouseReticleGroup = new THREE.Group();
    this.mouseReticleGroup.userData.noAo = true;
    this.mouseReticleMat = new THREE.MeshBasicMaterial({
      color: 0x22d3ee,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
    });
    const retOuter = new THREE.Mesh(new THREE.RingGeometry(0.76, 0.96, 32), this.mouseReticleMat);
    retOuter.rotation.x = -Math.PI / 2;
    this.mouseReticleInner = new THREE.Mesh(new THREE.CircleGeometry(0.2, 16), this.mouseReticleMat);
    this.mouseReticleInner.rotation.x = -Math.PI / 2;
    this.mouseReticleGroup.add(retOuter, this.mouseReticleInner);
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2;
      const tick = new THREE.Mesh(new THREE.PlaneGeometry(0.52, 0.14), this.mouseReticleMat);
      tick.rotation.x = -Math.PI / 2;
      tick.rotation.z = -a;
      tick.position.set(Math.cos(a) * 1.18, 0.005, Math.sin(a) * 1.18);
      this.mouseReticleGroup.add(tick);
    }
    this.mouseReticleGroup.position.y = 0.085;
    this.mouseReticleGroup.visible = false;
    this.scene.add(this.mouseReticleGroup);

    this.mouseSightMat = new THREE.MeshBasicMaterial({
      color: 0x22d3ee,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
    });
    this.mouseSightMesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 0.16), this.mouseSightMat);
    this.mouseSightMesh.rotation.x = -Math.PI / 2;
    this.mouseSightMesh.position.y = 0.08;
    this.mouseSightMesh.visible = false;
    this.mouseSightMesh.userData.noAo = true;
    this.scene.add(this.mouseSightMesh);

    this.buildParkStadium('meadow', 3);
    this.applyQuality(preset);
    this.quality.onChange((p) => this.applyQuality(p));

    window.addEventListener('resize', () => {
      this.syncViewportSize();
    });
  }

  private rebuildComposer(w: number, h: number, msaa: number): void {
    const useMsaa = this.renderer.capabilities.isWebGL2 ? msaa : 0;
    if (this.composer && useMsaa === this.currentMsaa) return;
    if (this.composer) {
      this.composer.renderTarget1.dispose();
      this.composer.renderTarget2.dispose();
    }
    this.currentMsaa = useMsaa;
    const dpr = this.renderer.getPixelRatio();
    const rt = new THREE.WebGLRenderTarget(
      Math.max(2, Math.floor(w * dpr)),
      Math.max(2, Math.floor(h * dpr)),
      {
        type: THREE.HalfFloatType,
        samples: useMsaa,
      },
    );
    this.composer = new EffectComposer(this.renderer, rt);
    this.composer.addPass(this.renderPass);
    this.composer.addPass(this.gtaoPass);
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(this.outputPass);
    this.composer.addPass(this.tiltShiftHPass);
    this.composer.addPass(this.gradePass);
    this.composer.addPass(this.fxaaPass);
  }

  private syncViewportSize(): void {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    const preset = this.quality.preset;
    const dpr = Math.min(window.devicePixelRatio || 1, preset.dpr);

    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h);
    this.composer.setPixelRatio(dpr);
    this.composer.setSize(w, h);

    const bufW = Math.max(2, Math.floor(w * dpr));
    const bufH = Math.max(2, Math.floor(h * dpr));

    // Half-res GTAO on High & Medium keeps contact AO deep and grounding at low fill cost
    if (preset.gtao) {
      this.gtaoPass.setSize(Math.max(2, bufW >> 1), Math.max(2, bufH >> 1));
    }
    // Half-res bloom on Medium, full-res on High
    if (preset.bloom) {
      const bw = preset.level === 'medium' ? Math.max(2, bufW >> 1) : bufW;
      const bh = preset.level === 'medium' ? Math.max(2, bufH >> 1) : bufH;
      this.bloomPass.setSize(bw, bh);
    }

    const blurVal =
      preset.tiltShift && this.tiltShiftUserEnabled
        ? preset.level === 'high'
          ? 0.95
          : 0.72
        : 0.0;
    this.tiltShiftHPass.enabled = blurVal > 0;
    this.tiltShiftHPass.uniforms.uResolution.value.set(bufW, bufH);
    this.tiltShiftHPass.uniforms.uBlur.value = blurVal;
    this.gradePass.uniforms.uResolution.value.set(bufW, bufH);
    this.gradePass.uniforms.uBlur.value = blurVal;

    this.fxaaPass.enabled = this.currentMsaa === 0;
    this.fxaaPass.material.uniforms['resolution'].value.set(1 / bufW, 1 / bufH);

    this.atmosphere.setQuality(preset.motes, dpr);
  }

  private applyQuality(preset: QualityPreset): void {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, preset.dpr);
    this.renderer.setPixelRatio(dpr);
    this.rebuildComposer(w, h, preset.msaa);

    this.gtaoPass.enabled = preset.gtao;
    if (preset.gtao) {
      this.gtaoPass.blendIntensity = preset.level === 'high' ? 1.0 : 0.90;
      if (this.currentGtaoSamples !== preset.gtaoSamples) {
        this.currentGtaoSamples = preset.gtaoSamples;
        this.gtaoPass.updateGtaoMaterial({
          radius: 1.65,
          distanceExponent: 1.5,
          thickness: 1.45,
          distanceFallOff: 0.92,
          scale: 1.55,
          samples: preset.gtaoSamples,
        });
        this.gtaoPass.updatePdMaterial({
          lumaPhi: 8,
          depthPhi: 2,
          normalPhi: 3,
          radius: preset.level === 'high' ? 4.0 : 3.5,
          radiusExponent: 1.2,
          rings: 1,
          samples: preset.gtaoPdSamples,
        });
      }
    }

    this.comicVfx.setQualityLevel(preset.level);
    this.floodLightL.visible = preset.floodLights;
    this.floodLightR.visible = preset.floodLights;
    this.bloomPass.enabled = preset.bloom && this.bloomUserStrength > 0.001;

    if (this.keyLight.shadow.mapSize.x !== preset.shadowMap) {
      this.keyLight.shadow.mapSize.set(preset.shadowMap, preset.shadowMap);
      if (this.keyLight.shadow.map) {
        this.keyLight.shadow.map.dispose();
        this.keyLight.shadow.map = null;
      }
      this.keyLight.shadow.needsUpdate = true;
    }

    this.syncViewportSize();

    // Rebuild stadium materials when toggling MeshPhysicalMaterial (clearcoat/sheen)
    if (this.currentPhysical !== preset.physical) {
      this.currentPhysical = preset.physical;
      this.buildParkStadium(this.currentBiome, this.currentTeamSize);
    }
  }

  public cycleQuality(): QualityMode {
    return this.quality.cycle();
  }

  public setQualityMode(mode: QualityMode): void {
    this.quality.setMode(mode);
  }

  public getQualityLabel(): string {
    return this.quality.label();
  }

  public setTiltShiftEnabled(on: boolean): void {
    this.tiltShiftUserEnabled = on;
    this.syncViewportSize();
  }

  public setAtmosphereEnabled(on: boolean): void {
    this.atmosphere.setEnabled(on);
  }

  private disposeTree(root: THREE.Object3D): void {
    const disposedGeo = new Set<THREE.BufferGeometry>();
    const disposedMat = new Set<THREE.Material>();
    const disposedTex = new Set<THREE.Texture>();

    const disposeMat = (m: THREE.Material) => {
      if (disposedMat.has(m) || m.userData?.keep || m.userData?.shared) return;
      disposedMat.add(m);
      const anyMat = m as unknown as Record<string, unknown>;
      for (const k of [
        'map',
        'normalMap',
        'roughnessMap',
        'metalnessMap',
        'aoMap',
        'emissiveMap',
        'bumpMap',
        'alphaMap',
        'clearcoatNormalMap',
      ]) {
        const tex = anyMat[k] as THREE.Texture | undefined;
        if (tex && tex.isTexture && !tex.userData?.keep && !tex.userData?.shared && !disposedTex.has(tex)) {
          disposedTex.add(tex);
          tex.dispose();
        }
      }
      m.dispose();
    };

    root.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (
        mesh.geometry &&
        !mesh.geometry.userData?.keep &&
        !mesh.geometry.userData?.shared &&
        !disposedGeo.has(mesh.geometry)
      ) {
        disposedGeo.add(mesh.geometry);
        mesh.geometry.dispose();
      }
      const mat = mesh.material as THREE.Material | THREE.Material[] | undefined;
      if (Array.isArray(mat)) mat.forEach(disposeMat);
      else if (mat) disposeMat(mat);
    });
  }

  private updateBiomeEnvironment(biome: BiomeId): void {
    if (this.envBiome === biome && this.envMap) return;
    this.envBiome = biome;
    if (this.envMap) {
      this.envMap.dispose();
      this.envMap = null;
    }
    const targetBiome = biome;
    const envTex = makeProceduralEnvMap(this.renderer, biome, (hdrTex) => {
      if (this.envBiome !== targetBiome) {
        hdrTex.dispose();
        return;
      }
      if (this.envMap) this.envMap.dispose();
      this.envMap = hdrTex;
      this.scene.environment = hdrTex;
    });
    this.envMap = envTex;
    this.scene.environment = envTex;
    this.scene.environmentIntensity = biome === 'peak' ? 0.78 : biome === 'canyon' ? 0.72 : 0.68;
  }

  private makePropPbrMat(
    color: number,
    opts?: {
      roughness?: number;
      metalness?: number;
      clearcoat?: number;
      clearcoatRoughness?: number;
      envMapIntensity?: number;
      emissive?: number;
      emissiveIntensity?: number;
    },
  ): THREE.MeshPhysicalMaterial {
    return new THREE.MeshPhysicalMaterial({
      color,
      normalMap: plasticNormal(),
      normalScale: new THREE.Vector2(0.28, 0.28),
      roughness: opts?.roughness ?? 0.28,
      metalness: opts?.metalness ?? 0.1,
      clearcoat: opts?.clearcoat ?? 0.72,
      clearcoatRoughness: opts?.clearcoatRoughness ?? 0.18,
      envMapIntensity: opts?.envMapIntensity ?? 1.35,
      emissive: opts?.emissive !== undefined ? new THREE.Color(opts.emissive) : new THREE.Color(0x000000),
      emissiveIntensity: opts?.emissiveIntensity ?? 0,
    });
  }

  public setBiome(biome: BiomeId): void {
    if (biome === this.currentBiome) return;
    this.currentBiome = biome;
    this.buildParkStadium(this.currentBiome, this.currentTeamSize);
  }

  public setTeamSize(teamSize: number): void {
    if (teamSize === this.currentTeamSize) return;
    this.currentTeamSize = teamSize;
    this.buildParkStadium(this.currentBiome, this.currentTeamSize);
  }

  private makeBlobShadowTexture(): THREE.CanvasTexture {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 128;
    const g = c.getContext('2d')!;
    const gr = g.createRadialGradient(64, 64, 8, 64, 64, 58);
    gr.addColorStop(0, 'rgba(15, 36, 12, 0.58)');
    gr.addColorStop(0.65, 'rgba(15, 36, 12, 0.25)');
    gr.addColorStop(1, 'rgba(15, 36, 12, 0)');
    g.fillStyle = gr;
    g.fillRect(0, 0, 128, 128);
    return new THREE.CanvasTexture(c);
  }

  private makeLavaTexture(): {
    albedo: THREE.CanvasTexture;
    emissive: THREE.CanvasTexture;
    normal: THREE.CanvasTexture;
  } {
    if (cachedLavaMaps) return cachedLavaMaps;
    const size = 256;
    const c1 = document.createElement('canvas'); c1.width = size; c1.height = size;
    const g1 = c1.getContext('2d')!; g1.fillStyle = '#3c3631'; g1.fillRect(0, 0, size, size);
    const c2 = document.createElement('canvas'); c2.width = size; c2.height = size;
    const g2 = c2.getContext('2d')!; g2.fillStyle = '#000000'; g2.fillRect(0, 0, size, size);
    const cH = document.createElement('canvas'); cH.width = size; cH.height = size;
    const gH = cH.getContext('2d')!; gH.fillStyle = '#d8d8d8'; gH.fillRect(0, 0, size, size);

    // Deterministic basalt surface grain
    let seed = 4219;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };
    for (let i = 0; i < 160; i++) {
      const rx = rand() * size;
      const ry = rand() * size;
      const rad = 4 + rand() * 14;
      const shade = Math.round(46 + rand() * 34);
      g1.fillStyle = `rgb(${shade + 6},${shade + 2},${shade})`;
      g1.beginPath(); g1.arc(rx, ry, rad, 0, Math.PI * 2); g1.fill();
      const hv = Math.round(170 + rand() * 75);
      gH.fillStyle = `rgb(${hv},${hv},${hv})`;
      gH.beginPath(); gH.arc(rx, ry, rad, 0, Math.PI * 2); gH.fill();
    }
    for (let i = 0; i < 16; i++) {
      let x = rand() * size, y = rand() * size;
      g1.strokeStyle = '#1d1612'; g1.lineWidth = 7;
      g2.strokeStyle = '#ff6a14'; g2.lineWidth = 4.5;
      gH.strokeStyle = '#202020'; gH.lineWidth = 7;
      g1.beginPath(); g2.beginPath(); gH.beginPath();
      g1.moveTo(x, y); g2.moveTo(x, y); gH.moveTo(x, y);
      for (let s = 0; s < 5; s++) {
        x += (rand() - 0.5) * 68; y += (rand() - 0.5) * 68;
        g1.lineTo(x, y); g2.lineTo(x, y); gH.lineTo(x, y);
      }
      g1.stroke(); g2.stroke(); gH.stroke();
    }

    // Sobel normal map from basalt/crack height canvas
    const hImg = gH.getImageData(0, 0, size, size).data;
    const cN = document.createElement('canvas'); cN.width = size; cN.height = size;
    const gN = cN.getContext('2d')!;
    const nImg = gN.createImageData(size, size);
    const at = (x: number, y: number) => hImg[((((y + size) % size) * size + ((x + size) % size)) * 4)] / 255;
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const dx = at(x + 1, y - 1) + 2 * at(x + 1, y) + at(x + 1, y + 1) - (at(x - 1, y - 1) + 2 * at(x - 1, y) + at(x - 1, y + 1));
        const dy = at(x - 1, y + 1) + 2 * at(x, y + 1) + at(x + 1, y + 1) - (at(x - 1, y - 1) + 2 * at(x, y - 1) + at(x + 1, y - 1));
        let nx = -dx * 2.2, ny = dy * 2.2, nz = 1;
        const l = Math.hypot(nx, ny, nz);
        nx /= l; ny /= l; nz /= l;
        const i = (y * size + x) * 4;
        nImg.data[i] = Math.round((nx * 0.5 + 0.5) * 255);
        nImg.data[i + 1] = Math.round((ny * 0.5 + 0.5) * 255);
        nImg.data[i + 2] = Math.round((nz * 0.5 + 0.5) * 255);
        nImg.data[i + 3] = 255;
      }
    }
    gN.putImageData(nImg, 0, 0);

    const albedo = new THREE.CanvasTexture(c1);
    albedo.colorSpace = THREE.SRGBColorSpace;
    albedo.userData.keep = true;
    const emissive = new THREE.CanvasTexture(c2);
    emissive.colorSpace = THREE.SRGBColorSpace;
    emissive.userData.keep = true;
    const normal = new THREE.CanvasTexture(cN);
    normal.colorSpace = THREE.NoColorSpace;
    normal.userData.keep = true;
    cachedLavaMaps = { albedo, emissive, normal };
    return cachedLavaMaps;
  }

  private updatePhysicalScoreboard(blueGoals: number, coralGoals: number): void {
    const key = `${blueGoals}-${coralGoals}`;
    if (key === this.lastBoardScore) return;
    this.lastBoardScore = key;

    const g = this.scoreboardCtx;
    g.fillStyle = '#314e87';
    g.fillRect(0, 0, 512, 256);
    g.strokeStyle = '#1b2234';
    g.lineWidth = 14;
    g.strokeRect(7, 7, 498, 242);

    // Header yellow plaque
    g.fillStyle = '#fde047';
    g.fillRect(76, 12, 360, 48);
    g.strokeStyle = '#1b2234';
    g.lineWidth = 6;
    g.strokeRect(76, 12, 360, 48);
    g.fillStyle = '#1b2234';
    g.font = 'bold 30px sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('SWARM LEAGUE', 256, 37);

    // Flip-card score boxes
    const drawFlip = (x: number, score: number, label: string, badgeCol: string) => {
      g.fillStyle = '#f8fafc';
      g.fillRect(x, 76, 168, 130);
      g.strokeStyle = '#1b2234';
      g.lineWidth = 7;
      g.strokeRect(x, 76, 168, 130);
      // Mechanical flip split crease
      g.beginPath(); g.moveTo(x, 141); g.lineTo(x + 168, 141); g.stroke();
      g.fillStyle = '#111827';
      g.font = 'bold 104px sans-serif';
      g.fillText(String(score), x + 84, 145);

      g.fillStyle = badgeCol;
      g.font = 'bold 26px sans-serif';
      g.fillText(label, x + 84, 228);
    };

    drawFlip(44, blueGoals, 'BLU', '#60a5fa');
    drawFlip(300, coralGoals, 'CRL', '#fca5a5');

    // Center dash
    g.fillStyle = '#fde047';
    g.fillRect(236, 134, 40, 14);

    this.scoreboardTex.needsUpdate = true;
  }

  private buildParkStadium(biome: BiomeId, teamSize: number): void {
    // Dispose GPU resources before rebuilding so biome / team-size / quality switches never leak
    this.disposeTree(this.stadiumGroup);
    while (this.stadiumGroup.children.length > 0) {
      this.stadiumGroup.remove(this.stadiumGroup.children[0]);
    }
    this.boostPads = [];
    this.buntingFlags = [];
    this.animatedClouds = null;
    this.animatedExtras = [];
    this.crowdGroup = null;

    const B = BIOMES[biome];
    const atmo = BIOME_ATMO[biome];
    const grade = BIOME_GRADES[biome];

    // Sync sky, far fog, sculpted 4-light PBR stadium rig, PMREM environment, hero Fresnel rim, atmosphere, and color grade
    this.scene.background = new THREE.Color(biome === 'meadow' ? 0x8cd0ff : B.skyTop);
    this.scene.fog = new THREE.Fog(atmo.fogColor, atmo.fogNear, atmo.fogFar);

    this.keyLight.position.set(28, 36, 22);
    this.keyLight.color.setHex(biome === 'meadow' ? 0xffeed0 : biome === 'peak' ? 0xebf5ff : 0xffc88a);
    this.keyLight.intensity = biome === 'peak' ? 1.85 : biome === 'canyon' ? 2.20 : 2.05;

    this.hemiLight.color.setHex(biome === 'meadow' ? 0x9cc8f0 : biome === 'peak' ? 0xa4d2f4 : 0xe8a472);
    this.hemiLight.groundColor.setHex(biome === 'meadow' ? 0x25441d : biome === 'peak' ? 0x2c5274 : 0x4a2c1b);
    this.hemiLight.intensity = biome === 'peak' ? 0.48 : biome === 'canyon' ? 0.42 : 0.45;

    const floodHex = biome === 'peak' ? 0xe4f5ff : biome === 'canyon' ? 0xffd699 : 0xfff1cc;
    this.floodLightL.color.setHex(floodHex);
    this.floodLightR.color.setHex(floodHex);
    this.floodLightL.intensity = 0.35;
    this.floodLightR.intensity = 0.35;

    this.bounceLight.color.setHex(biome === 'peak' ? 0x9cd4f5 : biome === 'canyon' ? 0xffa860 : 0xffd9a0);
    this.bounceLight.intensity = biome === 'peak' ? 0.22 : biome === 'canyon' ? 0.26 : 0.24;

    this.updateBiomeEnvironment(biome);
    setHeroBiomeRim(biome);
    this.atmosphere.setBiome(biome);
    this.comicVfx.setBiome(biome);

    this.gradePass.uniforms.uLift.value.set(...grade.lift);
    this.gradePass.uniforms.uGain.value.set(...grade.gain);
    this.gradePass.uniforms.uSaturation.value = grade.saturation;
    this.gradePass.uniforms.uVignette.value = grade.vignette;

    // Build full Toybox Diorama Stadium (padded bumpers, corner lights, curved toy-tube goals,
    // striped canopies, tiered stands, floodlight towers, clubhouse, LED scoreboard, lush flora, sky & clouds)
    const built = buildToyboxStadium({
      biome,
      teamSize,
      usePhysical: this.currentPhysical,
      scoreboardTex: this.scoreboardTex,
    });
    this.stadiumGroup.add(built.group);
    this.crowdGroup = built.crowdGroup;
    this.buntingFlags = built.buntingFlags;
    this.animatedClouds = built.animatedClouds;
    this.animatedExtras = built.animatedExtras;
  }

  /**
   * Triggers one of the 2 pooled non-shadow dynamic impact PointLights so explosions,
   * beams, barrel booms, meteors, super shots, and KOs genuinely illuminate the PBR arena!
   */
  public triggerImpactLight(
    x: number,
    y: number,
    z: number,
    colorHex: number,
    peakIntensity: number,
    duration: number,
    isBeam = false,
  ): void {
    if (this.impactLights.length === 0) return;
    let slot = this.impactLights.find((s) => s.duration <= 0 || s.age >= s.duration);
    if (!slot) {
      // If called for continuous beam illumination, don't overwrite a hotter explosion flash
      if (isBeam) {
        slot = this.impactLights.find((s) => s.isBeam);
        if (!slot) return;
      } else {
        slot = this.impactLights[0];
        let lowestScore = Infinity;
        for (const s of this.impactLights) {
          const rem = Math.max(0, 1 - s.age / Math.max(0.01, s.duration)) * s.peakIntensity;
          if (rem < lowestScore) {
            lowestScore = rem;
            slot = s;
          }
        }
      }
    }
    slot.light.position.set(x, y, z);
    slot.light.color.setHex(colorHex);
    slot.light.intensity = peakIntensity;
    slot.age = 0;
    slot.duration = Math.max(0.06, duration);
    slot.peakIntensity = peakIntensity;
    slot.isBeam = isBeam;
  }

  // =========================================================
  // VOLUMETRIC 3D SHIELD BARRIER, SHOCKWAVES & VELOCITY SPARKS
  // =========================================================
  private makeThickLightningBolt(radius: number, colorHex: number): THREE.Mesh {
    const pts: THREE.Vector3[] = [];
    const segs = 6;
    const baseAng = Math.random() * Math.PI * 2;
    const elev = (Math.random() - 0.1) * Math.PI * 0.45;
    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      const r = t * radius;
      const jitter = i === 0 || i === segs ? 0 : 0.28;
      pts.push(
        new THREE.Vector3(
          Math.cos(baseAng) * Math.cos(elev) * r + (Math.random() - 0.5) * jitter,
          Math.max(0.18, Math.sin(elev) * r + 0.68 + (Math.random() - 0.5) * jitter),
          Math.sin(baseAng) * Math.cos(elev) * r + (Math.random() - 0.5) * jitter,
        ),
      );
    }
    const curve = new THREE.CatmullRomCurve3(pts, false, 'catmullrom', 0.12);
    const geo = new THREE.TubeGeometry(curve, 14, 0.052, 6, false);
    const mat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: colorHex,
      emissiveIntensity: 2.6,
      roughness: 0.16,
      transparent: true,
      opacity: 1,
      depthWrite: false,
    });
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = false;
    m.userData.noAo = true;
    return m;
  }

  /**
   * Translucent hexagonal-grid Fresnel glowing energy barrier sphere + counter-rotating
   * beveled 3D energy orbital arcs (zero flat basic wireframe rings!).
   */
  private buildShieldDome(): THREE.Group {
    const geos = getSharedVfxGeos();
    const g = new THREE.Group();

    const hexMat = createHexShieldShader();
    const sphere = new THREE.Mesh(geos.shieldSphereGeo, hexMat);
    sphere.position.y = 1.25;
    sphere.castShadow = false;
    sphere.userData.noAo = true;
    g.add(sphere);

    const arcMatA = new THREE.MeshStandardMaterial({
      color: 0xe0f7ff,
      emissive: 0x38bdf8,
      emissiveIntensity: 2.2,
      roughness: 0.18,
      metalness: 0.25,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
    });
    const arcA = new THREE.Mesh(geos.shieldArcGeo, arcMatA);
    arcA.position.y = 1.25;
    arcA.rotation.x = Math.PI * 0.42;
    arcA.castShadow = false;
    arcA.userData.noAo = true;

    const arcMatB = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0x7dd3fc,
      emissiveIntensity: 2.0,
      roughness: 0.18,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
    });
    const arcB = new THREE.Mesh(geos.shieldArcGeo, arcMatB);
    arcB.position.y = 1.25;
    arcB.rotation.set(Math.PI * 0.65, 0.4, 0.75);
    arcB.scale.setScalar(0.96);
    arcB.castShadow = false;
    arcB.userData.noAo = true;

    g.add(arcA, arcB);
    g.userData.noAo = true;
    g.userData.update = (time: number) => {
      hexMat.uniforms.uTime.value = time;
      arcA.rotation.z = time * 3.4;
      arcB.rotation.y = -time * 2.8;
      arcB.rotation.x = Math.PI * 0.65 + Math.sin(time * 2.4) * 0.18;
    };
    g.visible = false;
    return g;
  }

  public spawnShockwaveVFX(x: number, z: number, colorHex: number, maxRadius = 4.2): void {
    const geos = getSharedVfxGeos();
    const group = new THREE.Group();
    group.position.set(x, 0.06, z);
    group.userData.noAo = true;

    const accent = new THREE.Color(colorHex);
    const hotCore = accent.clone().lerp(new THREE.Color(0xffffff), 0.58);

    // 1. Smooth 3D beveled energy torus shockwave
    const torusMat = new THREE.MeshStandardMaterial({
      color: hotCore,
      emissive: accent,
      emissiveIntensity: 2.55,
      roughness: 0.18,
      metalness: 0.25,
      transparent: true,
      opacity: 0.96,
      depthWrite: false,
    });
    const torusMesh = new THREE.Mesh(geos.shockTorusGeo, torusMat);
    torusMesh.rotation.x = Math.PI / 2;
    torusMesh.position.y = 0.12;
    torusMesh.castShadow = false;
    torusMesh.userData.noAo = true;

    // 2. Translucent Fresnel blast hemisphere shell
    const domeMat = createFresnelBlastMaterial({
      coreColor: hotCore.getHex(),
      rimColor: colorHex,
      opacity: 0.78,
      fresnelPow: 2.25,
      intensity: 2.15,
      rippleFreq: 12.0,
      bottomFade: true,
    });
    const domeMesh = new THREE.Mesh(geos.shockDomeGeo, domeMat);
    domeMesh.castShadow = false;
    domeMesh.userData.noAo = true;

    // 3. Soft radial blast dust wave hugging pitch
    const waveMat = new THREE.MeshBasicMaterial({
      map: getBlastWaveTexture(),
      color: hotCore,
      transparent: true,
      opacity: 0.62,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const waveMesh = new THREE.Mesh(geos.shockWavePlaneGeo, waveMat);
    waveMesh.rotation.x = -Math.PI / 2;
    waveMesh.position.y = 0.03;
    waveMesh.castShadow = false;
    waveMesh.userData.noAo = true;

    group.add(waveMesh, torusMesh, domeMesh);

    const bolts: THREE.Mesh[] = [];
    const boltCount = this.quality.preset.level === 'low' ? 2 : 4;
    for (let i = 0; i < boltCount; i++) {
      const bolt = this.makeThickLightningBolt(1.06, i % 2 === 0 ? colorHex : hotCore.getHex());
      group.add(bolt);
      bolts.push(bolt);
    }

    this.scene.add(group);
    this.shockwaves.push({
      group,
      torusMesh,
      torusMat,
      domeMesh,
      domeMat,
      waveMesh,
      waveMat,
      bolts,
      age: 0,
      maxLife: 0.42,
      maxRadius,
    });
  }

  public setBloomStrength(v: number): void {
    this.bloomUserStrength = v;
    this.bloomPass.strength = v;
    this.bloomPass.enabled = this.quality.preset.bloom && v > 0.001;
  }

  public setCameraFov(fov: number): void {
    this.camera.fov = fov;
    this.camera.updateProjectionMatrix();
  }

  public spawnSparks(x: number, z: number, colorHex: number, count = 10, speed = 9): void {
    const budget = this.quality.preset.level === 'high' ? 1.0 : this.quality.preset.level === 'medium' ? 0.75 : 0.48;
    const adj = Math.max(3, Math.round(count * budget));
    for (let i = 0; i < adj; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = speed * (0.48 + Math.random() * 0.82);
      this.comicVfx.spawnSparkStreak(
        x + (Math.random() - 0.5) * 0.4,
        0.85 + Math.random() * 0.65,
        z + (Math.random() - 0.5) * 0.4,
        Math.cos(a) * sp,
        4.2 + Math.random() * 6.8,
        Math.sin(a) * sp,
        i % 3 === 0 ? 0xffffff : colorHex,
        colorHex,
        { maxLife: 0.36 + Math.random() * 0.24, thickness: 0.82, lengthMult: 1.0 },
      );
    }
  }

  /**
   * NO CRATES — renders each on-field pickup as an unmistakable HOVERING & GLEAMING
   * 3D miniature PBR toy floating above a crisp light halo on the grass!
   */
  private createHoveringItemMesh(type: PickupType): THREE.Group {
    const g = new THREE.Group();
    const glowHex =
      type === 'zap_blaster' ? 0x22d3ee
        : type === 'rocket_launcher' ? 0xfb7185
          : type === 'bonk_hammer' ? 0xf97316
            : type === 'power_glove' ? 0xef4444
              : type === 'turbo_sprint' ? 0x38bdf8
                : type === 'magnet_ball' ? 0x60a5fa
                  : 0xfde047;

    const item = new THREE.Group();
    item.name = 'hoverItem';
    item.position.y = 1.35;

    const glowAccent = new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      emissive: glowHex,
      emissiveIntensity: 1.9,
      roughness: 0.16,
      metalness: 0.2,
      clearcoat: 0.9,
      envMapIntensity: 1.4,
    });
    const chromeMat = this.makePropPbrMat(0xdbe6f2, {
      roughness: 0.18,
      metalness: 0.88,
      clearcoat: 0.6,
      envMapIntensity: 1.6,
    });
    const darkMetalMat = this.makePropPbrMat(0x273449, {
      roughness: 0.34,
      metalness: 0.62,
      clearcoat: 0.45,
      envMapIntensity: 1.35,
    });

    const addShadowMesh = (geo: THREE.BufferGeometry, mat: THREE.Material) => {
      const m = new THREE.Mesh(geo, mat);
      m.castShadow = true;
      m.receiveShadow = true;
      item.add(m);
      return m;
    };

    if (type === 'zap_blaster') {
      const body = addShadowMesh(
        new THREE.BoxGeometry(1.12, 0.42, 0.34),
        this.makePropPbrMat(0x0ea5e9, { roughness: 0.22, metalness: 0.22, clearcoat: 0.88 }),
      );
      body.position.set(0, 0.05, 0);
      const barrel = addShadowMesh(new THREE.CylinderGeometry(0.14, 0.16, 0.42, 12), chromeMat);
      barrel.rotation.z = Math.PI / 2;
      barrel.position.set(0.54, 0.08, 0);
      const grip = addShadowMesh(new THREE.BoxGeometry(0.28, 0.48, 0.24), darkMetalMat);
      grip.position.set(-0.32, -0.32, 0);
      grip.rotation.z = 0.2;
      const tip = new THREE.Mesh(new THREE.SphereGeometry(0.22, 14, 12), glowAccent);
      tip.position.set(0.76, 0.08, 0);
      item.add(tip);
    } else if (type === 'rocket_launcher') {
      const tube = addShadowMesh(new THREE.CylinderGeometry(0.26, 0.3, 1.65, 16), darkMetalMat);
      tube.rotation.z = Math.PI / 2;
      const muzzleRing = addShadowMesh(new THREE.TorusGeometry(0.29, 0.055, 8, 18), chromeMat);
      muzzleRing.rotation.y = Math.PI / 2;
      muzzleRing.position.x = 0.82;
      const stripe = addShadowMesh(
        new THREE.CylinderGeometry(0.31, 0.31, 0.34, 16),
        this.makePropPbrMat(0xf43f5e, { roughness: 0.24, metalness: 0.18, clearcoat: 0.85 }),
      );
      stripe.rotation.z = Math.PI / 2;
      stripe.position.x = 0.42;
      const nose = new THREE.Mesh(new THREE.ConeGeometry(0.27, 0.52, 12), glowAccent);
      nose.rotation.z = -Math.PI / 2;
      nose.position.x = 1.06;
      item.add(nose);
    } else if (type === 'bonk_hammer') {
      const handle = addShadowMesh(
        new THREE.CylinderGeometry(0.11, 0.12, 1.5, 12),
        this.makePropPbrMat(0xb45309, { roughness: 0.42, metalness: 0.06, clearcoat: 0.55 }),
      );
      handle.position.y = -0.2;
      const collar = addShadowMesh(new THREE.CylinderGeometry(0.16, 0.16, 0.18, 12), chromeMat);
      collar.position.y = 0.24;
      const head = addShadowMesh(
        new THREE.CylinderGeometry(0.48, 0.48, 1.18, 18),
        this.makePropPbrMat(0xef4444, { roughness: 0.22, metalness: 0.24, clearcoat: 0.88 }),
      );
      head.rotation.z = Math.PI / 2;
      head.position.y = 0.52;
      for (const sx of [-0.62, 0.62]) {
        const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 0.14, 18), glowAccent);
        cap.rotation.z = Math.PI / 2;
        cap.position.set(sx, 0.52, 0);
        item.add(cap);
      }
      item.rotation.z = -0.35;
    } else if (type === 'power_glove') {
      const fist = addShadowMesh(
        new THREE.SphereGeometry(0.62, 18, 14),
        this.makePropPbrMat(0xe11d48, { roughness: 0.28, metalness: 0.08, clearcoat: 0.78 }),
      );
      fist.scale.set(1.22, 0.96, 1.0);
      const thumb = addShadowMesh(
        new THREE.CapsuleGeometry(0.19, 0.28, 6, 10),
        this.makePropPbrMat(0xe11d48, { roughness: 0.28, metalness: 0.08, clearcoat: 0.78 }),
      );
      thumb.position.set(0.22, -0.28, 0.46);
      thumb.rotation.z = Math.PI / 3;
      const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.36, 0.32, 14), glowAccent);
      cuff.rotation.z = Math.PI / 2;
      cuff.position.x = -0.62;
      item.add(cuff);
    } else if (type === 'turbo_sprint') {
      // Hovering gleaming 3D Winged Turbo Cleat!
      const bootMat = this.makePropPbrMat(0x2563eb, { roughness: 0.22, metalness: 0.22, clearcoat: 0.9 });
      const boot = addShadowMesh(new THREE.CapsuleGeometry(0.32, 0.55, 8, 14), bootMat);
      boot.rotation.z = Math.PI / 2;
      boot.position.set(0.05, -0.1, 0);
      const ankle = addShadowMesh(new THREE.CylinderGeometry(0.24, 0.28, 0.45, 12), bootMat);
      ankle.position.set(-0.22, 0.22, 0);
      const sole = addShadowMesh(new THREE.BoxGeometry(0.92, 0.12, 0.5), chromeMat);
      sole.position.set(0.08, -0.38, 0);
      for (const sz of [-1, 1]) {
        const wing = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.72, 6), glowAccent);
        wing.rotation.z = Math.PI * 0.62;
        wing.position.set(-0.55, 0.16, sz * 0.28);
        item.add(wing);
      }
    } else if (type === 'magnet_ball') {
      const arc = addShadowMesh(
        new THREE.TorusGeometry(0.52, 0.17, 14, 24, Math.PI),
        this.makePropPbrMat(0xef4444, { roughness: 0.2, metalness: 0.42, clearcoat: 0.85 }),
      );
      arc.position.y = 0.1;
      for (const sx of [-0.52, 0.52]) {
        const collar = addShadowMesh(new THREE.BoxGeometry(0.35, 0.14, 0.35), chromeMat);
        collar.position.set(sx, 0.1, 0);
        const tip = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.34, 0.34), glowAccent);
        tip.position.set(sx, -0.14, 0);
        item.add(tip);
      }
    } else {
      const peelMat = this.makePropPbrMat(0xffe03d, { roughness: 0.24, metalness: 0.04, clearcoat: 0.84 });
      for (let i = 0; i < 4; i++) {
        const a = (i * Math.PI) / 2;
        const p = addShadowMesh(new THREE.ConeGeometry(0.24, 0.92, 10), peelMat);
        p.position.set(Math.cos(a) * 0.36, -0.05, Math.sin(a) * 0.36);
        p.rotation.set(Math.sin(a) * 1.0, 0, -Math.cos(a) * 1.0);
      }
      const core = new THREE.Mesh(new THREE.SphereGeometry(0.22, 12, 10), glowAccent);
      core.position.y = 0.35;
      item.add(core);
    }

    // Crisp gleaming hovering PBR item + sharp ground halo ring (noAo so ground halo never stamps black AO!)
    g.add(item);

    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.88, 1.18, 28),
      new THREE.MeshBasicMaterial({ color: glowHex, side: THREE.DoubleSide, transparent: true, opacity: 0.9 }),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.06;
    ring.userData.noAo = true;
    g.add(ring);

    this.scene.add(g);
    return g;
  }

  private createProjectileMesh(pr: ProjectileState): ProjectileVisual {
    const geos = getSharedVfxGeos();
    const g = new THREE.Group();
    const spinParts: THREE.Object3D[] = [];
    let flameGroup: THREE.Object3D | undefined;
    let shellMat: THREE.ShaderMaterial | undefined;
    let haloMat: THREE.ShaderMaterial | undefined;

    if (pr.kind === 'zap_bolt' || pr.kind === 'plasma_super') {
      const isSuper = pr.kind === 'plasma_super';
      const coreHex = isSuper ? 0x06b6d4 : 0x22d3ee;

      // Sculpted incandescent plasma core capsule
      const bolt = new THREE.Mesh(
        isSuper ? geos.plasmaCoreGeo : geos.zapCoreGeo,
        new THREE.MeshStandardMaterial({
          color: 0xffffff,
          emissive: coreHex,
          emissiveIntensity: isSuper ? 3.5 : 3.1,
          roughness: 0.14,
        }),
      );
      bolt.rotation.z = Math.PI / 2;
      bolt.castShadow = false;
      bolt.userData.noAo = true;

      // Outer translucent Fresnel ion shell
      shellMat = createFresnelBlastMaterial({
        coreColor: 0xe0f9ff,
        rimColor: coreHex,
        opacity: 0.85,
        fresnelPow: 1.9,
        intensity: 2.35,
        rippleFreq: 16.0,
        bottomFade: false,
      });
      const shell = new THREE.Mesh(isSuper ? geos.plasmaShellGeo : geos.zapShellGeo, shellMat);
      shell.rotation.z = Math.PI / 2;
      shell.castShadow = false;
      shell.userData.noAo = true;

      // 2 spinning trailing energy ion rings
      const ringMat = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        emissive: coreHex,
        emissiveIntensity: 2.5,
        roughness: 0.16,
        transparent: true,
        opacity: 0.9,
        depthWrite: false,
      });
      for (let i = 0; i < 2; i++) {
        const ring = new THREE.Mesh(geos.zapRingGeo, ringMat);
        ring.rotation.y = Math.PI / 2;
        ring.rotation.x = i === 0 ? 0.32 : -0.32;
        ring.position.x = (isSuper ? -0.45 : -0.22) - i * (isSuper ? 0.55 : 0.34);
        ring.scale.setScalar((isSuper ? 1.25 : 0.95) * (1 - i * 0.18));
        ring.castShadow = false;
        ring.userData.noAo = true;
        g.add(ring);
        spinParts.push(ring);
      }

      g.add(bolt, shell);
      g.userData.noAo = true;
    } else if (pr.kind === 'boomerang') {
      // Sculpted chamfered titanium chakram + central glowing amethyst hub + beveled plasma cutting rim + Fresnel halo
      const titaniumMat = this.makePropPbrMat(0xcbd5e1, {
        roughness: 0.18,
        metalness: 0.88,
        clearcoat: 0.72,
        envMapIntensity: 1.65,
      });
      const frame = new THREE.Mesh(geos.boomerangFrameGeo, titaniumMat);
      frame.rotation.x = Math.PI / 2;
      frame.scale.set(1, 1, 0.42);
      frame.castShadow = true;

      // 3 aerodynamic radial spokes connecting frame to amethyst core hub
      for (let i = 0; i < 3; i++) {
        const strut = new THREE.Mesh(geos.boomerangStrutGeo, titaniumMat);
        strut.rotation.y = (i / 3) * Math.PI;
        strut.castShadow = true;
        g.add(strut);
      }

      const hub = new THREE.Mesh(
        geos.boomerangHubGeo,
        new THREE.MeshPhysicalMaterial({
          color: 0xf5d0fe,
          emissive: 0xd946ef,
          emissiveIntensity: 2.7,
          roughness: 0.12,
          metalness: 0.2,
          clearcoat: 1.0,
        }),
      );
      hub.scale.set(1, 0.62, 1);

      const collar = new THREE.Mesh(
        geos.boomerangCollarGeo,
        this.makePropPbrMat(0xfcd34d, { roughness: 0.18, metalness: 0.86, clearcoat: 0.75 }),
      );
      collar.rotation.x = Math.PI / 2;

      const plasmaRim = new THREE.Mesh(
        geos.boomerangRimGeo,
        new THREE.MeshStandardMaterial({
          color: 0xffffff,
          emissive: 0xe879f9,
          emissiveIntensity: 3.0,
          roughness: 0.14,
          transparent: true,
          opacity: 0.94,
          depthWrite: false,
        }),
      );
      plasmaRim.rotation.x = Math.PI / 2;
      plasmaRim.scale.set(1, 1, 0.28);
      plasmaRim.castShadow = false;
      plasmaRim.userData.noAo = true;

      haloMat = createRadialDiscGlowShader(0xd946ef, 0xfde047);
      haloMat.uniforms.uOpacity.value = 0.62;
      haloMat.uniforms.uSpinFreq.value = 3.0;
      const halo = new THREE.Mesh(geos.boomerangHaloGeo, haloMat);
      halo.rotation.x = -Math.PI / 2;
      halo.position.y = -0.02;
      halo.castShadow = false;
      halo.userData.noAo = true;

      g.add(frame, hub, collar, plasmaRim, halo);
    } else if (pr.kind === 'cryo_blast') {
      // Multi-faceted shimmering clearcoat sapphire ice spear cluster + frosty halo ring
      const crystalMat = new THREE.MeshPhysicalMaterial({
        color: 0xe0f7ff,
        emissive: 0x0ea5e9,
        emissiveIntensity: 1.65,
        roughness: 0.06,
        metalness: 0.12,
        clearcoat: 1.0,
        clearcoatRoughness: 0.05,
        reflectivity: 1.0,
        envMapIntensity: 1.85,
      });
      const mainSpear = new THREE.Mesh(geos.cryoSpearGeo, crystalMat);
      mainSpear.castShadow = true;
      g.add(mainSpear);

      // 3 angled crystal shards clustered around the collar
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI * 2;
        const shard = new THREE.Mesh(geos.cryoSideShardGeo, crystalMat);
        shard.position.set(-0.22, Math.sin(a) * 0.34, Math.cos(a) * 0.34);
        shard.rotation.set(a, Math.cos(a) * 0.24, Math.sin(a) * 0.24);
        shard.castShadow = false;
        g.add(shard);
      }

      const halo = new THREE.Mesh(
        geos.cryoRingGeo,
        new THREE.MeshStandardMaterial({
          color: 0xf0f9ff,
          emissive: 0x38bdf8,
          emissiveIntensity: 2.35,
          roughness: 0.15,
          transparent: true,
          opacity: 0.88,
          depthWrite: false,
        }),
      );
      halo.rotation.y = Math.PI / 2;
      halo.position.x = -0.15;
      halo.castShadow = false;
      halo.userData.noAo = true;
      g.add(halo);
      spinParts.push(halo);
    } else {
      // Sculpted PBR Bazooka Rocket: brushed-steel fuselage, red metallic ogive nose cone,
      // 4 angled stabilizer fins, dark thruster bell, and flickering layered 3D flame cones!
      const steelMat = this.makePropPbrMat(0xcbd5e1, {
        roughness: 0.24,
        metalness: 0.84,
        clearcoat: 0.55,
        envMapIntensity: 1.6,
      });
      const noseMat = this.makePropPbrMat(0xe11d48, {
        roughness: 0.2,
        metalness: 0.38,
        clearcoat: 0.92,
        envMapIntensity: 1.5,
      });
      const bandMat = this.makePropPbrMat(0xfacc15, {
        roughness: 0.24,
        metalness: 0.28,
        clearcoat: 0.82,
      });
      const nozzleMat = this.makePropPbrMat(0x334155, {
        roughness: 0.32,
        metalness: 0.82,
      });

      const body = new THREE.Mesh(geos.rocketBodyGeo, steelMat);
      body.rotation.z = Math.PI / 2;
      body.castShadow = true;

      const band = new THREE.Mesh(geos.rocketBandGeo, bandMat);
      band.rotation.z = Math.PI / 2;
      band.position.x = 0.2;

      const nose = new THREE.Mesh(geos.rocketNoseGeo, noseMat);
      nose.position.x = 0.52;
      nose.castShadow = true;

      const nozzle = new THREE.Mesh(geos.rocketNozzleGeo, nozzleMat);
      nozzle.rotation.z = Math.PI / 2;
      nozzle.position.x = -0.62;

      // 4 angled steel stabilizer fins
      for (let i = 0; i < 4; i++) {
        const finPivot = new THREE.Group();
        finPivot.rotation.x = (i * Math.PI) / 2 + Math.PI / 4;
        const fin = new THREE.Mesh(geos.rocketFinGeo, noseMat);
        fin.position.set(-0.42, 0.28, 0);
        fin.rotation.z = 0.24;
        fin.castShadow = true;
        finPivot.add(fin);
        g.add(finPivot);
      }

      // Flickering layered 3D thruster flame cone
      const flames = new THREE.Group();
      flames.position.x = -0.74;
      flames.userData.noAo = true;
      const innerFlame = new THREE.Mesh(
        geos.rocketFlameInnerGeo,
        new THREE.MeshStandardMaterial({
          color: 0xffffff,
          emissive: 0xfff3b0,
          emissiveIntensity: 3.4,
          roughness: 0.12,
          transparent: true,
          opacity: 0.96,
          depthWrite: false,
        }),
      );
      innerFlame.rotation.z = Math.PI / 2;
      innerFlame.position.x = -0.34;
      innerFlame.castShadow = false;
      innerFlame.userData.noAo = true;

      shellMat = createFresnelBlastMaterial({
        coreColor: 0xffb703,
        rimColor: 0xff4d00,
        opacity: 0.88,
        fresnelPow: 1.4,
        intensity: 2.55,
        rippleFreq: 18.0,
        bottomFade: false,
      });
      const outerFlame = new THREE.Mesh(geos.rocketFlameOuterGeo, shellMat);
      outerFlame.rotation.z = Math.PI / 2;
      outerFlame.position.x = -0.52;
      outerFlame.castShadow = false;
      outerFlame.userData.noAo = true;

      flames.add(outerFlame, innerFlame);
      flameGroup = flames;
      g.add(body, band, nose, nozzle, flames);
    }

    this.scene.add(g);
    return {
      group: g,
      kind: pr.kind,
      spinParts,
      flameGroup,
      shellMat,
      haloMat,
      trailAccum: 0,
    };
  }

  private createMeteorMesh(m: MeteorState): MeteorVisual {
    const geos = getSharedVfxGeos();
    const lavaTex = this.makeLavaTexture();
    const g = new THREE.Group();
    g.position.set(m.x, 0, m.z);

    // 1. Sculpted multi-crater glowing volcanic asteroid with incandescent magma core cracks
    const rock = new THREE.Group();
    rock.name = 'rock';
    rock.position.y = m.y;

    const asteroidMesh = new THREE.Mesh(
      geos.meteorRockGeo,
      new THREE.MeshStandardMaterial({
        map: lavaTex.albedo,
        normalMap: lavaTex.normal,
        normalScale: new THREE.Vector2(1.5, 1.5),
        emissive: 0xff520c,
        emissiveMap: lavaTex.emissive,
        emissiveIntensity: 3.15,
        roughness: 0.72,
        metalness: 0.14,
      }),
    );
    asteroidMesh.castShadow = true;
    rock.add(asteroidMesh);

    // 2. Leading atmospheric re-entry Fresnel plasma bow shock shell + glowing fiery wake sheath
    const bowShockMat = createFresnelBlastMaterial({
      coreColor: 0xfff8d6,
      rimColor: 0xff5a12,
      opacity: 0.88,
      fresnelPow: 1.75,
      intensity: 2.75,
      rippleFreq: 16.0,
      bottomFade: false,
    });
    const bowShock = new THREE.Mesh(geos.meteorBowShockGeo, bowShockMat);
    bowShock.castShadow = false;
    bowShock.userData.noAo = true;

    const wakeMat = createFresnelBlastMaterial({
      coreColor: 0xffd166,
      rimColor: 0xff4500,
      opacity: 0.62,
      fresnelPow: 1.4,
      intensity: 2.15,
      rippleFreq: 12.0,
      bottomFade: false,
    });
    const wake = new THREE.Mesh(geos.meteorWakeGeo, wakeMat);
    wake.position.y = 3.25;
    wake.castShadow = false;
    wake.userData.noAo = true;

    rock.add(bowShock, wake);
    g.add(rock);

    // 3. Dramatic pulsing volumetric ground target danger cylinder + outer & shrinking lock-on torus rings!
    const dangerCylMat = createMeteorDangerCylShader();
    const dangerCyl = new THREE.Mesh(geos.meteorDangerCylGeo, dangerCylMat);
    dangerCyl.scale.set(m.radius, 1, m.radius);
    dangerCyl.position.y = 1.95;
    dangerCyl.castShadow = false;
    dangerCyl.userData.noAo = true;

    const outerRing = new THREE.Mesh(
      geos.meteorRingTorusGeo,
      new THREE.MeshStandardMaterial({
        color: 0xffe45e,
        emissive: 0xff4d1a,
        emissiveIntensity: 2.4,
        roughness: 0.2,
        transparent: true,
        opacity: 0.92,
        depthWrite: false,
      }),
    );
    outerRing.rotation.x = Math.PI / 2;
    outerRing.position.y = 0.09;
    outerRing.scale.set(m.radius, m.radius, 0.7);
    outerRing.castShadow = false;
    outerRing.userData.noAo = true;

    const shrinkRing = new THREE.Mesh(
      geos.meteorRingTorusGeo,
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        emissive: 0xffb703,
        emissiveIntensity: 2.7,
        roughness: 0.16,
        transparent: true,
        opacity: 0.9,
        depthWrite: false,
      }),
    );
    shrinkRing.rotation.x = Math.PI / 2;
    shrinkRing.position.y = 0.12;
    shrinkRing.scale.set(m.radius, m.radius, 0.7);
    shrinkRing.castShadow = false;
    shrinkRing.userData.noAo = true;

    g.add(dangerCyl, outerRing, shrinkRing);
    this.scene.add(g);

    return {
      group: g,
      rock,
      asteroidMesh,
      bowShockMat,
      wakeMat,
      dangerCylMat,
      shrinkRing,
      outerRing,
      radius: m.radius,
      trailAccum: 0,
    };
  }

  /**
   * Show-Stopping Multi-Layered Volumetric 3D Plasma Cannon Beam:
   *  1) White-hot pulsing inner core cylinder
   *  2) Custom-shader swirling plasma mantle cylinder (Fresnel soft edges + scrolling energy noise)
   *  3) Twin spiraling 3D plasma helix ribbons rotating at high speed
   *  4) 5 traveling beveled energy torus rings racing muzzle -> tip
   *  5) Muzzle charge sphere + counter-rotating layered concentric emitter rings
   *  6) Blazing tip impact flare + Fresnel splash dome + live dynamic PointLight & spark fountain!
   */
  private createBeamMesh(bm: BeamState): BeamVisual {
    const geos = getSharedVfxGeos();
    const g = new THREE.Group();
    g.userData.noAo = true;
    const colHex = parseInt(bm.color.replace('#', ''), 16);
    const len = Math.max(2, bm.length);
    const w = Math.max(0.6, bm.width);

    // 1. White-hot pulsing inner core cylinder (oriented +Y -> +X via rotation.z = -PI/2)
    const coreMesh = new THREE.Mesh(
      geos.beamCoreCyl,
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        emissive: 0xffffff,
        emissiveIntensity: 3.4,
        roughness: 0.1,
        transparent: true,
        opacity: 0.98,
        depthWrite: false,
      }),
    );
    coreMesh.rotation.z = -Math.PI / 2;
    coreMesh.scale.set(w, len, w);
    coreMesh.position.set(len * 0.5, 1.15, 0);
    coreMesh.castShadow = false;
    coreMesh.userData.noAo = true;

    // 2. Custom-shader swirling volumetric energy plasma mantle
    const mantleMat = createBeamMantleShader(colHex, len);
    const mantleMesh = new THREE.Mesh(geos.beamMantleCyl, mantleMat);
    mantleMesh.rotation.z = -Math.PI / 2;
    mantleMesh.scale.set(w, len, w);
    mantleMesh.position.set(len * 0.5, 1.15, 0);
    mantleMesh.castShadow = false;
    mantleMesh.userData.noAo = true;

    // 3. Twin counter-wound spiraling 3D plasma helix ribbons along beam length
    const helixGroup = new THREE.Group();
    helixGroup.position.set(0, 1.15, 0);
    helixGroup.userData.noAo = true;
    const helixSegs = Math.min(44, Math.max(20, Math.round(len * 1.4)));
    for (let h = 0; h < 2; h++) {
      const pts: THREE.Vector3[] = [];
      const phaseOff = h * Math.PI;
      for (let i = 0; i <= helixSegs; i++) {
        const t = i / helixSegs;
        const x = 0.6 + t * (len - 0.8);
        const a = t * Math.PI * 10 + phaseOff;
        const rad = w * (0.56 + Math.sin(t * Math.PI) * 0.14);
        pts.push(new THREE.Vector3(x, Math.sin(a) * rad, Math.cos(a) * rad));
      }
      const curve = new THREE.CatmullRomCurve3(pts);
      const helixMat = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        emissive: h === 0 ? colHex : 0xe0f9ff,
        emissiveIntensity: 3.0,
        roughness: 0.14,
        transparent: true,
        opacity: 0.9,
        depthWrite: false,
      });
      const strand = new THREE.Mesh(new THREE.TubeGeometry(curve, helixSegs * 2, 0.085, 6, false), helixMat);
      strand.castShadow = false;
      strand.userData.noAo = true;
      helixGroup.add(strand);
    }

    // 4. 5 traveling beveled energy torus rings racing muzzle -> tip
    const rings: THREE.Mesh[] = [];
    const ringMat = new THREE.MeshStandardMaterial({
      color: 0xe0f9ff,
      emissive: colHex,
      emissiveIntensity: 2.75,
      roughness: 0.16,
      transparent: true,
      opacity: 0.88,
      depthWrite: false,
    });
    for (let i = 0; i < 5; i++) {
      const r = new THREE.Mesh(geos.beamRingTorus, ringMat);
      r.rotation.y = Math.PI / 2;
      r.position.set(0.8 + (i / 5) * len, 1.15, 0);
      r.scale.setScalar(w);
      r.castShadow = false;
      r.userData.noAo = true;
      g.add(r);
      rings.push(r);
    }

    // 5. Muzzle charge sphere + counter-rotating layered concentric emitter rings
    const muzzleCore = new THREE.Mesh(
      geos.beamMuzzleSphere,
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        emissive: colHex,
        emissiveIntensity: 3.6,
        roughness: 0.12,
        transparent: true,
        opacity: 0.96,
        depthWrite: false,
      }),
    );
    muzzleCore.position.set(0.45, 1.15, 0);
    muzzleCore.scale.setScalar(w * 0.95);
    muzzleCore.castShadow = false;
    muzzleCore.userData.noAo = true;

    const muzzleRingMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: colHex,
      emissiveIntensity: 2.8,
      roughness: 0.18,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
    });
    const muzzleRingA = new THREE.Mesh(geos.beamMuzzleRing, muzzleRingMat);
    muzzleRingA.rotation.y = Math.PI / 2;
    muzzleRingA.position.set(0.55, 1.15, 0);
    muzzleRingA.scale.setScalar(w * 0.9);
    muzzleRingA.castShadow = false;
    muzzleRingA.userData.noAo = true;

    const muzzleRingB = new THREE.Mesh(geos.beamMuzzleRing, muzzleRingMat);
    muzzleRingB.rotation.set(0.35, Math.PI / 2, 0);
    muzzleRingB.position.set(0.95, 1.15, 0);
    muzzleRingB.scale.setScalar(w * 0.65);
    muzzleRingB.castShadow = false;
    muzzleRingB.userData.noAo = true;

    // 6. Tip impact flare core + Fresnel splash shell
    const tipDomeMat = createFresnelBlastMaterial({
      coreColor: 0xffffff,
      rimColor: colHex,
      opacity: 0.92,
      fresnelPow: 1.85,
      intensity: 2.8,
      rippleFreq: 16.0,
      bottomFade: false,
    });
    const tipFlare = new THREE.Mesh(geos.beamTipSphere, tipDomeMat);
    tipFlare.position.set(len, 1.15, 0);
    tipFlare.scale.setScalar(w * 1.1);
    tipFlare.castShadow = false;
    tipFlare.userData.noAo = true;

    g.add(coreMesh, mantleMesh, helixGroup, muzzleCore, muzzleRingA, muzzleRingB, tipFlare);
    g.position.set(bm.x, 0, bm.z);
    g.rotation.y = -bm.angle;
    this.scene.add(g);

    return {
      group: g,
      coreMesh,
      mantleMesh,
      mantleMat,
      helixGroup,
      rings,
      muzzleCore,
      muzzleRingA,
      muzzleRingB,
      tipFlare,
      tipDomeMat,
      length: len,
      width: w,
      colorHex: colHex,
      sparkAccum: 0,
    };
  }

  private createBarrelVisual(bar: DestructibleState): BarrelVisual {
    const geos = getSharedVfxGeos();
    const group = new THREE.Group();
    group.position.set(bar.x, 0, bar.z);

    // Sculpted bulged banded wooden/armored-crimson hazard keg + steel hoops + glowing plasma core waist band!
    const body = new THREE.Group();
    const bodyMat = this.makePropPbrMat(0xb91c1c, {
      roughness: 0.34,
      metalness: 0.24,
      clearcoat: 0.62,
      clearcoatRoughness: 0.24,
      envMapIntensity: 1.25,
    });
    const keg = new THREE.Mesh(geos.barrelKegGeo, bodyMat);
    keg.castShadow = true;
    keg.receiveShadow = true;
    body.add(keg);

    // Heavy brushed-steel structural barrel hoops & top/bottom chimes
    const steelMat = this.makePropPbrMat(0x64748b, {
      roughness: 0.26,
      metalness: 0.86,
      clearcoat: 0.45,
      envMapIntensity: 1.5,
    });
    for (const [ry, rSc] of [
      [0.10, 0.90],
      [0.52, 0.98],
      [1.40, 0.98],
      [1.86, 0.90],
    ]) {
      const hoop = new THREE.Mesh(geos.barrelHoopGeo, steelMat);
      hoop.rotation.x = Math.PI / 2;
      hoop.position.y = ry;
      hoop.scale.setScalar(rSc);
      hoop.castShadow = true;
      body.add(hoop);
    }

    // Glowing pulsing plasma core containment waist band
    const coreBandMat = new THREE.MeshStandardMaterial({
      color: 0xffe45e,
      emissive: 0xff7b1c,
      emissiveIntensity: 1.65,
      roughness: 0.18,
      metalness: 0.2,
    });
    const coreBand = new THREE.Mesh(geos.barrelCoreBandGeo, coreBandMat);
    coreBand.position.y = 0.96;
    body.add(coreBand);

    // Glowing armored reactor pressure cap on top
    const capMat = new THREE.MeshStandardMaterial({
      color: 0xfff0a0,
      emissive: 0xff6b00,
      emissiveIntensity: 2.1,
      roughness: 0.18,
      metalness: 0.28,
    });
    const cap = new THREE.Mesh(geos.barrelCapGeo, capMat);
    cap.position.y = 1.96;
    body.add(cap);
    group.add(body);

    // Volumetric pulsing plasma ground blast warning zone (shown during barrel fuse countdown!)
    const fuseRing = new THREE.Group();
    fuseRing.userData.noAo = true;
    const fuseDiscMat = createRadialDiscGlowShader(0xff3b1f, 0xffe45e);
    fuseDiscMat.uniforms.uOpacity.value = 0.48;
    fuseDiscMat.uniforms.uSpinFreq.value = 6.0;
    const fuseDisc = new THREE.Mesh(geos.unitDiscGeo, fuseDiscMat);
    fuseDisc.rotation.x = -Math.PI / 2;
    fuseDisc.position.y = 0.06;
    fuseDisc.scale.setScalar(bar.blastRadius);
    fuseDisc.castShadow = false;
    fuseDisc.userData.noAo = true;

    const fuseTorusMat = new THREE.MeshStandardMaterial({
      color: 0xffe45e,
      emissive: 0xff3b1f,
      emissiveIntensity: 2.5,
      roughness: 0.18,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
    });
    const fuseTorus = new THREE.Mesh(geos.meteorRingTorusGeo, fuseTorusMat);
    fuseTorus.rotation.x = Math.PI / 2;
    fuseTorus.position.y = 0.10;
    fuseTorus.scale.set(bar.blastRadius, bar.blastRadius, 0.72);
    fuseTorus.castShadow = false;
    fuseTorus.userData.noAo = true;

    fuseRing.add(fuseDisc, fuseTorus);
    fuseRing.visible = false;
    group.add(fuseRing);

    const ghostRing = new THREE.Mesh(
      geos.meteorRingTorusGeo,
      new THREE.MeshStandardMaterial({
        color: 0x94a3b8,
        emissive: 0x475569,
        emissiveIntensity: 0.6,
        transparent: true,
        opacity: 0.32,
        depthWrite: false,
      }),
    );
    ghostRing.rotation.x = Math.PI / 2;
    ghostRing.position.y = 0.05;
    ghostRing.scale.set(0.95, 0.95, 0.4);
    ghostRing.visible = false;
    ghostRing.castShadow = false;
    ghostRing.userData.noAo = true;
    group.add(ghostRing);

    this.scene.add(group);
    return {
      group,
      body,
      bodyMat,
      coreBandMat,
      capMat,
      fuseRing,
      fuseDiscMat,
      fuseTorusMat,
      ghostRing,
      sparkAccum: 0,
    };
  }

  private createBananaTrapMesh(): THREE.Group {
    const g = new THREE.Group();
    const peelMat = this.makePropPbrMat(0xffe03d, { roughness: 0.24, metalness: 0.04, clearcoat: 0.82 });
    const stemMat = this.makePropPbrMat(0x6b3510, { roughness: 0.62, metalness: 0.02, clearcoat: 0.2 });
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2 + 0.4;
      const petal = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.95, 10), peelMat);
      petal.position.set(Math.cos(a) * 0.4, 0.24, Math.sin(a) * 0.4);
      petal.rotation.set(Math.sin(a) * 1.15, 0, -Math.cos(a) * 1.15);
      petal.castShadow = true;
      petal.receiveShadow = true;
      g.add(petal);
    }
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.14, 0.35, 8), stemMat);
    stem.position.y = 0.55;
    stem.castShadow = true;
    g.add(stem);
    const shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(1.9, 1.9),
      new THREE.MeshBasicMaterial({ map: this.blobShadowTex, transparent: true, opacity: 0.46, depthWrite: false }),
    );
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.035;
    shadow.userData.noAo = true;
    g.add(shadow);
    this.scene.add(g);
    return g;
  }

  private createPlayerVisual(p: PlayerState): PlayerVisual {
    const def = HEROES[p.hero];
    const root = new THREE.Group();
    const bodyPivot = new THREE.Group();
    root.add(bodyPivot);

    const heroRig = buildCartoonHeroRig(p);
    bodyPivot.add(heroRig.group);

    const shieldDome = this.buildShieldDome();
    root.add(shieldDome);

    const magnetAura = new THREE.Mesh(
      new THREE.RingGeometry(2.2, 2.65, 32),
      new THREE.MeshBasicMaterial({ color: 0x38bdf8, side: THREE.DoubleSide, transparent: true, opacity: 0.72 }),
    );
    magnetAura.rotation.x = -Math.PI / 2;
    magnetAura.position.y = 0.07;
    magnetAura.visible = false;
    magnetAura.userData.noAo = true;
    root.add(magnetAura);

    // TELEGRAPHED SPECIAL ATTACK DANGER LANE (gives opps a crisp dodge hint!)
    const telegraphLane = new THREE.Group();
    telegraphLane.userData.noAo = true;
    const laneLen = 38;
    const telegraphOuterMat = new THREE.MeshBasicMaterial({
      color: 0xff3b3b,
      transparent: true,
      opacity: 0.24,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const outerBand = new THREE.Mesh(new THREE.PlaneGeometry(laneLen, 2.4), telegraphOuterMat);
    outerBand.rotation.x = -Math.PI / 2;
    outerBand.position.set(laneLen / 2 + 1.0, 0.09, 0);

    const telegraphInnerMat = new THREE.MeshBasicMaterial({
      color: 0xffe45e,
      transparent: true,
      opacity: 0.88,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const innerLine = new THREE.Mesh(new THREE.PlaneGeometry(laneLen, 0.32), telegraphInnerMat);
    innerLine.rotation.x = -Math.PI / 2;
    innerLine.position.set(laneLen / 2 + 1.0, 0.11, 0);

    const telegraphOrb = new THREE.Mesh(
      new THREE.SphereGeometry(0.65, 14, 12),
      new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xff4d4d, emissiveIntensity: 3.0 }),
    );
    telegraphOrb.position.set(1.5, 1.3, 0);

    telegraphLane.add(outerBand, innerLine, telegraphOrb);
    telegraphLane.visible = false;
    root.add(telegraphLane);

    // Circular Target Telegraph (for Meteor Volley bullseye & Gravity Hammer slam zone!)
    const telegraphCircleMat = new THREE.MeshBasicMaterial({
      color: 0xff4d4d,
      transparent: true,
      opacity: 0.32,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const telegraphCircle = new THREE.Mesh(new THREE.CircleGeometry(1, 32), telegraphCircleMat);
    telegraphCircle.rotation.x = -Math.PI / 2;
    telegraphCircle.position.y = 0.09;
    telegraphCircle.userData.noAo = true;
    const tcRing = new THREE.Mesh(
      new THREE.RingGeometry(0.92, 1.0, 32),
      new THREE.MeshBasicMaterial({ color: 0xffe45e, side: THREE.DoubleSide }),
    );
    tcRing.userData.noAo = true;
    telegraphCircle.add(tcRing);
    telegraphCircle.visible = false;
    this.scene.add(telegraphCircle);

    const dizzyRing = new THREE.Group();
    dizzyRing.userData.noAo = true;
    const starMat = new THREE.MeshStandardMaterial({ color: 0xffe45e, emissive: 0xffb703, emissiveIntensity: 2.2 });
    for (let i = 0; i < 3; i++) {
      const a = (i * Math.PI * 2) / 3;
      const st = new THREE.Mesh(new THREE.OctahedronGeometry(0.24, 0), starMat);
      st.position.set(Math.cos(a) * 0.85, 0, Math.sin(a) * 0.85);
      dizzyRing.add(st);
    }
    dizzyRing.position.y = 2.65;
    dizzyRing.visible = false;
    root.add(dizzyRing);

    const shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(def.radius * 2.9, def.radius * 2.9),
      new THREE.MeshBasicMaterial({ map: this.blobShadowTex, transparent: true, opacity: 0.66, depthWrite: false }),
    );
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.035;
    shadow.userData.noAo = true;
    root.add(shadow);

    // Ref-1 Concentric Ground Aura Rings (subtle team ring + vibrant rotating local ring; noAo keeps pitch contact AO clean!)
    const teamRing = buildConcentricRing(p.team === 0 ? 0x2b7cff : 0xef4444, false);
    teamRing.scale.setScalar(def.radius / 0.85);
    teamRing.position.y = 0.045;
    teamRing.userData.noAo = true;
    root.add(teamRing);

    const localRing = buildConcentricRing(p.team === 0 ? 0x38bdf8 : 0xffe45e, true);
    localRing.scale.setScalar(def.radius / 0.85);
    localRing.position.y = 0.05;
    localRing.visible = false;
    localRing.userData.noAo = true;
    root.add(localRing);

    const poiseArc = new THREE.Mesh(
      new THREE.RingGeometry(def.radius * 1.45, def.radius * 1.6, 24),
      new THREE.MeshBasicMaterial({ color: 0x4ade80, side: THREE.DoubleSide, transparent: true, opacity: 0.85 }),
    );
    poiseArc.rotation.x = -Math.PI / 2;
    poiseArc.position.y = 0.06;
    poiseArc.visible = false;
    poiseArc.userData.noAo = true;
    root.add(poiseArc);

    const aimArrow = new THREE.Group();
    aimArrow.userData.noAo = true;
    const aimArrowMat = new THREE.MeshBasicMaterial({ color: 0xffe45e, transparent: true, opacity: 0.92 });
    const arrowMesh = new THREE.Mesh(new THREE.ConeGeometry(0.42, 1.35, 4), aimArrowMat);
    arrowMesh.rotation.z = -Math.PI / 2;
    arrowMesh.position.set(def.radius + 1.3, 0.08, 0);
    aimArrow.add(arrowMesh);
    aimArrow.visible = false;
    root.add(aimArrow);

    this.scene.add(root);
    return {
      root, bodyPivot, heroRig, shieldDome, magnetAura, telegraphLane, telegraphOuterMat, telegraphInnerMat,
      telegraphOrb, telegraphCircle, telegraphCircleMat,
      dizzyRing, teamRing, localRing, poiseArc, aimArrow, aimArrowMat, shadow,
      hero: p.hero, hat: p.hat, team: p.team, koPingFired: false, trailAccum: 0,
    };
  }

  public handleEvent(ev: SimEvent): void {
    const colNum = ev.color ? parseInt(ev.color.replace('#', ''), 16) : 0xffe14a;
    if (ev.intensity) this.shake = Math.max(this.shake, ev.intensity * 0.56);
    const ang = ev.angle ?? 0;

    if (ev.type === 'ko') {
      const teamCol = ev.team === 0 ? 0x38bdf8 : 0xfb7185;
      if (ev.koCause === 'ice') {
        this.comicVfx.spawnExplosion(ev.x, 1.25, ev.z, {
          scale: 0.92,
          coreColor: 0xf0f9ff,
          fireColor: 0x38bdf8,
          emberColor: 0x0284c7,
          smokeColor: 0x7dd3fc,
          debrisKind: 'cryo',
          scorchRadius: 3.2,
        });
        this.comicVfx.spawnIceShards(ev.x, ev.z, 22);
        this.comicVfx.spawnKoSoul(ev.x, ev.z, teamCol);
        this.triggerImpactLight(ev.x, 2.0, ev.z, 0x38bdf8, 44, 0.56);
      } else if (ev.koCause === 'blast') {
        this.comicVfx.spawnExplosion(ev.x, 1.25, ev.z, {
          scale: 1.18,
          debrisKind: 'blast',
          scorchRadius: 4.0,
        });
        this.comicVfx.spawnKoSoul(ev.x, ev.z, teamCol);
        this.triggerImpactLight(ev.x, 2.2, ev.z, 0xff6a14, 56, 0.64);
      } else if (ev.koCause === 'beam') {
        this.comicVfx.spawnElectricPillar(ev.x, ev.z, colNum);
        this.spawnShockwaveVFX(ev.x, ev.z, colNum, 4.4);
        this.comicVfx.spawnKoSoul(ev.x, ev.z, teamCol);
        this.triggerImpactLight(ev.x, 2.4, ev.z, colNum, 50, 0.54);
      } else if (ev.koCause === 'slash') {
        this.comicVfx.spawnSlashArc(ev.x, 1.35, ev.z, ang, 0xe879f9, 4.0);
        this.comicVfx.spawnStarburst(ev.x, 1.4, ev.z, 0xf0abfc, 2.2, 0.28);
        this.spawnSparks(ev.x, ev.z, 0xf0abfc, 16, 13);
        this.comicVfx.spawnKoSoul(ev.x, ev.z, teamCol);
        this.triggerImpactLight(ev.x, 1.9, ev.z, 0xe879f9, 38, 0.46);
      } else {
        // Smash Bros Sky Star-KO launch impact!
        this.comicVfx.spawnStarburst(ev.x, 1.55, ev.z, 0xffe45e, 2.8, 0.30);
        this.spawnShockwaveVFX(ev.x, ev.z, 0xffe45e, 4.6);
        this.spawnSparks(ev.x, ev.z, 0xffe45e, 18, 14);
        this.triggerImpactLight(ev.x, 2.2, ev.z, 0xffe45e, 46, 0.50);
      }
    } else if (ev.type === 'goal') {
      const gCol = ev.team === 0 ? 0x38bdf8 : 0xfb7185;
      this.comicVfx.spawnGoalConfetti(ev.x, ev.team ?? 0);
      this.spawnShockwaveVFX(ev.x, ev.z, gCol, 5.4);
      this.triggerImpactLight(ev.x, 3.2, ev.z, gCol, 56, 0.85);
    } else if (ev.type === 'team_wipe') {
      this.comicVfx.spawnExplosion(ev.x, 1.5, ev.z, {
        scale: 1.35,
        fireColor: 0xff644e,
        debrisKind: 'blast',
      });
      this.triggerImpactLight(ev.x, 2.8, ev.z, 0xff644e, 60, 0.76);
    } else if (ev.type === 'barrel_boom') {
      this.comicVfx.spawnExplosion(ev.x, 1.2, ev.z, {
        scale: 1.35,
        coreColor: 0xfff8d6,
        fireColor: 0xff6b14,
        emberColor: 0xdc2626,
        smokeColor: 0x38353f,
        debrisKind: 'barrel',
        scorchRadius: 5.2,
      });
      this.triggerImpactLight(ev.x, 2.4, ev.z, 0xff7014, 66, 0.74);
    } else if (ev.type === 'meteor') {
      if (ev.text === 'METEOR IMPACT!!') {
        this.comicVfx.spawnExplosion(ev.x, 1.3, ev.z, {
          scale: 1.48,
          coreColor: 0xfff7cc,
          fireColor: 0xff5a12,
          emberColor: 0xb91c1c,
          smokeColor: 0x35313a,
          debrisKind: 'meteor',
          scorchRadius: 5.4,
        });
        this.triggerImpactLight(ev.x, 2.8, ev.z, 0xff6210, 72, 0.80);
      } else {
        this.spawnSparks(ev.x, ev.z, 0xfb923c, 10, 9);
        this.triggerImpactLight(ev.x, 2.0, ev.z, 0xfb923c, 26, 0.30);
      }
    } else if (ev.type === 'hammer') {
      const isGrav = ev.text === 'GRAVITY SLAM!!';
      this.comicVfx.stampDecal('crack', ev.x, ev.z, isGrav ? 4.8 : 3.2);
      this.comicVfx.spawnSlashArc(ev.x, 1.15, ev.z, ang, colNum, isGrav ? 4.8 : 3.3);
      this.spawnShockwaveVFX(ev.x, ev.z, colNum, isGrav ? 5.2 : 3.8);
      this.spawnSparks(ev.x, ev.z, colNum, 14, 12);
      this.triggerImpactLight(ev.x, 1.9, ev.z, colNum, isGrav ? 48 : 30, isGrav ? 0.50 : 0.34);
    } else if (ev.type === 'glove') {
      this.comicVfx.spawnStarburst(ev.x, 1.35, ev.z, 0xef4444, 2.35, 0.28);
      this.comicVfx.spawnKickRing(ev.x, 1.25, ev.z, ang, 0xffe45e, 2.5);
      this.spawnSparks(ev.x, ev.z, colNum, 14, 12);
      this.triggerImpactLight(ev.x, 1.8, ev.z, 0xff6b35, 34, 0.36);
    } else if (ev.type === 'boomerang') {
      this.comicVfx.spawnSlashArc(ev.x, 1.25, ev.z, ang, 0xe879f9, 3.2);
      this.spawnSparks(ev.x, ev.z, 0xe879f9, 10, 10);
      this.triggerImpactLight(ev.x, 1.6, ev.z, 0xe879f9, 26, 0.28);
    } else if (ev.type === 'freeze') {
      this.comicVfx.stampDecal('frost', ev.x, ev.z, 2.4);
      this.comicVfx.spawnIceShards(ev.x, ev.z, 12);
      this.comicVfx.spawnStarburst(ev.x, 1.2, ev.z, 0x38bdf8, 1.6, 0.24);
      this.triggerImpactLight(ev.x, 1.6, ev.z, 0x38bdf8, 30, 0.38);
    } else if (ev.type === 'rocket') {
      this.comicVfx.spawnExplosion(ev.x, 1.0, ev.z, {
        scale: 0.86,
        coreColor: 0xfff5d6,
        fireColor: 0xff8c1a,
        emberColor: 0xd94014,
        smokeColor: 0x3b3842,
        debrisKind: 'rocket',
        scorchRadius: 2.8,
      });
      this.triggerImpactLight(ev.x, 1.8, ev.z, 0xff6b35, 44, 0.50);
    } else if (ev.type === 'beam') {
      this.comicVfx.spawnKickRing(ev.x, 1.2, ev.z, ang, colNum, 2.8);
      this.spawnSparks(ev.x, ev.z, colNum, 16, 13);
      this.triggerImpactLight(ev.x + Math.cos(ang) * 4.5, 2.0, ev.z + Math.sin(ang) * 4.5, colNum, 48, 0.55);
    } else if (ev.type === 'parry') {
      this.comicVfx.spawnStarburst(ev.x, 1.35, ev.z, 0x06b6d4, 2.2, 0.26);
      this.spawnShockwaveVFX(ev.x, ev.z, 0x06b6d4, 3.6);
      this.triggerImpactLight(ev.x, 1.8, ev.z, 0x06b6d4, 34, 0.34);
    } else if (ev.type === 'brawl') {
      if (ev.hero === 'blaze') {
        this.comicVfx.spawnAfterimageTrail(ev.x, ev.z, ang, 5.0, ev.team === 0 ? 0x38bdf8 : 0xfb7185);
        this.comicVfx.spawnKickRing(ev.x, 1.15, ev.z, ang, 0xffe45e, 2.1);
      } else if (ev.hero === 'bouldo') {
        this.comicVfx.stampDecal('crack', ev.x, ev.z, 3.8);
        this.spawnShockwaveVFX(ev.x, ev.z, 0xf59e0b, 4.0);
        this.spawnSparks(ev.x, ev.z, 0xf59e0b, 12, 11);
        this.triggerImpactLight(ev.x, 1.7, ev.z, 0xf59e0b, 32, 0.36);
      } else {
        this.spawnShockwaveVFX(ev.x, ev.z, colNum, 3.6);
        this.spawnSparks(ev.x, ev.z, colNum, 12, 11);
      }
    } else if (ev.type === 'special' || ev.type === 'magnet') {
      this.spawnShockwaveVFX(ev.x, ev.z, colNum, 3.8);
      this.spawnSparks(ev.x, ev.z, colNum, 14, 11);
      this.triggerImpactLight(ev.x, 2.0, ev.z, colNum, 38, 0.44);
    } else if (ev.type === 'punch') {
      this.comicVfx.spawnStarburst(ev.x, 1.35, ev.z, 0xfbbf24, 1.75, 0.22);
      this.spawnSparks(ev.x, ev.z, 0xfbbf24, 9, 9);
    } else if (ev.type === 'shove' || ev.type === 'slip' || ev.type === 'barrel_crack') {
      this.comicVfx.spawnStarburst(ev.x, 1.25, ev.z, colNum, 1.35, 0.20);
      this.spawnSparks(ev.x, ev.z, colNum, 8, 8);
    } else if (ev.type === 'slide') {
      this.comicVfx.spawnGrassChips(ev.x, ev.z, ang, 10);
    } else if (ev.type === 'pickup') {
      this.comicVfx.spawnPickupSparkles(ev.x, ev.z, colNum);
    } else if (ev.type === 'telegraph') {
      this.spawnSparks(ev.x, ev.z, colNum, 9, 8);
    } else if (ev.type === 'kick') {
      const isPower = (ev.intensity ?? 0.3) > 0.5;
      this.comicVfx.spawnKickRing(ev.x, 0.82, ev.z, ang, colNum, isPower ? 2.3 : 1.5);
      if (isPower) {
        this.comicVfx.spawnGrassChips(ev.x, ev.z, ang, 6);
        this.triggerImpactLight(ev.x, 1.3, ev.z, colNum, 22, 0.24);
      }
      this.spawnSparks(ev.x, ev.z, colNum, isPower ? 9 : 4, 8);
    } else if (ev.type === 'pass') {
      this.comicVfx.spawnKickRing(ev.x, 0.78, ev.z, ang, 0x34d399, 1.45);
    } else if (ev.type === 'bank' || ev.type === 'laser') {
      this.spawnSparks(ev.x, ev.z, colNum, 7, 8);
    } else if (ev.type === 'ping' && ev.text === 'BACK IN!') {
      this.comicVfx.spawnPickupSparkles(ev.x, ev.z, 0x4ade80);
    }
  }

  public getGroundPointFromMouse(ndc: { x: number; y: number }): { x: number; z: number } | null {
    this.raycaster.setFromCamera(new THREE.Vector2(ndc.x, ndc.y), this.camera);
    if (this.raycaster.ray.intersectPlane(this.groundPlane, this.rayHit)) {
      return {
        x: Math.max(-ARENA.halfW - 1, Math.min(ARENA.halfW + 1, this.rayHit.x)),
        z: Math.max(-ARENA.halfZ - 1, Math.min(ARENA.halfZ + 1, this.rayHit.z)),
      };
    }
    return null;
  }

  public updateMouseAimReticle(
    localPlayer: PlayerState | undefined,
    mouseWorld: { x: number; z: number } | null,
  ): boolean {
    if (!localPlayer || !mouseWorld || localPlayer.koTimer > 0) {
      this.mouseReticleGroup.visible = false;
      this.mouseSightMesh.visible = false;
      return false;
    }

    const held = localPlayer.heldPickup;
    const isAimWeapon =
      held === 'zap_blaster' ||
      held === 'rocket_launcher' ||
      held === 'bonk_hammer' ||
      held === 'power_glove';
    const winding = localPlayer.specialWindupTimer > 0;

    // Mouse aiming reticle & sightline ONLY active when a weapon is in hand or casting a Q super-attack!
    if (!isAimWeapon && !winding) {
      this.mouseReticleGroup.visible = false;
      this.mouseSightMesh.visible = false;
      return false;
    }

    let colHex = 0x22d3ee;
    if (isAimWeapon) {
      colHex =
        held === 'zap_blaster'
          ? 0x22d3ee
          : held === 'rocket_launcher'
            ? 0xfb7185
            : held === 'bonk_hammer'
              ? 0xf97316
              : 0xef4444;
    } else {
      const meta = SUPER_ATTACK_META[localPlayer.equippedSuper] ?? SUPER_ATTACK_META.hyper_beam;
      colHex = parseInt(meta.color.replace('#', ''), 16);
    }

    this.mouseReticleGroup.visible = true;
    this.mouseReticleGroup.position.set(mouseWorld.x, 0.085, mouseWorld.z);
    this.mouseReticleGroup.rotation.y = this.time * 2.6;
    const isMeteorAim = winding && localPlayer.equippedSuper === 'meteor_volley';
    this.mouseReticleGroup.scale.setScalar(isMeteorAim ? 1.4 : 1.15);
    this.mouseReticleMat.color.setHex(colHex);
    this.mouseReticleMat.opacity = 0.94;

    if (isAimWeapon && !winding) {
      const dx = mouseWorld.x - localPlayer.x;
      const dz = mouseWorld.z - localPlayer.z;
      const dist = Math.hypot(dx, dz);
      if (dist > 1.2) {
        const ang = Math.atan2(dz, dx);
        const startOff = 1.15;
        const len = Math.max(0.2, dist - startOff - 0.9);
        this.mouseSightMesh.visible = true;
        this.mouseSightMesh.position.set(
          localPlayer.x + Math.cos(ang) * (startOff + len * 0.5),
          0.08,
          localPlayer.z + Math.sin(ang) * (startOff + len * 0.5),
        );
        this.mouseSightMesh.scale.set(len, 1, 1);
        this.mouseSightMesh.rotation.z = -ang;
        this.mouseSightMat.color.setHex(colHex);
        this.mouseSightMat.opacity = 0.58;
      } else {
        this.mouseSightMesh.visible = false;
      }
    } else {
      this.mouseSightMesh.visible = false;
    }
    return true;
  }

  public getAimAngleFromMouse(ndc: { x: number; y: number }, playerX: number, playerZ: number): number {
    this.raycaster.setFromCamera(new THREE.Vector2(ndc.x, ndc.y), this.camera);
    if (this.raycaster.ray.intersectPlane(this.groundPlane, this.rayHit)) {
      return Math.atan2(this.rayHit.z - playerZ, this.rayHit.x - playerX);
    }
    return 0;
  }

  public projectToScreen(x: number, y: number, z: number): { x: number; y: number } {
    const v = new THREE.Vector3(x, y, z).project(this.camera);
    return {
      x: (v.x * 0.5 + 0.5) * this.canvas.clientWidth,
      y: (-v.y * 0.5 + 0.5) * this.canvas.clientHeight,
    };
  }

  private updateBallRibbon(bX: number, bY: number, bZ: number, speed: number, bank: number, special: HeroId | null): void {
    const show = speed > 10 || bank > 0 || special !== null;
    if (!show) {
      this.trailPoints.length = 0;
      this.ballRibbonMesh.visible = false;
      return;
    }

    this.trailPoints.push(new THREE.Vector3(bX, Math.max(0.18, bY), bZ));
    if (this.trailPoints.length > this.trailMaxPts) this.trailPoints.shift();
    if (this.trailPoints.length < 3) {
      this.ballRibbonMesh.visible = false;
      return;
    }

    this.ballRibbonMesh.visible = true;
    const colHex = special === 'blaze' ? 0xff7b1c : special === 'zappy' ? 0xffe45e : BANK_COLORS[bank] ?? 0x38bdf8;
    this.ballRibbonMat.uniforms.uColor.value.setHex(colHex);
    this.ballRibbonMat.uniforms.uTime.value = this.time;
    this.ballRibbonMat.uniforms.uOpacity.value = special || bank > 0 ? 0.88 : 0.62;
    this.ballRibbonMat.uniforms.uIntensity.value = special || bank > 0 ? 2.2 : 1.65;

    const posAttr = this.ballRibbonGeo.getAttribute('position') as THREE.BufferAttribute;
    const uvAttr = this.ballRibbonGeo.getAttribute('uv') as THREE.BufferAttribute;
    const n = this.trailPoints.length;
    for (let i = 0; i < this.trailMaxPts; i++) {
      const idx = Math.min(i, n - 1);
      const curr = this.trailPoints[idx];
      const next = this.trailPoints[Math.min(idx + 1, n - 1)];
      const prev = this.trailPoints[Math.max(idx - 1, 0)];
      let tx = next.x - prev.x;
      let tz = next.z - prev.z;
      const len = Math.hypot(tx, tz) || 1;
      tx /= len;
      tz /= len;
      // Smooth aerodynamic taper from tail (0) to ball (0.58-0.84)
      const frac = idx / Math.max(1, n - 1);
      const halfW = Math.pow(frac, 0.85) * (special ? 0.84 : bank > 0 ? 0.64 : 0.48);
      const px = -tz * halfW;
      const pz = tx * halfW;
      posAttr.setXYZ(i * 2, curr.x + px, curr.y, curr.z + pz);
      posAttr.setXYZ(i * 2 + 1, curr.x - px, curr.y, curr.z - pz);
      uvAttr.setXY(i * 2, frac, 0);
      uvAttr.setXY(i * 2 + 1, frac, 1);
    }
    posAttr.needsUpdate = true;
    uvAttr.needsUpdate = true;

    // Emit crisp trailing spark flecks when ball is supercharged / banked / blazing fast
    if (special || bank > 0 || speed > 20) {
      this.ballTrailSparkAccum += 1;
      if (this.ballTrailSparkAccum >= (special ? 2 : 4)) {
        this.ballTrailSparkAccum = 0;
        const head = this.trailPoints[n - 1];
        const prev = this.trailPoints[Math.max(0, n - 2)];
        const vx = (prev.x - head.x) * 14 + (Math.random() - 0.5) * 4.5;
        const vz = (prev.z - head.z) * 14 + (Math.random() - 0.5) * 4.5;
        this.comicVfx.spawnSparkStreak(
          bX + (Math.random() - 0.5) * 0.4,
          Math.max(0.28, bY) + (Math.random() - 0.5) * 0.3,
          bZ + (Math.random() - 0.5) * 0.4,
          vx,
          1.4 + Math.random() * 2.8,
          vz,
          0xffffff,
          colHex,
          { maxLife: 0.24, thickness: 0.62, lengthMult: 0.85, gravity: 10 },
        );
      }
    }
  }

  public render(snap: SimSnapshot | null, localPlayerId: string | null, dt: number, orbitMenu: boolean): void {
    this.time += dt;
    if (this.shake > 0) this.shake = Math.max(0, this.shake - dt * 2.5);

    // Animate fluttering bunting flags, drifting puffy clouds, corner flags, palm fronds, and torches/lamps
    for (let i = 0; i < this.buntingFlags.length; i++) {
      this.buntingFlags[i].rotation.x = Math.sin(this.time * 4.5 + i * 0.6) * 0.25;
    }
    if (this.animatedClouds) {
      this.animatedClouds.rotation.y = this.time * 0.008;
    }
    for (let i = 0; i < this.animatedExtras.length; i++) {
      const ex = this.animatedExtras[i];
      if (ex.kind === 'flag') {
        ex.mesh.rotation.y = Math.sin(this.time * 5.2 + ex.phase) * 0.28;
      } else if (ex.kind === 'palm') {
        ex.mesh.rotation.z = Math.sin(this.time * 1.9 + ex.phase) * 0.065;
        ex.mesh.rotation.x = Math.cos(this.time * 1.4 + ex.phase) * 0.045;
      } else if (ex.kind === 'torch') {
        const flick = 0.88 + Math.sin(this.time * 16 + ex.phase) * 0.14 + Math.cos(this.time * 23 + ex.phase) * 0.08;
        ex.mesh.scale.set(1, flick, 1);
      } else if (ex.kind === 'lamp') {
        const pulse = 0.94 + Math.sin(this.time * 3.2 + ex.phase) * 0.08;
        ex.mesh.scale.setScalar(pulse);
      }
    }

    if (this.crowdGroup) {
      const hype = snap && (snap.phase === 'goal_pause' || snap.phase === 'round_over') ? 0.45 : 0.06;
      this.crowdGroup.position.y = Math.abs(Math.sin(this.time * 7)) * hype;
    }

    if (snap) {
      this.setBiome(snap.biome);
      this.setTeamSize(snap.teamSize);
      this.updatePhysicalScoreboard(snap.goals[0], snap.goals[1]);

      const isCelebrating = snap.phase === 'goal_pause' || snap.phase === 'round_over';

      // Sync Hovering & Glowing 3D Power-Up Items (NO crates!)
      const seenPickups = new Set<string>();
      for (const pk of snap.pickups) {
        seenPickups.add(pk.id);
        let mesh = this.pickupMeshes.get(pk.id);
        if (!mesh) {
          mesh = this.createHoveringItemMesh(pk.type);
          this.pickupMeshes.set(pk.id, mesh);
        }
        mesh.position.set(pk.x, 0, pk.z);
        const hoverItem = mesh.getObjectByName('hoverItem');
        if (hoverItem) {
          hoverItem.position.y = pk.y + 1.4 + Math.sin(this.time * 4.2 + pk.age) * 0.25;
          hoverItem.rotation.y = this.time * 2.0;
        }
      }
      for (const [id, mesh] of this.pickupMeshes) {
        if (!seenPickups.has(id)) {
          this.scene.remove(mesh);
          this.disposeTree(mesh);
          this.pickupMeshes.delete(id);
        }
      }

      // Sync Weapon & Super-Attack Projectiles (Zap Bolts, Rockets, Plasma Super, Boomerang Disc, Cryo Spear!)
      const seenProjs = new Set<string>();
      for (const pr of snap.projectiles) {
        seenProjs.add(pr.id);
        let pv = this.projectileMeshes.get(pr.id);
        if (!pv) {
          pv = this.createProjectileMesh(pr);
          this.projectileMeshes.set(pr.id, pv);
        }
        pv.group.position.set(pr.x, pr.y, pr.z);
        const travelAng = Math.atan2(pr.vz, pr.vx);
        if (pr.kind === 'boomerang') {
          pv.group.rotation.y += dt * 24;
          if (pv.haloMat) pv.haloMat.uniforms.uTime.value = this.time;
        } else {
          pv.group.rotation.y = -travelAng;
        }
        if (pv.shellMat) pv.shellMat.uniforms.uTime.value = this.time;
        for (let s = 0; s < pv.spinParts.length; s++) {
          pv.spinParts[s].rotation.z += dt * (s % 2 === 0 ? 15 : -15);
        }
        if (pv.flameGroup) {
          const flick = 0.82 + Math.sin(this.time * 68) * 0.24 + Math.cos(this.time * 43) * 0.14;
          pv.flameGroup.scale.set(flick, 0.9 + Math.sin(this.time * 52) * 0.14, 0.9 + Math.cos(this.time * 58) * 0.14);
        }

        // Volumetric in-flight trails (rocket smoke+embers, cryo frost mist, ion/boomerang sparks)
        pv.trailAccum += dt;
        const backX = -Math.cos(travelAng);
        const backZ = -Math.sin(travelAng);
        if (pr.kind === 'rocket' && pv.trailAccum >= 0.028) {
          pv.trailAccum = 0;
          this.comicVfx.spawnSmokePuff(
            pr.x + backX * 0.95 + (Math.random() - 0.5) * 0.16,
            pr.y + (Math.random() - 0.5) * 0.12,
            pr.z + backZ * 0.95 + (Math.random() - 0.5) * 0.16,
            {
              color: 0xe6ddd2,
              endColor: 0x4b4852,
              emissive: 0xff7a18,
              emissiveIntensity: 0.72,
              scale: 0.15,
              endScale: 0.54,
              vx: backX * 2.2 + (Math.random() - 0.5) * 2.2,
              vy: 0.9 + Math.random() * 1.1,
              vz: backZ * 2.2 + (Math.random() - 0.5) * 2.2,
              maxLife: 0.36,
              opacity: 0.52,
            },
          );
          this.comicVfx.spawnSparkStreak(
            pr.x + backX * 0.85,
            pr.y,
            pr.z + backZ * 0.85,
            backX * 9 + (Math.random() - 0.5) * 3.5,
            (Math.random() - 0.3) * 3.5,
            backZ * 9 + (Math.random() - 0.5) * 3.5,
            0xfff4c2,
            0xff5a12,
            { maxLife: 0.22, thickness: 0.58, lengthMult: 0.75, gravity: 14 },
          );
        } else if (pr.kind === 'cryo_blast' && pv.trailAccum >= 0.036) {
          pv.trailAccum = 0;
          this.comicVfx.spawnSmokePuff(pr.x + backX * 0.75, pr.y, pr.z + backZ * 0.75, {
            color: 0xe0f7ff,
            endColor: 0x38bdf8,
            emissive: 0x0ea5e9,
            emissiveIntensity: 0.95,
            scale: 0.26,
            endScale: 0.85,
            vx: backX * 1.8 + (Math.random() - 0.5) * 1.2,
            vy: 0.5 + Math.random() * 0.8,
            vz: backZ * 1.8 + (Math.random() - 0.5) * 1.2,
            maxLife: 0.42,
            opacity: 0.62,
          });
        } else if ((pr.kind === 'zap_bolt' || pr.kind === 'plasma_super' || pr.kind === 'boomerang') && pv.trailAccum >= 0.045) {
          pv.trailAccum = 0;
          const spCol = pr.kind === 'boomerang' ? 0xf0abfc : 0x22d3ee;
          this.comicVfx.spawnSparkStreak(
            pr.x + (Math.random() - 0.5) * 0.35,
            pr.y + (Math.random() - 0.5) * 0.25,
            pr.z + (Math.random() - 0.5) * 0.35,
            backX * 6 + (Math.random() - 0.5) * 4,
            (Math.random() - 0.2) * 3,
            backZ * 6 + (Math.random() - 0.5) * 4,
            0xffffff,
            spCol,
            { maxLife: 0.18, thickness: 0.52, lengthMult: 0.75, gravity: 8 },
          );
        }
      }
      for (const [id, pv] of this.projectileMeshes) {
        if (!seenProjs.has(id)) {
          this.scene.remove(pv.group);
          this.disposeTree(pv.group);
          this.projectileMeshes.delete(id);
        }
      }

      // Sync Falling Volcanic Meteors (Meteor Volley Super-Attack!)
      const seenMeteors = new Set<string>();
      for (const m of snap.meteors) {
        seenMeteors.add(m.id);
        let mv = this.meteorMeshes.get(m.id);
        if (!mv) {
          mv = this.createMeteorMesh(m);
          this.meteorMeshes.set(m.id, mv);
        }
        const prog = Math.max(0, Math.min(1, 1 - m.timer / Math.max(0.05, m.maxTimer)));
        mv.rock.position.y = m.y;
        mv.asteroidMesh.rotation.x += dt * 7.5;
        mv.asteroidMesh.rotation.z += dt * 5.2;
        mv.bowShockMat.uniforms.uTime.value = this.time;
        mv.wakeMat.uniforms.uTime.value = this.time;
        mv.dangerCylMat.uniforms.uTime.value = this.time;
        mv.dangerCylMat.uniforms.uProgress.value = prog;
        const shrinkR = Math.max(0.4, mv.radius * (1 - prog * 0.86));
        mv.shrinkRing.scale.set(shrinkR, shrinkR, 0.7);

        // Volumetric fire+smoke comet plume trailing behind asteroid + rising ground ember motes!
        mv.trailAccum += dt;
        if (mv.trailAccum >= 0.04) {
          mv.trailAccum = 0;
          this.comicVfx.spawnSmokePuff(
            m.x + (Math.random() - 0.5) * 1.1,
            m.y + 1.4,
            m.z + (Math.random() - 0.5) * 1.1,
            {
              color: 0xff8a24,
              endColor: 0x3b353e,
              emissive: 0xff5200,
              emissiveIntensity: 2.1,
              scale: 0.72,
              endScale: 1.85,
              vx: (Math.random() - 0.5) * 2.4,
              vy: 3.4 + Math.random() * 2.4,
              vz: (Math.random() - 0.5) * 2.4,
              maxLife: 0.58,
              opacity: 0.9,
            },
          );
          const emA = Math.random() * Math.PI * 2;
          const emR = Math.random() * m.radius * 0.88;
          this.comicVfx.spawnSparkStreak(
            m.x + Math.cos(emA) * emR,
            0.25,
            m.z + Math.sin(emA) * emR,
            -Math.sin(emA) * 2.0,
            6.0 + Math.random() * 5.0,
            Math.cos(emA) * 2.0,
            0xffe45e,
            0xff4d1a,
            { maxLife: 0.42, thickness: 0.65, lengthMult: 0.95, gravity: -2.0 },
          );
        }
      }
      for (const [id, mv] of this.meteorMeshes) {
        if (!seenMeteors.has(id)) {
          this.scene.remove(mv.group);
          this.disposeTree(mv.group);
          this.meteorMeshes.delete(id);
        }
      }

      // Sync Multi-Layered Volumetric 3D Plasma Cannon Beams!
      const seenBeams = new Set<string>();
      for (const bm of snap.beams) {
        seenBeams.add(bm.id);
        let bv = this.beamMeshes.get(bm.id);
        if (!bv) {
          bv = this.createBeamMesh(bm);
          this.beamMeshes.set(bm.id, bv);
        }
        const frac = Math.max(0.05, bm.ttl / Math.max(0.01, bm.maxTtl));
        const harmonic = 1.0 + Math.sin(this.time * 58) * 0.14 + Math.cos(this.time * 89) * 0.08;
        const radScale = frac * 1.12;
        bv.group.scale.set(1, radScale, radScale);
        bv.coreMesh.scale.set(bv.width * harmonic, bv.length, bv.width * harmonic);
        bv.mantleMat.uniforms.uTime.value = this.time;
        bv.mantleMat.uniforms.uOpacity.value = Math.min(0.95, frac * 1.35);
        bv.tipDomeMat.uniforms.uTime.value = this.time;
        bv.tipDomeMat.uniforms.uOpacity.value = Math.min(0.94, frac * 1.4);

        // Rotate twin plasma helices & counter-rotate muzzle emitter rings
        bv.helixGroup.rotation.x += dt * 16;
        bv.muzzleCore.scale.setScalar(bv.width * 0.95 * harmonic);
        bv.muzzleRingA.rotation.x += dt * 11;
        bv.muzzleRingB.rotation.x -= dt * 15;
        bv.tipFlare.scale.setScalar(bv.width * (1.05 + Math.sin(this.time * 42) * 0.18));

        // Race 5 energy torus rings rapidly from muzzle -> tip!
        for (let r = 0; r < bv.rings.length; r++) {
          const t = (this.time * 4.8 + r / bv.rings.length) % 1;
          bv.rings[r].position.x = 0.7 + t * (bv.length - 0.9);
          bv.rings[r].scale.setScalar(bv.width * (0.85 + t * 0.32));
        }

        // Continuous tip spark fountain + dynamic PointLight illumination along beam!
        bv.sparkAccum += dt;
        if (bv.sparkAccum >= 0.032) {
          bv.sparkAccum = 0;
          const tipX = bm.x + Math.cos(bm.angle) * bm.length;
          const tipZ = bm.z + Math.sin(bm.angle) * bm.length;
          const backAng = bm.angle + Math.PI + (Math.random() - 0.5) * 1.5;
          const spd = 7 + Math.random() * 11;
          this.comicVfx.spawnSparkStreak(
            tipX,
            1.15 + (Math.random() - 0.5) * 0.5,
            tipZ,
            Math.cos(backAng) * spd,
            3.5 + Math.random() * 7.5,
            Math.sin(backAng) * spd,
            0xffffff,
            bv.colorHex,
            { maxLife: 0.28 + Math.random() * 0.18, thickness: 0.85, lengthMult: 1.15 },
          );
          const midDist = bm.length * (0.35 + ((this.time * 3.0) % 0.55));
          this.triggerImpactLight(
            bm.x + Math.cos(bm.angle) * midDist,
            2.1,
            bm.z + Math.sin(bm.angle) * midDist,
            bv.colorHex,
            38 * frac,
            0.16,
            true,
          );
        }
      }
      for (const [id, bv] of this.beamMeshes) {
        if (!seenBeams.has(id)) {
          this.scene.remove(bv.group);
          this.disposeTree(bv.group);
          this.beamMeshes.delete(id);
        }
      }

      // Sync Destructible Volatile Hazard Keg Barrels!
      const seenBarrels = new Set<string>();
      for (const bar of snap.destructibles) {
        seenBarrels.add(bar.id);
        let bv = this.barrelVisuals.get(bar.id);
        if (!bv) {
          bv = this.createBarrelVisual(bar);
          this.barrelVisuals.set(bar.id, bv);
        }
        const alive = bar.respawnTimer <= 0;
        bv.body.visible = alive;
        bv.ghostRing.visible = !alive;
        bv.fuseRing.visible = alive && bar.fuseTimer > 0;
        if (alive) {
          if (bar.fuseTimer > 0) {
            const flash = Math.sin(this.time * 38) > 0;
            bv.bodyMat.emissive.setHex(flash ? 0xff4d4d : 0xffe45e);
            bv.bodyMat.emissiveIntensity = flash ? 1.45 : 0.65;
            bv.coreBandMat.emissiveIntensity = flash ? 3.4 : 2.1;
            bv.capMat.emissiveIntensity = flash ? 3.6 : 2.2;
            const pulse = 1 + Math.sin(this.time * 32) * 0.14;
            bv.body.scale.set(pulse, pulse, pulse);
            bv.fuseDiscMat.uniforms.uTime.value = this.time;
            bv.fuseDiscMat.uniforms.uOpacity.value = flash ? 0.56 : 0.30;
            bv.fuseTorusMat.emissiveIntensity = flash ? 3.2 : 1.9;
            // Rapid sizzling fuse sparks + smoke wisps!
            bv.sparkAccum += dt;
            if (bv.sparkAccum >= 0.045) {
              bv.sparkAccum = 0;
              const sa = Math.random() * Math.PI * 2;
              this.comicVfx.spawnSparkStreak(
                bar.x,
                2.05,
                bar.z,
                Math.cos(sa) * (3.5 + Math.random() * 4.5),
                5.5 + Math.random() * 5.0,
                Math.sin(sa) * (3.5 + Math.random() * 4.5),
                0xfff8cc,
                0xff5a12,
                { maxLife: 0.28, thickness: 0.65, lengthMult: 0.85 },
              );
            }
          } else if (bar.hp < bar.maxHp) {
            const warnPulse = 0.5 + 0.5 * Math.sin(this.time * 14);
            bv.bodyMat.emissive.setHex(0xff6b00);
            bv.bodyMat.emissiveIntensity = 0.35 + warnPulse * 0.35;
            bv.coreBandMat.emissiveIntensity = 2.0 + warnPulse * 0.9;
            bv.capMat.emissiveIntensity = 2.2 + warnPulse * 0.8;
            bv.body.scale.setScalar(1);
            bv.body.rotation.z = Math.sin(this.time * 16) * 0.06;
            // Damaged sizzling sparks & subtle dark smoke wisps
            bv.sparkAccum += dt;
            if (bv.sparkAccum >= 0.14) {
              bv.sparkAccum = 0;
              const sa = Math.random() * Math.PI * 2;
              this.comicVfx.spawnSparkStreak(
                bar.x,
                2.0,
                bar.z,
                Math.cos(sa) * 3.0,
                4.2 + Math.random() * 3.0,
                Math.sin(sa) * 3.0,
                0xffe45e,
                0xff6b14,
                { maxLife: 0.24, thickness: 0.55, lengthMult: 0.72 },
              );
              this.comicVfx.spawnSmokePuff(bar.x, 2.05, bar.z, {
                color: 0x4b4854,
                endColor: 0x2e2c35,
                scale: 0.18,
                endScale: 0.56,
                vy: 1.8,
                maxLife: 0.52,
                opacity: 0.62,
              });
            }
          } else {
            bv.bodyMat.emissive.setHex(0x000000);
            bv.bodyMat.emissiveIntensity = 0;
            bv.coreBandMat.emissiveIntensity = 1.45 + Math.sin(this.time * 3.8 + bar.x) * 0.35;
            bv.capMat.emissiveIntensity = 1.85 + Math.sin(this.time * 3.8 + bar.x) * 0.35;
            bv.body.scale.setScalar(1);
            bv.body.rotation.z = 0;
          }
        }
      }
      for (const [id, bv] of this.barrelVisuals) {
        if (!seenBarrels.has(id)) {
          this.scene.remove(bv.group);
          this.disposeTree(bv.group);
          this.barrelVisuals.delete(id);
        }
      }

      // Sync On-Field Cartoon Banana Peel Traps!
      const seenTraps = new Set<string>();
      for (const tr of snap.traps) {
        seenTraps.add(tr.id);
        let mesh = this.trapMeshes.get(tr.id);
        if (!mesh) {
          mesh = this.createBananaTrapMesh();
          this.trapMeshes.set(tr.id, mesh);
        }
        mesh.position.set(tr.x, 0, tr.z);
        mesh.rotation.y = Math.sin(this.time * 2 + tr.x) * 0.08;
      }
      for (const [id, mesh] of this.trapMeshes) {
        if (!seenTraps.has(id)) {
          this.scene.remove(mesh);
          this.disposeTree(mesh);
          this.trapMeshes.delete(id);
        }
      }

      // Sync Quirky Cartoon Heroes!
      const seenPlayers = new Set<string>();
      let localPlayer: PlayerState | undefined;
      let activeMagnetPlayer: PlayerState | undefined;
      for (const p of snap.players) {
        seenPlayers.add(p.id);
        if (p.id === localPlayerId) localPlayer = p;
        if (p.magnetTimer > 0 && p.koTimer <= 0) activeMagnetPlayer = p;

        let vis = this.playerVisuals.get(p.id);
        if (!vis || vis.hero !== p.hero || vis.hat !== p.hat || vis.team !== p.team) {
          if (vis) {
            this.scene.remove(vis.root);
            this.scene.remove(vis.telegraphCircle);
            this.disposeTree(vis.root);
            this.disposeTree(vis.telegraphCircle);
          }
          vis = this.createPlayerVisual(p);
          this.playerVisuals.set(p.id, vis);
        }

        vis.root.position.set(p.x, p.y, p.z);
        animateCartoonHeroRig(vis.heroRig, p, dt, this.time, isCelebrating);

        // Clear Weapon-Specific Telegraphed Danger Hint so opps have a crisp dodge window!
        const winding = p.specialWindupTimer > 0 && p.koTimer <= 0;
        const usesCircle = p.equippedSuper === 'meteor_volley' || p.equippedSuper === 'gravity_hammer';
        vis.telegraphLane.visible = winding && !usesCircle;
        vis.telegraphCircle.visible = winding && usesCircle;

        if (winding) {
          const prog = 1 - p.specialWindupTimer / Math.max(0.05, p.specialWindupMax);
          const flash = Math.sin(this.time * 36) > 0;
          if (usesCircle) {
            const cx = p.equippedSuper === 'meteor_volley' ? p.specialTargetX : p.x + Math.cos(p.specialAim) * 3.5;
            const cz = p.equippedSuper === 'meteor_volley' ? p.specialTargetZ : p.z + Math.sin(p.specialAim) * 3.5;
            const rad = p.equippedSuper === 'meteor_volley' ? 5.4 : 6.6;
            vis.telegraphCircle.position.set(cx, 0.09, cz);
            vis.telegraphCircle.scale.setScalar(rad);
            vis.telegraphCircleMat.color.setHex(p.equippedSuper === 'gravity_hammer' ? 0xa855f7 : 0xff4500);
            vis.telegraphCircleMat.opacity = flash ? 0.38 : 0.2;
          } else {
            vis.telegraphLane.rotation.y = -p.specialAim;
            const lenScale = p.equippedSuper === 'spring_uppercut' ? 0.37 : p.equippedSuper === 'boomerang_disc' ? 0.68 : 1.0;
            vis.telegraphLane.scale.set(lenScale, 1, 1);
            const laneCol =
              p.equippedSuper === 'freeze_cannon' ? 0x38bdf8
                : p.equippedSuper === 'boomerang_disc' ? 0xd946ef
                  : p.equippedSuper === 'twin_blasters' ? 0x06b6d4
                    : 0xff3b3b;
            vis.telegraphOuterMat.color.setHex(laneCol);
            vis.telegraphInnerMat.color.setHex(flash ? 0xffef5a : laneCol);
            vis.telegraphOrb.scale.setScalar(0.55 + prog * 1.35);
          }
        }

        const isLocal = p.id === localPlayerId;
        if (p.koTimer > 0) {
          vis.dizzyRing.visible = false;
          vis.teamRing.visible = false;
          vis.localRing.visible = false;
          vis.poiseArc.visible = false;
          vis.aimArrow.visible = false;

          if (p.koCause === 'ice') {
            // Instant crystalline shatter pop — hero vanishes into 3D ice shards & floating KO soul!
            vis.root.visible = p.koAge < 0.05;
          } else if (p.koCause === 'launch') {
            // Smash Bros Sky Star-KO: rockets skyward spinning smaller, then pops in a cartoon "PING! ★"!
            if (p.koAge < 0.78) {
              vis.root.visible = true;
              const shrink = Math.max(0.16, 1 - p.koAge * 1.05);
              vis.bodyPivot.scale.setScalar(shrink);
              vis.bodyPivot.rotation.set(p.tumbleSpin * 0.9, -p.aim + p.tumbleSpin * 0.7, p.tumbleSpin);
              vis.trailAccum += dt;
              if (vis.trailAccum > 0.045) {
                vis.trailAccum = 0;
                this.comicVfx.spawnSpeedStreak(p.x, p.y, p.z, Math.atan2(p.vz, p.vx), 0xffe45e);
              }
            } else {
              vis.root.visible = false;
              if (!vis.koPingFired) {
                vis.koPingFired = true;
                this.comicVfx.spawnSkyStarPing(p.x, Math.min(13.5, Math.max(8.5, p.y)), p.z, 0xffe45e);
              }
            }
          } else if (p.koCause === 'beam') {
            // High-voltage electric zap-flicker lock, then tumble & pop into winged KO soul!
            if (p.koAge < 0.26) {
              vis.root.visible = true;
              vis.root.position.x = p.x + (Math.random() - 0.5) * 0.34;
              vis.root.position.z = p.z + (Math.random() - 0.5) * 0.34;
              vis.bodyPivot.rotation.set(0, -p.aim, (Math.random() - 0.5) * 0.22);
              vis.bodyPivot.scale.setScalar(1.04);
            } else if (p.koAge < 0.76) {
              vis.root.visible = true;
              vis.bodyPivot.scale.setScalar(Math.max(0.25, 1 - (p.koAge - 0.26) * 1.4));
              vis.bodyPivot.rotation.set(p.tumbleSpin * 0.7, -p.aim, p.tumbleSpin);
            } else {
              vis.root.visible = false;
            }
          } else {
            // Blast / Slash KO: dramatic short tumble, then cleanly pops out (winged KO soul already rising!)
            if (p.koAge < 0.78) {
              vis.root.visible = true;
              const fadeSc = p.koAge > 0.55 ? Math.max(0.2, 1 - (p.koAge - 0.55) * 3.4) : 1;
              vis.bodyPivot.scale.setScalar(fadeSc);
              vis.bodyPivot.rotation.set(p.y > 0.2 ? p.tumbleSpin * 0.65 : Math.PI * 0.45, -p.aim, p.y > 0.2 ? p.tumbleSpin : 0);
            } else {
              vis.root.visible = false;
            }
          }
        } else if (p.stumbleTimer > 0) {
          vis.root.visible = true;
          vis.koPingFired = false;
          vis.bodyPivot.scale.setScalar(1);
          vis.bodyPivot.rotation.set(
            p.y > 0.2 ? p.tumbleSpin * 0.65 : 0,
            -p.aim,
            p.y > 0.2 ? p.tumbleSpin : 0,
          );
          vis.dizzyRing.visible = true;
          vis.dizzyRing.rotation.y = this.time * 7.5;
          vis.teamRing.visible = false;
          vis.localRing.visible = false;
          vis.poiseArc.visible = false;
          vis.aimArrow.visible = false;
        } else {
          vis.root.visible = true;
          vis.koPingFired = false;
          vis.bodyPivot.rotation.set(0, -p.aim, 0);
          const squash = p.chargeTime > 0 ? 1 - p.chargeTime * 0.16 : 1;
          vis.bodyPivot.scale.set(1 / Math.sqrt(squash), squash, 1 / Math.sqrt(squash));
          vis.dizzyRing.visible = false;
          vis.teamRing.visible = !isLocal;
          vis.localRing.visible = isLocal;
          if (isLocal && typeof vis.localRing.userData?.update === 'function') {
            vis.localRing.userData.update(this.time);
          } else if (!isLocal && typeof vis.teamRing.userData?.update === 'function') {
            vis.teamRing.userData.update(this.time);
          }

          // Live motion accents: Slide grass-blade chips & Turbo Sprint speed streaks (ZERO fog/dust!)
          if (p.slideTimer > 0) {
            vis.trailAccum += dt;
            if (vis.trailAccum > 0.11) {
              vis.trailAccum = 0;
              this.comicVfx.spawnGrassChips(p.x, p.z, p.aim, 4);
            }
          } else if (p.isSprinting && Math.hypot(p.vx, p.vz) > 6) {
            vis.trailAccum += dt;
            if (vis.trailAccum > 0.085) {
              vis.trailAccum = 0;
              this.comicVfx.spawnSpeedStreak(p.x, p.y, p.z, p.aim, 0xffe45e);
            }
          } else {
            vis.trailAccum = 0;
          }

          const pf = p.poise / Math.max(1, p.maxPoise);
          vis.poiseArc.visible = pf < 0.92;
          (vis.poiseArc.material as THREE.MeshBasicMaterial).color.setHex(
            pf > 0.55 ? 0x4ade80 : pf > 0.28 ? 0xfacc15 : 0xef4444,
          );
          vis.aimArrow.visible = isLocal;
          if (isLocal) {
            vis.aimArrow.rotation.y = -p.aim;
            const cFrac = Math.min(1, p.chargeTime / 0.75);
            vis.aimArrow.scale.set(1 + cFrac * 1.9, 1, 1 + cFrac * 0.55);
            vis.aimArrowMat.color.setHex(
              cFrac > 0.75 ? 0xff5a1f : cFrac > 0.35 ? 0xfacc15 : 0xffe45e,
            );
          }
        }

        vis.shieldDome.visible = p.shieldTimer > 0;
        if (vis.shieldDome.visible) {
          if (typeof vis.shieldDome.userData?.update === 'function') {
            vis.shieldDome.userData.update(this.time);
          } else {
            vis.shieldDome.rotation.y = this.time * 4;
          }
        }
        vis.magnetAura.visible = p.magnetTimer > 0;
        if (vis.magnetAura.visible) {
          const pulse = 0.85 + Math.sin(this.time * 12) * 0.22;
          vis.magnetAura.scale.setScalar(pulse);
        }
        vis.shadow.position.y = -p.y + 0.035;
        vis.shadow.scale.setScalar(Math.max(0.45, 1 - p.y * 0.07));
      }

      // Highlight open teammate for Smart Pass (K / RMB)!
      if (localPlayer?.passTargetId) {
        const tm = snap.players.find((pl) => pl.id === localPlayer!.passTargetId);
        if (tm) {
          this.passTargetRing.visible = true;
          this.passTargetRing.position.set(tm.x, 0, tm.z);
          const sc = 0.95 + Math.sin(this.time * 10) * 0.1;
          this.passTargetRing.scale.set(sc, 1, sc);
        } else {
          this.passTargetRing.visible = false;
        }
      } else {
        this.passTargetRing.visible = false;
      }

      // Live Magnetic Beam connecting active Magnet Ball player -> soccer ball!
      if (activeMagnetPlayer && snap.ball.holderId !== activeMagnetPlayer.id) {
        const dx = snap.ball.x - activeMagnetPlayer.x;
        const dz = snap.ball.z - activeMagnetPlayer.z;
        const dist = Math.hypot(dx, dz);
        if (dist > 0.5 && dist < 13) {
          this.magnetBeamMesh.visible = true;
          this.magnetBeamMesh.position.set(
            (activeMagnetPlayer.x + snap.ball.x) / 2,
            1.1,
            (activeMagnetPlayer.z + snap.ball.z) / 2,
          );
          this.magnetBeamMesh.scale.set(1, dist, 1);
          this.magnetBeamMesh.rotation.set(0, -Math.atan2(dz, dx), Math.PI / 2);
          this.magnetBeamMat.color.setHex(Math.sin(this.time * 32) > 0 ? 0x38bdf8 : 0xf472b6);
        } else {
          this.magnetBeamMesh.visible = false;
        }
      } else {
        this.magnetBeamMesh.visible = false;
      }

      for (const [id, vis] of this.playerVisuals) {
        if (!seenPlayers.has(id)) {
          this.scene.remove(vis.root);
          this.scene.remove(vis.telegraphCircle);
          this.disposeTree(vis.root);
          this.disposeTree(vis.telegraphCircle);
          this.playerVisuals.delete(id);
        }
      }

      // Sync Soccer Ball & Special Shots
      const b = snap.ball;
      this.ballGroup.position.set(b.x, b.y, b.z);
      const bSpeed = Math.hypot(b.vx, b.vz);
      if (bSpeed > 0.2) {
        this.ballCore.rotation.z -= b.vx * dt * 1.4;
        this.ballCore.rotation.x += b.vz * dt * 1.4;
        const moveA = Math.atan2(b.vz, b.vx);
        this.ballPhoenix.rotation.y = -moveA;
        this.ballFish.rotation.y = -moveA;
      }

      const flap = Math.sin(this.time * 18) * 0.55;
      this.phoenixWingL.rotation.x = flap;
      this.phoenixWingR.rotation.x = -flap;
      this.ballBanana.rotation.z += dt * 12;
      this.ballBoulder.rotation.x += dt * 6;
      this.ballBoulder.rotation.z -= dt * 5;

      this.ballCore.visible = b.special !== 'bouldo';
      this.ballPhoenix.visible = b.special === 'blaze';
      this.ballBoulder.visible = b.special === 'bouldo';
      this.ballBanana.visible = b.special === 'zappy';
      this.ballFish.visible = b.special === 'finley';

      const glMat = this.ballGlow.material as THREE.MeshBasicMaterial;
      if (b.bank > 0 || b.special) {
        glMat.color.setHex(b.special === 'blaze' ? 0xff922b : BANK_COLORS[b.bank] || 0xffe14a);
        glMat.opacity = 0.34 + b.bank * 0.1;
      } else {
        glMat.opacity = 0;
      }

      this.ballShadow.position.set(b.x, 0.04, b.z);
      this.ballShadow.scale.setScalar(Math.max(0.45, (b.r / 0.62) * (1 - b.y * 0.06)));
      const effectiveBank = b.magnetTeam >= 0 ? 3 : b.bank;
      this.updateBallRibbon(b.x, b.y, b.z, bSpeed, effectiveBank, b.special);

      // Sync Banana Split Decoys (glossy PBR)
      while (this.decoyMeshes.length < snap.decoys.length) {
        const dm = new THREE.Mesh(
          new THREE.TorusGeometry(0.48, 0.16, 12, 18, Math.PI * 1.15),
          this.makePropPbrMat(0xffe03d, { roughness: 0.24, metalness: 0.04, clearcoat: 0.82 }),
        );
        dm.rotation.x = Math.PI / 2;
        dm.castShadow = true;
        this.scene.add(dm);
        this.decoyMeshes.push(dm);
      }
      for (let i = 0; i < this.decoyMeshes.length; i++) {
        const d = snap.decoys[i];
        const dm = this.decoyMeshes[i];
        if (d) {
          dm.visible = true;
          dm.position.set(d.x, d.y, d.z);
          dm.rotation.z += dt * 14;
        } else {
          dm.visible = false;
        }
      }

      // Smooth Broadcast Follow Camera (shows spacious pitch + full bleachers, bunting, clubhouse & live scoreboard!)
      if (orbitMenu) {
        const panX = Math.sin(this.time * 0.22) * 14;
        this.camera.position.set(panX, 24.5, 32.5);
        this.camera.lookAt(panX * 0.85, 0.4, -5.2);
      } else {
        const focusX = localPlayer ? b.x * 0.56 + localPlayer.x * 0.44 : b.x;
        const focusZ = localPlayer ? b.z * 0.45 + localPlayer.z * 0.55 : b.z;
        const tx = Math.max(-17.5, Math.min(17.5, focusX));
        const tz = Math.max(-6.8, Math.min(3.5, focusZ * 0.42 - 3.6));
        this.smoothCamTarget.x += (tx - this.smoothCamTarget.x) * Math.min(1, dt * 4.5);
        this.smoothCamTarget.z += (tz - this.smoothCamTarget.z) * Math.min(1, dt * 4.5);
        const sx = (Math.random() - 0.5) * this.shake;
        const sy = (Math.random() - 0.5) * this.shake;
        this.camera.position.set(
          this.smoothCamTarget.x + sx,
          this.cameraHeight + sy,
          this.smoothCamTarget.z + this.cameraDist,
        );
        this.camera.lookAt(this.smoothCamTarget.x, 0.4, this.smoothCamTarget.z);
      }
    }

    // Update Pooled Dynamic Impact PointLights
    for (let i = 0; i < this.impactLights.length; i++) {
      const slot = this.impactLights[i];
      if (slot.duration > 0) {
        slot.age += dt;
        if (slot.age >= slot.duration) {
          slot.light.intensity = 0;
          slot.duration = 0;
          slot.isBeam = false;
        } else {
          const p = slot.age / slot.duration;
          slot.light.intensity = slot.peakIntensity * Math.pow(1 - p, 1.85);
        }
      }
    }

    // Update Volumetric 3D Shockwave Domes, Beveled Energy Torus Rings & Electric Arcs
    for (let i = this.shockwaves.length - 1; i >= 0; i--) {
      const sw = this.shockwaves[i];
      sw.age += dt;
      if (sw.age >= sw.maxLife) {
        this.scene.remove(sw.group);
        this.disposeTree(sw.group);
        this.shockwaves.splice(i, 1);
        continue;
      }
      const p = sw.age / sw.maxLife;
      const eased = 1 - Math.pow(1 - p, 2.2);
      const r = 0.65 + eased * sw.maxRadius;
      sw.group.rotation.y += dt * 4.5;

      sw.torusMesh.scale.set(r, r, Math.max(0.22, (1 - p * 0.72) * 0.85));
      sw.torusMat.opacity = Math.max(0, (1 - p) * 0.96);
      sw.torusMat.emissiveIntensity = 2.55 * Math.max(0, 1 - p * 0.75);

      sw.domeMesh.scale.setScalar(r * 0.88);
      sw.domeMat.uniforms.uTime.value = sw.age;
      sw.domeMat.uniforms.uOpacity.value = Math.max(0, Math.pow(1 - p, 1.3) * 0.78);

      sw.waveMesh.scale.setScalar(r * 1.12);
      sw.waveMat.opacity = Math.max(0, (1 - p) * 0.62);

      for (const b of sw.bolts) {
        b.scale.setScalar(r);
        const bm = b.material as THREE.MeshStandardMaterial;
        bm.opacity = Math.random() > 0.16 ? Math.max(0, 1 - p * 0.88) : 0.18;
      }
    }

    // Update Volumetric 3D PBR VFX (explosions, smoke plumes, spark streaks, decals, slashes, crystals, confetti, spirits!)
    this.comicVfx.update(dt, this.camera);
    this.atmosphere.update(this.time);

    this.renderer.info.reset();
    this.composer.render();

    const activeMatch = !orbitMenu && !!snap && snap.phase === 'playing';
    this.quality.sample(dt, activeMatch, this.renderer.info.render, this.renderer.info.memory);
  }
}
