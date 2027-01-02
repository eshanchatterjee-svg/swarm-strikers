import * as THREE from 'three';
import type { PickupType, SuperAttackId } from '@bumper/shared';
import { makeProceduralEnvMap } from './SurfaceMaps';

/**
 * Offscreen 3D PBR weapon & pickup studio asset baker.
 *
 * Sculpted, multi-part Pixar/Supercell-grade 3D meshes are rendered once at startup
 * using ONE temporary offscreen WebGLRenderer with PMREM studio reflections and
 * 3-point PBR studio lighting, producing crisp transparent alpha PNG data URLs for:
 *   - All 7 lethal Q Super-Attacks (320x260 for Draft cards, Owned tray & Q medallion)
 *   - All 7 field Pickups (144x144 for the E / LMB HUD medallion)
 *
 * The offscreen WebGLRenderer, PMREM texture, and all geometries/materials are
 * disposed immediately after baking so zero WebGL contexts or GPU resources leak.
 */

export type WeaponAssetId = SuperAttackId | PickupType;
export type WeaponAssetLibrary = Record<WeaponAssetId, string>;

const SUPER_WIDTH = 320;
const SUPER_HEIGHT = 260;
const PICKUP_SIZE = 144;
const CAMERA_FOV = 26;

const SUPER_IDS: readonly SuperAttackId[] = [
  'hyper_beam',
  'twin_blasters',
  'boomerang_disc',
  'freeze_cannon',
  'meteor_volley',
  'gravity_hammer',
  'spring_uppercut',
];

const PICKUP_IDS: readonly PickupType[] = [
  'bonk_hammer',
  'zap_blaster',
  'rocket_launcher',
  'power_glove',
  'magnet_ball',
  'banana_trap',
  'turbo_sprint',
];

const ALL_IDS: readonly WeaponAssetId[] = [...SUPER_IDS, ...PICKUP_IDS];

let cachedLibrary: WeaponAssetLibrary | null = null;

// =========================================================
// MATERIAL HELPERS (PBR STUDIO PALETTE)
// =========================================================

interface MaterialPalette {
  chrome: THREE.MeshPhysicalMaterial;
  titanium: THREE.MeshPhysicalMaterial;
  darkSteel: THREE.MeshPhysicalMaterial;
  obsidian: THREE.MeshPhysicalMaterial;
  gold: THREE.MeshPhysicalMaterial;
  brass: THREE.MeshPhysicalMaterial;
  grip: THREE.MeshStandardMaterial;
  cobalt: THREE.MeshPhysicalMaterial;
  electricCyan: THREE.MeshPhysicalMaterial;
  crimson: THREE.MeshPhysicalMaterial;
  yellowGloss: THREE.MeshPhysicalMaterial;
  olive: THREE.MeshPhysicalMaterial;
  mahogany: THREE.MeshPhysicalMaterial;
  frostSteel: THREE.MeshPhysicalMaterial;
  ivory: THREE.MeshPhysicalMaterial;
  makeGlow: (baseHex: number, emissiveHex: number, intensity?: number) => THREE.MeshPhysicalMaterial;
  makeHalo: (hex: number, opacity?: number) => THREE.MeshBasicMaterial;
  makeLacquer: (hex: number, opts?: { roughness?: number; metalness?: number; clearcoat?: number }) => THREE.MeshPhysicalMaterial;
}

