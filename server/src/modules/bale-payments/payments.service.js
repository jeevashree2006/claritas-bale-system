import { query } from '../../config/db.js';
import { ApiError } from '../../utils/http.js';
import { writeAudit } from '../audit/audit.service.js';
import { PAYMENT_STATUS, BILL_STATUS, BLOCKING_EXCEPTION_STATUSES, round2 } from './shared/constants.js';
import { withTransaction, parsePaging, paged, auditActor } from './shared/db-helpers.js';
import { auditBillChanges, refreshBillStatuses } from './shared/bill-state.js';

/**
 * Bale Payments › Payment List (owner: Jeeva).
 * Hands approved payments to Finance: RELEASE (APPROVED → RELEASED, allocations locked, bill RELEASED)
 * and MARK PAID (RELEASED → PAID with the Zoho payment reference, bill PAID).
 * Nothing is sent to Zoho from here – Finance pays in Zoho Books and records the reference.
 */

const ALL_STATUSES = Object.values(PAYMENT_STATUS);
/** Statuses the Payment List shows when no status filter is given */
const DEFAULT_STATUSES = [PAYMENT_STATUS.APPROVED, PAYMENT_STATUS.RELEASED, PAYMENT_STATUS.PAID];
const EXPORT_CAP = 5000;
const BATCH_CAP = 200;

/** Amount handed to Finance: the approved amount (full / partial), falling back to the FIFO amount */
const PAYABLE_SQL = 'COALESCE(p.approved_amount, p.amount)';

const SELECT_SQL = `
  SELECT p.id, p.payment_ref, p.bill_id, p.run_id, p.basis, p.qty, p.amount, p.approved_amount,
         p.gross_amount, p.quality_deduction, p.netted_amount, p.tolerance_qty, p.advance_covered_qty, p.reason, p.exception_id,
         b.status_reason AS bill_status_reason,
         ${PAYABLE_SQL} AS payable_amount, p.status, p.approval_id,
         p.released_by, ur.name AS released_by_name, p.released_at,
         p.paid_by, up.name AS paid_by_name, p.paid_at, p.zoho_payment_ref,
         p.created_at, p.updated_at,
         b.bill_no, b.bill_date, b.status AS bill_status, b.accepted_qty, b.rate_per_kg,
         v.id AS vendor_id, v.vendor_code, v.name AS vendor_name,
         w.id AS warehouse_id, w.code AS warehouse_code, w.name AS warehouse_name,
         g.code AS grade_code, g.name AS grade_name,
         fr.run_no,
         la.decision AS last_decision, la.decided_at AS approved_at, ua.name AS approver_name
    FROM payments p
    JOIN purchase_bills b   ON b.id = p.bill_id
    JOIN vendors v          ON v.id = b.vendor_id
    JOIN warehouses w       ON w.id = b.warehouse_id
    JOIN material_grades g  ON g.id = b.grade_id
    LEFT JOIN fifo_runs fr  ON fr.id = p.run_id
    LEFT JOIN users ur      ON ur.id = p.released_by
    LEFT JOIN users up      ON up.id = p.paid_by
    LEFT JOIN approvals la  ON la.id = (
      SELECT a2.id FROM approvals a2 WHERE a2.payment_id = p.id ORDER BY a2.decided_at DESC, a2.id DESC LIMIT 1)
    LEFT JOIN users ua      ON ua.id = la.decided_by`;

const FROM_FOR_FILTERS = `
    FROM payments p
    JOIN purchase_bills b ON b.id = p.bill_id
    JOIN vendors v        ON v.id = b.vendor_id`;

const isDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);

