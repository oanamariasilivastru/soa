export const ROLES = ['PATIENT', 'DOCTOR', 'ADMIN'] as const;
export type Role = (typeof ROLES)[number];

export interface AuthUser {
  id: string;
  role: Role;
  name: string;
  email: string;
}

export interface Slot {
  start: string;
  end: string;
}

export interface DoctorSummary {
  id: string;
  userId: string;
  name: string;
  specialty: string;
}

export type SlotValidation =
  | { valid: true; slot: Slot; doctor: DoctorSummary }
  | { valid: false; reason: string };

export interface AppointmentPayload extends Slot {
  appointmentId: string;
  patientId: string;
  patientName: string;
  patientEmail?: string;
  doctorId: string;
  doctorUserId: string;
  doctorName: string;
  specialty: string;
  reason: string;
  cancelledBy?: string;
  cancelledByRole?: Role;
}

export interface AppointmentEvent {
  eventId: string;
  type: 'appointment.created' | 'appointment.cancelled';
  occurredAt: string;
  payload: AppointmentPayload;
}
