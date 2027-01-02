import * as THREE from 'three';
import type { BiomeId } from '@bumper/shared';

type DecalKind = 'crater' | 'crack' | 'frost';
export type VfxQualityLevel = 'high' | 'medium' | 'low';

export interface ExplosionOptions {
  scale?: number;
  coreColor?: number;
  fireColor?: number;
  emberColor?: number;
  smokeColor?: number;
  debrisKind?: 'barrel' | 'meteor' | 'rocket' | 'blast' | 'cryo';
  scorchRadius?: number;
}

export interface SmokePuffOptions {
  color?: number;
  emissive?: number;
  emissiveIntensity?: number;
  endColor?: number;
  scale?: number;
  endScale?: number;
  vx?: number;
  vy?: number;
  vz?: number;
  maxLife?: number;
  opacity?: number;
}

export interface FresnelMaterialOptions {
  coreColor: number;
  rimColor: number;
  opacity?: number;
  fresnelPow?: number;
  intensity?: number;
  rippleFreq?: number;
  bottomFade?: boolean;
  side?: THREE.Side;
  blending?: THREE.Blending;
}

interface GroundDecal {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  age: number;
  maxLife: number;
  targetScale: number;
}

interface VolumetricBurstFx {
  group: THREE.Group;
  coreMesh: THREE.Mesh;
  coreMat: THREE.MeshStandardMaterial;
  domeMesh: THREE.Mesh;
  domeMat: THREE.ShaderMaterial;
  ringMesh: THREE.Mesh;
  ringMat: THREE.MeshStandardMaterial;
  age: number;
  maxLife: number;
  maxScale: number;
}

interface SmokePuffFx {
  mesh: THREE.Mesh;
  mat: THREE.MeshStandardMaterial;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
  rz: number;
  drag: number;
  buoyancy: number;
  startScale: number;
  peakScale: number;
  startColor: THREE.Color;
  midColor: THREE.Color;
  endColor: THREE.Color;
  emissiveColor: THREE.Color;
  startEmissive: number;
  baseOpacity: number;
  age: number;
  maxLife: number;
  isFireball: boolean;
}

interface BlastDomeFx {
  group: THREE.Group;
  domeMesh: THREE.Mesh;
  domeMat: THREE.ShaderMaterial;
  coreMesh: THREE.Mesh;
  coreMat: THREE.MeshStandardMaterial;
  torusMesh: THREE.Mesh;
  torusMat: THREE.MeshStandardMaterial;
  waveMesh: THREE.Mesh;
  waveMat: THREE.MeshBasicMaterial;
  age: number;
  maxLife: number;
  scale: number;
}

interface SparkStreakFx {
  mesh: THREE.Mesh;
  mat: THREE.MeshStandardMaterial;
  vx: number;
  vy: number;
  vz: number;
  gravity: number;
  bounce: number;
  startColor: THREE.Color;
  endColor: THREE.Color;
  thickness: number;
  lengthMult: number;
  age: number;
  maxLife: number;
}

interface KickRingFx {
  group: THREE.Group;
  outerRing: THREE.Mesh;
  innerRing: THREE.Mesh;
  outerMat: THREE.MeshStandardMaterial;
  innerMat: THREE.MeshStandardMaterial;
  shellMesh: THREE.Mesh;
  shellMat: THREE.ShaderMaterial;
  vx: number;
  vz: number;
  age: number;
  maxLife: number;
  maxScale: number;
}

interface SlashArcFx {
  group: THREE.Group;
  bladeMat: THREE.ShaderMaterial;
  coreMat: THREE.MeshStandardMaterial;
  trailMat: THREE.MeshStandardMaterial;
  age: number;
  maxLife: number;
  startYaw: number;
  sweep: number;
  baseScale: number;
}

interface ShardFx {
  mesh: THREE.Mesh;
  mat: THREE.MeshStandardMaterial | THREE.MeshPhysicalMaterial;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
  rz: number;
  gravity: number;
  bounce: number;
  flutter: number;
  age: number;
  maxLife: number;
  baseScaleX: number;
  baseScaleY: number;
  baseScaleZ: number;
  alignToVelocity?: boolean;
}

interface ElectricPillarFx {
  group: THREE.Group;
  columnMat: THREE.ShaderMaterial;
  mats: THREE.Material[];
  rings: THREE.Mesh[];
  age: number;
  maxLife: number;
}

interface SkyStarPingFx {
  group: THREE.Group;
  coreStar: THREE.Group;
  haloDome: THREE.Mesh;
  haloMat: THREE.ShaderMaterial;
  ring: THREE.Mesh;
  mats: THREE.Material[];
  age: number;
  maxLife: number;
}

interface KoSoulFx {
  group: THREE.Group;
  wingL: THREE.Mesh;
  wingR: THREE.Mesh;
  shellMat: THREE.ShaderMaterial;
  mats: THREE.Material[];
  baseX: number;
  baseZ: number;
  phase: number;
  wispAccum: number;
  age: number;
  maxLife: number;
}

interface AfterimageFx {
  group: THREE.Group;
  mat: THREE.ShaderMaterial;
  age: number;
  maxLife: number;
}

interface PickupSparkleFx {
  group: THREE.Group;
  ring: THREE.Mesh;
  glowDisc: THREE.Mesh;
  crystals: THREE.Mesh[];
  mats: THREE.Material[];
  age: number;
  maxLife: number;
}

// =========================================================
// SHARED PROCEDURAL TEXTURES & SHADER FACTORIES
// =========================================================

let cachedAuraGlowTex: THREE.CanvasTexture | null = null;
let cachedBlastWaveTex: THREE.CanvasTexture | null = null;
let cachedRingUnitTorus: THREE.TorusGeometry | null = null;
let cachedRingInnerTorus: THREE.TorusGeometry | null = null;
let cachedRingPlane: THREE.PlaneGeometry | null = null;

function markNoAo(obj: THREE.Object3D): void {
  obj.userData.noAo = true;
  obj.traverse((child) => {
    child.userData.noAo = true;
    const m = child as THREE.Mesh;
    if (m.isMesh) {
      m.castShadow = false;
    }
  });
}

function markShared<T extends THREE.BufferGeometry>(geo: T): T {
  geo.userData.shared = true;
  geo.userData.keep = true;
  return geo;
}

function markSharedTex<T extends THREE.Texture>(tex: T): T {
  tex.userData.shared = true;
  tex.userData.keep = true;
  return tex;
}

function getAuraGlowTexture(): THREE.CanvasTexture {
  if (cachedAuraGlowTex) return cachedAuraGlowTex;
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(64, 64, 4, 64, 64, 62);
  grad.addColorStop(0.0, 'rgba(255, 255, 255, 0.50)');
  grad.addColorStop(0.38, 'rgba(255, 255, 255, 0.24)');
  grad.addColorStop(0.72, 'rgba(255, 255, 255, 0.08)');
  grad.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  const tex = markSharedTex(new THREE.CanvasTexture(c));
  tex.colorSpace = THREE.SRGBColorSpace;
  cachedAuraGlowTex = tex;
  return tex;
}

export function getBlastWaveTexture(): THREE.CanvasTexture {
  if (cachedBlastWaveTex) return cachedBlastWaveTex;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const g = c.getContext('2d')!;
  const cx = 128;
  const cy = 128;
  const grad = g.createRadialGradient(cx, cy, 56, cx, cy, 126);
  grad.addColorStop(0.0, 'rgba(255, 245, 224, 0.0)');
  grad.addColorStop(0.45, 'rgba(255, 232, 198, 0.26)');
  grad.addColorStop(0.74, 'rgba(255, 242, 220, 0.72)');
  grad.addColorStop(0.88, 'rgba(255, 220, 175, 0.35)');
  grad.addColorStop(1.0, 'rgba(255, 220, 175, 0.0)');
  g.fillStyle = grad;
  g.beginPath();
  g.arc(cx, cy, 126, 0, Math.PI * 2);
  g.fill();

  // Subtle organic radial dust/turf-scuff streaks around blast rim
  g.strokeStyle = 'rgba(255, 244, 226, 0.24)';
  g.lineCap = 'round';
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2 + (i % 3) * 0.05;
    const r0 = 76 + (i % 4) * 5;
    const r1 = 112 + (i % 3) * 5;
    g.lineWidth = i % 2 === 0 ? 5.5 : 3.2;
    g.beginPath();
    g.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
    g.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
    g.stroke();
  }

  const tex = markSharedTex(new THREE.CanvasTexture(c));
  tex.colorSpace = THREE.SRGBColorSpace;
  cachedBlastWaveTex = tex;
  return tex;
}

/**
 * Reusable volumetric Fresnel energy shell ShaderMaterial (used for explosion blast domes,
 * shockwaves, projectile ion shells, muzzle flares, and spirit wisps).
 */
export function createFresnelBlastMaterial(opts: FresnelMaterialOptions): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uCoreColor: { value: new THREE.Color(opts.coreColor) },
      uRimColor: { value: new THREE.Color(opts.rimColor) },
      uOpacity: { value: opts.opacity ?? 0.9 },
      uTime: { value: 0 },
      uFresnelPow: { value: opts.fresnelPow ?? 2.1 },
      uIntensity: { value: opts.intensity ?? 2.1 },
      uRippleFreq: { value: opts.rippleFreq ?? 12.0 },
      uBottomFade: { value: opts.bottomFade ? 1.0 : 0.0 },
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
      uniform vec3 uCoreColor;
      uniform vec3 uRimColor;
      uniform float uOpacity;
      uniform float uTime;
      uniform float uFresnelPow;
      uniform float uIntensity;
      uniform float uRippleFreq;
      uniform float uBottomFade;
      varying vec3 vNormalView;
      varying vec3 vViewDir;
      varying vec3 vLocalPos;
      void main() {
        float ndotv = clamp(abs(dot(normalize(vNormalView), normalize(vViewDir))), 0.0, 1.0);
        float fresnel = pow(max(0.0001, 1.0 - ndotv), uFresnelPow);
        float ripple = 0.87 + 0.13 * sin(vLocalPos.y * uRippleFreq - uTime * 18.0 + sin(vLocalPos.x * 5.0) * 1.1);
        float skirt = uBottomFade > 0.5 ? smoothstep(0.0, 0.24, vLocalPos.y + 0.06) : 1.0;
        vec3 col = mix(uCoreColor, uRimColor, fresnel) * uIntensity * ripple;
        float alpha = clamp((0.10 + fresnel * 0.90) * uOpacity * skirt, 0.0, 1.0);
        gl_FragColor = vec4(col, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: opts.blending ?? THREE.AdditiveBlending,
    side: opts.side ?? THREE.DoubleSide,
  });
}

