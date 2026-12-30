import type { AuthUser } from '@clinic/shared/contracts';
import { describe, expect, it, vi } from 'vitest';
import { createAppointmentsService, type AppointmentRepository, type AppointmentTransaction } from '../src/application/appointments.js';
import type { Appointment } from '../src/domain/appointment.js';

const patient: AuthUser = { id: 'patient', role: 'PATIENT', name: 'Ana', email: 'ana@example.com' };
const doctor = { id: 'profile', userId: 'doctor', name: 'Dr. Popescu', specialty: 'Cardiology' };
const slot = { start: '2099-01-07T07:00:00.000Z', end: '2099-01-07T07:30:00.000Z' };
const booking = { doctorId: doctor.id, start: slot.start, reason: 'Check-up' };
const appointment: Appointment = {
  id: 'appointment', patient: { id: patient.id, name: patient.name }, doctor, ...slot, reason: booking.reason,
  status: 'BOOKED', cancelledBy: null, cancelledAt: null, createdAt: '2026-01-01T00:00:00Z',
};

function setup() {
  const tx: AppointmentTransaction = {
    insert: vi.fn().mockResolvedValue({ appointment, patientEmail: patient.email }),
    cancel: vi.fn(),
    enqueue: vi.fn(),
  };
  const commit = vi.fn();
  const repository: AppointmentRepository = {
    findById: vi.fn().mockResolvedValue(appointment),
    list: vi.fn(),
    listFor: vi.fn(),
    booked: vi.fn(),
    async transaction(work) {
      const result = await work(tx);
      commit();
      return result;
    },
  };
  const onCommitted = vi.fn();
  const service = createAppointmentsService({
    repository, validateSlot: async () => ({ valid: true, slot, doctor }), onCommitted,
  });
  return { service, tx, commit, onCommitted };
}

describe('appointment transactions', () => {
  it('puts patient e-mail only in the event, and wakes the relay after commit', async () => {
    const { service, tx, commit, onCommitted } = setup();
    const result = await service.book(patient, booking, 'request');
    expect(result).toEqual(appointment);
    expect(tx.enqueue).toHaveBeenCalledWith('appointment.created', expect.objectContaining({
      appointmentId: result.id, doctorId: doctor.id, doctorUserId: doctor.userId, patientEmail: patient.email,
    }));
    expect(tx.enqueue).toHaveBeenCalledBefore(commit);
    expect(commit).toHaveBeenCalledBefore(onCommitted);
  });

  it('propagates outbox failure without committing or notifying the relay', async () => {
    const { service, tx, commit, onCommitted } = setup();
    vi.mocked(tx.enqueue).mockRejectedValue(new Error('outbox unavailable'));
    await expect(service.book(patient, booking, 'request')).rejects.toThrow('outbox unavailable');
    expect(commit).not.toHaveBeenCalled();
    expect(onCommitted).not.toHaveBeenCalled();
  });

  it('checks ownership before exposing or cancelling an appointment', async () => {
    const { service, tx } = setup();
    const stranger = { ...patient, id: 'another-patient' };
    await expect(service.get(appointment.id, stranger)).rejects.toMatchObject({ kind: 'forbidden' });
    await expect(service.cancel(appointment.id, stranger)).rejects.toMatchObject({ kind: 'forbidden' });
    expect(tx.cancel).not.toHaveBeenCalled();
  });

  it('does not enqueue a second cancellation when a concurrent request already cancelled it', async () => {
    const { service, tx, onCommitted } = setup();
    vi.mocked(tx.cancel).mockResolvedValue(undefined);
    await expect(service.cancel(appointment.id, patient)).rejects.toMatchObject({ kind: 'conflict' });
    expect(tx.enqueue).not.toHaveBeenCalled();
    expect(onCommitted).not.toHaveBeenCalled();
  });
});
