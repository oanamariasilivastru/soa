import { randomBytes } from 'node:crypto';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import jwt from 'jsonwebtoken';
import { pino } from 'pino';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import type { GatewayConfig } from '../src/config.js';

const SECRET = randomBytes(32).toString('hex');
const PATIENT_ID = '00000000-0000-4000-8000-000000000201';
const DOCTOR_ID = '00000000-0000-4000-8000-000000001101';
const APPOINTMENT_ID = '11111111-1111-4111-8111-111111111111';

function sign(claims: object, { secret = SECRET, expiresIn = 300 as number | null } = {}) {
  const options: jwt.SignOptions = { algorithm: 'HS256', issuer: 'clinic-auth-service', audience: 'clinic-api', subject: PATIENT_ID };
  if (expiresIn !== null) options.expiresIn = expiresIn;
  return jwt.sign(claims, secret, options);
}
const patient = { role: 'PATIENT', name: 'Ana Pop', email: 'ana.pop@example.com' };

// Stand-in for the microservices and the FaaS host: records what the gateway forwarded.
let lastRequest: http.IncomingMessage | undefined;
let lastFunctionCall: { headers: http.IncomingHttpHeaders; body: string } | undefined;
const stub = http.createServer((req, res) => {
  if (req.url === '/api/calendar') {
    let body = '';
    req.on('data', (chunk) => (body += chunk));
    req.on('end', () => {
      lastFunctionCall = { headers: req.headers, body };
      res.setHeader('content-type', 'text/calendar; charset=utf-8');
      res.end('BEGIN:VCALENDAR\r\nEND:VCALENDAR\r\n');
    });
    return;
  }
  lastRequest = req;
  res.setHeader('content-type', 'application/json');
  if (req.method === 'POST' && req.url === '/users') {
    res.end(JSON.stringify({ id: 'new-account', name: 'Dr. Test', email: 'test@example.com' }));
  } else if (req.method === 'POST' && req.url === '/doctors') {
    res.statusCode = 400;
    res.end(JSON.stringify({ error: { status: 400, message: 'Invalid specialty', details: [{ path: 'specialty' }] } }));
  } else if (req.method === 'DELETE' && req.url === '/users/new-account') {
    res.statusCode = 204;
    res.end();
  } else if (req.url === `/appointments/${APPOINTMENT_ID}`) {
    res.end(JSON.stringify({
      id: APPOINTMENT_ID, doctor: { name: 'Dr. Andrei Popescu', specialty: 'Cardiology' },
      start: '2030-01-07T07:00:00.000Z', end: '2030-01-07T07:30:00.000Z', reason: 'Check-up', status: 'BOOKED',
    }));
  } else if (req.url?.startsWith(`/doctors/${DOCTOR_ID}/slots`)) {
    res.end(JSON.stringify({
      doctorId: DOCTOR_ID, date: '2030-01-07', timezone: 'Europe/Bucharest', slotMinutes: 30,
      slots: [
        { start: '2030-01-07T07:00:00.000Z', end: '2030-01-07T07:30:00.000Z' },
        { start: '2030-01-07T07:30:00.000Z', end: '2030-01-07T08:00:00.000Z' },
      ],
    }));
  } else if (req.url?.startsWith('/appointments/booked')) {
    res.end(JSON.stringify([{ start: '2030-01-07T07:00:00.000Z', end: '2030-01-07T07:30:00.000Z' }]));
  } else {
    res.end(JSON.stringify([{ id: 'from-stub' }]));
  }
});

let app: ReturnType<typeof createApp>;

