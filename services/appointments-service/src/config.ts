import { required } from '@clinic/shared/config';

export interface AppointmentsConfig {
  port: number;
  databaseUrl: string;
  jwtSecret: string;
  doctorsServiceUrl: string;
  kafkaBrokers: string[];
  eventsTopic: string;
  topicPartitions: number;
  outboxPollMs: number;
  requestTimeoutMs: number;
}

export function loadConfig(): AppointmentsConfig {
  return {
    port: Number(process.env.PORT ?? 4003),
    databaseUrl: required('DATABASE_URL'),
    jwtSecret: required('JWT_SECRET'),
    doctorsServiceUrl: required('DOCTORS_SERVICE_URL'),
    kafkaBrokers: required('KAFKA_BROKERS').split(','),
    eventsTopic: process.env.EVENTS_TOPIC ?? 'appointments.events',
    topicPartitions: Number(process.env.EVENTS_TOPIC_PARTITIONS ?? 3),
    outboxPollMs: Number(process.env.OUTBOX_POLL_MS ?? 1000),
    requestTimeoutMs: Number(process.env.REQUEST_TIMEOUT_MS ?? 3000),
  };
}
