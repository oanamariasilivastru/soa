import { HttpError } from '@clinic/shared/http';
import type { Request, Response } from 'express';
import type { ServiceTarget } from '../config.js';

export interface RequestContext {
  authorization?: string;
  requestId: string;
  timeoutMs: number;
}

interface SendOptions extends RequestContext {
  method?: string;
  body?: unknown;
}

async function send(service: ServiceTarget, path: string, opts: SendOptions): Promise<globalThis.Response> {
  const headers: Record<string, string> = { accept: 'application/json', 'x-request-id': opts.requestId };
  if (opts.authorization) headers.authorization = opts.authorization;
  let body: string | undefined;
  if (opts.body !== undefined) {
    headers['content-type'] = 'application/json';
    body = JSON.stringify(opts.body);
  }
  try {
    return await fetch(new URL(path, service.url), {
      method: opts.method ?? 'GET',
      headers,
      body,
      signal: AbortSignal.timeout(opts.timeoutMs),
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'TimeoutError') throw new HttpError(504, `${service.name} timed out`);
    throw new HttpError(503, `${service.name} is unavailable`);
  }
}

/** Proxies the current request to a microservice and streams its status/body back unchanged. */
export async function forward(req: Request, res: Response, service: ServiceTarget, path: string, timeoutMs: number) {
  const queryIndex = req.originalUrl.indexOf('?');
  const query = queryIndex >= 0 ? req.originalUrl.slice(queryIndex) : '';
  const hasBody = !['GET', 'HEAD', 'DELETE'].includes(req.method) && req.body !== undefined;

  const upstream = await send(service, path + query, {
    method: req.method,
    body: hasBody ? req.body : undefined,
    authorization: req.headers.authorization,
    requestId: String(req.id),
    timeoutMs,
  });

  res.status(upstream.status);
  const contentType = upstream.headers.get('content-type');
  if (contentType) res.setHeader('content-type', contentType);
  const location = upstream.headers.get('location');
  if (location) res.setHeader('location', location.startsWith('/') ? `/api${location}` : location);
  res.send(Buffer.from(await upstream.arrayBuffer()));
}

/** Calls a microservice and returns its parsed JSON; 4xx errors are passed through, 5xx become 502. */
export async function callService<T>(
  service: ServiceTarget,
  path: string,
  opts: SendOptions,
): Promise<T> {
  const { text } = await callServiceRaw(service, path, opts);
  try {
    return (text ? JSON.parse(text) : undefined) as T;
  } catch {
    throw new HttpError(502, `${service.name} returned invalid JSON`);
  }
}

/** Like callService, but returns the raw body (e.g. a text/calendar file produced by a function). */
export async function callServiceRaw(
  service: ServiceTarget,
  path: string,
  opts: SendOptions,
): Promise<{ text: string; contentType: string | null }> {
  const response = await send(service, path, opts);
  const text = await response.text();
  if (!response.ok) {
    if (response.status < 500) {
      let error: { message?: string; details?: unknown } | undefined;
      try {
        error = (JSON.parse(text) as { error?: typeof error }).error;
      } catch {
        error = undefined;
      }
      throw new HttpError(response.status, error?.message ?? `${service.name} responded with ${response.status}`, error?.details);
    }
    throw new HttpError(502, `${service.name} failed with status ${response.status}`);
  }
  return { text, contentType: response.headers.get('content-type') };
}
