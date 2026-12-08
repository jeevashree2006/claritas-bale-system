/**
 * DEMO data for testing the Money Out flow (owner: Jeeva). NOT for production.
 *   node database/seed-demo.js          → insert / refresh demo rows
 *   node database/seed-demo.js --clean  → remove every demo row (and Money Out rows that point to them)
 *
 * Every demo row is tagged so it can be found and removed:
 *   vendors.vendor_code  DEMO-P / DEMO-Q / DEMO-R
 *   purchase_bills.bill_no  DEMO-B-*
 *   conversions.conversion_no  DEMO-C-*
 *   machine_downtimes.downtime_no  DEMO-DT-*
 * Dates are relative to today so the max-wait rule keeps producing the same cases.
 * Requires `npm run db:seed` first (warehouses, grades, machines, business rules).
 */
import { db } from '../src/config/db.js';

const CLEAN = process.argv.includes('--clean');

const daysAgo = (n) => {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return d.toISOString().slice(0, 10);
};

const VENDORS = [
  ['DEMO-P', 'Vendor P (demo)', 'WH-01', 'OCC'],
  ['DEMO-Q', 'Vendor Q (demo)', 'WH-02', 'MIX'],
  ['DEMO-R', 'Vendor R (demo)', 'WH-01', 'PET'],
];

// bill_no, vendor, days ago, warehouse, grade, received kg, rejected kg, rate ₹/kg, what it tests
const BILLS = [
  ['DEMO-B-001', 'DEMO-P', 36, 'WH-01', 'OCC', 6000, 0, 14.0, 'oldest OCC bill – allocated first, fully'],
  ['DEMO-B-002', 'DEMO-Q', 28, 'WH-01', 'OCC', 4200, 200, 14.5, 'second OCC bill – partial allocation; rejected kg excluded'],
  ['DEMO-B-003', 'DEMO-R', 13, 'WH-01', 'OCC', 3000, 0, 14.2, 'newest OCC bill – nothing left to allocate'],
  ['DEMO-B-004', 'DEMO-Q', 33, 'WH-02', 'MIX', 5000, 0, 9.0, 'other warehouse – partial; max wait exceeded'],
  ['DEMO-B-005', 'DEMO-P', 20, 'WH-02', 'MIX', 2500, 0, 9.2, 'MIX bill with no baled stock left – max wait exceeded'],
  ['DEMO-B-006', 'DEMO-R', 30, 'WH-01', 'PET', 1200, 0, 28.0, 'same warehouse, other grade – allocated separately'],
  ['DEMO-B-007', 'DEMO-P', 7, 'WH-03', 'HDPE', 400, 0, 32.0, 'small lot (< SMALL_LOT_KG); warehouse with machine down'],
];

// conversion_no, days ago, warehouse, grade, loose kg, baled kg (yield = baled / loose)
const CONVERSIONS = [
  ['DEMO-C-001', 18, 'WH-01', 'OCC', 7000, 6300],   // 90 %
  ['DEMO-C-002', 5, 'WH-01', 'OCC', 2600, 2300],    // 88.5 %
  ['DEMO-C-003', 10, 'WH-02', 'MIX', 4000, 3100],   // 77.5 % → unusual yield
  ['DEMO-C-004', 8, 'WH-01', 'PET', 1500, 1400],    // 93.3 % – 200 kg more than PET bills need
];

