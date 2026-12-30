import { existsSync, readFileSync } from 'node:fs';
import { io, type Socket } from 'socket.io-client';

// The local stack uses a self-signed certificate.
process.env.NODE_TLS_REJECT_UNAUTHORIZED ??= '0';

export const BASE_URL = process.env.BASE_URL ?? 'https://localhost:8443';
export const TIME_ZONE = 'Europe/Bucharest';

function readEnvFile(): Record<string, string> {
  const file = new URL('../.env', import.meta.url);
  if (!existsSync(file)) return {};
  return Object.fromEntries(
    readFileSync(file, 'utf8')
      .split(/\r?\n/)
      .filter((line) => /^[A-Z_]+=/.test(line))
      .map((line) => [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1)]),
  );
}

export const DEMO_PASSWORD = process.env.DEMO_PASSWORD ?? readEnvFile().DEMO_PASSWORD ?? '';

// Developer tools published on localhost by docker compose.
export const MAILPIT_URL = process.env.MAILPIT_URL ?? 'http://127.0.0.1:8025';
export const RABBITMQ_API = process.env.RABBITMQ_API ?? 'http://127.0.0.1:15672';
const rabbitAuth = () => {
  const env = readEnvFile();
  const user = process.env.RABBITMQ_USER ?? env.RABBITMQ_USER ?? 'clinic';
  const password = process.env.RABBITMQ_PASSWORD ?? env.RABBITMQ_PASSWORD ?? '';
  return `Basic ${Buffer.from(`${user}:${password}`).toString('base64')}`;
};

export interface MailSummary {
  ID: string;
  Subject: string;
  To: { Address: string }[];
  Attachments: number;
}

/** E-mails received by Mailpit for one recipient (sent by the FaaS function). */
export async function mailsTo(address: string): Promise<MailSummary[]> {
  const res = await fetch(`${MAILPIT_URL}/api/v1/search?query=${encodeURIComponent(`to:${address}`)}`);
  if (!res.ok) throw new Error(`Mailpit search failed: ${res.status}`);
  return ((await res.json()) as { messages: MailSummary[] }).messages;
}

/** Number of messages in a RabbitMQ queue (management HTTP API). */
export async function queueDepth(queue: string): Promise<number> {
  const res = await fetch(`${RABBITMQ_API}/api/queues/%2F/${encodeURIComponent(queue)}`, { headers: { authorization: rabbitAuth() } });
  if (!res.ok) throw new Error(`RabbitMQ API failed: ${res.status}`);
  return ((await res.json()) as { messages?: number }).messages ?? 0;
}

/** Publishes a raw message to a RabbitMQ exchange (management HTTP API). */
export async function publishToRabbit(exchange: string, routingKey: string, payload: string): Promise<boolean> {
  const res = await fetch(`${RABBITMQ_API}/api/exchanges/%2F/${encodeURIComponent(exchange)}/publish`, {
    method: 'POST',
    headers: { authorization: rabbitAuth(), 'content-type': 'application/json' },
    body: JSON.stringify({ properties: { delivery_mode: 2, content_type: 'application/json' }, routing_key: routingKey, payload, payload_encoding: 'string' }),
  });
  if (!res.ok) throw new Error(`RabbitMQ publish failed: ${res.status}`);
  return ((await res.json()) as { routed: boolean }).routed;
}

export interface ApiResponse<T = any> {
  status: number;
  headers: Headers;
  body: T;
}

export async function call<T = any>(
  path: string,
  { method = 'GET', token, body }: { method?: string; token?: string; body?: unknown } = {},
): Promise<ApiResponse<T>> {
  const headers: Record<string, string> = { accept: 'application/json' };
  if (token) headers.authorization = `Bearer ${token}`;
  if (body !== undefined) headers['content-type'] = 'application/json';
  const res = await fetch(`${BASE_URL}/api${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  let parsed: unknown;
  try {
    parsed = text ? JSON.parse(text) : undefined;
  } catch {
    parsed = text;
  }
  return { status: res.status, headers: res.headers, body: parsed as T };
}

export interface LoginResult {
  accessToken: string;
  user: { id: string; name: string; role: string; email: string };
}

export async function login(email: string, password: string): Promise<LoginResult> {
  const res = await call<LoginResult>('/auth/login', { method: 'POST', body: { email, password } });
  if (res.status !== 200) throw new Error(`Login failed for ${email}: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body;
}

export interface LiveNotification {
  id: string;
  type: string;
  title: string;
  message: string;
  appointmentId: string | null;
}

export interface LiveConnection {
  socket: Socket;
  instance: string;
  notifications: LiveNotification[];
  /** live statistics pushed to admins (room role:ADMIN) */
  stats: { recentEvents: { eventId: string; summary: string; partition?: number; offset?: string }[] }[];
}

/** Opens an authenticated Socket.IO connection and resolves once the gateway sends "welcome". */
export function connect(token: string): Promise<LiveConnection> {
  return new Promise((resolve, reject) => {
    const socket = io(BASE_URL, {
      transports: ['websocket'],
      auth: { token },
      forceNew: true,
      reconnection: false,
      rejectUnauthorized: false,
    });
    const notifications: LiveNotification[] = [];
    const stats: LiveConnection['stats'] = [];
    const timer = setTimeout(() => reject(new Error('WebSocket connection timed out')), 5000);
    socket.on('notification', (n: LiveNotification) => notifications.push(n));
    socket.on('stats', (s: LiveConnection['stats'][number]) => stats.push(s));
    socket.once('welcome', ({ instance }: { instance: string }) => {
      clearTimeout(timer);
      resolve({ socket, instance, notifications, stats });
    });
    socket.once('connect_error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });
}

export const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export async function waitFor<T>(probe: () => T | undefined, label: string, timeoutMs = 10_000): Promise<T> {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const value = probe();
    if (value) return value;
    await sleep(100);
  }
  throw new Error(`Timed out waiting for ${label}`);
}

/** Like waitFor, for asynchronous probes (HTTP polling). */
export async function poll<T>(probe: () => Promise<T | undefined>, label: string, timeoutMs = 20_000, everyMs = 500): Promise<T> {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const value = await probe();
    if (value) return value;
    await sleep(everyMs);
  }
  throw new Error(`Timed out waiting for ${label}`);
}

export const localDate = (date: Date) => date.toLocaleDateString('en-CA', { timeZone: TIME_ZONE });
