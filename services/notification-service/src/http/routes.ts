import { authenticate } from '@clinic/shared/auth';
import { Router } from 'express';
import { z } from 'zod';
import type { NotificationService } from '../application/notifications.js';

const idSchema = z.uuid();

export function createNotificationsRouter(notifications: Pick<NotificationService, 'list' | 'markRead'>, jwtSecret: string): Router {
  const router = Router();
  const requireAuth = authenticate(jwtSecret);

  router.get('/notifications/me', requireAuth, async (req, res) => {
    res.json(await notifications.list(req.user!.id));
  });

  router.patch('/notifications/:id/read', requireAuth, async (req, res) => {
    res.json(await notifications.markRead(idSchema.parse(req.params.id), req.user!.id));
  });

  return router;
}
