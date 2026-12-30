import type { AppointmentEvent, AuthUser, DoctorSummary, Slot, SlotValidation } from '@clinic/shared/contracts';
import { ApplicationError } from '@clinic/shared/errors';
import { assertAccess, assertCancellable, eventPayload, type Appointment } from '../domain/appointment.js';

interface Booking {
  doctorId: string;
  start: string;
  reason: string;
}

interface Range {
  doctorId: string;
  from: string;
  to: string;
}

interface Filters {
  status?: Appointment['status'];
  doctorId?: string;
  limit: number;
}

interface SavedAppointment {
  appointment: Appointment;
  patientEmail: string;
}

export interface AppointmentTransaction {
  insert(input: { patient: AuthUser; doctor: DoctorSummary; slot: Slot; reason: string }): Promise<
    SavedAppointment | { conflict: 'patient' | 'slot' }
  >;
  cancel(id: string, actorId: string): Promise<SavedAppointment | undefined>;
  enqueue(type: AppointmentEvent['type'], payload: AppointmentEvent['payload']): Promise<void>;
}

export interface AppointmentRepository {
  findById(id: string): Promise<Appointment | undefined>;
  listFor(userId: string, as: 'doctor' | 'patient', status?: Appointment['status']): Promise<Appointment[]>;
  list(filters: Filters): Promise<Appointment[]>;
  booked(range: Range): Promise<Slot[]>;
  transaction<T>(work: (tx: AppointmentTransaction) => Promise<T>): Promise<T>;
}

const MAX_BOOKED_RANGE_MS = 8 * 24 * 60 * 60 * 1000;

export function createAppointmentsService(deps: {
  repository: AppointmentRepository;
  validateSlot: (doctorId: string, start: string, requestId: string) => Promise<SlotValidation>;
  onCommitted: () => void;
}) {
  const { repository, validateSlot, onCommitted } = deps;

  async function find(id: string) {
    const appointment = await repository.findById(id);
    if (!appointment) throw new ApplicationError('notFound', 'Appointment not found');
    return appointment;
  }

  return {
    async book(patient: AuthUser, input: Booking, requestId: string) {
      const check = await validateSlot(input.doctorId, input.start, requestId);
      if (!check.valid) throw new ApplicationError('unprocessable', check.reason);

      const created = await repository.transaction(async (tx) => {
        const result = await tx.insert({ patient, doctor: check.doctor, slot: check.slot, reason: input.reason });
        if ('conflict' in result) {
          throw new ApplicationError('conflict', result.conflict === 'patient'
            ? 'You already have another appointment at this time'
            : 'This slot is already booked');
        }
        await tx.enqueue('appointment.created', eventPayload(result.appointment, result.patientEmail));
        return result.appointment;
      });
      onCommitted();
      return created;
    },

    mine(user: AuthUser, status?: Appointment['status']) {
      return repository.listFor(user.id, user.role === 'DOCTOR' ? 'doctor' : 'patient', status);
    },

    booked(range: Range) {
      if (Date.parse(range.to) - Date.parse(range.from) > MAX_BOOKED_RANGE_MS) {
        throw new ApplicationError('invalid', 'Range too large (max 8 days)');
      }
      return repository.booked(range);
    },

    list: (filters: Filters) => repository.list(filters),

    async get(id: string, actor: AuthUser) {
      const appointment = await find(id);
      assertAccess(appointment, actor, 'view');
      return appointment;
    },

    async cancel(id: string, actor: AuthUser) {
      const existing = await find(id);
      assertCancellable(existing, actor);

      const updated = await repository.transaction(async (tx) => {
        const result = await tx.cancel(existing.id, actor.id);
        if (!result) throw new ApplicationError('conflict', 'Appointment is already cancelled');
        await tx.enqueue('appointment.cancelled', eventPayload(result.appointment, result.patientEmail, actor));
        return result.appointment;
      });
      onCommitted();
      return updated;
    },
  };
}

export type AppointmentsService = ReturnType<typeof createAppointmentsService>;
