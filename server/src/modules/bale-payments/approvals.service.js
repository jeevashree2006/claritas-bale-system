import { query } from '../../config/db.js';
import { ApiError } from '../../utils/http.js';
import { writeAudit } from '../audit/audit.service.js';
import {
  ADVANCE_BASES, BILL_STATUS, BLOCKING_EXCEPTION_STATUSES, DECISION, EXCEPTION_RULES, PAYMENT_STATUS, round2,
} from './shared/constants.js';
import { auditBillChanges, billFacts, refreshBillStatuses, reverseNetting } from './shared/bill-state.js';
import {
  auditActor, finalizeRef, getBusinessRules, paged, parsePaging, tempRef, withTransaction,
} from './shared/db-helpers.js';
import { decisionHistory, parseDecision } from './exceptions.service.js';

/**
 * Approvals (owner: Jeeva – Money Out).
 * Payments created by FIFO wait here in PENDING_APPROVAL. An approver decides:
 *   APPROVE_FULL → APPROVED (approved_amount = amount)
 *   APPROVE_PARTIAL → APPROVED (0 < approved_amount < amount, reason)
 *   HOLD → ON_HOLD (bill ON_HOLD + hold_reason, reason)   – can be decided again later
 *   REJECT → REJECTED (reason)                             – final
 * Approval is blocked while the bill has an OPEN / ON_HOLD exception.
 */

/** Statuses an approver can still decide */
const DECIDABLE = [PAYMENT_STATUS.PENDING_APPROVAL, PAYMENT_STATUS.ON_HOLD];

const DECISION_TO_STATUS = {
  [DECISION.APPROVE_FULL]: PAYMENT_STATUS.APPROVED,
  [DECISION.APPROVE_PARTIAL]: PAYMENT_STATUS.APPROVED,
  [DECISION.HOLD]: PAYMENT_STATUS.ON_HOLD,
  [DECISION.REJECT]: PAYMENT_STATUS.REJECTED,
};

const inList = (list) => list.map(() => '?').join(',');
const blockingSql = `(SELECT COUNT(*) FROM payment_exceptions x WHERE x.bill_id = p.bill_id AND x.status IN (${inList(BLOCKING_EXCEPTION_STATUSES)}))`;

const PAYMENT_SELECT = `
  SELECT p.id, p.payment_ref, p.status, p.basis, p.qty, p.amount, p.approved_amount, p.approval_id,
         p.gross_amount, p.quality_deduction, p.netted_amount, p.tolerance_qty, p.advance_covered_qty, p.reason, p.exception_id,
         b.status_reason AS bill_status_reason,
         p.created_at, p.updated_at, DATEDIFF(CURDATE(), DATE(p.created_at)) AS age_days,
         p.run_id, r.run_no,
         p.bill_id, b.bill_no, b.bill_date, b.status AS bill_status, b.hold_reason, b.accepted_qty, b.rate_per_kg,
         b.warehouse_id, w.code AS warehouse_code, w.name AS warehouse_name,
         g.code AS grade_code, g.name AS grade_name,
         v.id AS vendor_id, v.vendor_code, v.name AS vendor_name,
         ${blockingSql} AS open_exceptions
    FROM payments p
    JOIN purchase_bills b   ON b.id = p.bill_id
    JOIN vendors v          ON v.id = b.vendor_id
    JOIN warehouses w       ON w.id = b.warehouse_id
    JOIN material_grades g  ON g.id = b.grade_id
    LEFT JOIN fifo_runs r   ON r.id = p.run_id`;

export async function listPending(q = {}) {
  const paging = parsePaging(q);
  const statuses = q.status
    ? String(q.status).split(',').map((s) => s.trim()).filter((s) => Object.values(PAYMENT_STATUS).includes(s))
    : DECIDABLE;
  if (!statuses.length) throw new ApiError(400, 'Unknown payment status filter');
  const where = [`p.status IN (${inList(statuses)})`];
  const params = [...statuses];
  if (q.warehouse) { where.push('b.warehouse_id = ?'); params.push(Number(q.warehouse) || 0); }
  if (q.search) {
    const s = `%${String(q.search).trim()}%`;
    where.push('(p.payment_ref LIKE ? OR b.bill_no LIKE ? OR v.name LIKE ? OR v.vendor_code LIKE ?)');
    params.push(s, s, s, s);
  }
  const whereSql = `WHERE ${where.join(' AND ')}`;
  const rows = await query(
    `${PAYMENT_SELECT} ${whereSql}
      ORDER BY FIELD(p.status, 'ON_HOLD', 'PENDING_APPROVAL') DESC, b.bill_date ASC, p.id ASC
      LIMIT ${paging.pageSize} OFFSET ${paging.offset}`,
    [...BLOCKING_EXCEPTION_STATUSES, ...params],
  );
  const [{ total }] = await query(
    `SELECT COUNT(*) AS total FROM payments p JOIN purchase_bills b ON b.id = p.bill_id JOIN vendors v ON v.id = b.vendor_id ${whereSql}`,
    params,
  );
  return paged(rows, total, paging);
}

