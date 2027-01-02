import * as THREE from 'three';
import { HEROES, type HatId, type HeroId, type PlayerState, type Team } from '@bumper/shared';
import { animateCartoonHeroRig, buildCartoonHeroRig } from './HeroBuilder';
import { ASSET_HOOKS, makeProceduralEnvMap } from './SurfaceMaps';

/**
 * Bakes crisp round PBR studio HUD portrait badges (tight heroic head-and-shoulders,
 * transparent PNG data URLs) for any (hero, team, kit) combination using ONE shared
 * offscreen WebGLRenderer with cached PMREM reflections and 3-point studio lighting.
 *
 * - Lazily created on first use, never attached to the DOM.
 * - Results cached per key, so each portrait is rendered exactly once.
 * - On any failure (no WebGL, context loss...) returns '' so callers can fall back to text.
 */

const PORTRAIT_SIZE = 224;
const CAMERA_FOV = 25;

let renderer: THREE.WebGLRenderer | null = null;
let scene: THREE.Scene | null = null;
let camera: THREE.PerspectiveCamera | null = null;
let pivot: THREE.Group | null = null;
let studioEnvTex: THREE.Texture | null = null;
let bakerFailed = false;
const cache = new Map<string, string>();

function makePortraitPlayer(hero: HeroId, team: Team, hat: HatId): PlayerState {
  const def = HEROES[hero];
  return {
    // Same id/name as the menu showcase so skin tones match the hero picker thumbnails.
    id: `showcase_${hero}`,
    name: def.name,
    team,
    hero,
    hat,
    isBot: false,
    x: 0,
    y: 0,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    aim: 0,
    poise: def.maxPoise,
    maxPoise: def.maxPoise,
    poiseRegenDelay: 0,
    stamina: 100,
    isSprinting: false,
    speedBoostTimer: 0,
    slideTimer: 0,
    stumbleTimer: 0,
    tackleMeter: 100,
    punchAnim: 0,
    dashCd: 0,
    brawlCd: 0,
    brawlCharges: 1,
    maxBrawlCharges: 1,
    invulnTimer: 0,
    specialMeter: 0,
    equippedSuper: 'hyper_beam',
    specialWindupTimer: 0,
    specialWindupMax: 0.78,
    specialAim: 0,
    specialTargetX: 0,
    specialTargetZ: 0,
    burstShotsLeft: 0,
    burstTimer: 0,
    frozenTimer: 0,
    chargeTime: 0,
    koTimer: 0,
    koCause: null,
    koAge: 0,
    tumbleSpin: 0,
    shieldTimer: 0,
    magnetTimer: 0,
    heldPickup: null,
    pickupAmmo: 0,
    hammerSwingAnim: 0,
    gloveAnim: 0,
    hitFlash: 0,
    kickAnim: 0,
    passTargetId: null,
    cards: [],
  };
}

function ensureBaker(): boolean {
  if (renderer) return true;
  if (bakerFailed) return false;
  try {
    renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      preserveDrawingBuffer: true,
      powerPreference: 'low-power',
    });
    renderer.setPixelRatio(1);
    renderer.setSize(PORTRAIT_SIZE, PORTRAIT_SIZE, false);
    renderer.setClearColor(0x000000, 0);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.NeutralToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.outputColorSpace = THREE.SRGBColorSpace;

    scene = new THREE.Scene();
    // Cached PMREM studio environment so wet corneas, brass goggles, iridescent visors
    // and clearcoat helmets gleam authentically inside circular HUD portrait badges!
    studioEnvTex = makeProceduralEnvMap(renderer, 'meadow');
    scene.environment = studioEnvTex;
    scene.environmentIntensity = 1.2;

    camera = new THREE.PerspectiveCamera(CAMERA_FOV, 1, 0.1, 40);

    // Crisp 3-point PBR studio portrait lighting
    scene.add(new THREE.HemisphereLight(0xfff8ec, 0x3b4d78, 0.82));

    // Warm studio key from upper front-right with soft portrait self-shadowing
    const key = new THREE.DirectionalLight(0xffefc9, 2.18);
    key.position.set(3.2, 4.0, 5.6);
    key.castShadow = true;
    key.shadow.mapSize.set(512, 512);
    key.shadow.camera.near = 1;
    key.shadow.camera.far = 14;
    key.shadow.camera.left = -2.2;
    key.shadow.camera.right = 2.2;
    key.shadow.camera.top = 3.2;
    key.shadow.camera.bottom = -1.2;
    key.shadow.bias = -0.0005;
    key.shadow.normalBias = 0.025;
    scene.add(key);

    // Cool sky fill from front-left for soft Pixar cheek & collar sculpting
    const coolFill = new THREE.DirectionalLight(0x9ad6ff, 0.86);
    coolFill.position.set(-4.4, 2.4, 3.4);
    scene.add(coolFill);

    // Warm golden rim kick separating hair, brass goggles, velvet hoods, and hard-hat
    const rim = new THREE.DirectionalLight(0xffe184, 1.58);
    rim.position.set(-4.2, 4.4, -4.6);
    scene.add(rim);

    // Gentle front eye catchlight so glossy wet corneas sparkle crisply
    const eyeCatch = new THREE.DirectionalLight(0xffffff, 0.34);
    eyeCatch.position.set(0.6, 2.6, 6.0);
    scene.add(eyeCatch);

    pivot = new THREE.Group();
    scene.add(pivot);
    return true;
  } catch (err) {
    console.warn('[PortraitBaker] WebGL unavailable, HUD portraits disabled.', err);
    bakerFailed = true;
    renderer = null;
    return false;
  }
}

