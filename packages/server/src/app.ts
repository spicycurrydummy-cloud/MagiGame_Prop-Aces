import fs from 'node:fs';
import path from 'node:path';
import fastifyStatic from '@fastify/static';
import fastifyWebsocket from '@fastify/websocket';
import Fastify from 'fastify';
import { CLIENT_TYPES, type ClientMessage, type Health, type PortalMe, type Records } from '@prop-aces/shared';
import { createCommenter, type Commenter } from './comment.ts';
import { config } from './config.ts';
import { openDb, type Db } from './db.ts';
import { chatJsonText, llmAvailable } from './llm/ollama.ts';
import { LlmQueue } from './llm/queue.ts';
import { portalUser } from './portal.ts';
import { createRooms } from './room/rooms.ts';
import type { Socket } from './room/room.ts';

const TYPES = new Set<string>(CLIENT_TYPES);
const MAX_MESSAGE_BYTES = 512;

export interface AppOptions {
  logger?: boolean;
  llmAvailable?: () => Promise<boolean>;
  /** テストでは偽のポータル問い合わせを差し込む */
  portal?: typeof portalUser;
  /** テストでは、LLM を呼ばないひとことを差し込む */
  commenter?: Commenter;
  db?: Db;
  duration?: number;
}

export function buildApp(opts: AppOptions = {}) {
  const app = Fastify({ logger: opts.logger ?? false });
  const available = opts.llmAvailable ?? llmAvailable;
  const lookupPortal = opts.portal ?? portalUser;
  const db = opts.db ?? openDb(path.join(config.dataDir, 'prop-aces.db'));
  const commenter = opts.commenter ?? createCommenter({ queue: new LlmQueue(config.llmConcurrency), llm: chatJsonText });
  const rooms = createRooms({ commenter, db, duration: opts.duration ?? config.gameSeconds });

  app.register(fastifyWebsocket, { options: { maxPayload: MAX_MESSAGE_BYTES } });

  app.setErrorHandler((err: Error & { statusCode?: number }, _req, reply) => {
    const status = err.statusCode && err.statusCode < 500 ? err.statusCode : 400;
    reply.status(status).send({ error: err.message });
  });

  app.get('/api/health', async (): Promise<Health> => ({ llm: await available(), model: config.llmModel }));

  // ゲームラボで入っている人は、その名前を最初から使う。戦績は uid（ゲストからアカウントに変えても変わらない）で見分ける
  app.get('/api/portal/me', async (req): Promise<PortalMe> => {
    const u = await lookupPortal(req.headers.cookie);
    return u ? { kind: u.kind, name: u.name } : { kind: 'none' };
  });

  // ポータルが「遊んでいる人がいるか」を見る（部屋があるあいだは止めない）
  app.get('/api/portal/activity', async () => {
    const list = rooms.list();
    return { active: list.length > 0, rooms: list.length, players: list.reduce((n, r) => n + r.players, 0) };
  });

  app.get('/api/records', async (req): Promise<Records> => {
    const u = await lookupPortal(req.headers.cookie);
    return db.records(u?.uid ?? null);
  });
  app.post('/api/rooms', async (req) => {
    const u = await lookupPortal(req.headers.cookie);
    return rooms.create((req.body as { name?: unknown } | null)?.name || u?.name, u?.uid);
  });
  app.post('/api/rooms/:code/join', async (req) => {
    const u = await lookupPortal(req.headers.cookie);
    return rooms.join((req.params as { code: string }).code, (req.body as { name?: unknown } | null)?.name || u?.name, u?.uid);
  });

  app.register(async (scope) => {
    scope.get('/ws', { websocket: true }, (ws, req) => {
      const q = req.query as Record<string, string | undefined>;
      const room = rooms.get(q.code ?? '');
      const playerId = q.playerId ?? '';
      const socket: Socket = {
        send: (msg) => {
          if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(msg));
        },
        close: () => ws.close(),
      };
      if (!room || !room.attach(playerId, q.key ?? '', socket)) {
        socket.send({ t: 'closed', reason: '部屋にもどれませんでした。もう一度入りなおしてください' });
        ws.close();
        return;
      }
      ws.on('message', (data: unknown) => {
        let msg: ClientMessage;
        try {
          msg = JSON.parse(String(data)) as ClientMessage;
        } catch {
          return;
        }
        if (msg && typeof msg === 'object' && TYPES.has((msg as { t?: string }).t ?? '')) room.handle(playerId, msg);
      });
      ws.on('close', () => room.detach(playerId, socket));
    });
  });

  // ビルドずみの画面を配る（開発中は Vite が配るので無くてもよい）
  if (fs.existsSync(config.clientDist)) {
    app.register(fastifyStatic, { root: config.clientDist });
    app.setNotFoundHandler((req, reply) => {
      if (req.url.startsWith('/api') || req.url.startsWith('/ws')) return reply.status(404).send({ error: 'not found' });
      return reply.sendFile('index.html');
    });
  }

  app.addHook('onClose', async () => {
    rooms.closeAll('サーバを止めました');
    if (!opts.db) db.close();
  });
  return { app, rooms };
}
