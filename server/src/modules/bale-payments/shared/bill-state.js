import { query } from '../../../config/db.js';
import { writeAudit } from '../../audit/audit.service.js';
import {
  ADVANCE_BASES, BILL_STATUS, BLOCKING_EXCEPTION_STATUSES, COMMITTED_PAYMENT_STATUSES, PAYMENT_STATUS, round2,
} from './constants.js';
import { auditActor, finalizeRef, tempRef } from './db-helpers.js';

/**
 * Bill state (shared by FIFO, exceptions, approvals, payment list and the daily cycle).
 *
 * Quantities per bill (all kg):
 *   accepted      received − rejected (BR-12)
 *   allocated     baled kg FIFO gave the bill (BR-1)
 *   tolerance     shortfall written off as baled because it is within the shrinkage tolerance (BR-3)
 *   advance       kg paid BEFORE baling (exception / small lot / purchase-based) and approved
 *   covered       baled kg that only covered an advance (paid already, so not paid twice)
 *   netted        advance kg recovered from the vendor's next bills (BR-9)
 *   outstanding   advance kg still waiting for bales  = advance − covered − netted
 *   handled       allocated + tolerance + outstanding  (≥ accepted → nothing left to pay)
 *   waiting       accepted − handled − advances still pending approval
 *
 * The bill status is always DERIVED from these facts (never typed by hand), with a plain-language
 * reason and the quantities behind it, so "every status shows the reason" (FRD §11).
 */

const inList = (arr) => arr.map((v) => `'${v}'`).join(', ');
const ADV = inList(ADVANCE_BASES);
const COMMITTED = inList(COMMITTED_PAYMENT_STATUSES);
const BLOCKING = inList(BLOCKING_EXCEPTION_STATUSES);

/** Runs SQL on a transaction connection (returns rows) or on the pool when conn is null. */
export async function exec(conn, sql, params = []) {
  if (conn) { const [rows] = await conn.query(sql, params); return rows; }
  return query(sql, params);
}

/** Days that do not count towards the maximum wait (missed conversion, machine downtime) – BR-7, BR-10 */
export const PAUSED_DAYS_SQL = (b = 'b') => `(SELECT COUNT(DISTINCT pz.pause_date) FROM wait_pause_days pz
  WHERE pz.warehouse_id = ${b}.warehouse_id AND pz.pause_date > ${b}.bill_date AND pz.pause_date <= CURDATE())`;
/** Waiting clock: calendar days since the bill minus paused days */
export const WAIT_DAYS_SQL = (b = 'b') => `GREATEST(0, DATEDIFF(CURDATE(), ${b}.bill_date) - ${PAUSED_DAYS_SQL(b)})`;