function disposeObject(root: THREE.Object3D): void {
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.geometry && !mesh.geometry.userData?.keep) mesh.geometry.dispose();
    const mat = mesh.material as THREE.Material | THREE.Material[] | undefined;
    if (Array.isArray(mat)) {
      mat.forEach((m) => {
        if (!m.userData?.keep) m.dispose();
      });
    } else if (mat && !mat.userData?.keep) {
      mat.dispose();
    }
  });
}

const tmpBox = new THREE.Box3();
const tmpCenter = new THREE.Vector3();

/**
 * Returns a cached transparent PNG data URL of the hero's head and shoulders.
 * Bakes synchronously on first request. Returns '' when baking is not possible.
 */
export function getPortrait(hero: HeroId, team: Team, hat: HatId = 'default'): string {
  // Optional designer override hook (e.g. '/assets/ui/portrait-blaze.png')
  const customHook = ASSET_HOOKS[`portrait.${hero}`];
  if (customHook) return customHook;

  const key = `${hero}_${team}_${hat}`;
  const cached = cache.get(key);
  if (cached !== undefined) return cached;
  if (!HEROES[hero] || !ensureBaker() || !renderer || !scene || !camera || !pivot) return '';

  let url = '';
  try {
    const mock = makePortraitPlayer(hero, team, hat);
    const rig = buildCartoonHeroRig(mock);
    animateCartoonHeroRig(rig, mock, 0.016, 0.4, false);
    // HeroBuilder heroes face +X; turn them toward the camera, then 3/4 angle.
    // Blue faces right, coral faces left (mirrors the scoreboard sides).
    rig.group.rotation.y = -Math.PI / 2;
    pivot.rotation.y = team === 0 ? 0.36 : -0.36;
    pivot.add(rig.group);
    pivot.updateMatrixWorld(true);

    // Tight heroic head + shoulders framing so sparkling eyes, headgear & grin fill the badge
    tmpBox.setFromObject(rig.headGroup);
    tmpBox.getCenter(tmpCenter);
    const top = tmpBox.max.y + 0.05;
    const bottom = tmpBox.min.y - 0.34;
    const centerY = (top + bottom) / 2;
    const halfSpan = (top - bottom) / 2;
    const dist = (halfSpan / Math.tan(THREE.MathUtils.degToRad(CAMERA_FOV / 2))) * 1.02;

    camera.position.set(tmpCenter.x, centerY - 0.06, tmpCenter.z + dist);
    camera.lookAt(tmpCenter.x, centerY + 0.03, tmpCenter.z);
    camera.updateProjectionMatrix();

    renderer.render(scene, camera);
    url = renderer.domElement.toDataURL('image/png');

    pivot.remove(rig.group);
    disposeObject(rig.group);
  } catch (err) {
    console.warn('[PortraitBaker] Failed to bake portrait', key, err);
    url = '';
  }
  cache.set(key, url);
  return url;
}

export function disposePortraitBaker(): void {
  cache.clear();
  if (studioEnvTex) {
    studioEnvTex.dispose();
    studioEnvTex = null;
  }
  if (renderer) {
    renderer.dispose();
    renderer.forceContextLoss();
  }
  renderer = null;
  scene = null;
  camera = null;
  pivot = null;
}
