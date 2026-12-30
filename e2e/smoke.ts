/**
 * End-to-end test of the whole system, through nginx (HTTPS) like a real client. Every section
 * maps to a requirement: secured REST API, scalability (nginx + Redis WebSockets), message broker
 * (RabbitMQ), event streaming (Kafka), FaaS (Azure Functions), web app with server notifications,
 * micro frontends.
 *
 *   npm run smoke            (stack must be running: docker compose up -d)
 */
import { randomUUID } from 'node:crypto';
import {
  BASE_URL,
  call,
  connect,
  DEMO_PASSWORD,
  localDate,
  login,
  mailsTo,
  poll,
  publishToRabbit,
  queueDepth,
  waitFor,
  type LiveConnection,
} from './common.js';

let passed = 0;
function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(`FAILED: ${message}`);
  passed++;
  console.log(`   ✔ ${message}`);
}

interface Doctor {
  id: string;
  userId: string;
  name: string;
}
interface Slot {
  start: string;
  end: string;
  available: boolean;
}
interface Summary {
  totals: { booked: number; cancelled: number };
  recentEvents: { eventId: string; type: string; summary: string; partition?: number; offset?: string }[];
  stream: { topic: string; consumerGroup: string; eventsProcessed: number; partitions: Record<string, string> };
}

async function findFreeSlot(doctorId: string): Promise<Slot & { date: string }> {
  for (let day = 0; day < 14; day++) {
    const date = localDate(new Date(Date.now() + day * 86_400_000));
    const res = await call<{ slots: Slot[] }>(`/doctors/${doctorId}/slots?date=${date}`);
    const free = res.status === 200 ? res.body.slots.find((s) => s.available) : undefined;
    if (free) return { ...free, date };
  }
  throw new Error('No free slot in the next 14 days');
}

const newPassword = () => `A1${randomUUID()}`;

async function registerPatient(label: string) {
  const email = `e2e.${label}.${Date.now()}@example.com`;
  const password = newPassword();
  const res = await call('/auth/register', { method: 'POST', body: { name: `E2E ${label}`, email, password } });
  return { res, email, password };
}

async function fetchStatic(path: string) {
  const res = await fetch(`${BASE_URL}${path}`);
  return { status: res.status, text: await res.text(), headers: res.headers };
}

