import http from 'node:http';
import { pino } from 'pino';
import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { attachRealtime } from './infrastructure/realtime.js';

const logger = pino({ name: 'gateway', level: process.env.LOG_LEVEL ?? 'info' });

function main() {
  const cfg = loadConfig();
  const server = http.createServer(createApp(cfg, logger));
  // Longer than nginx's upstream keepalive (60s), so nginx never reuses a connection Node already closed.
  server.keepAliveTimeout = 65_000;
  server.headersTimeout = 66_000;

  const realtime = attachRealtime(server, cfg, logger);
  server.listen(cfg.port, () => logger.info({ port: cfg.port, instance: cfg.instanceId }, 'gateway listening'));

  const shutdown = () => {
    logger.info('Shutting down');
    void realtime.close().finally(() => process.exit(0));
    setTimeout(() => process.exit(1), 5000).unref();
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

try {
  main();
} catch (err) {
  logger.fatal({ err }, 'Failed to start');
  process.exit(1);
}
