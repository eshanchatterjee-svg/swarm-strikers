import type { BiomeId, DraftCardDef, HeroDef, HeroId, SuperAttackId, TuningConfig } from './types.js';

export const TICK_RATE = 60;
export const DT = 1 / TICK_RATE;

export const ARENA = {
  halfW: 34.0,       // Spacious 68-unit playable pitch width (inspired by Sunday-League broadcast scale!)
  halfZ: 19.5,       // Spacious 39-unit playable pitch depth for open passing, runs & bank-shots
  cornerR: 3.6,      // Snappy curved corner rebound rails
  goalHalfZ: 4.5,    // Realistic 9-unit goal mouth (2v2 / 3v3)
  goalDepth: 3.0,
  turboStripZ: 14.5,
  turboStripHalfW: 10.0,
} as const;

export function getGoalHalfZ(teamSize: number): number {
  return teamSize >= 4 ? 6.5 : ARENA.goalHalfZ;
}

export function getGoalHeight(teamSize: number): number {
  return teamSize >= 4 ? 4.35 : 3.6;
}

export const DEFAULT_TUNING: TuningConfig = {
  // Movement & Sprint Power-Up
  playerSpeed: 10.4,
  playerAccel: 36,
  sprintSpeedMult: 1.44,
  sprintPowerupSeconds: 5.5,
  // Ball & Shooting
  kickSpeed: 24.5,
  chargedKickMult: 1.55,
  passSpeed: 22.5,
  ballFriction: 0.978,
  wallRestitution: 1.02,
  bankSpeedBoost: 0.14,
  // Tackle & Melee
  punchRange: 2.9,       // Closer than 2.9u -> snappy Punch; farther -> Slide Tackle!
  dashSpeed: 20.5,
  dashCooldown: 0.65,    // Minimal anti-spam lock; real resource is Tackle Meter!
  tackleMeterRegen: 26,
  punchCost: 35,
  slideCost: 52,
  stumbleSeconds: 1.15,
  basePoiseDamage: 28,
  brawlCooldown: 7.4,
  // Specials, Beams, Destructibles & KOs
  specialWindupSeconds: 0.78, // Clear telegraph reaction window so opps can dodge!
  specialBeamWidth: 1.65,     // Narrow high-skill beam width
  specialBeamRange: 38.0,
  specialChargeRate: 3.2,
  barrelBlastRadius: 6.2,
  barrelFuseSeconds: 0.65,
  pickupSpawnSeconds: 8.5,
  koRespawnSeconds: 7.5,
  // Match Rules & Dev Sandbox
  roundDurationSeconds: 90,
  goalsToWinRound: 2,
  roundsToWinMatch: 3,
  freezeBots: false,
  sandboxInfiniteMeter: false,
};

export const HEROES: Record<HeroId, HeroDef> = {
  blaze: {
    id: 'blaze',
    name: 'NEVA',
    role: 'Aviator Striker',
    color: '#ff6b2b',
    accent: '#ffe14a',
    radius: 0.82,
    speedMult: 1.0,
    weight: 1.0,
    kickMult: 1.0,
    koMult: 1.0,
    maxPoise: 100,
    brawlName: 'Field Pickup Slot',
    brawlDesc: 'No character perk — collect glowing weapons & boost power-ups on the field, then activate with E or Left-Click.',
    specialName: 'Phoenix Dive',
    specialDesc: 'Blazing fiery phoenix ball that curves hard mid-flight!',
  },
  bouldo: {
    id: 'bouldo',
    name: 'BRAM',
    role: 'Dino Mascot',
    color: '#e85d04',
    accent: '#ffd166',
    radius: 0.82,
    speedMult: 1.0,
    weight: 1.0,
    kickMult: 1.0,
    koMult: 1.0,
    maxPoise: 100,
    brawlName: 'Field Pickup Slot',
    brawlDesc: 'No character perk — collect glowing weapons & boost power-ups on the field, then activate with E or Left-Click.',
    specialName: 'Mega Boulder',
    specialDesc: 'Lava-cracked giant boulder that flattens defenders!',
  },
  zappy: {
    id: 'zappy',
    name: 'RUEDA',
    role: 'Frog Playmaker',
    color: '#facc15',
    accent: '#7dffb0',
    radius: 0.82,
    speedMult: 1.0,
    weight: 1.0,
    kickMult: 1.0,
    koMult: 1.0,
    maxPoise: 100,
    brawlName: 'Field Pickup Slot',
    brawlDesc: 'No character perk — collect glowing weapons & boost power-ups on the field, then activate with E or Left-Click.',
    specialName: 'Banana Bender',
    specialDesc: 'Curving banana shot that splits into 3 balls off walls!',
  },
  finley: {
    id: 'finley',
    name: 'KAZ',
    role: 'Hard-Hat Striker',
    color: '#38bdf8',
    accent: '#99f6e4',
    radius: 0.82,
    speedMult: 1.0,
    weight: 1.0,
    kickMult: 1.0,
    koMult: 1.0,
    maxPoise: 100,
    brawlName: 'Field Pickup Slot',
    brawlDesc: 'No character perk — collect glowing weapons & boost power-ups on the field, then activate with E or Left-Click.',
    specialName: 'Flying Fish',
    specialDesc: 'Giant leaping fish wave that shoves both ball and rivals!',
  },
};

export const HERO_LIST: HeroId[] = ['blaze', 'bouldo', 'zappy', 'finley'];

