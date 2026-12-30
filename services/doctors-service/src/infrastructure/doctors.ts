import { isUniqueViolation, type Pool } from '@clinic/shared/db';
import type { Doctor, DoctorRepository } from '../application/doctors.js';

interface DoctorRow {
  id: string;
  user_id: string;
  name: string;
  specialty: string;
  bio: string;
  working_days: number[];
  day_start: string;
  day_end: string;
  slot_minutes: number;
}

const toDoctor = (row: DoctorRow): Doctor => ({
  id: row.id,
  userId: row.user_id,
  name: row.name,
  specialty: row.specialty,
  bio: row.bio,
  schedule: {
    workingDays: row.working_days.map(Number),
    dayStart: row.day_start.slice(0, 5),
    dayEnd: row.day_end.slice(0, 5),
    slotMinutes: Number(row.slot_minutes),
  },
});

export function postgresDoctors(pool: Pool): DoctorRepository {
  return {
    async list({ specialty, userId }) {
      const { rows } = await pool.query<DoctorRow>(
        `SELECT * FROM doctors
          WHERE ($1::text IS NULL OR lower(specialty) = lower($1))
            AND ($2::uuid IS NULL OR user_id = $2)
          ORDER BY name`,
        [specialty ?? null, userId ?? null],
      );
      return rows.map(toDoctor);
    },

    async specialties() {
      const { rows } = await pool.query<{ specialty: string }>('SELECT DISTINCT specialty FROM doctors ORDER BY specialty');
      return rows.map((r) => r.specialty);
    },

    async findById(id) {
      const { rows: [row] } = await pool.query<DoctorRow>('SELECT * FROM doctors WHERE id = $1', [id]);
      return row && toDoctor(row);
    },

    async insert({ userId, name, specialty, bio, schedule }) {
      try {
        const { rows } = await pool.query<DoctorRow>(
          `INSERT INTO doctors (user_id, name, specialty, bio, working_days, day_start, day_end, slot_minutes)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *`,
          [userId, name, specialty, bio, schedule.workingDays, schedule.dayStart, schedule.dayEnd, schedule.slotMinutes],
        );
        return toDoctor(rows[0]);
      } catch (err) {
        if (isUniqueViolation(err)) return undefined;
        throw err;
      }
    },

    async updateSchedule(id, schedule) {
      const { rows: [row] } = await pool.query<DoctorRow>(
        `UPDATE doctors SET working_days = $2, day_start = $3, day_end = $4, slot_minutes = $5 WHERE id = $1 RETURNING *`,
        [id, schedule.workingDays, schedule.dayStart, schedule.dayEnd, schedule.slotMinutes],
      );
      return row && toDoctor(row);
    },

    async remove(id) {
      const { rows: [row] } = await pool.query<DoctorRow>('DELETE FROM doctors WHERE id = $1 RETURNING *', [id]);
      return row && toDoctor(row);
    },
  };
}
