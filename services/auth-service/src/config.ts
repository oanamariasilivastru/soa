import { required, requiredJwtSecret } from '@clinic/shared/config';

export interface AuthConfig {
  port: number;
  databaseUrl: string;
  jwtSecret: string;
  jwtExpiresInSeconds: number;
  bcryptRounds: number;
  seedDemoData: boolean;
  demoPassword: string;
}

export function loadConfig(): AuthConfig {
  const jwtSecret = requiredJwtSecret();
  return {
    port: Number(process.env.PORT ?? 4001),
    databaseUrl: required('DATABASE_URL'),
    jwtSecret,
    jwtExpiresInSeconds: Number(process.env.JWT_EXPIRES_IN_SECONDS ?? 3600),
    bcryptRounds: Number(process.env.BCRYPT_ROUNDS ?? 10),
    seedDemoData: (process.env.SEED_DEMO_DATA ?? 'false') === 'true',
    demoPassword: process.env.DEMO_PASSWORD ?? '',
  };
}
