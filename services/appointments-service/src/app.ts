import type { Pool } from '@clinic/shared/db';
import { createServiceApp } from '@clinic/shared/http';
import type { OutboxRelay } from '@clinic/shared/outbox';
import type { Logger } from 'pino';
import { createAppointmentsService } from './application/appointments.js';
import type { AppointmentsConfig } from './config.js';
import { createAppointmentsRouter } from './http/routes.js';
import { postgresAppointments } from './infrastructure/appointments.js';
import { validateSlot } from './infrastructure/doctors-client.js';

export function createApp(deps: { pool: Pool; cfg: AppointmentsConfig; outbox: Pick<OutboxRelay, 'kick'>; logger: Logger }) {
  const { pool, cfg, outbox, logger } = deps;
  const appointments = createAppointmentsService({
    repository: postgresAppointments(pool),
    validateSlot: (doctorId, start, requestId) =>
      validateSlot(cfg.doctorsServiceUrl, doctorId, start, requestId, cfg.requestTimeoutMs),
    onCommitted: () => outbox.kick(),
  });
  return createServiceApp({
    service: 'appointments-service',
    logger,
    router: createAppointmentsRouter(appointments, cfg.jwtSecret),
  });
}