export async function getPayment(id) {
  const rows = await query(`${PAYMENT_SELECT} WHERE p.id = ?`, [...BLOCKING_EXCEPTION_STATUSES, Number(id) || 0]);
  const payment = rows[0];
  if (!payment) throw new ApiError(404, 'Payment not found');
  const allocations = await query(
    `SELECT a.id, a.run_id, fr.run_no, a.qty, a.rate_per_kg, a.amount, a.is_locked, a.created_at,
            c.conversion_no, c.conversion_date, c.yield_pct
       FROM allocations a
       JOIN conversions c ON c.id = a.conversion_id
       LEFT JOIN fifo_runs fr ON fr.id = a.run_id
      WHERE a.bill_id = ? ${payment.run_id ? 'AND a.run_id = ?' : ''}
      ORDER BY c.conversion_date, a.id`,
    payment.run_id ? [payment.bill_id, payment.run_id] : [payment.bill_id],
  );
  const exceptions = await query(
    `SELECT id, exception_no, type, severity, status, amount, reason, created_at
       FROM payment_exceptions WHERE bill_id = ? ORDER BY created_at DESC, id DESC`,
    [payment.bill_id],
  );
  return { ...payment, allocations, exceptions, history: await decisionHistory({ paymentId: payment.id }) };
}

export async function decidePayment(id, body, user) {
  const { decision, reason, amount } = parseDecision(body);

  const result = await withTransaction(async (conn) => {
    const [[pay]] = await conn.query('SELECT * FROM payments WHERE id = ? FOR UPDATE', [Number(id) || 0]);
    if (!pay) throw new ApiError(404, 'Payment not found');
    if (!DECIDABLE.includes(pay.status)) {
      throw new ApiError(409, `Payment ${pay.payment_ref} is ${pay.status.replace(/_/g, ' ').toLowerCase()} and can no longer be decided`);
    }
    const [[bill]] = await conn.query('SELECT id, bill_no, status, hold_reason, accepted_qty FROM purchase_bills WHERE id = ? FOR UPDATE', [pay.bill_id]);
    const payAmount = Number(pay.amount);
    const approving = decision === DECISION.APPROVE_FULL || decision === DECISION.APPROVE_PARTIAL;

    if (approving) {
      const [blocking] = await conn.query(
        `SELECT exception_no, type, status FROM payment_exceptions WHERE bill_id = ? AND status IN (${inList(BLOCKING_EXCEPTION_STATUSES)})`,
        [pay.bill_id, ...BLOCKING_EXCEPTION_STATUSES],
      );
      if (blocking.length) {
        throw new ApiError(409, `Bill ${bill.bill_no} has ${blocking.length} unresolved exception(s) (${blocking.map((x) => `${x.exception_no} ${x.type}`).join(', ')}). Decide the exception before approving this payment.`);
      }
    }
    if (decision === DECISION.APPROVE_PARTIAL && amount >= payAmount) {
      throw new ApiError(400, `Partial amount must be less than the payment amount (₹${payAmount}). Use Approve full instead.`);
    }

    // An advance (small lot / purchase-based) never pays for kg that bales or another payment already cover
    let capNote = null;
    if (approving && ADVANCE_BASES.includes(pay.basis)) {
      const [f] = await billFacts(conn, { ids: [pay.bill_id] });
      const available = round2((f?.waiting || 0) + Number(pay.qty));
      if (available <= 0) {
        throw new ApiError(409, `Bill ${bill.bill_no} has no unbaled kg left to pay in advance (bales or another payment cover it). Reject this payment instead.`);
      }
      if (available < Number(pay.qty) - 0.005) {
        const ratio = available / Number(pay.qty);
        const newAmount = round2(payAmount * ratio);
        await conn.query('UPDATE payments SET qty = ?, amount = ?, gross_amount = ROUND(gross_amount * ?, 2), quality_deduction = ROUND(quality_deduction * ?, 2) WHERE id = ?',
          [available, newAmount, ratio, ratio, pay.id]);
        capNote = `Reduced from ${Number(pay.qty)} kg to ${available} kg because bales arrived for the rest`;
        pay.qty = available;
        pay.amount = newAmount;
      }
    }
    const payAmountNow = Number(pay.amount);

    const newStatus = DECISION_TO_STATUS[decision];
    const approvedAmount = decision === DECISION.APPROVE_FULL ? payAmountNow : decision === DECISION.APPROVE_PARTIAL ? Math.min(amount, payAmountNow) : null;
    const decisionAmount = approvedAmount ?? 0;

    const [ins] = await conn.query(
      'INSERT INTO approvals (approval_ref, payment_id, decision, amount, reason, decided_by) VALUES (?, ?, ?, ?, ?, ?)',
      [tempRef(), pay.id, decision, decisionAmount, reason, user.id],
    );
    const ref = await finalizeRef(conn, { table: 'approvals', column: 'approval_ref', prefix: 'APR', id: ins.insertId });

    await conn.query(
      'UPDATE payments SET status = ?, approved_amount = ?, approval_id = ? WHERE id = ? AND status IN (?, ?)',
      [newStatus, approvedAmount, ins.insertId, pay.id, ...DECIDABLE],
    );

    if (decision === DECISION.HOLD) {
      await conn.query('UPDATE purchase_bills SET hold_reason = ? WHERE id = ?', [reason.slice(0, 255), bill.id]);
    }
    if (decision === DECISION.REJECT) await reverseNetting(conn, pay.id); // BR-9: netted amount is recovered later instead
    if (capNote) await conn.query("UPDATE payments SET reason = LEFT(CONCAT(COALESCE(reason, ''), '; ', ?), 600) WHERE id = ?", [capNote, pay.id]);

    // Bill status is derived from the quantities (hold, approved, released …) – never set by hand
    const statusChanges = await refreshBillStatuses(conn, [bill.id]);
    const [[after]] = await conn.query('SELECT status FROM purchase_bills WHERE id = ?', [bill.id]);
    return { pay, bill, ref, newStatus, approvedAmount, billStatus: after.status, statusChanges };
  });
  await auditBillChanges(result.statusChanges, user);

  await writeAudit({
    ...auditActor(user), action: `PAYMENT_${decision}`, entityType: 'payment', entityId: result.pay.id,
    previousValue: JSON.stringify({ status: result.pay.status, approved_amount: result.pay.approved_amount, bill_status: result.bill.status }),
    newValue: JSON.stringify({ status: result.newStatus, approved_amount: result.approvedAmount, bill_status: result.billStatus, approval: result.ref, reason }),
  });
  return getPayment(result.pay.id);
}

