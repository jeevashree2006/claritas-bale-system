import { db } from '../config/db.js';

/**
 * Runs fn(conn) inside a transaction; commits on success, rolls back on any error.
 *   const id = await withTransaction(async (conn) => { await conn.execute(...); return 1; });
 */
export async function withTransaction(fn) {
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const result = await fn(conn);
    await conn.commit();
    return result;
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}