/** Parses the list filters into SQL. `withStatus=false` is used for the tab counts. */
function buildFilters(q = {}, { withStatus = true } = {}) {
  const where = [];
  const params = [];

  if (withStatus) {
    const requested = String(q.status || '').split(',').map((s) => s.trim().toUpperCase()).filter(Boolean);
    const statuses = requested.includes('ALL') ? ALL_STATUSES : requested.length ? requested : DEFAULT_STATUSES;
    const invalid = statuses.filter((s) => !ALL_STATUSES.includes(s));
    if (invalid.length) throw new ApiError(400, `Unknown payment status: ${invalid.join(', ')}`);
    where.push(`p.status IN (${statuses.map(() => '?').join(',')})`);
    params.push(...statuses);
  }

  const search = String(q.search || '').trim().slice(0, 100);
  if (search) {
    const like = `%${search}%`;
    where.push('(v.name LIKE ? OR v.vendor_code LIKE ? OR b.bill_no LIKE ? OR p.payment_ref LIKE ? OR p.zoho_payment_ref LIKE ?)');
    params.push(like, like, like, like, like);
  }

  // "Today's list" for Finance: approved and waiting release, or prepared / released today
  if (String(q.today || '') === '1') {
    where.push(`(p.status = 'APPROVED' OR DATE(COALESCE(p.released_at, p.created_at)) = CURDATE())`);
  }

  if (q.warehouseId) {
    const wid = parseInt(q.warehouseId, 10);
    if (!Number.isInteger(wid) || wid <= 0) throw new ApiError(400, 'Invalid warehouse');
    where.push('b.warehouse_id = ?');
    params.push(wid);
  }

  // Date range applies to the date that matters for each status:
  // paid_at for PAID, released_at for RELEASED, otherwise when the payment was prepared.
  const dateExpr = 'DATE(COALESCE(p.paid_at, p.released_at, p.created_at))';
  if (q.from) {
    if (!isDate(q.from)) throw new ApiError(400, 'from must be YYYY-MM-DD');
    where.push(`${dateExpr} >= ?`);
    params.push(q.from);
  }
  if (q.to) {
    if (!isDate(q.to)) throw new ApiError(400, 'to must be YYYY-MM-DD');
    where.push(`${dateExpr} <= ?`);
    params.push(q.to);
  }
  if (isDate(q.from) && isDate(q.to) && q.from > q.to) throw new ApiError(400, 'From date must be on or before To date');

  return { sql: where.length ? `WHERE ${where.join(' AND ')}` : '', params };
}

const ORDER_SQL = `ORDER BY FIELD(p.status, 'APPROVED', 'RELEASED', 'PAID', 'ON_HOLD', 'PENDING_APPROVAL', 'REJECTED'),
         COALESCE(p.paid_at, p.released_at, p.updated_at) DESC, p.id DESC`;

export async function listPayments(q) {
  const paging = parsePaging(q);
  const f = buildFilters(q);
  const countFilters = buildFilters(q, { withStatus: false });

  const [rows, totalRows, countRows] = await Promise.all([
    query(`${SELECT_SQL} ${f.sql} ${ORDER_SQL} LIMIT ${paging.pageSize} OFFSET ${paging.offset}`, f.params),
    query(`SELECT COUNT(*) AS total ${FROM_FOR_FILTERS} ${f.sql}`, f.params),
    query(
      `SELECT p.status, COUNT(*) AS n, COALESCE(SUM(${PAYABLE_SQL}), 0) AS amount
       ${FROM_FOR_FILTERS} ${countFilters.sql} GROUP BY p.status`,
      countFilters.params,
    ),
  ]);

  const counts = Object.fromEntries(ALL_STATUSES.map((s) => [s, 0]));
  const amounts = Object.fromEntries(ALL_STATUSES.map((s) => [s, 0]));
  countRows.forEach((r) => { counts[r.status] = Number(r.n); amounts[r.status] = round2(r.amount); });
  counts.ALL = Object.values(counts).reduce((a, b) => a + b, 0);

  return { ...paged(rows, totalRows[0]?.total, paging), counts, amounts };
}

export async function exportPayments(q) {
  const f = buildFilters(q);
  const rows = await query(`${SELECT_SQL} ${f.sql} ${ORDER_SQL} LIMIT ${EXPORT_CAP + 1}`, f.params);
  const truncated = rows.length > EXPORT_CAP;
  return { rows: truncated ? rows.slice(0, EXPORT_CAP) : rows, truncated, cap: EXPORT_CAP };
}