function createSlashShaderMaterial(colorHex: number): THREE.ShaderMaterial {
  const edge = new THREE.Color(colorHex);
  const core = edge.clone().lerp(new THREE.Color(0xffffff), 0.72);
  return new THREE.ShaderMaterial({
    uniforms: {
      uEdgeColor: { value: edge },
      uCoreColor: { value: core },
      uOpacity: { value: 0.96 },
      uTime: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uEdgeColor;
      uniform vec3 uCoreColor;
      uniform float uOpacity;
      uniform float uTime;
      varying vec2 vUv;
      void main() {
        // vUv.x = 0 (trailing tail) -> 1 (leading tip); vUv.y = 0 (inner) -> 1 (outer razor edge)
        float tipMask = smoothstep(0.0, 0.32, vUv.x) * smoothstep(1.0, 0.88, vUv.x);
        float radialMask = smoothstep(0.0, 0.30, vUv.y) * smoothstep(1.0, 0.90, vUv.y);
        float razor = pow(max(0.0001, vUv.y), 2.8);
        float streak = 0.84 + 0.16 * sin(vUv.x * 24.0 - uTime * 36.0 + vUv.y * 8.0);
        vec3 col = mix(uEdgeColor, uCoreColor, razor) * (1.8 + razor * 1.6) * streak;
        float alpha = clamp(tipMask * radialMask * (0.45 + 0.55 * razor) * uOpacity, 0.0, 1.0);
        gl_FragColor = vec4(col, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
}

function createPlasmaColumnShaderMaterial(colorHex: number): THREE.ShaderMaterial {
  const edge = new THREE.Color(colorHex);
  const core = new THREE.Color(0xffffff);
  return new THREE.ShaderMaterial({
    uniforms: {
      uEdgeColor: { value: edge },
      uCoreColor: { value: core },
      uOpacity: { value: 0.92 },
      uTime: { value: 0 },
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
      uniform vec3 uEdgeColor;
      uniform vec3 uCoreColor;
      uniform float uOpacity;
      uniform float uTime;
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewDir;
      void main() {
        float ndotv = clamp(abs(dot(normalize(vNormalView), normalize(vViewDir))), 0.0, 1.0);
        float a = vUv.x * 6.2831853;
        float w1 = sin(a * 4.0 + vUv.y * 14.0 - uTime * 28.0) * 0.5 + 0.5;
        float w2 = cos(a * 6.0 - vUv.y * 20.0 - uTime * 36.0) * 0.5 + 0.5;
        float energy = w1 * 0.55 + w2 * 0.45;
        float softEdge = smoothstep(0.0, 0.55, ndotv);
        float topFade = smoothstep(1.0, 0.62, vUv.y) * smoothstep(0.0, 0.08, vUv.y);
        float coreBoost = pow(max(0.0001, ndotv), 2.4);
        vec3 col = mix(uEdgeColor, uCoreColor, clamp(energy * 0.55 + coreBoost * 0.6, 0.0, 1.0)) * 2.5;
        float alpha = clamp(softEdge * topFade * (0.4 + 0.6 * energy) * uOpacity, 0.0, 1.0);
        gl_FragColor = vec4(col, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
}

function createHologramAfterimageMaterial(colorHex: number): THREE.ShaderMaterial {
  const base = new THREE.Color(colorHex);
  const rim = base.clone().lerp(new THREE.Color(0xffffff), 0.58);
  return new THREE.ShaderMaterial({
    uniforms: {
      uBaseColor: { value: base },
      uRimColor: { value: rim },
      uOpacity: { value: 0.72 },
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
      uniform vec3 uBaseColor;
      uniform vec3 uRimColor;
      uniform float uOpacity;
      uniform float uTime;
      varying vec3 vNormalView;
      varying vec3 vViewDir;
      varying vec3 vLocalPos;
      void main() {
        float ndotv = clamp(abs(dot(normalize(vNormalView), normalize(vViewDir))), 0.0, 1.0);
        float fresnel = pow(max(0.0001, 1.0 - ndotv), 1.85);
        float scan = 0.82 + 0.18 * sin(vLocalPos.y * 28.0 - uTime * 22.0);
        vec3 col = mix(uBaseColor, uRimColor, fresnel) * (1.45 + fresnel * 1.45) * scan;
        float alpha = clamp((0.18 + fresnel * 0.82) * uOpacity, 0.0, 1.0);
        gl_FragColor = vec4(col, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.FrontSide,
  });
}

// =========================================================
// VOLUMETRIC PBR GROUND RETICLE (ZERO COMIC INK!)
// =========================================================

/**
 * Builds a sleek, luminous volumetric PBR ground reticle with soft radial floor glow,
 * crisp beveled 3D outer energy torus, delicate elevated inner ring, and smooth floating
 * 3D beveled arc ticks with clean emissive falloff (userData.noAo = true, castShadow = false).
 */
export function buildConcentricRing(colorHex: number, isLocal: boolean): THREE.Group {
  if (!cachedRingUnitTorus) {
    cachedRingUnitTorus = markShared(new THREE.TorusGeometry(1.0, 0.048, 12, 48));
  }
  if (!cachedRingInnerTorus) {
    cachedRingInnerTorus = markShared(new THREE.TorusGeometry(1.0, 0.032, 10, 44));
  }
  if (!cachedRingPlane) {
    cachedRingPlane = markShared(new THREE.PlaneGeometry(1, 1));
  }

  const group = new THREE.Group();
  group.name = isLocal ? 'ConcentricRingLocal' : 'ConcentricRingTeam';
  group.position.y = 0.045;

  const baseColor = new THREE.Color(colorHex);
  const coreColor = baseColor.clone().lerp(new THREE.Color(0xffffff), isLocal ? 0.56 : 0.38);

  const innerR = isLocal ? 0.84 : 0.78;
  const outerR = isLocal ? 1.12 : 1.03;

  // 1. Soft radial floor glow halo (subtle additive energy falloff on pitch)
  const glowDisc = new THREE.Mesh(
    cachedRingPlane,
    new THREE.MeshBasicMaterial({
      map: getAuraGlowTexture(),
      color: baseColor,
      transparent: true,
      opacity: isLocal ? 0.42 : 0.24,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  );
  glowDisc.rotation.x = -Math.PI / 2;
  glowDisc.scale.setScalar(outerR * 2.55);
  glowDisc.position.y = 0.002;
  group.add(glowDisc);

  // 2. Crisp beveled glowing 3D outer energy torus (flattened slightly for grounded contact)
  const outerRing = new THREE.Mesh(
    cachedRingUnitTorus,
    new THREE.MeshStandardMaterial({
      color: coreColor,
      emissive: baseColor,
      emissiveIntensity: isLocal ? 1.95 : 1.25,
      roughness: 0.2,
      metalness: 0.35,
      transparent: true,
      opacity: isLocal ? 0.94 : 0.76,
      depthWrite: false,
    }),
  );
  outerRing.rotation.x = Math.PI / 2;
  outerRing.scale.set(outerR, outerR, isLocal ? 0.52 : 0.42);
  outerRing.position.y = 0.022;
  group.add(outerRing);

  // 3. Delicate elevated inner luminous halo ring
  const innerRing = new THREE.Mesh(
    cachedRingInnerTorus,
    new THREE.MeshStandardMaterial({
      color: coreColor,
      emissive: coreColor,
      emissiveIntensity: isLocal ? 1.85 : 1.15,
      roughness: 0.24,
      metalness: 0.2,
      transparent: true,
      opacity: isLocal ? 0.84 : 0.58,
      depthWrite: false,
    }),
  );
  innerRing.rotation.x = Math.PI / 2;
  innerRing.scale.set(innerR, innerR, 0.45);
  innerRing.position.y = 0.032;
  group.add(innerRing);

  // 4. Floating 3D beveled segmented arc ticks hovering smoothly outside the outer ring
  const tickRing = new THREE.Group();
  tickRing.name = 'tickRing';
  tickRing.position.y = 0.048;
  const segCount = isLocal ? 4 : 2;
  const arcSpan = isLocal ? Math.PI * 0.17 : Math.PI * 0.13;
  const tickR = outerR + (isLocal ? 0.16 : 0.12);
  const tickTube = isLocal ? 0.036 : 0.026;

  const tickMat = new THREE.MeshStandardMaterial({
    color: coreColor,
    emissive: baseColor,
    emissiveIntensity: isLocal ? 2.15 : 1.35,
    roughness: 0.18,
    metalness: 0.4,
    transparent: true,
    opacity: isLocal ? 0.94 : 0.72,
    depthWrite: false,
  });

  const sharedArcGeo = new THREE.TorusGeometry(tickR, tickTube, 8, 16, arcSpan);
  for (let i = 0; i < segCount; i++) {
    const startA = (i / segCount) * Math.PI * 2;
    const seg = new THREE.Mesh(sharedArcGeo, tickMat);
    seg.rotation.x = Math.PI / 2;
    seg.rotation.z = startA;
    seg.scale.set(1, 1, 0.55);
    tickRing.add(seg);
  }
  group.add(tickRing);

  group.userData.tickRing = tickRing;
  group.userData.update = (time: number) => {
    tickRing.rotation.y = time * (isLocal ? 1.55 : 0.78);
    tickRing.position.y = 0.048 + Math.sin(time * (isLocal ? 3.8 : 2.4)) * 0.014;
    if (isLocal) {
      const breath = 1.0 + Math.sin(time * 4.2) * 0.025;
      outerRing.scale.set(outerR * breath, outerR * breath, 0.52);
    }
  };
  markNoAo(group);
  return group;
}

// =========================================================
// VOLUMETRIC 3D STYLIZED PBR VFX MANAGER
// =========================================================

export class ComicVfxManager {
  private scene: THREE.Scene;
  private qualityLevel: VfxQualityLevel = 'high';
  private biome: BiomeId = 'meadow';

  private decals: GroundDecal[] = [];
  private starbursts: VolumetricBurstFx[] = [];
  private blastDomes: BlastDomeFx[] = [];
  private smokePuffs: SmokePuffFx[] = [];
  private sparkStreaks: SparkStreakFx[] = [];
  private kickRings: KickRingFx[] = [];
  private slashArcs: SlashArcFx[] = [];
  private shards: ShardFx[] = [];
  private electricPillars: ElectricPillarFx[] = [];
  private skyPings: SkyStarPingFx[] = [];
  private koSouls: KoSoulFx[] = [];
  private afterimages: AfterimageFx[] = [];
  private pickupBursts: PickupSparkleFx[] = [];

  private decalTextures: Record<DecalKind, THREE.CanvasTexture>;

  // Shared cached sculpted 3D geometries (userData.shared = true & userData.keep = true)
  private unitPlaneGeo = markShared(new THREE.PlaneGeometry(1, 1));
  private coreSphereGeo = markShared(new THREE.SphereGeometry(1, 18, 14));
  private blastDomeGeo = markShared(new THREE.SphereGeometry(1, 28, 16, 0, Math.PI * 2, 0, Math.PI * 0.56));
  private fullFresnelSphereGeo = markShared(new THREE.SphereGeometry(1, 22, 16));
  private sculptedPuffGeo: THREE.BufferGeometry;
  private shockTorusGeo = markShared(new THREE.TorusGeometry(1, 0.062, 12, 48));
  private blastWaveRingGeo = markShared(new THREE.PlaneGeometry(2.15, 2.15));
  private sparkStreakGeo: THREE.BufferGeometry;
  private kickOuterTorusGeo = markShared(new THREE.TorusGeometry(0.72, 0.075, 12, 36));
  private kickInnerTorusGeo = markShared(new THREE.TorusGeometry(0.56, 0.036, 10, 32));
  private kickShellGeo = markShared(new THREE.SphereGeometry(0.78, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.50));
  private slash3DGeo: THREE.BufferGeometry;
  private slashCoreGeo: THREE.BufferGeometry;
  private iceCrystalGeo: THREE.BufferGeometry;
  private debrisRockGeo: THREE.BufferGeometry;
  private barrelStaveGeo = markShared(new THREE.BoxGeometry(0.16, 0.58, 0.075));
  private grassBladeGeo: THREE.BufferGeometry;
  private dirtClodGeo = markShared(new THREE.DodecahedronGeometry(0.14, 1));
  private confettiFoilGeo = markShared(new THREE.PlaneGeometry(0.34, 0.19));
  private curledStreamerGeo: THREE.BufferGeometry;
  private crystalMoteGeo = markShared(new THREE.OctahedronGeometry(0.2, 0));
  private speedNeedleGeo: THREE.BufferGeometry;
  private starSpikeGeo: THREE.BufferGeometry;
  private plasmaColumnGeo = markShared(new THREE.CylinderGeometry(0.75, 1.05, 11.5, 20, 1, true));
  private pillarTorusGeo = markShared(new THREE.TorusGeometry(1.3, 0.075, 10, 36));
  private soulBodyGeo = markShared(new THREE.SphereGeometry(0.42, 16, 14));
  private soulShellGeo = markShared(new THREE.SphereGeometry(0.58, 18, 14));
  private soulTailGeo = markShared(new THREE.ConeGeometry(0.36, 0.68, 14));
  private soulWingGeo: THREE.BufferGeometry;
  private soulHaloGeo = markShared(new THREE.TorusGeometry(0.29, 0.046, 10, 24));
  private soulEyeGeo = markShared(new THREE.SphereGeometry(0.062, 10, 8));
  private afterimageBodyGeo = markShared(new THREE.CapsuleGeometry(0.38, 0.56, 8, 14));
  private afterimageHeadGeo = markShared(new THREE.SphereGeometry(0.48, 14, 12));
  private pickupTorusGeo = markShared(new THREE.TorusGeometry(0.88, 0.068, 10, 36));

  private tmpLook = new THREE.Vector3();
  private tmpColor = new THREE.Color();

  constructor(scene: THREE.Scene) {
    this.scene = scene;
    this.decalTextures = {
      crater: this.makeCraterTexture(),
      crack: this.makeCrackTexture(),
      frost: this.makeFrostTexture(),
    };
    this.sculptedPuffGeo = markShared(this.makeSculptedPuffGeometry());
    this.sparkStreakGeo = markShared(this.makeSparkStreakGeometry());
    this.slash3DGeo = markShared(this.make3DSlashGeometry(1.0, 0.42, 0.16));
    this.slashCoreGeo = markShared(this.make3DSlashGeometry(0.98, 0.16, 0.09));
    this.iceCrystalGeo = markShared(this.makeIceCrystalGeometry());
    this.debrisRockGeo = markShared(this.makeDebrisChunkGeometry());
    this.grassBladeGeo = markShared(this.makeCurvedGrassBladeGeometry());
    this.curledStreamerGeo = markShared(this.makeCurledStreamerGeometry());
    this.speedNeedleGeo = markShared(this.makeSpeedNeedleGeometry());
    this.starSpikeGeo = markShared(this.makeStarSpikeGeometry());
    this.soulWingGeo = markShared(this.makeSculptedWingGeometry());
  }

  public setQualityLevel(level: VfxQualityLevel): void {
    this.qualityLevel = level;
  }

  public setBiome(biome: BiomeId): void {
    this.biome = biome;
  }

  private budgetScale(): number {
    return this.qualityLevel === 'high' ? 1.0 : this.qualityLevel === 'medium' ? 0.72 : 0.45;
  }

  private maxSmokePuffs(): number {
    return this.qualityLevel === 'high' ? 96 : this.qualityLevel === 'medium' ? 62 : 34;
  }

  private maxSparkStreaks(): number {
    return this.qualityLevel === 'high' ? 140 : this.qualityLevel === 'medium' ? 90 : 50;
  }

  private maxShards(): number {
    return this.qualityLevel === 'high' ? 220 : this.qualityLevel === 'medium' ? 140 : 80;
  }

  // =========================================================
  // DISPOSAL HELPER (ZERO MEMORY LEAKS, PRESERVES SHARED CACHE)
  // =========================================================
  private disposeObject(root: THREE.Object3D): void {
    const disposedGeo = new Set<THREE.BufferGeometry>();
    const disposedMat = new Set<THREE.Material>();
    root.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (
        mesh.geometry &&
        !mesh.geometry.userData?.shared &&
        !mesh.geometry.userData?.keep &&
        !disposedGeo.has(mesh.geometry)
      ) {
        disposedGeo.add(mesh.geometry);
        mesh.geometry.dispose();
      }
      const mat = mesh.material as THREE.Material | THREE.Material[] | undefined;
      if (Array.isArray(mat)) {
        for (const m of mat) {
          if (m && !m.userData?.shared && !m.userData?.keep && !disposedMat.has(m)) {
            disposedMat.add(m);
            m.dispose();
          }
        }
      } else if (mat && !mat.userData?.shared && !mat.userData?.keep && !disposedMat.has(mat)) {
        disposedMat.add(mat);
        mat.dispose();
      }
    });
  }

  // =========================================================
  // PROCEDURAL SCULPTED 3D GEOMETRIES
  // =========================================================

  /** Soft billowing Pixar cloud/fireball lobe with organic smooth vertex displacement */
  private makeSculptedPuffGeometry(): THREE.BufferGeometry {
    const geo = new THREE.SphereGeometry(1, 14, 11);
    const pos = geo.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const z = pos.getZ(i);
      const bump =
        1.0 +
        0.13 * Math.sin(x * 2.9 + y * 1.7) * Math.cos(z * 2.6) +
        0.08 * Math.cos(y * 3.8 - z * 2.4) +
        0.05 * Math.sin(z * 4.5 + x * 3.2);
      pos.setXYZ(i, x * bump, y * bump * 0.94, z * bump);
    }
    pos.needsUpdate = true;
    geo.computeVertexNormals();
    return geo;
  }

  /** Elongated velocity-aligned spark needle oriented along +Z for direct lookAt() alignment */
  private makeSparkStreakGeometry(): THREE.BufferGeometry {
    const geo = new THREE.CapsuleGeometry(0.055, 0.56, 4, 8);
    geo.rotateX(Math.PI / 2);
    return geo;
  }

  /** Tapered aerodynamic slipstream needle oriented along +X */
  private makeSpeedNeedleGeometry(): THREE.BufferGeometry {
    const pts = [
      new THREE.Vector2(0.001, -0.62),
      new THREE.Vector2(0.042, -0.25),
      new THREE.Vector2(0.072, 0.18),
      new THREE.Vector2(0.045, 0.45),
      new THREE.Vector2(0.001, 0.62),
    ];
    const geo = new THREE.LatheGeometry(pts, 10);
    geo.rotateZ(-Math.PI / 2);
    return geo;
  }

  /** Sculpted 3D swept crescent energy slash ribbon with beveled volumetric cross-section */
  private make3DSlashGeometry(outerR: number, width: number, thickness: number): THREE.BufferGeometry {
    const arcSegs = 26;
    const startA = -Math.PI * 0.48;
    const endA = Math.PI * 0.48;

    const positions: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];

    // 3 cross-section rings along the arc: inner edge (v=0), thick mid spine (v=0.65), sharp outer razor edge (v=1)
    for (let i = 0; i <= arcSegs; i++) {
      const u = i / arcSegs;
      const a = startA + (endA - startA) * u;
      const taper = Math.sin(u * Math.PI);
      const w = width * (0.14 + 0.86 * Math.pow(taper, 0.72));
      const th = thickness * taper;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const rOuter = outerR;
      const rMid = outerR - w * 0.35;
      const rInner = outerR - w;

      // 4 verts per ring: inner, midTop, outer, midBot
      positions.push(ca * rInner, 0, sa * rInner);
      uvs.push(u, 0.0);

      positions.push(ca * rMid, th, sa * rMid);
      uvs.push(u, 0.65);

      positions.push(ca * rOuter, 0, sa * rOuter);
      uvs.push(u, 1.0);

      positions.push(ca * rMid, -th, sa * rMid);
      uvs.push(u, 0.65);
    }

    for (let i = 0; i < arcSegs; i++) {
      const b0 = i * 4;
      const b1 = (i + 1) * 4;
      // Top inner -> midTop -> outer & bottom inner -> midBot -> outer
      indices.push(b0, b0 + 1, b1, b0 + 1, b1 + 1, b1);
      indices.push(b0 + 1, b0 + 2, b1 + 1, b0 + 2, b1 + 2, b1 + 1);
      indices.push(b0 + 2, b0 + 3, b1 + 2, b0 + 3, b1 + 3, b1 + 2);
      indices.push(b0 + 3, b0, b1 + 3, b0, b1, b1 + 3);
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
  }

  /** Multi-faceted hexagonal sapphire ice crystal spire */
  private makeIceCrystalGeometry(): THREE.BufferGeometry {
    const pts = [
      new THREE.Vector2(0.001, -0.44),
      new THREE.Vector2(0.14, -0.18),
      new THREE.Vector2(0.19, 0.14),
      new THREE.Vector2(0.001, 0.56),
    ];
    return new THREE.LatheGeometry(pts, 6);
  }

  /** Sculpted tumbling shrapnel / volcanic rock chunk */
  private makeDebrisChunkGeometry(): THREE.BufferGeometry {
    const geo = new THREE.DodecahedronGeometry(0.22, 0);
    const pos = geo.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const z = pos.getZ(i);
      const d = 0.85 + 0.3 * Math.abs(Math.sin(x * 11 + y * 7 - z * 9));
      pos.setXYZ(i, x * d, y * d * 0.78, z * d);
    }
    pos.needsUpdate = true;
    geo.computeVertexNormals();
    return geo;
  }

  /** Curved tapering turf grass blade */
  private makeCurvedGrassBladeGeometry(): THREE.BufferGeometry {
    const segs = 5;
    const positions: number[] = [];
    const indices: number[] = [];
    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      const w = 0.08 * (1 - t * 0.88);
      const y = t * 0.44;
      const bend = t * t * 0.14;
      positions.push(-w, y, bend, w, y, bend);
    }
    for (let i = 0; i < segs; i++) {
      const a = i * 2;
      indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
  }

  /** Sculpted 3D helical curling celebration streamer ribbon */
  private makeCurledStreamerGeometry(): THREE.BufferGeometry {
    const segs = 14;
    const positions: number[] = [];
    const indices: number[] = [];
    const halfW = 0.075;
    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      const ang = t * Math.PI * 2.6;
      const rad = 0.11;
      const cx = Math.cos(ang) * rad;
      const cz = Math.sin(ang) * rad;
      const cy = (t - 0.5) * 0.85;
      const nx = -Math.sin(ang);
      const nz = Math.cos(ang);
      positions.push(cx - nx * halfW, cy, cz - nz * halfW);
      positions.push(cx + nx * halfW, cy, cz + nz * halfW);
    }
    for (let i = 0; i < segs; i++) {
      const a = i * 2;
      indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
  }

  /** Beveled 3D star-flare spike for volumetric Sky Star-KO ping */
  private makeStarSpikeGeometry(): THREE.BufferGeometry {
    const pts = [
      new THREE.Vector2(0.001, 0.0),
      new THREE.Vector2(0.16, 0.22),
      new THREE.Vector2(0.001, 1.0),
    ];
    return new THREE.LatheGeometry(pts, 4);
  }

  /** Sculpted smooth chibi angel wing for KO spirit */
  private makeSculptedWingGeometry(): THREE.BufferGeometry {
    const pts = [
      new THREE.Vector2(0.001, -0.04),
      new THREE.Vector2(0.15, 0.14),
      new THREE.Vector2(0.18, 0.34),
      new THREE.Vector2(0.08, 0.50),
      new THREE.Vector2(0.001, 0.56),
    ];
    const geo = new THREE.LatheGeometry(pts, 10);
    geo.scale(1.0, 1.0, 0.42);
    return geo;
  }

  // =========================================================
  // CLEAN PBR GROUND DECAL TEXTURES (ZERO HARSH BLACK INK!)
  // =========================================================

  private makeCraterTexture(): THREE.CanvasTexture {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 256;
    const g = c.getContext('2d')!;
    const cx = 128;
    const cy = 128;

    // Soft charred loam center + warm smoldering ember halo
    const grad = g.createRadialGradient(cx, cy, 8, cx, cy, 114);
    grad.addColorStop(0.0, 'rgba(26, 18, 14, 0.80)');
    grad.addColorStop(0.38, 'rgba(54, 34, 20, 0.58)');
    grad.addColorStop(0.68, 'rgba(234, 88, 12, 0.34)');
    grad.addColorStop(0.86, 'rgba(251, 146, 60, 0.14)');
    grad.addColorStop(1.0, 'rgba(249, 115, 22, 0.0)');
    g.fillStyle = grad;
    g.beginPath();
    g.arc(cx, cy, 114, 0, Math.PI * 2);
    g.fill();

    // Soft organic soot scatter petals
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2 + (i % 3) * 0.15;
      const dist = 36 + (i % 4) * 14;
      const r = 18 + (i % 3) * 9;
      const sg = g.createRadialGradient(
        cx + Math.cos(a) * dist,
        cy + Math.sin(a) * dist,
        2,
        cx + Math.cos(a) * dist,
        cy + Math.sin(a) * dist,
        r,
      );
      sg.addColorStop(0, 'rgba(34, 24, 18, 0.34)');
      sg.addColorStop(1, 'rgba(34, 24, 18, 0.0)');
      g.fillStyle = sg;
      g.beginPath();
      g.arc(cx + Math.cos(a) * dist, cy + Math.sin(a) * dist, r, 0, Math.PI * 2);
      g.fill();
    }

    // Glowing molten ember fissures near core
    g.lineCap = 'round';
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + 0.18;
      g.strokeStyle = 'rgba(253, 186, 116, 0.65)';
      g.lineWidth = i % 2 === 0 ? 3.5 : 2.2;
      g.beginPath();
      g.moveTo(cx + Math.cos(a) * 10, cy + Math.sin(a) * 10);
      g.lineTo(cx + Math.cos(a + 0.14) * 34, cy + Math.sin(a + 0.14) * 34);
      g.lineTo(cx + Math.cos(a - 0.06) * 58, cy + Math.sin(a - 0.06) * 58);
      g.stroke();
    }

    const tex = markSharedTex(new THREE.CanvasTexture(c));
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private makeCrackTexture(): THREE.CanvasTexture {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 256;
    const g = c.getContext('2d')!;
    const cx = 128;
    const cy = 128;

    const grad = g.createRadialGradient(cx, cy, 6, cx, cy, 98);
    grad.addColorStop(0.0, 'rgba(36, 44, 26, 0.48)');
    grad.addColorStop(0.52, 'rgba(48, 54, 32, 0.28)');
    grad.addColorStop(0.84, 'rgba(255, 245, 210, 0.14)');
    grad.addColorStop(1.0, 'rgba(48, 54, 32, 0.0)');
    g.fillStyle = grad;
    g.beginPath();
    g.arc(cx, cy, 98, 0, Math.PI * 2);
    g.fill();

    // Soft displaced loam rim + light scuff highlight
    g.strokeStyle = 'rgba(36, 42, 24, 0.42)';
    g.lineWidth = 5;
    g.beginPath();
    g.arc(cx, cy, 42, 0, Math.PI * 2);
    g.stroke();

    g.strokeStyle = 'rgba(255, 248, 220, 0.36)';
    g.lineWidth = 2.2;
    g.beginPath();
    g.arc(cx, cy, 47, 0, Math.PI * 2);
    g.stroke();

    g.lineCap = 'round';
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      g.strokeStyle = 'rgba(34, 40, 22, 0.38)';
      g.lineWidth = i % 2 === 0 ? 3.8 : 2.4;
      g.beginPath();
      g.moveTo(cx + Math.cos(a) * 24, cy + Math.sin(a) * 24);
      g.lineTo(cx + Math.cos(a + 0.1) * 58, cy + Math.sin(a + 0.1) * 58);
      g.lineTo(cx + Math.cos(a - 0.05) * 86, cy + Math.sin(a - 0.05) * 86);
      g.stroke();
    }

    const tex = markSharedTex(new THREE.CanvasTexture(c));
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private makeFrostTexture(): THREE.CanvasTexture {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 256;
    const g = c.getContext('2d')!;
    const cx = 128;
    const cy = 128;

    // Luminous translucent sapphire frost patch (ZERO harsh black comic outline!)
    const grad = g.createRadialGradient(cx, cy, 6, cx, cy, 114);
    grad.addColorStop(0.0, 'rgba(240, 252, 255, 0.90)');
    grad.addColorStop(0.45, 'rgba(125, 211, 252, 0.68)');
    grad.addColorStop(0.78, 'rgba(14, 165, 233, 0.28)');
    grad.addColorStop(1.0, 'rgba(14, 165, 233, 0.0)');
    g.fillStyle = grad;
    g.beginPath();
    g.arc(cx, cy, 114, 0, Math.PI * 2);
    g.fill();

    // Soft glowing crystalline frost dendrites (sapphire halo + bright ice-white veins)
    g.lineCap = 'round';
    for (let pass = 0; pass < 2; pass++) {
      g.strokeStyle = pass === 0 ? 'rgba(2, 132, 199, 0.52)' : 'rgba(240, 250, 255, 0.88)';
      const baseW = pass === 0 ? 8.5 : 3.8;
      const branchW = pass === 0 ? 5.5 : 2.4;
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        g.lineWidth = baseW;
        g.beginPath();
        g.moveTo(cx, cy);
        g.lineTo(cx + Math.cos(a) * 106, cy + Math.sin(a) * 106);
        g.stroke();

        for (const d of [44, 78]) {
          const bx = cx + Math.cos(a) * d;
          const by = cy + Math.sin(a) * d;
          g.lineWidth = branchW;
          for (const s of [-0.62, 0.62]) {
            g.beginPath();
            g.moveTo(bx, by);
            g.lineTo(bx + Math.cos(a + s) * 24, by + Math.sin(a + s) * 24);
            g.stroke();
          }
        }
      }
    }

    const tex = markSharedTex(new THREE.CanvasTexture(c));
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  // =========================================================
  // PUBLIC SPAWN API
  // =========================================================

  public stampDecal(kind: DecalKind, x: number, z: number, radius = 3.2): void {
    if (this.decals.length >= 14) {
      const oldest = this.decals.shift()!;
      this.scene.remove(oldest.mesh);
      this.disposeObject(oldest.mesh);
    }
    const mat = new THREE.MeshBasicMaterial({
      map: this.decalTextures[kind],
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(this.unitPlaneGeo, mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.rotation.z = Math.random() * Math.PI * 2;
    mesh.position.set(x, 0.046 + this.decals.length * 0.001, z);
    mesh.scale.setScalar(0.2);
    markNoAo(mesh);
    this.scene.add(mesh);
    this.decals.push({
      mesh,
      mat,
      age: 0,
      maxLife: 5.6,
      targetScale: radius * 2.15,
    });
  }

  /**
   * Spawns a single sculpted volumetric PBR smoke / fire puff (used by explosions,
   * flying bazooka rockets, descending meteors, burning barrels, and cryo mist).
   */
  public spawnSmokePuff(x: number, y: number, z: number, opts?: SmokePuffOptions): void {
    const cap = this.maxSmokePuffs();
    while (this.smokePuffs.length >= cap) {
      const oldest = this.smokePuffs.shift()!;
      this.scene.remove(oldest.mesh);
      this.disposeObject(oldest.mesh);
    }

    const startCol = new THREE.Color(opts?.color ?? 0x52525b);
    const endCol = new THREE.Color(opts?.endColor ?? 0x3b3842);
    const emCol = new THREE.Color(opts?.emissive ?? 0x000000);
    const emInt = opts?.emissiveIntensity ?? 0;
    const baseOpacity = opts?.opacity ?? 0.92;

    const mat = new THREE.MeshStandardMaterial({
      color: startCol,
      emissive: emCol,
      emissiveIntensity: emInt,
      roughness: emInt > 0.8 ? 0.62 : 0.92,
      metalness: 0.0,
      transparent: true,
      opacity: baseOpacity,
      depthWrite: baseOpacity > 0.85,
    });

    const mesh = new THREE.Mesh(this.sculptedPuffGeo, mat);
    const startScale = opts?.scale ?? 0.35;
    mesh.position.set(x, y, z);
    mesh.rotation.set(Math.random() * 6.28, Math.random() * 6.28, Math.random() * 6.28);
    mesh.scale.setScalar(startScale);
    markNoAo(mesh);
    this.scene.add(mesh);

    this.smokePuffs.push({
      mesh,
      mat,
      vx: opts?.vx ?? (Math.random() - 0.5) * 1.4,
      vy: opts?.vy ?? 1.6 + Math.random() * 1.2,
      vz: opts?.vz ?? (Math.random() - 0.5) * 1.4,
      rx: (Math.random() - 0.5) * 2.4,
      ry: (Math.random() - 0.5) * 2.4,
      rz: (Math.random() - 0.5) * 2.4,
      drag: 2.2,
      buoyancy: 1.4,
      startScale,
      peakScale: opts?.endScale ?? startScale * 2.35,
      startColor: startCol,
      midColor: startCol.clone().lerp(endCol, 0.55),
      endColor: endCol,
      emissiveColor: emCol,
      startEmissive: emInt,
      baseOpacity,
      age: 0,
      maxLife: opts?.maxLife ?? 0.62,
      isFireball: false,
    });
  }

  /**
   * Velocity-aligned glowing spark streak (stretches smoothly along travel direction!).
   */
  public spawnSparkStreak(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    startHex = 0xfff7cc,
    endHex = 0xff6a14,
    opts?: { maxLife?: number; thickness?: number; lengthMult?: number; gravity?: number; bounce?: number },
  ): void {
    const cap = this.maxSparkStreaks();
    while (this.sparkStreaks.length >= cap) {
      const oldest = this.sparkStreaks.shift()!;
      this.scene.remove(oldest.mesh);
      this.disposeObject(oldest.mesh);
    }

    const startColor = new THREE.Color(startHex);
    const endColor = new THREE.Color(endHex);
    const mat = new THREE.MeshStandardMaterial({
      color: startColor,
      emissive: startColor,
      emissiveIntensity: 3.1,
      roughness: 0.15,
      metalness: 0.0,
      transparent: true,
      opacity: 0.98,
      depthWrite: false,
    });

    const mesh = new THREE.Mesh(this.sparkStreakGeo, mat);
    mesh.position.set(x, y, z);
    markNoAo(mesh);
    this.scene.add(mesh);

    this.sparkStreaks.push({
      mesh,
      mat,
      vx,
      vy,
      vz,
      gravity: opts?.gravity ?? 26,
      bounce: opts?.bounce ?? 0.42,
      startColor,
      endColor,
      thickness: opts?.thickness ?? 0.95,
      lengthMult: opts?.lengthMult ?? 1.0,
      age: 0,
      maxLife: opts?.maxLife ?? 0.44 + Math.random() * 0.28,
    });
  }

  /**
   * Multi-Stage Pixar-Stylized Volumetric 3D Explosion!
   * Combines:
   *  1) Incandescent flash core sphere
   *  2) 10-18 organically displaced billowing volumetric fireball -> ember -> charcoal smoke puffs
   *  3) Translucent Fresnel heat/blast hemisphere dome
   *  4) Double expanding ground shockwave rings (beveled 3D torus + radial dust/turf blast wave)
   *  5) 18-28 velocity-aligned streaking luminous sparks + tumbling 3D PBR debris chunks
   *  6) Soft ground scorch decal
   */
  public spawnExplosion(x: number, y: number, z: number, opts?: ExplosionOptions): void {
    const sc = opts?.scale ?? 1.0;
    const budget = this.budgetScale();
    const coreHex = opts?.coreColor ?? 0xfff8d6;
    const fireHex = opts?.fireColor ?? 0xff6b14;
    const emberHex = opts?.emberColor ?? 0xdc2626;
    const smokeHex = opts?.smokeColor ?? 0x3b3842;
    const debrisKind = opts?.debrisKind ?? 'blast';

    // 1. Clean ground scorch decal
    if (opts?.scorchRadius && opts.scorchRadius > 0) {
      this.stampDecal(debrisKind === 'cryo' ? 'frost' : 'crater', x, z, opts.scorchRadius);
    }

    // 2. Incandescent Flash Core + Translucent Fresnel Blast Hemisphere Dome + Double Ground Shockwave Rings
    const group = new THREE.Group();
    group.position.set(x, 0.04, z);

    const coreMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: coreHex,
      emissiveIntensity: 3.8,
      roughness: 0.12,
      transparent: true,
      opacity: 1.0,
      depthWrite: false,
    });
    const coreMesh = new THREE.Mesh(this.coreSphereGeo, coreMat);
    coreMesh.position.y = Math.max(0.85, y);
    coreMesh.scale.setScalar(0.32 * sc);

    const domeMat = createFresnelBlastMaterial({
      coreColor: coreHex,
      rimColor: fireHex,
      opacity: 0.94,
      fresnelPow: 2.0,
      intensity: 2.45,
      rippleFreq: 14.0,
      bottomFade: true,
    });
    const domeMesh = new THREE.Mesh(this.blastDomeGeo, domeMat);
    domeMesh.scale.setScalar(0.45 * sc);

    const torusMat = new THREE.MeshStandardMaterial({
      color: coreHex,
      emissive: fireHex,
      emissiveIntensity: 2.65,
      roughness: 0.22,
      metalness: 0.15,
      transparent: true,
      opacity: 0.96,
      depthWrite: false,
    });
    const torusMesh = new THREE.Mesh(this.shockTorusGeo, torusMat);
    torusMesh.rotation.x = Math.PI / 2;
    torusMesh.position.y = 0.16;
    torusMesh.scale.set(0.4 * sc, 0.4 * sc, 0.85);

    const waveMat = new THREE.MeshBasicMaterial({
      map: getBlastWaveTexture(),
      color: debrisKind === 'cryo' ? 0xbae6fd : 0xffedd5,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const waveMesh = new THREE.Mesh(this.blastWaveRingGeo, waveMat);
    waveMesh.rotation.x = -Math.PI / 2;
    waveMesh.position.y = 0.05;
    waveMesh.scale.setScalar(0.45 * sc);

    group.add(waveMesh, torusMesh, domeMesh, coreMesh);
    markNoAo(group);
    this.scene.add(group);

    this.blastDomes.push({
      group,
      domeMesh,
      domeMat,
      coreMesh,
      coreMat,
      torusMesh,
      torusMat,
      waveMesh,
      waveMat,
      age: 0,
      maxLife: 0.48 + sc * 0.12,
      scale: sc,
    });

    // 3. Billowing Volumetric Fireball & Sculpted Smoke Plume (10-18 puffs on High, scaled smoothly by quality)
    const rawPuffs = Math.round((10 + Math.min(8, sc * 5.2)) * budget);
    const puffCount = Math.max(7, Math.min(18, rawPuffs));
    const cap = this.maxSmokePuffs();
    while (this.smokePuffs.length + puffCount > cap && this.smokePuffs.length > 0) {
      const oldest = this.smokePuffs.shift()!;
      this.scene.remove(oldest.mesh);
      this.disposeObject(oldest.mesh);
    }

    const fireStartCol = new THREE.Color(coreHex).lerp(new THREE.Color(fireHex), 0.45);
    const emberCol = new THREE.Color(emberHex);
    const smokeCol = new THREE.Color(smokeHex);

    for (let i = 0; i < puffCount; i++) {
      const isInnerFire = i < Math.ceil(puffCount * 0.44);
      const a = (i / puffCount) * Math.PI * 2 + (Math.random() - 0.5) * 0.55;
      const ringDist = isInnerFire ? (0.15 + Math.random() * 0.65) * sc : (0.62 + Math.random() * 1.15) * sc;
      const px = x + Math.cos(a) * ringDist;
      const pz = z + Math.sin(a) * ringDist;
      const py = isInnerFire
        ? Math.max(0.55, y) + Math.random() * 0.9 * sc
        : 0.45 + Math.random() * 1.25 * sc;

      const startColor = isInnerFire ? fireStartCol.clone() : new THREE.Color(fireHex).lerp(smokeCol, 0.42);
      const emInt = isInnerFire ? 2.65 : 1.15;

      const mat = new THREE.MeshStandardMaterial({
        color: startColor,
        emissive: new THREE.Color(isInnerFire ? fireHex : emberHex),
        emissiveIntensity: emInt,
        roughness: isInnerFire ? 0.56 : 0.84,
        metalness: 0.0,
        transparent: true,
        opacity: 0.98,
        depthWrite: true,
      });

      const mesh = new THREE.Mesh(this.sculptedPuffGeo, mat);
      const startSc = (isInnerFire ? 0.34 : 0.42) * sc * (0.8 + Math.random() * 0.4);
      const peakSc = (isInnerFire ? 1.18 : 1.38) * sc * (0.78 + Math.random() * 0.46);
      mesh.position.set(px, py, pz);
      mesh.rotation.set(Math.random() * 6.28, Math.random() * 6.28, Math.random() * 6.28);
      mesh.scale.setScalar(startSc);
      markNoAo(mesh);
      this.scene.add(mesh);

      const radialSpd = (isInnerFire ? 2.8 + Math.random() * 3.8 : 4.2 + Math.random() * 5.2) * sc;
      const upSpd = (isInnerFire ? 4.4 + Math.random() * 4.2 : 1.8 + Math.random() * 3.4) * sc;

      this.smokePuffs.push({
        mesh,
        mat,
        vx: Math.cos(a) * radialSpd,
        vy: upSpd,
        vz: Math.sin(a) * radialSpd,
        rx: (Math.random() - 0.5) * 3.8,
        ry: (Math.random() - 0.5) * 3.8,
        rz: (Math.random() - 0.5) * 3.8,
        drag: isInnerFire ? 3.2 : 3.8,
        buoyancy: isInnerFire ? 2.8 : 1.9,
        startScale: startSc,
        peakScale: peakSc,
        startColor,
        midColor: emberCol.clone(),
        endColor: smokeCol.clone(),
        emissiveColor: new THREE.Color(isInnerFire ? fireHex : emberHex),
        startEmissive: emInt,
        baseOpacity: 0.98,
        age: 0,
        maxLife: (isInnerFire ? 0.68 : 0.92) + Math.random() * 0.34,
        isFireball: true,
      });
    }

    // 4. Streaking Luminous Velocity-Aligned Sparks (18-28 on High, scaled smoothly by quality)
    const sparkCount = Math.max(10, Math.round((16 + sc * 8.5) * budget));
    for (let i = 0; i < sparkCount; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = (8.5 + Math.random() * 14.5) * Math.max(0.75, sc * 0.92);
      const vy = (5.5 + Math.random() * 11.5) * Math.max(0.75, sc * 0.92);
      this.spawnSparkStreak(
        x + (Math.random() - 0.5) * 0.6 * sc,
        Math.max(0.5, y) + Math.random() * 0.6,
        z + (Math.random() - 0.5) * 0.6 * sc,
        Math.cos(a) * spd,
        vy,
        Math.sin(a) * spd,
        i % 3 === 0 ? 0xffffff : coreHex,
        i % 2 === 0 ? fireHex : emberHex,
        {
          maxLife: 0.42 + Math.random() * 0.36,
          thickness: 0.8 + Math.random() * 0.55,
          lengthMult: 0.95 + Math.random() * 0.65,
        },
      );
    }

    // 5. Tumbling 3D PBR Debris Chunks (shrapnel / barrel staves / volcanic basalt / ice crystals)
    const debrisCount = Math.max(4, Math.round((7 + sc * 4) * budget));
    this.spawnDebrisChunks(x, Math.max(0.6, y), z, debrisCount, sc, debrisKind);
  }

  private spawnDebrisChunks(
    x: number,
    y: number,
    z: number,
    count: number,
    scale: number,
    kind: 'barrel' | 'meteor' | 'rocket' | 'blast' | 'cryo',
  ): void {
    const cap = this.maxShards();
    for (let i = 0; i < count; i++) {
      if (this.shards.length >= cap) {
        const oldest = this.shards.shift()!;
        this.scene.remove(oldest.mesh);
        this.disposeObject(oldest.mesh);
      }

      const a = Math.random() * Math.PI * 2;
      const spd = (6.0 + Math.random() * 11.0) * Math.max(0.8, scale * 0.9);
      let geo: THREE.BufferGeometry = this.debrisRockGeo;
      let mat: THREE.MeshStandardMaterial | THREE.MeshPhysicalMaterial;
      let sx = 0.8 + Math.random() * 0.7;
      let sy = 0.8 + Math.random() * 0.7;
      let sz = 0.8 + Math.random() * 0.7;

      if (kind === 'barrel') {
        const isStave = i % 3 !== 0;
        geo = isStave ? this.barrelStaveGeo : this.debrisRockGeo;
        mat = new THREE.MeshStandardMaterial({
          color: isStave ? (i % 2 === 0 ? 0x9f1239 : 0x451a03) : 0x64748b,
          emissive: i % 4 === 0 ? 0xff5a1f : 0x000000,
          emissiveIntensity: i % 4 === 0 ? 1.1 : 0,
          roughness: isStave ? 0.68 : 0.28,
          metalness: isStave ? 0.1 : 0.82,
        });
        if (isStave) {
          sx = 0.9 + Math.random() * 0.4;
          sy = 0.85 + Math.random() * 0.55;
          sz = 0.9 + Math.random() * 0.4;
        }
      } else if (kind === 'meteor') {
        const hot = i % 2 === 0;
        mat = new THREE.MeshStandardMaterial({
          color: 0x3b302a,
          emissive: hot ? 0xff5200 : 0x7c2d12,
          emissiveIntensity: hot ? 2.1 : 0.65,
          roughness: 0.76,
          metalness: 0.12,
        });
        sx *= 1.15;
        sy *= 1.05;
        sz *= 1.15;
      } else if (kind === 'cryo') {
        geo = this.iceCrystalGeo;
        mat = new THREE.MeshPhysicalMaterial({
          color: i % 2 === 0 ? 0xe0f2fe : 0x38bdf8,
          emissive: 0x0ea5e9,
          emissiveIntensity: 1.4,
          roughness: 0.08,
          metalness: 0.12,
          clearcoat: 1.0,
          clearcoatRoughness: 0.06,
        });
      } else {
        const metallic = i % 2 === 0;
        mat = new THREE.MeshStandardMaterial({
          color: metallic ? 0x475569 : 0x292524,
          emissive: i % 3 === 0 ? 0xff6b14 : 0x000000,
          emissiveIntensity: i % 3 === 0 ? 1.5 : 0,
          roughness: metallic ? 0.3 : 0.82,
          metalness: metallic ? 0.78 : 0.08,
        });
      }

      const mesh = new THREE.Mesh(geo, mat);
      mesh.scale.set(sx, sy, sz);
      mesh.position.set(x + (Math.random() - 0.5) * 0.6, y + Math.random() * 0.6, z + (Math.random() - 0.5) * 0.6);
      markNoAo(mesh);
      this.scene.add(mesh);

      this.shards.push({
        mesh,
        mat,
        vx: Math.cos(a) * spd,
        vy: 6.2 + Math.random() * 9.5,
        vz: Math.sin(a) * spd,
        rx: (Math.random() - 0.5) * 18,
        ry: (Math.random() - 0.5) * 18,
        rz: (Math.random() - 0.5) * 18,
        gravity: 28,
        bounce: 0.42,
        flutter: 0,
        age: 0,
        maxLife: 0.85 + Math.random() * 0.45,
        baseScaleX: sx,
        baseScaleY: sy,
        baseScaleZ: sz,
      });
    }
  }

  /**
   * Volumetric 3D Impact Flash Burst (replaces flat 2D comic paper starburst!).
   * Incandescent flash sphere + translucent Fresnel blast halo + beveled glowing shock ring + spark streaks.
   */
  public spawnStarburst(x: number, y: number, z: number, colorHex: number, maxScale = 1.9, maxLife = 0.28): void {
    const group = new THREE.Group();
    group.position.set(x, y, z);

    const accent = new THREE.Color(colorHex);
    const hotCore = accent.clone().lerp(new THREE.Color(0xffffff), 0.78);

    // 1. Incandescent 3D flash core sphere
    const coreMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: hotCore,
      emissiveIntensity: 3.4,
      roughness: 0.12,
      transparent: true,
      opacity: 1.0,
      depthWrite: false,
    });
    const coreMesh = new THREE.Mesh(this.coreSphereGeo, coreMat);
    coreMesh.scale.setScalar(0.32);

    // 2. Translucent Fresnel spherical energy shock shell
    const domeMat = createFresnelBlastMaterial({
      coreColor: hotCore.getHex(),
      rimColor: colorHex,
      opacity: 0.92,
      fresnelPow: 2.2,
      intensity: 2.35,
      rippleFreq: 10.0,
      bottomFade: false,
    });
    const domeMesh = new THREE.Mesh(this.fullFresnelSphereGeo, domeMat);
    domeMesh.scale.setScalar(0.5);

    // 3. Beveled 3D glowing expanding shock torus tilted organically
    const ringMat = new THREE.MeshStandardMaterial({
      color: hotCore,
      emissive: accent,
      emissiveIntensity: 2.45,
      roughness: 0.2,
      metalness: 0.2,
      transparent: true,
      opacity: 0.94,
      depthWrite: false,
    });
    const ringMesh = new THREE.Mesh(this.shockTorusGeo, ringMat);
    ringMesh.rotation.set(Math.PI / 2 + (Math.random() - 0.5) * 0.65, (Math.random() - 0.5) * 0.65, 0);
    ringMesh.scale.setScalar(0.42);

    group.add(coreMesh, domeMesh, ringMesh);
    markNoAo(group);
    this.scene.add(group);

    this.starbursts.push({
      group,
      coreMesh,
      coreMat,
      domeMesh,
      domeMat,
      ringMesh,
      ringMat,
      age: 0,
      maxLife: Math.max(0.22, maxLife),
      maxScale: maxScale * 0.62,
    });

    // 4. Velocity-aligned radial impact spark streaks
    const streakCount = Math.max(4, Math.round((5 + maxScale * 2.2) * this.budgetScale()));
    for (let i = 0; i < streakCount; i++) {
      const a = (i / streakCount) * Math.PI * 2 + (Math.random() - 0.5) * 0.45;
      const elev = (Math.random() - 0.25) * 0.85;
      const spd = (7.5 + Math.random() * 8.5) * Math.max(0.7, maxScale * 0.55);
      this.spawnSparkStreak(
        x,
        y,
        z,
        Math.cos(a) * Math.cos(elev) * spd,
        Math.sin(elev) * spd + 3.2,
        Math.sin(a) * Math.cos(elev) * spd,
        0xffffff,
        colorHex,
        { maxLife: 0.22 + Math.random() * 0.16, thickness: 0.72, lengthMult: 0.95, gravity: 18 },
      );
    }
  }

  public spawnImpactStarburst(x: number, y: number, z: number, colorHex: number, maxScale = 1.9, maxLife = 0.28): void {
    this.spawnStarburst(x, y, z, colorHex, maxScale, maxLife);
  }

  /**
   * Sleek 3D Beveled Directional Air-Compression Ring (replaces black-inked kick ring!).
   */
  public spawnKickRing(x: number, y: number, z: number, angle: number, colorHex: number, maxScale = 2.0): void {
    const group = new THREE.Group();
    group.position.set(x + Math.cos(angle) * 0.45, Math.max(0.65, y), z + Math.sin(angle) * 0.45);
    group.rotation.y = -angle + Math.PI / 2;
    group.scale.setScalar(0.32);

    const accent = new THREE.Color(colorHex);
    const core = accent.clone().lerp(new THREE.Color(0xffffff), 0.62);

    const outerMat = new THREE.MeshStandardMaterial({
      color: core,
      emissive: accent,
      emissiveIntensity: 2.25,
      roughness: 0.18,
      metalness: 0.3,
      transparent: true,
      opacity: 0.94,
      depthWrite: false,
    });
    const outerRing = new THREE.Mesh(this.kickOuterTorusGeo, outerMat);

    const innerMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: core,
      emissiveIntensity: 2.65,
      roughness: 0.15,
      transparent: true,
      opacity: 0.88,
      depthWrite: false,
    });
    const innerRing = new THREE.Mesh(this.kickInnerTorusGeo, innerMat);
    innerRing.position.z = -0.18;

    const shellMat = createFresnelBlastMaterial({
      coreColor: 0xffffff,
      rimColor: colorHex,
      opacity: 0.68,
      fresnelPow: 2.2,
      intensity: 1.9,
      rippleFreq: 8.0,
      bottomFade: true,
    });
    const shellMesh = new THREE.Mesh(this.kickShellGeo, shellMat);
    shellMesh.rotation.x = Math.PI / 2;
    shellMesh.position.z = -0.08;

    group.add(shellMesh, outerRing, innerRing);
    markNoAo(group);
    this.scene.add(group);

    this.kickRings.push({
      group,
      outerRing,
      innerRing,
      outerMat,
      innerMat,
      shellMesh,
      shellMat,
      vx: Math.cos(angle) * 5.6,
      vz: Math.sin(angle) * 5.6,
      age: 0,
      maxLife: 0.30,
      maxScale,
    });
  }

  /**
   * Sculpted 3D Swept Volumetric Energy Slash Arc (replaces flat 2D inked crescent!).
   */
  public spawnSlashArc(x: number, y: number, z: number, angle: number, colorHex: number, scale = 3.2): void {
    const group = new THREE.Group();
    group.position.set(x, y, z);

    const bladeMat = createSlashShaderMaterial(colorHex);
    const blade = new THREE.Mesh(this.slash3DGeo, bladeMat);

    const coreMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: colorHex,
      emissiveIntensity: 2.9,
      roughness: 0.14,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
    });
    const core = new THREE.Mesh(this.slashCoreGeo, coreMat);
    core.scale.setScalar(1.015);

    const trailMat = new THREE.MeshStandardMaterial({
      color: colorHex,
      emissive: colorHex,
      emissiveIntensity: 1.75,
      roughness: 0.25,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
    });
    const trail = new THREE.Mesh(this.slash3DGeo, trailMat);
    trail.rotation.y = -0.28;
    trail.scale.set(0.92, 0.72, 0.92);

    group.add(trail, blade, core);
    group.rotation.z = (Math.random() - 0.5) * 0.32;

    const startYaw = -angle - 0.88;
    group.rotation.y = startYaw;
    group.scale.setScalar(scale * 0.68);
    markNoAo(group);
    this.scene.add(group);

    this.slashArcs.push({
      group,
      bladeMat,
      coreMat,
      trailMat,
      age: 0,
      maxLife: 0.28,
      startYaw,
      sweep: 2.05,
      baseScale: scale,
    });

    // Sparks trailing off the sweeping blade edge
    const spCount = Math.max(4, Math.round(8 * this.budgetScale()));
    for (let i = 0; i < spCount; i++) {
      const a = angle + (Math.random() - 0.5) * 1.4;
      const spd = 7 + Math.random() * 9;
      this.spawnSparkStreak(
        x + Math.cos(a) * scale * 0.55,
        y + (Math.random() - 0.5) * 0.4,
        z + Math.sin(a) * scale * 0.55,
        Math.cos(a) * spd,
        2.5 + Math.random() * 5.0,
        Math.sin(a) * spd,
        0xffffff,
        colorHex,
        { maxLife: 0.26 + Math.random() * 0.18, thickness: 0.72, gravity: 18 },
      );
    }
  }

  /**
   * Shimmering Clearcoat PBR Sapphire Ice Crystal Shatter + Frosty Swirling Mist!
   */
  public spawnIceShards(x: number, z: number, count = 18): void {
    const budget = this.budgetScale();
    const adjCount = Math.max(6, Math.round(count * budget));
    const cap = this.maxShards();

    // Frosty swirling mist puffs at shatter core
    const mistCount = Math.max(3, Math.round(5 * budget));
    for (let i = 0; i < mistCount; i++) {
      const a = (i / mistCount) * Math.PI * 2 + Math.random() * 0.4;
      this.spawnSmokePuff(
        x + Math.cos(a) * 0.45,
        0.75 + Math.random() * 0.65,
        z + Math.sin(a) * 0.45,
        {
          color: 0xdbf4ff,
          endColor: 0x7dd3fc,
          emissive: 0x38bdf8,
          emissiveIntensity: 0.85,
          scale: 0.42,
          endScale: 1.35,
          vx: Math.cos(a) * (2.6 + Math.random() * 2.4),
          vy: 1.6 + Math.random() * 2.0,
          vz: Math.sin(a) * (2.6 + Math.random() * 2.4),
          maxLife: 0.62 + Math.random() * 0.24,
          opacity: 0.68,
        },
      );
    }

    for (let i = 0; i < adjCount; i++) {
      if (this.shards.length >= cap) {
        const oldest = this.shards.shift()!;
        this.scene.remove(oldest.mesh);
        this.disposeObject(oldest.mesh);
      }
      const a = Math.random() * Math.PI * 2;
      const spd = 6 + Math.random() * 14;
      const isWhite = i % 3 === 0;
      const baseCol = isWhite ? 0xf0f9ff : i % 2 === 0 ? 0xbae6fd : 0x38bdf8;
      const mat = new THREE.MeshPhysicalMaterial({
        color: baseCol,
        emissive: isWhite ? 0x7dd3fc : 0x0284c7,
        emissiveIntensity: isWhite ? 1.85 : 1.35,
        roughness: 0.06,
        metalness: 0.12,
        clearcoat: 1.0,
        clearcoatRoughness: 0.05,
        reflectivity: 1.0,
      });
      const mesh = new THREE.Mesh(this.iceCrystalGeo, mat);
      const sc = 0.62 + Math.random() * 0.92;
      const sx = sc * 0.78;
      const sy = sc * 1.45;
      const sz = sc * 0.78;
      mesh.scale.set(sx, sy, sz);
      mesh.position.set(x + (Math.random() - 0.5) * 0.8, 0.85 + Math.random() * 1.3, z + (Math.random() - 0.5) * 0.8);
      markNoAo(mesh);
      this.scene.add(mesh);
      this.shards.push({
        mesh,
        mat,
        vx: Math.cos(a) * spd,
        vy: 5.8 + Math.random() * 9.5,
        vz: Math.sin(a) * spd,
        rx: (Math.random() - 0.5) * 18,
        ry: (Math.random() - 0.5) * 18,
        rz: (Math.random() - 0.5) * 18,
        gravity: 27,
        bounce: 0.48,
        flutter: 0,
        age: 0,
        maxLife: 0.95 + Math.random() * 0.42,
        baseScaleX: sx,
        baseScaleY: sy,
        baseScaleZ: sz,
      });
    }
  }

  /**
   * Velocity-aligned glowing spark streaks + sculpted tumbling glowing ember rock chunks.
   */
  public spawnEmberShards(x: number, z: number, count = 18, big = false): void {
    const budget = this.budgetScale();
    const adjCount = Math.max(6, Math.round(count * budget));
    const cap = this.maxShards();
    const sparkPalette = [0xfff4c2, 0xfb923c, 0xff4522, 0xffffff];

    for (let i = 0; i < adjCount; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = (big ? 9.5 : 6.5) + Math.random() * (big ? 14.5 : 9.5);
      const vy = (big ? 8.2 : 5.2) + Math.random() * (big ? 11.0 : 7.0);

      if (i % 3 !== 0) {
        // Velocity-aligned glowing ember streak
        this.spawnSparkStreak(
          x + (Math.random() - 0.5) * 0.5,
          0.75 + Math.random() * 0.7,
          z + (Math.random() - 0.5) * 0.5,
          Math.cos(a) * spd,
          vy,
          Math.sin(a) * spd,
          sparkPalette[i % sparkPalette.length],
          0xdc2626,
          { maxLife: 0.48 + Math.random() * 0.34, thickness: big ? 1.15 : 0.82, lengthMult: big ? 1.25 : 0.95 },
        );
      } else {
        // Sculpted tumbling molten-charred PBR ember rock chunk
        if (this.shards.length >= cap) {
          const oldest = this.shards.shift()!;
          this.scene.remove(oldest.mesh);
          this.disposeObject(oldest.mesh);
        }
        const col = sparkPalette[i % sparkPalette.length];
        const mat = new THREE.MeshStandardMaterial({
          color: 0x3b2c26,
          emissive: col,
          emissiveIntensity: big ? 2.4 : 1.9,
          roughness: 0.72,
          metalness: 0.14,
        });
        const mesh = new THREE.Mesh(this.debrisRockGeo, mat);
        const sc = (big ? 0.95 : 0.68) + Math.random() * 0.62;
        mesh.scale.setScalar(sc);
        mesh.position.set(x, 0.7 + Math.random() * 0.8, z);
        markNoAo(mesh);
        this.scene.add(mesh);
        this.shards.push({
          mesh,
          mat,
          vx: Math.cos(a) * spd * 0.82,
          vy: vy * 0.95,
          vz: Math.sin(a) * spd * 0.82,
          rx: (Math.random() - 0.5) * 16,
          ry: (Math.random() - 0.5) * 16,
          rz: (Math.random() - 0.5) * 16,
          gravity: 26,
          bounce: 0.38,
          flutter: 0,
          age: 0,
          maxLife: 0.72 + Math.random() * 0.35,
          baseScaleX: sc,
          baseScaleY: sc,
          baseScaleZ: sc,
        });
      }
    }
  }

  /**
   * Biome-Aware Ground Spray Chips (Meadow lush grass blades & loam clods,
   * Peak sparkling snow puffs & ice chips, Canyon warm terracotta sand clods & dust puffs).
   */
  public spawnGrassChips(x: number, z: number, angle: number, count = 9): void {
    const budget = this.budgetScale();
    const adjCount = Math.max(3, Math.round(count * budget));
    const cap = this.maxShards();

    const isPeak = this.biome === 'peak';
    const isCanyon = this.biome === 'canyon';

    // Subtle ground kick-up puff matching biome surface
    if (adjCount >= 4) {
      const backA = angle + Math.PI;
      this.spawnSmokePuff(
        x + Math.cos(backA) * 0.4,
        0.24,
        z + Math.sin(backA) * 0.4,
        {
          color: isPeak ? 0xe6f4ff : isCanyon ? 0xd99b66 : 0x7c6a4a,
          endColor: isPeak ? 0xbae6fd : isCanyon ? 0xb57444 : 0x5c4f38,
          scale: 0.24,
          endScale: 0.72,
          vx: Math.cos(backA) * 2.8,
          vy: 1.25,
          vz: Math.sin(backA) * 2.8,
          maxLife: 0.36,
          opacity: isPeak ? 0.62 : 0.46,
        },
      );
    }

    const meadowColors = [0x3da84a, 0x5bc75c, 0x2d8a3b, 0x5a4632];
    const peakColors = [0xf0f9ff, 0xbae6fd, 0x7dd3fc, 0xe0f2fe];
    const canyonColors = [0xd97736, 0xc2612a, 0xe69f5c, 0x9a4a24];
    const palette = isPeak ? peakColors : isCanyon ? canyonColors : meadowColors;

    for (let i = 0; i < adjCount; i++) {
      if (this.shards.length >= cap) {
        const oldest = this.shards.shift()!;
        this.scene.remove(oldest.mesh);
        this.disposeObject(oldest.mesh);
      }
      const backA = angle + Math.PI + (Math.random() - 0.5) * 1.1;
      const spd = 4.2 + Math.random() * 7.2;
      const col = palette[i % palette.length];
      const useClod = isCanyon || (isPeak ? i % 2 === 0 : i % 4 === 3);

      const mat = isPeak
        ? new THREE.MeshPhysicalMaterial({
            color: col,
            roughness: 0.18,
            metalness: 0.05,
            clearcoat: 0.85,
          })
        : new THREE.MeshStandardMaterial({
            color: col,
            roughness: useClod ? 0.88 : 0.68,
            metalness: 0.0,
            side: useClod ? THREE.FrontSide : THREE.DoubleSide,
          });

      const geo = isPeak && !useClod ? this.iceCrystalGeo : useClod ? this.dirtClodGeo : this.grassBladeGeo;
      const mesh = new THREE.Mesh(geo, mat);
      const sc = 0.72 + Math.random() * 0.62;
      const sx = useClod ? sc * 0.75 : sc;
      const sy = isPeak && !useClod ? sc * 0.65 : sc;
      const sz = useClod ? sc * 0.75 : sc;
      mesh.scale.set(sx, sy, sz);
      mesh.position.set(x + (Math.random() - 0.5) * 0.5, 0.18, z + (Math.random() - 0.5) * 0.5);
      markNoAo(mesh);
      this.scene.add(mesh);

      this.shards.push({
        mesh,
        mat,
        vx: Math.cos(backA) * spd,
        vy: 3.6 + Math.random() * 4.5,
        vz: Math.sin(backA) * spd,
        rx: (Math.random() - 0.5) * 20,
        ry: (Math.random() - 0.5) * 14,
        rz: (Math.random() - 0.5) * 20,
        gravity: 26,
        bounce: 0.22,
        flutter: 0,
        age: 0,
        maxLife: 0.44 + Math.random() * 0.24,
        baseScaleX: sx,
        baseScaleY: sy,
        baseScaleZ: sz,
      });
    }
  }

  /**
   * Sleek tapered aerodynamic slipstream speed streak (replaces crude BoxGeometry!).
   */
  public spawnSpeedStreak(x: number, y: number, z: number, angle: number, colorHex = 0xffe45e): void {
    const cap = this.maxShards();
    if (this.shards.length >= cap) {
      const oldest = this.shards.shift()!;
      this.scene.remove(oldest.mesh);
      this.disposeObject(oldest.mesh);
    }
    const core = new THREE.Color(colorHex).lerp(new THREE.Color(0xffffff), 0.45);
    const mat = new THREE.MeshStandardMaterial({
      color: core,
      emissive: colorHex,
      emissiveIntensity: 2.25,
      roughness: 0.16,
      transparent: true,
      opacity: 0.88,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(this.speedNeedleGeo, mat);
    const perpX = -Math.sin(angle);
    const perpZ = Math.cos(angle);
    const side = (Math.random() - 0.5) * 1.15;
    mesh.position.set(
      x - Math.cos(angle) * 0.65 + perpX * side,
      y + 0.35 + Math.random() * 0.9,
      z - Math.sin(angle) * 0.65 + perpZ * side,
    );
    mesh.rotation.y = -angle;
    const lenSc = 0.85 + Math.random() * 0.55;
    mesh.scale.set(lenSc, 1, 1);
    markNoAo(mesh);
    this.scene.add(mesh);

    this.shards.push({
      mesh,
      mat,
      vx: -Math.cos(angle) * 5.2,
      vy: 0.35,
      vz: -Math.sin(angle) * 5.2,
      rx: 0,
      ry: 0,
      rz: 0,
      gravity: 0,
      bounce: 0,
      flutter: 0,
      age: 0,
      maxLife: 0.24,
      baseScaleX: lenSc,
      baseScaleY: 1,
      baseScaleZ: 1,
    });
  }

  /**
   * Volumetric High-Voltage Plasma Discharge Pillar (custom scrolling shader column +
   * crackling 3D arcs + beveled glowing ground discharge torus rings — ZERO black ink!).
   */
  public spawnElectricPillar(x: number, z: number, colorHex = 0x38bdf8): void {
    const group = new THREE.Group();
    group.position.set(x, 0, z);
    const mats: THREE.Material[] = [];

    // 1. Swirling volumetric plasma ionization column
    const columnMat = createPlasmaColumnShaderMaterial(colorHex);
    mats.push(columnMat);
    const colMesh = new THREE.Mesh(this.plasmaColumnGeo, columnMat);
    colMesh.position.y = 5.75;
    group.add(colMesh);

    // 2. 4 multi-kinked crackling 3D plasma lightning arcs
    for (let b = 0; b < 4; b++) {
      const pts: THREE.Vector3[] = [];
      const baseAngle = (b / 4) * Math.PI * 2;
      for (let i = 0; i <= 8; i++) {
        const t = i / 8;
        const y = t * 11.5;
        const rad = i === 0 ? 0.12 : 0.35 + Math.sin(t * Math.PI) * 0.65;
        const a = baseAngle + t * 5.2 + (Math.random() - 0.5) * 0.8;
        pts.push(new THREE.Vector3(Math.cos(a) * rad, y, Math.sin(a) * rad));
      }
      const curve = new THREE.CatmullRomCurve3(pts);
      const mat = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        emissive: b === 0 ? 0xffe45e : colorHex,
        emissiveIntensity: 3.1,
        roughness: 0.15,
        transparent: true,
        opacity: 1,
        depthWrite: false,
      });
      mats.push(mat);
      group.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 20, b === 0 ? 0.14 : 0.08, 6, false), mat));
    }

    // 3. Beveled 3D glowing discharge rings climbing up the column
    const rings: THREE.Mesh[] = [];
    for (const ry of [0.18, 1.35, 2.85]) {
      const rMat = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        emissive: ry < 0.5 ? 0xffe45e : colorHex,
        emissiveIntensity: 2.6,
        roughness: 0.2,
        transparent: true,
        opacity: 0.94,
        depthWrite: false,
      });
      mats.push(rMat);
      const ring = new THREE.Mesh(this.pillarTorusGeo, rMat);
      ring.rotation.x = Math.PI / 2;
      ring.position.y = ry;
      group.add(ring);
      rings.push(ring);
    }

    markNoAo(group);
    this.scene.add(group);
    this.electricPillars.push({ group, columnMat, mats, rings, age: 0, maxLife: 0.44 });

    // 4. Radial burst of high-voltage spark streaks at base
    const spCount = Math.max(8, Math.round(14 * this.budgetScale()));
    for (let i = 0; i < spCount; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 6 + Math.random() * 11;
      this.spawnSparkStreak(
        x,
        0.6 + Math.random() * 1.4,
        z,
        Math.cos(a) * spd,
        5 + Math.random() * 8,
        Math.sin(a) * spd,
        0xffffff,
        colorHex,
        { maxLife: 0.36 + Math.random() * 0.22, thickness: 0.85 },
      );
    }
  }

  /**
   * Volumetric 3D Star-Flare Sky-KO Twinkle Ping (beveled 3D 6-point crystal flare +
   * Fresnel halo sphere + glowing beveled ring — ZERO flat black-inked 2D cutout!).
   */
  public spawnSkyStarPing(x: number, y: number, z: number, colorHex = 0xffe45e): void {
    const group = new THREE.Group();
    group.position.set(x, y, z);
    const mats: THREE.Material[] = [];

    const coreStar = new THREE.Group();
    const spikeMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: colorHex,
      emissiveIntensity: 3.1,
      roughness: 0.14,
      transparent: true,
      opacity: 1.0,
      depthWrite: false,
    });
    mats.push(spikeMat);

    // 6-direction volumetric 3D star flare spikes (+X/-X/+Y/-Y/+Z/-Z) + glowing center sphere
    const dirs: [number, number, number][] = [
      [0, 0, 0],
      [Math.PI, 0, 0],
      [0, 0, -Math.PI / 2],
      [0, 0, Math.PI / 2],
      [Math.PI / 2, 0, 0],
      [-Math.PI / 2, 0, 0],
    ];
    for (const [rx, ry, rz] of dirs) {
      const sp = new THREE.Mesh(this.starSpikeGeo, spikeMat);
      sp.rotation.set(rx, ry, rz);
      sp.scale.set(0.85, 1.35, 0.85);
      coreStar.add(sp);
    }
    const centerOrb = new THREE.Mesh(this.coreSphereGeo, spikeMat);
    centerOrb.scale.setScalar(0.32);
    coreStar.add(centerOrb);

    const haloMat = createFresnelBlastMaterial({
      coreColor: 0xffffff,
      rimColor: colorHex,
      opacity: 0.9,
      fresnelPow: 2.0,
      intensity: 2.4,
      rippleFreq: 8.0,
      bottomFade: false,
    });
    const haloDome = new THREE.Mesh(this.fullFresnelSphereGeo, haloMat);
    haloDome.scale.setScalar(0.75);

    const ringMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: colorHex,
      emissiveIntensity: 2.5,
      roughness: 0.18,
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
    });
    mats.push(ringMat);
    const ring = new THREE.Mesh(this.shockTorusGeo, ringMat);

    group.add(coreStar, haloDome, ring);
    markNoAo(group);
    this.scene.add(group);
    this.skyPings.push({ group, coreStar, haloDome, haloMat, ring, mats, age: 0, maxLife: 0.62 });
  }

  /**
   * Translucent Pixar-Style Luminous Winged KO Spirit with Fresnel Aura Shell & Sparkle Wisps!
   */
  public spawnKoSoul(x: number, z: number, teamColorHex = 0x38bdf8): void {
    const group = new THREE.Group();
    group.position.set(x, 1.45, z);

    const bodyMat = new THREE.MeshPhysicalMaterial({
      color: 0xf8fafc,
      emissive: teamColorHex,
      emissiveIntensity: 0.72,
      roughness: 0.18,
      clearcoat: 0.9,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
    });
    const tintMat = new THREE.MeshStandardMaterial({
      color: teamColorHex,
      emissive: teamColorHex,
      emissiveIntensity: 1.55,
      roughness: 0.25,
      transparent: true,
      opacity: 0.82,
      depthWrite: false,
    });
    const shellMat = createFresnelBlastMaterial({
      coreColor: 0xffffff,
      rimColor: teamColorHex,
      opacity: 0.68,
      fresnelPow: 2.1,
      intensity: 1.85,
      rippleFreq: 8.0,
      bottomFade: false,
    });
    const haloMat = new THREE.MeshStandardMaterial({
      color: 0xfff4c2,
      emissive: 0xffd54f,
      emissiveIntensity: 2.45,
      roughness: 0.16,
      metalness: 0.65,
      transparent: true,
      opacity: 0.98,
      depthWrite: false,
    });
    const eyeMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.2,
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
    });

    const head = new THREE.Mesh(this.soulBodyGeo, bodyMat);
    head.position.y = 0.24;
    const shell = new THREE.Mesh(this.soulShellGeo, shellMat);
    shell.position.y = 0.18;
    const tail = new THREE.Mesh(this.soulTailGeo, tintMat);
    tail.rotation.x = Math.PI;
    tail.position.y = -0.26;

    const halo = new THREE.Mesh(this.soulHaloGeo, haloMat);
    halo.rotation.x = Math.PI / 2;
    halo.position.y = 0.86;

    for (const sx of [-0.14, 0.14]) {
      const eye = new THREE.Mesh(this.soulEyeGeo, eyeMat);
      eye.position.set(sx, 0.27, 0.37);
      group.add(eye);
    }

    const wingL = new THREE.Mesh(this.soulWingGeo, bodyMat);
    wingL.position.set(-0.46, 0.18, -0.04);
    wingL.rotation.z = 1.12;
    const wingR = new THREE.Mesh(this.soulWingGeo, bodyMat);
    wingR.position.set(0.46, 0.18, -0.04);
    wingR.rotation.z = -1.12;

    group.add(shell, head, tail, halo, wingL, wingR);
    markNoAo(group);
    this.scene.add(group);
    this.koSouls.push({
      group,
      wingL,
      wingR,
      shellMat,
      mats: [bodyMat, tintMat, haloMat, eyeMat],
      baseX: x,
      baseZ: z,
      phase: Math.random() * Math.PI * 2,
      wispAccum: 0,
      age: 0,
      maxLife: 2.0,
    });
  }

  /**
   * Sleek Holographic Fresnel Dash Afterimages!
   */
  public spawnAfterimageTrail(fromX: number, fromZ: number, angle: number, dist: number, colorHex: number): void {
    const steps = this.qualityLevel === 'low' ? 2 : 3;
    for (let i = 0; i < steps; i++) {
      const frac = i / steps;
      const g = new THREE.Group();
      const mat = createHologramAfterimageMaterial(colorHex);
      mat.uniforms.uOpacity.value = 0.72 - frac * 0.12;
      const body = new THREE.Mesh(this.afterimageBodyGeo, mat);
      body.position.y = 1.05;
      const head = new THREE.Mesh(this.afterimageHeadGeo, mat);
      head.position.y = 1.82;
      g.add(body, head);
      g.position.set(fromX + Math.cos(angle) * dist * frac, 0, fromZ + Math.sin(angle) * dist * frac);
      g.rotation.y = -angle;
      markNoAo(g);
      this.scene.add(g);
      this.afterimages.push({
        group: g,
        mat,
        age: -i * 0.035,
        maxLife: 0.38,
      });
    }
  }

  /**
   * Festive Metallic-Foil Confetti + 3D Helical Curling Streamers + Golden Fountain Spark Bursts!
   */
  public spawnGoalConfetti(goalX: number, scoringTeam: number): void {
    const budget = this.budgetScale();
    const teamCols =
      scoringTeam === 0
        ? [0x38bdf8, 0x2563eb, 0xffd700, 0xffe45e, 0xffffff, 0x4ade80]
        : [0xfb7185, 0xef4444, 0xffd700, 0xffe45e, 0xffffff, 0xf472b6];
    const inwardX = goalX > 0 ? -1 : 1;
    const teamAccent = scoringTeam === 0 ? 0x38bdf8 : 0xfb7185;
    const cap = this.maxShards();

    for (const cannonZ of [-4.6, 4.6]) {
      // 1. Volumetric celebratory flare bursts at both goal cannons
      this.spawnStarburst(goalX + inwardX * 0.75, 2.35, cannonZ, 0xffd700, 2.2, 0.34);
      this.spawnStarburst(goalX + inwardX * 1.35, 3.05, cannonZ * 0.65, teamAccent, 1.8, 0.30);

      // 2. Golden & team fountain spark streak arcs shooting skyward
      const fountainSparks = Math.max(8, Math.round(14 * budget));
      for (let s = 0; s < fountainSparks; s++) {
        this.spawnSparkStreak(
          goalX,
          1.4 + Math.random() * 0.8,
          cannonZ + (Math.random() - 0.5) * 0.8,
          inwardX * (4.5 + Math.random() * 9.5) + (Math.random() - 0.5) * 4.5,
          11.0 + Math.random() * 9.5,
          (Math.random() - 0.5) * 9.5 - Math.sign(cannonZ) * 2.5,
          s % 2 === 0 ? 0xfff8cc : 0xffffff,
          s % 3 === 0 ? teamAccent : 0xffb300,
          { maxLife: 0.72 + Math.random() * 0.45, thickness: 0.88, lengthMult: 1.15, gravity: 18 },
        );
      }

      // 3. Tumbling metallic-foil confetti + sculpted 3D helical curling streamers
      const pieceCount = Math.max(18, Math.round(38 * budget));
      for (let i = 0; i < pieceCount; i++) {
        if (this.shards.length >= cap) {
          const oldest = this.shards.shift()!;
          this.scene.remove(oldest.mesh);
          this.disposeObject(oldest.mesh);
        }

        const isGoldMetallic = i % 3 === 0;
        const isStreamer = i % 4 === 0;
        const col = isGoldMetallic ? 0xffd54f : teamCols[i % teamCols.length];

        const mat = new THREE.MeshStandardMaterial({
          color: col,
          emissive: isGoldMetallic ? 0xffa000 : col,
          emissiveIntensity: isGoldMetallic ? 0.52 : 0.34,
          metalness: isGoldMetallic ? 0.92 : 0.65,
          roughness: isGoldMetallic ? 0.14 : 0.22,
          side: THREE.DoubleSide,
        });

        const geo = isStreamer ? this.curledStreamerGeo : this.confettiFoilGeo;
        const mesh = new THREE.Mesh(geo, mat);
        mesh.position.set(goalX, 1.5 + Math.random() * 1.6, cannonZ + (Math.random() - 0.5) * 1.4);
        const sc = isStreamer ? 0.95 + Math.random() * 0.65 : 0.9 + Math.random() * 0.85;
        mesh.scale.setScalar(sc);
        markNoAo(mesh);
        this.scene.add(mesh);

        this.shards.push({
          mesh,
          mat,
          vx: inwardX * (4.5 + Math.random() * 13.5) + (Math.random() - 0.5) * 6.5,
          vy: 10.5 + Math.random() * 12.5,
          vz: (Math.random() - 0.5) * 14.5 - Math.sign(cannonZ) * 3.5,
          rx: (Math.random() - 0.5) * 14,
          ry: (Math.random() - 0.5) * 14,
          rz: (Math.random() - 0.5) * 14,
          gravity: isStreamer ? 10.8 : 12.0,
          bounce: 0.14,
          flutter: 4.5 + Math.random() * 4.5,
          age: 0,
          maxLife: 2.3 + Math.random() * 0.95,
          baseScaleX: sc,
          baseScaleY: sc,
          baseScaleZ: sc,
        });
      }
    }
  }

  /**
   * Volumetric Pickup / Respawn Energy Ring + Rising 3D Beveled Crystal Motes (ZERO comic ink!).
   */
  public spawnPickupSparkles(x: number, z: number, colorHex: number): void {
    const group = new THREE.Group();
    group.position.set(x, 0.12, z);
    const mats: THREE.Material[] = [];

    const coreCol = new THREE.Color(colorHex).lerp(new THREE.Color(0xffffff), 0.55);
    const glowMat = new THREE.MeshStandardMaterial({
      color: coreCol,
      emissive: colorHex,
      emissiveIntensity: 2.35,
      roughness: 0.16,
      metalness: 0.25,
      transparent: true,
      opacity: 0.96,
      depthWrite: false,
    });
    const discMat = new THREE.MeshBasicMaterial({
      map: getAuraGlowTexture(),
      color: colorHex,
      transparent: true,
      opacity: 0.65,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    mats.push(glowMat, discMat);

    const glowDisc = new THREE.Mesh(this.unitPlaneGeo, discMat);
    glowDisc.rotation.x = -Math.PI / 2;
    glowDisc.scale.setScalar(2.6);
    group.add(glowDisc);

    const ring = new THREE.Mesh(this.pickupTorusGeo, glowMat);
    ring.rotation.x = Math.PI / 2;
    group.add(ring);

    const crystals: THREE.Mesh[] = [];
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const st = new THREE.Mesh(this.crystalMoteGeo, glowMat);
      st.position.set(Math.cos(a) * 0.95, 0.32 + (i % 3) * 0.38, Math.sin(a) * 0.95);
      st.scale.set(0.65, 1.3, 0.65);
      group.add(st);
      crystals.push(st);
    }

    markNoAo(group);
    this.scene.add(group);
    this.pickupBursts.push({ group, ring, glowDisc, crystals, mats, age: 0, maxLife: 0.52 });
  }

  // =========================================================
  // FRAME UPDATE
  // =========================================================
  public update(dt: number, camera: THREE.Camera): void {
    // 1. Fading Ground Decals
    for (let i = this.decals.length - 1; i >= 0; i--) {
      const d = this.decals[i];
      d.age += dt;
      if (d.age >= d.maxLife) {
        this.scene.remove(d.mesh);
        this.disposeObject(d.mesh);
        this.decals.splice(i, 1);
        continue;
      }
      const pop = Math.min(1, d.age / 0.11);
      d.mesh.scale.setScalar(d.targetScale * (0.45 + 0.55 * pop));
      const fadeStart = d.maxLife - 2.0;
      if (d.age > fadeStart) {
        d.mat.opacity = 0.92 * Math.max(0, 1 - (d.age - fadeStart) / 2.0);
      }
    }

    // 2. Multi-Stage Volumetric Explosion Flash Cores, Fresnel Blast Domes & Double Ground Shockwaves
    for (let i = this.blastDomes.length - 1; i >= 0; i--) {
      const bd = this.blastDomes[i];
      bd.age += dt;
      if (bd.age >= bd.maxLife) {
        this.scene.remove(bd.group);
        this.disposeObject(bd.group);
        this.blastDomes.splice(i, 1);
        continue;
      }
      const p = bd.age / bd.maxLife;
      const eased = 1 - Math.pow(1 - p, 2.4);

      // Flash core pops rapidly then collapses
      const coreLife = Math.min(1, p / 0.45);
      const coreSc = coreLife < 0.25 ? (0.35 + (coreLife / 0.25) * 1.15) * bd.scale : Math.max(0.02, (1.5 - (coreLife - 0.25) * 1.95) * bd.scale);
      bd.coreMesh.scale.setScalar(coreSc);
      bd.coreMat.opacity = Math.max(0, 1 - coreLife * 1.15);
      bd.coreMat.emissiveIntensity = 3.8 * Math.max(0, 1 - coreLife);
      bd.coreMesh.visible = coreLife < 0.95;

      // Translucent Fresnel heat/blast hemisphere expands across blast zone
      bd.domeMesh.scale.setScalar((0.45 + eased * 3.35) * bd.scale);
      bd.domeMat.uniforms.uTime.value = bd.age;
      bd.domeMat.uniforms.uOpacity.value = Math.max(0, Math.pow(1 - p, 1.35) * 0.94);

      // Smooth 3D beveled torus shockwave races across the pitch
      const ringR = (0.42 + Math.pow(p, 0.58) * 3.95) * bd.scale;
      bd.torusMesh.scale.set(ringR, ringR, Math.max(0.18, (1 - p * 0.72) * 0.85));
      bd.torusMat.opacity = Math.max(0, (1 - p) * 0.95);
      bd.torusMat.emissiveIntensity = 2.65 * Math.max(0, 1 - p * 0.75);

      // Radial dust / turf-scuff ground wave hugs y = 0.05 behind the torus
      const waveR = (0.48 + Math.pow(p, 0.68) * 4.3) * bd.scale;
      bd.waveMesh.scale.setScalar(waveR);
      bd.waveMat.opacity = Math.max(0, Math.pow(1 - p, 1.15) * 0.76);
    }

    // 3. Billowing Volumetric Fireball & Sculpted Smoke Puffs
    for (let i = this.smokePuffs.length - 1; i >= 0; i--) {
      const pf = this.smokePuffs[i];
      pf.age += dt;
      if (pf.age >= pf.maxLife) {
        this.scene.remove(pf.mesh);
        this.disposeObject(pf.mesh);
        this.smokePuffs.splice(i, 1);
        continue;
      }
      const p = pf.age / pf.maxLife;
      const damp = Math.exp(-pf.drag * dt);
      pf.vx *= damp;
      pf.vz *= damp;
      pf.vy = pf.vy * Math.exp(-pf.drag * 0.65 * dt) + pf.buoyancy * dt;

      pf.mesh.position.x += pf.vx * dt;
      pf.mesh.position.y = Math.max(0.28, pf.mesh.position.y + pf.vy * dt);
      pf.mesh.position.z += pf.vz * dt;
      pf.mesh.rotation.x += pf.rx * dt;
      pf.mesh.rotation.y += pf.ry * dt;
      pf.mesh.rotation.z += pf.rz * dt;

      // Inflate quickly into plush billowing lobes, then smoothly deflate & dissolve at tail
      let sc: number;
      if (p < 0.24) {
        const t = p / 0.24;
        const easeOut = 1 - Math.pow(1 - t, 2.5);
        sc = pf.startScale + (pf.peakScale - pf.startScale) * easeOut;
      } else if (p < 0.72) {
        sc = pf.peakScale * (1.0 + ((p - 0.24) / 0.48) * 0.16);
      } else {
        const t = (p - 0.72) / 0.28;
        sc = pf.peakScale * 1.16 * Math.max(0.02, 1 - t * t * 0.82);
      }
      pf.mesh.scale.setScalar(sc);

      // Fireball color ramp: bright fiery orange-gold -> crimson ember -> warm-lit charcoal smoke
      if (pf.isFireball) {
        if (p < 0.34) {
          const t = p / 0.34;
          this.tmpColor.copy(pf.startColor).lerp(pf.midColor, t);
          pf.mat.color.copy(this.tmpColor);
          pf.mat.emissiveIntensity = pf.startEmissive * (1 - t * 0.55);
          pf.mat.roughness = 0.56 + t * 0.26;
        } else {
          const t = Math.min(1, (p - 0.34) / 0.32);
          this.tmpColor.copy(pf.midColor).lerp(pf.endColor, t);
          pf.mat.color.copy(this.tmpColor);
          pf.mat.emissiveIntensity = pf.startEmissive * 0.45 * Math.pow(1 - t, 2.0);
          pf.mat.roughness = 0.82 + t * 0.12;
        }
      } else {
        this.tmpColor.copy(pf.startColor).lerp(pf.endColor, p);
        pf.mat.color.copy(this.tmpColor);
        pf.mat.emissiveIntensity = pf.startEmissive * Math.max(0, 1 - p * 1.4);
      }

      if (p > 0.62) {
        const fade = Math.max(0, 1 - (p - 0.62) / 0.38);
        pf.mat.opacity = pf.baseOpacity * fade;
        pf.mat.depthWrite = pf.mat.opacity > 0.55;
      }
    }

    // 4. Velocity-Aligned Streaking Luminous Sparks
    for (let i = this.sparkStreaks.length - 1; i >= 0; i--) {
      const sp = this.sparkStreaks[i];
      sp.age += dt;
      if (sp.age >= sp.maxLife) {
        this.scene.remove(sp.mesh);
        this.disposeObject(sp.mesh);
        this.sparkStreaks.splice(i, 1);
        continue;
      }
      const p = sp.age / sp.maxLife;
      sp.vy -= sp.gravity * dt;
      sp.vx *= Math.exp(-1.1 * dt);
      sp.vz *= Math.exp(-1.1 * dt);

      sp.mesh.position.x += sp.vx * dt;
      sp.mesh.position.y += sp.vy * dt;
      sp.mesh.position.z += sp.vz * dt;

      if (sp.mesh.position.y < 0.08 && sp.gravity > 0) {
        sp.mesh.position.y = 0.08;
        if (Math.abs(sp.vy) > 1.8 && sp.bounce > 0) {
          sp.vy = -sp.vy * sp.bounce;
          sp.vx *= 0.68;
          sp.vz *= 0.68;
        } else {
          sp.vy = 0;
          sp.vx *= 0.55;
          sp.vz *= 0.55;
        }
      }

      // Orient needle strictly along live 3D velocity vector and stretch with speed!
      const speed = Math.hypot(sp.vx, sp.vy, sp.vz);
      if (speed > 0.15) {
        this.tmpLook.set(
          sp.mesh.position.x + sp.vx,
          sp.mesh.position.y + sp.vy,
          sp.mesh.position.z + sp.vz,
        );
        sp.mesh.lookAt(this.tmpLook);
      }
      const shrink = 1 - p * 0.72;
      const stretch = Math.min(2.6, Math.max(0.35, speed * 0.092)) * sp.lengthMult * shrink;
      const thick = sp.thickness * shrink;
      sp.mesh.scale.set(thick, thick, stretch);

      this.tmpColor.copy(sp.startColor).lerp(sp.endColor, Math.min(1, p * 1.2));
      sp.mat.color.copy(this.tmpColor);
      sp.mat.emissive.copy(this.tmpColor);
      sp.mat.emissiveIntensity = 3.1 * Math.max(0.15, 1 - p * 0.78);
      sp.mat.opacity = Math.max(0, 1 - p * p);
    }

    // 5. Volumetric Impact Flash Bursts
    for (let i = this.starbursts.length - 1; i >= 0; i--) {
      const sb = this.starbursts[i];
      sb.age += dt;
      if (sb.age >= sb.maxLife) {
        this.scene.remove(sb.group);
        this.disposeObject(sb.group);
        this.starbursts.splice(i, 1);
        continue;
      }
      const p = sb.age / sb.maxLife;
      const eased = 1 - Math.pow(1 - p, 2.3);
      const coreSc = p < 0.25 ? (0.35 + (p / 0.25) * 0.85) * sb.maxScale : Math.max(0.03, (1.2 - (p - 0.25) * 1.45) * sb.maxScale);
      sb.coreMesh.scale.setScalar(coreSc);
      sb.coreMat.opacity = Math.max(0, 1 - p * 1.25);

      sb.domeMesh.scale.setScalar((0.45 + eased * 1.85) * sb.maxScale);
      sb.domeMat.uniforms.uTime.value = sb.age;
      sb.domeMat.uniforms.uOpacity.value = Math.max(0, (1 - p) * 0.92);

      sb.ringMesh.scale.setScalar((0.42 + eased * 2.15) * sb.maxScale);
      sb.ringMat.opacity = Math.max(0, (1 - p) * 0.94);
    }

    // 6. Beveled 3D Directional Air-Kick Compression Rings
    for (let i = this.kickRings.length - 1; i >= 0; i--) {
      const kr = this.kickRings[i];
      kr.age += dt;
      if (kr.age >= kr.maxLife) {
        this.scene.remove(kr.group);
        this.disposeObject(kr.group);
        this.kickRings.splice(i, 1);
        continue;
      }
      const p = kr.age / kr.maxLife;
      kr.group.position.x += kr.vx * dt * (1 - p * 0.85);
      kr.group.position.z += kr.vz * dt * (1 - p * 0.85);
      kr.group.scale.setScalar(0.35 + Math.pow(p, 0.52) * kr.maxScale);
      kr.innerRing.position.z = -0.18 - p * 0.35;
      kr.outerRing.rotation.z += dt * 7.0;

      const op = Math.max(0, (1 - p) * 0.94);
      kr.outerMat.opacity = op;
      kr.innerMat.opacity = Math.max(0, 1 - p * 1.22);
      kr.shellMat.uniforms.uTime.value = kr.age;
      kr.shellMat.uniforms.uOpacity.value = op * 0.65;
    }

    // 7. Sculpted 3D Sweeping Volumetric Slash Arcs
    for (let i = this.slashArcs.length - 1; i >= 0; i--) {
      const sa = this.slashArcs[i];
      sa.age += dt;
      if (sa.age >= sa.maxLife) {
        this.scene.remove(sa.group);
        this.disposeObject(sa.group);
        this.slashArcs.splice(i, 1);
        continue;
      }
      const p = sa.age / sa.maxLife;
      const eased = 1 - Math.pow(1 - p, 2.3);
      sa.group.rotation.y = sa.startYaw + sa.sweep * eased;
      sa.group.scale.setScalar(sa.baseScale * (0.72 + eased * 0.45));
      const op = p > 0.42 ? Math.max(0, 1 - (p - 0.42) / 0.58) : 0.98;
      sa.bladeMat.uniforms.uTime.value = sa.age;
      sa.bladeMat.uniforms.uOpacity.value = op;
      sa.coreMat.opacity = op * 0.92;
      sa.trailMat.opacity = op * 0.42;
    }

    // 8. Physical 3D Shards (Ice Crystals, PBR Debris Chunks, Biome Turf/Snow/Sand Chips, Metallic Confetti & Streamers, Speed Needles)
    for (let i = this.shards.length - 1; i >= 0; i--) {
      const s = this.shards[i];
      s.age += dt;
      if (s.age >= s.maxLife) {
        this.scene.remove(s.mesh);
        this.disposeObject(s.mesh);
        this.shards.splice(i, 1);
        continue;
      }
      const p = s.age / s.maxLife;
      s.vy -= s.gravity * dt;
      if (s.flutter > 0) {
        s.vy = Math.max(s.vy, -3.4);
        s.vx *= Math.pow(0.28, dt);
        s.vz *= Math.pow(0.28, dt);
        s.mesh.position.x += Math.sin(s.age * s.flutter + i) * 1.45 * dt;
        s.mesh.position.z += Math.cos(s.age * s.flutter * 0.8 + i) * 0.75 * dt;
      }
      s.mesh.position.x += s.vx * dt;
      s.mesh.position.y += s.vy * dt;
      s.mesh.position.z += s.vz * dt;
      if (s.mesh.position.y < 0.12 && s.gravity > 0) {
        s.mesh.position.y = 0.12;
        if (Math.abs(s.vy) > 1.8 && s.bounce > 0) {
          s.vy = -s.vy * s.bounce;
          s.vx *= 0.66;
          s.vz *= 0.66;
        } else {
          s.vy = 0;
          s.vx *= 0.52;
          s.vz *= 0.52;
        }
      }
      s.mesh.rotation.x += s.rx * dt;
      s.mesh.rotation.y += s.ry * dt;
      s.mesh.rotation.z += s.rz * dt;
      if (p > 0.68) {
        const shrink = Math.max(0.02, 1 - (p - 0.68) / 0.32);
        s.mesh.scale.set(s.baseScaleX * shrink, s.baseScaleY * shrink, s.baseScaleZ * shrink);
      }
    }

    // 9. Volumetric Electric Plasma Pillars
    for (let i = this.electricPillars.length - 1; i >= 0; i--) {
      const ep = this.electricPillars[i];
      ep.age += dt;
      if (ep.age >= ep.maxLife) {
        this.scene.remove(ep.group);
        this.disposeObject(ep.group);
        this.electricPillars.splice(i, 1);
        continue;
      }
      const p = ep.age / ep.maxLife;
      ep.group.rotation.y += dt * 14;
      ep.columnMat.uniforms.uTime.value = ep.age;
      ep.columnMat.uniforms.uOpacity.value = Math.max(0, (1 - p) * 0.94);
      for (let r = 0; r < ep.rings.length; r++) {
        ep.rings[r].position.y += (4.5 + r * 1.4) * dt;
        ep.rings[r].scale.setScalar(1.0 + p * (0.9 + r * 0.25));
      }
      const flicker = Math.random() > 0.16 ? 1 - p * 0.72 : 0.28;
      for (const m of ep.mats) {
        if (m !== ep.columnMat && 'opacity' in m) {
          (m as THREE.MeshStandardMaterial).opacity = flicker;
        }
      }
    }

    // 10. Volumetric 3D Sky Star-KO Flare Pings
    for (let i = this.skyPings.length - 1; i >= 0; i--) {
      const sp = this.skyPings[i];
      sp.age += dt;
      if (sp.age >= sp.maxLife) {
        this.scene.remove(sp.group);
        this.disposeObject(sp.group);
        this.skyPings.splice(i, 1);
        continue;
      }
      const p = sp.age / sp.maxLife;
      sp.group.lookAt(camera.position);
      const starSc = p < 0.22 ? (p / 0.22) * 3.1 : 3.1 * (1 - (p - 0.22) / 0.78);
      sp.coreStar.scale.setScalar(Math.max(0.05, starSc));
      sp.coreStar.rotation.z = p * 2.6;
      sp.coreStar.rotation.x = p * 1.4;
      sp.haloDome.scale.setScalar(0.65 + Math.pow(p, 0.55) * 3.4);
      sp.haloMat.uniforms.uTime.value = sp.age;
      sp.haloMat.uniforms.uOpacity.value = Math.max(0, (1 - p) * 0.9);
      sp.ring.scale.setScalar(0.6 + p * 4.4);
      const op = Math.max(0, 1 - p * 0.9);
      for (const m of sp.mats) {
        if ('opacity' in m) (m as THREE.MeshStandardMaterial).opacity = op;
      }
    }

    // 11. Translucent Pixar Winged KO Spirits
    for (let i = this.koSouls.length - 1; i >= 0; i--) {
      const ks = this.koSouls[i];
      ks.age += dt;
      if (ks.age >= ks.maxLife) {
        this.scene.remove(ks.group);
        this.disposeObject(ks.group);
        this.koSouls.splice(i, 1);
        continue;
      }
      const p = ks.age / ks.maxLife;
      ks.group.position.y += 2.75 * dt;
      ks.group.position.x = ks.baseX + Math.sin(ks.age * 4.5 + ks.phase) * 0.62;
      ks.group.position.z = ks.baseZ + Math.cos(ks.age * 3.8 + ks.phase) * 0.34;
      const flap = Math.sin(ks.age * 24) * 0.55;
      ks.wingL.rotation.z = 1.12 + flap;
      ks.wingR.rotation.z = -1.12 - flap;
      ks.shellMat.uniforms.uTime.value = ks.age;
      if (p > 0.65) {
        const op = Math.max(0, 1 - (p - 0.65) / 0.35);
        ks.shellMat.uniforms.uOpacity.value = op * 0.68;
        for (const m of ks.mats) {
          if ('opacity' in m) (m as THREE.MeshStandardMaterial).opacity = op * 0.9;
        }
      }
    }

    // 12. Holographic Fresnel Dash Afterimages
    for (let i = this.afterimages.length - 1; i >= 0; i--) {
      const af = this.afterimages[i];
      af.age += dt;
      if (af.age < 0) continue;
      if (af.age >= af.maxLife) {
        this.scene.remove(af.group);
        this.disposeObject(af.group);
        this.afterimages.splice(i, 1);
        continue;
      }
      const p = af.age / af.maxLife;
      af.mat.uniforms.uTime.value = af.age;
      af.mat.uniforms.uOpacity.value = Math.max(0, (1 - p) * 0.72);
      af.group.scale.set(1 + p * 0.14, 1 - p * 0.08, 1 + p * 0.14);
    }

    // 13. Volumetric Pickup / Respawn Energy Rings & Rising 3D Crystal Motes
    for (let i = this.pickupBursts.length - 1; i >= 0; i--) {
      const pb = this.pickupBursts[i];
      pb.age += dt;
      if (pb.age >= pb.maxLife) {
        this.scene.remove(pb.group);
        this.disposeObject(pb.group);
        this.pickupBursts.splice(i, 1);
        continue;
      }
      const p = pb.age / pb.maxLife;
      pb.ring.scale.setScalar(0.62 + Math.pow(p, 0.58) * 2.15);
      pb.ring.position.y = p * 2.35;
      pb.glowDisc.scale.setScalar(2.4 + p * 2.2);
      pb.group.rotation.y += dt * 7.5;
      for (let j = 0; j < pb.crystals.length; j++) {
        pb.crystals[j].position.y += 4.2 * dt;
        pb.crystals[j].rotation.y += dt * 9.0;
        const cs = Math.max(0.05, 1 - p * 0.8);
        pb.crystals[j].scale.set(0.65 * cs, 1.3 * cs, 0.65 * cs);
      }
      const op = Math.max(0, 1 - p);
      for (const m of pb.mats) {
        if ('opacity' in m) (m as THREE.MeshBasicMaterial).opacity = op;
      }
    }
  }
}
