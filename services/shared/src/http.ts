import { randomUUID } from 'node:crypto';
import { hostname } from 'node:os';
import express, { type ErrorRequestHandler, type Express, type RequestHandler, type Router } from 'express';
import type { Logger } from 'pino';
import { pinoHttp, type HttpLogger } from 'pino-http';
import { ZodError } from 'zod';
import { ApplicationError, type ErrorKind } from './errors.js';

const statusByKind: Record<ErrorKind, number> = {
  invalid: 400,
  unauthenticated: 401,
  forbidden: 403,
  notFound: 404,
  conflict: 409,
  unprocessable: 422,
};

export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = 'HttpError';
  }
}

export const notFound: RequestHandler = (req, res) => {
  res.status(404).json({ error: { status: 404, message: `Route ${req.method} ${req.path} not found` } });
};

export const errorHandler: ErrorRequestHandler = (err, req, res, _next) => {
  if (err instanceof ZodError) {
    const details = err.issues.map((issue) => ({ path: issue.path.map(String).join('.'), message: issue.message }));
    res.status(400).json({ error: { status: 400, message: 'Validation failed', details } });
    return;
  }
  if (err instanceof HttpError || err instanceof ApplicationError) {
    const status = err instanceof HttpError ? err.status : statusByKind[err.kind];
    const details = err instanceof HttpError ? err.details : undefined;
    if (status === 401) res.setHeader('WWW-Authenticate', 'Bearer');
    res.status(status).json({ error: { status, message: err.message, details } });
    return;
  }
  // body-parser errors (invalid JSON, payload too large) carry a 4xx status.
  const status = typeof err?.status === 'number' && err.status >= 400 && err.status < 500 ? err.status : 500;
  if (status === 500) req.log.error({ err }, 'Unhandled error');
  res.status(status).json({ error: { status, message: status === 500 ? 'Internal server error' : String(err.message) } });
};

export function requestLogger(logger: Logger, healthPath: string): HttpLogger {
  return pinoHttp({
    logger,
    genReqId: (req) => {
      const id = req.headers['x-request-id'];
      return typeof id === 'string' ? id : randomUUID();
    },
    autoLogging: { ignore: (req) => req.url === healthPath },
  });
}

export const jsonBody = (): RequestHandler => express.json({ limit: '100kb' });

export function createServiceApp(options: {
  service: string;
  logger: Logger;
  router: Router;
  parseJson?: boolean;
}): Express {
  const { service, logger, router, parseJson = true } = options;
  const app = express();
  app.disable('x-powered-by');
  app.use(requestLogger(logger, '/health'));
  if (parseJson) app.use(jsonBody());
  app.get('/health', (_req, res) => {
    res.json({ status: 'ok', service, instance: hostname() });
  });
  app.use(router);
  app.use(notFound);
  app.use(errorHandler);
  return app;
}