function createMaterials(): MaterialPalette {
  const lacquer = (
    hex: number,
    opts?: { roughness?: number; metalness?: number; clearcoat?: number },
  ) =>
    new THREE.MeshPhysicalMaterial({
      color: hex,
      roughness: opts?.roughness ?? 0.2,
      metalness: opts?.metalness ?? 0.22,
      clearcoat: opts?.clearcoat ?? 0.94,
      clearcoatRoughness: 0.1,
      envMapIntensity: 1.45,
    });

  const keepShared = <T extends THREE.Material>(mat: T): T => {
    mat.userData.keep = true;
    return mat;
  };

  return {
    chrome: keepShared(new THREE.MeshPhysicalMaterial({
      color: 0xeaf2fc,
      roughness: 0.12,
      metalness: 0.94,
      clearcoat: 0.65,
      clearcoatRoughness: 0.08,
      envMapIntensity: 1.75,
    })),
    titanium: keepShared(new THREE.MeshPhysicalMaterial({
      color: 0xcbd8eb,
      roughness: 0.18,
      metalness: 0.88,
      clearcoat: 0.55,
      clearcoatRoughness: 0.12,
      envMapIntensity: 1.6,
    })),
    darkSteel: keepShared(new THREE.MeshPhysicalMaterial({
      color: 0x2a364c,
      roughness: 0.32,
      metalness: 0.72,
      clearcoat: 0.45,
      envMapIntensity: 1.35,
    })),
    obsidian: keepShared(new THREE.MeshPhysicalMaterial({
      color: 0x1b1d32,
      roughness: 0.26,
      metalness: 0.62,
      clearcoat: 0.8,
      clearcoatRoughness: 0.14,
      envMapIntensity: 1.45,
    })),
    gold: keepShared(new THREE.MeshPhysicalMaterial({
      color: 0xffcf40,
      roughness: 0.18,
      metalness: 0.88,
      clearcoat: 0.7,
      clearcoatRoughness: 0.1,
      envMapIntensity: 1.7,
    })),
    brass: keepShared(new THREE.MeshPhysicalMaterial({
      color: 0xd99b26,
      roughness: 0.24,
      metalness: 0.84,
      clearcoat: 0.55,
      envMapIntensity: 1.55,
    })),
    grip: keepShared(new THREE.MeshStandardMaterial({
      color: 0x1e2433,
      roughness: 0.78,
      metalness: 0.1,
      envMapIntensity: 0.8,
    })),
    cobalt: keepShared(lacquer(0x1e5eff, { roughness: 0.18, metalness: 0.32, clearcoat: 0.96 })),
    electricCyan: keepShared(lacquer(0x0ea5e9, { roughness: 0.18, metalness: 0.26, clearcoat: 0.96 })),
    crimson: keepShared(lacquer(0xe11d48, { roughness: 0.2, metalness: 0.14, clearcoat: 0.96 })),
    yellowGloss: keepShared(lacquer(0xfacc15, { roughness: 0.2, metalness: 0.08, clearcoat: 0.92 })),
    olive: keepShared(lacquer(0x4c6f2d, { roughness: 0.34, metalness: 0.38, clearcoat: 0.48 })),
    mahogany: keepShared(lacquer(0x7c2d12, { roughness: 0.38, metalness: 0.06, clearcoat: 0.62 })),
    frostSteel: keepShared(lacquer(0xcce2f7, { roughness: 0.22, metalness: 0.74, clearcoat: 0.78 })),
    ivory: keepShared(lacquer(0xf8fafc, { roughness: 0.24, metalness: 0.06, clearcoat: 0.82 })),
    makeGlow: (baseHex: number, emissiveHex: number, intensity = 1.9) =>
      new THREE.MeshPhysicalMaterial({
        color: baseHex,
        emissive: emissiveHex,
        emissiveIntensity: intensity,
        roughness: 0.1,
        metalness: 0.12,
        clearcoat: 0.95,
        clearcoatRoughness: 0.06,
        envMapIntensity: 1.35,
      }),
    makeHalo: (hex: number, opacity = 0.26) =>
      new THREE.MeshBasicMaterial({
        color: hex,
        transparent: true,
        opacity,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    makeLacquer: lacquer,
  };
}

// =========================================================
// GEOMETRY CURVE & SHAPE HELPERS
// =========================================================

class HelixCurve extends THREE.Curve<THREE.Vector3> {
  private readonly radius: number;
  private readonly height: number;
  private readonly turns: number;

  constructor(radius: number, height: number, turns: number) {
    super();
    this.radius = radius;
    this.height = height;
    this.turns = turns;
  }

  getPoint(t: number, optionalTarget = new THREE.Vector3()): THREE.Vector3 {
    const angle = t * Math.PI * 2 * this.turns;
    const taper = 1 - 0.12 * Math.sin(t * Math.PI);
    return optionalTarget.set(
      (t - 0.5) * this.height,
      Math.cos(angle) * this.radius * taper,
      Math.sin(angle) * this.radius * taper,
    );
  }
}

function makeStarShape(outerR: number, innerR: number, points = 5): THREE.Shape {
  const shape = new THREE.Shape();
  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 === 0 ? outerR : innerR;
    const a = (i * Math.PI) / points + Math.PI / 2;
    const x = Math.cos(a) * r;
    const y = Math.sin(a) * r;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.closePath();
  return shape;
}

function makeFeatherShape(len: number, width: number): THREE.Shape {
  const s = new THREE.Shape();
  s.moveTo(0, 0);
  s.quadraticCurveTo(len * 0.38, width, len, width * 0.25);
  s.quadraticCurveTo(len * 0.65, -width * 0.35, 0, -width * 0.22);
  s.closePath();
  return s;
}

function hash3(x: number, y: number, z: number): number {
  const v = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453;
  return v - Math.floor(v);
}

// =========================================================
// SUPER-ATTACK SCULPTS (7 LETHAL Q WEAPONS)
// =========================================================

interface BuiltWeapon {
  group: THREE.Group;
  pose: [number, number, number];
  rimColor: number;
}

function buildHyperBeam(m: MaterialPalette): BuiltWeapon {
  const g = new THREE.Group();
  const cyanCore = m.makeGlow(0xe0fdff, 0x00e5ff, 2.2);
  const cyanBright = m.makeGlow(0xbef8ff, 0x22d3ee, 1.75);
  const cyanHalo = m.makeHalo(0x38bdf8, 0.24);

  // Sculpted cobalt emitter core housing
  const coreBody = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.42, 1.15, 22), m.cobalt);
  coreBody.rotation.z = Math.PI / 2;
  coreBody.position.set(-0.55, 0, 0);
  g.add(coreBody);

  // Rear chamfered gold power cap + energy vent ring
  const rearCap = new THREE.Mesh(new THREE.SphereGeometry(0.46, 20, 16), m.gold);
  rearCap.scale.set(0.55, 1, 1);
  rearCap.position.set(-1.12, 0, 0);
  g.add(rearCap);

  const rearRing = new THREE.Mesh(new THREE.TorusGeometry(0.47, 0.055, 12, 24), m.darkSteel);
  rearRing.rotation.y = Math.PI / 2;
  rearRing.position.set(-0.96, 0, 0);
  g.add(rearRing);

  // Side golden power ribs & cyan charge rails
  for (const side of [-1, 1]) {
    const rib = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.14, 0.16), m.gold);
    rib.position.set(-0.55, 0, side * 0.43);
    g.add(rib);
    const strip = new THREE.Mesh(new THREE.CapsuleGeometry(0.045, 0.56, 8, 12), cyanBright);
    strip.rotation.z = Math.PI / 2;
    strip.position.set(-0.55, 0, side * 0.5);
    g.add(strip);
  }

  // Front chrome yoke collar
  const yoke = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.42, 0.24, 22), m.chrome);
  yoke.rotation.z = Math.PI / 2;
  yoke.position.set(0.08, 0, 0);
  g.add(yoke);

  // Twin sculpted forward tuning prongs (upper & lower cobalt-gold forks)
  for (const sy of [-1, 1]) {
    const prongCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.06, sy * 0.24, 0),
      new THREE.Vector3(0.42, sy * 0.52, 0),
      new THREE.Vector3(1.18, sy * 0.44, 0),
      new THREE.Vector3(1.56, sy * 0.26, 0),
    ]);
    const prong = new THREE.Mesh(new THREE.TubeGeometry(prongCurve, 28, 0.1, 14, false), m.cobalt);
    g.add(prong);

    // Chrome inner rail along prong
    const railCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.2, sy * 0.36, 0),
      new THREE.Vector3(1.12, sy * 0.34, 0),
      new THREE.Vector3(1.52, sy * 0.22, 0),
    ]);
    const rail = new THREE.Mesh(new THREE.TubeGeometry(railCurve, 20, 0.048, 10, false), m.chrome);
    g.add(rail);

    // Golden insulated collars on each prong
    for (const px of [0.58, 1.04]) {
      const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.135, 0.135, 0.12, 16), m.gold);
      collar.rotation.z = Math.PI / 2;
      collar.position.set(px, sy * 0.48, 0);
      g.add(collar);
    }

    // Glowing cyan prong tip emitter node
    const tip = new THREE.Mesh(new THREE.SphereGeometry(0.11, 16, 14), cyanCore);
    tip.position.set(1.58, sy * 0.26, 0);
    g.add(tip);
  }

  // Central blazing cyan plasma orb suspended between the prongs
  const orb = new THREE.Mesh(new THREE.SphereGeometry(0.32, 24, 20), cyanCore);
  orb.position.set(0.86, 0, 0);
  g.add(orb);

  const orbHalo = new THREE.Mesh(new THREE.SphereGeometry(0.46, 20, 16), cyanHalo);
  orbHalo.position.set(0.86, 0, 0);
  g.add(orbHalo);

  // Two angled focusing accelerator rings around the plasma orb
  const focusRing1 = new THREE.Mesh(new THREE.TorusGeometry(0.46, 0.036, 12, 28), m.gold);
  focusRing1.position.set(0.86, 0, 0);
  focusRing1.rotation.set(0.42, Math.PI / 2 - 0.28, 0);
  g.add(focusRing1);

  const focusRing2 = new THREE.Mesh(new THREE.TorusGeometry(0.36, 0.028, 12, 28), cyanBright);
  focusRing2.position.set(1.32, 0, 0);
  focusRing2.rotation.y = Math.PI / 2;
  g.add(focusRing2);

  // Subtle plasma focus lance protruding from center orb
  const lance = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.72, 18), cyanHalo);
  lance.rotation.z = -Math.PI / 2;
  lance.position.set(1.52, 0, 0);
  g.add(lance);

  // Ergonomic angled under-grip
  const grip = new THREE.Mesh(new THREE.CapsuleGeometry(0.13, 0.44, 8, 14), m.grip);
  grip.position.set(-0.62, -0.56, 0);
  grip.rotation.z = 0.28;
  g.add(grip);

  return { group: g, pose: [0.24, -0.56, 0.22], rimColor: 0x38bdf8 };
}

function buildSinglePlasmaPistol(m: MaterialPalette): THREE.Group {
  const p = new THREE.Group();
  const cyanCoil = m.makeGlow(0xd8fcff, 0x06b6d4, 2.1);
  const cyanLens = m.makeGlow(0xffffff, 0x22d3ee, 2.4);

  // Sleek cobalt top shroud
  const shroud = new THREE.Mesh(new THREE.CapsuleGeometry(0.24, 0.92, 10, 18), m.cobalt);
  shroud.rotation.z = Math.PI / 2;
  shroud.scale.set(1, 0.88, 0.84);
  shroud.position.set(-0.08, 0.14, 0);
  p.add(shroud);

  // Chrome side receiver chassis
  const receiver = new THREE.Mesh(new THREE.BoxGeometry(1.06, 0.26, 0.34), m.chrome);
  receiver.position.set(-0.05, -0.02, 0);
  p.add(receiver);

  // Exposed gleaming chrome barrel + 3 cyan accelerator coils
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.115, 0.135, 0.84, 18), m.chrome);
  barrel.rotation.z = Math.PI / 2;
  barrel.position.set(0.68, 0.08, 0);
  p.add(barrel);

  for (const cx of [0.46, 0.66, 0.86]) {
    const coil = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.036, 12, 22), cyanCoil);
    coil.rotation.y = Math.PI / 2;
    coil.position.set(cx, 0.08, 0);
    p.add(coil);
  }

  // Flared chrome muzzle collar + bright plasma muzzle lens
  const muzzleRim = new THREE.Mesh(new THREE.TorusGeometry(0.165, 0.042, 12, 22), m.gold);
  muzzleRim.rotation.y = Math.PI / 2;
  muzzleRim.position.set(1.08, 0.08, 0);
  p.add(muzzleRim);

  const muzzleLens = new THREE.Mesh(new THREE.SphereGeometry(0.13, 16, 14), cyanLens);
  muzzleLens.scale.set(0.65, 1, 1);
  muzzleLens.position.set(1.11, 0.08, 0);
  p.add(muzzleLens);

  // Top glowing sight strip & gold hammer crest
  const topRail = new THREE.Mesh(new THREE.CapsuleGeometry(0.042, 0.52, 8, 12), cyanCoil);
  topRail.rotation.z = Math.PI / 2;
  topRail.position.set(-0.1, 0.36, 0);
  p.add(topRail);

  const rearSight = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.16, 0.2), m.gold);
  rearSight.position.set(-0.6, 0.28, 0);
  p.add(rearSight);

  // Angled dark grip with gold pommel & trigger guard
  const grip = new THREE.Mesh(new THREE.CapsuleGeometry(0.135, 0.54, 8, 14), m.grip);
  grip.position.set(-0.42, -0.44, 0);
  grip.rotation.z = 0.32;
  p.add(grip);

  const pommel = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.14, 0.1, 16), m.gold);
  pommel.position.set(-0.54, -0.76, 0);
  pommel.rotation.z = 0.32;
  p.add(pommel);

  const guard = new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.03, 10, 18, Math.PI * 1.15), m.gold);
  guard.position.set(-0.08, -0.24, 0);
  guard.rotation.z = Math.PI;
  p.add(guard);

  return p;
}

