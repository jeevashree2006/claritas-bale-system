import { db, query } from '../../config/db.js';
import { ApiError } from '../../utils/http.js';
import { writeAudit } from '../audit/audit.service.js';
import { assertAgentEnabled, startAgentRun, finishAgentRun, createAlert } from '../system/agent-activity.service.js';
import {
  AGENT,
  BILL_STATUS,
  BLOCKING_EXCEPTION_STATUSES,
  FIFO_BILL_STATUSES,
  FIFO_CONVERSION_STATUSES,
  FIFO_LOCK_NAME,
  FIFO_SKIP_BILL_STATUSES,
  PAYMENT_BASIS,
  PAYMENT_STATUS,
  round2,
} from './shared/constants.js';
import { auditActor, finalizeRef, getBusinessRules, paged, tempRef } from './shared/db-helpers.js';
import { auditBillChanges, billFacts, insertPayment, refreshBillStatuses } from './shared/bill-state.js';

/**
 * FIFO Allocation (owner: Jeeva – Money Out).
 * Matches baled kg (conversions) to the oldest open purchase bills, per warehouse + grade,
 * and prepares one PENDING_APPROVAL payment per bill touched by the run.
 */

const RUN_STATUS = Object.freeze({ RUNNING: 'RUNNING', COMPLETED: 'COMPLETED', FAILED: 'FAILED', REVERSED: 'REVERSED' });
export const RUN_STATUSES = Object.values(RUN_STATUS);

// Fixed constant lists inlined into SQL (never user input)
const inList = (arr) => arr.map((v) => `'${v}'`).join(', ');
const BILL_OK = inList(FIFO_BILL_STATUSES);
const CONV_OK = inList(FIFO_CONVERSION_STATUSES);
const BILL_SKIP = inList(FIFO_SKIP_BILL_STATUSES);
const ALLOC_SQL = (b) => `COALESCE((SELECT SUM(a.qty) FROM allocations a WHERE a.bill_id = ${b}.id), 0)`;
const TOL_SQL = (b) => `COALESCE((SELECT SUM(p.tolerance_qty) FROM payments p WHERE p.bill_id = ${b}.id AND p.basis = 'FIFO' AND p.status <> 'REJECTED'), 0)`;
const EXC_BLOCK = inList(BLOCKING_EXCEPTION_STATUSES);

const billNotBlocked = (alias) =>
  `NOT EXISTS (SELECT 1 FROM payment_exceptions e WHERE e.bill_id = ${alias}.id AND e.status IN (${EXC_BLOCK}))`;
const convNotBlocked = (alias) =>
  `NOT EXISTS (SELECT 1 FROM payment_exceptions e WHERE e.conversion_id = ${alias}.id AND e.status IN (${EXC_BLOCK}))`;

const num = (v) => Number(v) || 0;

/* ------------------------------------------------------------------ */
/* Run FIFO                                                            */
/* ------------------------------------------------------------------ */

async function resolveScope({ warehouseId, gradeId }) {
  const parts = [];
  let warehouse = null;
  let grade = null;
  if (warehouseId) {
    [warehouse] = await query('SELECT id, code, name FROM warehouses WHERE id = ? LIMIT 1', [warehouseId]);
    if (!warehouse) throw new ApiError(400, 'Selected warehouse does not exist');
    parts.push(warehouse.code);
  }
  if (gradeId) {
    [grade] = await query('SELECT id, code, name FROM material_grades WHERE id = ? LIMIT 1', [gradeId]);
    if (!grade) throw new ApiError(400, 'Selected grade does not exist');
    parts.push(grade.code);
  }
  return { warehouse, grade, label: parts.length ? parts.join(' / ') : 'ALL' };
}

/**
 * Allocates inside the open transaction on `conn` (FRD §6):
 *  1. take baled kg from conversions not yet allocated (verified, not blocked by an exception)
 *  2. rejected material is already out (accepted = received − rejected, BR-12)
 *  3. open bills oldest first, per warehouse + grade (BR-1)
 *  4. give each bill baled kg up to its remaining kg until the stock runs out
 *  5. a shortfall within the shrinkage tolerance counts as fully baled (BR-3)
 *  6. kg already paid in advance are covered, not paid twice; quality deductions (BR-4) and
 *     netting (BR-9) are applied; each payment line carries its reason (FR-19)
 * Released allocations are never touched – new allocations only add (FR-10).
 */
