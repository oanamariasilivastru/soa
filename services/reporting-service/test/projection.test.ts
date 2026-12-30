import { describe, expect, it } from 'vitest';
import { ReportProjection, type StreamEvent } from '../src/application/projection.js';

const ZONE = 'Europe/Bucharest';
const NOW = new Date('2030-01-01T10:00:00Z');

function event(eventId: string, type: string, appointmentId: string, start: string, specialty = 'Cardiology'): StreamEvent {
  return {
    eventId,
    type,
    occurredAt: '2030-01-01T09:00:00.000Z',
    payload: { appointmentId, doctorId: `doc-${specialty}`, doctorName: `Dr. ${specialty}`, specialty, patientName: 'Ana Pop', start },
  };
}

describe('ReportProjection', () => {
  it('counts bookings and cancellations per specialty and doctor', () => {
    const p = new ReportProjection();
    p.apply(event('e1', 'appointment.created', 'a1', '2030-01-02T08:00:00Z'));
    p.apply(event('e2', 'appointment.created', 'a2', '2030-01-02T09:00:00Z', 'Dermatology'));
    p.apply(event('e3', 'appointment.cancelled', 'a1', '2030-01-02T08:00:00Z'));

    const s = p.summary(ZONE, NOW);
    expect(s.totals).toEqual({ booked: 2, cancelled: 1, active: 1 });
    expect(s.bySpecialty).toEqual([
      { specialty: 'Cardiology', booked: 1, cancelled: 1 },
      { specialty: 'Dermatology', booked: 1, cancelled: 0 },
    ]);
    expect(s.upcomingByDay).toEqual([{ date: '2030-01-02', count: 1 }]);
  });

  it('ignores redelivered events (at-least-once delivery)', () => {
    const p = new ReportProjection();
    const booked = event('e1', 'appointment.created', 'a1', '2030-01-02T08:00:00Z');
    expect(p.apply(booked, { partition: 0, offset: '0' })).toBe(true);
    expect(p.apply(booked, { partition: 0, offset: '1' })).toBe(false);

    const s = p.summary(ZONE, NOW);
    expect(s.totals.booked).toBe(1);
    expect(s.stream).toMatchObject({ eventsProcessed: 1, duplicatesSkipped: 1, partitions: { 0: '1' } });
  });

  it('groups upcoming appointments by local clinic day', () => {
    const p = new ReportProjection();
    // 23:30 UTC on Jan 2 is already Jan 3 in Bucharest (UTC+2); past appointments are not "upcoming".
    p.apply(event('e1', 'appointment.created', 'a1', '2030-01-02T23:30:00Z'));
    p.apply(event('e2', 'appointment.created', 'a2', '2029-12-31T08:00:00Z'));
    expect(p.summary(ZONE, NOW).upcomingByDay).toEqual([{ date: '2030-01-03', count: 1 }]);
  });
});