export async function listWarehouses() {
  return query('SELECT id, code, name FROM warehouses WHERE is_active = 1 ORDER BY code');
}

export async function getPayment(id) {
  const rows = await query(`${SELECT_SQL} WHERE p.id = ? LIMIT 1`, [id]);
  const payment = rows[0];
  if (!payment) throw new ApiError(404, 'Payment not found');

  const allocSql = `
    SELECT a.id, a.run_id, fr.run_no, a.conversion_id, c.conversion_no, c.conversion_date,
           a.qty, a.rate_per_kg, a.amount, a.is_locked, a.created_at
      FROM allocations a
      JOIN conversions c     ON c.id = a.conversion_id
      LEFT JOIN fifo_runs fr ON fr.id = a.run_id
     WHERE a.bill_id = ? ${payment.run_id ? 'AND a.run_id = ?' : ''}
     ORDER BY c.conversion_date, a.id`;
  const [allocations, decisions, blockers] = await Promise.all([
    query(allocSql, payment.run_id ? [payment.bill_id, payment.run_id] : [payment.bill_id]),
    query(
      `SELECT a.id, a.approval_ref, a.decision, a.amount, a.reason, a.decided_at, u.name AS decided_by_name
         FROM approvals a LEFT JOIN users u ON u.id = a.decided_by
        WHERE a.payment_id = ? ORDER BY a.decided_at DESC, a.id DESC`,
      [id],
    ),
    openExceptions(null, payment.bill_id),
  ]);

  return { ...payment, allocations, decisions, blockingExceptions: blockers };
}

/** OPEN / ON_HOLD exceptions on a bill (these block release). */
async function openExceptions(conn, billId) {
  const sql = `SELECT id, exception_no, type, status FROM payment_exceptions
                WHERE bill_id = ? AND status IN (${BLOCKING_EXCEPTION_STATUSES.map(() => '?').join(',')})`;
  const params = [billId, ...BLOCKING_EXCEPTION_STATUSES];
  if (conn) { const [rows] = await conn.query(sql, params); return rows; }
  return query(sql, params);
}

/** Explains why a payment in `status` cannot be released (409 message). */
function releaseConflictMessage(p) {
  switch (p.status) {
    case PAYMENT_STATUS.RELEASED: return `${p.payment_ref} is already released`;
    case PAYMENT_STATUS.PAID: return `${p.payment_ref} is already paid`;
    case PAYMENT_STATUS.ON_HOLD: return `${p.payment_ref} is on hold – decide it in Approvals before releasing`;
    case PAYMENT_STATUS.REJECTED: return `${p.payment_ref} was rejected and cannot be released`;
    case PAYMENT_STATUS.PENDING_APPROVAL: return `${p.payment_ref} is still waiting for approval`;
    default: return `${p.payment_ref} cannot be released from status ${p.status}`;
  }
}

/**
 * Releases one APPROVED payment in a single transaction:
 * bill row locked → exception check → conditional status UPDATE (only from APPROVED, so it can never
 * happen twice) → allocations locked → bill RELEASED. Audit is written after commit.
 */