async function clean(conn) {
  const billIds = `(SELECT id FROM purchase_bills WHERE bill_no LIKE 'DEMO-B-%')`;
  const convIds = `(SELECT id FROM conversions WHERE conversion_no LIKE 'DEMO-C-%')`;
  // FIFO runs that touched demo rows – removed below once they have no rows left
  const [runRows] = await conn.query(
    `SELECT DISTINCT run_id FROM allocations WHERE bill_id IN ${billIds} OR conversion_id IN ${convIds}
     UNION SELECT DISTINCT run_id FROM payments WHERE run_id IS NOT NULL AND bill_id IN ${billIds}`,
  );
  const runIds = runRows.map((r) => r.run_id);
  // Money Out rows first (children before parents); payments.approval_id ↔ approvals.payment_id is circular
  await conn.query(`UPDATE payments SET approval_id = NULL WHERE bill_id IN ${billIds}`);
  await conn.query(`DELETE FROM approvals WHERE payment_id IN (SELECT id FROM payments WHERE bill_id IN ${billIds})
                     OR exception_id IN (SELECT id FROM payment_exceptions WHERE bill_id IN ${billIds} OR conversion_id IN ${convIds})`);
  await conn.query(`DELETE FROM payments WHERE bill_id IN ${billIds}`);
  await conn.query(`DELETE FROM payment_exceptions WHERE bill_id IN ${billIds} OR conversion_id IN ${convIds}`);
  await conn.query(`DELETE FROM allocations WHERE bill_id IN ${billIds} OR conversion_id IN ${convIds}`);
  if (runIds.length) {
    await conn.query(
      `DELETE FROM fifo_runs WHERE id IN (?)
         AND id NOT IN (SELECT run_id FROM allocations)
         AND id NOT IN (SELECT run_id FROM payments WHERE run_id IS NOT NULL)`,
      [runIds],
    );
  }
  // Material In demo rows
  await conn.query(`DELETE FROM machine_downtimes WHERE downtime_no LIKE 'DEMO-DT-%'`);
  await conn.query(`DELETE FROM conversions WHERE conversion_no LIKE 'DEMO-C-%'`);
  await conn.query(`DELETE FROM purchase_bills WHERE bill_no LIKE 'DEMO-B-%'`);
  await conn.query(`DELETE FROM vendors WHERE vendor_code LIKE 'DEMO-%'`);
}

async function run() {
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    await clean(conn);

    if (!CLEAN) {
      const [wh] = await conn.query('SELECT id, code FROM warehouses');
      const [gr] = await conn.query('SELECT id, code FROM material_grades');
      const W = Object.fromEntries(wh.map((r) => [r.code, r.id]));
      const G = Object.fromEntries(gr.map((r) => [r.code, r.id]));
      if (!W['WH-01'] || !G.OCC) throw new Error('Master data missing – run `npm run db:seed` first.');

      for (const [code, name, w, g] of VENDORS) {
        await conn.query(
          `INSERT INTO vendors (vendor_code, name, warehouse_id, grade_id, status) VALUES (?, ?, ?, ?, 'ACTIVE')`,
          [code, name, W[w], G[g]],
        );
      }
      const [vs] = await conn.query(`SELECT id, vendor_code FROM vendors WHERE vendor_code LIKE 'DEMO-%'`);
      const V = Object.fromEntries(vs.map((r) => [r.vendor_code, r.id]));

      for (const [no, v, ago, w, g, recv, rej, rate, note] of BILLS) {
        await conn.query(
          `INSERT INTO purchase_bills (bill_no, vendor_id, bill_date, warehouse_id, grade_id, received_qty, rejected_qty, rate_per_kg, status, remarks)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'RECEIVED', ?)`,
          [no, V[v], daysAgo(ago), W[w], G[g], recv, rej, rate, `DEMO: ${note}`],
        );
      }
      for (const [no, ago, w, g, loose, baled] of CONVERSIONS) {
        await conn.query(
          `INSERT INTO conversions (conversion_no, conversion_date, warehouse_id, grade_id, loose_qty, baled_qty, status, note)
           VALUES (?, ?, ?, ?, ?, ?, 'VERIFIED', 'DEMO data')`,
          [no, daysAgo(ago), W[w], G[g], loose, baled],
        );
      }
      const [[machine]] = await conn.query('SELECT id FROM machines WHERE warehouse_id = ? ORDER BY id LIMIT 1', [W['WH-03']]);
      if (machine) {
        await conn.query(
          `INSERT INTO machine_downtimes (downtime_no, warehouse_id, machine_id, start_at, reason, status)
           VALUES ('DEMO-DT-001', ?, ?, DATE_SUB(NOW(), INTERVAL 3 DAY), 'DEMO: hydraulic failure', 'ACTIVE')`,
          [W['WH-03'], machine.id],
        );
      }
    }

    await conn.commit();
    console.log(CLEAN
      ? '[seed-demo] demo rows removed'
      : `[seed-demo] OK – ${VENDORS.length} vendors, ${BILLS.length} bills, ${CONVERSIONS.length} conversions, 1 downtime (all tagged DEMO-)`);
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
    await db.end();
  }
}

run().catch((err) => {
  console.error('[seed-demo] FAILED:', err.message);
  process.exit(1);
});