const FACTS_SELECT = `
  SELECT b.id, b.bill_no, b.vendor_id, b.warehouse_id, b.grade_id, b.bill_date, b.status, b.status_reason, b.hold_reason,
         b.accepted_qty, b.rate_per_kg, b.quality_deduction_pct, b.inferior_flag,
         DATEDIFF(CURDATE(), b.bill_date) AS age_days, ${PAUSED_DAYS_SQL('b')} AS paused_days, ${WAIT_DAYS_SQL('b')} AS wait_days,
         COALESCE((SELECT SUM(a.qty) FROM allocations a WHERE a.bill_id = b.id), 0) AS allocated,
         COALESCE((SELECT SUM(p.tolerance_qty) FROM payments p WHERE p.bill_id = b.id AND p.basis = 'FIFO' AND p.status <> 'REJECTED'), 0) AS tolerance,
         COALESCE((SELECT SUM(p.qty) FROM payments p WHERE p.bill_id = b.id AND p.basis = 'FIFO' AND p.status <> 'REJECTED'), 0) AS fifo_paid,
         COALESCE((SELECT SUM(p.qty) FROM payments p WHERE p.bill_id = b.id AND p.basis IN (${ADV}) AND p.status IN (${COMMITTED})), 0) AS advance,
         COALESCE((SELECT SUM(p.qty) FROM payments p WHERE p.bill_id = b.id AND p.basis IN (${ADV}) AND p.status IN ('PENDING_APPROVAL','ON_HOLD')), 0) AS advance_pending,
         COALESCE((SELECT SUM(n.qty) FROM vendor_nettings n WHERE n.bill_id = b.id AND n.status IN ('ACTIVE','APPLIED')), 0) AS netted,
         (SELECT COUNT(*) FROM payments p WHERE p.bill_id = b.id AND p.status = 'ON_HOLD') AS held_payments,
         (SELECT COUNT(*) FROM payments p WHERE p.bill_id = b.id AND p.status <> 'REJECTED') AS active_payments,
         (SELECT COUNT(*) FROM payments p WHERE p.bill_id = b.id AND p.status IN ('PENDING_APPROVAL','APPROVED')) AS unreleased_payments,
         (SELECT COUNT(*) FROM payments p WHERE p.bill_id = b.id AND p.status = 'RELEASED') AS released_payments,
         (SELECT COUNT(*) FROM payment_exceptions e WHERE e.bill_id = b.id AND e.status IN (${BLOCKING})) AS open_exceptions,
         (SELECT COUNT(*) FROM conversion_checks cc WHERE cc.warehouse_id = b.warehouse_id AND cc.status = 'MISSING' AND cc.check_date >= b.bill_date) AS conv_missing,
         w.payment_mode
    FROM purchase_bills b JOIN warehouses w ON w.id = b.warehouse_id`;

const n = (v) => Number(v) || 0;
const kg = (v) => `${Number(round2(v)).toLocaleString('en-IN')} kg`;

/** Adds the derived quantities to a facts row */
function derive(r) {
  const accepted = n(r.accepted_qty);
  const allocated = n(r.allocated);
  const tolerance = n(r.tolerance);
  const covered = Math.max(0, round2(allocated + tolerance - n(r.fifo_paid)));
  const outstanding = Math.max(0, round2(n(r.advance) - covered - n(r.netted)));
  const baled = round2(allocated + tolerance);
  const handled = round2(baled + outstanding);
  const waiting = Math.max(0, round2(accepted - handled - n(r.advance_pending)));
  const unbaled = Math.max(0, round2(accepted - baled));
  return { ...r, accepted, allocated, tolerance, covered, outstanding, baled, handled, waiting, unbaled, waitDays: n(r.wait_days), pausedDays: n(r.paused_days) };
}

/** Facts for the given bill ids (or every bill matching `where`). Returns an array of derived rows. */
export async function billFacts(conn, { ids = null, where = null, params = [] } = {}) {
  let sql = FACTS_SELECT;
  let p = params;
  if (ids) {
    if (!ids.length) return [];
    sql += ` WHERE b.id IN (${ids.map(() => '?').join(',')})`;
    p = ids;
  } else if (where) {
    sql += ` WHERE ${where}`;
  }
  return (await exec(conn, sql, p)).map(derive);
}

