import { authenticate, authorize } from '@clinic/shared/auth';
import { Router } from 'express';
import { z } from 'zod';
import type { DoctorsService } from '../application/doctors.js';

const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Expected HH:MM');
const scheduleSchema = z
  .object({
    workingDays: z
      .array(z.number().int().min(1).max(7))
      .min(1)
      .max(7)
      .transform((days) => [...new Set(days)].sort((a, b) => a - b)),
    dayStart: hhmm,
    dayEnd: hhmm,
    slotMinutes: z.number().int().min(10).max(240),
  })
  .refine((s) => s.dayStart < s.dayEnd, { message: 'dayStart must be before dayEnd', path: ['dayEnd'] });

const createDoctorSchema = z.object({
  userId: z.uuid(),
  name: z.string().trim().min(2).max(100),
  specialty: z.string().trim().min(2).max(60),
  bio: z.string().trim().max(500).optional().default(''),
  schedule: scheduleSchema.optional(),
});

const idSchema = z.uuid();
const listQuery = z.object({ specialty: z.string().trim().min(1).optional(), userId: z.uuid().optional() });
const slotsQuery = z.object({ date: z.iso.date() });
const validateQuery = z.object({ start: z.iso.datetime({ offset: true }) });

export function createDoctorsRouter(doctors: DoctorsService, jwtSecret: string): Router {
  const router = Router();
  const requireAuth = authenticate(jwtSecret);

  router.get('/doctors', async (req, res) => {
    res.json(await doctors.list(listQuery.parse(req.query)));
  });

  router.get('/doctors/specialties', async (_req, res) => {
    res.json(await doctors.specialties());
  });

  router.get('/doctors/:id', async (req, res) => {
    res.json(await doctors.get(idSchema.parse(req.params.id)));
  });

  router.get('/doctors/:id/slots', async (req, res) => {
    const doctor = await doctors.get(idSchema.parse(req.params.id));
    res.json(doctors.slots(doctor, slotsQuery.parse(req.query).date));
  });

  router.get('/doctors/:id/slots/validate', async (req, res) => {
    const doctor = await doctors.get(idSchema.parse(req.params.id));
    res.json(doctors.validateSlot(doctor, validateQuery.parse(req.query).start));
  });

  router.post('/doctors', requireAuth, authorize('ADMIN'), async (req, res) => {
    const doctor = await doctors.create(createDoctorSchema.parse(req.body));
    res.status(201).json(doctor);
  });

  router.put('/doctors/:id/schedule', requireAuth, authorize('ADMIN', 'DOCTOR'), async (req, res) => {
    const save = await doctors.scheduleEditor(idSchema.parse(req.params.id), req.user!);
    res.json(await save(scheduleSchema.parse(req.body)));
  });

  router.delete('/doctors/:id', requireAuth, authorize('ADMIN'), async (req, res) => {
    res.json(await doctors.remove(idSchema.parse(req.params.id)));
  });

  return router;
}
