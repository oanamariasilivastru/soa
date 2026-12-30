import { errorHandler, jsonBody, notFound, requestLogger } from '@clinic/shared/http';
import express from 'express';
import helmet from 'helmet';
import type { Logger } from 'pino';
import { createWorkflows } from './application/workflows.js';
import type { GatewayConfig } from './config.js';
import { createApiRouter } from './http/routes.js';
import { createClinicClient } from './infrastructure/clinic-client.js';

export function createApp(cfg: GatewayConfig, logger: Logger) {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1); // one hop: nginx
  app.use(helmet());
  app.use(requestLogger(logger, '/api/health'));
  app.use((req, res, next) => {
    // X-Instance-Id makes the load balancing visible: it changes between gateway replicas.
    res.setHeader('X-Instance-Id', cfg.instanceId);
    res.setHeader('X-Request-Id', String(req.id));
    res.setHeader('Cache-Control', 'no-store');
    next();
  });
  app.use(jsonBody());

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', service: 'gateway', instance: cfg.instanceId, uptimeSeconds: Math.round(process.uptime()) });
  });
  app.use('/api', createApiRouter(cfg, (req) => {
    const client = createClinicClient(cfg.services, {
      requestId: String(req.id),
      authorization: req.headers.authorization,
      timeoutMs: cfg.requestTimeoutMs,
    });
    return createWorkflows(client, (err, userId) => {
      req.log.error({ err, userId }, 'Compensation failed: orphan doctor account');
    });
  }));

  app.use(notFound);
  app.use(errorHandler);
  return app;
}
