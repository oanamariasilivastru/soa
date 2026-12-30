import { authenticate, authorize } from '@clinic/shared/auth';
import { Router } from 'express';
import { z } from 'zod';
import type { AppointmentsService } from '../application/appointments.js';

const status = z.enum(['BOOKED', 'CANCELLED']).optional();
const createSchema = z.object({
  doctorId: z.uuid(),
  start: z.iso.datetime({ offset: true }),
  reason: z.string().trim().max(500).optional().default(''),
});
const mineQuery = z.object({ status });
const adminQuery = z.object({
  status,
  doctorId: z.uuid().optional(),
  limit: z.coerce.number().int().min(1).max(500).optional().default(200),
});
const bookedQuery = z.object({
  doctorId: z.uuid(),
  from: z.iso.datetime({ offset: true }),
  to: z.iso.datetime({ offset: true }),
});
const idSchema = z.uuid();

export function createAppointmentsRouter(appointments: AppointmentsService, jwtSecret: string): Router {
  const router = Router();
  const requireAuth = authenticate(jwtSecret);

  router.post('/appointments', requireAuth, authorize('PATIENT'), async (req, res) => {
    const created = await appointments.book(req.user!, createSchema.parse(req.body), String(req.id));
    res.status(201).location(`/appointments/${created.id}`).json(created);
  });

  router.get('/appointments/me', requireAuth, authorize('PATIENT', 'DOCTOR'), async (req, res) => {
    res.json(await appointments.mine(req.user!, mineQuery.parse(req.query).status));
  });

  // Internal availability lookup: time ranges only, never patient details.
  router.get('/appointments/booked', async (req, res) => {
    res.json(await appointments.booked(bookedQuery.parse(req.query)));
  });

  router.get('/appointments', requireAuth, authorize('ADMIN'), async (req, res) => {
    res.json(await appointments.list(adminQuery.parse(req.query)));
  });

  router.get('/appointments/:id', requireAuth, async (req, res) => {
    res.json(await appointments.get(idSchema.parse(req.params.id), req.user!));
  });

  router.patch('/appointments/:id/cancel', requireAuth, async (req, res) => {
    res.json(await appointments.cancel(idSchema.parse(req.params.id), req.user!));
  });

  return router;
}
