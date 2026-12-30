import { hostname } from 'node:os';
import { required } from '@clinic/shared/config';

export interface ReportingConfig {
  port: number;
  jwtSecret: string;
  redisUrl: string;
  kafkaBrokers: string[];
  eventsTopic: string;
  topicPartitions: number;
  instanceId: string;
  timezone: string;
}

export function loadConfig(): ReportingConfig {
  return {
    port: Number(process.env.PORT ?? 4005),
    jwtSecret: required('JWT_SECRET'),
    redisUrl: required('REDIS_URL'),
    kafkaBrokers: required('KAFKA_BROKERS').split(','),
    eventsTopic: process.env.EVENTS_TOPIC ?? 'appointments.events',
    topicPartitions: Number(process.env.EVENTS_TOPIC_PARTITIONS ?? 3),
    instanceId: process.env.INSTANCE_ID ?? hostname(),
    timezone: process.env.CLINIC_TIMEZONE ?? 'Europe/Bucharest',
  };
}