/** Paged decision history (payments + exceptions). Filters: target=payment|exception, decision, search. */
export async function listHistory(q = {}) {
  const paging = parsePaging(q);
  const where = [];
  const params = [];
  if (q.target === 'payment') where.push('a.payment_id IS NOT NULL');
  if (q.target === 'exception') where.push('a.exception_id IS NOT NULL');
  if (q.decision && Object.values(DECISION).includes(q.decision)) { where.push('a.decision = ?'); params.push(q.decision); }
  if (q.search) {
    const s = `%${String(q.search).trim()}%`;
    where.push('(a.approval_ref LIKE ? OR p.payment_ref LIKE ? OR e.exception_no LIKE ? OR b.bill_no LIKE ? OR v.name LIKE ? OR u.name LIKE ?)');
    params.push(s, s, s, s, s, s);
  }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const from = `
    FROM approvals a
    JOIN users u ON u.id = a.decided_by
    LEFT JOIN payments p ON p.id = a.payment_id
    LEFT JOIN payment_exceptions e ON e.id = a.exception_id
    LEFT JOIN purchase_bills b ON b.id = COALESCE(p.bill_id, e.bill_id)
    LEFT JOIN vendors v ON v.id = b.vendor_id`;
  const rows = await query(
    `SELECT a.id, a.approval_ref, a.decision, a.amount, a.reason, a.decided_at, u.name AS decided_by_name,
            a.payment_id, p.payment_ref, p.amount AS payment_amount, p.status AS payment_status,
            a.exception_id, e.exception_no, e.type AS exception_type, e.status AS exception_status,
            b.bill_no, v.name AS vendor_name
       ${from} ${whereSql}
      ORDER BY a.decided_at DESC, a.id DESC
      LIMIT ${paging.pageSize} OFFSET ${paging.offset}`,
    params,
  );
  const [{ total }] = await query(`SELECT COUNT(*) AS total ${from} ${whereSql}`, params);
  return paged(rows, total, paging);
}

/** Filter options + tab counts for the screen. */
export async function getMeta() {
  const [warehouses, [counts], rules] = await Promise.all([
    query('SELECT id, code, name FROM warehouses WHERE is_active = 1 ORDER BY code'),
    query(
      `SELECT
         (SELECT COUNT(*) FROM payments WHERE status = 'PENDING_APPROVAL') AS pending_payments,
         (SELECT COUNT(*) FROM payments WHERE status = 'ON_HOLD') AS on_hold_payments,
         (SELECT COUNT(*) FROM payment_exceptions WHERE status = 'OPEN') AS open_exceptions,
         (SELECT COUNT(*) FROM payment_exceptions WHERE status = 'ON_HOLD') AS on_hold_exceptions`,
    ),
    getBusinessRules(),
  ]);
  const exceptionRules = Object.entries(EXCEPTION_RULES).map(([type, def]) => ({
    type,
    severity: def.severity,
    rules: def.ruleKeys.map((k) => ({ key: k, label: rules[k]?.label || k, value: rules[k]?.value ?? null, unit: rules[k]?.unit || null })),
    configured: def.ruleKeys.every((k) => rules[k]?.configured),
  }));
  return { warehouses, counts, exceptionRules, decisions: Object.values(DECISION) };
}
