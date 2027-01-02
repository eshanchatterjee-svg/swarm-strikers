export type Team = 0 | 1;
export type HeroId = 'blaze' | 'bouldo' | 'zappy' | 'finley';
export type BiomeId = 'meadow' | 'peak' | 'canyon';
export type HatId = 'default' | 'crown' | 'cone' | 'duck';
export type ChaosId = 'none' | 'extra_bumpers' | 'ice_floor';
export type CardRarity = 'common' | 'rare' | 'epic' | 'legendary';
export type KoCause = 'beam' | 'ice' | 'blast' | 'launch' | 'slash';

// 2 Shooting Weapons + 2 Melee Weapons + Turbo Sprint + 2 Chaos Gadgets (hovering & glowing on field, NO crates!)
export type PickupType =
  | 'zap_blaster'
  | 'rocket_launcher'
  | 'bonk_hammer'
  | 'power_glove'
  | 'turbo_sprint'
  | 'magnet_ball'
  | 'banana_trap';

// Telegraphed Lethal Super-Attacks equipped into the Q slot (Round 1 starts with hyper_beam; Draft swaps/equips new hero weapons!)
export type SuperAttackId =
  | 'hyper_beam'
  | 'twin_blasters'
  | 'boomerang_disc'
  | 'freeze_cannon'
  | 'meteor_volley'
  | 'gravity_hammer'
  | 'spring_uppercut';

export type MatchPhase =
  | 'lobby'
  | 'countdown'
  | 'playing'
  | 'goal_pause'
  | 'round_over'
  | 'draft'
  | 'match_over';

export interface TuningConfig {
  // Movement & Sprint Power-Up
  playerSpeed: number;
  playerAccel: number;
  sprintSpeedMult: number;
  sprintPowerupSeconds: number;
  // Ball & Shooting
  kickSpeed: number;
  chargedKickMult: number;
  passSpeed: number;
  ballFriction: number;
  wallRestitution: number;
  bankSpeedBoost: number;
  // Tackle & Melee
  punchRange: number;
  dashSpeed: number;
  dashCooldown: number;
  tackleMeterRegen: number;
  punchCost: number;
  slideCost: number;
  stumbleSeconds: number;
  basePoiseDamage: number;
  brawlCooldown: number;
  // Specials, Beams, Destructibles & KOs
  specialWindupSeconds: number;
  specialBeamWidth: number;
  specialBeamRange: number;
  specialChargeRate: number;
  barrelBlastRadius: number;
  barrelFuseSeconds: number;
  pickupSpawnSeconds: number;
  koRespawnSeconds: number;
  // Match Rules & Dev Sandbox
  roundDurationSeconds: number;
  goalsToWinRound: number;
  roundsToWinMatch: number;
  freezeBots: boolean;
  sandboxInfiniteMeter: boolean;
}

export interface HeroDef {
  id: HeroId;
  name: string;
  role: string;
  color: string;
  accent: string;
  radius: number;
  speedMult: number;
  weight: number;
  kickMult: number;
  koMult: number;
  maxPoise: number;
  brawlName: string;
  brawlDesc: string;
  specialName: string;
  specialDesc: string;
}

export interface DraftCardDef {
  id: SuperAttackId;
  name: string;
  rarity: CardRarity;
  icon: string;
  art: string;
  desc: string;
  statLabel: string;
}

export interface PlayerInput {
  moveX: number;
  moveZ: number;
  aimAngle: number;
  weaponAimAngle?: number; // Mouse / right-stick precise weapon aim angle
  aimTargetX?: number;     // Mouse world X on turf (e.g. Meteor Volley target)
  aimTargetZ?: number;     // Mouse world Z on turf
  mouseFirePressed?: boolean; // Left-click fires weapon directly when holding an aimable weapon!
  kickPressed: boolean;   // Shoot / Charge Kick (J / LMB when unarmed)
  kickHeld: boolean;
  passPressed: boolean;   // Smart Pass / Intercept Step (K / RMB)
  sprintHeld: boolean;    // Sprint with Stamina (Shift)
  dashPressed: boolean;   // Context Tackle: Close = Punch, Far = Slide Tackle (Space)
  brawlPressed: boolean;  // Use Active Hovering Pickup OR Hero Skill (E)
  specialPressed: boolean;// Telegraphed Special Beam / Shot (Q or Max-Charge at 100%)
}

export interface BallState {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  r: number;
  bank: number;
  holderId: string | null;
  pickupLockTimer: number;
  magnetTeam: number;
  special: HeroId | null;
  specialOwnerId: string | null;
  specialBouncesLeft: number;
  lastTouchTeam: number;
  lastTouchId: string | null;
  ghostTimer: number;
  curveTargetAngle: number;
}

export interface PickupOrbState {
  id: string;
  x: number;
  z: number;
  y: number;
  type: PickupType;
  age: number;
}

export interface TrapState {
  id: string;
  x: number;
  z: number;
  team: Team;
  ownerId: string;
  ttl: number;
}

