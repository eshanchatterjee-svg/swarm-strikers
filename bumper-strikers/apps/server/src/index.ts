import http from 'http';
import express from 'express';
import cors from 'cors';
import { Server } from 'colyseus';
import { WebSocketTransport } from '@colyseus/ws-transport';
import { ArenaRoom } from './ArenaRoom.js';

const PORT = Number(process.env.PORT || 2567);

const app = express();
app.use(cors());
app.get('/health', (_req, res) => {
  res.json({ ok: true, game: 'bumper-strikers' });
});

const server = http.createServer(app);
const gameServer = new Server({
  transport: new WebSocketTransport({ server }),
});

gameServer.define('arena', ArenaRoom);

gameServer.listen(PORT).then(() => {
  console.log(`[Bumper Strikers Server] Colyseus listening on ws://localhost:${PORT}`);
});