/** Derives { status, reason } for one bill from its facts. `maxWait` (days) adds the clock to the reason. */
export function deriveStatus(f, { maxWait = null } = {}) {
  const clock = `day ${f.waitDays}${maxWait != null ? ` of ${maxWait}` : ''}${f.pausedDays ? `, ${f.pausedDays} day(s) paused` : ''}`;
  if (f.held_payments > 0) {
    return { status: BILL_STATUS.ON_HOLD, reason: `Payment on hold${f.hold_reason ? `: ${f.hold_reason}` : ''}` };
  }
  if (f.handled >= f.accepted - 0.01) {
    const how = f.baled >= f.accepted - 0.01
      ? (f.tolerance > 0 ? `Fully baled (${kg(f.allocated)} baled, ${kg(f.tolerance)} within shrinkage tolerance)` : `Fully baled (${kg(f.allocated)})`)
      : `Paid ahead of baling: ${kg(f.baled)} baled, ${kg(f.outstanding)} paid in advance`;
    if (f.active_payments > 0 && f.unreleased_payments === 0 && f.released_payments === 0) return { status: BILL_STATUS.PAID, reason: `${how}; paid` };
    if (f.active_payments > 0 && f.unreleased_payments === 0) return { status: BILL_STATUS.RELEASED, reason: `${how}; released to Finance` };
    return { status: BILL_STATUS.ELIGIBLE, reason: `${how}; payment waiting approval / release` };
  }
  const part = f.baled > 0 ? `Baled ${kg(f.baled)} of ${kg(f.accepted)}` : `Nothing baled yet (${kg(f.accepted)})`;
  const wait = `${kg(f.waiting)} waiting, ${clock}`;
  if (f.open_exceptions > 0) return { status: BILL_STATUS.EXCEPTION, reason: `In the exception queue – ${part}; ${wait}` };
  if (f.conv_missing > 0) return { status: BILL_STATUS.CONVERSION_PENDING, reason: `Conversion pending: the warehouse posted no conversion by the cutoff (clock paused) – ${part}` };
  if (f.allocated > 0 || f.outstanding > 0) {
    const adv = f.outstanding > 0 ? `; ${kg(f.outstanding)} paid in advance` : '';
    return { status: BILL_STATUS.PARTLY_BALED, reason: `${part}${adv}; ${wait}` };
  }
  return { status: BILL_STATUS.PENDING, reason: `${part}; ${wait}` };
}

/**
 * Recomputes status + reason for the bills and stores any change. Returns the list of changes
 * ({ billId, billNo, from, to, reason }) – write them to the audit log after the transaction commits
 * with auditBillChanges().
 */
export async function refreshBillStatuses(conn, ids, { maxWait = null } = {}) {
  const facts = await billFacts(conn, { ids: [...new Set(ids)] });
  const changes = [];
  for (const f of facts) {
    const { status, reason } = deriveStatus(f, { maxWait });
    const reasonCut = reason.slice(0, 255);
    if (status === f.status && reasonCut === f.status_reason) continue;
    await exec(
      conn,
      `UPDATE purchase_bills SET status = ?, status_reason = ?,
              status_since = IF(status = ?, status_since, NOW()),
              hold_reason = IF(? = 'ON_HOLD', hold_reason, NULL)
        WHERE id = ?`,
      [status, reasonCut, status, status, f.id],
    );
    if (status !== f.status) changes.push({ billId: f.id, billNo: f.bill_no, from: f.status, to: status, reason: reasonCut });
  }
  return changes;
}

/** FR-24: every status change is logged */
export async function auditBillChanges(changes, actor) {
  for (const c of changes) {
    await writeAudit({
      ...auditActor(actor), action: 'BILL_STATUS_CHANGED', entityType: 'purchase_bill', entityId: c.billId,
      previousValue: JSON.stringify({ status: c.from }), newValue: JSON.stringify({ status: c.to, reason: c.reason, billNo: c.billNo }),
    });
  }
}

/* ------------------------------------------------------------------ netting (BR-9) */

/**
 * Deducts the vendor's ACTIVE netting balance (oldest first) from a payment of `amount`.
 * Records each deduction in netting_applications. Returns the total netted.
 */
export async function applyNetting(conn, { vendorId, paymentId, amount }) {
  let left = round2(amount);
  if (left <= 0) return 0;
  const nets = await exec(conn,
    `SELECT id, netting_no, amount, applied_amount FROM vendor_nettings WHERE vendor_id = ? AND status = 'ACTIVE' ORDER BY id FOR UPDATE`,
    [vendorId]);
  let total = 0;
  for (const net of nets) {
    if (left <= 0) break;
    const balance = round2(n(net.amount) - n(net.applied_amount));
    if (balance <= 0) continue;
    const take = round2(Math.min(balance, left));
    await exec(conn, 'INSERT INTO netting_applications (netting_id, payment_id, amount) VALUES (?, ?, ?)', [net.id, paymentId, take]);
    const applied = round2(n(net.applied_amount) + take);
    await exec(conn, 'UPDATE vendor_nettings SET applied_amount = ?, status = ? WHERE id = ?',
      [applied, applied >= n(net.amount) - 0.005 ? 'APPLIED' : 'ACTIVE', net.id]);
    left = round2(left - take);
    total = round2(total + take);
  }
  return total;
}

