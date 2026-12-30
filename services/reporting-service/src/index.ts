import { connectKafka } from '@clinic/shared/kafka';
import { Emitter } from '@socket.io/redis-emitter';
import { Redis } from 'ioredis';
import { pino } from 'pino';
import { createApp } from './app.js';
import { ReportProjection, type ReportSummary } from './application/projection.js';
import { loadConfig } from './config.js';
import { startReplay } from './infrastructure/stream.js';

const logger = pino({ name: 'reporting-service', level: process.env.LOG_LEVEL ?? 'info' });

async function main() {
  const cfg = loadConfig();
  const projection = new ReportProjection();
  let groupId = '(starting)';
  const summary = (): ReportSummary => {
    const report = projection.summary(cfg.timezone);
    return { ...report, stream: { ...report.stream, topic: cfg.eventsTopic, consumerGroup: groupId } };
  };

  const redis = new Redis(cfg.redisUrl);
  redis.on('error', (err) => logger.error({ err }, 'Redis error'));
  const emitter = new Emitter(redis);

  // Coalesce bursts (e.g. during replay) into one live update for the admin dashboard.
  let pending: NodeJS.Timeout | undefined;
  const broadcast = () => {
    pending ??= setTimeout(() => {
      pending = undefined;
      emitter.to('role:ADMIN').emit('stats', summary());
    }, 300);
  };

  const server = createApp({ jwtSecret: cfg.jwtSecret, summary, logger }).listen(cfg.port, () => {
    logger.info({ port: cfg.port }, 'reporting-service listening');
  });

  const kafka = await connectKafka(`reporting-service-${cfg.instanceId}`, cfg, logger);
  const replay = await startReplay({
    kafka,
    topic: cfg.eventsTopic,
    instanceId: cfg.instanceId,
    onEvent(event, position) {
      if (projection.apply(event, position)) broadcast();
    },
    logger,
  });
  groupId = replay.groupId;

  const shutdown = () => {
    logger.info('Shutting down');
    server.close(() => void Promise.allSettled([replay.consumer.disconnect(), redis.quit()]).finally(() => process.exit(0)));
    setTimeout(() => process.exit(1), 8000).unref();
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

main().catch((err) => {
  logger.fatal({ err }, 'Failed to start');
  process.exit(1);
});
