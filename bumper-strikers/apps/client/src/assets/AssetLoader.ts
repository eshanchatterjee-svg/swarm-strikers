import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { HeroId } from '@bumper/shared';

export interface LoadedCharacterAsset {
  scene: THREE.Object3D;
  animations: THREE.AnimationClip[];
}

// Map each arcade football hero to the best-fitting CC0 KayKit rigged model:
// NEVA (Striker) -> lively ponytail agile athlete (rueda.glb / Mage without hat)
// BRAM (Enforcer) -> heavy horned-helmet brawler (bram.glb / Barbarian)
// RUEDA (Playmaker) -> nimble hooded trickster (neva.glb / Rogue)
// KAZ (Sweeper) -> armored knight keeper (kaz.glb / Knight)
const HERO_MODEL_FILES: Record<HeroId, string> = {
  blaze: '/assets/models/rueda.glb',
  bouldo: '/assets/models/bram.glb',
  zappy: '/assets/models/neva.glb',
  finley: '/assets/models/kaz.glb',
};

// Strip medieval weapons/shields/capes so our rigged heroes play clean arcade football!
const HIDE_NODE_PATTERNS = [
  'knife',
  'crossbow',
  'throwable',
  'axe',
  'shield',
  'mug',
  'spellbook',
  'wand',
  'staff',
  'sword',
  'cape',
  'quiver',
  'mage_hat',
];

export class AssetLoader {
  private gltfLoader = new GLTFLoader();
  private cache = new Map<HeroId, GLTF | null>();
  private loading = new Map<HeroId, Promise<void>>();
  private teamTexCache = new Map<string, THREE.CanvasTexture>();

  public async preloadAll(): Promise<void> {
    await Promise.all((Object.keys(HERO_MODEL_FILES) as HeroId[]).map((h) => this.loadHero(h)));
  }

  public loadHero(hero: HeroId): Promise<void> {
    if (this.cache.has(hero)) return Promise.resolve();
    const existing = this.loading.get(hero);
    if (existing) return existing;

    const url = HERO_MODEL_FILES[hero];
    const p = new Promise<void>((resolve) => {
      this.gltfLoader.load(
        url,
        (gltf) => {
          gltf.scene.traverse((obj) => {
            if ((obj as THREE.Mesh).isMesh) {
              obj.castShadow = true;
              obj.receiveShadow = true;
            }
          });
          this.cache.set(hero, gltf);
          resolve();
        },
        undefined,
        () => {
          this.cache.set(hero, null);
          resolve();
        },
      );
    });

    this.loading.set(hero, p);
    return p;
  }

