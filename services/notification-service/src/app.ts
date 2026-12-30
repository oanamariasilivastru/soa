import { createServiceApp } from '@clinic/shared/http';
import type { Logger } from 'pino';
import type { NotificationService } from './application/notifications.js';
import { createNotificationsRouter } from './http/routes.js';

export function createApp(deps: { notifications: NotificationService; jwtSecret: string; logger: Logger }) {
  return createServiceApp({
    service: 'notification-service',
    logger: deps.logger,
    router: createNotificationsRouter(deps.notifications, deps.jwtSecret),
  });
}
