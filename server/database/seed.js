/**
 * Seeds master data: roles, the two login users, warehouses, grades, machines,
 * business rules and the six AI agents. Idempotent (ON DUPLICATE KEY UPDATE).
 *   npm run db:seed
 */
import bcrypt from 'bcryptjs';
import { db } from '../src/config/db.js';

const ADMIN_EMAIL = process.env.SEED_ADMIN_EMAIL || 'admin@claritas.local';
const ADMIN_PASSWORD = process.env.SEED_ADMIN_PASSWORD || 'Admin@12345';
const MD_EMAIL = process.env.SEED_MD_EMAIL || 'md@claritas.local';
const MD_PASSWORD = process.env.SEED_MD_PASSWORD || 'Md@12345';

async function seed() {
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();

    // Roles
    await conn.query(
      `INSERT INTO roles (code, name, description) VALUES
        ('ADMIN', 'Administrator', 'Full access to every module'),
        ('MD', 'Managing Director', 'Read-only review of AI agent work, dashboard and audit trail')
       ON DUPLICATE KEY UPDATE name = VALUES(name), description = VALUES(description)`,
    );
    const [roleRows] = await conn.query('SELECT id, code FROM roles');
    const roleId = Object.fromEntries(roleRows.map((r) => [r.code, r.id]));

    // Users (password is only set on first insert – re-seeding never overwrites a changed password)
    const users = [
      ['System Admin', ADMIN_EMAIL, ADMIN_PASSWORD, roleId.ADMIN],
      ['Managing Director', MD_EMAIL, MD_PASSWORD, roleId.MD],
    ];
    for (const [name, email, password, rid] of users) {
      const hash = await bcrypt.hash(password, 10);
      await conn.query(
        `INSERT INTO users (name, email, password_hash, role_id) VALUES (?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE name = VALUES(name), role_id = VALUES(role_id)`,
        [name, email, hash, rid],
      );
    }

    // Warehouses
    await conn.query(
      `INSERT INTO warehouses (code, name, city) VALUES
        ('WH-01', 'Chennai Main Yard', 'Chennai'),
        ('WH-02', 'Coimbatore Unit', 'Coimbatore'),
        ('WH-03', 'Madurai Depot', 'Madurai')
       ON DUPLICATE KEY UPDATE name = VALUES(name), city = VALUES(city)`,
    );

    // Material grades
    await conn.query(
      `INSERT INTO material_grades (code, name) VALUES
        ('OCC', 'Old Corrugated Cardboard'),
        ('MIX', 'Mixed Paper'),
        ('PET', 'PET Plastic'),
        ('HDPE', 'HDPE Plastic')
       ON DUPLICATE KEY UPDATE name = VALUES(name)`,
    );

    // Baling machines – two per warehouse
    const [whRows] = await conn.query('SELECT id, code FROM warehouses');
    for (const wh of whRows) {
      for (const m of ['Baler 1', 'Baler 2']) {
        await conn.query(
          'INSERT INTO machines (warehouse_id, name) VALUES (?, ?) ON DUPLICATE KEY UPDATE name = name',
          [wh.id, m],
        );
      }
    }

    // Business rules – values are placeholders until the client confirms them
    await conn.query(
      `INSERT INTO business_rules (rule_key, label, value, unit, status, note) VALUES
        ('MAX_WAIT_DAYS', 'Maximum wait before exception', '15', 'days', 'PROPOSED', 'Bills unbaled beyond this raise MAX_WAIT_EXCEEDED'),
        ('SMALL_LOT_KG', 'Small-lot threshold', '500', 'kg', 'NOT_FINALIZED', 'Lots below this may be paid on exception'),
        ('YIELD_MIN_PCT', 'Minimum expected yield', '85', '%', 'PROPOSED', 'Conversions below this are flagged'),
        ('YIELD_MAX_PCT', 'Maximum expected yield', '100', '%', 'PROPOSED', 'Conversions above this are flagged'),
        ('DOWNTIME_GRACE_HRS', 'Downtime grace period', NULL, 'hours', 'TO_BE_CONFIGURED', 'Awaiting client input'),
        ('PARTIAL_PAY_PCT', 'Partial payment on exception', NULL, '%', 'TO_BE_CONFIGURED', 'Awaiting client input')
       ON DUPLICATE KEY UPDATE label = VALUES(label), unit = VALUES(unit), note = VALUES(note)`,
    );

    // AI agents
    await conn.query(
      `INSERT INTO agents (code, name, description) VALUES
        ('REPORT_INTAKE', 'Report Intake Agent', 'Loads Zoho purchase and conversion reports, rejects duplicates'),
        ('VALIDATION', 'Data Validation Agent', 'Checks quantities, rates and missing links'),
        ('FIFO_ALLOCATION', 'FIFO Allocation Agent', 'Allocates baled quantity to oldest bills per warehouse + grade'),
        ('EXCEPTION', 'Exception Agent', 'Raises max-wait, small-lot, yield and downtime exceptions'),
        ('PAYMENT_PREP', 'Payment Preparation Agent', 'Prepares eligible payment lists for Finance'),
        ('ALERT', 'Alert & Summary Agent', 'Sends daily summaries and critical alerts')
       ON DUPLICATE KEY UPDATE name = VALUES(name), description = VALUES(description)`,
    );

    await conn.commit();
    console.log('[seed] OK – roles, users, warehouses, grades, machines, business rules, agents');
    console.log(`[seed] Admin login: ${ADMIN_EMAIL}`);
    console.log(`[seed] MD login:    ${MD_EMAIL}`);
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
    await db.end();
  }
}

seed().catch((err) => {
  console.error('[seed] FAILED:', err.message);
  process.exit(1);
});
