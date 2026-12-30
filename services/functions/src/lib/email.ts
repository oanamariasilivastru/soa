import { parseCalendarAppointment, type CalendarAppointment, type CalendarMethod } from './ics.js';

/** Message contract of the RabbitMQ queue email.send (published by notification-service). */
export interface EmailJob {
  template: 'APPOINTMENT_CONFIRMED' | 'APPOINTMENT_CANCELLED' | 'APPOINTMENT_REMINDER';
  to: string;
  patientName: string;
  appointment: CalendarAppointment;
  cancelledBy?: string;
}

export interface RenderedEmail {
  subject: string;
  text: string;
  html: string;
  calendarMethod: CalendarMethod;
}

const TEMPLATES = ['APPOINTMENT_CONFIRMED', 'APPOINTMENT_CANCELLED', 'APPOINTMENT_REMINDER'] as const;

/** Decodes a queue message (string, bytes or already-parsed JSON); throws on invalid input. */
export function parseEmailJob(message: unknown): EmailJob {
  let value = message;
  if (value instanceof Uint8Array) value = Buffer.from(value).toString('utf8');
  if (typeof value === 'string') value = JSON.parse(value);
  if (typeof value !== 'object' || value === null) throw new Error('E-mail job must be a JSON object');

  const job = value as Record<string, unknown>;
  const template = TEMPLATES.find((t) => t === job.template);
  if (!template) throw new Error(`Unknown e-mail template: ${String(job.template)}`);
  if (typeof job.to !== 'string' || !/^[^\s@]+@[^\s@]+$/.test(job.to)) throw new Error('Invalid recipient');
  const appointment = parseCalendarAppointment(job.appointment);
  if (!appointment) throw new Error('Invalid appointment in e-mail job');

  return {
    template,
    to: job.to,
    patientName: typeof job.patientName === 'string' ? job.patientName : '',
    appointment,
    cancelledBy: typeof job.cancelledBy === 'string' ? job.cancelledBy : undefined,
  };
}

const escapeHtml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

export function renderEmail(job: EmailJob, timeZone: string): RenderedEmail {
  const a = job.appointment;
  const when = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(a.start));
  const doctor = `${a.doctorName} (${a.specialty})`;
  const by = job.cancelledBy === 'DOCTOR' ? 'by the doctor' : job.cancelledBy === 'ADMIN' ? 'by the clinic' : 'at your request';

  const content = {
    APPOINTMENT_CONFIRMED: {
      subject: `Appointment confirmed: ${a.doctorName}, ${when}`,
      lead: `Your appointment with ${doctor} is confirmed for ${when}.`,
      method: 'REQUEST' as const,
    },
    APPOINTMENT_REMINDER: {
      subject: `Reminder: appointment with ${a.doctorName}, ${when}`,
      lead: `This is a reminder of your appointment with ${doctor} on ${when}.`,
      method: 'REQUEST' as const,
    },
    APPOINTMENT_CANCELLED: {
      subject: `Appointment cancelled: ${a.doctorName}, ${when}`,
      lead: `Your appointment with ${doctor} on ${when} was cancelled ${by}.`,
      method: 'CANCEL' as const,
    },
  }[job.template];

  const greeting = `Hello${job.patientName ? ` ${job.patientName}` : ''},`;
  const reason = a.reason ? `Reason: ${a.reason}` : '';
  const footer = 'The calendar invitation (.ics) is attached. - ClinicFlow';

  return {
    subject: content.subject,
    calendarMethod: content.method,
    text: [greeting, '', content.lead, reason, '', footer].filter((l, i, all) => l || all[i - 1]).join('\n'),
    html: `<div style="font-family:Segoe UI,Arial,sans-serif;font-size:15px;color:#1d2433">
<p>${escapeHtml(greeting)}</p>
<p><strong>${escapeHtml(content.lead)}</strong></p>
${reason ? `<p>${escapeHtml(reason)}</p>` : ''}
<p style="color:#6b7489">${escapeHtml(footer)}</p>
</div>`,
  };
}