function buildTwinBlasters(m: MaterialPalette): BuiltWeapon {
  const g = new THREE.Group();

  const frontPistol = buildSinglePlasmaPistol(m);
  frontPistol.position.set(0.24, -0.2, 0.34);
  frontPistol.rotation.set(0.14, -0.34, 0.24);
  g.add(frontPistol);

  const backPistol = buildSinglePlasmaPistol(m);
  backPistol.position.set(-0.24, 0.28, -0.34);
  backPistol.rotation.set(-0.1, -0.58, 0.38);
  g.add(backPistol);

  return { group: g, pose: [0.1, -0.14, 0.02], rimColor: 0x22d3ee };
}

function buildBoomerangDisc(m: MaterialPalette): BuiltWeapon {
  const g = new THREE.Group();
  const magGlow = m.makeGlow(0xfde8ff, 0xe879f9, 2.25);
  const magDeep = m.makeGlow(0xe879f9, 0xc026d3, 1.5);
  const magHalo = m.makeHalo(0xe879f9, 0.26);

  // Outer chamfered neon-magenta plasma blade rim (LatheGeometry profile)
  const bladePts = [
    new THREE.Vector2(0.84, -0.06),
    new THREE.Vector2(1.06, -0.04),
    new THREE.Vector2(1.24, 0),
    new THREE.Vector2(1.06, 0.04),
    new THREE.Vector2(0.84, 0.06),
  ];
  const bladeGeo = new THREE.LatheGeometry(bladePts, 36);
  const blade = new THREE.Mesh(bladeGeo, magGlow);
  g.add(blade);

  // Subtle plasma aura ring hugging the razor edge
  const edgeHalo = new THREE.Mesh(new THREE.TorusGeometry(1.16, 0.075, 12, 36), magHalo);
  edgeHalo.rotation.x = Math.PI / 2;
  g.add(edgeHalo);

  // Brushed titanium structural chakram ring
  const tiRing = new THREE.Mesh(new THREE.TorusGeometry(0.76, 0.14, 16, 32), m.titanium);
  tiRing.rotation.x = Math.PI / 2;
  tiRing.scale.set(1, 1, 0.56);
  g.add(tiRing);

  // 4 sculpted swept obsidian boomerang vanes + golden rivets
  for (let i = 0; i < 4; i++) {
    const angle = (i * Math.PI) / 2;
    const arm = new THREE.Group();
    arm.rotation.y = angle;

    const vane = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.12, 0.22), m.obsidian);
    vane.position.set(0.54, 0.01, 0.08);
    vane.rotation.y = -0.34;
    arm.add(vane);

    const trim = new THREE.Mesh(new THREE.CapsuleGeometry(0.036, 0.34, 8, 10), m.gold);
    trim.rotation.z = Math.PI / 2;
    trim.position.set(0.58, 0.07, 0.06);
    trim.rotation.y = -0.34;
    arm.add(trim);

    const bolt = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.15, 12), m.gold);
    bolt.position.set(0.8, 0, 0);
    arm.add(bolt);

    g.add(arm);
  }

  // Obsidian central gyro hub + faceted neon core crystal
  const hubRing = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.36, 0.18, 24), m.obsidian);
  g.add(hubRing);

  const hubGoldRim = new THREE.Mesh(new THREE.TorusGeometry(0.35, 0.038, 12, 24), m.gold);
  hubGoldRim.rotation.x = Math.PI / 2;
  hubGoldRim.position.y = 0.08;
  g.add(hubGoldRim);

  const coreGem = new THREE.Mesh(new THREE.OctahedronGeometry(0.24, 0), magDeep);
  coreGem.scale.set(1, 0.72, 1);
  g.add(coreGem);

  const corePearl = new THREE.Mesh(new THREE.SphereGeometry(0.14, 16, 14), magGlow);
  g.add(corePearl);

  return { group: g, pose: [0.84, 0.32, -0.36], rimColor: 0xe879f9 };
}

function buildFreezeCannon(m: MaterialPalette): BuiltWeapon {
  const g = new THREE.Group();
  const iceCore = m.makeGlow(0xe0f8ff, 0x38bdf8, 2.0);
  const sapphire = new THREE.MeshPhysicalMaterial({
    color: 0x0ea5e9,
    emissive: 0x0284c7,
    emissiveIntensity: 1.15,
    roughness: 0.08,
    metalness: 0.1,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    envMapIntensity: 1.8,
  });
  const iceHalo = m.makeHalo(0x7dd3fc, 0.25);

  // Rear frosted-steel pressure tank housing
  const rearBody = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.44, 0.72, 20), m.frostSteel);
  rearBody.rotation.z = Math.PI / 2;
  rearBody.position.set(-0.78, 0.05, 0);
  g.add(rearBody);

  const endCap = new THREE.Mesh(new THREE.SphereGeometry(0.43, 18, 14), m.darkSteel);
  endCap.scale.set(0.48, 1, 1);
  endCap.position.set(-1.14, 0.05, 0);
  g.add(endCap);

  // Glowing clearcoat sapphire crystal chamber in the midsection
  const crystalCore = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.35, 0.76, 12), sapphire);
  crystalCore.rotation.z = Math.PI / 2;
  crystalCore.position.set(-0.04, 0.05, 0);
  g.add(crystalCore);

  const innerCrystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.3, 0), iceCore);
  innerCrystal.scale.set(1.4, 0.85, 0.85);
  innerCrystal.position.set(-0.04, 0.05, 0);
  g.add(innerCrystal);

  // 4 chrome structural cage bars around the sapphire chamber
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2 + Math.PI / 4;
    const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.86, 12), m.chrome);
    bar.rotation.z = Math.PI / 2;
    bar.position.set(-0.04, 0.05 + Math.cos(a) * 0.42, Math.sin(a) * 0.42);
    g.add(bar);
  }

  // Faceted cryo crystals jutting out from top vent
  const spikes: [number, number, number, number, number][] = [
    [-0.08, 0.56, 0, 0.14, 0.46],
    [0.12, 0.5, 0.14, 0.1, 0.34],
    [-0.24, 0.48, -0.12, 0.1, 0.32],
  ];
  for (const [sx, sy, sz, sr, sh] of spikes) {
    const sp = new THREE.Mesh(new THREE.ConeGeometry(sr, sh, 6), iceCore);
    sp.position.set(sx, sy, sz);
    sp.rotation.z = -0.22;
    g.add(sp);
  }

  // Forward barrel with 3 chunky metallic cooling fin ribs
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.34, 0.64, 20), m.darkSteel);
  barrel.rotation.z = Math.PI / 2;
  barrel.position.set(0.64, 0.05, 0);
  g.add(barrel);

  for (const rx of [0.46, 0.64, 0.82]) {
    const rib = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.085, 20), m.frostSteel);
    rib.rotation.z = Math.PI / 2;
    rib.position.set(rx, 0.05, 0);
    g.add(rib);
  }

  // Flared icy muzzle cone + blazing frost emitter interior
  const muzzleOuter = new THREE.Mesh(new THREE.CylinderGeometry(0.54, 0.3, 0.46, 22), m.frostSteel);
  muzzleOuter.rotation.z = -Math.PI / 2;
  muzzleOuter.position.set(1.16, 0.05, 0);
  g.add(muzzleOuter);

  const muzzleRim = new THREE.Mesh(new THREE.TorusGeometry(0.53, 0.055, 12, 24), m.cobalt);
  muzzleRim.rotation.y = Math.PI / 2;
  muzzleRim.position.set(1.38, 0.05, 0);
  g.add(muzzleRim);

  const muzzleCore = new THREE.Mesh(new THREE.SphereGeometry(0.32, 18, 16), iceCore);
  muzzleCore.scale.set(0.55, 1, 1);
  muzzleCore.position.set(1.3, 0.05, 0);
  g.add(muzzleCore);

  const muzzleGlow = new THREE.Mesh(new THREE.SphereGeometry(0.44, 18, 14), iceHalo);
  muzzleGlow.scale.set(0.5, 1, 1);
  muzzleGlow.position.set(1.36, 0.05, 0);
  g.add(muzzleGlow);

  // Under-slung cryo canister & handle grip
  const canister = new THREE.Mesh(new THREE.CapsuleGeometry(0.14, 0.46, 8, 14), sapphire);
  canister.rotation.z = Math.PI / 2;
  canister.position.set(0.3, -0.42, 0);
  g.add(canister);

  const grip = new THREE.Mesh(new THREE.CapsuleGeometry(0.13, 0.44, 8, 14), m.grip);
  grip.position.set(-0.62, -0.5, 0);
  grip.rotation.z = 0.25;
  g.add(grip);

  return { group: g, pose: [0.22, -0.58, 0.2], rimColor: 0x7dd3fc };
}

