import type { Pool } from '@clinic/shared/db';
import { createServiceApp } from '@clinic/shared/http';
import type { Logger } from 'pino';
import { createAuthService } from './application/auth.js';
import type { AuthConfig } from './config.js';
import { createAuthRouter } from './http/routes.js';
import { createCredentials } from './infrastructure/credentials.js';
import { postgresUsers } from './infrastructure/users.js';

export function createApp({ pool, cfg, logger }: { pool: Pool; cfg: AuthConfig; logger: Logger }) {
  const auth = createAuthService(postgresUsers(pool), createCredentials(cfg));
  return createServiceApp({ service: 'auth-service', logger, router: createAuthRouter(auth, cfg.jwtSecret) });
}
