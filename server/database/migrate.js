/**
 * Creates the database (if missing) and applies schema.sql.
 * Safe to re-run: every statement is CREATE ... IF NOT EXISTS.
 *   npm run db:migrate
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mysql from 'mysql2/promise';
import { env } from '../src/config/env.js';

const here = path.dirname(fileURLToPath(import.meta.url));

async function migrate() {
  const { host, port, user, password, database, allowPublicKeyRetrieval } = env.db;
  const conn = await mysql.createConnection({ host, port, user, password, allowPublicKeyRetrieval, multipleStatements: true });
  try {
    await conn.query(
      `CREATE DATABASE IF NOT EXISTS \`${database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`,
    );
    await conn.query(`USE \`${database}\``);

    const schema = await fs.readFile(path.join(here, 'schema.sql'), 'utf8');
    await conn.query(schema);

    // Optional incremental migrations: database/migrations/001_xxx.sql, 002_xxx.sql ...
    const migDir = path.join(here, 'migrations');
    await conn.query(
      `CREATE TABLE IF NOT EXISTS schema_migrations (
         name VARCHAR(160) PRIMARY KEY,
         applied_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
       ) ENGINE=InnoDB`,
    );
    const files = (await fs.readdir(migDir).catch(() => [])).filter((f) => f.endsWith('.sql')).sort();
    const [doneRows] = await conn.query('SELECT name FROM schema_migrations');
    const done = new Set(doneRows.map((r) => r.name));
    for (const file of files) {
      if (done.has(file)) continue;
      await conn.query(await fs.readFile(path.join(migDir, file), 'utf8'));
      await conn.query('INSERT INTO schema_migrations (name) VALUES (?)', [file]);
      console.log(`[migrate] applied ${file}`);
    }

    const [tables] = await conn.query('SHOW TABLES');
    console.log(`[migrate] OK – ${tables.length} tables in ${database}@${host}:${port}`);
  } finally {
    await conn.end();
  }
}

migrate().catch((err) => {
  console.error('[migrate] FAILED:', err.message);
  process.exit(1);
});