async function main() {
  if (!DEMO_PASSWORD) throw new Error('DEMO_PASSWORD not found (set it or create .env)');
  console.log(`E2E smoke test against ${BASE_URL}\n`);
  const sockets: LiveConnection[] = [];

  try {
    console.log('1. Scalability: nginx load balancer -> web server (gateway) replicas');
    const counts = new Map<string, number>();
    for (let i = 0; i < 12; i++) {
      const res = await call('/health');
      const instance = res.headers.get('x-instance-id') ?? 'unknown';
      counts.set(instance, (counts.get(instance) ?? 0) + 1);
    }
    console.log(`   distribution of 12 requests: ${JSON.stringify(Object.fromEntries(counts))}`);
    check(counts.size >= 2, `requests were spread across ${counts.size} gateway replicas`);

    console.log('\n2. Secured REST API: authentication & authorization');
    check((await call('/appointments/me')).status === 401, 'no token -> 401');
    check((await call('/appointments/me', { token: 'not.a.jwt' })).status === 401, 'malformed token -> 401');
    const one = await registerPatient('patient-one');
    check(one.res.status === 201 && one.res.body.role === 'PATIENT', 'self-registration creates a PATIENT account');
    check((await call('/auth/register', { method: 'POST', body: { name: 'Dup', email: one.email, password: one.password } })).status === 409, 'duplicate e-mail -> 409');
    check((await call('/auth/register', { method: 'POST', body: { name: 'Weak', email: `weak.${Date.now()}@example.com`, password: one.password.slice(0, 7) } })).status === 400, 'weak password -> 400');
    check((await call('/auth/login', { method: 'POST', body: { email: one.email, password: newPassword() } })).status === 401, 'wrong password -> 401');
    const patient = await login(one.email, one.password);
    check((await call('/doctors', { method: 'POST', token: patient.accessToken, body: {} })).status === 403, 'patient creating a doctor -> 403');
    check((await call('/reports/summary', { token: patient.accessToken })).status === 403, 'patient reading admin reports -> 403');

    console.log('\n3. Web app: micro frontends composed by the shell');
    const shell = await fetchStatic('/');
    check(shell.status === 200 && shell.text.includes('/shell.js'), 'app shell served by its own container');
    check(shell.headers.get('content-security-policy')?.includes("script-src 'self'"), 'strict Content-Security-Policy on the app');
    const manifest = JSON.parse((await fetchStatic('/mfe-manifest.json')).text) as { microfrontends: { name: string; url: string; element: string; framework: string }[] };
    check(manifest.microfrontends.length === 4, `manifest lists ${manifest.microfrontends.map((m) => `${m.name} (${m.framework})`).join(', ')}`);
    for (const mfe of manifest.microfrontends) {
      const bundle = await fetchStatic(mfe.url);
      check(bundle.status === 200 && bundle.text.includes(mfe.element), `${mfe.name} bundle served from its own container (${(bundle.text.length / 1024).toFixed(0)} KB, defines <${mfe.element}>)`);
    }

    console.log('\n4. Scalability: WebSockets across replicas (Socket.IO + Redis adapter)');
    const doctorLogin = await login('andrei.popescu@clinic.local', DEMO_PASSWORD);
    const admin = await login('admin@clinic.local', DEMO_PASSWORD);
    const doctor = (await call<Doctor[]>('/doctors')).body.find((d) => d.userId === doctorLogin.user.id);
    check(doctor, `doctor profile (doctors-service) is linked to the account (auth-service): ${doctorLogin.user.name}`);
    const doctorWs = await connect(doctorLogin.accessToken);
    sockets.push(doctorWs);
    let patientWs = await connect(patient.accessToken);
    for (let attempt = 0; attempt < 8 && patientWs.instance === doctorWs.instance; attempt++) {
      patientWs.socket.disconnect();
      patientWs = await connect(patient.accessToken);
    }
    sockets.push(patientWs);
    const adminWs = await connect(admin.accessToken);
    sockets.push(adminWs);
    console.log(`   doctor on ${doctorWs.instance}, patient on ${patientWs.instance}, admin on ${adminWs.instance}`);
    check(doctorWs.instance !== patientWs.instance, 'doctor and patient WebSockets are on different gateway replicas');

    console.log('\n5. Booking -> transactional outbox -> Kafka topic appointments.events');
    const before = (await call<Summary>('/reports/summary', { token: admin.accessToken })).body;
    const slot = await findFreeSlot(doctor.id);
    const booking = await call('/appointments', {
      method: 'POST',
      token: patient.accessToken,
      body: { doctorId: doctor.id, start: slot.start, reason: 'E2E check-up' },
    });
    check(booking.status === 201, `appointment booked for ${slot.start}`);
    const appointmentId: string = booking.body.id;

    const booked = await waitFor(() => doctorWs.notifications.find((n) => n.appointmentId === appointmentId && n.type === 'APPOINTMENT_BOOKED'), 'doctor notification');
    check(booked, `Kafka consumer group "notification-service" -> doctor notified live on another replica: "${booked.message}"`);
    check(await waitFor(() => patientWs.notifications.find((n) => n.appointmentId === appointmentId && n.type === 'APPOINTMENT_CONFIRMED'), 'patient confirmation'), 'patient got the confirmation live');

    const live = await waitFor(() => adminWs.stats.find((s) => s.recentEvents.some((e) => e.summary.startsWith('E2E patient-one booked'))), 'live stats');
    const event = live.recentEvents.find((e) => e.summary.startsWith('E2E patient-one booked'))!;
    check(event, `second consumer (reporting-service) projected the event from partition ${event.partition}, offset ${event.offset}; pushed live to the admin room`);
    const after = (await call<Summary>('/reports/summary', { token: admin.accessToken })).body;
    check(after.totals.booked === before.totals.booked + 1, `admin report: booked ${before.totals.booked} -> ${after.totals.booked} (topic ${after.stream.topic}, group ${after.stream.consumerGroup})`);

    const slotsAfter = await call<{ slots: Slot[] }>(`/doctors/${doctor.id}/slots?date=${slot.date}`);
    check(slotsAfter.body.slots.find((s) => s.start === slot.start)?.available === false, 'slot now shown as booked (API composition)');
    const two = await registerPatient('patient-two');
    const second = await login(two.email, two.password);
    check((await call('/appointments', { method: 'POST', token: second.accessToken, body: { doctorId: doctor.id, start: slot.start } })).status === 409, 'second patient booking the same slot -> 409');
    check((await call('/appointments', { method: 'POST', token: patient.accessToken, body: { doctorId: doctor.id, start: '2020-01-06T07:00:00.000Z' } })).status === 422, 'time outside the schedule -> 422');
    check((await call(`/appointments/${appointmentId}`, { token: second.accessToken })).status === 403, 'another patient cannot read it -> 403');

    console.log('\n6. Message broker + FaaS: RabbitMQ queue email.send -> Azure Function -> SMTP');
    const confirmation = await poll(async () => (await mailsTo(one.email)).find((m) => m.Subject.startsWith('Appointment confirmed')), 'confirmation e-mail');
    check(confirmation.Attachments >= 1, `e-mail "${confirmation.Subject}" delivered with an .ics invitation`);

    console.log('\n7. FaaS over HTTP: calendar function called by the web server');
    const ics = await fetch(`${BASE_URL}/api/appointments/${appointmentId}/calendar.ics`, { headers: { authorization: `Bearer ${patient.accessToken}` } });
    const icsText = await ics.text();
    check(ics.status === 200 && ics.headers.get('content-type')?.startsWith('text/calendar'), 'GET /api/appointments/{id}/calendar.ics -> 200 text/calendar');
    check(icsText.includes(`UID:${appointmentId}@clinicflow.local`) && icsText.includes('STATUS:CONFIRMED'), 'iCalendar content generated by the function');
    check((await call(`/appointments/${appointmentId}/calendar.ics`, { token: second.accessToken })).status === 403, "someone else's calendar file -> 403");

    console.log('\n8. Reminder job (node-cron in notification-service)');
    if (Date.parse(slot.start) - Date.now() < 24 * 3_600_000) {
      const reminder = await waitFor(() => patientWs.notifications.find((n) => n.appointmentId === appointmentId && n.type === 'APPOINTMENT_REMINDER'), 'reminder', 25_000);
      check(reminder, `reminder pushed: "${reminder.message}"`);
    } else {
      console.log('   - skipped: the first free slot is more than 24h away');
    }

    console.log('\n9. Cancellation');
    const cancel = await call(`/appointments/${appointmentId}/cancel`, { method: 'PATCH', token: patient.accessToken });
    check(cancel.status === 200 && cancel.body.status === 'CANCELLED', 'patient cancelled the appointment');
    const cancelled = await waitFor(() => doctorWs.notifications.find((n) => n.appointmentId === appointmentId && n.type === 'APPOINTMENT_CANCELLED'), 'cancellation notification');
    check(cancelled, `doctor got the cancellation live: "${cancelled.message}"`);
    const cancelMail = await poll(async () => (await mailsTo(one.email)).find((m) => m.Subject.startsWith('Appointment cancelled')), 'cancellation e-mail');
    check(cancelMail, `cancellation e-mail delivered: "${cancelMail.Subject}"`);

    console.log('\n10. Message broker reliability: poison message -> dead-letter queue');
    const dlqBefore = await queueDepth('email.send.dlq');
    check(await publishToRabbit('clinic.commands', 'email.send', JSON.stringify({ template: 'NOT_A_TEMPLATE' })), 'invalid e-mail job published to RabbitMQ');
    const dlqAfter = await poll(async () => {
      const depth = await queueDepth('email.send.dlq');
      return depth > dlqBefore ? depth : undefined;
    }, 'dead-lettered message', 40_000, 1000);
    check(dlqAfter > dlqBefore, `the function failed, the trigger retried and RabbitMQ dead-lettered it (email.send.dlq: ${dlqBefore} -> ${dlqAfter})`);

    console.log('\n11. Admin: doctor onboarding orchestrated by the web server (saga)');
    const stamp = Date.now();
    const created = await call('/doctors', {
      method: 'POST',
      token: admin.accessToken,
      body: {
        name: 'Dr. E2E Test',
        email: `dr.e2e.${stamp}@clinic.local`,
        password: newPassword(),
        specialty: 'Neurology',
        schedule: { workingDays: [1, 2, 3], dayStart: '10:00', dayEnd: '12:00', slotMinutes: 30 },
      },
    });
    check(created.status === 201 && created.body.account?.id, 'admin created a doctor: account (auth-service) + profile (doctors-service)');
    const broken = `dr.broken.${stamp}@clinic.local`;
    const brokenPassword = newPassword();
    check((await call('/doctors', { method: 'POST', token: admin.accessToken, body: { name: 'Dr. Broken', email: broken, password: brokenPassword, specialty: 'X' } })).status === 400, 'invalid profile rejected by doctors-service -> 400');
    check((await call('/auth/login', { method: 'POST', body: { email: broken, password: brokenPassword } })).status === 401, 'compensating action deleted the half-created account');
    check((await call(`/doctors/${created.body.id}`, { method: 'DELETE', token: admin.accessToken })).status === 204, 'admin deleted the test doctor (profile + account)');

    console.log(`\n✅ All ${passed} checks passed`);
  } finally {
    for (const ws of sockets) ws.socket.disconnect();
  }
}

main().catch((err) => {
  console.error(`\n❌ ${err instanceof Error ? err.message : err}`);
  console.error(`   (${passed} checks passed before the failure)`);
  process.exit(1);
});