  /**
   * Builds a cached luminance-preserving Team Kit CanvasTexture from a KayKit
   * palette texture so every Blue/Coral hero wears a vibrant Royal Blue or Coral Red
   * jersey with gold accents and dark boots while keeping natural skin & facial details.
   */
  private getTeamRecoloredTexture(sourceTex: THREE.Texture, hero: HeroId, team: number): THREE.CanvasTexture | null {
    const key = `${hero}_${team}`;
    const cached = this.teamTexCache.get(key);
    if (cached) return cached;

    const img = sourceTex.image as HTMLImageElement | HTMLCanvasElement | ImageBitmap | undefined;
    if (!img) return null;
    const w = (img as HTMLImageElement).naturalWidth || img.width || 512;
    const h = (img as HTMLImageElement).naturalHeight || img.height || 512;
    if (w <= 0 || h <= 0) return null;

    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    ctx.drawImage(img as CanvasImageSource, 0, 0, w, h);
    const imgData = ctx.getImageData(0, 0, w, h);
    const d = imgData.data;

    // Vibrant Target A Team Jersey colors: Royal Blue vs Coral Red
    const tr = team === 0 ? 34 : 235;
    const tg = team === 0 ? 118 : 68;
    const tb = team === 0 ? 242 : 56;

    for (let i = 0; i < d.length; i += 4) {
      const a = d[i + 3];
      if (a < 10) continue;
      const r = d[i];
      const g = d[i + 1];
      const b = d[i + 2];

      const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;

      // Preserve warm skin tones (hands / arms) untouched
      const isSkin =
        r > 155 && g > 102 && b > 72 &&
        r > g + 12 && g > b + 6 &&
        r - b > 30 && r - b < 115;
      if (isSkin) continue;

      // Preserve bright warm gold/yellow buckles & trim (enhanced slightly for Clash Royale pop)
      const isGold = r > 175 && g > 135 && b < 105 && r - b > 85;
      if (isGold) {
        d[i] = Math.min(255, Math.round(r * 1.06));
        d[i + 1] = Math.min(255, Math.round(g * 1.02));
        d[i + 2] = Math.round(b * 0.72);
        continue;
      }

      // Preserve very dark leather boots / belts / crevices as crisp dark charcoal-navy
      if (lum < 0.22) {
        d[i] = Math.round(r * 0.85);
        d[i + 1] = Math.round(g * 0.85);
        d[i + 2] = Math.round(b * 0.92);
        continue;
      }

      // Remap all cloth/armor pixels cleanly onto the Team Kit color while keeping shading depth!
      const shade = 0.52 + lum * 0.72;
      d[i] = Math.min(255, Math.round(tr * shade));
      d[i + 1] = Math.min(255, Math.round(tg * shade));
      d[i + 2] = Math.min(255, Math.round(tb * shade));
    }

    ctx.putImageData(imgData, 0, 0);

    const out = new THREE.CanvasTexture(canvas);
    out.flipY = sourceTex.flipY;
    out.colorSpace = THREE.SRGBColorSpace;
    out.wrapS = sourceTex.wrapS;
    out.wrapT = sourceTex.wrapT;
    out.anisotropy = 4;
    out.needsUpdate = true;

    this.teamTexCache.set(key, out);
    return out;
  }

  public instantiateHero(hero: HeroId, team: number): LoadedCharacterAsset | null {
    const gltf = this.cache.get(hero);
    if (!gltf) return null;

    const cloned = cloneSkinned(gltf.scene);

    cloned.traverse((obj) => {
      const low = obj.name.toLowerCase();
      if (HIDE_NODE_PATTERNS.some((pat) => low.includes(pat))) {
        obj.visible = false;
        return;
      }

      const mesh = obj as THREE.Mesh;
      if (mesh.isMesh) {
        mesh.castShadow = true;
        mesh.receiveShadow = true;

        const isHead = low.includes('head');
        const isHelmet = low.includes('helmet') || low.includes('hat');
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        const clonedMats = mats.map((m) => {
          const cm = m.clone() as THREE.MeshStandardMaterial;
          if (cm.isMeshStandardMaterial) {
            cm.roughness = isHelmet ? 0.42 : 0.62;
            cm.metalness = isHelmet ? 0.25 : 0.04;
            if (!isHead && !isHelmet && cm.map) {
              const teamTex = this.getTeamRecoloredTexture(cm.map, hero, team);
              if (teamTex) {
                cm.map = teamTex;
                cm.color.setHex(0xffffff);
                cm.needsUpdate = true;
              }
            } else if (isHelmet) {
              // Subtle warm team tint on helmets so Kaz & Bram read clearly from overhead
              const helmTint = team === 0 ? new THREE.Color(0x93c5fd) : new THREE.Color(0xfca5a5);
              cm.color.setHex(0xffffff).lerp(helmTint, 0.35);
            }
          }
          return cm;
        });
        mesh.material = Array.isArray(mesh.material) ? clonedMats : clonedMats[0];
      }
    });

    // Normalize visible character height cleanly to chunky, readable Clash Royale scale!
    cloned.updateMatrixWorld(true);
    const box = new THREE.Box3();
    cloned.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh && obj.visible) {
        box.expandByObject(obj);
      }
    });
    const height = box.max.y - box.min.y;
    if (height > 0.05 && height < 20) {
      const targetH = hero === 'bouldo' ? 3.55 : hero === 'finley' ? 3.35 : 3.2;
      const s = targetH / height;
      cloned.scale.multiplyScalar(s);
      cloned.position.y -= box.min.y * s;
    }

    return {
      scene: cloned,
      animations: gltf.animations,
    };
  }
}
