import * as THREE from 'three';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import type { BiomeId } from '@bumper/shared';

/**
 * Per-biome color grade settings tuned for a vivid, sunlit "Toybox Diorama" look:
 * rich warm-highlight / cool-shadow split toning, glossy S-curve micro-contrast,
 * juicy toybox vibrance, and restrained oval lens vignette.
 */
export interface BiomeGradeConfig {
  lift: [number, number, number];
  gain: [number, number, number];
  saturation: number;
  vignette: number;
}

export const BIOME_GRADES: Record<BiomeId, BiomeGradeConfig> = {
  meadow: {
    lift: [-0.012, -0.008, 0.004], // deep anchored shadows preserving dark AO & crisp shadow contrast
    gain: [1.01, 0.99, 0.95],      // balanced warm afternoon sunlit mids & highlights
    saturation: 1.07,
    vignette: 0.22,
  },
  peak: {
    lift: [-0.014, -0.006, 0.010], // crisp deep alpine slate shadows
    gain: [0.97, 0.99, 1.02],      // clean balanced glacial daylight without whiteout
    saturation: 1.08,
    vignette: 0.22,
  },
  canyon: {
    lift: [-0.010, -0.012, 0.006], // rich twilight-cool canyon shadows
    gain: [1.03, 0.98, 0.91],      // rich warm sunlit ochre highlights without orange blowout
    saturation: 1.09,
    vignette: 0.24,
  },
};

/**
 * Pass 1 of separable silky tilt-shift miniature diorama lens blur (horizontal).
 * Keeps the entire playable pitch and detailed PBR stadium [uFocusBottom=0.12, uFocusTop=0.85]
 * tack-sharp while giving the upper skyline edge and very bottom foreground a gentle,
 * resolution-independent 17-tap-equivalent bilinear Gaussian optical depth falloff.
 * Disabled completely on Low quality.
 */
