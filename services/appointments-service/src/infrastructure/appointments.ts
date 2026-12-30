import { isUniqueViolation, withTransaction, type Pool, type PoolClient } from '@clinic/shared/db';
import type { AppointmentRepository, AppointmentTransaction } from '../application/appointments.js';
import type { Appointment } from '../domain/appointment.js';

interface AppointmentRow {
  id: string;
  patient_id: string;
  patient_name: string;
  patient_email: string;
  doctor_id: string;
  doctor_user_id: string;
  doctor_name: string;
  specialty: string;
  start_time: Date;
  end_time: Date;
  reason: string;
  status: Appointment['status'];
  cancelled_by: string | null;
  cancelled_at: Date | null;
  created_at: Date;
}

const toAppointment = (r: AppointmentRow): Appointment => ({
  id: r.id,
  patient: { id: r.patient_id, name: r.patient_name },
  doctor: { id: r.doctor_id, userId: r.doctor_user_id, name: r.doctor_name, specialty: r.specialty },
  start: r.start_time.toISOString(),
  end: r.end_time.toISOString(),
  reason: r.reason,
  status: r.status,
  cancelledBy: r.cancelled_by,
  cancelledAt: r.cancelled_at?.toISOString() ?? null,
  createdAt: r.created_at.toISOString(),
});

function writes(client: PoolClient): AppointmentTransaction {
  return {
    async insert({ patient, doctor, slot, reason }) {
      try {
        const { rows: [row] } = await client.query<AppointmentRow>(
          `INSERT INTO appointments (patient_id, patient_name, patient_email, doctor_id, doctor_user_id, doctor_name, specialty, start_time, end_time, reason)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING *`,
          [patient.id, patient.name, patient.email, doctor.id, doctor.userId, doctor.name, doctor.specialty, slot.start, slot.end, reason],
        );
        return { appointment: toAppointment(row), patientEmail: row.patient_email };
      } catch (err) {
        if (!isUniqueViolation(err)) throw err;
        return { conflict: err.constraint === 'uq_patient_time_booked' ? 'patient' : 'slot' };
      }
    },

    async cancel(id, actorId) {
      const { rows: [row] } = await client.query<AppointmentRow>(
        `UPDATE appointments SET status = 'CANCELLED', cancelled_by = $2, cancelled_at = now()
          WHERE id = $1 AND status = 'BOOKED' RETURNING *`,
        [id, actorId],
      );
      return row && { appointment: toAppointment(row), patientEmail: row.patient_email };
    },

    async enqueue(type, payload) {
      await client.query('INSERT INTO outbox (type, payload) VALUES ($1, $2)', [type, payload]);
    },
  };
}

export function postgresAppointments(pool: Pool): AppointmentRepository {
  return {
    async findById(id) {
      const { rows: [row] } = await pool.query<AppointmentRow>('SELECT * FROM appointments WHERE id = $1', [id]);
      return row && toAppointment(row);
    },

    async listFor(userId, as, status) {
      const column = as === 'doctor' ? 'doctor_user_id' : 'patient_id';
      const { rows } = await pool.query<AppointmentRow>(
        `SELECT * FROM appointments WHERE ${column} = $1 AND ($2::text IS NULL OR status = $2) ORDER BY start_time`,
        [userId, status ?? null],
      );
      return rows.map(toAppointment);
    },

    async booked({ doctorId, from, to }) {
      const { rows } = await pool.query<{ start_time: Date; end_time: Date }>(
        `SELECT start_time, end_time FROM appointments
          WHERE doctor_id = $1 AND status = 'BOOKED' AND start_time >= $2 AND start_time < $3
          ORDER BY start_time`,
        [doctorId, from, to],
      );
      return rows.map((r) => ({ start: r.start_time.toISOString(), end: r.end_time.toISOString() }));
    },

    async list({ status, doctorId, limit }) {
      const { rows } = await pool.query<AppointmentRow>(
        `SELECT * FROM appointments
          WHERE ($1::text IS NULL OR status = $1) AND ($2::uuid IS NULL OR doctor_id = $2)
          ORDER BY start_time DESC LIMIT $3`,
        [status ?? null, doctorId ?? null, limit],
      );
      return rows.map(toAppointment);
    },

    transaction: (work) => withTransaction(pool, (client) => work(writes(client))),
  };
}
