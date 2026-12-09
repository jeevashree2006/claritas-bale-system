import { query } from '../../config/db.js';
import { ApiError } from '../../utils/http.js';
import { addSearch, pagedQuery, parsePaging, parseSort } from '../../utils/paging.js';
import { validate } from '../../utils/validate.js';
import { writeAudit } from '../audit/audit.service.js';
import { requireGrade, requireVendor, requireWarehouse } from '../inventory/references.service.js';
import { billFacts, deriveStatus } from '../bale-payments/shared/bill-state.js';
import { getBusinessRules } from '../bale-payments/shared/db-helpers.js';

/** Statuses in which the Material In module may still edit a bill. Later statuses belong to FIFO / payments. */
export const EDITABLE_BILL_STATUSES = ['RECEIVED', 'PENDING'];

const FROM = `FROM purchase_bills b
              JOIN vendors v ON v.id = b.vendor_id
              JOIN warehouses w ON w.id = b.warehouse_id
              JOIN material_grades g ON g.id = b.grade_id`;

const SELECT = `SELECT b.id, b.bill_no, b.bill_date, b.vendor_id, v.vendor_code, v.name AS vendor_name,
                       b.warehouse_id, w.code AS warehouse_code, w.name AS warehouse_name,
                       b.grade_id, g.code AS grade_code, g.name AS grade_name,
                       b.received_qty, b.rejected_qty, b.accepted_qty, b.rate_per_kg, b.total_amount,
                       b.status, b.status_reason, b.quality_deduction_pct, b.inferior_flag, b.hold_reason, b.zoho_bill_id, b.report_id, b.remarks, b.created_at, b.updated_at,
                       (SELECT COALESCE(SUM(a.qty), 0) FROM allocations a WHERE a.bill_id = b.id) AS allocated_qty
                  ${FROM}`;

export const BILL_SCHEMA = {
  bill_no: { type: 'string', required: true, max: 30, label: 'Bill number' },
  bill_date: { type: 'date', required: true, label: 'Bill date' },
  vendor_id: { type: 'id', required: true, label: 'Vendor' },
  warehouse_id: { type: 'id', required: true, label: 'Warehouse' },
  grade_id: { type: 'id', required: true, label: 'Material grade' },
  received_qty: { type: 'number', required: true, gt: 0, max: 10_000_000, decimals: 2, label: 'Received quantity' },
  rejected_qty: { type: 'number', min: 0, max: 10_000_000, decimals: 2, default: 0, label: 'Rejected quantity' },
  rate_per_kg: { type: 'number', required: true, gt: 0, max: 100_000, decimals: 2, label: 'Rate per kg' },
  remarks: { type: 'string', max: 255, label: 'Remarks' },
};

/** Business checks that the column CHECK constraint also enforces – done here for a clear message. */
export function checkBillQuantities(d) {
  if (d.rejected_qty > d.received_qty) {
    throw new ApiError(400, 'Rejected quantity cannot exceed received quantity', { rejected_qty: 'Cannot exceed received quantity' });
  }
  const today = new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);
  if (d.bill_date > today) throw new ApiError(400, 'Bill date cannot be in the future', { bill_date: 'Cannot be in the future' });
}

/** accepted = received − rejected ; amount = accepted × rate (also stored as generated columns). */
export const billTotals = (d) => {
  const accepted = Math.round((d.received_qty - d.rejected_qty) * 100) / 100;
  return { accepted_qty: accepted, total_amount: Math.round(accepted * d.rate_per_kg * 100) / 100 };
};

export async function listBills(q) {
  const where = [];
  const params = [];
  addSearch(where, params, q.search, ['b.bill_no', 'v.name', 'v.vendor_code']);
  const eq = (col, val, fn = Number) => { if (val) { where.push(`${col} = ?`); params.push(fn(val)); } };
  eq('b.vendor_id', q.vendor_id);
  eq('b.warehouse_id', q.warehouse_id);
  eq('b.grade_id', q.grade_id);
  eq('b.status', q.status, (s) => String(s).toUpperCase());
  if (q.date_from) { where.push('b.bill_date >= ?'); params.push(String(q.date_from).slice(0, 10)); }
  if (q.date_to) { where.push('b.bill_date <= ?'); params.push(String(q.date_to).slice(0, 10)); }
  return pagedQuery({
    select: SELECT, countFrom: FROM, where, params,
    orderBy: parseSort(q, { bill_date: 'b.bill_date', bill_no: 'b.bill_no', total_amount: 'b.total_amount', vendor: 'v.name' }, 'b.bill_date DESC, b.id DESC'),
    paging: parsePaging(q),
  });
}

