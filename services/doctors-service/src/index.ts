import { openDatabase } from '@clinic/shared/db';
import { pino } from 'pino';
import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { SCHEMA, SEED_DOCTORS, seedDemoDoctors } from './infrastructure/schema.js';

const logger = pino({ name: 'doctors-service', level: process.env.LOG_LEVEL ?? 'info' });

async function main() {
  const cfg = loadConfig();
  const pool = await openDatabase(cfg.databaseUrl, 4002, SCHEMA, logger);
  if (cfg.seedDemoData) {
    await seedDemoDoctors(pool);
    logger.info({ count: SEED_DOCTORS.length }, 'Demo doctors ensured');
  }

  const server = createApp({ pool, cfg, logger }).listen(cfg.port, () => {
    logger.info({ port: cfg.port, timezone: cfg.timezone }, 'doctors-service listening');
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
