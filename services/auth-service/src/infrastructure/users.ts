import type { Role } from '@clinic/shared/contracts';
import { isUniqueViolation, type Pool } from '@clinic/shared/db';
import type { User, UserRepository } from '../application/auth.js';

interface UserRow {
  id: string;
  email: string;
  password_hash: string;
  name: string;
  role: Role;
  created_at: Date;
}

const toUser = (row: UserRow): User => ({
  id: row.id,
  email: row.email,
  name: row.name,
  role: row.role,
  createdAt: row.created_at.toISOString(),
});

export function postgresUsers(pool: Pool): UserRepository {
  return {
    async insert(input) {
      try {
        const { rows } = await pool.query<UserRow>(
          'INSERT INTO users (email, password_hash, name, role) VALUES ($1, $2, $3, $4) RETURNING *',
          [input.email, input.passwordHash, input.name, input.role],
        );
        return toUser(rows[0]);
      } catch (err) {
        if (isUniqueViolation(err)) return undefined;
        throw err;
      }
    },

    async findByEmail(email) {
      const { rows: [row] } = await pool.query<UserRow>('SELECT * FROM users WHERE email = $1', [email]);
      return row && { user: toUser(row), passwordHash: row.password_hash };
    },

    async findById(id) {
      const { rows: [row] } = await pool.query<UserRow>('SELECT * FROM users WHERE id = $1', [id]);
      return row && toUser(row);
    },

    async remove(id) {
      const { rowCount } = await pool.query('DELETE FROM users WHERE id = $1', [id]);
      return rowCount === 1;
    },
  };
}