export async function getBill(id) {
  const [row] = await query(`${SELECT} WHERE b.id = ?`, [id]);
  if (!row) throw new ApiError(404, 'Bill not found');
  return row;
}

/** Bill detail with downstream usage (read from the Bale Payments tables) and change history. */
export async function getBillDetail(id) {
  const bill = await getBill(id);
  const [allocations, payments, history, [facts], exceptions, nettings, rules] = await Promise.all([
    query(`SELECT a.id, a.qty, a.rate_per_kg, a.amount, a.is_locked, a.created_at, r.run_no, c.conversion_no
             FROM allocations a JOIN fifo_runs r ON r.id = a.run_id JOIN conversions c ON c.id = a.conversion_id
            WHERE a.bill_id = ? ORDER BY a.created_at`, [id]),
    query(`SELECT id, payment_ref, basis, qty, gross_amount, quality_deduction, netted_amount, amount, approved_amount, status, reason, created_at, released_at, paid_at
             FROM payments WHERE bill_id = ? ORDER BY created_at, id`, [id]),
    query(`SELECT id, actor_name, action, previous_value, new_value, created_at FROM audit_logs
            WHERE entity_type = 'purchase_bill' AND entity_id = ? ORDER BY created_at DESC, id DESC`, [String(id)]),
    billFacts(null, { ids: [id] }),
    query('SELECT id, exception_no, type, severity, status, reason, created_at FROM payment_exceptions WHERE bill_id = ? ORDER BY id DESC', [id]),
    query('SELECT id, netting_no, qty, amount, applied_amount, status, reason FROM vendor_nettings WHERE bill_id = ? ORDER BY id DESC', [id]),
    getBusinessRules(),
  ]);
  // FR-19: the quantities behind the status and the reason in plain words
  let breakdown = null;
  if (facts) {
    const { status, reason } = deriveStatus(facts, { maxWait: rules.MAX_WAIT_DAYS?.value ?? null });
    breakdown = {
      status, reason, acceptedKg: facts.accepted, baledKg: facts.allocated, toleranceKg: facts.tolerance, advanceKg: Number(facts.advance),
      coveredKg: facts.covered, nettedKg: Number(facts.netted), outstandingAdvanceKg: facts.outstanding, waitingKg: facts.waiting,
      waitDays: facts.waitDays, pausedDays: facts.pausedDays, warehouseMode: facts.payment_mode,
      qualityDeductionPct: Number(bill.quality_deduction_pct || 0), inferior: !!bill.inferior_flag,
    };
  }
  return { ...bill, lock: lockReason(bill, allocations.length, payments.length), allocations, payments, history, breakdown, exceptions, nettings };
}

function lockReason(bill, allocationCount, paymentCount) {
  if (paymentCount > 0) return 'A payment has been released against this bill';
  if (allocationCount > 0) return 'Baled quantity has already been allocated to this bill';
  if (!EDITABLE_BILL_STATUSES.includes(bill.status)) return `Bill is ${bill.status} – handled by Bale Payments`;
  return null;
}

async function assertEditable(bill) {
  const [[{ a }], [{ p }]] = await Promise.all([
    query('SELECT COUNT(*) AS a FROM allocations WHERE bill_id = ?', [bill.id]),
    query('SELECT COUNT(*) AS p FROM payments WHERE bill_id = ?', [bill.id]),
  ]);
  const reason = lockReason(bill, a, p);
  if (reason) throw new ApiError(409, `This bill can no longer be edited: ${reason}. A correction must be approved through Bale Payments.`);
}

async function assertBillNoFree(billNo, exceptId = 0) {
  const [dup] = await query('SELECT id FROM purchase_bills WHERE bill_no = ? AND id <> ?', [billNo, exceptId]);
  if (dup) throw new ApiError(409, `Bill number ${billNo} already exists`, { bill_no: 'Bill number already exists' });
}

