import type { Pool } from '@clinic/shared/db';
import { createServiceApp } from '@clinic/shared/http';
import type { Logger } from 'pino';
import { createDoctorsService } from './application/doctors.js';
import type { DoctorsConfig } from './config.js';
import { createDoctorsRouter } from './http/routes.js';
import { postgresDoctors } from './infrastructure/doctors.js';

export function createApp({ pool, cfg, logger }: { pool: Pool; cfg: DoctorsConfig; logger: Logger }) {
  const doctors = createDoctorsService(postgresDoctors(pool), cfg);
  return createServiceApp({ service: 'doctors-service', logger, router: createDoctorsRouter(doctors, cfg.jwtSecret) });
}
