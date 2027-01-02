import { Room, type Client } from 'colyseus';
import {
  type BiomeId,
  type HatId,
  type HeroId,
  type PlayerInput,
  type SimEvent,
  type Team,
  type TuningConfig,
} from '@bumper/shared';
import { GameSimulation, type SeatConfig } from '@bumper/sim';

interface LobbyMember {
  id: string;
  name: string;
  team: Team;
  hero: HeroId;
  hat: HatId;
  isHost: boolean;
}

export interface LobbyStateMsg {
  code: string;
  teamSize: number;
  biome: BiomeId;
  started: boolean;
  members: LobbyMember[];
}

function makeRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 4; i++) out += chars[Math.floor(Math.random() * chars.length)];
  return out;
}

export class ArenaRoom extends Room {
  public maxClients = 8;
  private sim: GameSimulation | null = null;
  private members = new Map<string, LobbyMember>();
  private teamSize = 3;
  private biome: BiomeId = 'meadow';
  private started = false;
  private snapCounter = 0;
  private queuedEvents: SimEvent[] = [];

  onCreate(options: { teamSize?: number; biome?: BiomeId }): void {
    this.roomId = makeRoomCode();
    this.teamSize = options.teamSize ?? 3;
    this.biome = options.biome ?? 'meadow';
    this.setMetadata({ code: this.roomId });

    this.onMessage('seat', (client, data: Partial<LobbyMember>) => {
      const m = this.members.get(client.sessionId);
      if (!m || this.started) return;
      if (data.name) m.name = String(data.name).slice(0, 12);
      if (data.team === 0 || data.team === 1) m.team = data.team;
      if (data.hero) m.hero = data.hero;
      if (data.hat) m.hat = data.hat;
      this.broadcastLobby();
    });

    this.onMessage('room_cfg', (client, data: { teamSize?: number; biome?: BiomeId }) => {
      const m = this.members.get(client.sessionId);
      if (!m?.isHost || this.started) return;
      if (data.teamSize && data.teamSize >= 1 && data.teamSize <= 4) this.teamSize = data.teamSize;
      if (data.biome) this.biome = data.biome;
      this.broadcastLobby();
    });

    this.onMessage('start', (client) => {
      const m = this.members.get(client.sessionId);
      if (!m?.isHost || this.started) return;
      this.startMatch();
    });

    this.onMessage('rematch', (client) => {
      const m = this.members.get(client.sessionId);
      if (!m?.isHost) return;
      this.startMatch();
    });

    this.onMessage('input', (client, input: PlayerInput) => {
      if (!this.sim || !this.started) return;
      this.sim.setInput(client.sessionId, input);
    });

    this.onMessage('draft', (client, data: { cardId: string }) => {
      if (!this.sim || !this.started) return;
      this.sim.pickDraftCard(client.sessionId, data.cardId);
    });

    this.onMessage('ping', (client, data: { text: string }) => {
      if (!this.sim || !this.started) return;
      this.sim.triggerPing(client.sessionId, String(data.text).slice(0, 18));
    });

    this.onMessage('tuning', (client, patch: Partial<TuningConfig>) => {
      const m = this.members.get(client.sessionId);
      if (!m?.isHost || !this.sim) return;
      Object.assign(this.sim.tuning, patch);
    });

    this.setSimulationInterval((deltaMs) => {
      if (!this.sim || !this.started) return;
      const dt = Math.min(0.05, deltaMs / 1000);
      this.sim.step(dt);
      const snap = this.sim.getSnapshot(true);
      if (snap.events.length > 0) this.queuedEvents.push(...snap.events);
      this.snapCounter++;
      if (this.snapCounter % 2 === 0) {
        snap.events = this.queuedEvents.splice(0);
        this.broadcast('snap', snap);
      }
    }, 1000 / 60);
  }

  onJoin(client: Client, options: { name?: string; hero?: HeroId; hat?: HatId }): void {
    const isHost = this.members.size === 0;
    // Auto-balance team assignment
    let c0 = 0;
    let c1 = 0;
    for (const m of this.members.values()) {
      if (m.team === 0) c0++;
      else c1++;
    }
    const team: Team = c0 <= c1 ? 0 : 1;
    this.members.set(client.sessionId, {
      id: client.sessionId,
      name: (options.name || `Player ${this.members.size + 1}`).slice(0, 12),
      team,
      hero: options.hero || 'blaze',
      hat: options.hat || 'default',
      isHost,
    });
    client.send('welcome', { sessionId: client.sessionId, code: this.roomId });
    this.broadcastLobby();
  }

  onLeave(client: Client): void {
    const wasHost = this.members.get(client.sessionId)?.isHost ?? false;
    this.members.delete(client.sessionId);

    // Promote next connected player to host
    if (wasHost && this.members.size > 0) {
      const next = this.members.values().next().value;
      if (next) next.isHost = true;
    }

    // If match is live, hand seat over to AI bot seamlessly!
    if (this.sim && this.started) {
      const p = this.sim.players.find((pl) => pl.id === client.sessionId);
      if (p) {
        p.isBot = true;
        p.name = `${p.name} (BOT)`;
      }
    }

    this.broadcastLobby();
  }

  private startMatch(): void {
    this.started = true;
    this.sim = new GameSimulation(this.teamSize, this.biome);
    const seats: SeatConfig[] = Array.from(this.members.values()).map((m) => ({
      id: m.id,
      name: m.name,
      team: m.team,
      hero: m.hero,
      hat: m.hat,
      isBot: false,
    }));
    this.sim.initMatch(seats, this.teamSize, this.biome);
    this.queuedEvents = [];
    this.broadcastLobby();
    this.broadcast('snap', this.sim.getSnapshot(true));
  }

  private broadcastLobby(): void {
    const msg: LobbyStateMsg = {
      code: this.roomId,
      teamSize: this.teamSize,
      biome: this.biome,
      started: this.started,
      members: Array.from(this.members.values()),
    };
    this.broadcast('lobby', msg);
  }
}
