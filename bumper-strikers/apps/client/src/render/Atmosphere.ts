import * as THREE from 'three';
import { ARENA, type BiomeId } from '@bumper/shared';

/**
 * Off-pitch Toybox Atmosphere:
 * 1) 6 dramatic diagonal volumetric sunlight shafts (tapered Fresnel light cones paired
 *    with window-slat striated beam ribbons) pouring across the north stands, clubhouse
 *    roof, scoreboard, and far sidelines — strictly OFF the playable pitch center.
 * 2) GPU-animated biome-specific drifting motes kept strictly in the sunlit volume OFF
 *    the playable court:
 *      - Meadow: luminous golden sunlit pollen/dust + occasional drifting tiny sunlit leaf/sparkle flecks
 *      - Peak: crisp sparkling diamond snow flecks drifting diagonally
 *      - Canyon: warm glowing sunset embers & golden sand motes
 * 3) Painterly far horizon height-fog helper for distant park ground & background trees only.
 */

const MAX_MOTES = 400;

interface BiomeAtmoStyle {
  shaftColor: number;
  shaftCoreColor: number;
  shaftOpacity: number;
  moteColorA: number;
  moteColorB: number;
  moteLeafColor: number;
  moteAlpha: number;
  driftSpeed: [number, number, number]; // x, y, z drift
  biomeMode: number; // 0 = meadow, 1 = peak, 2 = canyon
  fogColor: number;
  horizonSunColor: number;
  fogNear: number;
  fogFar: number;
  heightFogTop: number;
}

export const BIOME_ATMO: Record<BiomeId, BiomeAtmoStyle> = {
  meadow: {
    shaftColor: 0xffe296,
    shaftCoreColor: 0xfff9e2,
    shaftOpacity: 0.12,
    moteColorA: 0xfffbe0,
    moteColorB: 0xffd54f,
    moteLeafColor: 0xbef264,
    moteAlpha: 0.72,
    driftSpeed: [-0.55, -0.22, 0.18],
    biomeMode: 0,
    fogColor: 0x8ec2e6,
    horizonSunColor: 0xdccaa4,
    fogNear: 84,
    fogFar: 210,
    heightFogTop: 11.0,
  },
  peak: {
    shaftColor: 0xdaf4ff,
    shaftCoreColor: 0xffffff,
    shaftOpacity: 0.11,
    moteColorA: 0xffffff,
    moteColorB: 0x9ee4ff,
    moteLeafColor: 0xe0f7ff,
    moteAlpha: 0.80,
    driftSpeed: [-1.15, -2.05, 0.38],
    biomeMode: 1,
    fogColor: 0x8cb8d8,
    horizonSunColor: 0xbcd8ec,
    fogNear: 86,
    fogFar: 215,
    heightFogTop: 12.5,
  },
  canyon: {
    shaftColor: 0xffb866,
    shaftCoreColor: 0xffebc0,
    shaftOpacity: 0.14,
    moteColorA: 0xffe494,
    moteColorB: 0xff7034,
    moteLeafColor: 0xffba52,
    moteAlpha: 0.76,
    driftSpeed: [-1.45, 0.32, 0.24],
    biomeMode: 2,
    fogColor: 0xd89660,
    horizonSunColor: 0xe0b57c,
    fogNear: 78,
    fogFar: 205,
    heightFogTop: 11.5,
  },
};

// Shared height-fog uniforms updated per biome so distant ground/trees softly melt into painterly sunlit horizon air.
const HEIGHT_FOG_UNIFORMS = {
  uHFogColor: { value: new THREE.Color(BIOME_ATMO.meadow.fogColor) },
  uHFogSunColor: { value: new THREE.Color(BIOME_ATMO.meadow.horizonSunColor) },
  uHFogNear: { value: 64.0 },
  uHFogFar: { value: 162.0 },
  uHFogHeight: { value: BIOME_ATMO.meadow.heightFogTop },
};

/**
 * Adds painterly far-distance sunlit horizon height-fog to distant environment materials
 * (park ground, background trees). Never affects anything inside the play area (< 64u from camera).
 */