async function allocate(conn, runId, { warehouseId, gradeId, tolerancePct }) {
  const where = [];
  const params = [];
  if (warehouseId) { where.push('b.warehouse_id = ?'); params.push(warehouseId); }
  if (gradeId) { where.push('b.grade_id = ?'); params.push(gradeId); }
  const scopeSql = where.length ? `AND ${where.join(' AND ')}` : '';

  // Groups that have bills with kg still to be baled (bill-driven: a group without bills has nothing to pay)
  const [groups] = await conn.query(
    `SELECT DISTINCT b.warehouse_id, b.grade_id
       FROM purchase_bills b
      WHERE b.status NOT IN (${BILL_SKIP}) ${scopeSql}
        AND b.accepted_qty - ${ALLOC_SQL('b')} - ${TOL_SQL('b')} > 0
      ORDER BY b.warehouse_id, b.grade_id`,
    params,
  );

  const totals = { totalQty: 0, totalAmount: 0, groupsProcessed: 0, billsTouched: 0, conversionsUsed: 0, waitingKg: 0, toleranceKg: 0, coveredKg: 0, nettedAmount: 0, qualityDeduction: 0 };
  const usedConversions = new Set();
  const payments = [];
  const touchedBills = [];

  for (const g of groups) {
    // Lock the group's open bills so no other writer changes them mid-run
    const [bills] = await conn.query(
      `SELECT b.id, b.bill_no, b.vendor_id, b.rate_per_kg, b.accepted_qty, b.quality_deduction_pct,
              b.accepted_qty - ${ALLOC_SQL('b')} - ${TOL_SQL('b')} AS remaining
         FROM purchase_bills b
        WHERE b.warehouse_id = ? AND b.grade_id = ? AND b.status NOT IN (${BILL_SKIP}) AND ${billNotBlocked('b')}
        ORDER BY b.bill_date, b.id
        FOR UPDATE`,
      [g.warehouse_id, g.grade_id],
    );
    const openBills = bills.filter((b) => round2(b.remaining) > 0);
    if (!openBills.length) continue;
    totals.groupsProcessed += 1;
    const facts = new Map((await billFacts(conn, { ids: openBills.map((b) => b.id) })).map((f) => [f.id, f]));

    const [convs] = await conn.query(
      `SELECT c.id, c.conversion_no,
              c.baled_qty - COALESCE((SELECT SUM(a.qty) FROM allocations a WHERE a.conversion_id = c.id), 0) AS available
         FROM conversions c
        WHERE c.warehouse_id = ? AND c.grade_id = ? AND c.status IN (${CONV_OK}) AND ${convNotBlocked('c')}
        ORDER BY c.conversion_date, c.id
        FOR UPDATE`,
      [g.warehouse_id, g.grade_id],
    );
    const stock = convs.map((c) => ({ ...c, available: round2(c.available) })).filter((c) => c.available > 0);

    let ci = 0;
    for (const bill of openBills) {
      const accepted = num(bill.accepted_qty);
      const tolLimit = tolerancePct != null ? round2(accepted * tolerancePct / 100) : 0;
      let remaining = round2(bill.remaining);
      let billQty = 0;
      const sources = [];
      if (!(tolLimit > 0 && remaining <= tolLimit)) {
        while (remaining > 0 && ci < stock.length) {
          const conv = stock[ci];
          const qty = round2(Math.min(remaining, conv.available));
          if (qty > 0) {
            await conn.query(
              'INSERT INTO allocations (run_id, conversion_id, bill_id, qty, rate_per_kg) VALUES (?, ?, ?, ?, ?)',
              [runId, conv.id, bill.id, qty, bill.rate_per_kg],
            );
            billQty = round2(billQty + qty);
            remaining = round2(remaining - qty);
            conv.available = round2(conv.available - qty);
            usedConversions.add(conv.id);
            sources.push(`${conv.conversion_no} ${qty} kg`);
          }
          if (conv.available <= 0) ci += 1;
        }
      }
      // BR-3: shortfall within tolerance counts as baled (only once the bill has some baled kg)
      const alreadyBaled = round2(accepted - num(bill.remaining));
      let toleranceQty = 0;
      if (remaining > 0 && tolLimit > 0 && remaining <= tolLimit && (alreadyBaled + billQty) > 0) {
        toleranceQty = remaining;
        remaining = 0;
      }
      const payableQty = round2(billQty + toleranceQty);
      if (payableQty <= 0) { totals.waitingKg = round2(totals.waitingKg + remaining); continue; }

      const f = facts.get(bill.id);
      const covered = round2(Math.min(payableQty, f?.outstanding || 0));
      const netQty = round2(payableQty - covered);
      touchedBills.push(bill.id);
      totals.toleranceKg = round2(totals.toleranceKg + toleranceQty);
      totals.coveredKg = round2(totals.coveredKg + covered);

      if (netQty > 0 || toleranceQty > 0) {
        const parts = [];
        if (billQty > 0) parts.push(`Baled: ${billQty} kg allocated FIFO (oldest bill first) from ${sources.join(', ')}`);
        if (toleranceQty > 0) parts.push(`${toleranceQty} kg shortfall within the ${tolerancePct}% shrinkage tolerance counted as baled (BR-3)`);
        if (covered > 0) parts.push(`${covered} kg were already paid in advance and are not paid again`);
        parts.push(remaining > 0 ? `${remaining} kg still waiting for bales` : 'bill fully baled');
        const pay = await insertPayment(conn, {
          bill, basis: PAYMENT_BASIS.FIFO, qty: netQty, toleranceQty, coveredQty: covered, runId, reason: parts.join('; '),
        });
        payments.push({ billId: bill.id, billNo: bill.bill_no, paymentRef: pay.paymentRef, qty: netQty, amount: pay.amount, toleranceQty, coveredQty: covered });
        totals.billsTouched += 1;
        totals.totalQty = round2(totals.totalQty + netQty);
        totals.totalAmount = round2(totals.totalAmount + pay.amount);
        totals.nettedAmount = round2(totals.nettedAmount + pay.netted);
        totals.qualityDeduction = round2(totals.qualityDeduction + pay.quality);
      }
      totals.waitingKg = round2(totals.waitingKg + remaining);
    }
  }
  totals.conversionsUsed = usedConversions.size;
  return { totals, payments, touchedBills };
}