function makeJaggedRockGeo(radius: number, detail: number, seed: number): THREE.IcosahedronGeometry {
  const geo = new THREE.IcosahedronGeometry(radius, detail);
  const pos = geo.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const dir = v.clone().normalize();
    const n1 = Math.sin(dir.x * 4.2 + seed) * Math.cos(dir.y * 3.8 - seed * 0.7) * Math.sin(dir.z * 4.6 + seed * 1.3);
    const n2 = hash3(Math.round(dir.x * 5) + seed, Math.round(dir.y * 5), Math.round(dir.z * 5)) - 0.5;
    const scale = 1.0 + n1 * 0.22 + n2 * 0.14;
    pos.setXYZ(i, v.x * scale, v.y * scale, v.z * scale);
  }
  geo.computeVertexNormals();
  return geo;
}

function buildMeteorVolley(m: MaterialPalette): BuiltWeapon {
  const g = new THREE.Group();
  const basaltMat = new THREE.MeshStandardMaterial({
    color: 0x2b232a,
    roughness: 0.84,
    metalness: 0.16,
    flatShading: true,
    envMapIntensity: 0.9,
  });
  const magmaHot = m.makeGlow(0xfff5c0, 0xff6a00, 2.35);
  const magmaGold = m.makeGlow(0xffe066, 0xf97316, 1.9);
  const flameHalo = m.makeHalo(0xff6b00, 0.24);

  // Main sculpted volcanic basalt meteoroid
  const rock = new THREE.Mesh(makeJaggedRockGeo(0.92, 2, 1.7), basaltMat);
  g.add(rock);

  // Glowing molten core peeking cleanly through recessed fissures
  const innerCore = new THREE.Mesh(new THREE.IcosahedronGeometry(0.84, 2), magmaHot);
  g.add(innerCore);

  // Sculpted molten lava crack ridges wrapping organically across the meteor
  const crackAngles: [number, number, number][] = [
    [0.5, 0.2, 0.3],
    [-0.7, 1.1, -0.4],
    [1.2, -0.5, 0.8],
  ];
  for (const [rx, ry, rz] of crackAngles) {
    const vein = new THREE.Mesh(new THREE.TorusGeometry(0.87, 0.068, 10, 28), magmaGold);
    vein.rotation.set(rx, ry, rz);
    vein.scale.set(1.04, 0.96, 1.02);
    g.add(vein);
  }

  // Soft fiery corona wisps trailing upper-left
  const corona = new THREE.Mesh(new THREE.SphereGeometry(1.08, 20, 16), flameHalo);
  corona.scale.set(1.16, 1.05, 1.05);
  corona.position.set(-0.14, 0.12, -0.1);
  g.add(corona);

  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + 0.4;
    const plume = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.72, 12), i % 2 === 0 ? magmaGold : flameHalo);
    plume.position.set(-0.68 + Math.cos(a) * 0.22, 0.62 + Math.sin(a) * 0.2, -0.18 + Math.sin(a) * 0.24);
    plume.rotation.z = 0.85;
    plume.rotation.y = a * 0.2;
    g.add(plume);
  }

  // 3 jagged orbiting hot magma shards at varied depths
  const shards: { pos: [number, number, number]; r: number; seed: number }[] = [
    { pos: [1.18, 0.64, 0.34], r: 0.27, seed: 4.1 },
    { pos: [-1.18, -0.54, 0.46], r: 0.24, seed: 7.3 },
    { pos: [0.68, -0.96, -0.28], r: 0.22, seed: 11.2 },
  ];
  for (const s of shards) {
    const sg = new THREE.Group();
    sg.position.set(...s.pos);
    sg.add(new THREE.Mesh(makeJaggedRockGeo(s.r, 1, s.seed), basaltMat));
    sg.add(new THREE.Mesh(new THREE.SphereGeometry(s.r * 0.82, 12, 10), magmaHot));
    g.add(sg);
  }

  return { group: g, pose: [0.22, -0.35, -0.12], rimColor: 0xff7b24 };
}

function buildGravityHammer(m: MaterialPalette): BuiltWeapon {
  const g = new THREE.Group();
  const amethystCore = m.makeGlow(0xf5e0ff, 0xa855f7, 2.3);
  const amethystRing = m.makeGlow(0xe9d5ff, 0x9333ea, 1.9);
  const amethystHalo = m.makeHalo(0xa855f7, 0.25);

  // Forged dark-chrome warhammer shaft
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.12, 2.25, 16), m.darkSteel);
  shaft.position.y = -0.34;
  g.add(shaft);

  // Leather-wrapped ribbed lower grip + gleaming gold pommel
  for (let i = 0; i < 6; i++) {
    const wrap = new THREE.Mesh(new THREE.TorusGeometry(0.125, 0.036, 10, 18), m.grip);
    wrap.rotation.x = Math.PI / 2 + 0.18;
    wrap.position.y = -1.25 + i * 0.13;
    g.add(wrap);
  }
  const pommel = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.34, 8), m.gold);
  pommel.rotation.x = Math.PI;
  pommel.position.y = -1.58;
  g.add(pommel);

  const neckCollar = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.17, 0.24, 8), m.chrome);
  neckCollar.position.y = 0.24;
  g.add(neckCollar);

  // Colossal octagonal obsidian-and-chrome warhammer head
  const head = new THREE.Mesh(new THREE.CylinderGeometry(0.56, 0.56, 1.48, 8), m.obsidian);
  head.rotation.z = Math.PI / 2;
  head.position.y = 0.72;
  g.add(head);

  // Center brushed-chrome collar strap + glowing amethyst energy window
  const centerBand = new THREE.Mesh(new THREE.CylinderGeometry(0.61, 0.61, 0.34, 8), m.chrome);
  centerBand.rotation.z = Math.PI / 2;
  centerBand.position.y = 0.72;
  g.add(centerBand);

  const coreStrip = new THREE.Mesh(new THREE.CylinderGeometry(0.635, 0.635, 0.14, 16), amethystCore);
  coreStrip.rotation.z = Math.PI / 2;
  coreStrip.position.y = 0.72;
  g.add(coreStrip);

  // Heavy chamfered chrome striking faces + recessed glowing amethyst cores
  for (const sx of [-0.78, 0.78]) {
    const anvil = new THREE.Mesh(new THREE.CylinderGeometry(0.64, 0.56, 0.22, 8), m.chrome);
    anvil.rotation.z = sx > 0 ? -Math.PI / 2 : Math.PI / 2;
    anvil.position.set(sx, 0.72, 0);
    g.add(anvil);

    const faceGlow = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.36, 0.08, 16), amethystCore);
    faceGlow.rotation.z = Math.PI / 2;
    faceGlow.position.set(sx + Math.sign(sx) * 0.1, 0.72, 0);
    g.add(faceGlow);
  }

  // Top gold crown finial
  const crest = new THREE.Mesh(new THREE.OctahedronGeometry(0.18, 0), m.gold);
  crest.scale.set(1.2, 0.75, 0.85);
  crest.position.y = 1.35;
  g.add(crest);

  // Two interlocking glowing amethyst gravity orbit rings + floating grav crystals
  const orbit1 = new THREE.Mesh(new THREE.TorusGeometry(1.06, 0.042, 12, 36), amethystRing);
  orbit1.position.y = 0.72;
  orbit1.rotation.set(1.12, 0.42, 0.28);
  g.add(orbit1);

  const orbit2 = new THREE.Mesh(new THREE.TorusGeometry(0.94, 0.036, 12, 36), amethystCore);
  orbit2.position.y = 0.72;
  orbit2.rotation.set(-0.92, -0.5, 0.36);
  g.add(orbit2);

  const headAura = new THREE.Mesh(new THREE.SphereGeometry(0.84, 18, 16), amethystHalo);
  headAura.scale.set(1.25, 0.85, 0.85);
  headAura.position.y = 0.72;
  g.add(headAura);

  const crystalOffsets: [number, number, number][] = [
    [0.98, 1.3, 0.36],
    [-0.96, 1.12, -0.24],
    [0.72, 0.06, 0.56],
  ];
  for (const [cx, cy, cz] of crystalOffsets) {
    const cr = new THREE.Mesh(new THREE.OctahedronGeometry(0.12, 0), amethystCore);
    cr.position.set(cx, cy, cz);
    cr.rotation.set(0.6, 0.8, 0.4);
    g.add(cr);
  }

  return { group: g, pose: [0.2, 0.48, -0.54], rimColor: 0xc084fc };
}