export async function releasePayment(id, user) {
  const result = await withTransaction(async (conn) => {
    const [found] = await conn.query('SELECT id, payment_ref, bill_id, run_id, status FROM payments WHERE id = ? FOR UPDATE', [id]);
    const p = found[0];
    if (!p) throw new ApiError(404, 'Payment not found');
    if (p.status !== PAYMENT_STATUS.APPROVED) throw new ApiError(409, releaseConflictMessage(p));

    // BR-11 / FR-15: the person who approved (the payment or its exception) cannot also release it
    const [approvers] = await conn.query(
      `SELECT DISTINCT a.decided_by, u.name FROM approvals a JOIN users u ON u.id = a.decided_by
        WHERE a.decision IN ('APPROVE_FULL','APPROVE_PARTIAL')
          AND (a.payment_id = ? OR a.id = (SELECT approval_id FROM payments WHERE id = ?)
               OR a.exception_id = (SELECT exception_id FROM payments WHERE id = ?))`,
      [id, id, id],
    );
    if (approvers.some((a) => a.decided_by === user.id)) {
      throw new ApiError(403, `You approved ${p.payment_ref}, so you cannot also release it (BR-11). Another person must release it.`);
    }

    const [bills] = await conn.query('SELECT id, bill_no, status FROM purchase_bills WHERE id = ? FOR UPDATE', [p.bill_id]);
    const bill = bills[0];

    const blockers = await openExceptions(conn, p.bill_id);
    if (blockers.length) {
      throw new ApiError(409, `Bill ${bill.bill_no} has an open exception (${blockers.map((e) => `${e.exception_no} ${e.type}`).join(', ')}) – resolve it in Approvals first`);
    }

    const [upd] = await conn.query(
      `UPDATE payments SET status = ?, released_by = ?, released_at = NOW() WHERE id = ? AND status = ?`,
      [PAYMENT_STATUS.RELEASED, user.id, id, PAYMENT_STATUS.APPROVED],
    );
    if (upd.affectedRows === 0) throw new ApiError(409, `${p.payment_ref} was already released or is no longer approved`);

    const [locked] = p.run_id
      ? await conn.query('UPDATE allocations SET is_locked = 1 WHERE run_id = ? AND bill_id = ? AND is_locked = 0', [p.run_id, p.bill_id])
      : await conn.query('UPDATE allocations SET is_locked = 1 WHERE bill_id = ? AND is_locked = 0', [p.bill_id]);

    // Bill becomes RELEASED only when nothing is left to pay; a partly baled bill stays open for later bales
    const statusChanges = await refreshBillStatuses(conn, [p.bill_id]);
    const [[billAfter]] = await conn.query('SELECT status FROM purchase_bills WHERE id = ?', [p.bill_id]);

    const [after] = await conn.query(`SELECT id, payment_ref, status, ${PAYABLE_SQL.replace(/p\./g, '')} AS payable_amount, released_at FROM payments WHERE id = ?`, [id]);
    return { payment: after[0], bill, lockedAllocations: locked.affectedRows, statusChanges, billStatus: billAfter.status };
  });
  await auditBillChanges(result.statusChanges, user);

  await writeAudit({
    ...auditActor(user),
    action: 'PAYMENT_RELEASED',
    entityType: 'payment',
    entityId: id,
    previousValue: JSON.stringify({ status: PAYMENT_STATUS.APPROVED, billStatus: result.bill.status }),
    newValue: JSON.stringify({
      status: PAYMENT_STATUS.RELEASED, billStatus: result.billStatus, paymentRef: result.payment.payment_ref, billNo: result.bill.bill_no,
      amount: result.payment.payable_amount, lockedAllocations: result.lockedAllocations,
    }),
  });

  return { ...result.payment, bill_no: result.bill.bill_no, locked_allocations: result.lockedAllocations };
}

/**
 * Batch release. Each payment is released in its OWN transaction (not all-or-nothing):
 * one held / already-released / blocked payment must not stop Finance getting the rest.
 * The response lists what was released and what was skipped, with the reason for each skip.
 */
export async function releaseBatch(ids, user) {
  if (!Array.isArray(ids) || ids.length === 0) throw new ApiError(400, 'Select at least one payment to release');
  const unique = [...new Set(ids.map((x) => parseInt(x, 10)))];
  if (unique.some((x) => !Number.isInteger(x) || x <= 0)) throw new ApiError(400, 'ids must be positive integers');
  if (unique.length > BATCH_CAP) throw new ApiError(400, `Release at most ${BATCH_CAP} payments at a time`);

  const released = [];
  const skipped = [];
  for (const id of unique) {
    try {
      released.push(await releasePayment(id, user));
    } catch (err) {
      if (!(err instanceof ApiError)) throw err;
      skipped.push({ id, reason: err.message, status: err.status });
    }
  }
  return { released, skipped };
}

