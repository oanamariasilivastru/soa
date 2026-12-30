export interface CalendarAppointment {
  id: string;
  doctorName: string;
  specialty: string;
  start: string;
  end: string;
  reason?: string;
  status?: 'BOOKED' | 'CANCELLED';
}

export type CalendarMethod = 'PUBLISH' | 'REQUEST' | 'CANCEL';

/** 2026-11-30T07:00:00.000Z -> 20261130T070000Z */
const icsDate = (iso: string) => new Date(iso).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');

/** RFC 5545 §3.3.11 text escaping. */
const escapeText = (text: string) =>
  text.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');

/** RFC 5545 §3.1: content lines longer than 75 octets are folded (CRLF followed by a space). */
function fold(line: string): string {
  const parts: string[] = [];
  let current = '';
  let limit = 75;
  for (const char of line) {
    if (Buffer.byteLength(current + char) > limit) {
      parts.push(current);
      current = '';
      limit = 74; // continuation lines start with a space
    }
    current += char;
  }
  parts.push(current);
  return parts.join('\r\n ');
}

export function buildIcs(a: CalendarAppointment, options: { method?: CalendarMethod; now?: Date } = {}): string {
  const cancelled = options.method === 'CANCEL' || a.status === 'CANCELLED';
  const method = options.method ?? (cancelled ? 'CANCEL' : 'PUBLISH');
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//ClinicFlow//Appointments//EN',
    'CALSCALE:GREGORIAN',
    `METHOD:${method}`,
    'BEGIN:VEVENT',
    `UID:${a.id}@clinicflow.local`,
    `DTSTAMP:${icsDate((options.now ?? new Date()).toISOString())}`,
    `DTSTART:${icsDate(a.start)}`,
    `DTEND:${icsDate(a.end)}`,
    `SUMMARY:${escapeText(`Appointment with ${a.doctorName} (${a.specialty})`)}`,
    `DESCRIPTION:${escapeText(a.reason ? `Reason: ${a.reason}` : 'Clinic appointment')}`,
    'LOCATION:ClinicFlow Clinic',
    `STATUS:${cancelled ? 'CANCELLED' : 'CONFIRMED'}`,
    `SEQUENCE:${cancelled ? 1 : 0}`,
    'END:VEVENT',
    'END:VCALENDAR',
  ];
  return lines.map(fold).join('\r\n') + '\r\n';
}

const isNonEmpty = (v: unknown): v is string => typeof v === 'string' && v.trim().length > 0;
const isInstant = (v: unknown): v is string => isNonEmpty(v) && !Number.isNaN(Date.parse(v));

/** Validates untrusted input (HTTP body or queue message); returns undefined when invalid. */
export function parseCalendarAppointment(value: unknown): CalendarAppointment | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const v = value as Record<string, unknown>;
  if (!isNonEmpty(v.id) || !isNonEmpty(v.doctorName) || !isNonEmpty(v.specialty) || !isInstant(v.start) || !isInstant(v.end)) {
    return undefined;
  }
  return {
    id: v.id,
    doctorName: v.doctorName,
    specialty: v.specialty,
    start: v.start,
    end: v.end,
    reason: typeof v.reason === 'string' ? v.reason : undefined,
    status: v.status === 'CANCELLED' ? 'CANCELLED' : 'BOOKED',
  };
}