export async function runFifo({ user, warehouseId = null, gradeId = null }) {
  await assertAgentEnabled(AGENT.FIFO_ALLOCATION, 'FIFO allocation');
  const scope = await resolveScope({ warehouseId, gradeId });
  const rules = await getBusinessRules();
  const tolerancePct = rules.SHRINKAGE_TOLERANCE_PCT?.value ?? null;
  let statusChanges = [];
  const conn = await db.getConnection();
  let locked = false;
  let runId = null;
  let runNo = null;
  let agentRunId = null;
  try {
    const [[lock]] = await conn.query('SELECT GET_LOCK(?, 0) AS got', [FIFO_LOCK_NAME]);
    locked = Number(lock.got) === 1;
    if (!locked) throw new ApiError(409, 'A FIFO run is already in progress. Try again when it finishes.');

    const [running] = await conn.query(`SELECT run_no FROM fifo_runs WHERE status = ? LIMIT 1`, [RUN_STATUS.RUNNING]);
    if (running[0]) throw new ApiError(409, `A FIFO run is already in progress (${running[0].run_no}).`);

    const [ins] = await conn.query('INSERT INTO fifo_runs (run_no, run_by, scope, status) VALUES (?, ?, ?, ?)', [
      tempRef(), user?.id ?? null, scope.label, RUN_STATUS.RUNNING,
    ]);
    runId = ins.insertId;
    runNo = await finalizeRef(conn, { table: 'fifo_runs', column: 'run_no', prefix: 'FR', id: runId });
    agentRunId = await startAgentRun(AGENT.FIFO_ALLOCATION);

    let result;
    await conn.beginTransaction();
    try {
      result = await allocate(conn, runId, { warehouseId, gradeId, tolerancePct });
      // Refresh every open bill in scope, so bills that got no bales also show Pending + the reason
      const scopeWhere = ["status NOT IN ('PAID')"];
      const scopeParams = [];
      if (warehouseId) { scopeWhere.push('warehouse_id = ?'); scopeParams.push(warehouseId); }
      if (gradeId) { scopeWhere.push('grade_id = ?'); scopeParams.push(gradeId); }
      const [openRows] = await conn.query(`SELECT id FROM purchase_bills WHERE ${scopeWhere.join(' AND ')}`, scopeParams);
      const refreshIds = [...new Set([...result.touchedBills, ...openRows.map((r) => r.id)])];
      statusChanges = await refreshBillStatuses(conn, refreshIds, { maxWait: rules.MAX_WAIT_DAYS?.value ?? null });
      const t = result.totals;
      await conn.query(
        `UPDATE fifo_runs
            SET status = ?, finished_at = NOW(), total_qty = ?, total_amount = ?,
                groups_processed = ?, bills_touched = ?, conversions_used = ?
          WHERE id = ?`,
        [RUN_STATUS.COMPLETED, t.totalQty, t.totalAmount, t.groupsProcessed, t.billsTouched, t.conversionsUsed, runId],
      );
      await conn.commit();
    } catch (err) {
      await conn.rollback();
      await conn.query('UPDATE fifo_runs SET status = ?, finished_at = NOW(), error_message = ? WHERE id = ?', [
        RUN_STATUS.FAILED, String(err.message).slice(0, 2000), runId,
      ]);
      await createAlert({ agentRunId, level: 'CRITICAL', message: `FIFO run ${runNo} failed: ${err.message}` });
      await finishAgentRun(agentRunId, { status: 'FAILED', errorMessage: String(err.message).slice(0, 1000), summary: `FIFO run ${runNo} failed` });
      await writeAudit({ ...auditActor(user), action: 'FIFO_RUN', entityType: 'fifo_run', entityId: runId, newValue: JSON.stringify({ runNo, status: RUN_STATUS.FAILED, error: err.message }) });
      throw new ApiError(500, `FIFO run ${runNo} failed and was rolled back`);
    }

    await auditBillChanges(statusChanges, user);
    const t = result.totals;
    if (tolerancePct == null) {
      await createAlert({ agentRunId, level: 'INFO', alertType: 'RULE_NOT_CONFIGURED', message: `FIFO run ${runNo}: SHRINKAGE_TOLERANCE_PCT is not confirmed – no bill was closed within tolerance (BR-3).` });
    }
    const summary = t.billsTouched
      ? `FIFO run ${runNo} (${scope.label}): ${t.totalQty} kg allocated to ${t.billsTouched} bill(s) from ${t.conversionsUsed} conversion(s), ₹${t.totalAmount} waiting approval.`
      : `FIFO run ${runNo} (${scope.label}): no new baled stock to allocate.`;
    await createAlert({ agentRunId, level: 'INFO', message: summary });
    if (t.waitingKg > 0) {
      await createAlert({ agentRunId, level: 'WARNING', message: `FIFO run ${runNo}: ${t.waitingKg} kg on open bills still waiting for baled stock.` });
    }
    await finishAgentRun(agentRunId, { status: 'SUCCESS', tasksCompleted: t.billsTouched, summary });
    await writeAudit({
      ...auditActor(user),
      action: 'FIFO_RUN',
      entityType: 'fifo_run',
      entityId: runId,
      newValue: JSON.stringify({ runNo, scope: scope.label, status: RUN_STATUS.COMPLETED, ...t, payments: result.payments.map((p) => p.paymentRef) }),
    });

    return { id: runId, runNo, scope: scope.label, status: RUN_STATUS.COMPLETED, ...t, payments: result.payments, message: summary };
  } finally {
    if (locked) await conn.query('SELECT RELEASE_LOCK(?)', [FIFO_LOCK_NAME]).catch(() => {});
    conn.release();
  }
}

