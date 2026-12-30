import pg from 'pg';
import type { Logger } from 'pino';

export type Pool = pg.Pool;
export type PoolClient = pg.PoolClient;

async function waitForDatabase(pool: Pool, attempts = 30): Promise<void> {
  for (let attempt = 1; ; attempt++) {
    try {
      await pool.query('SELECT 1');
      return;
    } catch (err) {
      if (attempt >= attempts) throw err;
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
  }
}

export async function openDatabase(connectionString: string, lockId: number, statements: string[], logger: Logger): Promise<Pool> {
  const pool = new pg.Pool({ connectionString, max: 10, idleTimeoutMillis: 30_000 });
  pool.on('error', (err) => logger.error({ err }, 'Idle database client error'));
  await waitForDatabase(pool);

  // The session lock serializes migrations when several replicas start together.
  const client = await pool.connect();
  try {
    await client.query('SELECT pg_advisory_lock($1)', [lockId]);
    for (const sql of statements) await client.query(sql);
    await client.query('SELECT pg_advisory_unlock($1)', [lockId]);
  } catch (err) {
    client.release(true);
    throw err;
  }
  client.release();
  return pool;
}

export function isUniqueViolation(err: unknown): err is { code: string; constraint?: string } {
  return typeof err === 'object' && err !== null && 'code' in err && err.code === '23505';
}

export async function withTransaction<T>(pool: Pool, fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  let discard = false;
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch (rollbackError) {
      discard = true;
      throw new AggregateError([err, rollbackError], 'Database operation and rollback failed');
    }
    throw err;
  } finally {
    client.release(discard);
  }
}