/** A rejected payment gives its netted amount back to the netting, so it is recovered from a later payment. */
export async function reverseNetting(conn, paymentId) {
  const apps = await exec(conn, 'SELECT id, netting_id, amount FROM netting_applications WHERE payment_id = ? AND reversed = 0 FOR UPDATE', [paymentId]);
  for (const a of apps) {
    await exec(conn, 'UPDATE netting_applications SET reversed = 1 WHERE id = ?', [a.id]);
    await exec(conn, `UPDATE vendor_nettings SET applied_amount = GREATEST(0, applied_amount - ?), status = 'ACTIVE' WHERE id = ?`, [a.amount, a.netting_id]);
  }
  return apps.length;
}

/* ------------------------------------------------------------------ payments */

/**
 * Inserts one payment line with every number behind it (FR-8, FR-19):
 *   gross = qty × rate; quality deduction (BR-4); netting (BR-9); amount = what Finance pays.
 * Returns { id, paymentRef, qty, gross, quality, netted, amount }.
 */
export async function insertPayment(conn, {
  bill, basis, qty, toleranceQty = 0, coveredQty = 0, runId = null, status = PAYMENT_STATUS.PENDING_APPROVAL,
  approvalId = null, exceptionId = null, reason, fixedAmount = null, netting = true,
}) {
  const rate = n(bill.rate_per_kg);
  const qPct = n(bill.quality_deduction_pct);
  const gross = round2(qty * rate);
  const quality = round2(gross * qPct / 100);
  const afterQuality = fixedAmount != null ? round2(Math.min(fixedAmount, gross - quality)) : round2(gross - quality);
  const [ins] = await conn.query(
    `INSERT INTO payments (payment_ref, bill_id, run_id, basis, qty, tolerance_qty, advance_covered_qty, amount, gross_amount,
                           quality_deduction, status, approval_id, exception_id, reason)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [tempRef(), bill.id, runId, basis, round2(qty), round2(toleranceQty), round2(coveredQty), afterQuality, gross, quality,
      status, approvalId, exceptionId, String(reason || '').slice(0, 600)],
  );
  const id = ins.insertId;
  const paymentRef = await finalizeRef(conn, { table: 'payments', column: 'payment_ref', prefix: 'PAY', id });
  // Money already paid outside Claritas (netting = false) must not use up the vendor's netting balance
  const netted = netting ? await applyNetting(conn, { vendorId: bill.vendor_id, paymentId: id, amount: afterQuality }) : 0;
  const amount = round2(afterQuality - netted);
  const notes = [];
  if (quality > 0) notes.push(`quality deduction ${qPct}% (₹${quality})`);
  if (netted > 0) notes.push(`₹${netted} netted against an earlier overpayment (BR-9)`);
  const fullReason = notes.length ? `${reason}; ${notes.join('; ')}` : reason;
  await conn.query(
    `UPDATE payments SET amount = ?, netted_amount = ?, reason = ?,
            approved_amount = IF(status = 'APPROVED', ?, approved_amount) WHERE id = ?`,
    [amount, netted, String(fullReason).slice(0, 600), amount, id],
  );
  return { id, paymentRef, qty: round2(qty), gross, quality, netted, amount, reason: fullReason };
}

/** Max-wait (rule) as a number or null – used to show "day x of y" in reasons */
export async function maxWaitDays(rules) {
  return rules?.MAX_WAIT_DAYS?.value ?? null;
}
