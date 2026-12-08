import mysql from 'mysql2/promise';
import { env } from './env.js';

/**
 * One shared connection pool for the whole API.
 * Every module imports `db` (or the `query` helper) from here – never create
 * a separate connection inside a module.
 */
export const db = mysql.createPool({
  host: env.db.host,
  port: env.db.port,
  user: env.db.user,
  password: env.db.password,
  database: env.db.database,
  connectionLimit: env.db.connectionLimit,
  allowPublicKeyRetrieval: env.db.allowPublicKeyRetrieval,
  waitForConnections: true,
  decimalNumbers: true,
  dateStrings: true,
  timezone: '+05:30',
});

/** Run a parameterised query and return the rows. Always use `?` placeholders. */
export async function query(sql, params = []) {
  const [rows] = await db.execute(sql, params);
  return rows;
}

/** Checks the database is reachable; used at start-up and by /api/health. */
export async function pingDatabase() {
  const [rows] = await db.query('SELECT 1 AS ok');
  return rows[0].ok === 1;
}
