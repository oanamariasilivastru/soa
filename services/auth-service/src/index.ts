import { openDatabase } from '@clinic/shared/db';
import bcrypt from 'bcryptjs';
import { pino } from 'pino';
import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { SCHEMA, SEED_USERS, seedDemoUsers } from './infrastructure/schema.js';

const logger = pino({ name: 'auth-service', level: process.env.LOG_LEVEL ?? 'info' });

async function main() {
  const cfg = loadConfig();
  const pool = await openDatabase(cfg.databaseUrl, 4001, SCHEMA, logger);
  if (cfg.seedDemoData) {
    if (cfg.demoPassword) {
      await seedDemoUsers(pool, await bcrypt.hash(cfg.demoPassword, cfg.bcryptRounds));
      logger.info({ count: SEED_USERS.length }, 'Demo users ensured');
    } else {
      logger.warn('SEED_DEMO_DATA is on but DEMO_PASSWORD is empty - skipping demo users');
    }
  }

  const server = createApp({ pool, cfg, logger }).listen(cfg.port, () => {
    logger.info({ port: cfg.port }, 'auth-service listening');
  });

  const shutdown = () => {
    logger.info('Shutting down');
    server.close(() => void pool.end().finally(() => process.exit(0)));
    setTimeout(() => process.exit(1), 5000).unref();
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

main().catch((err) => {
  logger.fatal({ err }, 'Failed to start');
  process.exit(1);
});