function buildSpringUppercut(m: MaterialPalette): BuiltWeapon {
  const g = new THREE.Group();
  const goldGlow = m.makeGlow(0xfff5b8, 0xf59e0b, 1.5);

  // Anodized dark-iron & gold mechanical piston base on the left (-X)
  const basePlate = new THREE.Mesh(new THREE.CylinderGeometry(0.56, 0.5, 0.26, 22), m.darkSteel);
  basePlate.rotation.z = Math.PI / 2;
  basePlate.position.set(-1.32, 0, 0);
  g.add(basePlate);

  const baseRim = new THREE.Mesh(new THREE.TorusGeometry(0.5, 0.055, 12, 24), m.gold);
  baseRim.rotation.y = Math.PI / 2;
  baseRim.position.set(-1.19, 0, 0);
  g.add(baseRim);

  // 6 gleaming brass bolts around the iron piston flange
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const bolt = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.1, 10), m.brass);
    bolt.rotation.z = Math.PI / 2;
    bolt.position.set(-1.15, Math.cos(a) * 0.37, Math.sin(a) * 0.37);
    g.add(bolt);
  }

  // Gleaming mirror-chrome coiled helical spring (real TubeGeometry helix!)
  const helix = new HelixCurve(0.32, 1.38, 4.5);
  const springMesh = new THREE.Mesh(new THREE.TubeGeometry(helix, 84, 0.082, 14, false), m.chrome);
  springMesh.position.set(-0.46, 0, 0);
  g.add(springMesh);

  // Inner pneumatic gold core rod
  const pistonRod = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 1.32, 16), m.gold);
  pistonRod.rotation.z = Math.PI / 2;
  pistonRod.position.set(-0.46, 0, 0);
  g.add(pistonRod);

  // Glossy crimson calfskin boxing glove mounted at the front (+X)
  const glove = new THREE.Group();
  glove.position.set(0.76, 0, 0);

  // Gold-trimmed wrist cuff
  const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.31, 0.36, 20), m.ivory);
  cuff.rotation.z = Math.PI / 2;
  cuff.position.set(-0.46, 0, 0);
  glove.add(cuff);

  const cuffBand = new THREE.Mesh(new THREE.CylinderGeometry(0.365, 0.365, 0.14, 20), m.gold);
  cuffBand.rotation.z = Math.PI / 2;
  cuffBand.position.set(-0.42, 0, 0);
  glove.add(cuffBand);

  // Main plump boxing fist body
  const fistMain = new THREE.Mesh(new THREE.SphereGeometry(0.58, 24, 20), m.crimson);
  fistMain.scale.set(1.18, 0.96, 0.94);
  fistMain.position.set(0.12, 0.02, 0);
  glove.add(fistMain);

  // Sculpted upper padded knuckle cushion roll
  const knuckles = new THREE.Mesh(new THREE.CapsuleGeometry(0.34, 0.4, 10, 18), m.crimson);
  knuckles.rotation.x = Math.PI / 2;
  knuckles.position.set(0.5, 0.14, 0);
  glove.add(knuckles);

  // Tucked curved thumb
  const thumb = new THREE.Mesh(new THREE.CapsuleGeometry(0.2, 0.32, 10, 14), m.crimson);
  thumb.position.set(0.14, -0.34, 0.44);
  thumb.rotation.set(0.2, 0.32, 1.05);
  glove.add(thumb);

  // Glowing golden knockout star badge on the outer side of the glove
  const starGeo = new THREE.ExtrudeGeometry(makeStarShape(0.2, 0.09, 5), {
    depth: 0.06,
    bevelEnabled: true,
    bevelThickness: 0.02,
    bevelSize: 0.02,
    bevelSegments: 2,
  });
  starGeo.center();
  const star = new THREE.Mesh(starGeo, goldGlow);
  star.position.set(0.16, 0.08, 0.54);
  glove.add(star);

  g.add(glove);

  return { group: g, pose: [0.22, -0.46, 0.44], rimColor: 0xfb7185 };
}

// =========================================================
// FIELD PICKUP SCULPTS (7 E / LMB ITEMS)
// =========================================================

function buildBonkHammer(m: MaterialPalette): BuiltWeapon {
  const g = new THREE.Group();
  const amberLak = m.makeLacquer(0xd97706, { roughness: 0.2, metalness: 0.28, clearcoat: 0.94 });
  const starGlow = m.makeGlow(0xfffbeb, 0xfacc15, 1.35);

  // Turned mahogany wooden handle
  const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.135, 1.75, 16), m.mahogany);
  handle.position.y = -0.34;
  g.add(handle);

  const pommel = new THREE.Mesh(new THREE.SphereGeometry(0.17, 16, 14), m.brass);
  pommel.position.y = -1.24;
  g.add(pommel);

  const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.16, 0.18, 16), m.brass);
  collar.position.y = 0.2;
  g.add(collar);

  // Stylized golden-mahogany arcade mallet barrel head
  const head = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.46, 1.24, 24), amberLak);
  head.rotation.z = Math.PI / 2;
  head.position.y = 0.62;
  g.add(head);

  const centerStripe = new THREE.Mesh(new THREE.CylinderGeometry(0.485, 0.485, 0.36, 24), m.mahogany);
  centerStripe.rotation.z = Math.PI / 2;
  centerStripe.position.y = 0.62;
  g.add(centerStripe);

  // Thick gleaming brass end-caps with bevel rings
  for (const sx of [-0.64, 0.64]) {
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.51, 0.51, 0.18, 24), m.brass);
    cap.rotation.z = Math.PI / 2;
    cap.position.set(sx, 0.62, 0);
    g.add(cap);

    const lip = new THREE.Mesh(new THREE.TorusGeometry(0.49, 0.045, 10, 24), m.gold);
    lip.rotation.y = Math.PI / 2;
    lip.position.set(sx + Math.sign(sx) * 0.06, 0.62, 0);
    g.add(lip);
  }

  // Sculpted beveled golden star emblem on front & back of mallet head
  const starGeo = new THREE.ExtrudeGeometry(makeStarShape(0.27, 0.12, 5), {
    depth: 0.08,
    bevelEnabled: true,
    bevelThickness: 0.025,
    bevelSize: 0.02,
    bevelSegments: 2,
  });
  starGeo.center();
  for (const sz of [-0.49, 0.49]) {
    const star = new THREE.Mesh(starGeo, starGlow);
    star.position.set(0, 0.62, sz);
    g.add(star);
  }

  return { group: g, pose: [0.22, 0.44, -0.52], rimColor: 0xfde047 };
}

function buildZapBlaster(m: MaterialPalette): BuiltWeapon {
  const g = new THREE.Group();
  const cyanGlow = m.makeGlow(0xe0fcff, 0x22d3ee, 2.2);

  // Rounded cobalt ray-blaster body
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.32, 0.68, 12, 20), m.cobalt);
  body.rotation.z = Math.PI / 2;
  body.position.set(-0.2, 0.1, 0);
  g.add(body);

  // Vibrant yellow arcade top fin & side accent cheeks
  const topFin = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.18, 0.12), m.yellowGloss);
  topFin.position.set(-0.22, 0.42, 0);
  topFin.rotation.z = 0.14;
  g.add(topFin);

  for (const sz of [-0.31, 0.31]) {
    const cheek = new THREE.Mesh(new THREE.CapsuleGeometry(0.085, 0.48, 8, 12), m.yellowGloss);
    cheek.rotation.z = Math.PI / 2;
    cheek.position.set(-0.22, 0.1, sz);
    g.add(cheek);
  }

  // Tapered chrome emitter barrel + 3 glowing cyan rings + plasma tip orb
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.22, 0.84, 18), m.chrome);
  barrel.rotation.z = -Math.PI / 2;
  barrel.position.set(0.56, 0.1, 0);
  g.add(barrel);

  const rings: [number, number][] = [
    [0.34, 0.25],
    [0.54, 0.21],
    [0.74, 0.17],
  ];
  for (const [rx, rr] of rings) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(rr, 0.042, 12, 22), cyanGlow);
    ring.rotation.y = Math.PI / 2;
    ring.position.set(rx, 0.1, 0);
    g.add(ring);
  }

  const tipOrb = new THREE.Mesh(new THREE.SphereGeometry(0.18, 18, 14), cyanGlow);
  tipOrb.position.set(1.04, 0.1, 0);
  g.add(tipOrb);

  // Angled dark grip & yellow trigger guard
  const grip = new THREE.Mesh(new THREE.CapsuleGeometry(0.15, 0.48, 8, 14), m.grip);
  grip.position.set(-0.46, -0.38, 0);
  grip.rotation.z = 0.28;
  g.add(grip);

  const guard = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.036, 10, 18, Math.PI), m.yellowGloss);
  guard.position.set(-0.12, -0.22, 0);
  guard.rotation.z = Math.PI;
  g.add(guard);

  return { group: g, pose: [0.22, -0.52, 0.24], rimColor: 0x22d3ee };
}

