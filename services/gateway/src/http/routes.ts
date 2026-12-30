import { authenticate, authorize, verifyExpiringToken } from '@clinic/shared/auth';
import { Router, type Request, type RequestHandler } from 'express';
import type { GatewayWorkflows } from '../application/workflows.js';
import type { GatewayConfig, ServiceTarget } from '../config.js';
import { forward } from '../infrastructure/upstream.js';

export function createApiRouter(cfg: GatewayConfig, workflows: (req: Request) => GatewayWorkflows): Router {
  const router = Router();
  const { auth, doctors, appointments, notifications, reporting } = cfg.services;
  const requireAuth = authenticate(cfg.jwtSecret, verifyExpiringToken);

  const rawId = (req: Request) => String(req.params.id);
  const id = (req: Request) => encodeURIComponent(rawId(req));
  const to =
    (service: ServiceTarget, path: (req: Request) => string): RequestHandler =>
    (req, res) =>
      forward(req, res, service, path(req), cfg.requestTimeoutMs);

  router.post('/auth/register', to(auth, () => '/register'));
  router.post('/auth/login', to(auth, () => '/login'));
  router.get('/auth/me', requireAuth, to(auth, () => '/users/me'));

  router.get('/doctors', to(doctors, () => '/doctors'));
  router.get('/doctors/specialties', to(doctors, () => '/doctors/specialties'));
  router.get('/doctors/:id', to(doctors, (req) => `/doctors/${id(req)}`));
  router.get('/doctors/:id/slots', async (req, res) => {
    const date = typeof req.query.date === 'string' ? req.query.date : '';
    res.json(await workflows(req).availableSlots(rawId(req), date));
  });

  router.post('/doctors', requireAuth, authorize('ADMIN'), async (req, res) => {
    const doctor = await workflows(req).onboardDoctor(req.body ?? {});
    res.status(201).location(`/api/doctors/${doctor.id}`).json(doctor);
  });

  router.put('/doctors/:id/schedule', requireAuth, authorize('ADMIN', 'DOCTOR'), to(doctors, (req) => `/doctors/${id(req)}/schedule`));
  router.delete('/doctors/:id', requireAuth, authorize('ADMIN'), async (req, res) => {
    await workflows(req).removeDoctor(rawId(req));
    res.status(204).end();
  });

  router.post('/appointments', requireAuth, authorize('PATIENT'), to(appointments, () => '/appointments'));
  router.get('/appointments/me', requireAuth, authorize('PATIENT', 'DOCTOR'), to(appointments, () => '/appointments/me'));
  router.get('/appointments', requireAuth, authorize('ADMIN'), to(appointments, () => '/appointments'));
  router.get('/appointments/:id', requireAuth, to(appointments, (req) => `/appointments/${id(req)}`));
  router.patch('/appointments/:id/cancel', requireAuth, to(appointments, (req) => `/appointments/${id(req)}/cancel`));
  router.get('/appointments/:id/calendar.ics', requireAuth, async (req, res) => {
    const ics = await workflows(req).appointmentCalendar(rawId(req));
    res
      .attachment(`appointment-${ics.id}.ics`)
      .type(ics.contentType ?? 'text/calendar; charset=utf-8')
      .send(ics.text);
  });

  router.get('/notifications/me', requireAuth, to(notifications, () => '/notifications/me'));
  router.patch('/notifications/:id/read', requireAuth, to(notifications, (req) => `/notifications/${id(req)}/read`));
  router.get('/reports/summary', requireAuth, authorize('ADMIN'), to(reporting, () => '/reports/summary'));

  return router;
}
