import type { Pool } from '@clinic/shared/db';

export const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS users (
     id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
     email         TEXT NOT NULL UNIQUE,
     password_hash TEXT NOT NULL,
     name          TEXT NOT NULL,
     role          TEXT NOT NULL CHECK (role IN ('PATIENT', 'DOCTOR', 'ADMIN')),
     created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
   )`,
];

// Fixed IDs so other services (doctors-service) can seed matching profiles.
export const SEED_USERS = [
  { id: '00000000-0000-4000-8000-000000000001', email: 'admin@clinic.local', name: 'Clinic Admin', role: 'ADMIN' },
  { id: '00000000-0000-4000-8000-000000000101', email: 'andrei.popescu@clinic.local', name: 'Dr. Andrei Popescu', role: 'DOCTOR' },
  { id: '00000000-0000-4000-8000-000000000102', email: 'maria.ionescu@clinic.local', name: 'Dr. Maria Ionescu', role: 'DOCTOR' },
  { id: '00000000-0000-4000-8000-000000000103', email: 'elena.georgescu@clinic.local', name: 'Dr. Elena Georgescu', role: 'DOCTOR' },
  { id: '00000000-0000-4000-8000-000000000201', email: 'ana.pop@example.com', name: 'Ana Pop', role: 'PATIENT' },
] as const;

export async function seedDemoUsers(pool: Pool, passwordHash: string) {
  for (const user of SEED_USERS) {
    await pool.query(
      `INSERT INTO users (id, email, password_hash, name, role) VALUES ($1, $2, $3, $4, $5) ON CONFLICT DO NOTHING`,
      [user.id, user.email, passwordHash, user.name, user.role],
    );
  }
}
