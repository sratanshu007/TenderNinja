import pg from 'pg';
import { env } from '../config/env.js';

export interface DbClient {
  query<T extends pg.QueryResultRow = pg.QueryResultRow>(
    text: string,
    params?: unknown[],
  ): Promise<pg.QueryResult<T>>;
}

let _pool: pg.Pool | null = null;

export function getPool(): pg.Pool {
  if (!_pool) {
    if (!env.DATABASE_URL) {
      throw new Error('DATABASE_URL is not configured');
    }
    _pool = new pg.Pool({
      connectionString: env.DATABASE_URL,
      max: 15,
      idleTimeoutMillis: 30_000,
      ssl: env.DATABASE_URL.includes('supabase.co') ? { rejectUnauthorized: false } : undefined,
    });
  }
  return _pool;
}

export async function withTx<T>(
  db: pg.Pool,
  fn: (client: pg.PoolClient) => Promise<T>,
): Promise<T> {
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const res = await fn(client);
    await client.query('COMMIT');
    return res;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}
