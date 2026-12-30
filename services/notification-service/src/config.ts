import { hostname } from 'node:os';
import { required } from '@clinic/shared/config';

export interface NotificationConfig {
  port: number;
  databaseUrl: string;
  jwtSecret: string;
  redisUrl: string;
  kafkaBrokers: string[];
  eventsTopic: string;
  topicPartitions: number;
  consumerGroup: string;
  rabbitmq: string | { hostname: string; username: string; password: string };
  instanceId: string;
  timezone: string;
  reminderLeadMinutes: number;
  reminderCron: string;
  outboxPollMs: number;
}

export function loadConfig(): NotificationConfig {
  return {
    port: Number(process.env.PORT ?? 4004),
    databaseUrl: required('DATABASE_URL'),
    jwtSecret: required('JWT_SECRET'),
    redisUrl: required('REDIS_URL'),
    kafkaBrokers: required('KAFKA_BROKERS').split(','),
    eventsTopic: process.env.EVENTS_TOPIC ?? 'appointments.events',
    topicPartitions: Number(process.env.EVENTS_TOPIC_PARTITIONS ?? 3),
    consumerGroup: process.env.CONSUMER_GROUP ?? 'notification-service',
    rabbitmq: process.env.RABBITMQ_URL || {
      hostname: required('RABBITMQ_HOST'),
      username: required('RABBITMQ_USER'),
      password: required('RABBITMQ_PASSWORD'),
    },
    instanceId: process.env.INSTANCE_ID ?? hostname(),
    timezone: process.env.CLINIC_TIMEZONE ?? 'Europe/Bucharest',
    reminderLeadMinutes: Number(process.env.REMINDER_LEAD_MINUTES ?? 1440),
    reminderCron: process.env.REMINDER_CRON ?? '*/15 * * * * *',
    outboxPollMs: Number(process.env.OUTBOX_POLL_MS ?? 2000),
  };
}
