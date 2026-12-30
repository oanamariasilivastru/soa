import type { Slot } from '@clinic/shared/contracts';

interface DaySlots {
  doctorId: string;
  date: string;
  timezone: string;
  slotMinutes: number;
  slots: Slot[];
}

interface Appointment extends Slot {
  id: string;
  doctor: { name: string; specialty: string };
  reason: string;
  status: 'BOOKED' | 'CANCELLED';
}

export interface ClinicClient {
  schedule(doctorId: string, date: string): Promise<DaySlots>;
  booked(doctorId: string, from: string, to: string): Promise<Slot[]>;
  createAccount(input: { name: unknown; email: unknown; password: unknown; role: 'DOCTOR' }): Promise<{
    id: string; name: string; email: string;
  }>;
  createProfile(input: { userId: string; name: string; specialty: unknown; bio: unknown; schedule: unknown }): Promise<{ id: string }>;
  deleteAccount(id: string, options?: { ignoreMissing: boolean }): Promise<void>;
  deleteProfile(id: string): Promise<{ userId: string }>;
  appointment(id: string): Promise<Appointment>;
  calendar(input: Omit<Appointment, 'doctor'> & { doctorName: string; specialty: string }): Promise<{
    text: string; contentType: string | null;
  }>;
}

export function createWorkflows(client: ClinicClient, compensationFailed: (error: unknown, userId: string) => void) {
  return {
    async availableSlots(doctorId: string, date: string) {
      const day = await client.schedule(doctorId, date);
      if (!day.slots.length) return day;
      const booked = await client.booked(day.doctorId, day.slots[0].start, day.slots[day.slots.length - 1].end);
      const taken = new Set(booked.map((b) => Date.parse(b.start)));
      return { ...day, slots: day.slots.map((s) => ({ ...s, available: !taken.has(Date.parse(s.start)) })) };
    },

    async onboardDoctor(input: Record<string, unknown>) {
      const { name, email, password, specialty, bio, schedule } = input;
      const account = await client.createAccount({ name, email, password, role: 'DOCTOR' });
      try {
        const profile = await client.createProfile({ userId: account.id, name: account.name, specialty, bio, schedule });
        return { ...profile, account: { id: account.id, email: account.email } };
      } catch (err) {
        await client.deleteAccount(account.id).catch((undoError) => compensationFailed(undoError, account.id));
        throw err;
      }
    },

    async removeDoctor(id: string) {
      const profile = await client.deleteProfile(id);
      await client.deleteAccount(profile.userId, { ignoreMissing: true });
    },

    async appointmentCalendar(appointmentId: string) {
      const { id, doctor, start, end, reason, status } = await client.appointment(appointmentId);
      const calendar = await client.calendar({ id, doctorName: doctor.name, specialty: doctor.specialty, start, end, reason, status });
      return { id, ...calendar };
    },
  };
}

export type GatewayWorkflows = ReturnType<typeof createWorkflows>;
