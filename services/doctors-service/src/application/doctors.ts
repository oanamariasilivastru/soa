import type { AuthUser, DoctorSummary, SlotValidation } from '@clinic/shared/contracts';
import { ApplicationError } from '@clinic/shared/errors';
import { bookingWindow, generateSlots, localDateOf, type Schedule } from '../domain/slots.js';

export interface Doctor extends DoctorSummary {
  bio: string;
  schedule: Schedule;
}

interface DoctorFilter {
  specialty?: string;
  userId?: string;
}

export interface DoctorRepository {
  list(filter: DoctorFilter): Promise<Doctor[]>;
  specialties(): Promise<string[]>;
  findById(id: string): Promise<Doctor | undefined>;
  insert(doctor: Omit<Doctor, 'id'>): Promise<Doctor | undefined>;
  updateSchedule(id: string, schedule: Schedule): Promise<Doctor | undefined>;
  remove(id: string): Promise<Doctor | undefined>;
}

function requireDoctor(doctor: Doctor | undefined) {
  if (!doctor) throw new ApplicationError('notFound', 'Doctor not found');
  return doctor;
}

export function createDoctorsService(repo: DoctorRepository, settings: { timezone: string; maxDaysAhead: number }) {
  const { timezone, maxDaysAhead } = settings;
  const get = async (id: string) => requireDoctor(await repo.findById(id));

  return {
    get,
    list: (filter: DoctorFilter) => repo.list(filter),
    specialties: () => repo.specialties(),

    slots(doctor: Doctor, date: string) {
      const { first, last, includesDay } = bookingWindow(date, timezone, maxDaysAhead);
      if (!includesDay) throw new ApplicationError('invalid', `date must be between ${first} and ${last}`);
      return {
        doctorId: doctor.id,
        date,
        timezone,
        slotMinutes: doctor.schedule.slotMinutes,
        slots: generateSlots(doctor.schedule, date, timezone),
      };
    },

    validateSlot(doctor: Doctor, start: string): SlotValidation {
      const date = localDateOf(start, timezone);
      const startMs = Date.parse(start);
      const slot = date && bookingWindow(date, timezone, maxDaysAhead).includesDay
        ? generateSlots(doctor.schedule, date, timezone).find((s) => Date.parse(s.start) === startMs)
        : undefined;
      if (!slot) return { valid: false, reason: "The requested time is not a valid slot in the doctor's schedule" };
      const { id, userId, name, specialty } = doctor;
      return { valid: true, slot, doctor: { id, userId, name, specialty } };
    },

    async create(input: Omit<Doctor, 'id' | 'schedule'> & { schedule?: Schedule }) {
      const schedule = input.schedule ?? { workingDays: [1, 2, 3, 4, 5], dayStart: '09:00', dayEnd: '17:00', slotMinutes: 30 };
      const doctor = await repo.insert({ ...input, schedule });
      if (!doctor) throw new ApplicationError('conflict', 'This user already has a doctor profile');
      return doctor;
    },

    async scheduleEditor(id: string, actor: AuthUser) {
      const doctor = await get(id);
      if (actor.role !== 'ADMIN' && (actor.role !== 'DOCTOR' || doctor.userId !== actor.id)) {
        throw new ApplicationError('forbidden', 'Doctors can only change their own schedule');
      }
      return async (schedule: Schedule) => requireDoctor(await repo.updateSchedule(doctor.id, schedule));
    },

    async remove(id: string) {
      return requireDoctor(await repo.remove(id));
    },
  };
}

export type DoctorsService = ReturnType<typeof createDoctorsService>;
