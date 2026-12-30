import { openDatabase } from '@clinic/shared/db';
import { connectKafka } from '@clinic/shared/kafka';
import { Emitter } from '@socket.io/redis-emitter';
import { Redis } from 'ioredis';
import { pino } from 'pino';
import { createApp } from './app.js';
import { createNotificationService } from './application/notifications.js';
import { loadConfig } from './config.js';
import { createEmailOutbox } from './infrastructure/email-outbox.js';
import { startEventConsumer } from './infrastructure/events.js';
import { postgresNotifications } from './infrastructure/notifications.js';
import { RabbitPublisher } from './infrastructure/rabbitmq.js';
import { startReminderJob } from './infrastructure/reminders.js';
import { SCHEMA } from './infrastructure/schema.js';

const logger = pino({ name: 'notification-service', level: process.env.LOG_LEVEL ?? 'info' });

async function main() {
  const cfg = loadConfig();
  const pool = await openDatabase(cfg.databaseUrl, 4004, SCHEMA, logger);

  // Redis: Socket.IO emitter -> live notifications through the gateway replicas.
  const redis = new Redis(cfg.redisUrl);
  redis.on('error', (err) => logger.error({ err }, 'Redis error'));
  const emitter = new Emitter(redis);

  // RabbitMQ: declare the e-mail topology up front (the FaaS trigger requires the queue to exist).
  const rabbit = new RabbitPublisher(cfg.rabbitmqUrl, logger);
  await rabbit.getChannel();
  const emailRelay = createEmailOutbox(pool, rabbit, logger, cfg.outboxPollMs);
  emailRelay.start();
  const notifications = createNotificationService({
    repository: postgresNotifications(pool),
    timezone: cfg.timezone,
    reminderLeadMinutes: cfg.reminderLeadMinutes,
    push: (userId, notification) => emitter.to(`user:${userId}`).emit('notification', notification),
    onEmailQueued: emailRelay.kick,
  });

  const kafka = await connectKafka(`notification-service-${cfg.instanceId}`, cfg, logger);
  const consumer = await startEventConsumer({
    kafka,
    topic: cfg.eventsTopic,
    groupId: cfg.consumerGroup,
    handle: notifications.handle,
    logger,
  });

  const stopReminders = startReminderJob(cfg, notifications.sendDueReminders, logger);

  const server = createApp({ notifications, jwtSecret: cfg.jwtSecret, logger }).listen(cfg.port, () => {
    logger.info({ port: cfg.port, topic: cfg.eventsTopic, group: cfg.consumerGroup }, 'notification-service listening');
  });

  const shutdown = () => {
    logger.info('Shutting down');
    stopReminders();
    emailRelay.stop();
    server.close(
      () =>
        void Promise.allSettled([consumer.disconnect(), rabbit.close(), pool.end(), redis.quit()]).finally(() => process.exit(0)),
    );
    setTimeout(() => process.exit(1), 8000).unref();
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

main().catch((err) => {
  logger.fatal({ err }, 'Failed to start');
  process.exit(1);
});