export function applyFarHeightFog(mat: THREE.Material): void {
  const prev = mat.onBeforeCompile;
  mat.onBeforeCompile = (shader, renderer) => {
    prev?.(shader, renderer);
    shader.uniforms.uHFogColor = HEIGHT_FOG_UNIFORMS.uHFogColor;
    shader.uniforms.uHFogSunColor = HEIGHT_FOG_UNIFORMS.uHFogSunColor;
    shader.uniforms.uHFogNear = HEIGHT_FOG_UNIFORMS.uHFogNear;
    shader.uniforms.uHFogFar = HEIGHT_FOG_UNIFORMS.uHFogFar;
    shader.uniforms.uHFogHeight = HEIGHT_FOG_UNIFORMS.uHFogHeight;

    shader.vertexShader =
      `varying vec3 vHFogWorldPos;\n` +
      shader.vertexShader.replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
         vec4 hfp = vec4(transformed, 1.0);
         #ifdef USE_INSTANCING
           hfp = instanceMatrix * hfp;
         #endif
         vHFogWorldPos = (modelMatrix * hfp).xyz;`,
      );

    shader.fragmentShader =
      `uniform vec3 uHFogColor;
       uniform vec3 uHFogSunColor;
       uniform float uHFogNear;
       uniform float uHFogFar;
       uniform float uHFogHeight;
       varying vec3 vHFogWorldPos;\n` +
      shader.fragmentShader.replace(
        '#include <fog_fragment>',
        `#include <fog_fragment>
         vec3 hfVec = vHFogWorldPos - cameraPosition;
         float hfDist = length(hfVec);
         float hfDistF = smoothstep(uHFogNear, uHFogFar, hfDist);
         float hfHeightF = 1.0 - smoothstep(-1.0, uHFogHeight, vHFogWorldPos.y);
         // Subtle sunlit horizon warmth sweeping gently from the upper-right afternoon sun direction
         float hfSunSide = smoothstep(-0.35, 0.75, normalize(hfVec).x * 0.65 - normalize(hfVec).z * 0.55);
         vec3 hfTint = mix(uHFogColor, uHFogSunColor, hfSunSide * (0.32 + 0.25 * (1.0 - hfHeightF)));
         float hfAmt = clamp(hfDistF * (0.42 + 0.44 * hfHeightF), 0.0, 0.62);
         gl_FragColor.rgb = mix(gl_FragColor.rgb, hfTint, hfAmt);`,
      );
  };
  mat.customProgramCacheKey = () => 'far-height-fog-v2';
}

interface ShaftSpec {
  x: number;
  y: number;
  z: number;
  w: number;
  h: number;
  topR: number;
  botR: number;
  rx: number;
  ry: number;
  rz: number;
  phase: number;
  intensity: number;
}

export class ToyboxAtmosphere {
  public readonly group = new THREE.Group();
  private shaftRibbonMat: THREE.ShaderMaterial;
  private shaftConeMat: THREE.ShaderMaterial;
  private shaftsGroup = new THREE.Group();
  private motesPoints: THREE.Points;
  private motesMat: THREE.ShaderMaterial;
  private motesGeo: THREE.BufferGeometry;
  private enabled = true;
  private moteCap = MAX_MOTES;

  constructor() {
    this.group.name = 'ToyboxAtmosphere';
    this.group.userData.noAo = true;
    this.shaftsGroup.userData.noAo = true;

    // 1A. Window-slat striated sunlight ribbon shader (crisp Ref-3 golden slats + gentle pulse shimmer)
    this.shaftRibbonMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      uniforms: {
        uColor: { value: new THREE.Color(BIOME_ATMO.meadow.shaftColor) },
        uCoreColor: { value: new THREE.Color(BIOME_ATMO.meadow.shaftCoreColor) },
        uOpacity: { value: BIOME_ATMO.meadow.shaftOpacity },
        uTime: { value: 0 },
      },
      vertexShader: /* glsl */ `
        attribute float aPhase;
        attribute float aStrength;
        varying vec2 vUv;
        varying vec3 vNormalV;
        varying vec3 vViewDir;
        varying float vPhase;
        varying float vStrength;
        void main() {
          vUv = uv;
          vPhase = aPhase;
          vStrength = aStrength;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vViewDir = normalize(-mv.xyz);
          vNormalV = normalize(normalMatrix * normal);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor;
        uniform vec3 uCoreColor;
        uniform float uOpacity;
        uniform float uTime;
        varying vec2 vUv;
        varying vec3 vNormalV;
        varying vec3 vViewDir;
        varying float vPhase;
        varying float vStrength;
        void main() {
          // Soft horizontal beam envelope with bright warm center
          float across = max(0.0, sin(vUv.x * 3.14159265));
          float envelope = across > 0.0 ? pow(across, 1.45) : 0.0;
          // Smooth top-to-bottom beam falloff (stronger near upper window, airy scatter near stands)
          float along = smoothstep(0.0, 0.28, vUv.y) * smoothstep(1.0, 0.08, vUv.y);
          float heightBoost = 0.68 + 0.55 * vUv.y;

          // Crisp sculpted window-blind slat striations + fine harmonic shimmer rays
          float slatPrimary = smoothstep(-0.35, 0.72, sin(vUv.x * 20.0 + vPhase * 1.7 + uTime * 0.14));
          float slatFine = 0.5 + 0.5 * sin(vUv.x * 42.0 - uTime * 0.22 + vPhase * 3.1);
          float bands = 0.42 + 0.46 * slatPrimary + 0.22 * slatFine;

          // Gentle golden afternoon pulse shimmer
          float pulse = 0.90 + 0.10 * sin(uTime * 0.85 + vPhase * 2.3 + vUv.y * 2.5);

          // Edge-on fade so ribbon never reads as a flat card
          float ndv = abs(dot(normalize(vNormalV), normalize(vViewDir)));
          float facing = ndv > 0.0 ? pow(ndv, 0.58) : 0.0;
          float a = envelope * along * heightBoost * bands * pulse * facing * uOpacity * vStrength;
          if (a < 0.002) discard;

          float coreMask = (across > 0.0 ? pow(across, 2.4) : 0.0) * (0.4 + 0.6 * slatPrimary);
          vec3 col = mix(uColor, uCoreColor, clamp(coreMask * 0.65, 0.0, 0.75));
          // AdditiveBlending uses SRC_ALPHA * ONE; keep alpha un-squared so shaftOpacity reads accurately
          gl_FragColor = vec4(col, clamp(a, 0.0, 0.85));
        }
      `,
    });

    // 1B. Soft 3D volumetric light-cone wrapper so shafts stay visibly volumetric from every camera pan angle
    this.shaftConeMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.FrontSide,
      uniforms: {
        uColor: { value: new THREE.Color(BIOME_ATMO.meadow.shaftColor) },
        uCoreColor: { value: new THREE.Color(BIOME_ATMO.meadow.shaftCoreColor) },
        uOpacity: { value: BIOME_ATMO.meadow.shaftOpacity },
        uTime: { value: 0 },
      },
      vertexShader: /* glsl */ `
        attribute float aPhase;
        attribute float aStrength;
        varying vec2 vUv;
        varying vec3 vNormalV;
        varying vec3 vViewDir;
        varying float vPhase;
        varying float vStrength;
        void main() {
          vUv = uv;
          vPhase = aPhase;
          vStrength = aStrength;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vViewDir = normalize(-mv.xyz);
          vNormalV = normalize(normalMatrix * normal);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor;
        uniform vec3 uCoreColor;
        uniform float uOpacity;
        uniform float uTime;
        varying vec2 vUv;
        varying vec3 vNormalV;
        varying vec3 vViewDir;
        varying float vPhase;
        varying float vStrength;
        void main() {
          // Volumetric cylinder limb-darkening: thickest through center of cone, silky zero at silhouette edge
          float ndv = abs(dot(normalize(vNormalV), normalize(vViewDir)));
          float core = ndv > 0.0 ? pow(ndv, 1.75) : 0.0;
          float along = smoothstep(0.0, 0.30, vUv.y) * smoothstep(1.0, 0.10, vUv.y);
          float topBias = 0.58 + 0.58 * vUv.y;
          float ribs = 0.78 + 0.22 * sin(vUv.x * 25.1327 + vPhase + uTime * 0.12);
          float pulse = 0.92 + 0.08 * sin(uTime * 0.72 + vPhase * 1.9);

          float a = core * along * topBias * ribs * pulse * uOpacity * 0.50 * vStrength;
          if (a < 0.002) discard;

          vec3 col = mix(uColor, uCoreColor, core * 0.45);
          gl_FragColor = vec4(col, clamp(a, 0.0, 0.75));
        }
      `,
    });

    // 6 angled volumetric sunlight & floodlight shafts aligned with the primary sun (34, 52, 28)
    // and NW/NE stadium floodlight towers (-34, 18, -24) / (34, 18, -24), sweeping across the
    // clubhouse roof, north bleachers, scoreboard, and far sidelines — strictly OFF the playable pitch!
    const shaftSpecs: ShaftSpec[] = [
      // 1. Clubhouse roof & snack counter golden sunbeam (aligned with primary sun ray)
      { x: -23.5, y: 12.4, z: -ARENA.halfZ - 7.0, w: 12.5, h: 31, topR: 3.1, botR: 6.4, rx: 0.34, ry: 0.12, rz: -0.56, phase: 0.3, intensity: 1.04 },
      // 2. West bleacher & bunting sunbeam (north-center-left)
      { x: -9.5,  y: 13.2, z: -ARENA.halfZ - 6.6, w: 14.5, h: 33, topR: 3.5, botR: 7.2, rx: 0.34, ry: 0.06, rz: -0.55, phase: 1.4, intensity: 1.10 },
      // 3. Center-east bleacher & sign hero sunbeam (north-center-right)
      { x: 6.8,   y: 13.4, z: -ARENA.halfZ - 6.8, w: 15.0, h: 33, topR: 3.6, botR: 7.4, rx: 0.34, ry: -0.04, rz: -0.55, phase: 2.6, intensity: 1.14 },
      // 4. Physical flip-scoreboard sunbeam (north-east)
      { x: 22.2,  y: 12.6, z: -ARENA.halfZ - 6.0, w: 13.0, h: 31, topR: 3.1, botR: 6.5, rx: 0.34, ry: -0.10, rz: -0.56, phase: 3.8, intensity: 1.06 },
      // 5. NW stadium floodlight tower volumetric cone (angled down-east from (-34, 18, -24), off-pitch)
      { x: -ARENA.halfW - 4.4, y: 11.8, z: -ARENA.halfZ - 2.6, w: 10.2, h: 26, topR: 2.2, botR: 5.4, rx: -0.32, ry: 0.28, rz: 0.50, phase: 4.7, intensity: 0.94 },
      // 6. NE stadium floodlight tower volumetric cone (angled down-west from (34, 18, -24), off-pitch)
      { x: ARENA.halfW + 4.4,  y: 11.8, z: -ARENA.halfZ - 2.6, w: 10.2, h: 26, topR: 2.2, botR: 5.4, rx: -0.32, ry: -0.28, rz: -0.50, phase: 5.5, intensity: 0.98 },
    ];

    const attachShaftAttrs = (geo: THREE.BufferGeometry, phase: number, strength: number): void => {
      const count = geo.attributes.position.count;
      const phases = new Float32Array(count).fill(phase);
      const strengths = new Float32Array(count).fill(strength);
      geo.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
      geo.setAttribute('aStrength', new THREE.BufferAttribute(strengths, 1));
    };

    for (const s of shaftSpecs) {
      const holder = new THREE.Group();
      holder.position.set(s.x, s.y, s.z);
      holder.rotation.set(s.rx, s.ry, s.rz);
      holder.userData.noAo = true;

      // Volumetric tapered light cone
      const coneGeo = new THREE.CylinderGeometry(s.topR, s.botR, s.h, 16, 1, true);
      attachShaftAttrs(coneGeo, s.phase, s.intensity);
      const coneMesh = new THREE.Mesh(coneGeo, this.shaftConeMat);
      coneMesh.renderOrder = 4;
      coneMesh.userData.noAo = true;

      // Crisp striated interior window-slat ribbon
      const ribbonGeo = new THREE.PlaneGeometry(s.w, s.h);
      attachShaftAttrs(ribbonGeo, s.phase, s.intensity);
      const ribbonMesh = new THREE.Mesh(ribbonGeo, this.shaftRibbonMat);
      ribbonMesh.renderOrder = 4;
      ribbonMesh.userData.noAo = true;

      holder.add(coneMesh, ribbonMesh);
      this.shaftsGroup.add(holder);
    }
    this.group.add(this.shaftsGroup);

    // 2. GPU-animated sunlit motes strictly OFF the playable pitch center
    const positions = new Float32Array(MAX_MOTES * 3);
    // aSeed: [phase, size, colorMix, kindFlag]
    // kindFlag: < 0.80 => luminous dust/pollen/snow/ember mote; >= 0.80 => drifting sunlit leaf/sparkle fleck
    const seeds = new Float32Array(MAX_MOTES * 4);
    // aZone: [wrapHalfX, minY, spanY] so sideline motes NEVER drift onto the pitch!
    const zones = new Float32Array(MAX_MOTES * 3);

    for (let i = 0; i < MAX_MOTES; i++) {
      let x = 0;
      let y = 0;
      let z = 0;
      let wrapHalfX = 6.5;
      let minY = 2.0;
      let spanY = 16.0;

      const r = (i * 0.61803398875) % 1;
      if (r < 0.64) {
        // Concentrated inside the golden north-stand / clubhouse / scoreboard sunlight shafts
        x = (Math.random() - 0.5) * 78;
        y = 2.2 + Math.random() * 15.5;
        z = -ARENA.halfZ - 2.6 - Math.random() * 16.5;
        wrapHalfX = 7.0;
        minY = 2.0;
        spanY = 16.5;
      } else if (r < 0.88) {
        // Strictly outside west & east goal fences (kept well clear of ARENA.halfW + 3.4 fence!)
        const side = i % 2 === 0 ? -1 : 1;
        x = side * (ARENA.halfW + 6.4 + Math.random() * 10.5);
        y = 2.0 + Math.random() * 12.5;
        z = -ARENA.halfZ - 2.0 + Math.random() * (ARENA.halfZ * 1.9);
        wrapHalfX = 2.2; // stays >= ARENA.halfW + 4.2 at all times
        minY = 1.8;
        spanY = 13.5;
      } else {
        // High upper-window canopy air behind north touchline
        x = (Math.random() - 0.5) * 66;
        y = 12.8 + Math.random() * 8.2;
        z = -ARENA.halfZ - 1.5 - Math.random() * 12.0;
        wrapHalfX = 6.0;
        minY = 11.8;
        spanY = 9.5;
      }

      positions[i * 3] = x;
      positions[i * 3 + 1] = y;
      positions[i * 3 + 2] = z;

      const isSpecialFleck = ((i * 17) % 100) / 100;
      seeds[i * 4] = Math.random() * 100.0;
      seeds[i * 4 + 1] = isSpecialFleck >= 0.80 ? 4.4 + Math.random() * 3.0 : 2.8 + Math.random() * 3.2;
      seeds[i * 4 + 2] = Math.random();
      seeds[i * 4 + 3] = isSpecialFleck;

      zones[i * 3] = wrapHalfX;
      zones[i * 3 + 1] = minY;
      zones[i * 3 + 2] = spanY;
    }

    this.motesGeo = new THREE.BufferGeometry();
    this.motesGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    this.motesGeo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 4));
    this.motesGeo.setAttribute('aZone', new THREE.BufferAttribute(zones, 3));

    this.motesMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) },
        uColorA: { value: new THREE.Color(BIOME_ATMO.meadow.moteColorA) },
        uColorB: { value: new THREE.Color(BIOME_ATMO.meadow.moteColorB) },
        uLeafColor: { value: new THREE.Color(BIOME_ATMO.meadow.moteLeafColor) },
        uAlpha: { value: BIOME_ATMO.meadow.moteAlpha },
        uDrift: { value: new THREE.Vector3(...BIOME_ATMO.meadow.driftSpeed) },
        uBiomeMode: { value: BIOME_ATMO.meadow.biomeMode },
      },
      vertexShader: /* glsl */ `
        attribute vec4 aSeed;
        attribute vec3 aZone;
        uniform float uTime;
        uniform float uPixelRatio;
        uniform vec3 uDrift;
        varying float vTwinkle;
        varying float vMix;
        varying float vKind;
        varying float vAngle;
        void main() {
          vec3 p = position;
          float ph = aSeed.x;
          float wrapSpanX = aZone.x * 2.0;

          // Bounded GPU loop so motes drift continuously inside shafts & sidelines without entering pitch center
          p.x += mod(uTime * uDrift.x + ph * 0.7, wrapSpanX) - aZone.x;
          p.y = aZone.y + mod((p.y - aZone.y) + uTime * uDrift.y + ph * 0.35, aZone.z);
          p.z += sin(uTime * 0.52 + ph) * 0.85;
          p.x += cos(uTime * 0.42 + ph * 1.37) * min(0.55, aZone.x * 0.22);

          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mv;

          float twinkleWave = sin(uTime * (1.7 + fract(ph) * 2.1) + ph * 6.0);
          vTwinkle = 0.52 + 0.48 * twinkleWave;
          float sizePulse = 0.88 + 0.24 * twinkleWave;
          gl_PointSize = clamp(aSeed.y * sizePulse * uPixelRatio * (46.0 / max(12.0, -mv.z)), 2.0, 11.0);

          vMix = aSeed.z;
          vKind = aSeed.w;
          vAngle = uTime * (0.9 + fract(ph * 0.37) * 1.4) + ph;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uColorA;
        uniform vec3 uColorB;
        uniform vec3 uLeafColor;
        uniform float uAlpha;
        uniform float uBiomeMode;
        varying float vTwinkle;
        varying float vMix;
        varying float vKind;
        varying float vAngle;
        void main() {
          vec2 uv = gl_PointCoord - 0.5;
          float c = cos(vAngle);
          float s = sin(vAngle);
          vec2 ruv = vec2(c * uv.x - s * uv.y, s * uv.x + c * uv.y);

          float shape = 0.0;
          vec3 col = mix(uColorA, uColorB, vMix);

          if (uBiomeMode > 0.5 && uBiomeMode < 1.5) {
            // PEAK: Crisp sparkling 4-point diamond snow crystal flecks!
            float diamond = smoothstep(0.46, 0.06, abs(ruv.x) + abs(ruv.y));
            float glintH = smoothstep(0.08, 0.01, abs(ruv.y)) * smoothstep(0.48, 0.05, abs(ruv.x));
            float glintV = smoothstep(0.08, 0.01, abs(ruv.x)) * smoothstep(0.48, 0.05, abs(ruv.y));
            float core = smoothstep(0.24, 0.02, length(uv));
            shape = max(diamond * 0.82, max(core, (glintH + glintV) * 0.85));
            col = mix(col, vec3(1.0), core * 0.65);
          } else if (uBiomeMode >= 1.5) {
            // CANYON: Glowing sunset embers & sunlit golden sand motes!
            float d = length(uv);
            float halo = smoothstep(0.50, 0.08, d);
            float hotCore = smoothstep(0.22, 0.02, d);
            shape = halo * 0.72 + hotCore * 0.55;
            col = mix(col, vec3(1.0, 0.95, 0.78), hotCore * 0.7);
          } else {
            // MEADOW: Luminous golden sunlit pollen/dust + occasional drifting tiny sunlit leaf/sparkle flecks!
            if (vKind >= 0.82) {
              // Tiny drifting sunlit leaf / golden 4-point sparkle fleck
              float leaf = smoothstep(0.42, 0.06, abs(ruv.x) * 1.15 + abs(ruv.y) * 2.1);
              float star = smoothstep(0.44, 0.04, abs(ruv.x) + abs(ruv.y));
              shape = vKind >= 0.91 ? star : leaf;
              col = vKind >= 0.91 ? vec3(1.0, 0.97, 0.76) : mix(uColorB, uLeafColor, 0.55);
            } else {
              // Soft glowing bokeh dust/pollen mote with bright sunlit center
              float d = length(uv);
              float bokeh = smoothstep(0.50, 0.10, d);
              float pinpoint = smoothstep(0.22, 0.02, d);
              shape = bokeh * 0.68 + pinpoint * 0.52;
              col = mix(col, vec3(1.0, 0.99, 0.90), pinpoint * 0.55);
            }
          }

          if (shape < 0.015) discard;
          float outAlpha = clamp(shape * vTwinkle * uAlpha, 0.0, 1.0);
          // Slight HDR lift on bright glints; AdditiveBlending multiplies rgb by outAlpha once
          gl_FragColor = vec4(col * 1.25, outAlpha);
        }
      `,
    });

    this.motesPoints = new THREE.Points(this.motesGeo, this.motesMat);
    this.motesPoints.frustumCulled = false;
    this.motesPoints.renderOrder = 5;
    this.motesPoints.userData.noAo = true;
    this.group.add(this.motesPoints);
  }

  public setBiome(biome: BiomeId): void {
    const s = BIOME_ATMO[biome];
    this.shaftRibbonMat.uniforms.uColor.value.setHex(s.shaftColor);
    this.shaftRibbonMat.uniforms.uCoreColor.value.setHex(s.shaftCoreColor);
    this.shaftRibbonMat.uniforms.uOpacity.value = s.shaftOpacity;

    this.shaftConeMat.uniforms.uColor.value.setHex(s.shaftColor);
    this.shaftConeMat.uniforms.uCoreColor.value.setHex(s.shaftCoreColor);
    this.shaftConeMat.uniforms.uOpacity.value = s.shaftOpacity;

    this.motesMat.uniforms.uColorA.value.setHex(s.moteColorA);
    this.motesMat.uniforms.uColorB.value.setHex(s.moteColorB);
    this.motesMat.uniforms.uLeafColor.value.setHex(s.moteLeafColor);
    this.motesMat.uniforms.uAlpha.value = s.moteAlpha;
    this.motesMat.uniforms.uDrift.value.set(...s.driftSpeed);
    this.motesMat.uniforms.uBiomeMode.value = s.biomeMode;

    HEIGHT_FOG_UNIFORMS.uHFogColor.value.setHex(s.fogColor);
    HEIGHT_FOG_UNIFORMS.uHFogSunColor.value.setHex(s.horizonSunColor);
    HEIGHT_FOG_UNIFORMS.uHFogHeight.value = s.heightFogTop;
  }

  public setQuality(moteCount: number, pixelRatio: number): void {
    this.moteCap = Math.max(0, Math.min(MAX_MOTES, moteCount));
    this.motesMat.uniforms.uPixelRatio.value = pixelRatio;
    this.syncVisibility();
  }

  public setEnabled(on: boolean): void {
    this.enabled = on;
    this.syncVisibility();
  }

  public isEnabled(): boolean {
    return this.enabled;
  }

  private syncVisibility(): void {
    const show = this.enabled && this.moteCap > 0;
    this.shaftsGroup.visible = show;
    this.motesPoints.visible = show;
    this.motesGeo.setDrawRange(0, show ? this.moteCap : 0);
  }

  public update(time: number): void {
    if (!this.shaftsGroup.visible && !this.motesPoints.visible) return;
    this.shaftRibbonMat.uniforms.uTime.value = time;
    this.shaftConeMat.uniforms.uTime.value = time;
    this.motesMat.uniforms.uTime.value = time;
  }

  public dispose(): void {
    this.shaftsGroup.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry) m.geometry.dispose();
    });
    this.shaftRibbonMat.dispose();
    this.shaftConeMat.dispose();
    this.motesGeo.dispose();
    this.motesMat.dispose();
  }
}