function buildRocketLauncher(m: MaterialPalette): BuiltWeapon {
  const g = new THREE.Group();
  const warheadRed = m.makeGlow(0xff3b5c, 0xe11d48, 0.45);

  // Chunky olive-drab shoulder bazooka tube
  const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.34, 1.84, 22), m.olive);
  tube.rotation.z = Math.PI / 2;
  tube.position.set(-0.1, 0.05, 0);
  g.add(tube);

  // Gleaming brass reinforcement bands & flared rear exhaust bell
  for (const bx of [-0.62, 0.18, 0.78]) {
    const band = new THREE.Mesh(new THREE.TorusGeometry(0.345, 0.052, 12, 24), m.brass);
    band.rotation.y = Math.PI / 2;
    band.position.set(bx, 0.05, 0);
    g.add(band);
  }

  const exhaust = new THREE.Mesh(new THREE.CylinderGeometry(0.44, 0.32, 0.36, 22), m.darkSteel);
  exhaust.rotation.z = Math.PI / 2;
  exhaust.position.set(-1.12, 0.05, 0);
  g.add(exhaust);

  const exhaustRim = new THREE.Mesh(new THREE.TorusGeometry(0.44, 0.045, 10, 22), m.brass);
  exhaustRim.rotation.y = Math.PI / 2;
  exhaustRim.position.set(-1.29, 0.05, 0);
  g.add(exhaustRim);

  // Red-and-ivory striped warhead peeking boldly out of the muzzle
  const rocketBody = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.25, 0.34, 20), m.ivory);
  rocketBody.rotation.z = Math.PI / 2;
  rocketBody.position.set(0.86, 0.05, 0);
  g.add(rocketBody);

  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.265, 0.62, 20), warheadRed);
  nose.rotation.z = -Math.PI / 2;
  nose.position.set(1.32, 0.05, 0);
  g.add(nose);

  // Brass top iron-sight ring & twin under-handles
  const sight = new THREE.Mesh(new THREE.TorusGeometry(0.14, 0.032, 10, 18), m.brass);
  sight.rotation.y = Math.PI / 2;
  sight.position.set(0.38, 0.5, 0);
  g.add(sight);

  const grip = new THREE.Mesh(new THREE.CapsuleGeometry(0.11, 0.42, 8, 12), m.grip);
  grip.position.set(0.12, -0.44, 0);
  grip.rotation.z = 0.22;
  g.add(grip);

  return { group: g, pose: [0.22, -0.56, 0.3], rimColor: 0xfb7185 };
}

function buildPowerGlove(m: MaterialPalette): BuiltWeapon {
  const g = new THREE.Group();
  const coreGlow = m.makeGlow(0xfff5c2, 0xff8c00, 2.2);

  // Heavy bevelled golden wrist cuff + dark mechanical forearm collar
  const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.48, 0.42, 0.42, 20), m.gold);
  cuff.rotation.z = Math.PI / 2;
  cuff.position.set(-0.72, 0, 0);
  g.add(cuff);

  const cuffRim = new THREE.Mesh(new THREE.TorusGeometry(0.48, 0.06, 12, 22), m.darkSteel);
  cuffRim.rotation.y = Math.PI / 2;
  cuffRim.position.set(-0.92, 0, 0);
  g.add(cuffRim);

  // Armored fiery-red main gauntlet palm
  const palm = new THREE.Mesh(new THREE.SphereGeometry(0.62, 22, 18), m.crimson);
  palm.scale.set(1.12, 0.96, 0.92);
  palm.position.set(0.06, 0, 0);
  g.add(palm);

  // 4 sculpted articulated golden-capped mechanical knuckle blocks
  for (let i = 0; i < 4; i++) {
    const zOff = -0.34 + i * 0.225;
    const finger = new THREE.Mesh(new THREE.CapsuleGeometry(0.135, 0.32, 8, 14), m.crimson);
    finger.rotation.z = Math.PI / 2 - 0.16;
    finger.position.set(0.62, 0.08 - Math.abs(i - 1.5) * 0.03, zOff);
    g.add(finger);

    const plate = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.22, 0.18), m.gold);
    plate.position.set(0.56, 0.24 - Math.abs(i - 1.5) * 0.03, zOff);
    plate.rotation.z = -0.18;
    g.add(plate);
  }

  // Heavy articulated thumb
  const thumb = new THREE.Mesh(new THREE.CapsuleGeometry(0.175, 0.34, 8, 14), m.crimson);
  thumb.position.set(0.24, -0.34, 0.5);
  thumb.rotation.set(0.18, 0.36, 1.0);
  g.add(thumb);

  const thumbCap = new THREE.Mesh(new THREE.SphereGeometry(0.17, 14, 12), m.gold);
  thumbCap.position.set(0.42, -0.22, 0.58);
  g.add(thumbCap);

  // Glowing golden-orange knuckle power core jewel on outer back of gauntlet
  const bezel = new THREE.Mesh(new THREE.TorusGeometry(0.26, 0.055, 12, 22), m.gold);
  bezel.position.set(0.06, 0.06, 0.56);
  g.add(bezel);

  const jewel = new THREE.Mesh(new THREE.SphereGeometry(0.22, 18, 16), coreGlow);
  jewel.scale.set(1, 1, 0.55);
  jewel.position.set(0.06, 0.06, 0.56);
  g.add(jewel);

  return { group: g, pose: [0.22, -0.5, 0.34], rimColor: 0xfb923c };
}

function buildMagnetBall(m: MaterialPalette): BuiltWeapon {
  const g = new THREE.Group();
  const cyanArc = m.makeGlow(0xe0fdff, 0x22d3ee, 2.3);
  const cyanHalo = m.makeHalo(0x38bdf8, 0.28);

  // Sculpted glossy crimson U-shaped horseshoe arch
  const arch = new THREE.Mesh(new THREE.TorusGeometry(0.58, 0.21, 18, 32, Math.PI), m.crimson);
  arch.position.y = 0.26;
  g.add(arch);

  // Straight glossy red legs + dark beveled collars + brushed silver pole tips
  for (const sx of [-0.58, 0.58]) {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.21, 0.21, 0.44, 20), m.crimson);
    leg.position.set(sx, 0.04, 0);
    g.add(leg);

    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.225, 0.225, 0.09, 20), m.darkSteel);
    collar.position.set(sx, -0.18, 0);
    g.add(collar);

    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.215, 0.215, 0.42, 20), m.chrome);
    pole.position.set(sx, -0.43, 0);
    g.add(pole);

    const tipGlow = new THREE.Mesh(new THREE.SphereGeometry(0.14, 14, 12), cyanArc);
    tipGlow.position.set(sx, -0.66, 0);
    g.add(tipGlow);
  }

  // Two crackling glowing cyan magnetic field arcs curving between the silver poles
  const arcCurves = [
    new THREE.QuadraticBezierCurve3(
      new THREE.Vector3(-0.56, -0.58, 0),
      new THREE.Vector3(0, -1.04, 0.24),
      new THREE.Vector3(0.56, -0.58, 0),
    ),
    new THREE.QuadraticBezierCurve3(
      new THREE.Vector3(-0.54, -0.48, 0),
      new THREE.Vector3(0, -0.78, -0.22),
      new THREE.Vector3(0.54, -0.48, 0),
    ),
  ];
  for (const c of arcCurves) {
    g.add(new THREE.Mesh(new THREE.TubeGeometry(c, 28, 0.046, 10, false), cyanArc));
    g.add(new THREE.Mesh(new THREE.TubeGeometry(c, 24, 0.095, 10, false), cyanHalo));
  }

  return { group: g, pose: [0.24, 0.44, -0.22], rimColor: 0x38bdf8 };
}