/* ------------------------------------------------------------------ */
/* Reads                                                               */
/* ------------------------------------------------------------------ */

export async function listRuns({ status, from, to }, paging) {
  const where = [];
  const params = [];
  if (status) { where.push('r.status = ?'); params.push(status); }
  if (from) { where.push('r.run_at >= ?'); params.push(`${from} 00:00:00`); }
  if (to) { where.push('r.run_at < DATE_ADD(?, INTERVAL 1 DAY)'); params.push(to); }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';

  const [{ total }] = await query(`SELECT COUNT(*) AS total FROM fifo_runs r ${whereSql}`, params);
  const rows = await query(
    `SELECT r.id, r.run_no, r.run_at, r.finished_at, r.scope, r.status, r.error_message,
            r.total_qty, r.total_amount, r.groups_processed, r.bills_touched, r.conversions_used,
            u.name AS run_by_name
       FROM fifo_runs r LEFT JOIN users u ON u.id = r.run_by
       ${whereSql}
      ORDER BY r.run_at DESC, r.id DESC
      LIMIT ${paging.pageSize} OFFSET ${paging.offset}`,
    params,
  );
  return paged(rows, total, paging);
}

const ALLOCATION_SELECT = `
  SELECT a.id, a.run_id, r.run_no, a.qty, a.rate_per_kg, a.amount, a.is_locked, a.created_at,
         b.id AS bill_id, b.bill_no, b.bill_date, b.status AS bill_status,
         v.vendor_code, v.name AS vendor_name,
         w.code AS warehouse_code, w.name AS warehouse_name,
         g.code AS grade_code, g.name AS grade_name,
         c.conversion_no, c.conversion_date,
         p.payment_ref, p.status AS payment_status
    FROM allocations a
    JOIN fifo_runs r        ON r.id = a.run_id
    JOIN purchase_bills b   ON b.id = a.bill_id
    JOIN vendors v          ON v.id = b.vendor_id
    JOIN warehouses w       ON w.id = b.warehouse_id
    JOIN material_grades g  ON g.id = b.grade_id
    JOIN conversions c      ON c.id = a.conversion_id
    LEFT JOIN payments p    ON p.run_id = a.run_id AND p.bill_id = a.bill_id`;

