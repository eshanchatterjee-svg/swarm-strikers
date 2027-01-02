import * as THREE from 'three';
import { HEROES, type HatId, type HeroId, type PlayerState, type Team } from '@bumper/shared';
import {
  animateCartoonHeroRig,
  buildCartoonHeroRig,
  type CartoonHeroRig,
} from './HeroBuilder';
import { feltNormal, feltRoughness, makeProceduralEnvMap, plasticNormal } from './SurfaceMaps';

function makeShowcasePlayer(hero: HeroId, team: Team, hat: HatId): PlayerState {
  const def = HEROES[hero];
  return {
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

/** Painted mowed-turf + chalk center-ring + soft edge AO texture for the showcase podium top deck. */
function makePodiumTurfTexture(): THREE.CanvasTexture {
  const S = 512;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const g = c.getContext('2d')!;

  const stripes = 8;
  const sw = S / stripes;
  for (let i = 0; i < stripes; i++) {
    g.fillStyle = i % 2 === 0 ? '#55b03b' : '#479c33';
    g.fillRect(i * sw, 0, sw + 1, S);
  }

  // Subtle organic turf blade speckle
  for (let i = 0; i < 1800; i++) {
    const x = ((i * 73.13) % 1) * S;
    const y = ((i * 191.47) % 1) * S;
    g.fillStyle = i % 2 === 0 ? 'rgba(255, 252, 224, 0.08)' : 'rgba(18, 48, 22, 0.09)';
    g.fillRect(x, y, 2, 4);
  }

  // Warm center studio spotlight lift + natural perimeter ambient occlusion
  const rg = g.createRadialGradient(S / 2, S / 2, 16, S / 2, S / 2, S * 0.5);
  rg.addColorStop(0, 'rgba(255, 248, 200, 0.16)');
  rg.addColorStop(0.68, 'rgba(0, 0, 0, 0)');
  rg.addColorStop(0.92, 'rgba(14, 38, 18, 0.24)');
  rg.addColorStop(1, 'rgba(10, 26, 14, 0.44)');
  g.fillStyle = rg;
  g.fillRect(0, 0, S, S);

  // Crisp painted chalk halfway line + center circle + outer stadium ring
  g.strokeStyle = 'rgba(255, 253, 244, 0.88)';
  g.lineWidth = 10;
  g.beginPath();
  g.moveTo(0, S / 2);
  g.lineTo(S, S / 2);
  g.stroke();

  g.beginPath();
  g.arc(S / 2, S / 2, S * 0.34, 0, Math.PI * 2);
  g.stroke();

  g.lineWidth = 5;
  g.strokeStyle = 'rgba(255, 253, 244, 0.58)';
  g.beginPath();
  g.arc(S / 2, S / 2, S * 0.455, 0, Math.PI * 2);
  g.stroke();

  g.fillStyle = '#fffdf4';
  g.beginPath();
  g.arc(S / 2, S / 2, 13, 0, Math.PI * 2);
  g.fill();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

/** Fine directional brushed-metal tangent-space normal map for the podium's anodized rings. */
function makeBrushedMetalNormal(): THREE.CanvasTexture {
  const S = 128;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d')!;
  const img = g.createImageData(S, S);
  for (let y = 0; y < S; y++) {
    const streak = Math.sin(y * 1.9) * 0.35 + Math.sin(y * 5.3) * 0.25;
    for (let x = 0; x < S; x++) {
      const fine = Math.sin(x * 0.4 + y * 3.1) * 0.15;
      const ny = Math.max(-0.5, Math.min(0.5, (streak + fine) * 0.38));
      const i = (y * S + x) * 4;
      img.data[i] = 128;
      img.data[i + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      img.data[i + 2] = 248;
      img.data[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(6, 2);
  tex.colorSpace = THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/** Soft radial contact-AO shadow decal placed under hero & soccer ball on the podium turf. */
function makeContactShadowTexture(): THREE.CanvasTexture {
  const S = 128;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d')!;
  const rg = g.createRadialGradient(S / 2, S / 2, 4, S / 2, S / 2, S / 2);
  rg.addColorStop(0, 'rgba(8, 22, 12, 0.52)');
  rg.addColorStop(0.55, 'rgba(8, 22, 12, 0.22)');
  rg.addColorStop(1, 'rgba(8, 22, 12, 0)');
  g.fillStyle = rg;
  g.fillRect(0, 0, S, S);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates paired procedural 512x256 stitched-leather soccer ball albedo + seam normal + roughness maps
 * mapped to a truncated-icosahedron pattern around the sphere!
 */
function buildShowcaseSoccerBall(): THREE.Group {
  const ball = new THREE.Group();
  const r = 0.285;

  // 12 icosahedron vertices = pentagon panel centers on the unit sphere
  const phi = (1 + Math.sqrt(5)) / 2;
  const pentCenters = [
    new THREE.Vector3(0, 1, phi),
    new THREE.Vector3(0, -1, phi),
    new THREE.Vector3(0, 1, -phi),
    new THREE.Vector3(0, -1, -phi),
    new THREE.Vector3(1, phi, 0),
    new THREE.Vector3(-1, phi, 0),
    new THREE.Vector3(1, -phi, 0),
    new THREE.Vector3(-1, -phi, 0),
    new THREE.Vector3(phi, 0, 1),
    new THREE.Vector3(-phi, 0, 1),
    new THREE.Vector3(phi, 0, -1),
    new THREE.Vector3(-phi, 0, -1),
  ].map((v) => v.normalize());

  const W = 512;
  const H = 256;
  const colCanvas = document.createElement('canvas');
  colCanvas.width = W;
  colCanvas.height = H;
  const colCtx = colCanvas.getContext('2d')!;
  const colImg = colCtx.createImageData(W, H);

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = W;
  roughCanvas.height = H;
  const roughCtx = roughCanvas.getContext('2d')!;
  const roughImg = roughCtx.createImageData(W, H);

  const heights = new Float32Array(W * H);
  const dir = new THREE.Vector3();

  for (let y = 0; y < H; y++) {
    const theta = ((y + 0.5) / H) * Math.PI;
    const sinT = Math.sin(theta);
    const cosT = Math.cos(theta);
    for (let x = 0; x < W; x++) {
      const az = ((x + 0.5) / W) * Math.PI * 2;
      dir.set(-Math.cos(az) * sinT, cosT, Math.sin(az) * sinT);

      // Find top-2 closest pentagon centers to carve realistic panel seams & pentagon/hexagon patches
      let bestDot = -2;
      let secondDot = -2;
      let bestIdx = 0;
      for (let k = 0; k < 12; k++) {
        const d = dir.dot(pentCenters[k]);
        if (d > bestDot) {
          secondDot = bestDot;
          bestDot = d;
          bestIdx = k;
        } else if (d > secondDot) {
          secondDot = d;
        }
      }

      // Pentagon patch threshold (~cos(21.5 deg) ≈ 0.930); hex seam where bestDot ≈ secondDot
      const pentEdge = Math.abs(bestDot - 0.922);
      const hexSeam = bestDot - secondDot;
      const isPent = bestDot > 0.922;
      const isGoldPent = isPent && (bestIdx === 0 || bestIdx === 4);

      const seamDepth = Math.min(
        Math.min(1, pentEdge / 0.014),
        Math.min(1, hexSeam / 0.032),
      );
      const leatherGrain =
        Math.sin(x * 1.4 + Math.sin(y * 1.3)) * Math.cos(y * 1.5) * 0.06;
      heights[y * W + x] = 0.25 + Math.pow(seamDepth, 0.55) * 0.72 + leatherGrain;

      // Panel base color + subtle stitched seam AO darkening
      let cr = 248;
      let cg = 247;
      let cb = 242;
      let rough = 0.30;
      if (isGoldPent) {
        cr = 245;
        cg = 196;
        cb = 52;
        rough = 0.24;
      } else if (isPent) {
        cr = 24;
        cg = 34;
        cb = 54;
        rough = 0.34;
      }

      const ao = 0.55 + 0.45 * Math.pow(seamDepth, 0.65);
      const idx = (y * W + x) * 4;
      colImg.data[idx] = Math.round(cr * ao);
      colImg.data[idx + 1] = Math.round(cg * ao);
      colImg.data[idx + 2] = Math.round(cb * ao);
      colImg.data[idx + 3] = 255;

      const rCh = Math.round((rough + (1 - seamDepth) * 0.48) * 255);
      roughImg.data[idx] = roughImg.data[idx + 1] = roughImg.data[idx + 2] = rCh;
      roughImg.data[idx + 3] = 255;
    }
  }
  colCtx.putImageData(colImg, 0, 0);
  roughCtx.putImageData(roughImg, 0, 0);

  // Build tangent-space normal map from seam/pillow heightfield
  const normCanvas = document.createElement('canvas');
  normCanvas.width = W;
  normCanvas.height = H;
  const normCtx = normCanvas.getContext('2d')!;
  const normImg = normCtx.createImageData(W, H);
  const at = (x: number, y: number) => heights[Math.max(0, Math.min(H - 1, y)) * W + ((x + W) % W)];
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const dx = at(x + 1, y) - at(x - 1, y);
      const dy = at(x, y + 1) - at(x, y - 1);
      let nx = -dx * 3.8;
      let ny = dy * 3.8;
      let nz = 1;
      const l = Math.hypot(nx, ny, nz);
      nx /= l;
      ny /= l;
      nz /= l;
      const idx = (y * W + x) * 4;
      normImg.data[idx] = Math.round((nx * 0.5 + 0.5) * 255);
      normImg.data[idx + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      normImg.data[idx + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      normImg.data[idx + 3] = 255;
    }
  }
  normCtx.putImageData(normImg, 0, 0);

  const albedoTex = new THREE.CanvasTexture(colCanvas);
  albedoTex.colorSpace = THREE.SRGBColorSpace;
  albedoTex.anisotropy = 4;

  const normalTex = new THREE.CanvasTexture(normCanvas);
  normalTex.colorSpace = THREE.NoColorSpace;
  normalTex.anisotropy = 4;

  const roughTex = new THREE.CanvasTexture(roughCanvas);
  roughTex.colorSpace = THREE.NoColorSpace;
  roughTex.anisotropy = 4;

  const ballMat = new THREE.MeshPhysicalMaterial({
    map: albedoTex,
    normalMap: normalTex,
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughnessMap: roughTex,
    roughness: 0.42,
    metalness: 0.04,
    clearcoat: 0.68,
    clearcoatRoughness: 0.22,
    envMapIntensity: 1.25,
  });

  const sphere = new THREE.Mesh(new THREE.SphereGeometry(r, 32, 24), ballMat);
  sphere.castShadow = true;
  sphere.receiveShadow = true;
  ball.add(sphere);

  return ball;
}

function disposeRigTree(root: THREE.Object3D): void {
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

/**
 * Studio Three.js PBR Showcase renderer powering:
 * 1) Real 3D portrait thumbnails of all 4 PBR heroes (Blue & Coral, front/back)
 * 2) Interactive 360-degree drag-to-spin 3D Hero Turntable Stage inside Pre-Game Hero Select
 */
export class HeroShowcaseRenderer {
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private turntable: THREE.Group;
  private podiumGroup: THREE.Group;
  private ballProp: THREE.Group;
  private rimRingMat: THREE.MeshStandardMaterial;
  private pipMat: THREE.MeshStandardMaterial;
  private currentRig: CartoonHeroRig | null = null;
  private currentMock: PlayerState | null = null;
  private currentHero: HeroId = 'blaze';
  private currentTeam: Team = 0;
  private currentHat: HatId = 'default';

  private userYaw = 0.58;
  private dragging = false;
  private lastDragX = 0;
  private active = false;
  private time = 0;
  private portraitCache = new Map<string, string>();
  private canvasEl: HTMLCanvasElement;

  constructor(stageContainer: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      preserveDrawingBuffer: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.toneMappingExposure = 1.10;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.canvasEl = this.renderer.domElement;
    this.canvasEl.className = 'hero-stage-canvas';
    stageContainer.appendChild(this.canvasEl);

    this.scene = new THREE.Scene();
    this.scene.environment = makeProceduralEnvMap(this.renderer, 'meadow');
    this.scene.environmentIntensity = 1.15;
    this.camera = new THREE.PerspectiveCamera(29, 1, 0.2, 40);
    this.camera.position.set(0, 2.08, 7.05);
    this.camera.lookAt(0, 1.26, 0);

    // =========================================================================
    // RICH 3-POINT PBR STUDIO LIGHTING (Warm Key + Soft Shadows + Cool Sky Rim + Gold Kick)
    // =========================================================================
    const hemi = new THREE.HemisphereLight(0xfff8ec, 0x3b6938, 0.86);
    this.scene.add(hemi);

    const keySun = new THREE.DirectionalLight(0xfff0d4, 2.18);
    keySun.position.set(4.6, 7.8, 5.6);
    keySun.castShadow = true;
    keySun.shadow.mapSize.set(2048, 2048);
    keySun.shadow.camera.near = 1;
    keySun.shadow.camera.far = 18;
    keySun.shadow.camera.left = -2.8;
    keySun.shadow.camera.right = 2.8;
    keySun.shadow.camera.top = 3.2;
    keySun.shadow.camera.bottom = -2.4;
    keySun.shadow.bias = -0.0004;
    keySun.shadow.normalBias = 0.022;
    keySun.shadow.radius = 3;
    this.scene.add(keySun);

    // Cool sky studio rim/fill light from front-left sculpting leather, jersey & hair depth
    const coolSkyRim = new THREE.DirectionalLight(0x8fd0ff, 0.96);
    coolSkyRim.position.set(-5.2, 4.2, 2.6);
    this.scene.add(coolSkyRim);

    // Warm golden back-kick light popping clearcoat helmet, brass goggles & shoulder sheen
    const goldKick = new THREE.DirectionalLight(0xffd67a, 1.38);
    goldKick.position.set(-3.8, 5.0, -5.2);
    this.scene.add(goldKick);

    // Subtle soft front eye-catch bounce so glossy wet corneas sparkle at every turntable angle
    const eyeFill = new THREE.DirectionalLight(0xffffff, 0.30);
    eyeFill.position.set(0.8, 2.3, 6.2);
    this.scene.add(eyeFill);

    // =========================================================================
    // SCULPTED BRUSHED-METAL & FELT-TURF STADIUM TURNTABLE PODIUM
    // =========================================================================
    this.podiumGroup = new THREE.Group();
    const feltN = feltNormal().clone();
    feltN.repeat.set(3, 3);
    feltN.needsUpdate = true;
    const feltR = feltRoughness().clone();
    feltR.repeat.set(3, 3);
    feltR.needsUpdate = true;
    const turfTex = makePodiumTurfTexture();
    const brushedNorm = makeBrushedMetalNormal();

    const gunmetalMat = new THREE.MeshPhysicalMaterial({
      color: 0x1a263a,
      normalMap: brushedNorm,
      normalScale: new THREE.Vector2(0.28, 0.28),
      roughness: 0.30,
      metalness: 0.72,
      clearcoat: 0.45,
      clearcoatRoughness: 0.22,
      envMapIntensity: 1.3,
    });
    const darkTitaniumMat = new THREE.MeshPhysicalMaterial({
      color: 0x10192b,
      normalMap: plasticNormal(),
      normalScale: new THREE.Vector2(0.14, 0.14),
      roughness: 0.34,
      metalness: 0.65,
      clearcoat: 0.55,
      clearcoatRoughness: 0.20,
      envMapIntensity: 1.2,
    });
    const brushedGoldMat = new THREE.MeshPhysicalMaterial({
      color: 0xf4c443,
      normalMap: brushedNorm,
      normalScale: new THREE.Vector2(0.24, 0.24),
      roughness: 0.24,
      metalness: 0.88,
      clearcoat: 0.32,
      clearcoatRoughness: 0.18,
      envMapIntensity: 1.5,
    });

    // Top Felt Turf Deck with mowed stripes, chalk center ring & soft perimeter AO
    const turfSideMat = new THREE.MeshStandardMaterial({
      color: 0x357d28,
      normalMap: feltN,
      normalScale: new THREE.Vector2(0.45, 0.45),
      roughness: 0.90,
    });
    const turfTopMat = new THREE.MeshStandardMaterial({
      map: turfTex,
      normalMap: feltN,
      normalScale: new THREE.Vector2(0.55, 0.55),
      roughnessMap: feltR,
      roughness: 0.88,
      envMapIntensity: 0.55,
    });
    const turfTop = new THREE.Mesh(
      new THREE.CylinderGeometry(1.58, 1.63, 0.20, 48),
      [turfSideMat, turfTopMat, turfSideMat],
    );
    turfTop.position.y = -0.105;
    turfTop.receiveShadow = true;

    // Soft contact-AO shadow decal grounding the hero boots & soccer ball on the felt turf
    const aoShadowMat = new THREE.MeshBasicMaterial({
      map: makeContactShadowTexture(),
      transparent: true,
      depthWrite: false,
      opacity: 0.72,
    });
    const heroAoDecal = new THREE.Mesh(new THREE.PlaneGeometry(1.55, 1.35), aoShadowMat);
    heroAoDecal.rotation.x = -Math.PI / 2;
    heroAoDecal.position.set(0, -0.002, 0);

    const ballAoDecal = new THREE.Mesh(new THREE.PlaneGeometry(0.75, 0.75), aoShadowMat);
    ballAoDecal.rotation.x = -Math.PI / 2;
    ballAoDecal.position.set(0.94, -0.002, 0.38);

    // Beveled brushed-gold upper stadium rim
    const topGoldBead = new THREE.Mesh(new THREE.TorusGeometry(1.61, 0.042, 14, 56), brushedGoldMat);
    topGoldBead.rotation.x = Math.PI / 2;
    topGoldBead.position.y = -0.025;

    // Tier 1: Anodized brushed-gunmetal stadium plinth + glowing emissive team accent channel
    const tier1 = new THREE.Mesh(new THREE.CylinderGeometry(1.66, 1.78, 0.22, 48), gunmetalMat);
    tier1.position.y = -0.31;
    tier1.receiveShadow = true;

    this.rimRingMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x38bdf8,
      emissiveIntensity: 1.35,
      roughness: 0.22,
      metalness: 0.2,
    });
    const glowGroove = new THREE.Mesh(new THREE.TorusGeometry(1.705, 0.030, 10, 56), this.rimRingMat);
    glowGroove.rotation.x = Math.PI / 2;
    glowGroove.position.y = -0.225;

    // Tier 2: Stepped wide dark-titanium stadium base + machined lower gold chamfer ring
    const tier2 = new THREE.Mesh(new THREE.CylinderGeometry(1.86, 2.04, 0.22, 48), darkTitaniumMat);
    tier2.position.y = -0.52;
    tier2.receiveShadow = true;

    const lowerGoldTrim = new THREE.Mesh(new THREE.TorusGeometry(1.84, 0.042, 14, 56), brushedGoldMat);
    lowerGoldTrim.rotation.x = Math.PI / 2;
    lowerGoldTrim.position.y = -0.415;

    // 12 Recessed metallic stadium LED lens beacons around the lower bevel
    this.pipMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0x38bdf8,
      emissiveIntensity: 1.55,
      roughness: 0.16,
      metalness: 0.1,
    });
    const pipGeo = new THREE.SphereGeometry(0.034, 10, 8);
    const pipBezelGeo = new THREE.TorusGeometry(0.044, 0.012, 6, 12);
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      const px = Math.cos(a) * 1.915;
      const pz = Math.sin(a) * 1.915;
      const pip = new THREE.Mesh(pipGeo, this.pipMat);
      pip.position.set(px, -0.50, pz);
      const bezel = new THREE.Mesh(pipBezelGeo, brushedGoldMat);
      bezel.position.set(px, -0.50, pz);
      bezel.lookAt(px * 2, -0.50, pz * 2);
      this.podiumGroup.add(pip, bezel);
    }

    // True PBR Stitched-Leather Soccer Ball Prop hovering beside the hero's cleat
    this.ballProp = buildShowcaseSoccerBall();
    this.ballProp.position.set(0.94, 0.34, 0.38);

    this.podiumGroup.add(
      turfTop,
      heroAoDecal,
      ballAoDecal,
      topGoldBead,
      tier1,
      glowGroove,
      tier2,
      lowerGoldTrim,
      this.ballProp,
    );
    this.scene.add(this.podiumGroup);

    this.turntable = new THREE.Group();
    this.scene.add(this.turntable);

    // Interactive Drag-to-Rotate Turntable
    this.canvasEl.addEventListener('pointerdown', (e) => {
      this.dragging = true;
      this.lastDragX = e.clientX;
      this.canvasEl.setPointerCapture(e.pointerId);
    });
    this.canvasEl.addEventListener('pointermove', (e) => {
      if (!this.dragging) return;
      const dx = e.clientX - this.lastDragX;
      this.lastDragX = e.clientX;
      this.userYaw += dx * 0.012;
    });
    const endDrag = () => {
      this.dragging = false;
    };
    this.canvasEl.addEventListener('pointerup', endDrag);
    this.canvasEl.addEventListener('pointercancel', endDrag);

    this.setHero('blaze', 0, 'default');
  }

  public setActive(active: boolean): void {
    this.active = active;
    if (active) this.resizeStage();
  }

  public resizeStage(): void {
    const parent = this.canvasEl.parentElement;
    if (!parent) return;
    const w = Math.max(220, parent.clientWidth);
    const h = Math.max(220, parent.clientHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
  }

  public setHero(hero: HeroId, team: Team, hat: HatId): void {
    if (
      this.currentRig &&
      this.currentHero === hero &&
      this.currentTeam === team &&
      this.currentHat === hat
    ) {
      return;
    }
    this.currentHero = hero;
    this.currentTeam = team;
    this.currentHat = hat;
    const accentHex = team === 0 ? 0x38bdf8 : 0xfb7185;
    this.rimRingMat.color.setHex(accentHex);
    this.rimRingMat.emissive.setHex(accentHex);
    this.pipMat.emissive.setHex(accentHex);

    while (this.turntable.children.length > 0) {
      const child = this.turntable.children[0];
      this.turntable.remove(child);
      disposeRigTree(child);
    }
    this.currentMock = makeShowcasePlayer(hero, team, hat);
    this.currentRig = buildCartoonHeroRig(this.currentMock);
    // Hero faces +X in HeroBuilder; rotate -PI/2 so +X faces camera (+Z), then 3/4 hero angle
    this.currentRig.group.rotation.y = -Math.PI / 2;
    this.turntable.add(this.currentRig.group);
    this.userYaw = 0.42;
  }

  /**
   * Renders a crisp studio 3D PNG portrait of any Hero + Team + Kit + Angle.
   * Cached automatically for UI cards; also callable for high-res character sheet captures!
   */
  public renderPortraitDataUrl(
    hero: HeroId,
    team: Team = 0,
    hat: HatId = 'default',
    opts?: { width?: number; height?: number; yaw?: number; showPodium?: boolean; bgHex?: number | null },
  ): string {
    const w = opts?.width ?? 280;
    const h = opts?.height ?? 310;
    const yaw = opts?.yaw ?? 0.48;
    const showPodium = opts?.showPodium ?? true;
    const bgHex = opts?.bgHex ?? null;
    const cacheKey = `${hero}_${team}_${hat}_${w}x${h}_${yaw.toFixed(2)}_${showPodium ? 1 : 0}_${bgHex ?? 't'}`;
    const cached = this.portraitCache.get(cacheKey);
    if (cached) return cached;

    const prevHero = this.currentHero;
    const prevTeam = this.currentTeam;
    const prevHat = this.currentHat;
    const prevYaw = this.turntable.rotation.y;
    const prevPodiumVis = this.podiumGroup.visible;
    const prevBg = this.scene.background;

    const prevSize = new THREE.Vector2();
    this.renderer.getSize(prevSize);
    const prevAspect = this.camera.aspect;

    this.setHero(hero, team, hat);
    if (this.currentRig && this.currentMock) {
      animateCartoonHeroRig(this.currentRig, this.currentMock, 0.016, 0.4, false);
    }
    this.turntable.rotation.y = yaw;
    this.podiumGroup.visible = showPodium;
    this.scene.background = bgHex !== null ? new THREE.Color(bgHex) : null;

    this.camera.aspect = w / h;
    this.camera.position.set(0, 2.10, 7.25);
    this.camera.lookAt(0, 1.30, 0);
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
    this.renderer.render(this.scene, this.camera);
    const dataUrl = this.canvasEl.toDataURL('image/png');

    this.scene.background = prevBg;
    this.podiumGroup.visible = prevPodiumVis;
    this.setHero(prevHero, prevTeam, prevHat);
    this.turntable.rotation.y = prevYaw;
    this.camera.position.set(0, 2.08, 7.05);
    this.camera.lookAt(0, 1.26, 0);
    this.camera.aspect = prevAspect;
    this.camera.updateProjectionMatrix();
    if (prevSize.x > 0 && prevSize.y > 0) {
      this.renderer.setSize(prevSize.x, prevSize.y, false);
    }

    this.portraitCache.set(cacheKey, dataUrl);
    return dataUrl;
  }

  public tick(dt: number): void {
    if (!this.active || !this.currentRig || !this.currentMock) return;
    this.time += dt;
    if (!this.dragging) {
      this.userYaw += dt * 0.42;
    }
    this.turntable.rotation.y = this.userYaw;

    // Gentle floating spin on the stitched-leather soccer ball prop
    this.ballProp.position.y = 0.34 + Math.sin(this.time * 2.6) * 0.045;
    this.ballProp.rotation.y = this.time * 1.15;
    this.ballProp.rotation.x = Math.sin(this.time * 0.9) * 0.28;

    animateCartoonHeroRig(this.currentRig, this.currentMock, dt, this.time, false);
    this.renderer.render(this.scene, this.camera);
  }
}
