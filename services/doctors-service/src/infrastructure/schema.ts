import type { Pool } from '@clinic/shared/db';

export const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS doctors (
     id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
     user_id       UUID NOT NULL UNIQUE,
     name          TEXT NOT NULL,
     specialty     TEXT NOT NULL,
     bio           TEXT NOT NULL DEFAULT '',
     working_days  SMALLINT[] NOT NULL DEFAULT '{1,2,3,4,5}',
     day_start     TIME NOT NULL DEFAULT '09:00',
     day_end       TIME NOT NULL DEFAULT '17:00',
     slot_minutes  SMALLINT NOT NULL DEFAULT 30 CHECK (slot_minutes BETWEEN 10 AND 240),
     created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
     CHECK (day_start < day_end)
   )`,
  `CREATE INDEX IF NOT EXISTS idx_doctors_specialty ON doctors (lower(specialty))`,
];

// user_id values match the demo accounts seeded by auth-service.
export const SEED_DOCTORS = [
  {
    id: '00000000-0000-4000-8000-000000001101',
    userId: '00000000-0000-4000-8000-000000000101',
    name: 'Dr. Andrei Popescu',
    specialty: 'Cardiology',
    bio: 'Cardiologist with 15 years of experience in preventive cardiology.',
    workingDays: [1, 2, 3, 4, 5],
    dayStart: '09:00',
    dayEnd: '17:00',
    slotMinutes: 30,
  },
  {
    id: '00000000-0000-4000-8000-000000001102',
    userId: '00000000-0000-4000-8000-000000000102',
    name: 'Dr. Maria Ionescu',
    specialty: 'Dermatology',
    bio: 'Dermatologist focused on skin cancer screening and allergies.',
    workingDays: [1, 3, 5],
    dayStart: '10:00',
    dayEnd: '16:00',
    slotMinutes: 20,
  },
  {
    id: '00000000-0000-4000-8000-000000001103',
    userId: '00000000-0000-4000-8000-000000000103',
    name: 'Dr. Elena Georgescu',
    specialty: 'Pediatrics',
    bio: 'Pediatrician for children from newborns to teenagers.',
    workingDays: [2, 4, 6],
    dayStart: '08:00',
    dayEnd: '14:00',
    slotMinutes: 30,
  },
];

export async function seedDemoDoctors(pool: Pool) {
  for (const d of SEED_DOCTORS) {
    await pool.query(
      `INSERT INTO doctors (id, user_id, name, specialty, bio, working_days, day_start, day_end, slot_minutes)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) ON CONFLICT DO NOTHING`,
      [d.id, d.userId, d.name, d.specialty, d.bio, d.workingDays, d.dayStart, d.dayEnd, d.slotMinutes],
    );
  }
}