/** RELEASED → PAID with the Zoho payment reference (Finance confirms the payment was made in Zoho Books). */
export async function markPaid(id, { zohoPaymentRef, paidAt } = {}, user) {
  const ref = typeof zohoPaymentRef === 'string' ? zohoPaymentRef.trim() : '';
  if (!ref) throw new ApiError(400, 'Zoho payment reference is required');
  if (ref.length > 40) throw new ApiError(400, 'Zoho payment reference must be 40 characters or fewer');

  let paidAtValue = null; // null → NOW()
  if (paidAt !== undefined && paidAt !== null && paidAt !== '') {
    const s = String(paidAt).trim().replace('T', ' ');
    if (!/^\d{4}-\d{2}-\d{2}( \d{2}:\d{2}(:\d{2})?)?$/.test(s)) throw new ApiError(400, 'paidAt must be YYYY-MM-DD or YYYY-MM-DD HH:mm');
    const d = new Date(s.length === 10 ? `${s}T00:00:00` : s.replace(' ', 'T'));
    if (Number.isNaN(d.getTime())) throw new ApiError(400, 'paidAt is not a valid date');
    if (d.getTime() > Date.now() + 5 * 60 * 1000) throw new ApiError(400, 'Paid date cannot be in the future');
    paidAtValue = s.length === 10 ? `${s} 00:00:00` : (s.length === 16 ? `${s}:00` : s);
  }

  const result = await withTransaction(async (conn) => {
    const [found] = await conn.query('SELECT id, payment_ref, bill_id, status, released_at, zoho_payment_ref FROM payments WHERE id = ? FOR UPDATE', [id]);
    const p = found[0];
    if (!p) throw new ApiError(404, 'Payment not found');
    if (p.status === PAYMENT_STATUS.PAID) throw new ApiError(409, `${p.payment_ref} is already marked paid (Zoho ref ${p.zoho_payment_ref})`);
    if (p.status !== PAYMENT_STATUS.RELEASED) throw new ApiError(409, `${p.payment_ref} must be released before it can be marked paid (current status: ${p.status})`);
    if (paidAtValue && p.released_at && paidAtValue.slice(0, 10) < String(p.released_at).slice(0, 10)) {
      throw new ApiError(400, 'Paid date cannot be before the release date');
    }

    const [upd] = await conn.query(
      `UPDATE payments SET status = ?, zoho_payment_ref = ?, paid_by = ?, paid_at = COALESCE(?, NOW())
        WHERE id = ? AND status = ?`,
      [PAYMENT_STATUS.PAID, ref, user.id, paidAtValue, id, PAYMENT_STATUS.RELEASED],
    );
    if (upd.affectedRows === 0) throw new ApiError(409, `${p.payment_ref} was already marked paid`);

    const [bills] = await conn.query('SELECT bill_no, status FROM purchase_bills WHERE id = ? FOR UPDATE', [p.bill_id]);
    const statusChanges = await refreshBillStatuses(conn, [p.bill_id]);
    const [[billAfter]] = await conn.query('SELECT status FROM purchase_bills WHERE id = ?', [p.bill_id]);
    const [after] = await conn.query('SELECT id, payment_ref, status, zoho_payment_ref, paid_at FROM payments WHERE id = ?', [id]);
    return { payment: after[0], bill: bills[0], statusChanges, billStatus: billAfter.status };
  });
  await auditBillChanges(result.statusChanges, user);

  await writeAudit({
    ...auditActor(user),
    action: 'PAYMENT_PAID',
    entityType: 'payment',
    entityId: id,
    previousValue: JSON.stringify({ status: PAYMENT_STATUS.RELEASED, billStatus: result.bill.status }),
    newValue: JSON.stringify({
      status: PAYMENT_STATUS.PAID, billStatus: result.billStatus, paymentRef: result.payment.payment_ref, billNo: result.bill.bill_no,
      zohoPaymentRef: ref, paidAt: result.payment.paid_at,
    }),
  });

  return { ...result.payment, bill_no: result.bill.bill_no };
}
