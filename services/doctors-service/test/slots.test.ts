import { describe, expect, it } from 'vitest';
import { bookingWindow, generateSlots, type Schedule } from '../src/domain/slots.js';

const ZONE = 'Europe/Bucharest';
const LONG_AGO = new Date('2020-01-01T00:00:00Z');
const weekdays: Schedule = { workingDays: [1, 2, 3, 4, 5], dayStart: '09:00', dayEnd: '11:00', slotMinutes: 30 };

it('includes the first and last local booking dates even when UTC is still on the previous day', () => {
  const now = new Date('2030-01-06T23:30:00Z');
  expect(bookingWindow('2030-01-06', ZONE, 1, now).includesDay).toBe(false);
  expect(bookingWindow('2030-01-07', ZONE, 1, now).includesDay).toBe(true);
  expect(bookingWindow('2030-01-08', ZONE, 1, now).includesDay).toBe(true);
  expect(bookingWindow('2030-01-09', ZONE, 1, now).includesDay).toBe(false);
});

describe('generateSlots', () => {
  it('returns no slots on a day the doctor does not work', () => {
    // 2030-01-06 is a Sunday
    expect(generateSlots(weekdays, '2030-01-06', ZONE, LONG_AGO)).toEqual([]);
  });

  it('converts local clinic hours to UTC in winter (UTC+2)', () => {
    const slots = generateSlots(weekdays, '2030-01-07', ZONE, LONG_AGO);
    expect(slots.map((s) => s.start)).toEqual([
      '2030-01-07T07:00:00.000Z',
      '2030-01-07T07:30:00.000Z',
      '2030-01-07T08:00:00.000Z',
      '2030-01-07T08:30:00.000Z',
    ]);
    expect(slots.at(-1)?.end).toBe('2030-01-07T09:00:00.000Z');
  });

  it('respects daylight saving time in summer (UTC+3)', () => {
    const slots = generateSlots(weekdays, '2030-07-01', ZONE, LONG_AGO);
    expect(slots[0]?.start).toBe('2030-07-01T06:00:00.000Z');
  });

  it('drops a trailing slot that would end after the working day', () => {
    const schedule = { ...weekdays, dayEnd: '10:45' };
    expect(generateSlots(schedule, '2030-01-07', ZONE, LONG_AGO)).toHaveLength(3);
  });

  it('leaves out slots that have already started', () => {
    // 10:10 local time -> only the 10:30 slot is still bookable
    const now = new Date('2030-01-07T08:10:00Z');
    expect(generateSlots(weekdays, '2030-01-07', ZONE, now).map((s) => s.start)).toEqual(['2030-01-07T08:30:00.000Z']);
  });
});
