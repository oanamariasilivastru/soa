import type { AppointmentPayload, AuthUser, DoctorSummary, Slot } from '@clinic/shared/contracts';
import { ApplicationError } from '@clinic/shared/errors';

export interface Appointment extends Slot {
  id: string;
  patient: { id: string; name: string };
  doctor: DoctorSummary;
  reason: string;
  status: 'BOOKED' | 'CANCELLED';
  cancelledBy: string | null;
  cancelledAt: string | null;
  createdAt: string;
}

export function assertAccess(appointment: Appointment, actor: AuthUser, action: 'view' | 'cancel') {
  if (actor.role !== 'ADMIN' && actor.id !== appointment.patient.id && actor.id !== appointment.doctor.userId) {
    throw new ApplicationError('forbidden', `You can only ${action} your own appointments`);
  }
}

export function assertCancellable(appointment: Appointment, actor: AuthUser, now = Date.now()) {
  assertAccess(appointment, actor, 'cancel');
  if (appointment.status !== 'BOOKED') throw new ApplicationError('conflict', 'Appointment is already cancelled');
  if (Date.parse(appointment.start) <= now) throw new ApplicationError('conflict', 'Past appointments cannot be cancelled');
}

export function eventPayload(a: Appointment, patientEmail: string, cancelledBy?: AuthUser): AppointmentPayload {
  return {
    appointmentId: a.id,
    patientId: a.patient.id,
    patientName: a.patient.name,
    patientEmail,
    doctorId: a.doctor.id,
    doctorUserId: a.doctor.userId,
    doctorName: a.doctor.name,
    specialty: a.doctor.specialty,
    start: a.start,
    end: a.end,
    reason: a.reason,
    ...(cancelledBy && { cancelledBy: cancelledBy.id, cancelledByRole: cancelledBy.role }),
  };
}
