export const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS appointments (
     id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
     patient_id      UUID NOT NULL,
     patient_name    TEXT NOT NULL,
     doctor_id       UUID NOT NULL,
     doctor_user_id  UUID NOT NULL,
     doctor_name     TEXT NOT NULL,
     specialty       TEXT NOT NULL,
     start_time      TIMESTAMPTZ NOT NULL,
     end_time        TIMESTAMPTZ NOT NULL,
     reason          TEXT NOT NULL DEFAULT '',
     status          TEXT NOT NULL DEFAULT 'BOOKED' CHECK (status IN ('BOOKED', 'CANCELLED')),
     cancelled_by    UUID,
     cancelled_at    TIMESTAMPTZ,
     created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
   )`,
  // The database itself guarantees no double booking, even with many service replicas.
  `CREATE UNIQUE INDEX IF NOT EXISTS uq_doctor_slot_booked ON appointments (doctor_id, start_time) WHERE status = 'BOOKED'`,
  `CREATE UNIQUE INDEX IF NOT EXISTS uq_patient_time_booked ON appointments (patient_id, start_time) WHERE status = 'BOOKED'`,
  `CREATE INDEX IF NOT EXISTS idx_appointments_patient ON appointments (patient_id, start_time)`,
  `CREATE INDEX IF NOT EXISTS idx_appointments_doctor_user ON appointments (doctor_user_id, start_time)`,
  `ALTER TABLE appointments ADD COLUMN IF NOT EXISTS patient_email TEXT NOT NULL DEFAULT ''`,
  // The appointment and its unpublished event commit together.
  `CREATE TABLE IF NOT EXISTS outbox (
     id            BIGSERIAL PRIMARY KEY,
     type          TEXT NOT NULL,
     payload       JSONB NOT NULL,
     created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
     published_at  TIMESTAMPTZ
   )`,
  `CREATE INDEX IF NOT EXISTS idx_outbox_unpublished ON outbox (id) WHERE published_at IS NULL`,
];
