import { describe, expect, it } from 'vitest';
import { parseEmailJob, renderEmail } from '../src/lib/email.js';
import { buildIcs, parseCalendarAppointment } from '../src/lib/ics.js';

const appointment = {
  id: 'a1b2',
  doctorName: 'Dr. Andrei Popescu',
  specialty: 'Cardiology',
  start: '2026-11-30T07:00:00.000Z',
  end: '2026-11-30T07:30:00.000Z',
  reason: 'Check-up, blood pressure; follow-up',
};

describe('buildIcs', () => {
  const ics = buildIcs(appointment, { now: new Date('2026-11-29T12:00:00Z') });

  it('produces a valid VEVENT with UTC times and CRLF line endings', () => {
    expect(ics.startsWith('BEGIN:VCALENDAR\r\n')).toBe(true);
    expect(ics).toContain('\r\nDTSTART:20261130T070000Z\r\n');
    expect(ics).toContain('\r\nDTEND:20261130T073000Z\r\n');
    expect(ics).toContain('\r\nUID:a1b2@clinicflow.local\r\n');
    expect(ics).toContain('\r\nSTATUS:CONFIRMED\r\n');
  });

  it('escapes commas and semicolons in text values', () => {
    expect(ics).toContain('DESCRIPTION:Reason: Check-up\\, blood pressure\\; follow-up');
  });

  it('folds lines longer than 75 octets', () => {
    const long = buildIcs({ ...appointment, reason: 'x'.repeat(200) });
    for (const line of long.split('\r\n')) expect(Buffer.byteLength(line)).toBeLessThanOrEqual(75);
  });

  it('marks cancellations with METHOD:CANCEL', () => {
    const cancelled = buildIcs({ ...appointment, status: 'CANCELLED' });
    expect(cancelled).toContain('METHOD:CANCEL');
    expect(cancelled).toContain('STATUS:CANCELLED');
  });
});

describe('email jobs', () => {
  const job = { template: 'APPOINTMENT_CONFIRMED', to: 'ana.pop@example.com', patientName: 'Ana <b>Pop</b>', appointment };

  it('accepts a JSON string, bytes or an object', () => {
    expect(parseEmailJob(JSON.stringify(job)).to).toBe('ana.pop@example.com');
    expect(parseEmailJob(Buffer.from(JSON.stringify(job))).template).toBe('APPOINTMENT_CONFIRMED');
    expect(parseEmailJob(job).appointment.id).toBe('a1b2');
  });

  it('rejects invalid jobs so they end up in the dead-letter queue', () => {
    expect(() => parseEmailJob('not json')).toThrow();
    expect(() => parseEmailJob({ ...job, template: 'SPAM' })).toThrow(/template/);
    expect(() => parseEmailJob({ ...job, appointment: { id: 'x' } })).toThrow(/appointment/);
    expect(parseCalendarAppointment({ ...appointment, start: 'yesterday' })).toBeUndefined();
  });

  it('renders the local clinic time and escapes HTML', () => {
    const email = renderEmail(parseEmailJob(job), 'Europe/Bucharest');
    expect(email.subject).toContain('09:00');
    expect(email.html).toContain('Ana &lt;b&gt;Pop&lt;/b&gt;');
    expect(email.calendarMethod).toBe('REQUEST');
  });
});