function buildBananaTrap(m: MaterialPalette): BuiltWeapon {
  const g = new THREE.Group();
  const bananaOuter = m.makeLacquer(0xfde047, { roughness: 0.2, metalness: 0.04, clearcoat: 0.96 });
  const bananaInner = m.makeLacquer(0xfef9c3, { roughness: 0.36, metalness: 0.02, clearcoat: 0.45 });
  const stemBrown = new THREE.MeshStandardMaterial({ color: 0x4a2511, roughness: 0.72, metalness: 0.04 });

  // Sculpted brown top crown stem + smooth yellow neck
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.24, 0.36, 18), bananaOuter);
  neck.position.y = 0.56;
  g.add(neck);

  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.13, 0.26, 14), stemBrown);
  stem.position.set(0.03, 0.84, 0);
  stem.rotation.z = -0.22;
  g.add(stem);

  // Soft creamy center core peeking beneath the peeled-back crown
  const core = new THREE.Mesh(new THREE.SphereGeometry(0.24, 16, 14), bananaInner);
  core.scale.set(1, 1.2, 1);
  core.position.y = 0.32;
  g.add(core);

  // 4 plump organically curved banana peel petals (zero flat boxes!)
  const petalConfigs = [
    { angle: 0.2, reach: 1.02, lift: 0.24, width: 1.0 },
    { angle: 1.78, reach: 0.94, lift: 0.34, width: 0.96 },
    { angle: 3.32, reach: 1.06, lift: 0.18, width: 1.02 },
    { angle: 4.86, reach: 0.96, lift: 0.3, width: 0.95 },
  ];

  for (const pc of petalConfigs) {
    const petalGroup = new THREE.Group();
    petalGroup.rotation.y = pc.angle;

    // Outer glossy yellow curved peel ribbon built along a CatmullRomCurve3
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.08, 0.44, 0),
      new THREE.Vector3(0.42 * pc.reach, 0.22, 0),
      new THREE.Vector3(0.76 * pc.reach, -0.34, 0),
      new THREE.Vector3(1.02 * pc.reach, -0.36 + pc.lift * 0.45, 0),
      new THREE.Vector3(1.12 * pc.reach, -0.14 + pc.lift, 0),
    ]);

    const outerGeo = new THREE.TubeGeometry(curve, 26, 0.135 * pc.width, 12, false);
    // Taper tip smoothly & flatten slightly into a lush curved banana petal profile
    const pos = outerGeo.attributes.position;
    const p = new THREE.Vector3();
    const radialSegments = 12;
    const tubularSegments = 26;
    for (let ti = 0; ti <= tubularSegments; ti++) {
      const t = ti / tubularSegments;
      const center = curve.getPointAt(t);
      const taper = Math.sin(Math.min(1, t * 0.85 + 0.12) * Math.PI) * 0.92 + 0.18;
      for (let ri = 0; ri <= radialSegments; ri++) {
        const idx = ti * (radialSegments + 1) + ri;
        p.fromBufferAttribute(pos, idx).sub(center);
        p.x *= taper;
        p.y *= taper * 0.56;
        p.z *= taper * 1.48;
        p.add(center);
        pos.setXYZ(idx, p.x, p.y, p.z);
      }
    }
    outerGeo.computeVertexNormals();
    petalGroup.add(new THREE.Mesh(outerGeo, bananaOuter));

    // Creamy inner-peel highlight lining slightly inset on the upper side
    const innerCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.14, 0.42, 0),
      new THREE.Vector3(0.44 * pc.reach, 0.24, 0),
      new THREE.Vector3(0.76 * pc.reach, -0.28, 0),
      new THREE.Vector3(1.0 * pc.reach, -0.26 + pc.lift * 0.45, 0),
    ]);
    const innerMesh = new THREE.Mesh(new THREE.TubeGeometry(innerCurve, 18, 0.068, 10, false), bananaInner);
    innerMesh.scale.set(1, 0.6, 1.35);
    petalGroup.add(innerMesh);

    // Tiny brown curled peel tip
    const tip = new THREE.Mesh(new THREE.SphereGeometry(0.055, 10, 8), stemBrown);
    const endPt = curve.getPointAt(1);
    tip.position.copy(endPt);
    petalGroup.add(tip);

    g.add(petalGroup);
  }

  return { group: g, pose: [0.46, 0.35, -0.06], rimColor: 0xfef08a };
}

function buildTurboSprint(m: MaterialPalette): BuiltWeapon {
  const g = new THREE.Group();
  const wingGlow = m.makeGlow(0xe0fcff, 0x38bdf8, 1.85);
  const goldGlow = m.makeGlow(0xfff7c2, 0xfacc15, 1.25);

  // Sleek sculpted electric-cyan sprint cleat upper
  const foot = new THREE.Mesh(new THREE.CapsuleGeometry(0.32, 0.72, 12, 20), m.electricCyan);
  foot.rotation.z = Math.PI / 2 - 0.08;
  foot.scale.set(1.05, 0.84, 0.92);
  foot.position.set(0.14, -0.14, 0);
  g.add(foot);

  // Tapered aerodynamic toe cap in crisp ivory
  const toe = new THREE.Mesh(new THREE.SphereGeometry(0.28, 18, 14), m.ivory);
  toe.scale.set(1.22, 0.74, 0.9);
  toe.position.set(0.68, -0.22, 0);
  g.add(toe);

  // Padded ankle collar + sculpted gold cuff trim
  const ankle = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.31, 0.56, 18), m.electricCyan);
  ankle.position.set(-0.34, 0.2, 0);
  ankle.rotation.z = 0.14;
  g.add(ankle);

  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.26, 0.065, 12, 22), m.gold);
  collar.rotation.x = Math.PI / 2;
  collar.position.set(-0.38, 0.46, 0);
  g.add(collar);

  // Golden side racing lightning stripe & lace bands
  for (const sz of [-0.28, 0.28]) {
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.09, 0.06), m.gold);
    stripe.position.set(0.14, -0.06, sz);
    stripe.rotation.z = -0.2;
    g.add(stripe);
  }
  for (let i = 0; i < 3; i++) {
    const lace = new THREE.Mesh(new THREE.CapsuleGeometry(0.032, 0.2, 6, 10), m.ivory);
    lace.rotation.x = Math.PI / 2;
    lace.position.set(0.04 + i * 0.14, 0.15 - i * 0.06, 0);
    g.add(lace);
  }

  // Metallic gold soleplate + 6 gleaming sprint studs
  const sole = new THREE.Mesh(new THREE.BoxGeometry(1.36, 0.1, 0.54), m.gold);
  sole.position.set(0.18, -0.44, 0);
  g.add(sole);

  const studPts: [number, number][] = [
    [-0.3, -0.17],
    [-0.3, 0.17],
    [0.24, -0.18],
    [0.24, 0.18],
    [0.64, -0.14],
    [0.64, 0.14],
  ];
  for (const [sx, sz] of studPts) {
    const stud = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.14, 10), m.chrome);
    stud.rotation.x = Math.PI;
    stud.position.set(sx, -0.55, sz);
    g.add(stud);
  }

  // Pair of sculpted 3-feather glowing turbo speed wings sweeping from both heels
  const featherSpecs: [number, number, number, number, number][] = [
    [0.92, 0.22, 0.26, 0.32, 0],
    [0.74, 0.19, 0.08, 0.16, 1],
    [0.56, 0.16, -0.08, 0.02, 0],
  ];
  for (const sz of [-1, 1]) {
    const wingSide = new THREE.Group();
    wingSide.position.set(-0.46, 0.16, sz * 0.3);
    wingSide.rotation.y = sz * -0.34;
    for (const [len, w, yOff, tilt, isGold] of featherSpecs) {
      const fGeo = new THREE.ExtrudeGeometry(makeFeatherShape(len, w), {
        depth: 0.045,
        bevelEnabled: true,
        bevelThickness: 0.016,
        bevelSize: 0.016,
        bevelSegments: 2,
      });
      fGeo.center();
      const feather = new THREE.Mesh(fGeo, isGold ? goldGlow : wingGlow);
      // Orient feather sweeping backward (-X) and upward (+Y)
      feather.rotation.y = Math.PI;
      feather.rotation.z = -tilt;
      feather.position.set(-len * 0.44, yOff, 0);
      wingSide.add(feather);
    }
    g.add(wingSide);
  }

  return { group: g, pose: [0.22, -0.52, 0.14], rimColor: 0x38bdf8 };
}

function buildWeaponById(id: WeaponAssetId, m: MaterialPalette): BuiltWeapon {
  switch (id) {
    case 'hyper_beam':
      return buildHyperBeam(m);
    case 'twin_blasters':
      return buildTwinBlasters(m);
    case 'boomerang_disc':
      return buildBoomerangDisc(m);
    case 'freeze_cannon':
      return buildFreezeCannon(m);
    case 'meteor_volley':
      return buildMeteorVolley(m);
    case 'gravity_hammer':
      return buildGravityHammer(m);
    case 'spring_uppercut':
      return buildSpringUppercut(m);
    case 'bonk_hammer':
      return buildBonkHammer(m);
    case 'zap_blaster':
      return buildZapBlaster(m);
    case 'rocket_launcher':
      return buildRocketLauncher(m);
    case 'power_glove':
      return buildPowerGlove(m);
    case 'magnet_ball':
      return buildMagnetBall(m);
    case 'banana_trap':
      return buildBananaTrap(m);
    case 'turbo_sprint':
      return buildTurboSprint(m);
  }
}