beforeAll(async () => {
  await new Promise<void>((resolve) => stub.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${(stub.address() as AddressInfo).port}`;
  const cfg: GatewayConfig = {
    port: 0,
    jwtSecret: SECRET,
    redisUrl: 'redis://unused',
    instanceId: 'test-instance',
    requestTimeoutMs: 2000,
    services: {
      auth: { name: 'auth-service', url },
      doctors: { name: 'doctors-service', url },
      appointments: { name: 'appointments-service', url },
      // Nothing listens on port 1: simulates a microservice that is down.
      notifications: { name: 'notification-service', url: 'http://127.0.0.1:1' },
      reporting: { name: 'reporting-service', url },
      functions: { name: 'functions', url },
    },
  };
  app = createApp(cfg, pino({ level: 'silent' }));
});

afterAll(() => new Promise<void>((resolve) => stub.close(() => resolve())));

describe('authentication (401)', () => {
  it('rejects a request without a token and sends a Bearer challenge', async () => {
    const res = await request(app).get('/api/appointments/me');
    expect(res.status).toBe(401);
    expect(res.headers['www-authenticate']).toBe('Bearer');
  });

  it('rejects a token signed with a different key', async () => {
    const forged = sign({ ...patient, role: 'ADMIN' }, { secret: randomBytes(32).toString('hex') });
    const res = await request(app).get('/api/appointments/me').set('Authorization', `Bearer ${forged}`);
    expect(res.status).toBe(401);
  });

  it('rejects an expired token', async () => {
    const expired = sign({ ...patient, exp: Math.floor(Date.now() / 1000) - 60 }, { expiresIn: null });
    const res = await request(app).get('/api/appointments/me').set('Authorization', `Bearer ${expired}`);
    expect(res.status).toBe(401);
  });

  it('keeps requiring an explicit expiry at the gateway', async () => {
    const unbounded = sign(patient, { expiresIn: null });
    const res = await request(app).get('/api/appointments/me').set('Authorization', `Bearer ${unbounded}`);
    expect(res.status).toBe(401);
  });

  it('rejects an unsigned "alg: none" token', async () => {
    const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
    const claims = { ...patient, role: 'ADMIN', sub: PATIENT_ID, iss: 'clinic-auth-service', aud: 'clinic-api', exp: Math.floor(Date.now() / 1000) + 300 };
    const unsigned = `${b64({ alg: 'none', typ: 'JWT' })}.${b64(claims)}.`;
    const res = await request(app).get('/api/appointments').set('Authorization', `Bearer ${unsigned}`);
    expect(res.status).toBe(401);
  });
});

describe('authorization (403)', () => {
  it('forbids a patient from creating doctors', async () => {
    const res = await request(app).post('/api/doctors').set('Authorization', `Bearer ${sign(patient)}`).send({ name: 'X' });
    expect(res.status).toBe(403);
  });

  it('forbids a patient from listing all appointments', async () => {
    const res = await request(app).get('/api/appointments').set('Authorization', `Bearer ${sign(patient)}`);
    expect(res.status).toBe(403);
  });

  it('forbids a patient from reading the admin reports', async () => {
    const res = await request(app).get('/api/reports/summary').set('Authorization', `Bearer ${sign(patient)}`);
    expect(res.status).toBe(403);
  });
});

describe('forwarding to microservices', () => {
  it('compensates a rejected doctor profile and preserves the original validation error', async () => {
    const token = sign({ role: 'ADMIN' });
    const res = await request(app).post('/api/doctors').set('Authorization', `Bearer ${token}`).send({ specialty: 'X' });
    expect(res.status).toBe(400);
    expect(res.body.error).toEqual({ status: 400, message: 'Invalid specialty', details: [{ path: 'specialty' }] });
    expect(lastRequest?.method).toBe('DELETE');
    expect(lastRequest?.url).toBe('/users/new-account');
    expect(lastRequest?.headers['x-request-id']).toBe(res.headers['x-request-id']);
  });

  it('forwards an authorized request with token, query string and request id', async () => {
    const token = sign(patient);
    const res = await request(app).get('/api/appointments/me?status=BOOKED').set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual([{ id: 'from-stub' }]);
    expect(res.headers['x-instance-id']).toBe('test-instance');
    expect(lastRequest?.url).toBe('/appointments/me?status=BOOKED');
    expect(lastRequest?.headers.authorization).toBe(`Bearer ${token}`);
    expect(lastRequest?.headers['x-request-id']).toBe(res.headers['x-request-id']);
  });

  it('merges schedule slots with booked appointments', async () => {
    const res = await request(app).get(`/api/doctors/${DOCTOR_ID}/slots?date=2030-01-07`);
    expect(res.status).toBe(200);
    expect(res.body.slots.map((s: { available: boolean }) => s.available)).toEqual([false, true]);
  });

  it('answers 503 when a microservice is down', async () => {
    const res = await request(app).get('/api/notifications/me').set('Authorization', `Bearer ${sign(patient)}`);
    expect(res.status).toBe(503);
  });

  it('serves the calendar file generated by the FaaS function, without leaking the user token to it', async () => {
    const res = await request(app).get(`/api/appointments/${APPOINTMENT_ID}/calendar.ics`).set('Authorization', `Bearer ${sign(patient)}`);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('text/calendar');
    expect(res.headers['content-disposition']).toMatch(new RegExp(`^attachment; filename="?appointment-${APPOINTMENT_ID}\\.ics"?$`));
    expect(res.text).toContain('BEGIN:VCALENDAR');
    expect(JSON.parse(lastFunctionCall!.body)).toMatchObject({ id: APPOINTMENT_ID, doctorName: 'Dr. Andrei Popescu', status: 'BOOKED' });
    expect(lastFunctionCall!.headers.authorization).toBeUndefined();
  });
});
