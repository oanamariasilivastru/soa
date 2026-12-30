import { authenticate, authorize } from '@clinic/shared/auth';
import { createServiceApp } from '@clinic/shared/http';
import { Router } from 'express';
import type { Logger } from 'pino';
import type { ReportSummary } from './application/projection.js';

export function createApp({ jwtSecret, summary, logger }: { jwtSecret: string; summary: () => ReportSummary; logger: Logger }) {
  const router = Router();
  router.get('/reports/summary', authenticate(jwtSecret), authorize('ADMIN'), (_req, res) => {
    res.json(summary());
  });
  return createServiceApp({ service: 'reporting-service', logger, router, parseJson: false });
}