export const TiltShiftHShader = {
  name: 'TiltShiftHShader',
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uResolution: { value: new THREE.Vector2(1280, 720) },
    uBlur: { value: 0.95 },
    uFocusBottom: { value: 0.12 },
    uFocusTop: { value: 0.85 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform vec2 uResolution;
    uniform float uBlur;
    uniform float uFocusBottom;
    uniform float uFocusTop;
    varying vec2 vUv;

    float focusBlur(float y) {
      float topBand = smoothstep(uFocusTop, 1.0, y);
      float botBand = smoothstep(uFocusBottom, 0.0, y);
      float topCurve = topBand > 0.0 ? pow(topBand, 1.30) : 0.0;
      float botCurve = botBand > 0.0 ? pow(botBand, 1.35) * 0.82 : 0.0;
      return max(topCurve, botCurve);
    }

    void main() {
      float b = focusBlur(vUv.y) * uBlur;
      if (b < 0.02) {
        gl_FragColor = texture2D(tDiffuse, vUv);
        return;
      }
      // Scale blur smoothly with vertical buffer resolution so High/Med DPR looks identically silky
      float resScale = max(1.0, uResolution.y / 720.0);
      vec2 stepX = vec2((b * 0.86 * resScale) / max(1.0, uResolution.x), 0.0);

      // 9-fetch bilinear-paired 17-tap Gaussian (sigma ~3.8): buttery miniature lens bokeh, zero ghosting
      vec4 sum = texture2D(tDiffuse, vUv) * 0.107645;
      sum += texture2D(tDiffuse, vUv + stepX * 1.4740) * 0.197701;
      sum += texture2D(tDiffuse, vUv - stepX * 1.4740) * 0.197701;
      sum += texture2D(tDiffuse, vUv + stepX * 3.4396) * 0.140692;
      sum += texture2D(tDiffuse, vUv - stepX * 3.4396) * 0.140692;
      sum += texture2D(tDiffuse, vUv + stepX * 5.4060) * 0.076277;
      sum += texture2D(tDiffuse, vUv - stepX * 5.4060) * 0.076277;
      sum += texture2D(tDiffuse, vUv + stepX * 7.3731) * 0.031508;
      sum += texture2D(tDiffuse, vUv - stepX * 7.3731) * 0.031508;
      gl_FragColor = sum;
    }
  `,
};

/**
 * Pass 2 of separable tilt-shift (vertical, skipped cleanly when uBlur == 0 on Low)
 * combined with cinematic PBR color grading: rich neutral-cool shadows, warm golden
 * sunlit mids/highlights with specular-glint protection, subtle S-curve micro-contrast,
 * vibrance-aware saturation, restrained oval vignette, and 1/255 dithering.
 * Runs in sRGB after OutputPass.
 */
export const GradeVignetteTiltShader = {
  name: 'GradeVignetteTiltShader',
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uResolution: { value: new THREE.Vector2(1280, 720) },
    uBlur: { value: 0.95 },
    uFocusBottom: { value: 0.12 },
    uFocusTop: { value: 0.85 },
    uLift: { value: new THREE.Vector3(-0.012, -0.008, 0.004) },
    uGain: { value: new THREE.Vector3(1.01, 0.99, 0.95) },
    uSaturation: { value: 1.07 },
    uVignette: { value: 0.22 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform vec2 uResolution;
    uniform float uBlur;
    uniform float uFocusBottom;
    uniform float uFocusTop;
    uniform vec3 uLift;
    uniform vec3 uGain;
    uniform float uSaturation;
    uniform float uVignette;
    varying vec2 vUv;

    float focusBlur(float y) {
      float topBand = smoothstep(uFocusTop, 1.0, y);
      float botBand = smoothstep(uFocusBottom, 0.0, y);
      float topCurve = topBand > 0.0 ? pow(topBand, 1.30) : 0.0;
      float botCurve = botBand > 0.0 ? pow(botBand, 1.35) * 0.82 : 0.0;
      return max(topCurve, botCurve);
    }

    void main() {
      float b = focusBlur(vUv.y) * uBlur;
      vec3 col;
      if (b < 0.02) {
        col = texture2D(tDiffuse, vUv).rgb;
      } else {
        float resScale = max(1.0, uResolution.y / 720.0);
        vec2 stepY = vec2(0.0, (b * 0.86 * resScale) / max(1.0, uResolution.y));
        col  = texture2D(tDiffuse, vUv).rgb * 0.107645;
        col += texture2D(tDiffuse, vUv + stepY * 1.4740).rgb * 0.197701;
        col += texture2D(tDiffuse, vUv - stepY * 1.4740).rgb * 0.197701;
        col += texture2D(tDiffuse, vUv + stepY * 3.4396).rgb * 0.140692;
        col += texture2D(tDiffuse, vUv - stepY * 3.4396).rgb * 0.140692;
        col += texture2D(tDiffuse, vUv + stepY * 5.4060).rgb * 0.076277;
        col += texture2D(tDiffuse, vUv - stepY * 5.4060).rgb * 0.076277;
        col += texture2D(tDiffuse, vUv + stepY * 7.3731).rgb * 0.031508;
        col += texture2D(tDiffuse, vUv - stepY * 7.3731).rgb * 0.031508;
      }

      // 1. Cinematic PBR split-tone: neutral-cool shadows + warm golden sunlit mids/highlights
      //    with highlight roll-off so metallic & clearcoat speculars stay crisp and clean
      float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
      float shBase = max(0.0, 1.0 - smoothstep(0.0, 0.48, luma));
      float shadowMask = shBase > 0.0 ? pow(shBase, 1.35) : 0.0;
      float midHighlightMask = smoothstep(0.18, 0.90, luma);
      float specProtect = 1.0 - smoothstep(0.84, 1.0, luma) * 0.55;
      col = col * mix(vec3(1.0), uGain, (0.34 + 0.66 * midHighlightMask) * specProtect) + uLift * shadowMask;
      col = clamp(col, 0.0, 1.0);

      // 2. Crisp S-curve micro-contrast for punchy shadow/highlight separation without crushing blacks
      vec3 sCurve = col * col * (3.0 - 2.0 * col);
      col = mix(col, sCurve, 0.18);

      // 3. Vibrance-aware saturation (enriches turf/leather/wood while keeping bright speculars & VFX clean)
      float luma2 = dot(col, vec3(0.2126, 0.7152, 0.0722));
      float maxC = max(col.r, max(col.g, col.b));
      float minC = min(col.r, min(col.g, col.b));
      float chroma = clamp(maxC - minC, 0.0, 1.0);
      float dynSat = mix(uSaturation, 1.0 + (uSaturation - 1.0) * 0.46, chroma);
      col = mix(vec3(luma2), col, dynSat);

      // 4. Restrained oval lens vignette (frames stadium cleanly while keeping HUD corners legible)
      vec2 q = (vUv - 0.5) * vec2(1.14, 1.04);
      float vig = 1.0 - dot(q, q) * uVignette * 2.0;
      col *= clamp(vig, 0.68, 1.0);

      // 5. Subtle 1/255 dither to eliminate 8-bit sky & vignette banding
      float n = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
      col += n / 255.0;

      gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
    }
  `,
};

/**
 * GTAOPass subclass that hides transparent meshes, depthWrite=false planes,
 * additive/translucent FX, inverted-hull comic outlines (BackSide), and objects
 * flagged userData.noAo during the G-buffer pass so nets, chain-link fences,
 * blob shadows, VFX ribbons, light shafts, concentric ground rings, and outlines
 * never stamp black AO slabs onto the pitch.
 */
export class SafeGTAOPass extends GTAOPass {
  override overrideVisibility(): void {
    const cache = (this as unknown as { _visibilityCache: Map<THREE.Object3D, boolean> })._visibilityCache;
    this.scene.traverse((obj) => {
      cache.set(obj, obj.visible);
      if (!obj.visible) return;
      if ((obj as THREE.Points).isPoints || (obj as THREE.Line).isLine || (obj as THREE.Sprite).isSprite) {
        obj.visible = false;
        return;
      }
      if (obj.userData?.noAo) {
        obj.visible = false;
        return;
      }
      const mesh = obj as THREE.Mesh;
      if (mesh.isMesh && mesh.material) {
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        const skip = mats.every(
          (m) =>
            m.transparent ||
            !m.depthWrite ||
            m.opacity < 0.999 ||
            m.blending === THREE.AdditiveBlending ||
            m.side === THREE.BackSide ||
            m.userData?.isOutline,
        );
        if (skip) obj.visible = false;
      }
    });
  }
}
