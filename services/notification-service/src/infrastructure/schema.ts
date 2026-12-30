export const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS notifications (
     id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
     user_id         UUID NOT NULL,
     event_id        TEXT NOT NULL,
     type            TEXT NOT NULL,
     title           TEXT NOT NULL,
     message         TEXT NOT NULL,
     appointment_id  UUID,
     read_at         TIMESTAMPTZ,
     created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
     -- Idempotent consumer: the same event never creates two notifications for one user.
     UNIQUE (event_id, user_id)
   )`,
  `CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications (user_id, created_at DESC)`,
  `CREATE TABLE IF NOT EXISTS reminders (
     id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
     appointment_id  UUID NOT NULL,
     user_id         UUID NOT NULL,
     doctor_name     TEXT NOT NULL,
     start_time      TIMESTAMPTZ NOT NULL,
     remind_at       TIMESTAMPTZ NOT NULL,
     sent_at         TIMESTAMPTZ,
     cancelled_at    TIMESTAMPTZ,
     UNIQUE (appointment_id, user_id)
   )`,
  `CREATE INDEX IF NOT EXISTS idx_reminders_due ON reminders (remind_at) WHERE sent_at IS NULL AND cancelled_at IS NULL`,
  // The e-mail job is saved with the reminder until it fires.
  `ALTER TABLE reminders ADD COLUMN IF NOT EXISTS email_job JSONB`,
  // Transactional outbox for e-mail commands sent to RabbitMQ.
  `CREATE TABLE IF NOT EXISTS email_outbox (
     id            BIGSERIAL PRIMARY KEY,
     dedupe_key    TEXT NOT NULL UNIQUE,
     payload       JSONB NOT NULL,
     created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
     published_at  TIMESTAMPTZ
   )`,
  `CREATE INDEX IF NOT EXISTS idx_email_outbox_unpublished ON email_outbox (id) WHERE published_at IS NULL`,
];
