import { Client, type Room } from 'colyseus.js';
import {
  DT,
  type BiomeId,
  type HatId,
  type HeroId,
  type PlayerInput,
  type SimEvent,
  type SimSnapshot,
  type Team,
  type TuningConfig,
} from '@bumper/shared';
import { GameSimulation } from '@bumper/sim';

export interface LobbyInfo {
  code: string;
  teamSize: number;
  biome: BiomeId;
  started: boolean;
  members: { id: string; name: string; team: Team; hero: HeroId; hat: HatId; isHost: boolean }[];
}

export class SessionController {
  public mode: 'demo' | 'offline' | 'online' = 'demo';
  public localPlayerId: string | null = null;
  public sim: GameSimulation = new GameSimulation(3, 'meadow');

  private room: Room | null = null;
  private onlineSnap: SimSnapshot | null = null;
  private onlineEvents: SimEvent[] = [];
  private accum = 0;

  public onLobbyUpdate?: (lobby: LobbyInfo, myId: string) => void;
  public onDisconnect?: (msg: string) => void;

  constructor() {
    this.startMenuDemo('meadow');
  }

  public startMenuDemo(biome: BiomeId): void {
    this.leaveOnline();
    this.mode = 'demo';
    this.localPlayerId = null;
    this.sim = new GameSimulation(3, biome);
    this.sim.initMatch([], 3, biome);
  }

  public startOfflineMatch(opts: {
    name: string;
    hero: HeroId;
    hat: HatId;
    teamSize: number;
    biome: BiomeId;
  }): void {
    this.leaveOnline();
    this.mode = 'offline';
    this.localPlayerId = 'local_you';
    this.sim = new GameSimulation(opts.teamSize, opts.biome);
    this.sim.initMatch(
      [
        {
          id: 'local_you',
          name: opts.name || 'Player',
          team: 0,
          hero: opts.hero,
          hat: opts.hat,
          isBot: false,
        },
      ],
      opts.teamSize,
      opts.biome,
    );
  }

  private getServerUrl(): string {
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    const host = location.hostname || 'localhost';
    return `${proto}://${host}:2567`;
  }

  public async createOnlineRoom(opts: {
    name: string;
    hero: HeroId;
    hat: HatId;
    teamSize: number;
    biome: BiomeId;
  }): Promise<void> {
    this.leaveOnline();
    const client = new Client(this.getServerUrl());
    const room = await client.create('arena', opts);
    this.bindRoom(room);
  }

  public async joinOnlineRoom(
    code: string,
    opts: { name: string; hero: HeroId; hat: HatId },
  ): Promise<void> {
    this.leaveOnline();
    const client = new Client(this.getServerUrl());
    const room = await client.joinById(code.toUpperCase().trim(), opts);
    this.bindRoom(room);
  }

  private bindRoom(room: Room): void {
    this.room = room;
    this.mode = 'online';
    this.localPlayerId = room.sessionId;
    this.onlineSnap = null;

    room.onMessage('welcome', (msg: { sessionId: string }) => {
      this.localPlayerId = msg.sessionId;
    });

    room.onMessage('lobby', (lobby: LobbyInfo) => {
      this.onLobbyUpdate?.(lobby, this.localPlayerId || room.sessionId);
    });

    room.onMessage('snap', (snap: SimSnapshot) => {
      if (snap.events?.length) this.onlineEvents.push(...snap.events);
      this.onlineSnap = snap;
    });

    room.onLeave(() => {
      if (this.mode === 'online') {
        this.room = null;
        this.onDisconnect?.('Disconnected from server.');
      }
    });
  }

  public sendSeatUpdate(data: { team?: Team; hero?: HeroId; hat?: HatId; name?: string }): void {
    this.room?.send('seat', data);
  }

  public startOnlineMatch(): void {
    this.room?.send('start');
  }

  public requestRematch(): void {
    if (this.mode === 'online') {
      this.room?.send('rematch');
    } else if (this.mode === 'offline') {
      const me = this.sim.players.find((p) => p.id === this.localPlayerId);
      this.startOfflineMatch({
        name: me?.name ?? 'Player',
        hero: me?.hero ?? 'blaze',
        hat: me?.hat ?? 'default',
        teamSize: this.sim.teamSize,
        biome: this.sim.biome,
      });
    }
  }

  public sendInput(input: PlayerInput): void {
    if (this.mode === 'offline' && this.localPlayerId) {
      this.sim.setInput(this.localPlayerId, input);
    } else if (this.mode === 'online' && this.room) {
      this.room.send('input', input);
    }
  }

  public pickDraft(cardId: string): void {
    if (this.mode === 'offline' && this.localPlayerId) {
      this.sim.pickDraftCard(this.localPlayerId, cardId);
    } else if (this.mode === 'online' && this.room) {
      this.room.send('draft', { cardId });
    }
  }

  public sendPing(text: string): void {
    if (this.mode === 'offline' && this.localPlayerId) {
      this.sim.triggerPing(this.localPlayerId, text);
    } else if (this.mode === 'online' && this.room) {
      this.room.send('ping', { text });
    }
  }

  public applyTuning(patch: Partial<TuningConfig>): void {
    Object.assign(this.sim.tuning, patch);
    if (this.mode === 'online' && this.room) {
      this.room.send('tuning', patch);
    }
  }

  public leaveOnline(): void {
    if (this.room) {
      this.room.leave();
      this.room = null;
    }
    this.onlineSnap = null;
    this.onlineEvents = [];
  }

  public stepAndGetSnapshot(dt: number): { snap: SimSnapshot | null; events: SimEvent[] } {
    if (this.mode === 'online') {
      const events = this.onlineEvents.splice(0);
      return { snap: this.onlineSnap, events };
    }

    this.accum += Math.min(0.05, dt);
    const allEvents: SimEvent[] = [];
    while (this.accum >= DT) {
      this.sim.step(DT);
      this.accum -= DT;
      const snapStep = this.sim.getSnapshot(true);
      if (snapStep.events.length) allEvents.push(...snapStep.events);
    }
    return { snap: this.sim.getSnapshot(false), events: allEvents };
  }
}
