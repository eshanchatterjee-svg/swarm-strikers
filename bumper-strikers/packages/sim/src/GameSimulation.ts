import {
  ARENA,
  DEFAULT_TUNING,
  DRAFT_CARDS,
  DT,
  HEROES,
  HERO_LIST,
  SUPER_ATTACK_META,
  getGoalHalfZ,
  type BallState,
  type BeamState,
  type BiomeId,
  type BumperState,
  type ChaosId,
  type DecoyBallState,
  type DestructibleState,
  type HatId,
  type HeroId,
  type KoCause,
  type MatchPhase,
  type MeteorState,
  type PickupOrbState,
  type PickupType,
  type PlayerInput,
  type PlayerState,
  type ProjectileState,
  type SimEvent,
  type SimEventType,
  type SimSnapshot,
  type SuperAttackId,
  type Team,
  type TrapState,
  type TuningConfig,
} from '@bumper/shared';

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function hypot2(x: number, z: number): number {
  return Math.sqrt(x * x + z * z);
}

function angleDiff(target: number, current: number): number {
  let d = target - current;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

// Point-to-segment distance for narrow high-skill Energy Beam hit detection!
function distToRaySegment(
  px: number,
  pz: number,
  ox: number,
  oz: number,
  dirX: number,
  dirZ: number,
  length: number,
): { dist: number; along: number } {
  const vx = px - ox;
  const vz = pz - oz;
  const along = clamp(vx * dirX + vz * dirZ, 0, length);
  const cx = ox + dirX * along;
  const cz = oz + dirZ * along;
  return { dist: hypot2(px - cx, pz - cz), along };
}

const DEFAULT_INPUT: PlayerInput = {
  moveX: 0,
  moveZ: 0,
  aimAngle: 0,
  kickPressed: false,
  kickHeld: false,
  passPressed: false,
  sprintHeld: false,
  dashPressed: false,
  brawlPressed: false,
  specialPressed: false,
};

const PICKUP_POOL: PickupType[] = [
  'zap_blaster',
  'rocket_launcher',
  'bonk_hammer',
  'power_glove',
  'turbo_sprint',
  'magnet_ball',
  'banana_trap',
];

const PICKUP_META: Record<PickupType, { label: string; color: string; ammo: number }> = {
  zap_blaster: { label: 'ZAP BLASTER!', color: '#22d3ee', ammo: 2 },
  rocket_launcher: { label: 'BOOM BAZOOKA!', color: '#fb7185', ammo: 2 },
  bonk_hammer: { label: 'BONK HAMMER!', color: '#f97316', ammo: 1 },
  power_glove: { label: 'MEGA GLOVE!', color: '#ef4444', ammo: 2 },
  turbo_sprint: { label: 'TURBO SPRINT!', color: '#38bdf8', ammo: 1 },
  magnet_ball: { label: 'MAGNET BALL!', color: '#38bdf8', ammo: 1 },
  banana_trap: { label: 'BANANA TRAP!', color: '#fde047', ammo: 1 },
};

export interface SeatConfig {
  id: string;
  name: string;
  team: Team;
  hero: HeroId;
  hat?: HatId;
  isBot: boolean;
}

export class GameSimulation {
  public tuning: TuningConfig = { ...DEFAULT_TUNING };
  public tick = 0;
  public phase: MatchPhase = 'countdown';
  public phaseTimer = 2.0;
  public round = 1;
  public roundClock = DEFAULT_TUNING.roundDurationSeconds;
  public overtime = false;
  public teamSize = 3;
  public biome: BiomeId = 'meadow';
  public chaos: ChaosId = 'none';
  public roundWins: [number, number] = [0, 0];
  public goals: [number, number] = [0, 0];
  public lastRoundWinner = -1;
  public lastWinReason = '';

  public ball: BallState;
  public decoys: DecoyBallState[] = [];
  public bumpers: BumperState[] = [];
  public pickups: PickupOrbState[] = [];
  public traps: TrapState[] = [];
  public projectiles: ProjectileState[] = [];
  public beams: BeamState[] = [];
  public meteors: MeteorState[] = [];
  public destructibles: DestructibleState[] = [];
  public players: PlayerState[] = [];
  public draftOptions: Record<string, string[]> = {};
  public draftPicked: Record<string, string> = {};

  private inputs = new Map<string, PlayerInput>();
  private playerBallTouchCd = new Map<string, number>();
  private eventSeq = 1;
  private demoKoSeq = 0;
  private decoySeq = 1;
  private pickupSeq = 1;
  private trapSeq = 1;
  private projSeq = 1;
  private beamSeq = 1;
  private meteorSeq = 1;
  private pickupSpawnTimer = 3.0;
  private pendingEvents: SimEvent[] = [];

  constructor(teamSize = 3, biome: BiomeId = 'meadow') {
    this.teamSize = clamp(teamSize, 1, 4);
    this.biome = biome;
    this.ball = this.createFreshBall();
    this.resetDestructibles();
  }

  public initMatch(seats: SeatConfig[], teamSize = 3, biome: BiomeId = 'meadow'): void {
    this.teamSize = clamp(teamSize, 1, 4);
    this.biome = biome;
    this.tick = 0;
    this.round = 1;
    this.roundWins = [0, 0];
    this.goals = [0, 0];
    this.chaos = 'none';
    this.lastRoundWinner = -1;
    this.lastWinReason = '';
    this.draftOptions = {};
    this.draftPicked = {};
    this.players = [];
    this.inputs.clear();
    this.playerBallTouchCd.clear();

    const teamCounts: [number, number] = [0, 0];
    for (const s of seats) {
      if (teamCounts[s.team] >= this.teamSize) continue;
      this.players.push(this.createPlayer(s, teamCounts[s.team]));
      teamCounts[s.team]++;
    }

    const botNames = ['Mateo', 'Carmen', 'Igor', 'Sanne', 'Tomasz', 'Mo', 'Noor', 'Pedro'];
    let botIdx = 0;
    for (const team of [0, 1] as Team[]) {
      while (teamCounts[team] < this.teamSize) {
        const hero = HERO_LIST[(teamCounts[team] + team) % HERO_LIST.length];
        const hats: HatId[] = ['default', 'crown', 'cone', 'duck'];
        const hat = hats[(botIdx + team) % hats.length];
        this.players.push(
          this.createPlayer(
            {
              id: `bot_${team}_${teamCounts[team]}`,
              name: botNames[botIdx++ % botNames.length],
              team,
              hero,
              hat,
              isBot: true,
            },
            teamCounts[team],
          ),
        );
        teamCounts[team]++;
      }
    }

    this.startRound(1);
  }

  public setInput(playerId: string, input: PlayerInput): void {
    const prev = this.inputs.get(playerId);
    this.inputs.set(playerId, {
      ...input,
      kickPressed: input.kickPressed || (prev?.kickPressed ?? false),
      passPressed: input.passPressed || (prev?.passPressed ?? false),
      dashPressed: input.dashPressed || (prev?.dashPressed ?? false),
      brawlPressed: input.brawlPressed || (prev?.brawlPressed ?? false),
      specialPressed: input.specialPressed || (prev?.specialPressed ?? false),
      mouseFirePressed: input.mouseFirePressed || (prev?.mouseFirePressed ?? false),
    });
  }

  public pickDraftCard(playerId: string, cardId: string): boolean {
    if (this.phase !== 'draft') return false;
    const opts = this.draftOptions[playerId];
    if (!opts || !opts.includes(cardId)) return false;
    if (this.draftPicked[playerId]) return false;
    this.draftPicked[playerId] = cardId;
    const p = this.players.find((pl) => pl.id === playerId);
    if (p) this.applyCard(p, cardId);
    return true;
  }

  public triggerPing(playerId: string, text: string): void {
    const p = this.players.find((pl) => pl.id === playerId);
    if (!p) return;
    this.emit('ping', p.x, p.z, text, '#ffffff', 0.4);
  }

  // Dev Panel instant test hooks — cycles through all 5 weapon-specific KO styles!
  public triggerDemoRagdollKO(): void {
    const target = this.players.find((p) => p.team === 1 && p.koTimer <= 0) ?? this.players.find((p) => p.koTimer <= 0);
    if (target) {
      const cycle: { cause: KoCause; label: string }[] = [
        { cause: 'launch', label: 'SKY-HIGH KO!!' },
        { cause: 'ice', label: 'SHATTER KO!!' },
        { cause: 'blast', label: 'METEOR KO!!' },
        { cause: 'beam', label: 'ZAP BEAM KO!!' },
        { cause: 'slash', label: 'SLICED!! KO!' },
      ];
      const pick = cycle[this.demoKoSeq++ % cycle.length];
      this.knockOutPlayer(target, 16, -9, null, pick.label, pick.cause);
    }
  }

  public devSpawnPickup(type?: PickupType, nearX?: number, nearZ?: number): void {
    const chosen = type ?? PICKUP_POOL[Math.floor(Math.random() * PICKUP_POOL.length)];
    const px = nearX !== undefined ? clamp(nearX, -22, 22) : (Math.random() - 0.5) * 30;
    const pz = nearZ !== undefined ? clamp(nearZ, -14, 14) : (Math.random() > 0.5 ? 1 : -1) * (4 + Math.random() * 10);
    this.pickups.push({
      id: `pk_${this.pickupSeq++}`,
      x: px,
      z: pz,
      y: 0,
      type: chosen,
      age: 0,
    });
    this.emit('ping', px, pz, 'ITEM!', PICKUP_META[chosen].color, 0.25);
  }

  public devGivePlayerPickup(playerId: string | null, type?: PickupType): void {
    const p = this.players.find((pl) => pl.id === playerId) ?? this.players[0];
    if (!p) return;
    const chosen = type ?? PICKUP_POOL[Math.floor(Math.random() * PICKUP_POOL.length)];
    const meta = PICKUP_META[chosen];
    p.heldPickup = chosen;
    p.pickupAmmo = meta.ammo;
    this.emit('pickup', p.x, p.z, meta.label, meta.color, 0.5);
  }

  public devFillSpecial(playerId: string | null): void {
    const p = this.players.find((pl) => pl.id === playerId) ?? this.players[0];
    if (!p) return;
    p.specialMeter = 100;
    this.emit('ping', p.x, p.z, 'SPECIAL READY!', '#ffe45e', 0.45);
  }

  public devRespawnBarrels(): void {
    this.resetDestructibles();
  }

  public devEquipSuper(playerId: string | null, superId: SuperAttackId): void {
    const p = this.players.find((pl) => pl.id === playerId) ?? this.players[0];
    if (!p) return;
    p.equippedSuper = superId;
    p.specialMeter = 100;
    const meta = SUPER_ATTACK_META[superId];
    this.emit('pickup', p.x, p.z, `${meta.name.toUpperCase()} READY!`, meta.color, 0.55);
  }

  public devOpenDraft(): void {
    this.beginDraftPhase();
  }

  public devSwapHero(playerId: string | null, hero: HeroId): void {
    const p = this.players.find((pl) => pl.id === playerId) ?? this.players[0];
    if (!p) return;
    p.hero = hero;
    p.maxPoise = HEROES[hero].maxPoise;
    p.poise = p.maxPoise;
    this.emit('ping', p.x, p.z, `HERO: ${HEROES[hero].name}!`, '#ffe45e', 0.4);
  }

  public devSummonBall(playerId: string | null): void {
    const p = this.players.find((pl) => pl.id === playerId) ?? this.players[0];
    if (!p) return;
    this.ball.holderId = null;
    this.ball.x = clamp(p.x + Math.cos(p.aim) * 2.4, -ARENA.halfW + 1, ARENA.halfW - 1);
    this.ball.z = clamp(p.z + Math.sin(p.aim) * 2.4, -ARENA.halfZ + 1, ARENA.halfZ - 1);
    this.ball.y = 1.6;
    this.ball.vx = 0;
    this.ball.vy = 0;
    this.ball.vz = 0;
    this.ball.special = null;
    this.ball.bank = 0;
  }

  public devSpawnAllPickups(): void {
    this.pickups = [];
    const startX = -15;
    const stepX = 5.0;
    PICKUP_POOL.forEach((type, i) => {
      this.pickups.push({
        id: `pk_${this.pickupSeq++}`,
        x: startX + i * stepX,
        z: -8.5,
        y: 0,
        type,
        age: i * 0.4,
      });
    });
    this.emit('ping', 0, -8.5, 'ALL 7 ITEMS SPAWNED!', '#ffe45e', 0.4);
  }

  public devLineUpDummies(playerId: string | null): void {
    const me = this.players.find((pl) => pl.id === playerId) ?? this.players[0];
    if (me) {
      me.x = -8;
      me.z = 2;
      me.vx = 0;
      me.vz = 0;
      me.aim = 0;
      me.koTimer = 0;
      me.stumbleTimer = 0;
      me.frozenTimer = 0;
      me.poise = me.maxPoise;
      me.specialMeter = 100;
      me.tackleMeter = 100;
    }

    // Place friendly bots out of the way on bottom-left; line up enemy bots cleanly as test dummies!
    let fIdx = 0;
    let eIdx = 0;
    const enemySpots: [number, number][] = [
      [-4.2, 2.0],   // Close range (Punch / Kick test!)
      [2.5, 2.0],    // Mid range (Slide / Weapons / Beam / Freeze / Boomerang!)
      [8.5, -2.5],   // Far right target dummy
      [7.0, 6.5],
    ];
    for (const p of this.players) {
      if (me && p.id === me.id) continue;
      p.vx = 0;
      p.vy = 0;
      p.vz = 0;
      p.y = 0;
      p.koTimer = 0;
      p.stumbleTimer = 0;
      p.frozenTimer = 0;
      p.poise = p.maxPoise;
      if (me && p.team === me.team) {
        p.x = -20;
        p.z = -5 + fIdx++ * 8;
        p.aim = 0;
      } else {
        const sp = enemySpots[eIdx++ % enemySpots.length];
        p.x = sp[0];
        p.z = sp[1];
        p.aim = Math.PI;
      }
    }
    this.resetDestructibles();
    this.devSummonBall(playerId);
    this.devSpawnAllPickups();
  }

  public devEnterSandbox(playerId: string | null): void {
    this.tuning.freezeBots = true;
    this.tuning.sandboxInfiniteMeter = true;
    this.phase = 'playing';
    this.phaseTimer = 0;
    this.devLineUpDummies(playerId);
    this.emit('ping', 0, 0, 'DEV SANDBOX — BOTS FROZEN!', '#38bdf8', 0.5);
  }

  private resetDestructibles(): void {
    // Barrels removed for clean open-turf football brawler play!
    this.destructibles = [];
  }

  private createPlayer(seat: SeatConfig, slotIndex: number): PlayerState {
    const def = HEROES[seat.hero];
    const spawn = this.getSpawnPos(seat.team, slotIndex);
    return {
      id: seat.id,
      name: seat.name,
      team: seat.team,
      hero: seat.hero,
      hat: seat.hat ?? 'default',
      isBot: seat.isBot,
      x: spawn.x,
      y: 0,
      z: spawn.z,
      vx: 0,
      vy: 0,
      vz: 0,
      aim: seat.team === 0 ? 0 : Math.PI,
      poise: def.maxPoise,
      maxPoise: def.maxPoise,
      poiseRegenDelay: 0,
      stamina: 100,
      tackleMeter: 100,
      isSprinting: false,
      slideTimer: 0,
      punchAnim: 0,
      gloveAnim: 0,
      stumbleTimer: 0,
      specialMeter: 40,
      equippedSuper: 'hyper_beam',
      specialWindupTimer: 0,
      specialWindupMax: this.tuning.specialWindupSeconds,
      specialAim: seat.team === 0 ? 0 : Math.PI,
      specialTargetX: 0,
      specialTargetZ: 0,
      burstShotsLeft: 0,
      burstTimer: 0,
      frozenTimer: 0,
      heldPickup: null,
      pickupAmmo: 0,
      magnetTimer: 0,
      hammerSwingAnim: 0,
      passTargetId: null,
      koTimer: 0,
      koCause: null,
      koAge: 0,
      tumbleSpin: 0,
      dashCd: 0,
      brawlCd: 0,
      brawlCharges: 0,
      maxBrawlCharges: 0,
      chargeTime: 0,
      shieldTimer: 0,
      invulnTimer: 0,
      speedBoostTimer: 0,
      kickAnim: 0,
      hitFlash: 0,
      cards: [],
    };
  }

  private getSpawnPos(team: Team, slot: number): { x: number; z: number } {
    const dir = team === 0 ? -1 : 1;
    if (this.teamSize === 1) return { x: dir * 12.0, z: 0 };
    if (this.teamSize === 2) {
      return slot === 0 ? { x: dir * 11.5, z: -6.0 } : { x: dir * 23.5, z: 4.5 };
    }
    if (this.teamSize === 3) {
      const pts = [
        { x: dir * 10.5, z: -7.5 },
        { x: dir * 12.5, z: 7.5 },
        { x: dir * 27.5, z: 0 },
      ];
      return pts[slot % 3];
    }
    const pts4 = [
      { x: dir * 10.0, z: -8.5 },
      { x: dir * 10.0, z: 8.5 },
      { x: dir * 19.5, z: -4.2 },
      { x: dir * 28.5, z: 2.2 },
    ];
    return pts4[slot % 4];
  }

  private createFreshBall(): BallState {
    return {
      x: 0,
      y: 2.2,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      r: 0.62,
      bank: 0,
      holderId: null,
      pickupLockTimer: 0,
      magnetTeam: -1,
      special: null,
      specialOwnerId: null,
      specialBouncesLeft: 0,
      lastTouchTeam: -1,
      lastTouchId: null,
      ghostTimer: 0,
      curveTargetAngle: 0,
    };
  }

  private startRound(roundNum: number): void {
    this.round = roundNum;
    this.goals = [0, 0];
    this.overtime = false;
    this.roundClock = this.tuning.roundDurationSeconds;
    this.chaos = 'none';
    this.resetKickoffPositions();
    this.phase = 'countdown';
    this.phaseTimer = 1.8;
  }

  private resetKickoffPositions(): void {
    this.ball = this.createFreshBall();
    this.playerBallTouchCd.clear();
    this.decoys = [];
    this.bumpers = [];
    this.pickups = [];
    this.traps = [];
    this.projectiles = [];
    this.beams = [];
    this.meteors = [];
    this.resetDestructibles();
    this.pickupSpawnTimer = 2.5;

    // Seed 2 initial hovering glowing items on neutral wings right away so the pitch immediately feels alive!
    this.pickups.push(
      { id: `pk_${this.pickupSeq++}`, x: 0, z: -12.5, y: 0, type: 'zap_blaster', age: 0 },
      { id: `pk_${this.pickupSeq++}`, x: 0, z: 12.5, y: 0, type: 'bonk_hammer', age: 1.5 },
    );

    const slotMap: [number, number] = [0, 0];
    for (const p of this.players) {
      const slot = slotMap[p.team]++;
      const sp = this.getSpawnPos(p.team, slot);
      p.x = sp.x;
      p.y = 0;
      p.z = sp.z;
      p.vx = 0;
      p.vy = 0;
      p.vz = 0;
      p.aim = p.team === 0 ? 0 : Math.PI;
      p.poise = p.maxPoise;
      p.poiseRegenDelay = 0;
      p.stamina = 100;
      p.tackleMeter = 100;
      p.isSprinting = false;
      p.slideTimer = 0;
      p.punchAnim = 0;
      p.gloveAnim = 0;
      p.stumbleTimer = 0;
      p.specialWindupTimer = 0;
      p.burstShotsLeft = 0;
      p.burstTimer = 0;
      p.frozenTimer = 0;
      p.magnetTimer = 0;
      p.hammerSwingAnim = 0;
      p.passTargetId = null;
      p.koTimer = 0;
      p.koCause = null;
      p.koAge = 0;
      p.tumbleSpin = 0;
      p.dashCd = 0;
      p.brawlCd = 0;
      p.brawlCharges = 0;
      p.maxBrawlCharges = 0;
      p.chargeTime = 0;
      p.shieldTimer = 0;
      p.invulnTimer = 0.6;
      p.speedBoostTimer = 0;
      p.kickAnim = 0;
      p.hitFlash = 0;
    }
  }

  private applyCard(p: PlayerState, cardId: string): void {
    // Between-round Draft equips a real Lethal Hero Super-Attack into the Q slot!
    const valid = DRAFT_CARDS.find((c) => c.id === cardId);
    if (valid) {
      p.equippedSuper = valid.id;
      if (!p.cards.includes(cardId)) p.cards.push(cardId);
    }
  }

  private emit(
    type: SimEventType,
    x: number,
    z: number,
    text?: string,
    color?: string,
    intensity = 0.6,
    extra?: { angle?: number; koCause?: KoCause; team?: Team; hero?: HeroId },
  ): void {
    this.pendingEvents.push({ id: this.eventSeq++, type, x, z, text, color, intensity, ...extra });
  }

  public step(dt = DT): void {
    this.tick++;

    if (this.phase === 'countdown') {
      this.stepBallGravityOnly(dt);
      this.phaseTimer -= dt;
      if (this.phaseTimer <= 0) {
        this.phase = 'playing';
        this.emit('ping', 0, 0, 'KICK OFF!', '#ffe45e', 0.45);
      }
      return;
    }

    if (this.phase === 'goal_pause') {
      this.stepBallPhysics(dt, false);
      this.phaseTimer -= dt;
      if (this.phaseTimer <= 0) {
        this.resetKickoffPositions();
        this.phase = 'countdown';
        this.phaseTimer = 1.4;
      }
      return;
    }

    if (this.phase === 'round_over') {
      this.phaseTimer -= dt;
      if (this.phaseTimer <= 0) {
        if (
          this.roundWins[0] >= this.tuning.roundsToWinMatch ||
          this.roundWins[1] >= this.tuning.roundsToWinMatch
        ) {
          this.phase = 'match_over';
          this.phaseTimer = 999;
        } else {
          this.beginDraftPhase();
        }
      }
      return;
    }

    if (this.phase === 'draft') {
      this.phaseTimer -= dt;
      if (this.phaseTimer < 10.6) {
        for (const p of this.players) {
          if (p.isBot && !this.draftPicked[p.id]) {
            const opts = this.draftOptions[p.id];
            if (opts && opts.length > 0) {
              this.pickDraftCard(p.id, opts[Math.floor(Math.random() * opts.length)]);
            }
          }
        }
      }
      const allPicked = this.players.every((p) => Boolean(this.draftPicked[p.id]));
      if (allPicked || this.phaseTimer <= 0) {
        for (const p of this.players) {
          if (!this.draftPicked[p.id]) {
            const opts = this.draftOptions[p.id];
            if (opts && opts.length > 0) this.pickDraftCard(p.id, opts[0]);
          }
        }
        this.startRound(this.round + 1);
      }
      return;
    }

    if (this.phase !== 'playing') return;

    // Active round timer (paused during Dev Sandbox mode!)
    if (!this.overtime && !this.tuning.sandboxInfiniteMeter) {
      this.roundClock -= dt;
      if (this.roundClock <= 0) {
        this.roundClock = 0;
        if (this.goals[0] !== this.goals[1]) {
          const winner: Team = this.goals[0] > this.goals[1] ? 0 : 1;
          this.finishRound(winner, 'TIME UP — SCORE WIN!');
          return;
        } else {
          this.overtime = true;
          this.emit('round_win', 0, 0, 'OVERTIME — NEXT GOAL OR KO!', '#facc15', 1.0);
        }
      }
    }

    // Tick down per-player ball touch cooldowns
    for (const [pid, cd] of this.playerBallTouchCd) {
      const next = cd - dt;
      if (next <= 0) this.playerBallTouchCd.delete(pid);
      else this.playerBallTouchCd.set(pid, next);
    }

    // Step Hovering Pickups, Traps, Weapon Projectiles, Energy Beams, Meteors & Destructible Barrels!
    this.stepPickupsAndTraps(dt);
    this.stepProjectiles(dt);
    this.stepBeams(dt);
    this.stepMeteors(dt);
    this.stepDestructibles(dt);

    // Compute AI inputs
    for (const p of this.players) {
      if (p.isBot) {
        this.inputs.set(p.id, this.computeBotInput(p));
      }
    }

    // Update players
    for (const p of this.players) {
      const inp = this.inputs.get(p.id) ?? DEFAULT_INPUT;
      this.stepPlayer(p, inp, dt);
      if (this.inputs.has(p.id)) {
        const cur = this.inputs.get(p.id)!;
        cur.kickPressed = false;
        cur.passPressed = false;
        cur.dashPressed = false;
        cur.brawlPressed = false;
        cur.specialPressed = false;
        cur.mouseFirePressed = false;
      }
    }

    // Update Smart Pass target highlight
    for (const p of this.players) {
      const nearBall = hypot2(this.ball.x - p.x, this.ball.z - p.z) < 4.5;
      p.passTargetId = nearBall && p.koTimer <= 0 && p.stumbleTimer <= 0 ? this.findBestPassTarget(p)?.id ?? null : null;
    }

    // Player-vs-Player collisions & Slide Tackles!
    this.resolvePlayerCollisions();

    // Ball & decoy physics + Skill-Based Free-Ball Dribbling + Magnet Power-Up + Goals
    this.stepBallPhysics(dt, true);
    this.stepDecoys(dt);

    // Check Team-Wipe Dual Win Condition (disabled in Dev Sandbox so dummies keep respawning for testing!)
    if (!this.tuning.sandboxInfiniteMeter) {
      for (const team of [0, 1] as Team[]) {
        const teamPlayers = this.players.filter((p) => p.team === team);
        if (teamPlayers.length > 0 && teamPlayers.every((p) => p.koTimer > 0)) {
          const winner: Team = team === 0 ? 1 : 0;
          this.emit('team_wipe', 0, 0, 'TEAM WIPE!!', '#ff644e', 1.2);
          this.finishRound(winner, 'TEAM WIPE KNOCKOUT!');
          return;
        }
      }
    }
  }

  private stepPickupsAndTraps(dt: number): void {
    // Up to 3 hovering glowing power-up items on the spacious pitch!
    if (this.pickups.length < 3) {
      this.pickupSpawnTimer -= dt;
      if (this.pickupSpawnTimer <= 0) {
        this.pickupSpawnTimer = this.tuning.pickupSpawnSeconds;
        this.devSpawnPickup();
      }
    }

    for (let i = this.pickups.length - 1; i >= 0; i--) {
      const pk = this.pickups[i];
      pk.age += dt;
      if (pk.y > 0) pk.y = Math.max(0, pk.y - 16 * dt);

      if (pk.y < 1.2) {
        for (const p of this.players) {
          if (p.koTimer > 0 || p.stumbleTimer > 0) continue;
          if (hypot2(p.x - pk.x, p.z - pk.z) < HEROES[p.hero].radius + 1.25) {
            const meta = PICKUP_META[pk.type];
            p.heldPickup = pk.type;
            p.pickupAmmo = meta.ammo;
            this.emit('pickup', pk.x, pk.z, meta.label, meta.color, 0.5);
            this.pickups.splice(i, 1);
            break;
          }
        }
      }
    }

    // Active Banana Peel Traps (Trips rival — does NOT KO!)
    for (let i = this.traps.length - 1; i >= 0; i--) {
      const tr = this.traps[i];
      tr.ttl -= dt;
      if (tr.ttl <= 0) {
        this.traps.splice(i, 1);
        continue;
      }
      for (const p of this.players) {
        if (p.team === tr.team || p.koTimer > 0 || p.stumbleTimer > 0 || p.invulnTimer > 0) continue;
        if (hypot2(p.x - tr.x, p.z - tr.z) < HEROES[p.hero].radius + 0.95) {
          const sp = hypot2(p.vx, p.vz) || 6;
          const nx = (p.vx / sp) || Math.cos(p.aim);
          const nz = (p.vz / sp) || Math.sin(p.aim);
          this.tripPlayerNonLethal(p, 30, nx * 13, nz * 13, 1.45, 'SLIP!! WHOA!');
          this.emit('slip', tr.x, tr.z, undefined, '#fde047', 0.6);
          this.traps.splice(i, 1);
          break;
        }
      }
    }
  }

  private stepProjectiles(dt: number): void {
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const pr = this.projectiles[i];
      pr.ttl -= dt;

      // Boomerang Energy Disc curves out cleanly, then arcs right back toward thrower!
      if (pr.kind === 'boomerang') {
        const age = (pr.maxTtl ?? 2.1) - pr.ttl;
        const owner = this.players.find((pl) => pl.id === pr.ownerId);
        if (age > 0.72) {
          pr.returning = true;
          if (owner) {
            const dx = owner.x - pr.x;
            const dz = owner.z - pr.z;
            const d = hypot2(dx, dz) || 1;
            pr.vx += ((dx / d) * 32 - pr.vx) * Math.min(1, dt * 6.5);
            pr.vz += ((dz / d) * 32 - pr.vz) * Math.min(1, dt * 6.5);
            if (d < 1.6 && age > 1.05) {
              this.projectiles.splice(i, 1);
              continue;
            }
          }
        } else {
          // Gentle sweeping arc outward
          const sp = hypot2(pr.vx, pr.vz) || 26;
          const a = Math.atan2(pr.vz, pr.vx) + 0.85 * dt;
          pr.vx = Math.cos(a) * sp;
          pr.vz = Math.sin(a) * sp;
        }
      }

      pr.x += pr.vx * dt;
      pr.z += pr.vz * dt;

      const hitBounds = Math.abs(pr.x) > ARENA.halfW || Math.abs(pr.z) > ARENA.halfZ;
      if (pr.kind === 'boomerang' && hitBounds) {
        if (Math.abs(pr.x) > ARENA.halfW) pr.vx = -pr.vx;
        if (Math.abs(pr.z) > ARENA.halfZ) pr.vz = -pr.vz;
        pr.x = clamp(pr.x, -ARENA.halfW + 0.5, ARENA.halfW - 0.5);
        pr.z = clamp(pr.z, -ARENA.halfZ + 0.5, ARENA.halfZ - 0.5);
      }

      let detonated = pr.ttl <= 0 || (pr.kind !== 'boomerang' && hitBounds);
      const isLethal = Boolean(pr.lethal);

      // Hit Destructible Barrels!
      if (!detonated) {
        for (const bar of this.destructibles) {
          if (bar.respawnTimer > 0) continue;
          if (hypot2(pr.x - bar.x, pr.z - bar.z) < 1.85) {
            this.damageBarrel(bar, pr.kind === 'zap_bolt' ? 1 : 2, pr.ownerId);
            if (pr.kind !== 'boomerang') {
              detonated = true;
              break;
            }
          }
        }
      }

      // Hit Ball!
      if (!detonated && hypot2(pr.x - this.ball.x, pr.z - this.ball.z) < this.ball.r + (pr.kind === 'boomerang' ? 1.2 : 0.9)) {
        const sp = hypot2(pr.vx, pr.vz) || 1;
        this.ball.holderId = null;
        this.ball.pickupLockTimer = 0.22;
        this.ball.vx = (pr.vx / sp) * (isLethal ? 32 : pr.kind === 'rocket' ? 30 : 25);
        this.ball.vz = (pr.vz / sp) * (isLethal ? 32 : pr.kind === 'rocket' ? 30 : 25);
        this.ball.vy = 4.0;
        this.ball.lastTouchTeam = pr.team;
        this.ball.lastTouchId = pr.ownerId;
        if (pr.kind !== 'boomerang') detonated = true;
      }

      // Hit Rival Players! (Normal floor weapons stumble; Drafted Super-Attack projectiles KO!)
      if (!detonated) {
        const hitR = pr.kind === 'boomerang' ? 1.35 : pr.kind === 'cryo_blast' ? 1.15 : 0.9;
        for (const p of this.players) {
          if (p.team === pr.team || p.koTimer > 0 || p.invulnTimer > 0) continue;
          if (hypot2(pr.x - p.x, pr.z - p.z) < HEROES[p.hero].radius + hitR) {
            if (p.shieldTimer > 0) {
              pr.vx = -pr.vx;
              pr.vz = -pr.vz;
              pr.team = p.team;
              pr.ownerId = p.id;
              this.emit('parry', p.x, p.z, 'REFLECT!!', '#06b6d4', 0.8);
              break;
            }
            const sp = hypot2(pr.vx, pr.vz) || 1;
            const nx = pr.vx / sp;
            const nz = pr.vz / sp;
            const attacker = this.players.find((pl) => pl.id === pr.ownerId) ?? null;

            if (pr.kind === 'cryo_blast') {
              // CRYO FREEZE CANNON: encases rival in a 3D Cartoon Ice Cube for 1.05s, then SHATTER KO!
              p.frozenTimer = 1.05;
              p.invulnTimer = 0.5;
              p.vx = nx * 5;
              p.vz = nz * 5;
              this.emit('freeze', p.x, p.z, 'FROZEN SOLID!!', '#7dd3fc', 0.9);
              detonated = true;
              break;
            } else if (isLethal) {
              const isBoom = pr.kind === 'boomerang';
              const koLabel = isBoom ? 'SLICED!! KO!' : 'PLASMA KO!!';
              this.knockOutPlayer(p, nx * 23, nz * 23, attacker, koLabel, isBoom ? 'slash' : 'beam');
              if (!isBoom) {
                detonated = true;
                break;
              }
            } else {
              this.tripPlayerNonLethal(
                p,
                pr.kind === 'rocket' ? 42 : 28,
                nx * (pr.kind === 'rocket' ? 18 : 13),
                nz * (pr.kind === 'rocket' ? 18 : 13),
                pr.kind === 'rocket' ? 1.35 : 0.95,
                pr.kind === 'rocket' ? 'KABOOM!' : 'ZAPPED!',
              );
              detonated = true;
              break;
            }
          }
        }
      }

      if (detonated) {
        if (pr.kind === 'rocket') {
          this.emit('rocket', pr.x, pr.z, 'BOOM!', '#fb7185', 0.85);
          for (const bar of this.destructibles) {
            if (bar.respawnTimer <= 0 && hypot2(bar.x - pr.x, bar.z - pr.z) < 4.5) {
              this.damageBarrel(bar, 2, pr.ownerId);
            }
          }
          for (const p of this.players) {
            if (p.team === pr.team || p.koTimer > 0) continue;
            const d = hypot2(p.x - pr.x, p.z - pr.z);
            if (d < 4.2 && d > 0.01) {
              this.tripPlayerNonLethal(p, 32, ((p.x - pr.x) / d) * 16, ((p.z - pr.z) / d) * 16, 1.1, 'BLASTED!');
            }
          }
        } else if (pr.kind === 'cryo_blast') {
          this.emit('freeze', pr.x, pr.z, undefined, '#7dd3fc', 0.5);
        } else {
          this.emit('laser', pr.x, pr.z, undefined, '#22d3ee', 0.35);
        }
        this.projectiles.splice(i, 1);
      }
    }
  }

  private stepMeteors(dt: number): void {
    for (let i = this.meteors.length - 1; i >= 0; i--) {
      const m = this.meteors[i];
      m.timer -= dt;
      const frac = clamp(m.timer / Math.max(0.05, m.maxTimer), 0, 1);
      m.y = frac * 28;
      if (m.timer <= 0) {
        // METEOR SLAM IMPACT — LETHAL AREA KO!!
        this.emit('meteor', m.x, m.z, 'METEOR IMPACT!!', '#fb923c', 1.2);
        const attacker = this.players.find((pl) => pl.id === m.ownerId) ?? null;

        for (const bar of this.destructibles) {
          if (bar.respawnTimer <= 0 && hypot2(bar.x - m.x, bar.z - m.z) <= m.radius + 1.5) {
            this.damageBarrel(bar, 2, m.ownerId);
          }
        }
        for (const p of this.players) {
          if (p.team === m.team || p.koTimer > 0 || p.invulnTimer > 0) continue;
          const d = hypot2(p.x - m.x, p.z - m.z);
          if (d <= m.radius) {
            if (p.shieldTimer > 0) {
              this.emit('parry', p.x, p.z, 'BLOCKED!', '#06b6d4', 0.8);
            } else {
              const ang = Math.atan2(p.z - m.z, p.x - m.x);
              this.knockOutPlayer(p, Math.cos(ang) * 24, Math.sin(ang) * 24, attacker, 'METEOR KO!!', 'blast');
            }
          }
        }
        const bd = hypot2(this.ball.x - m.x, this.ball.z - m.z);
        if (bd <= m.radius + 2.0 && bd > 0.01) {
          this.ball.holderId = null;
          this.ball.pickupLockTimer = 0.25;
          this.ball.vx = ((this.ball.x - m.x) / bd) * 34;
          this.ball.vz = ((this.ball.z - m.z) / bd) * 34;
          this.ball.vy = 8.0;
        }
        this.meteors.splice(i, 1);
      }
    }
  }

  private stepBeams(dt: number): void {
    for (let i = this.beams.length - 1; i >= 0; i--) {
      this.beams[i].ttl -= dt;
      if (this.beams[i].ttl <= 0) this.beams.splice(i, 1);
    }
  }

  private damageBarrel(bar: DestructibleState, dmg: number, attackerId: string | null): void {
    if (bar.respawnTimer > 0 || bar.fuseTimer > 0) return;
    bar.hp -= dmg;
    bar.lastAttackerId = attackerId;
    if (bar.hp <= 0) {
      // Prime brief fuse warning so nearby players see the glowing blast radius & have a split-second to escape!
      bar.fuseTimer = this.tuning.barrelFuseSeconds;
      bar.maxFuse = this.tuning.barrelFuseSeconds;
      bar.blastRadius = this.tuning.barrelBlastRadius;
      this.emit('barrel_crack', bar.x, bar.z, 'WATCH OUT!!', '#ff4d4d', 0.65);
    } else {
      this.emit('barrel_crack', bar.x, bar.z, 'CRACKED!', '#fb923c', 0.4);
    }
  }

  private stepDestructibles(dt: number): void {
    for (const bar of this.destructibles) {
      if (bar.respawnTimer > 0) {
        bar.respawnTimer -= dt;
        if (bar.respawnTimer <= 0) {
          bar.hp = bar.maxHp;
          bar.fuseTimer = 0;
          this.emit('ping', bar.x, bar.z, 'BARREL UP', '#fb923c', 0.2);
        }
        continue;
      }

      if (bar.fuseTimer > 0) {
        bar.fuseTimer -= dt;
        if (bar.fuseTimer <= 0) {
          // LETHAL DESTRUCTIBLE EXPLOSION — CAN KO PLAYERS!!
          bar.respawnTimer = 18;
          bar.hp = 0;
          this.emit('barrel_boom', bar.x, bar.z, 'BARREL BOOM!!', '#ff4d4d', 1.15);

          const attacker = this.players.find((pl) => pl.id === bar.lastAttackerId) ?? null;
          for (const p of this.players) {
            if (p.koTimer > 0 || p.invulnTimer > 0) continue;
            const d = hypot2(p.x - bar.x, p.z - bar.z);
            if (d <= bar.blastRadius) {
              const ang = Math.atan2(p.z - bar.z, p.x - bar.x);
              if (p.shieldTimer > 0) {
                this.emit('parry', p.x, p.z, 'SHIELDED!', '#06b6d4', 0.7);
              } else {
                this.knockOutPlayer(p, Math.cos(ang) * 22, Math.sin(ang) * 22, attacker, 'BOOM!! KO!', 'blast');
              }
            }
          }

          // Blast ball outward if nearby!
          const bd = hypot2(this.ball.x - bar.x, this.ball.z - bar.z);
          if (bd <= bar.blastRadius + 1.5 && bd > 0.01) {
            this.ball.holderId = null;
            this.ball.pickupLockTimer = 0.28;
            this.ball.vx = ((this.ball.x - bar.x) / bd) * 32;
            this.ball.vz = ((this.ball.z - bar.z) / bd) * 32;
            this.ball.vy = 6.5;
          }
        }
      }
    }
  }

  private beginDraftPhase(): void {
    this.phase = 'draft';
    this.phaseTimer = 12;
    this.draftOptions = {};
    this.draftPicked = {};

    for (const p of this.players) {
      const lostLast = this.lastRoundWinner !== -1 && p.team !== this.lastRoundWinner;
      const pool = [...DRAFT_CARDS].sort(() => Math.random() - 0.5);
      const hand: string[] = [];
      if (lostLast) {
        const spicy = pool.find((c) => c.rarity === 'legendary' || c.rarity === 'epic');
        if (spicy) hand.push(spicy.id);
      }
      for (const c of pool) {
        if (hand.length >= 3) break;
        if (!hand.includes(c.id)) hand.push(c.id);
      }
      this.draftOptions[p.id] = hand;
    }
  }

  private finishRound(winner: Team, reason: string): void {
    this.roundWins[winner]++;
    this.lastRoundWinner = winner;
    this.lastWinReason = reason;
    this.phase = 'round_over';
    this.phaseTimer = 2.6;
    this.emit('round_win', 0, 0, `${winner === 0 ? 'BLUE' : 'CORAL'} TAKES ROUND ${this.round}!`, '#ffe45e', 1.1);
  }

  private stepBallGravityOnly(dt: number): void {
    this.ball.vy -= 28 * dt;
    this.ball.y += this.ball.vy * dt;
    if (this.ball.y < this.ball.r) {
      this.ball.y = this.ball.r;
      if (Math.abs(this.ball.vy) > 2) this.ball.vy = -this.ball.vy * 0.55;
      else this.ball.vy = 0;
    }
  }

  private stepPlayer(p: PlayerState, inp: PlayerInput, dt: number): void {
    const def = HEROES[p.hero];
    if (p.hitFlash > 0) p.hitFlash = Math.max(0, p.hitFlash - dt * 4.8);
    if (p.kickAnim > 0) p.kickAnim = Math.max(0, p.kickAnim - dt * 4.5);
    if (p.punchAnim > 0) p.punchAnim = Math.max(0, p.punchAnim - dt * 4.6);
    if (p.gloveAnim > 0) p.gloveAnim = Math.max(0, p.gloveAnim - dt * 3.6);
    if (p.hammerSwingAnim > 0) p.hammerSwingAnim = Math.max(0, p.hammerSwingAnim - dt * 3.2);
    if (p.invulnTimer > 0) p.invulnTimer = Math.max(0, p.invulnTimer - dt);
    if (p.shieldTimer > 0) p.shieldTimer = Math.max(0, p.shieldTimer - dt);
    if (p.speedBoostTimer > 0) p.speedBoostTimer = Math.max(0, p.speedBoostTimer - dt);
    if (p.magnetTimer > 0) p.magnetTimer = Math.max(0, p.magnetTimer - dt);
    if (p.dashCd > 0) p.dashCd = Math.max(0, p.dashCd - dt);

    // Regenerate Tackle / Melee Meter smoothly!
    if (p.slideTimer <= 0 && p.punchAnim <= 0) {
      p.tackleMeter = Math.min(100, p.tackleMeter + this.tuning.tackleMeterRegen * dt);
    }

    p.brawlCd = 0;
    p.brawlCharges = 0;
    p.maxBrawlCharges = 0;

    p.specialMeter = Math.min(100, p.specialMeter + dt * this.tuning.specialChargeRate);

    // Dev Sandbox instant-refill so human testers can fire every ability back-to-back!
    if (this.tuning.sandboxInfiniteMeter && !p.isBot) {
      p.specialMeter = 100;
      p.tackleMeter = 100;
    }

    // KO Sin-Bin ragdoll / weapon-specific exit sequence
    if (p.koTimer > 0) {
      p.isSprinting = false;
      p.slideTimer = 0;
      p.stumbleTimer = 0;
      p.specialWindupTimer = 0;
      p.chargeTime = 0;
      p.koTimer -= dt;
      p.koAge += dt;

      if (p.koCause === 'beam' && p.koAge < 0.26) {
        // Electric Zap-Flicker hit-lock before blasting away!
        p.tumbleSpin = 0;
      } else if (p.koCause === 'launch') {
        // Smash Bros Sky Star-KO rocket arc!
        p.tumbleSpin += dt * 24;
        p.x += p.vx * dt;
        p.z += p.vz * dt;
        p.vy -= 14 * dt;
        p.y = Math.max(0, p.y + p.vy * dt);
        p.vx *= Math.pow(0.75, dt);
        p.vz *= Math.pow(0.75, dt);
      } else {
        p.tumbleSpin += dt * 16;
        p.x += p.vx * dt;
        p.z += p.vz * dt;
        p.vy -= 26 * dt;
        p.y = Math.max(0, p.y + p.vy * dt);
        p.vx *= Math.pow(0.18, dt);
        p.vz *= Math.pow(0.18, dt);
      }

      if (p.koTimer <= 0) {
        if (this.tuning.freezeBots) {
          p.x = 2 + (Math.random() - 0.5) * 10;
          p.z = (Math.random() - 0.5) * 10;
        } else {
          const dir = p.team === 0 ? -1 : 1;
          p.x = dir * (ARENA.halfW - 7.5);
          p.z = (Math.random() - 0.5) * 12;
        }
        p.y = 3.2;
        p.vx = 0;
        p.vy = 0;
        p.vz = 0;
        p.poise = p.maxPoise;
        p.stamina = 100;
        p.tackleMeter = 100;
        p.koCause = null;
        p.koAge = 0;
        p.tumbleSpin = 0;
        p.invulnTimer = 1.6;
        this.emit('ping', p.x, p.z, 'BACK IN!', '#4ade80', 0.4, { team: p.team });
      }
      return;
    }

    // Short Tripped / Guard-Broken Stumble state (Never KOs!)
    if (p.stumbleTimer > 0) {
      p.isSprinting = false;
      p.slideTimer = 0;
      p.specialWindupTimer = 0;
      p.chargeTime = 0;
      p.stumbleTimer = Math.max(0, p.stumbleTimer - dt);
      p.tumbleSpin += dt * 11;
      p.x += p.vx * dt;
      p.z += p.vz * dt;
      p.vy -= 28 * dt;
      p.y = Math.max(0, p.y + p.vy * dt);
      p.vx *= Math.pow(0.12, dt);
      p.vz *= Math.pow(0.12, dt);
      this.constrainEntityToArena(p, def.radius, true);
      if (p.stumbleTimer <= 0) {
        p.tumbleSpin = 0;
        if (p.poise <= 0) p.poise = p.maxPoise * 0.55; // Recover partial poise after guard break!
      }
      return;
    }

    // Frozen in 3D Cartoon Ice Cube -> SHATTER KO after 1.05s!
    if (p.frozenTimer > 0) {
      p.isSprinting = false;
      p.slideTimer = 0;
      p.specialWindupTimer = 0;
      p.frozenTimer -= dt;
      p.x += p.vx * dt;
      p.z += p.vz * dt;
      p.vx *= Math.pow(0.05, dt);
      p.vz *= Math.pow(0.05, dt);
      this.constrainEntityToArena(p, def.radius, true);
      if (p.frozenTimer <= 0) {
        p.frozenTimer = 0;
        this.knockOutPlayer(p, (Math.random() - 0.5) * 14, (Math.random() - 0.5) * 14, null, 'SHATTER KO!!', 'ice');
      }
      return;
    }

    // Twin Plasma Blasters 3-shot burst follow-up shots!
    if (p.burstShotsLeft > 0) {
      p.burstTimer -= dt;
      if (p.burstTimer <= 0) {
        p.burstShotsLeft--;
        p.burstTimer = 0.13;
        const spread = (p.burstShotsLeft === 1 ? -0.04 : 0.04);
        const ang = p.specialAim + spread;
        this.projectiles.push({
          id: `pr_${this.projSeq++}`,
          kind: 'plasma_super',
          x: p.x + Math.cos(ang) * 1.4,
          y: 1.25,
          z: p.z + Math.sin(ang) * 1.4,
          vx: Math.cos(ang) * 42,
          vz: Math.sin(ang) * 42,
          team: p.team,
          ownerId: p.id,
          ttl: 0.95,
          lethal: true,
        });
        this.emit('laser', p.x, p.z, undefined, '#22d3ee', 0.4);
      }
    }

    // TELEGRAPHED LETHAL SUPER-ATTACK WIND-UP (Mouse-steerable with heavy turn cap so opps can still dodge!)
    if (p.specialWindupTimer > 0) {
      p.specialWindupTimer -= dt;
      p.isSprinting = false;
      p.chargeTime = 0;
      const hasMouseAim = inp.weaponAimAngle !== undefined && !Number.isNaN(inp.weaponAimAngle);
      if (hasMouseAim) {
        p.specialAim += clamp(angleDiff(inp.weaponAimAngle!, p.specialAim), -0.88 * dt, 0.88 * dt);
        if (p.equippedSuper === 'meteor_volley' && inp.aimTargetX !== undefined && inp.aimTargetZ !== undefined) {
          const tx = clamp(inp.aimTargetX, -ARENA.halfW + 3, ARENA.halfW - 3);
          const tz = clamp(inp.aimTargetZ, -ARENA.halfZ + 3, ARENA.halfZ - 3);
          const dx = tx - p.specialTargetX;
          const dz = tz - p.specialTargetZ;
          const d = hypot2(dx, dz);
          const maxStep = 10.5 * dt;
          if (d > maxStep && d > 0.001) {
            p.specialTargetX += (dx / d) * maxStep;
            p.specialTargetZ += (dz / d) * maxStep;
          } else {
            p.specialTargetX = tx;
            p.specialTargetZ = tz;
          }
        }
      } else {
        const mLenW = hypot2(inp.moveX, inp.moveZ);
        if (mLenW > 0.2) {
          const wantA = Math.atan2(inp.moveZ, inp.moveX);
          p.specialAim += clamp(angleDiff(wantA, p.specialAim), -0.62 * dt, 0.62 * dt);
          if (p.equippedSuper === 'meteor_volley') {
            p.specialTargetX = clamp(p.specialTargetX + inp.moveX * 7.5 * dt, -ARENA.halfW + 3, ARENA.halfW - 3);
            p.specialTargetZ = clamp(p.specialTargetZ + inp.moveZ * 7.5 * dt, -ARENA.halfZ + 3, ARENA.halfZ - 3);
          }
        }
      }
      p.aim = p.specialAim;
      p.vx *= Math.pow(0.08, dt);
      p.vz *= Math.pow(0.08, dt);
      p.x += p.vx * dt;
      p.z += p.vz * dt;
      this.constrainEntityToArena(p, def.radius, true);

      if (p.specialWindupTimer <= 0) {
        p.specialWindupTimer = 0;
        this.fireTelegraphedSpecialAttack(p);
      }
      return;
    }

    // Poise regen
    if (p.poiseRegenDelay > 0) {
      p.poiseRegenDelay -= dt;
    } else if (p.poise < p.maxPoise) {
      p.poise = Math.min(p.maxPoise, p.poise + dt * 14);
    }

    // Active Slide Tackle glide
    if (p.slideTimer > 0) {
      p.slideTimer = Math.max(0, p.slideTimer - dt);
      p.isSprinting = false;
      p.chargeTime = 0;
      p.x += p.vx * dt;
      p.z += p.vz * dt;
      p.vx *= Math.pow(0.28, dt);
      p.vz *= Math.pow(0.28, dt);
      this.constrainEntityToArena(p, def.radius, true);
      return;
    }

    // Movement-Direction Aim + Acceleration
    let mx = inp.moveX;
    let mz = inp.moveZ;
    const mLen = hypot2(mx, mz);
    if (mLen > 1) {
      mx /= mLen;
      mz /= mLen;
    }

    const holdingAimWeapon =
      p.heldPickup === 'zap_blaster' ||
      p.heldPickup === 'rocket_launcher' ||
      p.heldPickup === 'bonk_hammer' ||
      p.heldPickup === 'power_glove';
    const hasMouseWeaponAim = inp.weaponAimAngle !== undefined && !Number.isNaN(inp.weaponAimAngle);

    if (holdingAimWeapon && hasMouseWeaponAim) {
      // Mouse weapon aim active ONLY while holding a weapon in hand!
      p.aim += angleDiff(inp.weaponAimAngle!, p.aim) * Math.min(1, dt * 24);
    } else if (mLen > 0.15) {
      const desiredAim = Math.atan2(mz, mx);
      p.aim += angleDiff(desiredAim, p.aim) * Math.min(1, dt * 18);
    } else if (!Number.isNaN(inp.aimAngle)) {
      p.aim = inp.aimAngle;
    }

    // Sprint is a power-up ONLY (active while speedBoostTimer > 0!)
    p.isSprinting = p.speedBoostTimer > 0;
    p.stamina = p.speedBoostTimer > 0 ? clamp((p.speedBoostTimer / Math.max(0.5, this.tuning.sprintPowerupSeconds)) * 100, 0, 100) : 0;

    let maxSpd = this.tuning.playerSpeed * def.speedMult;
    if (p.speedBoostTimer > 0) maxSpd *= this.tuning.sprintSpeedMult;
    if (p.chargeTime > 0) maxSpd *= 0.68;

    p.vx += (mx * maxSpd - p.vx) * Math.min(1, this.tuning.playerAccel * dt * 0.38);
    p.vz += (mz * maxSpd - p.vz) * Math.min(1, this.tuning.playerAccel * dt * 0.38);

    if (p.y > 0 || p.vy > 0) {
      p.vy -= 28 * dt;
      p.y += p.vy * dt;
      if (p.y < 0) {
        p.y = 0;
        p.vy = 0;
      }
    }

    // CONTEXT-SENSITIVE TACKLE (Space / X):
    // Close rival/barrel (< punchRange) = SNAPPY PUNCH! Farther = SLIDE TACKLE!
    if (inp.dashPressed && p.dashCd <= 0) {
      this.executeContextTackle(p, mx, mz, mLen);
      if (p.slideTimer > 0) return;
    }

    // Left-click fires/swings held weapon directly toward mouse cursor!
    if (inp.mouseFirePressed && holdingAimWeapon) {
      this.activateHeldPickup(p, inp);
    }

    // Activate Held Field Power-Up / Weapon (E / Y) — no innate character perks
    if (inp.brawlPressed && p.heldPickup) {
      this.activateHeldPickup(p, inp);
    }

    // Smart Pass (K / RMB / B)
    if (inp.passPressed) {
      this.executeSmartPass(p);
    }

    // Charge Shoot / Volley (J / LMB / A)
    if (inp.kickHeld) {
      p.chargeTime = Math.min(0.75, p.chargeTime + dt);
    } else if (p.chargeTime > 0 || inp.kickPressed) {
      if (p.specialMeter >= 100 && p.chargeTime >= 0.55) {
        this.beginTelegraphedSpecial(p, inp);
      } else {
        this.executeStrike(p, p.chargeTime);
      }
      p.chargeTime = 0;
    }

    // Direct Telegraphed Special Beam / Shot (Q / RB)
    if (inp.specialPressed && p.specialMeter >= 100) {
      this.beginTelegraphedSpecial(p, inp);
    }

    // Integrate position & collide cleanly around Destructible Barrels
    p.x += p.vx * dt;
    p.z += p.vz * dt;
    for (const bar of this.destructibles) {
      if (bar.respawnTimer > 0) continue;
      const dx = p.x - bar.x;
      const dz = p.z - bar.z;
      const d = hypot2(dx, dz);
      const minD = def.radius + 1.05;
      if (d < minD && d > 0.001) {
        p.x = bar.x + (dx / d) * minD;
        p.z = bar.z + (dz / d) * minD;
      }
    }

    this.constrainEntityToArena(p, def.radius, true);
  }

  private executeContextTackle(p: PlayerState, mx: number, mz: number, mLen: number): void {
    // Check if an enemy OR destructible barrel is within Close Punch range!
    let closeTarget: PlayerState | null = null;
    let bestDist = this.tuning.punchRange;
    for (const other of this.players) {
      if (other.team === p.team || other.koTimer > 0) continue;
      const d = hypot2(other.x - p.x, other.z - p.z);
      if (d <= bestDist) {
        bestDist = d;
        closeTarget = other;
      }
    }
    const closeBarrel = !closeTarget
      ? this.destructibles.find((b) => b.respawnTimer <= 0 && hypot2(b.x - p.x, b.z - p.z) <= this.tuning.punchRange)
      : undefined;

    if (closeTarget || closeBarrel) {
      // CLOSE RANGE -> SNAPPY PUNCH!
      if (p.tackleMeter < this.tuning.punchCost) {
        this.emit('ping', p.x, p.z, 'NO METER!', '#94a3b8', 0.15);
        return;
      }
      p.tackleMeter -= this.tuning.punchCost;
      p.dashCd = this.tuning.dashCooldown;
      p.punchAnim = 1.0;

      const tx = closeTarget ? closeTarget.x : closeBarrel!.x;
      const tz = closeTarget ? closeTarget.z : closeBarrel!.z;
      const ang = Math.atan2(tz - p.z, tx - p.x);
      p.aim = ang;
      p.vx = Math.cos(ang) * 11;
      p.vz = Math.sin(ang) * 11;

      if (closeTarget) {
        if (closeTarget.shieldTimer > 0) {
          this.emit('parry', closeTarget.x, closeTarget.z, 'PARRIED!', '#06b6d4', 0.7);
          this.tripPlayerNonLethal(p, 26, -Math.cos(ang) * 14, -Math.sin(ang) * 14, 0.9, 'BLOCKED!');
        } else {
          const dmg = this.tuning.basePoiseDamage * HEROES[p.hero].koMult;
          this.tripPlayerNonLethal(
            closeTarget,
            dmg,
            Math.cos(ang) * 14,
            Math.sin(ang) * 14,
            this.tuning.stumbleSeconds * 0.85,
            'POW!!',
          );
          p.specialMeter = Math.min(100, p.specialMeter + 12);
          this.emit('punch', closeTarget.x, closeTarget.z, undefined, '#fbbf24', 0.55, { angle: ang });
        }
      } else if (closeBarrel) {
        this.damageBarrel(closeBarrel, 1, p.id);
        this.emit('punch', closeBarrel.x, closeBarrel.z, 'WHAM!', '#fbbf24', 0.5, { angle: ang });
      }
      return;
    }

    // A BIT FAR / OPEN TURF -> SLIDE TACKLE!
    if (p.tackleMeter < this.tuning.slideCost) {
      this.emit('ping', p.x, p.z, 'LOW TACKLE!', '#94a3b8', 0.15);
      return;
    }
    p.tackleMeter -= this.tuning.slideCost;
    const slideAng = mLen > 0.15 ? Math.atan2(mz, mx) : p.aim;
    p.aim = slideAng;
    p.slideTimer = 0.42;
    p.vx = Math.cos(slideAng) * this.tuning.dashSpeed;
    p.vz = Math.sin(slideAng) * this.tuning.dashSpeed;
    p.dashCd = this.tuning.dashCooldown;
    this.emit('slide', p.x, p.z, undefined, '#4ade80', 0.3, { angle: slideAng });
  }

  private beginTelegraphedSpecial(p: PlayerState, inp?: PlayerInput): void {
    p.specialMeter = 0;
    const baseW = this.tuning.specialWindupSeconds;
    const windupMap: Record<SuperAttackId, number> = {
      hyper_beam: baseW,
      twin_blasters: baseW * 0.82,
      boomerang_disc: baseW * 0.82,
      freeze_cannon: baseW * 0.92,
      meteor_volley: baseW * 1.05,
      gravity_hammer: baseW * 0.92,
      spring_uppercut: baseW * 0.82,
    };
    const w = windupMap[p.equippedSuper] ?? baseW;
    p.specialWindupMax = w;
    p.specialWindupTimer = w;

    const castAim =
      inp?.weaponAimAngle !== undefined && !Number.isNaN(inp.weaponAimAngle)
        ? inp.weaponAimAngle
        : p.aim;
    p.specialAim = castAim;
    p.aim = castAim;

    if (p.equippedSuper === 'meteor_volley' && inp?.aimTargetX !== undefined && inp?.aimTargetZ !== undefined) {
      // Place Meteor Volley bullseye right at mouse cursor (clamped to arena & 26u cast range!)
      const dx = inp.aimTargetX - p.x;
      const dz = inp.aimTargetZ - p.z;
      const d = hypot2(dx, dz);
      const maxRange = 26;
      const rx = d > maxRange ? p.x + (dx / d) * maxRange : inp.aimTargetX;
      const rz = d > maxRange ? p.z + (dz / d) * maxRange : inp.aimTargetZ;
      p.specialTargetX = clamp(rx, -ARENA.halfW + 3, ARENA.halfW - 3);
      p.specialTargetZ = clamp(rz, -ARENA.halfZ + 3, ARENA.halfZ - 3);
    } else {
      p.specialTargetX = clamp(p.x + Math.cos(castAim) * 15, -ARENA.halfW + 3, ARENA.halfW - 3);
      p.specialTargetZ = clamp(p.z + Math.sin(castAim) * 15, -ARENA.halfZ + 3, ARENA.halfZ - 3);
    }
    const meta = SUPER_ATTACK_META[p.equippedSuper];
    this.emit('telegraph', p.x, p.z, `⚡ ${meta.name.toUpperCase()}!`, meta.color, 0.75);
  }

  private fireTelegraphedSpecialAttack(p: PlayerState): void {
    const ang = p.specialAim;
    const dirX = Math.cos(ang);
    const dirZ = Math.sin(ang);
    const kind = p.equippedSuper;

    // 1. TWIN PLASMA BLASTERS (3-Burst Lethal Piercing Plasma Rifle!)
    if (kind === 'twin_blasters') {
      p.burstShotsLeft = 2;
      p.burstTimer = 0.13;
      this.projectiles.push({
        id: `pr_${this.projSeq++}`,
        kind: 'plasma_super',
        x: p.x + dirX * 1.4,
        y: 1.25,
        z: p.z + dirZ * 1.4,
        vx: dirX * 42,
        vz: dirZ * 42,
        team: p.team,
        ownerId: p.id,
        ttl: 0.95,
        lethal: true,
      });
      this.emit('laser', p.x, p.z, 'PLASMA BURST!!', '#22d3ee', 0.8);
      return;
    }

    // 2. BOOMERANG ENERGY DISC (Sweeps out & returns — KOs on either pass!)
    if (kind === 'boomerang_disc') {
      p.kickAnim = 1;
      this.projectiles.push({
        id: `pr_${this.projSeq++}`,
        kind: 'boomerang',
        x: p.x + dirX * 1.6,
        y: 1.2,
        z: p.z + dirZ * 1.6,
        vx: dirX * 29,
        vz: dirZ * 29,
        team: p.team,
        ownerId: p.id,
        ttl: 2.15,
        maxTtl: 2.15,
        lethal: true,
        returning: false,
      });
      this.emit('boomerang', p.x, p.z, 'BOOMERANG DISC!!', '#e879f9', 0.85, { angle: ang });
      return;
    }

    // 3. CRYO FREEZE CANNON (Encases rival in Cartoon Ice Cube -> Shatter KO!)
    if (kind === 'freeze_cannon') {
      p.kickAnim = 1;
      this.projectiles.push({
        id: `pr_${this.projSeq++}`,
        kind: 'cryo_blast',
        x: p.x + dirX * 1.5,
        y: 1.2,
        z: p.z + dirZ * 1.5,
        vx: dirX * 35,
        vz: dirZ * 35,
        team: p.team,
        ownerId: p.id,
        ttl: 1.15,
        lethal: true,
      });
      this.emit('freeze', p.x, p.z, 'CRYO CANNON!!', '#7dd3fc', 0.85);
      return;
    }

    // 4. METEOR VOLLEY (Blazing volcanic meteor slams into telegraphed circle -> AOE KO!)
    if (kind === 'meteor_volley') {
      p.kickAnim = 1;
      this.meteors.push({
        id: `met_${this.meteorSeq++}`,
        x: p.specialTargetX,
        z: p.specialTargetZ,
        y: 28,
        radius: 5.4,
        team: p.team,
        ownerId: p.id,
        timer: 0.48,
        maxTimer: 0.48,
      });
      this.emit('meteor', p.specialTargetX, p.specialTargetZ, 'INCOMING METEOR!!', '#fb923c', 0.85);
      return;
    }

    // 5. GRAVITY HAMMER (Colossal purple mallet shockwave cone slam -> KO!)
    if (kind === 'gravity_hammer') {
      p.hammerSwingAnim = 1.0;
      const slamX = p.x + dirX * 3.5;
      const slamZ = p.z + dirZ * 3.5;
      this.emit('hammer', slamX, slamZ, 'GRAVITY SLAM!!', '#a855f7', 1.2, { angle: ang });
      for (const bar of this.destructibles) {
        if (bar.respawnTimer <= 0 && hypot2(bar.x - slamX, bar.z - slamZ) < 6.8) {
          this.damageBarrel(bar, 2, p.id);
        }
      }
      for (const other of this.players) {
        if (other.team === p.team || other.koTimer > 0 || other.invulnTimer > 0) continue;
        if (hypot2(other.x - slamX, other.z - slamZ) < 6.6) {
          if (other.shieldTimer > 0) {
            this.emit('parry', other.x, other.z, 'BLOCKED!', '#06b6d4', 0.8);
          } else {
            const angOut = Math.atan2(other.z - p.z, other.x - p.x);
            this.knockOutPlayer(other, Math.cos(angOut) * 26, Math.sin(angOut) * 26, p, 'HOME RUN KO!!', 'launch');
          }
        }
      }
      if (hypot2(this.ball.x - slamX, this.ball.z - slamZ) < 6.8) {
        this.ball.holderId = null;
        this.ball.pickupLockTimer = 0.28;
        this.playerBallTouchCd.set(p.id, 0.18);
        this.ball.vx = dirX * 38;
        this.ball.vz = dirZ * 38;
        this.ball.vy = 6.2;
        this.ball.special = p.hero;
        this.ball.specialOwnerId = p.id;
        this.ball.lastTouchTeam = p.team;
        this.ball.lastTouchId = p.id;
      }
      return;
    }

    // 6. SPRING UPPERCUT GLOVE (Rocket dash-punch down narrow 14u corridor -> KO!)
    if (kind === 'spring_uppercut') {
      p.gloveAnim = 1.0;
      const startX = p.x;
      const startZ = p.z;
      const punchLen = 13.5;
      p.x = clamp(p.x + dirX * punchLen, -ARENA.halfW + 1.2, ARENA.halfW - 1.2);
      p.z = clamp(p.z + dirZ * punchLen, -ARENA.halfZ + 1.2, ARENA.halfZ - 1.2);
      p.vx = dirX * 14;
      p.vz = dirZ * 14;
      this.emit('glove', p.x, p.z, 'KNOCKOUT PUNCH!!', '#ef4444', 1.15, { angle: ang });

      for (const bar of this.destructibles) {
        if (bar.respawnTimer <= 0) {
          const { dist } = distToRaySegment(bar.x, bar.z, startX, startZ, dirX, dirZ, punchLen + 1.5);
          if (dist < 2.2) this.damageBarrel(bar, 2, p.id);
        }
      }
      for (const other of this.players) {
        if (other.team === p.team || other.koTimer > 0 || other.invulnTimer > 0) continue;
        const { dist } = distToRaySegment(other.x, other.z, startX, startZ, dirX, dirZ, punchLen + 1.5);
        if (dist < 2.1) {
          if (other.shieldTimer > 0) {
            this.emit('parry', other.x, other.z, 'BLOCKED!', '#06b6d4', 0.8);
          } else {
            this.knockOutPlayer(other, dirX * 26, dirZ * 26, p, 'SKY-HIGH KO!!', 'launch');
          }
        }
      }
      const { dist: bd } = distToRaySegment(this.ball.x, this.ball.z, startX, startZ, dirX, dirZ, punchLen + 1.5);
      if (bd < 2.2) {
        this.ball.holderId = null;
        this.ball.pickupLockTimer = 0.28;
        this.playerBallTouchCd.set(p.id, 0.18);
        this.ball.vx = dirX * 36;
        this.ball.vz = dirZ * 36;
        this.ball.vy = 6.5;
        this.ball.special = p.hero;
        this.ball.specialOwnerId = p.id;
        this.ball.lastTouchTeam = p.team;
        this.ball.lastTouchId = p.id;
      }
      return;
    }

    // 7. DEFAULT (Round 1): PIERCING HYPER ENERGY BEAM + OPTIONAL SPECIAL SHOT!
    const beamLen = this.tuning.specialBeamRange;
    const beamHalfW = this.tuning.specialBeamWidth * 0.5;
    p.kickAnim = 1;
    const beamColor = p.team === 0 ? '#38bdf8' : '#ff5252';

    this.beams.push({
      id: `beam_${this.beamSeq++}`,
      x: p.x + dirX * 1.1,
      z: p.z + dirZ * 1.1,
      angle: ang,
      length: beamLen,
      width: this.tuning.specialBeamWidth,
      team: p.team,
      color: beamColor,
      ttl: 0.42,
      maxTtl: 0.42,
    });
    this.emit('beam', p.x + dirX * 4, p.z + dirZ * 4, 'HYPER BEAM!!', beamColor, 1.15);

    for (const other of this.players) {
      if (other.team === p.team || other.koTimer > 0 || other.invulnTimer > 0) continue;
      const { dist } = distToRaySegment(other.x, other.z, p.x, p.z, dirX, dirZ, beamLen);
      if (dist <= beamHalfW + HEROES[other.hero].radius * 0.85) {
        if (other.shieldTimer > 0) {
          this.emit('parry', other.x, other.z, 'BEAM BLOCKED!', '#06b6d4', 0.9);
        } else {
          this.knockOutPlayer(other, dirX * 24, dirZ * 24, p, 'ZAP BEAM KO!!', 'beam');
        }
      }
    }

    for (const bar of this.destructibles) {
      if (bar.respawnTimer > 0) continue;
      const { dist } = distToRaySegment(bar.x, bar.z, p.x, p.z, dirX, dirZ, beamLen);
      if (dist <= beamHalfW + 1.25) {
        this.damageBarrel(bar, 2, p.id);
      }
    }

    const nearBall = hypot2(this.ball.x - p.x, this.ball.z - p.z) <= 5.2;
    if (nearBall) {
      this.ball.holderId = null;
      this.ball.pickupLockTimer = 0.3;
      this.playerBallTouchCd.set(p.id, 0.2);
      this.ball.special = p.hero;
      this.ball.specialOwnerId = p.id;
      this.ball.specialBouncesLeft = 1;
      this.ball.lastTouchTeam = p.team;
      this.ball.lastTouchId = p.id;
      this.ball.bank = 2;
      this.ball.curveTargetAngle = ang;
      this.ball.magnetTeam = -1;

      const sp = 32.0;
      this.ball.vx = dirX * sp;
      this.ball.vz = dirZ * sp;
      this.ball.vy = 4.6;
      this.ball.r = 0.72;
    }
  }

  private activateHeldPickup(p: PlayerState, inp?: PlayerInput): void {
    const kind = p.heldPickup;
    if (!kind) return;

    // Aimable weapons snap cleanly to exact mouse/right-stick aim on fire!
    const isAimableWeapon =
      kind === 'zap_blaster' ||
      kind === 'rocket_launcher' ||
      kind === 'bonk_hammer' ||
      kind === 'power_glove';
    if (isAimableWeapon && inp?.weaponAimAngle !== undefined && !Number.isNaN(inp.weaponAimAngle)) {
      p.aim = inp.weaponAimAngle;
    }

    const consume = () => {
      p.pickupAmmo = Math.max(0, p.pickupAmmo - 1);
      if (p.pickupAmmo <= 0) p.heldPickup = null;
    };

    if (kind === 'zap_blaster') {
      // SHOOTING WEAPON 1: Fast Plasma Zap Bolt!
      consume();
      const ang = p.aim;
      this.projectiles.push({
        id: `pr_${this.projSeq++}`,
        kind: 'zap_bolt',
        x: p.x + Math.cos(ang) * 1.4,
        y: 1.2,
        z: p.z + Math.sin(ang) * 1.4,
        vx: Math.cos(ang) * 34,
        vz: Math.sin(ang) * 34,
        team: p.team,
        ownerId: p.id,
        ttl: 1.15,
      });
      this.emit('laser', p.x, p.z, 'PEW!!', '#22d3ee', 0.45);
    } else if (kind === 'rocket_launcher') {
      // SHOOTING WEAPON 2: Boom Bazooka Rocket!
      consume();
      const ang = p.aim;
      this.projectiles.push({
        id: `pr_${this.projSeq++}`,
        kind: 'rocket',
        x: p.x + Math.cos(ang) * 1.5,
        y: 1.25,
        z: p.z + Math.sin(ang) * 1.5,
        vx: Math.cos(ang) * 26,
        vz: Math.sin(ang) * 26,
        team: p.team,
        ownerId: p.id,
        ttl: 1.5,
      });
      // Fun tiny recoil kickback!
      p.vx -= Math.cos(ang) * 5;
      p.vz -= Math.sin(ang) * 5;
      this.emit('rocket', p.x, p.z, 'BAZOOKA!!', '#fb7185', 0.65);
    } else if (kind === 'bonk_hammer') {
      // MELEE WEAPON 1: Giant Bonk Hammer Smash!
      consume();
      p.hammerSwingAnim = 1.0;
      const smashX = p.x + Math.cos(p.aim) * 2.6;
      const smashZ = p.z + Math.sin(p.aim) * 2.6;
      this.emit('hammer', smashX, smashZ, 'BONK HAMMER!!', '#f97316', 1.0, { angle: p.aim });

      for (const bar of this.destructibles) {
        if (bar.respawnTimer <= 0 && hypot2(bar.x - smashX, bar.z - smashZ) < 5.0) {
          this.damageBarrel(bar, 2, p.id);
        }
      }
      for (const other of this.players) {
        if (other.team === p.team || other.koTimer > 0) continue;
        if (hypot2(other.x - smashX, other.z - smashZ) < 4.9) {
          const ang = Math.atan2(other.z - p.z, other.x - p.x);
          this.tripPlayerNonLethal(other, 55, Math.cos(ang) * 22, Math.sin(ang) * 22, 1.55, 'SMASHED!');
        }
      }
      if (hypot2(this.ball.x - smashX, this.ball.z - smashZ) < 4.8) {
        this.ball.holderId = null;
        this.ball.pickupLockTimer = 0.28;
        this.playerBallTouchCd.set(p.id, 0.18);
        this.ball.vx = Math.cos(p.aim) * 35;
        this.ball.vz = Math.sin(p.aim) * 35;
        this.ball.vy = 5.4;
        this.ball.bank = 3;
        this.ball.lastTouchTeam = p.team;
        this.ball.lastTouchId = p.id;
        p.specialMeter = Math.min(100, p.specialMeter + 20);
      }
    } else if (kind === 'power_glove') {
      // MELEE WEAPON 2: Mega Boxing Glove Dash-Uppercut!
      consume();
      p.gloveAnim = 1.0;
      const ang = p.aim;
      p.vx = Math.cos(ang) * 19;
      p.vz = Math.sin(ang) * 19;
      const hitX = p.x + Math.cos(ang) * 2.4;
      const hitZ = p.z + Math.sin(ang) * 2.4;
      this.emit('glove', hitX, hitZ, 'UPPERCUT!!', '#ef4444', 0.85, { angle: ang });

      for (const bar of this.destructibles) {
        if (bar.respawnTimer <= 0 && hypot2(bar.x - hitX, bar.z - hitZ) < 3.8) {
          this.damageBarrel(bar, 2, p.id);
        }
      }
      for (const other of this.players) {
        if (other.team === p.team || other.koTimer > 0) continue;
        if (hypot2(other.x - hitX, other.z - hitZ) < 3.8) {
          this.tripPlayerNonLethal(other, 42, Math.cos(ang) * 21, Math.sin(ang) * 21, 1.35, 'WHAM!!');
          p.specialMeter = Math.min(100, p.specialMeter + 16);
        }
      }
      if (hypot2(this.ball.x - hitX, this.ball.z - hitZ) < 3.8) {
        this.ball.holderId = null;
        this.ball.pickupLockTimer = 0.25;
        this.playerBallTouchCd.set(p.id, 0.18);
        this.ball.vx = Math.cos(ang) * 31;
        this.ball.vz = Math.sin(ang) * 31;
        this.ball.vy = 5.0;
        this.ball.lastTouchTeam = p.team;
        this.ball.lastTouchId = p.id;
      }
    } else if (kind === 'turbo_sprint') {
      // SPRINT POWER-UP: blazing winged-cleat speed boost + shoulder-bump steals!
      consume();
      p.speedBoostTimer = this.tuning.sprintPowerupSeconds;
      this.emit('brawl', p.x, p.z, 'TURBO SPRINT!!', '#38bdf8', 0.6);
    } else if (kind === 'magnet_ball') {
      consume();
      p.magnetTimer = 5.0;
      this.emit('magnet', p.x, p.z, 'MAGNET ON!', '#38bdf8', 0.7);
    } else if (kind === 'banana_trap') {
      consume();
      const tx = clamp(p.x - Math.cos(p.aim) * 1.8, -ARENA.halfW + 2, ARENA.halfW - 2);
      const tz = clamp(p.z - Math.sin(p.aim) * 1.8, -ARENA.halfZ + 2, ARENA.halfZ - 2);
      if (this.traps.length >= 6) this.traps.shift();
      this.traps.push({
        id: `tr_${this.trapSeq++}`,
        x: tx,
        z: tz,
        team: p.team,
        ownerId: p.id,
        ttl: 18,
      });
      this.emit('ping', tx, tz, 'PEEL DROPPED!', '#fde047', 0.4);
    }
  }

  private findBestPassTarget(p: PlayerState): PlayerState | null {
    let best: PlayerState | null = null;
    let bestScore = -Infinity;
    for (const tm of this.players) {
      if (tm.team !== p.team || tm.id === p.id || tm.koTimer > 0 || tm.stumbleTimer > 0) continue;
      const dx = tm.x - p.x;
      const dz = tm.z - p.z;
      const dist = hypot2(dx, dz);
      if (dist < 3.0 || dist > 42.0) continue;
      const ang = Math.atan2(dz, dx);
      const align = Math.cos(angleDiff(ang, p.aim));
      const score = align * 2.2 - dist * 0.025;
      if (score > bestScore) {
        bestScore = score;
        best = tm;
      }
    }
    return best;
  }

  private canKickBall(p: PlayerState): boolean {
    if (this.ball.y > 2.6) return false;
    const def = HEROES[p.hero];
    const dx = this.ball.x - p.x;
    const dz = this.ball.z - p.z;
    const dist = hypot2(dx, dz);
    // Immediate close contact works at any angle
    if (dist <= def.radius + this.ball.r + 0.65) return true;
    // Extended strike/pass reach requires the ball to be within a generous front ~150° cone
    if (dist <= def.radius + this.ball.r + 1.15 && dist > 0.001) {
      const ballAng = Math.atan2(dz, dx);
      return Math.cos(angleDiff(ballAng, p.aim)) >= 0.25;
    }
    return false;
  }

  private executeSmartPass(p: PlayerState): void {
    if (this.canKickBall(p)) {
      p.kickAnim = 0.85;
      const target = this.findBestPassTarget(p);
      let passAng = p.aim;
      let passSpd = this.tuning.passSpeed;
      if (target) {
        const leadX = target.x + target.vx * 0.22;
        const leadZ = target.z + target.vz * 0.22;
        const d = hypot2(leadX - this.ball.x, leadZ - this.ball.z);
        passAng = Math.atan2(leadZ - this.ball.z, leadX - this.ball.x);
        passSpd = clamp(this.tuning.passSpeed * 0.72 + d * 0.5, 17, 29);
      }

      this.ball.holderId = null;
      this.ball.pickupLockTimer = 0.22;
      this.playerBallTouchCd.set(p.id, 0.16);
      this.ball.vx = Math.cos(passAng) * passSpd;
      this.ball.vz = Math.sin(passAng) * passSpd;
      this.ball.vy = 1.6;
      this.ball.lastTouchTeam = p.team;
      this.ball.lastTouchId = p.id;
      this.ball.special = null;
      this.ball.magnetTeam = p.magnetTimer > 0 ? p.team : -1;
      p.specialMeter = Math.min(100, p.specialMeter + 8);
      this.emit('pass', this.ball.x, this.ball.z, undefined, '#34d399', 0.22, { angle: passAng });
      return;
    }

    if (p.dashCd <= 0.1) {
      p.vx = Math.cos(p.aim) * 15.5;
      p.vz = Math.sin(p.aim) * 15.5;
      p.dashCd = 0.75;
    }
  }

  private executeStrike(p: PlayerState, chargeTime: number): void {
    const def = HEROES[p.hero];
    p.kickAnim = 1;

    if (this.canKickBall(p)) {
      const chargeFrac = clamp(chargeTime / 0.75, 0, 1);
      const speed =
        this.tuning.kickSpeed *
        def.kickMult *
        (1 + chargeFrac * (this.tuning.chargedKickMult - 1));

      this.ball.holderId = null;
      this.ball.pickupLockTimer = 0.24;
      this.playerBallTouchCd.set(p.id, 0.16);
      this.ball.vx = Math.cos(p.aim) * speed;
      this.ball.vz = Math.sin(p.aim) * speed;
      this.ball.vy = 2.4 + chargeFrac * 4.8;
      this.ball.lastTouchTeam = p.team;
      this.ball.lastTouchId = p.id;
      this.ball.special = null;
      this.ball.r = 0.62;
      this.ball.magnetTeam = p.magnetTimer > 0 ? p.team : -1;

      p.specialMeter = Math.min(100, p.specialMeter + 12 + chargeFrac * 10);
      this.emit(
        'kick',
        this.ball.x,
        this.ball.z,
        p.magnetTimer > 0 ? 'MAGNET SHOT!' : chargeFrac > 0.55 ? 'POWER SHOT!' : undefined,
        p.magnetTimer > 0 ? '#38bdf8' : '#ffe45e',
        0.3 + chargeFrac * 0.35,
        { angle: p.aim },
      );
      return;
    }

    // Off-ball kick -> tight close-range front foot-kick shove (non-lethal!)
    for (const other of this.players) {
      if (other.team === p.team || other.koTimer > 0) continue;
      const odx = other.x - p.x;
      const odz = other.z - p.z;
      const od = hypot2(odx, odz);
      const inFront = Math.cos(angleDiff(Math.atan2(odz, odx), p.aim)) > 0.2;
      if (inFront && od < def.radius + HEROES[other.hero].radius + 0.42 && od > 0.001) {
        this.tripPlayerNonLethal(other, 18 * def.koMult, (odx / od) * 12, (odz / od) * 12, 0.75, 'BONK!');
        p.specialMeter = Math.min(100, p.specialMeter + 8);
        break;
      }
    }
  }

  private resolvePlayerCollisions(): void {
    for (let i = 0; i < this.players.length; i++) {
      const a = this.players[i];
      if (a.koTimer > 0) continue;
      for (let j = i + 1; j < this.players.length; j++) {
        const b = this.players[j];
        if (b.koTimer > 0) continue;
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const dist = hypot2(dx, dz);
        const minD = HEROES[a.hero].radius + HEROES[b.hero].radius + 0.12;
        if (dist < minD && dist > 0.001) {
          const nx = dx / dist;
          const nz = dz / dist;
          const overlap = (minD - dist) * 0.52;
          a.x -= nx * overlap;
          a.z -= nz * overlap;
          b.x += nx * overlap;
          b.z += nz * overlap;

          if (a.team !== b.team) {
            if (a.slideTimer > 0 && b.slideTimer <= 0) {
              this.applySlideTackleHit(a, b, nx, nz);
            } else if (b.slideTimer > 0 && a.slideTimer <= 0) {
              this.applySlideTackleHit(b, a, -nx, -nz);
            } else {
              const spA = hypot2(a.vx, a.vz);
              const spB = hypot2(b.vx, b.vz);
              const bNearBall = hypot2(this.ball.x - b.x, this.ball.z - b.z) < 3.4;
              const aNearBall = hypot2(this.ball.x - a.x, this.ball.z - a.z) < 3.4;
              if (a.isSprinting && spA > spB + 3.5 && bNearBall && b.invulnTimer <= 0) {
                this.tripPlayerNonLethal(b, 14, nx * 11, nz * 11, 0.7, 'OUCH!');
              } else if (b.isSprinting && spB > spA + 3.5 && aNearBall && a.invulnTimer <= 0) {
                this.tripPlayerNonLethal(a, 14, -nx * 11, -nz * 11, 0.7, 'OUCH!');
              }
            }
          }
        }
      }
    }
  }

  private applySlideTackleHit(attacker: PlayerState, victim: PlayerState, nx: number, nz: number): void {
    if (victim.invulnTimer > 0 || victim.koTimer > 0) return;
    if (victim.shieldTimer > 0) {
      this.emit('parry', victim.x, victim.z, 'PARRIED!', '#06b6d4', 0.8);
      this.tripPlayerNonLethal(attacker, 30, -nx * 16, -nz * 16, 1.0, 'PARRIED!');
      return;
    }

    const dmg = this.tuning.basePoiseDamage * HEROES[attacker.hero].koMult;
    attacker.specialMeter = Math.min(100, attacker.specialMeter + 14);
    this.tripPlayerNonLethal(victim, dmg, nx * 16, nz * 16, this.tuning.stumbleSeconds, 'OUCH!');
  }

  /**
   * Non-lethal brawler hit: drains poise & trips/stumbles (or causes a longer 2.1s Guard-Break
   * stumble if poise hits 0 — NEVER KOs! Only Special Shots, Energy Beams & Destructible Barrels KO!).
   */
  private tripPlayerNonLethal(
    victim: PlayerState,
    amount: number,
    knockX: number,
    knockZ: number,
    stumbleSecs: number,
    label: string,
  ): void {
    if (victim.invulnTimer > 0 || victim.koTimer > 0) return;
    const weightDiv = HEROES[victim.hero].weight;
    victim.poise = Math.max(0, victim.poise - amount);
    victim.poiseRegenDelay = 2.8;
    victim.hitFlash = 1;
    victim.invulnTimer = 0.42;
    victim.vx = knockX / weightDiv;
    victim.vz = knockZ / weightDiv;
    victim.vy = 4.0;

    if (victim.poise <= 0) {
      victim.stumbleTimer = Math.max(victim.stumbleTimer, 2.1);
      this.emit('shove', victim.x, victim.z, 'DIZZY!!', '#facc15', 0.7);
    } else {
      victim.stumbleTimer = Math.max(victim.stumbleTimer, stumbleSecs);
      this.emit('shove', victim.x, victim.z, label, '#ff6b6b', 0.55);
    }
  }

  private knockOutPlayer(
    victim: PlayerState,
    launchX: number,
    launchZ: number,
    attacker: PlayerState | null,
    koText = 'SPECIAL KO!!',
    koCause: KoCause = 'launch',
  ): void {
    victim.poise = 0;
    victim.koTimer = this.tuning.sandboxInfiniteMeter ? 2.6 : this.tuning.koRespawnSeconds;
    victim.koCause = koCause;
    victim.koAge = 0;
    victim.stumbleTimer = 0;
    victim.slideTimer = 0;
    victim.specialWindupTimer = 0;

    if (koCause === 'launch') {
      // Smash Bros Sky Star-KO rocket arc!
      victim.vx = launchX * 0.45;
      victim.vz = launchZ * 0.45;
      victim.vy = 30.5;
    } else if (koCause === 'ice') {
      victim.vx = launchX * 0.25;
      victim.vz = launchZ * 0.25;
      victim.vy = 5.0;
    } else if (koCause === 'blast') {
      victim.vx = launchX;
      victim.vz = launchZ;
      victim.vy = 16.5;
    } else {
      victim.vx = launchX * 0.85;
      victim.vz = launchZ * 0.85;
      victim.vy = 12.5;
    }
    victim.tumbleSpin = 0;
    victim.hitFlash = 1;

    if (attacker) {
      attacker.specialMeter = Math.min(100, attacker.specialMeter + 25);
    }

    const koColors: Record<KoCause, string> = {
      launch: '#ffe45e',
      ice: '#7dd3fc',
      blast: '#fb923c',
      beam: '#38bdf8',
      slash: '#f0abfc',
    };
    this.emit('ko', victim.x, victim.z, koText, koColors[koCause], 1.2, {
      koCause,
      angle: Math.atan2(launchZ, launchX),
      team: victim.team,
      hero: victim.hero,
    });
  }

  private stepBallPhysics(dt: number, allowGoals: boolean): void {
    const b = this.ball;
    b.holderId = null; // Ball is ALWAYS free 3D physics — zero magnetic sticky dribbling!
    if (b.ghostTimer > 0) b.ghostTimer = Math.max(0, b.ghostTimer - dt);
    if (b.pickupLockTimer > 0) b.pickupLockTimer = Math.max(0, b.pickupLockTimer - dt);

    // Explicit Magnet Ball field power-up aura (ONLY active while p.magnetTimer > 0!)
    for (const p of this.players) {
      if (p.magnetTimer > 0 && p.koTimer <= 0 && p.stumbleTimer <= 0 && b.pickupLockTimer <= 0) {
        const dx = p.x - b.x;
        const dz = p.z - b.z;
        const d = hypot2(dx, dz);
        const minPullDist = HEROES[p.hero].radius + b.r + 0.35;
        if (d < 12.5 && d > minPullDist) {
          const pull = 36 * dt;
          b.vx += (dx / d) * pull;
          b.vz += (dz / d) * pull;
        }
      }
    }

    // Magnet Shot goal curve (ONLY when kicked/passed while magnet_ball power-up was active!)
    if (b.magnetTeam >= 0) {
      const targetGoalX = b.magnetTeam === 0 ? ARENA.halfW : -ARENA.halfW;
      const sp = hypot2(b.vx, b.vz);
      if (sp > 9) {
        const curA = Math.atan2(b.vz, b.vx);
        const goalA = Math.atan2(0 - b.z, targetGoalX - b.x);
        const nextA = curA + clamp(angleDiff(goalA, curA), -2.2 * dt, 2.2 * dt);
        b.vx = Math.cos(nextA) * sp;
        b.vz = Math.sin(nextA) * sp;
      } else {
        b.magnetTeam = -1;
      }
    }

    // Special Shots fly with minimal curve so they stay challenging skillshots!
    if (b.special === 'zappy') {
      const sp = hypot2(b.vx, b.vz);
      if (sp > 6) {
        const a = Math.atan2(b.vz, b.vx) + 0.9 * dt;
        b.vx = Math.cos(a) * sp;
        b.vz = Math.sin(a) * sp;
      }
    }

    b.x += b.vx * dt;
    b.z += b.vz * dt;
    b.vy -= 28 * dt;
    b.y += b.vy * dt;
    if (b.y < b.r) {
      b.y = b.r;
      if (Math.abs(b.vy) > 2.2) b.vy = -b.vy * 0.52;
      else b.vy = 0;
    }

    // Crisp turf rolling friction on the ground; lighter air drag while lofted so passes & shots carry cleanly
    const onGround = b.y <= b.r + 0.08;
    const dragPerFrame = onGround
      ? this.tuning.ballFriction
      : 1 - (1 - this.tuning.ballFriction) * 0.35;
    const fric = Math.pow(dragPerFrame, dt * 60);
    b.vx *= fric;
    b.vz *= fric;

    const spd = hypot2(b.vx, b.vz);
    if (spd < 6 && (b.bank > 0 || b.special)) {
      b.bank = 0;
      b.special = null;
      b.magnetTeam = -1;
      b.r = 0.62;
    }

    // Ball colliding with Destructible Barrels!
    if (b.ghostTimer <= 0) {
      for (const bar of this.destructibles) {
        if (bar.respawnTimer > 0) continue;
        const dx = b.x - bar.x;
        const dz = b.z - bar.z;
        const d = hypot2(dx, dz);
        const minD = b.r + 1.1;
        if (d < minD && d > 0.001) {
          const nx = dx / d;
          const nz = dz / d;
          b.x = bar.x + nx * minD;
          b.z = bar.z + nz * minD;
          const dot = b.vx * nx + b.vz * nz;
          if (dot < 0) {
            b.vx -= 1.85 * dot * nx;
            b.vz -= 1.85 * dot * nz;
          }
          if (spd > 15 || b.special) {
            this.damageBarrel(bar, b.special || spd > 28 ? 2 : 1, b.lastTouchId);
          }
        }
      }
    }

    // Goal detection (wider 13u goal mouth for 4v4!)
    const goalHalfZ = getGoalHalfZ(this.teamSize);
    if (allowGoals && Math.abs(b.z) < goalHalfZ - b.r * 0.35) {
      if (b.x < -ARENA.halfW - 0.55) {
        this.scoreGoal(1);
        return;
      }
      if (b.x > ARENA.halfW + 0.55) {
        this.scoreGoal(0);
        return;
      }
    }

    const bounced = this.constrainEntityToArena(b, b.r, false);
    if (bounced) {
      this.onBallWallBounce();
    }

    // Ball vs Players: Shield Reflect | Special Shot KO | Fast Shot Stumble | Slide Tackle | Skill-Based Physical Touch Dribbling
    for (const p of this.players) {
      if (p.koTimer > 0 || p.stumbleTimer > 0 || p.frozenTimer > 0) continue;
      const def = HEROES[p.hero];
      const dx = b.x - p.x;
      const dz = b.z - p.z;
      const d = hypot2(dx, dz);
      const bodyContactR = def.radius + b.r;
      const combatContactR = bodyContactR + 0.14;
      if (d >= combatContactR) continue;

      const nx = d > 0.001 ? dx / d : Math.cos(p.aim);
      const nz = d > 0.001 ? dz / d : Math.sin(p.aim);
      const ballSpd = hypot2(b.vx, b.vz);

      // 1. Shield Reflect
      if (b.y < 2.2 && p.shieldTimer > 0 && b.lastTouchTeam !== p.team && ballSpd > 9) {
        const reflSp = clamp(ballSpd * 1.25, 22, 36);
        b.vx = Math.cos(p.aim) * reflSp;
        b.vz = Math.sin(p.aim) * reflSp;
        b.vy = 4.5;
        b.bank = 3;
        b.lastTouchTeam = p.team;
        b.lastTouchId = p.id;
        b.specialOwnerId = p.id;
        this.playerBallTouchCd.set(p.id, 0.16);
        this.emit('parry', p.x, p.z, 'ZAP REFLECT!!', '#06b6d4', 0.95);
        continue;
      }

      // 2. Lethal Special Shot KO
      if (b.y < 2.2 && b.lastTouchTeam !== p.team && b.special !== null && p.invulnTimer <= 0) {
        const attacker = this.players.find((pl) => pl.id === b.lastTouchId) ?? null;
        this.knockOutPlayer(p, (b.vx / (ballSpd || 1)) * 22, (b.vz / (ballSpd || 1)) * 22, attacker, 'SPECIAL KO!!', 'launch');
        if (b.special !== 'bouldo') {
          b.vx = nx * ballSpd * 0.45;
          b.vz = nz * ballSpd * 0.45;
          b.special = null;
          b.bank = 0;
          b.r = 0.62;
        }
        continue;
      }

      // 3. Non-lethal Fast Shot Stumble
      if (b.y < 2.2 && b.lastTouchTeam !== p.team && ballSpd > 26 && p.invulnTimer <= 0) {
        this.tripPlayerNonLethal(p, 26, (b.vx / ballSpd) * 15, (b.vz / ballSpd) * 15, 0.9, 'OUCH!');
        b.vx = nx * ballSpd * 0.5;
        b.vz = nz * ballSpd * 0.5;
        this.playerBallTouchCd.set(p.id, 0.14);
        continue;
      }

      // 4. Slide Tackle Kick-Clear
      if (p.slideTimer > 0 && b.y < 1.95) {
        const touchCd = this.playerBallTouchCd.get(p.id) ?? 0;
        if (touchCd <= 0) {
          b.x = p.x + nx * (bodyContactR + 0.02);
          b.z = p.z + nz * (bodyContactR + 0.02);
          b.vx = Math.cos(p.aim) * 19;
          b.vz = Math.sin(p.aim) * 19;
          b.vy = 2.4;
          b.lastTouchTeam = p.team;
          b.lastTouchId = p.id;
          b.special = null;
          b.bank = 0;
          b.magnetTeam = -1;
          b.r = 0.62;
          b.pickupLockTimer = 0.2;
          this.playerBallTouchCd.set(p.id, 0.2);
        }
        continue;
      }

      // 5. SKILL-BASED PHYSICAL TOUCH DRIBBLING (Zero magnetic pull, zero sticky carry!)
      if (d < bodyContactR && b.y < 1.85) {
        const pSpd = hypot2(p.vx, p.vz);
        const pVn = p.vx * nx + p.vz * nz;
        const bVn = b.vx * nx + b.vz * nz;
        const relVn = pVn - bVn; // > 0 means player and ball are closing along contact normal
        const ballApproachN = -bVn; // > 0 means ball is travelling into player
        const touchCd = this.playerBallTouchCd.get(p.id) ?? 0;

        // If player just kicked/touched the ball and ball is already flying away, do not overwrite kick velocity
        if (touchCd > 0) {
          if (relVn > 0.5 && ballApproachN > 2.0) {
            b.x = p.x + nx * (bodyContactR + 0.02);
            b.z = p.z + nz * (bodyContactR + 0.02);
            const sepVn = pVn + Math.max(0.6, relVn * 0.35);
            b.vx += (sepVn - bVn) * nx;
            b.vz += (sepVn - bVn) * nz;
          }
          continue;
        }

        // Resolve hard sphere penetration cleanly along contact normal so ball NEVER clips inside player
        b.x = p.x + nx * (bodyContactR + 0.02);
        b.z = p.z + nz * (bodyContactR + 0.02);

        // Tangential ball velocity perpendicular to contact normal
        const bVtX = b.vx - bVn * nx;
        const bVtZ = b.vz - bVn * nz;

        if (pSpd < 3.5 && ballSpd > 5.0 && ballApproachN > 1.5) {
          // BALL TRAPPING / CUSHIONING: soft shin rebound (restitution ~ 0.38), never glues to feet!
          const cushionedVn = pVn + Math.max(0.9, relVn * 0.38);
          b.vx = nx * cushionedVn + bVtX * 0.62 + p.vx * 0.15;
          b.vz = nz * cushionedVn + bVtZ * 0.62 + p.vz * 0.15;
        } else if (relVn > 0 || (pSpd > 0.8 && ballSpd < 1.2 && pVn >= -0.25)) {
          if (pSpd < 0.8) {
            // Slow ball rolling into a stationary player -> gentle physical rebound
            const bounceVn = pVn + Math.max(0.5, relVn * 0.42);
            b.vx = nx * bounceVn + bVtX * 0.72;
            b.vz = nz * bounceVn + bVtZ * 0.72;
          } else {
            // SKILL-BASED KNOCK-AHEAD FOOT TOUCH:
            // Contact normal (80%) blended slightly with player movement vector (20%) — NEVER snaps to p.aim!
            const mvx = p.vx / pSpd;
            const mvz = p.vz / pSpd;
            let pushX = nx * 0.8 + mvx * 0.2;
            let pushZ = nz * 0.8 + mvz * 0.2;
            const pushLen = hypot2(pushX, pushZ);
            if (pushLen > 0.001) {
              pushX /= pushLen;
              pushZ /= pushLen;
            } else {
              pushX = nx;
              pushZ = nz;
            }

            // Speed punishment: controlled jog keeps tight touches; reckless sprinting knocks ball far ahead!
            let knockSpeed: number;
            if (p.isSprinting || pSpd > 9.0) {
              knockSpeed = clamp(pSpd * 1.48 + 3.2, 12.5, 22.5);
            } else if (pSpd <= 7.5) {
              knockSpeed = clamp(pSpd * 1.18 + 2.2, 3.0, 10.5);
            } else {
              const t = (pSpd - 7.5) / 1.5;
              knockSpeed = 10.5 + t * (12.5 - 10.5);
            }

            // Fast incoming passes hitting a running player rebound slightly livelier
            if (ballApproachN > 4.0) {
              knockSpeed = Math.min(24.0, knockSpeed + ballApproachN * 0.25);
            }

            // Preserve 30% of prior cross-path tangential momentum so angled traps feel truly physical
            b.vx = pushX * knockSpeed + bVtX * 0.3;
            b.vz = pushZ * knockSpeed + bVtZ * 0.3;

            // Guarantee clean normal velocity separation above player's velocity to prevent multi-frame jitter
            const outVn = b.vx * nx + b.vz * nz;
            const minSepVn = pVn + 1.4;
            if (outVn < minSepVn) {
              const boost = minSepVn - outVn;
              b.vx += nx * boost;
              b.vz += nz * boost;
            }

            // Subtle tiny vertical hop only on harder sprint knocks
            if (p.isSprinting || pSpd > 9.0) {
              b.vy = Math.max(b.vy, Math.min(1.6, pSpd * 0.11));
            }
          }
        } else {
          // Player turning/moving away from ball: resolve penetration only — ZERO magnetic pull or lateral glue!
          continue;
        }

        b.holderId = null;
        b.lastTouchTeam = p.team;
        b.lastTouchId = p.id;
        b.special = null;
        b.bank = 0;
        b.magnetTeam = -1;
        b.r = 0.62;
        this.playerBallTouchCd.set(p.id, 0.08);
      }
    }
  }

  private onBallWallBounce(): void {
    const b = this.ball;
    const owner = this.players.find((p) => p.id === b.lastTouchId);

    if (hypot2(b.vx, b.vz) > 12) {
      b.bank = Math.min(3, b.bank + 1);
      const boost = 1 + this.tuning.bankSpeedBoost;
      const ns = clamp(hypot2(b.vx, b.vz) * boost, 12, 36);
      const ang = Math.atan2(b.vz, b.vx);
      b.vx = Math.cos(ang) * ns;
      b.vz = Math.sin(ang) * ns;

      const cols = ['#ffffff', '#ffe45e', '#fb923c', '#f07bff'];
      this.emit('bank', b.x, b.z, `BANK x${b.bank}!`, cols[b.bank], 0.3 + b.bank * 0.12);

      if (b.special === 'zappy' && this.decoys.length === 0 && owner) {
        for (const off of [-0.42, 0.42]) {
          this.decoys.push({
            id: this.decoySeq++,
            x: b.x,
            y: b.y,
            z: b.z,
            vx: Math.cos(ang + off) * 23,
            vz: Math.sin(ang + off) * 23,
            r: 0.56,
            team: owner.team,
            ttl: 2.8,
          });
        }
        this.emit('special', b.x, b.z, 'TRIPLE SPLIT!', '#ffe45e', 0.7);
      }

      if (b.special) {
        if (b.specialBouncesLeft > 0) b.specialBouncesLeft--;
        else {
          b.special = null;
          b.r = 0.62;
        }
      }
    }
  }

  private stepDecoys(dt: number): void {
    for (let i = this.decoys.length - 1; i >= 0; i--) {
      const d = this.decoys[i];
      d.ttl -= dt;
      d.x += d.vx * dt;
      d.z += d.vz * dt;
      if (Math.abs(d.x) > ARENA.halfW - d.r) {
        d.x = Math.sign(d.x) * (ARENA.halfW - d.r);
        d.vx = -d.vx;
      }
      if (Math.abs(d.z) > ARENA.halfZ - d.r) {
        d.z = Math.sign(d.z) * (ARENA.halfZ - d.r);
        d.vz = -d.vz;
      }
      for (const p of this.players) {
        if (p.team === d.team || p.koTimer > 0) continue;
        if (hypot2(p.x - d.x, p.z - d.z) < HEROES[p.hero].radius + d.r) {
          this.tripPlayerNonLethal(p, 24, d.vx * 0.7, d.vz * 0.7, 0.9, 'DECOY!');
          d.ttl = 0;
          break;
        }
      }
      if (d.ttl <= 0) this.decoys.splice(i, 1);
    }
  }

  private scoreGoal(scoringTeam: Team): void {
    this.ball.holderId = null;
    this.goals[scoringTeam]++;
    this.emit('goal', this.ball.x, this.ball.z, `${scoringTeam === 0 ? 'BLUE' : 'CORAL'} GOAL!!`, '#ffe45e', 1.2, {
      team: scoringTeam,
    });
    if (this.tuning.sandboxInfiniteMeter) {
      // In Dev Sandbox, bounce ball back to center without interrupting your test session!
      this.ball = this.createFreshBall();
      return;
    }
    if (this.overtime || this.goals[scoringTeam] >= this.tuning.goalsToWinRound) {
      this.finishRound(scoringTeam, this.overtime ? 'OVERTIME GOLDEN GOAL!' : '2 GOALS SCORED!');
    } else {
      this.phase = 'goal_pause';
      this.phaseTimer = 2.0;
    }
  }

  private constrainEntityToArena(
    ent: { x: number; z: number; vx: number; vz: number; poise?: number; maxPoise?: number; koTimer?: number },
    radius: number,
    isPlayer: boolean,
  ): boolean {
    const inGoalMouth = !isPlayer && Math.abs(ent.z) < getGoalHalfZ(this.teamSize) - radius * 0.4;
    const maxX = ARENA.halfW - radius;
    const maxZ = ARENA.halfZ - radius;
    const innerX = ARENA.halfW - ARENA.cornerR;
    const innerZ = ARENA.halfZ - ARENA.cornerR;
    const rest = isPlayer ? 0.3 : this.tuning.wallRestitution;

    let hit = false;

    if (Math.abs(ent.x) > innerX && Math.abs(ent.z) > innerZ) {
      const cx = Math.sign(ent.x) * innerX;
      const cz = Math.sign(ent.z) * innerZ;
      const dx = ent.x - cx;
      const dz = ent.z - cz;
      const d = hypot2(dx, dz);
      const maxCorner = ARENA.cornerR - radius;
      if (d > maxCorner && d > 0.001) {
        const nx = dx / d;
        const nz = dz / d;
        ent.x = cx + nx * maxCorner;
        ent.z = cz + nz * maxCorner;
        const dot = ent.vx * nx + ent.vz * nz;
        if (dot > 0) {
          ent.vx -= (1 + rest) * dot * nx;
          ent.vz -= (1 + rest) * dot * nz;
          hit = true;
        }
      }
    } else {
      if (!inGoalMouth && Math.abs(ent.x) > maxX) {
        ent.x = Math.sign(ent.x) * maxX;
        ent.vx = -ent.vx * rest;
        hit = true;
      }
      if (Math.abs(ent.z) > maxZ) {
        ent.z = Math.sign(ent.z) * maxZ;
        ent.vz = -ent.vz * rest;
        hit = true;
      }
    }

    return hit;
  }

  private computeBotInput(p: PlayerState): PlayerInput {
    const inp: PlayerInput = { ...DEFAULT_INPUT };
    if (this.tuning.freezeBots || p.koTimer > 0 || p.stumbleTimer > 0 || p.frozenTimer > 0) return inp;

    // Smartly dodge out of enemy telegraphed Special lanes, Meteor circles, or primed barrels!
    for (const enemy of this.players) {
      if (enemy.team !== p.team && enemy.specialWindupTimer > 0) {
        if (enemy.equippedSuper === 'meteor_volley') {
          if (hypot2(p.x - enemy.specialTargetX, p.z - enemy.specialTargetZ) < 6.8) {
            const dx = p.x - enemy.specialTargetX;
            const dz = p.z - enemy.specialTargetZ;
            const d = hypot2(dx, dz) || 1;
            inp.moveX = dx / d;
            inp.moveZ = dz / d;
            return inp;
          }
        } else {
          const dirX = Math.cos(enemy.specialAim);
          const dirZ = Math.sin(enemy.specialAim);
          const { dist } = distToRaySegment(p.x, p.z, enemy.x, enemy.z, dirX, dirZ, this.tuning.specialBeamRange);
          if (dist < 4.5) {
            const perpX = -dirZ;
            const perpZ = dirX;
            const sign = (p.x - enemy.x) * perpX + (p.z - enemy.z) * perpZ >= 0 ? 1 : -1;
            inp.moveX = perpX * sign;
            inp.moveZ = perpZ * sign;
            if (p.tackleMeter >= this.tuning.slideCost && Math.random() < 0.15) inp.dashPressed = true;
            return inp;
          }
        }
      }
    }
    for (const m of this.meteors) {
      if (m.team !== p.team && hypot2(p.x - m.x, p.z - m.z) < m.radius + 1.5) {
        const dx = p.x - m.x;
        const dz = p.z - m.z;
        const d = hypot2(dx, dz) || 1;
        inp.moveX = dx / d;
        inp.moveZ = dz / d;
        return inp;
      }
    }
    for (const bar of this.destructibles) {
      if (bar.respawnTimer <= 0 && bar.fuseTimer > 0 && hypot2(p.x - bar.x, p.z - bar.z) < bar.blastRadius + 2) {
        const dx = p.x - bar.x;
        const dz = p.z - bar.z;
        const d = hypot2(dx, dz) || 1;
        inp.moveX = dx / d;
        inp.moveZ = dz / d;
        inp.sprintHeld = true;
        return inp;
      }
    }

    const b = this.ball;
    const enemyGoalX = p.team === 0 ? ARENA.halfW : -ARENA.halfW;
    const myGoalX = -enemyGoalX;
    const teamDir = p.team === 0 ? 1 : -1;

    const teammates = this.players.filter((pl) => pl.team === p.team && pl.koTimer <= 0);
    const myIdx = teammates.findIndex((pl) => pl.id === p.id);
    const isKeeper = teammates.length >= 3 && myIdx === teammates.length - 1;

    const ballDist = hypot2(b.x - p.x, b.z - p.z);
    const goalTargetZ = clamp(-b.z * 0.25, -2.5, 2.5);
    const gdx = enemyGoalX - b.x;
    const gdz = goalTargetZ - b.z;
    const gDist = hypot2(gdx, gdz) || 1;
    const goalDirX = gdx / gDist;
    const goalDirZ = gdz / gDist;
    const goalAim = Math.atan2(goalDirZ, goalDirX);

    // Physical free-ball attacking control: close to ball AND on the attacking side of the ball!
    const onAttackingSide = (enemyGoalX - b.x) * (b.x - p.x) >= -1.5;
    if (!isKeeper && ballDist < 2.6 && onAttackingSide) {
      // Check lateral offset from the ball-to-goal line
      const perpErr = Math.abs((p.x - b.x) * -goalDirZ + (p.z - b.z) * goalDirX);
      const approachX = b.x - goalDirX * 1.15;
      const approachZ = b.z - goalDirZ * 1.15;

      // Drive controlled jog throttle (~0.68) when tightly touching the ball so bots keep physical control
      const throttle = ballDist < 2.0 ? 0.68 : 0.92;
      if (perpErr > 0.7) {
        // Not lined up behind the ball yet -> steer behind ball along the goal line
        const adx = approachX - p.x;
        const adz = approachZ - p.z;
        const ad = hypot2(adx, adz) || 1;
        inp.moveX = (adx / ad) * throttle;
        inp.moveZ = (adz / ad) * throttle;
      } else {
        // Lined up behind the ball -> drive cleanly along goal line so p.aim locks onto enemy goal
        inp.moveX = goalDirX * throttle;
        inp.moveZ = goalDirZ * throttle;
      }
      inp.aimAngle = goalAim;

      const facingGoal = Math.cos(angleDiff(p.aim, goalAim)) > 0.82;
      if (ballDist < 2.35 && facingGoal && Math.abs(b.x - enemyGoalX) < 25 && Math.random() < 0.14) {
        if (p.specialMeter >= 100) inp.specialPressed = true;
        else inp.kickPressed = true;
        return inp;
      }
      const closeDef = this.players.find(
        (e) => e.team !== p.team && e.koTimer <= 0 && hypot2(e.x - p.x, e.z - p.z) < 5.5,
      );
      if (ballDist < 2.35 && closeDef && this.findBestPassTarget(p) && Math.random() < 0.075) {
        inp.passPressed = true;
      }
      return inp;
    }

    // Fire telegraphed Special Beam if full meter & enemy lined up in front!
    if (p.specialMeter >= 100 && Math.random() < 0.025) {
      const target = this.players.find(
        (e) => e.team !== p.team && e.koTimer <= 0 && hypot2(e.x - p.x, e.z - p.z) < 22,
      );
      if (target) {
        inp.aimAngle = Math.atan2(target.z - p.z, target.x - p.x);
        inp.specialPressed = true;
        return inp;
      }
    }

    let closestId: string | null = null;
    let closestDist = Infinity;
    for (let i = 0; i < teammates.length; i++) {
      const tm = teammates[i];
      const tmIsKeeper = teammates.length >= 3 && i === teammates.length - 1;
      if (tmIsKeeper) continue;
      const d = hypot2(b.x - tm.x, b.z - tm.z);
      if (d < closestDist) {
        closestDist = d;
        closestId = tm.id;
      }
    }

    let tx = b.x;
    let tz = b.z;
    const nearPickup = !isKeeper && !p.heldPickup
      ? this.pickups.find((pk) => pk.y < 1.5 && hypot2(pk.x - p.x, pk.z - p.z) < 12)
      : undefined;

    if (isKeeper) {
      const ballInBox = Math.abs(b.x - myGoalX) < 13.5 && Math.abs(b.z) < 10.5;
      if (ballInBox) {
        tx = b.x - goalDirX * 1.15;
        tz = b.z - goalDirZ * 1.15;
        if (ballDist < 2.35 && onAttackingSide && Math.cos(angleDiff(p.aim, goalAim)) > 0.35) {
          inp.aimAngle = goalAim;
          inp.kickPressed = true;
        }
      } else {
        tx = myGoalX + teamDir * 5.2;
        const gHalfZ = getGoalHalfZ(this.teamSize);
        tz = clamp(b.z * 0.45, -gHalfZ * 0.85, gHalfZ * 0.85);
      }
    } else if (nearPickup) {
      tx = nearPickup.x;
      tz = nearPickup.z;
    } else if (p.id === closestId || teammates.length <= 1) {
      // Approach slightly behind the ball along the goal line (looping around if on the wrong side so we never own-goal!)
      const aheadOfBall = (p.x - b.x) * goalDirX + (p.z - b.z) * goalDirZ;
      if (aheadOfBall > 0.2 && ballDist < 4.2) {
        const perpX = -goalDirZ;
        const perpZ = goalDirX;
        const side = (p.x - b.x) * perpX + (p.z - b.z) * perpZ >= 0 ? 1 : -1;
        tx = clamp(b.x - goalDirX * 1.2 + perpX * side * 2.2, -ARENA.halfW + 1.5, ARENA.halfW - 1.5);
        tz = clamp(b.z - goalDirZ * 1.2 + perpZ * side * 2.2, -ARENA.halfZ + 1.5, ARENA.halfZ - 1.5);
      } else {
        tx = clamp(b.x - goalDirX * 1.15, -ARENA.halfW + 1.2, ARENA.halfW - 1.2);
        tz = clamp(b.z - goalDirZ * 1.15, -ARENA.halfZ + 1.2, ARENA.halfZ - 1.2);
      }
      inp.sprintHeld = p.stamina > 45 && hypot2(tx - p.x, tz - p.z) > 8;
    } else {
      const wingSign = myIdx % 2 === 0 ? -1 : 1;
      tx = clamp(b.x + teamDir * 8.5, -ARENA.halfW + 7, ARENA.halfW - 7);
      tz = clamp(wingSign * 10.5 + (b.z > 0 ? -3.5 : 3.5), -ARENA.halfZ + 4, ARENA.halfZ - 4);
    }

    const mdx = tx - p.x;
    const mdz = tz - p.z;
    const md = hypot2(mdx, mdz);
    if (md > 0.5) {
      // Ease off speed right as chaser closes in behind the ball for a controlled first touch
      const approachThrottle = !isKeeper && p.id === closestId && ballDist < 2.8 && onAttackingSide ? 0.72 : 1.0;
      inp.moveX = (mdx / md) * approachThrottle;
      inp.moveZ = (mdz / md) * approachThrottle;
      inp.aimAngle = Math.atan2(mdz, mdx);
    } else {
      inp.aimAngle = Math.atan2(b.z - p.z, b.x - p.x);
    }

    // Use held shooting / melee power-ups smartly!
    if (p.heldPickup) {
      const enemy = this.players.find(
        (e) => e.team !== p.team && e.koTimer <= 0 && hypot2(e.x - p.x, e.z - p.z) < 16,
      );
      if ((p.heldPickup === 'zap_blaster' || p.heldPickup === 'rocket_launcher') && enemy && Math.random() < 0.04) {
        inp.aimAngle = Math.atan2(enemy.z - p.z, enemy.x - p.x);
        inp.brawlPressed = true;
      } else if ((p.heldPickup === 'bonk_hammer' || p.heldPickup === 'power_glove') && enemy && hypot2(enemy.x - p.x, enemy.z - p.z) < 4.5 && Math.random() < 0.07) {
        inp.aimAngle = Math.atan2(enemy.z - p.z, enemy.x - p.x);
        inp.brawlPressed = true;
      } else if (p.heldPickup === 'turbo_sprint' && Math.random() < 0.06) {
        inp.brawlPressed = true;
      } else if (p.heldPickup === 'magnet_ball' && hypot2(b.x - p.x, b.z - p.z) < 11 && Math.random() < 0.05) {
        inp.brawlPressed = true;
      } else if (p.heldPickup === 'banana_trap' && enemy && hypot2(enemy.x - p.x, enemy.z - p.z) < 5 && Math.random() < 0.05) {
        inp.brawlPressed = true;
      }
    }

    // Defenders slide-tackle opponents who are close to the ball (< 2.6u)
    const enemyNearBall = this.players.find(
      (e) =>
        e.team !== p.team &&
        e.koTimer <= 0 &&
        hypot2(e.x - b.x, e.z - b.z) < 2.6 &&
        hypot2(e.x - p.x, e.z - p.z) < 5.5,
    );
    if (enemyNearBall && p.tackleMeter >= this.tuning.slideCost && Math.random() < 0.025) {
      const tackAng = Math.atan2(enemyNearBall.z - p.z, enemyNearBall.x - p.x);
      inp.moveX = Math.cos(tackAng);
      inp.moveZ = Math.sin(tackAng);
      inp.aimAngle = tackAng;
      inp.dashPressed = true;
    }

    return inp;
  }

  public getSnapshot(consumeEvents = true): SimSnapshot {
    const events = consumeEvents ? this.pendingEvents.splice(0) : [...this.pendingEvents];
    return {
      tick: this.tick,
      phase: this.phase,
      phaseTimer: this.phaseTimer,
      round: this.round,
      roundClock: this.roundClock,
      overtime: this.overtime,
      teamSize: this.teamSize,
      biome: this.biome,
      chaos: this.chaos,
      roundWins: [this.roundWins[0], this.roundWins[1]],
      goals: [this.goals[0], this.goals[1]],
      lastRoundWinner: this.lastRoundWinner,
      lastWinReason: this.lastWinReason,
      ball: { ...this.ball },
      decoys: this.decoys.map((d) => ({ ...d })),
      bumpers: this.bumpers.map((b) => ({ ...b })),
      pickups: this.pickups.map((pk) => ({ ...pk })),
      traps: this.traps.map((tr) => ({ ...tr })),
      projectiles: this.projectiles.map((pr) => ({ ...pr })),
      beams: this.beams.map((bm) => ({ ...bm })),
      meteors: this.meteors.map((m) => ({ ...m })),
      destructibles: this.destructibles.map((ds) => ({ ...ds })),
      players: this.players.map((p) => ({ ...p, cards: [...p.cards] })),
      draftOptions: { ...this.draftOptions },
      draftPicked: { ...this.draftPicked },
      events,
    };
  }
}