const auditFields = (b) => JSON.stringify({
  bill_no: b.bill_no, bill_date: b.bill_date, vendor_id: b.vendor_id, warehouse_id: b.warehouse_id, grade_id: b.grade_id,
  received_qty: b.received_qty, rejected_qty: b.rejected_qty, accepted_qty: b.accepted_qty, rate_per_kg: b.rate_per_kg,
  total_amount: b.total_amount, status: b.status, remarks: b.remarks,
});

export async function createBill(body, req) {
  const d = validate(body, BILL_SCHEMA);
  checkBillQuantities(d);
  await Promise.all([requireVendor(d.vendor_id), requireWarehouse(d.warehouse_id), requireGrade(d.grade_id)]);
  await assertBillNoFree(d.bill_no);
  const result = await query(
    `INSERT INTO purchase_bills (bill_no, bill_date, vendor_id, warehouse_id, grade_id, received_qty, rejected_qty, rate_per_kg, remarks)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [d.bill_no, d.bill_date, d.vendor_id, d.warehouse_id, d.grade_id, d.received_qty, d.rejected_qty, d.rate_per_kg, d.remarks],
  );
  const bill = await getBill(result.insertId);
  await writeAudit({ actorId: req.user.id, actorName: req.user.name, action: 'BILL_CREATED', entityType: 'purchase_bill', entityId: bill.id, newValue: auditFields(bill) });
  return bill;
}

export async function updateBill(id, body, req) {
  const before = await getBill(id);
  await assertEditable(before);
  const d = validate(body, BILL_SCHEMA);
  checkBillQuantities(d);
  // Vendor may be inactive now if it is the bill's existing vendor
  await Promise.all([
    requireVendor(d.vendor_id, { activeOnly: d.vendor_id !== before.vendor_id }),
    requireWarehouse(d.warehouse_id, { activeOnly: d.warehouse_id !== before.warehouse_id }),
    requireGrade(d.grade_id, { activeOnly: d.grade_id !== before.grade_id }),
  ]);
  await assertBillNoFree(d.bill_no, id);
  await query(
    `UPDATE purchase_bills SET bill_no = ?, bill_date = ?, vendor_id = ?, warehouse_id = ?, grade_id = ?,
            received_qty = ?, rejected_qty = ?, rate_per_kg = ?, remarks = ? WHERE id = ?`,
    [d.bill_no, d.bill_date, d.vendor_id, d.warehouse_id, d.grade_id, d.received_qty, d.rejected_qty, d.rate_per_kg, d.remarks, id],
  );
  const after = await getBill(id);
  await writeAudit({ actorId: req.user.id, actorName: req.user.name, action: 'BILL_UPDATED', entityType: 'purchase_bill', entityId: id, previousValue: auditFields(before), newValue: auditFields(after) });
  return after;
}

export async function updateRejectedQty(id, body, req) {
  const before = await getBill(id);
  await assertEditable(before);
  const d = validate(body, {
    rejected_qty: { type: 'number', required: true, min: 0, max: 10_000_000, decimals: 2, label: 'Rejected quantity' },
    reason: { type: 'string', required: true, max: 200, label: 'Reason' },
  });
  if (d.rejected_qty > before.received_qty) {
    throw new ApiError(400, 'Rejected quantity cannot exceed received quantity', { rejected_qty: 'Cannot exceed received quantity' });
  }
  await query('UPDATE purchase_bills SET rejected_qty = ? WHERE id = ?', [d.rejected_qty, id]);
  const after = await getBill(id);
  await writeAudit({
    actorId: req.user.id, actorName: req.user.name, action: 'BILL_REJECTED_QTY_CHANGED', entityType: 'purchase_bill', entityId: id,
    previousValue: JSON.stringify({ rejected_qty: before.rejected_qty, accepted_qty: before.accepted_qty, total_amount: before.total_amount }),
    newValue: JSON.stringify({ rejected_qty: after.rejected_qty, accepted_qty: after.accepted_qty, total_amount: after.total_amount, reason: d.reason }),
  });
  return after;
}
