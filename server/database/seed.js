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
      for (const n of [1, 2]) {
        await conn.query(
          `INSERT INTO machines (warehouse_id, code, name, machine_type) VALUES (?, ?, ?, 'Hydraulic baler')
           ON DUPLICATE KEY UPDATE code = COALESCE(code, VALUES(code))`,
          [wh.id, `${wh.code}-B${n}`, `Baler ${n}`],
        );
      }
    }

    // Business rules – no values are assumed. Each rule stays PENDING_CONFIRMATION with an empty
    // value until the Admin enters the client-approved value and confirms it on the Business Rules screen.
    // Re-seeding never overwrites a value or status that was already set.
    await conn.query(
      `INSERT INTO business_rules (rule_key, label, description, value, unit, status, note) VALUES
        ('SHRINKAGE_TOLERANCE_PCT', 'Shrinkage tolerance', 'Accepted weight loss between loose material and bales', NULL, '%', 'PENDING_CONFIRMATION', 'Awaiting client confirmation'),
        ('MAX_WAIT_DAYS', 'Maximum waiting period', 'Days a bill can wait for baling before an exception is raised', NULL, 'days', 'PENDING_CONFIRMATION', 'Awaiting client confirmation'),
        ('SMALL_LOT_KG', 'Small lot threshold', 'Lots below this quantity may be paid on exception', NULL, 'kg', 'PENDING_CONFIRMATION', 'Awaiting client confirmation'),
        ('DOWNTIME_THRESHOLD_HRS', 'Machine downtime threshold', 'Downtime longer than this pauses max-wait exceptions for the warehouse', NULL, 'hours', 'PENDING_CONFIRMATION', 'Awaiting client confirmation'),
        ('YIELD_MIN_PCT', 'Minimum expected yield', 'Conversions below this yield are highlighted for review', NULL, '%', 'PENDING_CONFIRMATION', 'Awaiting client confirmation'),
        ('YIELD_MAX_PCT', 'Maximum expected yield', 'Conversions above this yield are highlighted for review', NULL, '%', 'PENDING_CONFIRMATION', 'Awaiting client confirmation'),
        ('PARTIAL_PAY_PCT', 'Partial payment on exception', 'Share of the amount that may be released on a partial approval', NULL, '%', 'PENDING_CONFIRMATION', 'Awaiting client confirmation')
       ON DUPLICATE KEY UPDATE label = VALUES(label), description = VALUES(description), unit = VALUES(unit)`,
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