export async function getRun(id) {
  const [run] = await query(
    `SELECT r.*, u.name AS run_by_name FROM fifo_runs r LEFT JOIN users u ON u.id = r.run_by WHERE r.id = ? LIMIT 1`,
    [id],
  );
  if (!run) throw new ApiError(404, 'FIFO run not found');
  const allocations = await query(`${ALLOCATION_SELECT} WHERE a.run_id = ? ORDER BY w.code, g.code, b.bill_date, b.id, c.conversion_date, a.id`, [id]);
  return { ...run, allocations };
}

export async function listAllocations({ warehouseId, gradeId, vendor, runId }, paging) {
  const where = [];
  const params = [];
  if (warehouseId) { where.push('b.warehouse_id = ?'); params.push(warehouseId); }
  if (gradeId) { where.push('b.grade_id = ?'); params.push(gradeId); }
  if (runId) { where.push('a.run_id = ?'); params.push(runId); }
  if (vendor) {
    where.push('(v.name LIKE ? OR v.vendor_code LIKE ? OR b.bill_no LIKE ?)');
    const like = `%${vendor.replace(/[\\%_]/g, (m) => `\\${m}`)}%`;
    params.push(like, like, like);
  }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const [{ total }] = await query(
    `SELECT COUNT(*) AS total FROM allocations a
       JOIN purchase_bills b ON b.id = a.bill_id JOIN vendors v ON v.id = b.vendor_id ${whereSql}`,
    params,
  );
  const rows = await query(
    `${ALLOCATION_SELECT} ${whereSql} ORDER BY a.run_id DESC, a.id ASC LIMIT ${paging.pageSize} OFFSET ${paging.offset}`,
    params,
  );
  return paged(rows, total, paging);
}

