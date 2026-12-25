import pg from 'pg';

let pool;
export async function query(text, values = []) {
  if (!process.env.DATABASE_URL) throw Object.assign(new Error('not_ready'), { status: 503 });
  if (!pool) {
    pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 3, idleTimeoutMillis: 10000, connectionTimeoutMillis: 10000 });
    pool.on('error', () => {}); // Neon closes idle connections when it sleeps; the pool opens a new one.
  }
  return (await pool.query(text, values)).rows;
}