// =========================================================
// EXACT VERTEX-PROJECTED AUTO-FRAMING & RESOURCE DISPOSAL
// =========================================================

function disposeObject(root: THREE.Object3D): void {
  const seenGeo = new Set<THREE.BufferGeometry>();
  const seenMat = new Set<THREE.Material>();
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.geometry && !mesh.geometry.userData?.keep && !seenGeo.has(mesh.geometry)) {
      seenGeo.add(mesh.geometry);
      mesh.geometry.dispose();
    }
    const mat = mesh.material as THREE.Material | THREE.Material[] | undefined;
    if (Array.isArray(mat)) {
      for (const item of mat) {
        if (!item.userData?.keep && !seenMat.has(item)) {
          seenMat.add(item);
          item.dispose();
        }
      }
    } else if (mat && !mat.userData?.keep && !seenMat.has(mat)) {
      seenMat.add(mat);
      mat.dispose();
    }
  });
}

function frameAndRender(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.PerspectiveCamera,
  targetRoot: THREE.Object3D,
  width: number,
  height: number,
  fillRatio: number,
): string {
  renderer.setSize(width, height, false);
  camera.aspect = width / height;
  camera.updateProjectionMatrix();

  targetRoot.updateMatrixWorld(true);

  // Collect exact world-space vertices to compute zero-clip tight framing
  const worldVerts: THREE.Vector3[] = [];
  const box = new THREE.Box3();
  const tmp = new THREE.Vector3();

  targetRoot.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    const pos = mesh.geometry?.attributes?.position;
    if (!pos) return;
    // Skip very subtle outer glow halos when computing tight hero framing if mesh is huge
    for (let i = 0; i < pos.count; i++) {
      tmp.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
      box.expandByPoint(tmp);
      worldVerts.push(tmp.clone());
    }
  });

  const center = new THREE.Vector3();
  box.getCenter(center);

  const tanHalfV = Math.tan(THREE.MathUtils.degToRad(CAMERA_FOV / 2));
  const tanHalfH = tanHalfV * camera.aspect;

  let dist = 2.0;
  for (const v of worldVerts) {
    const dx = Math.abs(v.x - center.x);
    const dy = Math.abs(v.y - center.y);
    const dz = v.z - center.z;
    const reqX = dz + dx / (fillRatio * tanHalfH);
    const reqY = dz + dy / (fillRatio * tanHalfV);
    if (reqX > dist) dist = reqX;
    if (reqY > dist) dist = reqY;
  }

  camera.position.set(center.x, center.y, center.z + dist);
  camera.lookAt(center);
  camera.updateMatrixWorld(true);

  // Sub-pixel visual recenter pass in projected NDC so asymmetric 3/4 angles sit dead-center
  let minNdcX = Infinity;
  let maxNdcX = -Infinity;
  let minNdcY = Infinity;
  let maxNdcY = -Infinity;
  for (const v of worldVerts) {
    tmp.copy(v).project(camera);
    if (tmp.x < minNdcX) minNdcX = tmp.x;
    if (tmp.x > maxNdcX) maxNdcX = tmp.x;
    if (tmp.y < minNdcY) minNdcY = tmp.y;
    if (tmp.y > maxNdcY) maxNdcY = tmp.y;
  }

  const shiftX = ((minNdcX + maxNdcX) * 0.5) * dist * tanHalfH;
  const shiftY = ((minNdcY + maxNdcY) * 0.5) * dist * tanHalfV;
  camera.position.set(center.x + shiftX, center.y + shiftY, center.z + dist);
  camera.lookAt(center.x + shiftX, center.y + shiftY, center.z);
  camera.updateMatrixWorld(true);

  renderer.render(scene, camera);
  return renderer.domElement.toDataURL('image/png');
}

function makeEmptyLibrary(): WeaponAssetLibrary {
  const out = {} as WeaponAssetLibrary;
  for (const id of ALL_IDS) out[id] = '';
  return out;
}

// =========================================================
// PUBLIC API (BAKED ONCE AT STARTUP, ZERO WEBGL LEAKS)
// =========================================================

export function bakeWeapon3dAssets(): WeaponAssetLibrary {
  if (cachedLibrary) return cachedLibrary;

  const library = makeEmptyLibrary();
  let renderer: THREE.WebGLRenderer | null = null;
  let studioEnvTex: THREE.Texture | null = null;
  let sharedMats: MaterialPalette | null = null;

  try {
    renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      preserveDrawingBuffer: true,
      powerPreference: 'low-power',
    });
    renderer.setPixelRatio(1);
    renderer.setSize(SUPER_WIDTH, SUPER_HEIGHT, false);
    renderer.setClearColor(0x000000, 0);
    renderer.shadowMap.enabled = false;
    renderer.toneMapping = THREE.NeutralToneMapping;
    renderer.toneMappingExposure = 1.18;
    renderer.outputColorSpace = THREE.SRGBColorSpace;

    const scene = new THREE.Scene();
    studioEnvTex = makeProceduralEnvMap(renderer, 'meadow');
    scene.environment = studioEnvTex;
    scene.environmentIntensity = 1.38;

    const camera = new THREE.PerspectiveCamera(CAMERA_FOV, SUPER_WIDTH / SUPER_HEIGHT, 0.05, 50);

    // Crisp 3-point PBR studio lighting + weapon-tinted accent rim
    scene.add(new THREE.HemisphereLight(0xfffaf0, 0x334770, 0.92));

    const key = new THREE.DirectionalLight(0xfff3d8, 2.35);
    key.position.set(3.6, 5.0, 5.4);
    scene.add(key);

    const coolFill = new THREE.DirectionalLight(0x96d7ff, 1.02);
    coolFill.position.set(-4.6, 2.4, 3.8);
    scene.add(coolFill);

    const warmRim = new THREE.DirectionalLight(0xffe180, 1.78);
    warmRim.position.set(-3.8, 4.6, -4.6);
    scene.add(warmRim);

    const accentRim = new THREE.DirectionalLight(0x38bdf8, 1.25);
    accentRim.position.set(4.2, -1.6, -3.4);
    scene.add(accentRim);

    const catchLight = new THREE.DirectionalLight(0xffffff, 0.44);
    catchLight.position.set(0.6, 2.2, 6.2);
    scene.add(catchLight);

    const pivot = new THREE.Group();
    scene.add(pivot);

    sharedMats = createMaterials();

    // 1. Bake all 7 lethal Q Super-Attack weapons (320x260)
    for (const id of SUPER_IDS) {
      const built = buildWeaponById(id, sharedMats);
      const holder = new THREE.Group();
      holder.rotation.set(built.pose[0], built.pose[1], built.pose[2]);
      holder.add(built.group);
      pivot.add(holder);
      accentRim.color.setHex(built.rimColor);

      library[id] = frameAndRender(renderer, scene, camera, holder, SUPER_WIDTH, SUPER_HEIGHT, 0.8);

      pivot.remove(holder);
      disposeObject(holder);
    }

    // 2. Bake all 7 field Pickups (144x144 for circular HUD medallion)
    for (const id of PICKUP_IDS) {
      const built = buildWeaponById(id, sharedMats);
      const holder = new THREE.Group();
      holder.rotation.set(built.pose[0], built.pose[1], built.pose[2]);
      holder.add(built.group);
      pivot.add(holder);
      accentRim.color.setHex(built.rimColor);

      library[id] = frameAndRender(renderer, scene, camera, holder, PICKUP_SIZE, PICKUP_SIZE, 0.78);

      pivot.remove(holder);
      disposeObject(holder);
    }
  } catch (err) {
    console.warn('[WeaponAssetBaker] WebGL unavailable, 3D weapon icons disabled.', err);
  } finally {
    if (sharedMats) {
      const matList: THREE.Material[] = [
        sharedMats.chrome,
        sharedMats.titanium,
        sharedMats.darkSteel,
        sharedMats.obsidian,
        sharedMats.gold,
        sharedMats.brass,
        sharedMats.grip,
        sharedMats.cobalt,
        sharedMats.electricCyan,
        sharedMats.crimson,
        sharedMats.yellowGloss,
        sharedMats.olive,
        sharedMats.mahogany,
        sharedMats.frostSteel,
        sharedMats.ivory,
      ];
      for (const mat of matList) mat.dispose();
    }
    if (studioEnvTex) {
      studioEnvTex.dispose();
      studioEnvTex = null;
    }
    if (renderer) {
      renderer.dispose();
      renderer.forceContextLoss();
      renderer = null;
    }
  }

  cachedLibrary = library;
  return cachedLibrary;
}

export function getWeapon3dAsset(id: WeaponAssetId): string {
  return bakeWeapon3dAssets()[id] ?? '';
}
