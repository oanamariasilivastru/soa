import { openDatabase } from '@clinic/shared/db';
import { connectKafka } from '@clinic/shared/kafka';
import { Partitioners } from 'kafkajs';
import { pino } from 'pino';
import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { createAppointmentOutbox } from './infrastructure/outbox.js';
import { SCHEMA } from './infrastructure/schema.js';

const logger = pino({ name: 'appointments-service', level: process.env.LOG_LEVEL ?? 'info' });

async function main() {
  const cfg = loadConfig();
  const pool = await openDatabase(cfg.databaseUrl, 4003, SCHEMA, logger);
  const kafka = await connectKafka('appointments-service', cfg, logger);
  const producer = kafka.producer({ createPartitioner: Partitioners.DefaultPartitioner, allowAutoTopicCreation: false });
  await producer.connect();

  const outbox = createAppointmentOutbox(pool, producer, cfg.eventsTopic, logger, cfg.outboxPollMs);
  outbox.start();

  const server = createApp({ pool, cfg, outbox, logger }).listen(cfg.port, () => {
    logger.info({ port: cfg.port, topic: cfg.eventsTopic }, 'appointments-service listening');
  });

  const shutdown = () => {
    logger.info('Shutting down');
    outbox.stop();
    server.close(() => void Promise.allSettled([pool.end(), producer.disconnect()]).finally(() => process.exit(0)));
    setTimeout(() => process.exit(1), 5000).unref();
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

main().catch((err) => {
  logger.fatal({ err }, 'Failed to start');
  process.exit(1);
});
