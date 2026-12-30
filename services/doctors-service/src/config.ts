import { required } from '@clinic/shared/config';

export interface DoctorsConfig {
  port: number;
  databaseUrl: string;
  jwtSecret: string;
  timezone: string;
  maxDaysAhead: number;
  seedDemoData: boolean;
}

export function loadConfig(): DoctorsConfig {
  return {
    port: Number(process.env.PORT ?? 4002),
    databaseUrl: required('DATABASE_URL'),
    jwtSecret: required('JWT_SECRET'),
    timezone: process.env.CLINIC_TIMEZONE ?? 'Europe/Bucharest',
    maxDaysAhead: Number(process.env.MAX_DAYS_AHEAD ?? 60),
    seedDemoData: (process.env.SEED_DEMO_DATA ?? 'false') === 'true',
  };
}
