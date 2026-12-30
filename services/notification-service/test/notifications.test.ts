import type { AppointmentEvent } from '@clinic/shared/contracts';
import { describe, expect, it, vi } from 'vitest';
import {
  createNotificationService, type NotificationRepository, type NotificationTransaction,
} from '../src/application/notifications.js';

const booking: AppointmentEvent = {
  type: 'appointment.created',
  eventId: 'event-1',
  occurredAt: '2030-01-01T10:00:00Z',
  payload: {
    appointmentId: 'appointment',
    patientId: 'patient', patientName: 'Ana', patientEmail: 'ana@example.com',
    doctorId: 'profile', doctorUserId: 'doctor', doctorName: 'Dr. Popescu', specialty: 'Cardiology',
    start: '2030-01-03T08:00:00Z', end: '2030-01-03T08:30:00Z', reason: 'Check-up',
  },
};

function setup() {
  const tx: NotificationTransaction = {
    insert: vi.fn<NotificationTransaction['insert']>(async ({ userId, type, title, message, appointmentId }) => ({
      userId,
      notification: { id: 'notification', type, title, message, appointmentId, read: false, createdAt: booking.occurredAt },
    })),
    enqueueEmail: vi.fn(),
    scheduleReminder: vi.fn(),
    cancelReminders: vi.fn(),
    claimDueReminders: vi.fn(),
  };
  const commit = vi.fn();
  const repository: NotificationRepository = {
    list: vi.fn(),
    markRead: vi.fn(),
    async transaction(work) {
      const result = await work(tx);
      commit();
      return result;
    },
  };
  const push = vi.fn();
  const onEmailQueued = vi.fn();
  const service = createNotificationService({ repository, timezone: 'Europe/Bucharest', reminderLeadMinutes: 60, push, onEmailQueued });
  return { service, tx, commit, push, onEmailQueued };
}

describe('appointment notifications', () => {
  it('schedules the reminder with the e-mail, then pushes only after commit', async () => {
    const { service, tx, commit, push, onEmailQueued } = setup();
    await service.handle(booking);
    expect(tx.enqueueEmail).toHaveBeenCalledWith('event-1:confirmation', expect.objectContaining({
      template: 'APPOINTMENT_CONFIRMED', to: booking.payload.patientEmail,
    }));
    expect(tx.scheduleReminder).toHaveBeenCalledWith(expect.objectContaining({
      remindAt: new Date('2030-01-03T07:00:00Z'),
      emailJob: expect.objectContaining({ template: 'APPOINTMENT_REMINDER' }),
    }));
    expect(commit).toHaveBeenCalledBefore(push);
    expect(commit).toHaveBeenCalledBefore(onEmailQueued);
    expect(push.mock.calls.map(([userId]) => userId)).toEqual(['doctor', 'patient']);
  });

  it('does not emit or wake the relay when scheduling fails', async () => {
    const { service, tx, push, onEmailQueued } = setup();
    vi.mocked(tx.scheduleReminder).mockRejectedValue(new Error('storage failed'));
    await expect(service.handle(booking)).rejects.toThrow('storage failed');
    expect(push).not.toHaveBeenCalled();
    expect(onEmailQueued).not.toHaveBeenCalled();
  });

  it('does not push notifications that the store identified as duplicates', async () => {
    const { service, tx, push } = setup();
    vi.mocked(tx.insert).mockResolvedValue(undefined);
    expect(await service.handle(booking)).toBe(0);
    expect(push).not.toHaveBeenCalled();
  });

  it.each([
    ['PATIENT', ['doctor']],
    ['DOCTOR', ['patient']],
    ['ADMIN', ['doctor', 'patient']],
  ] as const)('notifies the correct recipients when a %s cancels', async (cancelledByRole, recipients) => {
    const { service, tx, push } = setup();
    await service.handle({ ...booking, type: 'appointment.cancelled', payload: { ...booking.payload, cancelledByRole } });
    expect(push.mock.calls.map(([userId]) => userId)).toEqual(recipients);
    expect(tx.cancelReminders).toHaveBeenCalledWith(booking.payload.appointmentId);
    expect(tx.enqueueEmail).toHaveBeenCalledWith('event-1:cancellation', expect.objectContaining({ cancelledBy: cancelledByRole }));
  });
});