export const SUPER_ATTACK_META: Record<SuperAttackId, { name: string; icon: string; color: string }> = {
  hyper_beam: { name: 'Hyper-Beam', icon: '⚡', color: '#38bdf8' },
  twin_blasters: { name: 'Twin Blasters', icon: '🔫', color: '#22d3ee' },
  boomerang_disc: { name: 'Boomerang Disc', icon: '🪃', color: '#e879f9' },
  freeze_cannon: { name: 'Freeze Cannon', icon: '❄️', color: '#7dd3fc' },
  meteor_volley: { name: 'Meteor Volley', icon: '☄️', color: '#fb923c' },
  gravity_hammer: { name: 'Gravity Hammer', icon: '🔨', color: '#a855f7' },
  spring_uppercut: { name: 'Spring Uppercut', icon: '🥊', color: '#ef4444' },
};

// Between-Round Draft Cards = Real Equippable Lethal Hero Weapons & Signature Super-Attacks (fired on Q!)
export const DRAFT_CARDS: DraftCardDef[] = [
  {
    id: 'twin_blasters',
    name: 'Twin Plasma Blasters',
    rarity: 'rare',
    icon: '🔫',
    art: '',
    desc: 'Telegraphs dual cyan sightlines, then fires a lethal 3-shot piercing plasma barrage.',
    statLabel: 'Q WEAPON · 3-BURST KO',
  },
  {
    id: 'boomerang_disc',
    name: 'Boomerang Energy Disc',
    rarity: 'epic',
    icon: '🪃',
    art: '',
    desc: 'Throws a razor energy disc that curves out and sweeps back—KOs on either pass!',
    statLabel: 'Q WEAPON · OUT & BACK KO',
  },
  {
    id: 'freeze_cannon',
    name: 'Cryo Freeze Cannon',
    rarity: 'rare',
    icon: '❄️',
    art: '',
    desc: 'Telegraphs a frost lane, then blasts a cryo bolt that freezes rivals in an ice cube before Shatter KO!',
    statLabel: 'Q WEAPON · ICE SHATTER KO',
  },
  {
    id: 'meteor_volley',
    name: 'Meteor Volley',
    rarity: 'legendary',
    icon: '☄️',
    art: '',
    desc: 'Paints a danger target circle on the turf before dropping a flaming volcanic meteor for an AOE KO!',
    statLabel: 'Q ATTACK · SKY METEOR KO',
  },
  {
    id: 'gravity_hammer',
    name: 'Gravity Hammer',
    rarity: 'epic',
    icon: '🔨',
    art: '',
    desc: 'Hoists a colossal purple mallet and slams a wide gravity shockwave cone that KOs & blasts the ball.',
    statLabel: 'Q WEAPON · SLAM CONE KO',
  },
  {
    id: 'spring_uppercut',
    name: 'Spring Uppercut Glove',
    rarity: 'rare',
    icon: '🥊',
    art: '',
    desc: 'Telegraphs a punch runway, then rockets forward with a giant spring fist for a Knockout Punch!',
    statLabel: 'Q WEAPON · ROCKET PUNCH KO',
  },
];

export interface BiomePalette {
  id: BiomeId;
  name: string;
  skyTop: number;
  skyFog: number;
  sunColor: number;
  ambientSky: number;
  ambientGround: number;
  islandCliff: number;
  islandRim: number;
  wallTop: number;
  wallSide: number;
  turfA: number;
  turfB: number;
  bumperBase: number;
  bumperCap: number;
  treeLeafA: number;
  treeLeafB: number;
}

// 3 Stadium Atmospheres inspired by Swarm Strikers + crisp sunlit Clash Royale / Super Battle Golf polish
export const BIOMES: Record<BiomeId, BiomePalette> = {
  meadow: {
    id: 'meadow',
    name: 'Sunlit Stadium',
    skyTop: 0x5eb8ff,
    skyFog: 0x9ad4ff,
    sunColor: 0xfff6dc,
    ambientSky: 0x9edbff,
    ambientGround: 0x2d6a36,
    islandCliff: 0x28344a,
    islandRim: 0x3b4a66,
    wallTop: 0xf8fafc,
    wallSide: 0x38bdf8,
    turfA: 0x2eb85c,
    turfB: 0x26a350,
    bumperBase: 0xff5a36,
    bumperCap: 0xffe14a,
    treeLeafA: 0x2563eb,
    treeLeafB: 0xff6b57,
  },
  peak: {
    id: 'peak',
    name: 'Ice Arena',
    skyTop: 0x6eaef0,
    skyFog: 0xcbe8ff,
    sunColor: 0xf4f9ff,
    ambientSky: 0xc7e6ff,
    ambientGround: 0x4b7094,
    islandCliff: 0x1e2c42,
    islandRim: 0x364d6e,
    wallTop: 0xe2f1ff,
    wallSide: 0x0ea5e9,
    turfA: 0xb5e2f7,
    turfB: 0xa2d6f0,
    bumperBase: 0x0284c7,
    bumperCap: 0xfef08a,
    treeLeafA: 0x38bdf8,
    treeLeafB: 0xf472b6,
  },
  canyon: {
    id: 'canyon',
    name: 'Sunset Beach',
    skyTop: 0xff9a5a,
    skyFog: 0xffcfa0,
    sunColor: 0xffe6b3,
    ambientSky: 0xffd09b,
    ambientGround: 0x8a5b32,
    islandCliff: 0x3b2a26,
    islandRim: 0x5c4239,
    wallTop: 0xfff1db,
    wallSide: 0xf97316,
    turfA: 0xe6be73,
    turfB: 0xd9af62,
    bumperBase: 0x0d9488,
    bumperCap: 0xffe14a,
    treeLeafA: 0xf59e0b,
    treeLeafB: 0x06b6d4,
  },
};