export interface ProjectileState {
  id: string;
  kind: 'zap_bolt' | 'rocket' | 'plasma_super' | 'boomerang' | 'cryo_blast';
  x: number;
  y: number;
  z: number;
  vx: number;
  vz: number;
  team: Team;
  ownerId: string;
  ttl: number;
  maxTtl?: number;
  lethal?: boolean;     // True for Drafted Super-Attack projectiles (can KO!)
  returning?: boolean;  // Used by Boomerang Energy Disc on return sweep!
}

export interface MeteorState {
  id: string;
  x: number;
  z: number;
  y: number;
  radius: number;
  team: Team;
  ownerId: string;
  timer: number;
  maxTimer: number;
}

export interface BeamState {
  id: string;
  x: number;
  z: number;
  angle: number;
  length: number;
  width: number;
  team: Team;
  color: string;
  ttl: number;
  maxTtl: number;
}

export interface DestructibleState {
  id: string;
  x: number;
  z: number;
  hp: number;
  maxHp: number;
  fuseTimer: number;     // >0: pulsing danger blast ring warning before lethal explosion!
  maxFuse: number;
  blastRadius: number;
  respawnTimer: number;  // >0: destroyed & waiting to respawn
  lastAttackerId: string | null;
}

export interface DecoyBallState {
  id: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vz: number;
  r: number;
  team: Team;
  ttl: number;
}

export interface BumperState {
  id: string;
  x: number;
  z: number;
  r: number;
  pulse: number;
  active: boolean;
  temporary: boolean;
  ttl: number;
}

export interface PlayerState {
  id: string;
  name: string;
  team: Team;
  hero: HeroId;
  hat: HatId;
  isBot: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  aim: number;
  poise: number;
  maxPoise: number;
  poiseRegenDelay: number;
  stamina: number;        // 0..100 for Sprint
  tackleMeter: number;    // 0..100 for Close Punch / Slide Tackle!
  isSprinting: boolean;
  slideTimer: number;
  punchAnim: number;      // >0 during Close-Range Punch animation!
  gloveAnim: number;      // >0 during Mega Power Glove uppercut!
  stumbleTimer: number;
  specialMeter: number;   // 0..100
  equippedSuper: SuperAttackId; // Drafted Lethal Super-Attack fired on Q!
  specialWindupTimer: number;   // >0 while telegraphing lethal Super-Attack!
  specialWindupMax: number;
  specialAim: number;
  specialTargetX: number;       // Ground target X for Meteor Volley telegraph circle
  specialTargetZ: number;       // Ground target Z for Meteor Volley telegraph circle
  burstShotsLeft: number;       // Remaining shots in Twin Plasma Blasters 3-burst
  burstTimer: number;
  frozenTimer: number;          // >0 when encased in Cartoon Ice Cube before Shatter KO!
  heldPickup: PickupType | null;
  pickupAmmo: number;     // Shooting weapons carry 2 shots before depleting!
  magnetTimer: number;
  hammerSwingAnim: number;
  passTargetId: string | null;
  koTimer: number;
  koCause: KoCause | null;
  koAge: number;
  tumbleSpin: number;
  dashCd: number;
  brawlCd: number;
  brawlCharges: number;
  maxBrawlCharges: number;
  chargeTime: number;
  shieldTimer: number;
  invulnTimer: number;
  speedBoostTimer: number;
  kickAnim: number;
  hitFlash: number;
  cards: string[];
}

export type SimEventType =
  | 'kick'
  | 'pass'
  | 'slide'
  | 'punch'
  | 'pickup'
  | 'hammer'
  | 'glove'
  | 'laser'
  | 'rocket'
  | 'boomerang'
  | 'freeze'
  | 'meteor'
  | 'telegraph'
  | 'beam'
  | 'barrel_crack'
  | 'barrel_boom'
  | 'magnet'
  | 'slip'
  | 'bank'
  | 'bumper'
  | 'shove'
  | 'brawl'
  | 'special'
  | 'parry'
  | 'ko'
  | 'goal'
  | 'team_wipe'
  | 'round_win'
  | 'ping';

export interface SimEvent {
  id: number;
  type: SimEventType;
  x: number;
  z: number;
  text?: string;
  color?: string;
  intensity?: number;
  angle?: number;
  koCause?: KoCause;
  team?: Team;
  hero?: HeroId;
}

export interface SimSnapshot {
  tick: number;
  phase: MatchPhase;
  phaseTimer: number;
  round: number;
  roundClock: number;
  overtime: boolean;
  teamSize: number;
  biome: BiomeId;
  chaos: ChaosId;
  roundWins: [number, number];
  goals: [number, number];
  lastRoundWinner: number;
  lastWinReason: string;
  ball: BallState;
  decoys: DecoyBallState[];
  bumpers: BumperState[];
  pickups: PickupOrbState[];
  traps: TrapState[];
  projectiles: ProjectileState[];
  beams: BeamState[];
  meteors: MeteorState[];
  destructibles: DestructibleState[];
  players: PlayerState[];
  draftOptions: Record<string, string[]>;
  draftPicked: Record<string, string>;
  events: SimEvent[];
}
