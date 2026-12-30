import type { Server as HttpServer } from 'node:http';
import { verifyExpiringToken } from '@clinic/shared/auth';
import { createAdapter } from '@socket.io/redis-adapter';
import { Redis } from 'ioredis';
import type { Logger } from 'pino';
import { Server } from 'socket.io';
import type { GatewayConfig } from '../config.js';

const MAX_TIMER_MS = 2_147_483_647;

/**
 * Scalable WebSockets: every gateway replica runs a Socket.IO server connected to Redis.
 * An event emitted to a room (by any replica or by notification-service via the Redis emitter)
 * reaches the user no matter which replica their WebSocket is connected to.
 */
export function attachRealtime(httpServer: HttpServer, cfg: GatewayConfig, logger: Logger) {
  const pubClient = new Redis(cfg.redisUrl);
  const subClient = pubClient.duplicate();
  for (const client of [pubClient, subClient]) client.on('error', (err) => logger.error({ err }, 'Redis error'));

  const io = new Server(httpServer, {
    path: '/socket.io',
    // WebSocket only: without HTTP long-polling the load balancer needs no sticky sessions.
    transports: ['websocket'],
    serveClient: true,
  });
  io.adapter(createAdapter(pubClient, subClient));

  // The WebSocket handshake is authenticated with the same JWT as the REST API.
  io.use((socket, next) => {
    const token: unknown = socket.handshake.auth?.token;
    if (typeof token !== 'string') return next(new Error('unauthorized'));
    try {
      socket.data.user = verifyExpiringToken(token, cfg.jwtSecret);
      next();
    } catch {
      next(new Error('unauthorized'));
    }
  });

  io.on('connection', (socket) => {
    const user: ReturnType<typeof verifyExpiringToken> = socket.data.user;
    // Personal room (notifications) + role room (e.g. live statistics for all admins).
    void socket.join([`user:${user.id}`, `role:${user.role}`]);
    socket.emit('welcome', { instance: cfg.instanceId, user: { id: user.id, name: user.name, role: user.role } });

    // Drop the connection when the token expires; the client reconnects with a fresh token.
    const expiry = setTimeout(() => socket.disconnect(true), Math.min(Math.max(0, user.expiresAt - Date.now()), MAX_TIMER_MS));
    socket.on('disconnect', () => clearTimeout(expiry));
    logger.info({ userId: user.id, role: user.role }, 'WebSocket connected');
  });

  return {
    io,
    async close() {
      await io.close();
      await Promise.allSettled([pubClient.quit(), subClient.quit()]);
    },
  };
}