/** KPI + per warehouse/grade position: what the next FIFO run would work with. */
export async function getPreview() {
  const [stock, bills, blocked, pending, warehouses, grades, lastRun] = await Promise.all([
    query(
      `SELECT c.warehouse_id, c.grade_id, COUNT(*) AS conversions,
              SUM(GREATEST(c.baled_qty - COALESCE(a.q, 0), 0)) AS baled_available
         FROM conversions c
         LEFT JOIN (SELECT conversion_id, SUM(qty) AS q FROM allocations GROUP BY conversion_id) a ON a.conversion_id = c.id
        WHERE c.status IN (${CONV_OK}) AND ${convNotBlocked('c')}
          AND c.baled_qty - COALESCE(a.q, 0) > 0
        GROUP BY c.warehouse_id, c.grade_id`,
    ),
    query(
      `SELECT b.warehouse_id, b.grade_id, COUNT(*) AS open_bills,
              SUM(b.accepted_qty - COALESCE(a.q, 0)) AS open_kg
         FROM purchase_bills b
         LEFT JOIN (SELECT bill_id, SUM(qty) AS q FROM allocations GROUP BY bill_id) a ON a.bill_id = b.id
        WHERE b.status NOT IN (${BILL_SKIP}) AND ${billNotBlocked('b')}
          AND b.accepted_qty - COALESCE(a.q, 0) - ${TOL_SQL('b')} > 0
        GROUP BY b.warehouse_id, b.grade_id`,
    ),
    query(
      `SELECT b.warehouse_id, b.grade_id, COUNT(*) AS blocked_bills,
              SUM(b.accepted_qty - COALESCE(a.q, 0)) AS blocked_kg
         FROM purchase_bills b
         LEFT JOIN (SELECT bill_id, SUM(qty) AS q FROM allocations GROUP BY bill_id) a ON a.bill_id = b.id
        WHERE b.status NOT IN (${BILL_SKIP}) AND NOT ${billNotBlocked('b')}
          AND b.accepted_qty - COALESCE(a.q, 0) - ${TOL_SQL('b')} > 0
        GROUP BY b.warehouse_id, b.grade_id`,
    ),
    query(
      `SELECT b.warehouse_id, b.grade_id, COUNT(*) AS pending_payments, SUM(p.amount) AS pending_amount
         FROM payments p JOIN purchase_bills b ON b.id = p.bill_id
        WHERE p.status = ?
        GROUP BY b.warehouse_id, b.grade_id`,
      [PAYMENT_STATUS.PENDING_APPROVAL],
    ),
    query('SELECT id, code, name, is_active FROM warehouses ORDER BY code'),
    query('SELECT id, code, name, is_active FROM material_grades ORDER BY code'),
    query(
      `SELECT r.id, r.run_no, r.run_at, r.status, r.total_qty, r.total_amount, u.name AS run_by_name
         FROM fifo_runs r LEFT JOIN users u ON u.id = r.run_by ORDER BY r.id DESC LIMIT 1`,
    ),
  ]);

  const whById = new Map(warehouses.map((w) => [w.id, w]));
  const grById = new Map(grades.map((g) => [g.id, g]));
  const groups = new Map();
  const groupOf = (r) => {
    const key = `${r.warehouse_id}:${r.grade_id}`;
    if (!groups.has(key)) {
      groups.set(key, {
        key,
        warehouseId: r.warehouse_id, warehouseCode: whById.get(r.warehouse_id)?.code ?? `#${r.warehouse_id}`,
        gradeId: r.grade_id, gradeCode: grById.get(r.grade_id)?.code ?? `#${r.grade_id}`,
        conversions: 0, baledAvailableKg: 0, openBills: 0, openBillKg: 0, blockedBills: 0, blockedKg: 0,
        pendingPayments: 0, pendingAmount: 0, allocatableKg: 0, waitingForBalingKg: 0,
      });
    }
    return groups.get(key);
  };
  stock.forEach((r) => Object.assign(groupOf(r), { conversions: num(r.conversions), baledAvailableKg: round2(r.baled_available) }));
  bills.forEach((r) => Object.assign(groupOf(r), { openBills: num(r.open_bills), openBillKg: round2(r.open_kg) }));
  blocked.forEach((r) => Object.assign(groupOf(r), { blockedBills: num(r.blocked_bills), blockedKg: round2(r.blocked_kg) }));
  pending.forEach((r) => Object.assign(groupOf(r), { pendingPayments: num(r.pending_payments), pendingAmount: round2(r.pending_amount) }));

  const rows = [...groups.values()].map((g) => ({
    ...g,
    allocatableKg: round2(Math.min(g.baledAvailableKg, g.openBillKg)),
    waitingForBalingKg: round2(Math.max(g.openBillKg - g.baledAvailableKg, 0)),
  }));
  rows.sort((a, b) => a.warehouseCode.localeCompare(b.warehouseCode) || a.gradeCode.localeCompare(b.gradeCode));

  const sum = (k) => round2(rows.reduce((s, r) => s + r[k], 0));
  return {
    totals: {
      baledNotAllocatedKg: sum('baledAvailableKg'),
      openBillKg: sum('openBillKg'),
      allocatableKg: sum('allocatableKg'),
      eligibleAmountPending: sum('pendingAmount'),
      pendingPayments: rows.reduce((s, r) => s + r.pendingPayments, 0),
      waitingForBalingKg: sum('waitingForBalingKg'),
      blockedKg: sum('blockedKg'),
      blockedBills: rows.reduce((s, r) => s + r.blockedBills, 0),
    },
    groups: rows,
    lastRun: lastRun[0] || null,
    // Filter lists: active masters, plus any inactive one that still has FIFO work in a group
    warehouses: warehouses.filter((w) => w.is_active || rows.some((r) => r.warehouseId === w.id)).map(({ id, code, name }) => ({ id, code, name })),
    grades: grades.filter((g) => g.is_active || rows.some((r) => r.gradeId === g.id)).map(({ id, code, name }) => ({ id, code, name })),
  };
}
