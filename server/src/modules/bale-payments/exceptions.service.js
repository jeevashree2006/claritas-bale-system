import { query } from '../../config/db.js';
import { ApiError } from '../../utils/http.js';
import { writeAudit } from '../audit/audit.service.js';
import { assertAgentEnabled, startAgentRun, finishAgentRun, createAlert } from '../system/agent-activity.service.js';
import {
  AGENT, BLOCKING_EXCEPTION_STATUSES, DECISION, EXCEPTION_RULES, PAYING_EXCEPTION_TYPES, PAYMENT_BASIS, PAYMENT_STATUS,
  REASON_REQUIRED, round2,
} from './shared/constants.js';
import {
  auditActor, finalizeRef, getBusinessRules, paged, parsePaging, tempRef, withTransaction,
} from './shared/db-helpers.js';
import { auditBillChanges, billFacts, insertPayment, refreshBillStatuses } from './shared/bill-state.js';

/**
 * Exceptions (owner: Jeeva – Money Out).
 * The Exceptions agent scans bills / conversions / downtimes against business_rules and raises
 * payment_exceptions. Each exception is unique per dedupe_key, so re-running never duplicates.
 * An OPEN / ON_HOLD exception blocks FIFO and approval of its bill until an approver decides.
 */

export const EXCEPTION_STATUS = Object.freeze({
  OPEN: 'OPEN', ON_HOLD: 'ON_HOLD', APPROVED_FULL: 'APPROVED_FULL', APPROVED_PARTIAL: 'APPROVED_PARTIAL', REJECTED: 'REJECTED',
});

/** Decision → resulting exception status */
const DECISION_TO_STATUS = {
  [DECISION.APPROVE_FULL]: EXCEPTION_STATUS.APPROVED_FULL,
  [DECISION.APPROVE_PARTIAL]: EXCEPTION_STATUS.APPROVED_PARTIAL,
  [DECISION.HOLD]: EXCEPTION_STATUS.ON_HOLD,
  [DECISION.REJECT]: EXCEPTION_STATUS.REJECTED,
};

/** Bills that are already fully allocated or settled never raise bill-level exceptions */
const SETTLED_BILL_STATUSES = ['ELIGIBLE', 'RELEASED', 'PAID'];

/* ------------------------------------------------------------------ detection */

/** Open bills with the waiting clock (pauses excluded) and the kg still waiting – see shared/bill-state.js */
async function openBills() {
  return billFacts(null, { where: `b.status NOT IN (${SETTLED_BILL_STATUSES.map(() => '?').join(',')})`, params: SETTLED_BILL_STATUSES });
}

const unallocated = (b) => ({ qty: b.waiting, amount: round2(b.waiting * Number(b.rate_per_kg) * (1 - Number(b.quality_deduction_pct || 0) / 100)) });

/** Builds the candidate exceptions for one run; returns { candidates, skippedRules, checkedRules }. */
async function buildCandidates(rules) {
  const candidates = [];
  const skippedRules = [];
  const checkedRules = [];
  const ruleValue = (key) => rules[key]?.value ?? null;

  const check = (type) => {
    const missing = EXCEPTION_RULES[type].ruleKeys.filter((k) => ruleValue(k) === null);
    if (missing.length) {
      skippedRules.push({ type, ruleKeys: missing, message: `${missing.join(', ')} not configured – ${type} check skipped` });
      return false;
    }
    checkedRules.push({ type, ruleKeys: EXCEPTION_RULES[type].ruleKeys, values: Object.fromEntries(EXCEPTION_RULES[type].ruleKeys.map((k) => [k, ruleValue(k)])) });
    return true;
  };

  const bills = await openBills();

  if (check('MAX_WAIT_EXCEEDED')) {
    const maxDays = ruleValue('MAX_WAIT_DAYS');
    for (const b of bills) {
      const { qty, amount } = unallocated(b);
      if (b.waitDays > maxDays && qty > 0 && b.payment_mode !== 'MANUAL') {
        const paused = b.pausedDays ? ` (${b.age_days} calendar days, ${b.pausedDays} paused for missed conversion / downtime)` : '';
        candidates.push({
          type: 'MAX_WAIT_EXCEEDED', ruleKey: 'MAX_WAIT_DAYS', dedupeKey: `MAX_WAIT_EXCEEDED:bill:${b.id}`,
          billId: b.id, conversionId: null, warehouseId: b.warehouse_id, qty, amount,
          reason: `Bill ${b.bill_no} has waited ${b.waitDays} days${paused}, over the ${maxDays}-day limit, with ${qty} kg of ${b.accepted} kg not yet baled (${b.baled} kg baled).`,
          suggestedAction: `Recommend: approve ₹${amount} for the ${qty} unbaled kg (later bales will cover it, not be paid twice), or hold if baling is expected soon.`,
        });
      }
    }
  }

  if (check('UNUSUAL_YIELD')) {
    const min = ruleValue('YIELD_MIN_PCT');
    const max = ruleValue('YIELD_MAX_PCT');
    const convs = await query(
      `SELECT id, conversion_no, warehouse_id, loose_qty, baled_qty, yield_pct
         FROM conversions WHERE status <> 'REJECTED' AND (yield_pct < ? OR yield_pct > ?)`,
      [min, max],
    );
    for (const c of convs) {
      candidates.push({
        type: 'UNUSUAL_YIELD', ruleKey: Number(c.yield_pct) < min ? 'YIELD_MIN_PCT' : 'YIELD_MAX_PCT', dedupeKey: `UNUSUAL_YIELD:conv:${c.id}`,
        billId: null, conversionId: c.id, warehouseId: c.warehouse_id, qty: Number(c.baled_qty), amount: 0,
        reason: `Conversion ${c.conversion_no} yield ${Number(c.yield_pct)}% is outside the expected ${min}–${max}% range (${Number(c.baled_qty)} kg baled from ${Number(c.loose_qty)} kg loose).`,
        suggestedAction: 'Verify the conversion before its baled kg is used by FIFO.',
      });
    }
  }

  return { candidates, skippedRules, checkedRules };
}

export async function detectExceptions(user) {
  await assertAgentEnabled(AGENT.EXCEPTION, 'exception detection');
  const rules = await getBusinessRules();
  const runId = await startAgentRun(AGENT.EXCEPTION);
  try {
    const { candidates, skippedRules, checkedRules } = await buildCandidates(rules);
    const created = [];
    let statusChanges = [];

    await withTransaction(async (conn) => {
      for (const c of candidates) {
        const severity = EXCEPTION_RULES[c.type].severity;
        const [r] = await conn.query(
          `INSERT IGNORE INTO payment_exceptions
             (exception_no, type, severity, rule_key, dedupe_key, bill_id, conversion_id, warehouse_id, qty, amount,
              reason, suggested_action, status, raised_by_agent)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'OPEN', ?)`,
          [tempRef(), c.type, severity, c.ruleKey, c.dedupeKey, c.billId, c.conversionId, c.warehouseId,
            c.qty, c.amount, c.reason, c.suggestedAction, AGENT.EXCEPTION],
        );
        if (r.affectedRows === 1) {
          const ref = await finalizeRef(conn, { table: 'payment_exceptions', column: 'exception_no', prefix: 'EXC', id: r.insertId });
          created.push({ id: r.insertId, exception_no: ref, type: c.type, severity, warehouseId: c.warehouseId, reason: c.reason, billId: c.billId });
        }
      }
      statusChanges = await refreshBillStatuses(conn, created.filter((c) => c.billId).map((c) => c.billId), { maxWait: rules.MAX_WAIT_DAYS?.value ?? null });
    });
    await auditBillChanges(statusChanges, user);

    for (const e of created.filter((x) => x.severity === 'HIGH')) {
      await createAlert({ agentRunId: runId, level: 'CRITICAL', alertType: e.type, targetRole: 'APPROVER', warehouseId: e.warehouseId, message: `${e.exception_no} ${e.type}: ${e.reason}` });
    }

    const byType = Object.keys(EXCEPTION_RULES).map((type) => ({
      type,
      severity: EXCEPTION_RULES[type].severity,
      found: candidates.filter((c) => c.type === type).length,
      created: created.filter((c) => c.type === type).length,
      skipped: skippedRules.some((s) => s.type === type),
    }));
    const summary = {
      runId,
      checked: candidates.length,
      created: created.length,
      alreadyRaised: candidates.length - created.length,
      byType,
      checkedRules,
      skippedRules,
      exceptions: created.map(({ id, exception_no: no, type, severity }) => ({ id, exception_no: no, type, severity })),
    };

    const text = `${created.length} new exception(s), ${summary.alreadyRaised} already raised`
      + (skippedRules.length ? `; not configured: ${skippedRules.map((s) => s.ruleKeys.join('/')).join(', ')}` : '');
    await finishAgentRun(runId, { status: skippedRules.length ? 'WARNING' : 'SUCCESS', tasksCompleted: created.length, summary: text });
    await writeAudit({
      ...auditActor(user), action: 'EXCEPTIONS_DETECTED', entityType: 'agent_run', entityId: runId,
      newValue: JSON.stringify({ created: created.map((c) => c.exception_no), alreadyRaised: summary.alreadyRaised, skippedRules: skippedRules.map((s) => s.type) }),
    });
    return summary;
  } catch (err) {
    await finishAgentRun(runId, { status: 'FAILED', errorMessage: err.message });
    throw err;
  }
}

/* ------------------------------------------------------------------ read */

const LIST_SELECT = `
  SELECT e.id, e.exception_no, e.type, e.severity, e.rule_key, e.status, e.qty, e.amount, e.reason, e.suggested_action,
         e.raised_by_agent, e.created_at, e.updated_at, DATEDIFF(CURDATE(), DATE(e.created_at)) AS age_days,
         e.bill_id, b.bill_no, b.bill_date, b.status AS bill_status,
         e.conversion_id, c.conversion_no, c.yield_pct,
         e.warehouse_id, w.code AS warehouse_code, w.name AS warehouse_name,
         v.id AS vendor_id, v.name AS vendor_name, v.vendor_code,
         COALESCE(g.code, gc.code) AS grade_code
    FROM payment_exceptions e
    LEFT JOIN purchase_bills b   ON b.id = e.bill_id
    LEFT JOIN vendors v          ON v.id = b.vendor_id
    LEFT JOIN material_grades g  ON g.id = b.grade_id
    LEFT JOIN conversions c      ON c.id = e.conversion_id
    LEFT JOIN material_grades gc ON gc.id = c.grade_id
    LEFT JOIN warehouses w       ON w.id = e.warehouse_id`;

export async function listExceptions(q = {}) {
  const paging = parsePaging(q);
  const where = [];
  const params = [];
  if (q.type) { where.push('e.type = ?'); params.push(String(q.type)); }
  if (q.severity) { where.push('e.severity = ?'); params.push(String(q.severity)); }
  if (q.status) {
    const list = String(q.status).split(',').map((s) => s.trim()).filter(Boolean);
    where.push(`e.status IN (${list.map(() => '?').join(',')})`);
    params.push(...list);
  }
  if (q.warehouse) { where.push('e.warehouse_id = ?'); params.push(Number(q.warehouse) || 0); }
  if (q.search) {
    const s = `%${String(q.search).trim()}%`;
    where.push('(b.bill_no LIKE ? OR v.name LIKE ? OR v.vendor_code LIKE ? OR e.exception_no LIKE ? OR c.conversion_no LIKE ?)');
    params.push(s, s, s, s, s);
  }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const rows = await query(
    `${LIST_SELECT} ${whereSql}
      ORDER BY FIELD(e.status, 'ON_HOLD', 'OPEN') DESC, FIELD(e.severity, 'LOW', 'MEDIUM', 'HIGH') DESC, e.created_at DESC, e.id DESC
      LIMIT ${paging.pageSize} OFFSET ${paging.offset}`,
    params,
  );
  const [{ total }] = await query(
    `SELECT COUNT(*) AS total FROM payment_exceptions e
       LEFT JOIN purchase_bills b ON b.id = e.bill_id LEFT JOIN vendors v ON v.id = b.vendor_id
       LEFT JOIN conversions c ON c.id = e.conversion_id ${whereSql}`,
    params,
  );
  return paged(rows, total, paging);
}

export async function decisionHistory({ exceptionId, paymentId }) {
  const col = exceptionId ? 'a.exception_id' : 'a.payment_id';
  return query(
    `SELECT a.id, a.approval_ref, a.decision, a.amount, a.reason, a.decided_at, a.decided_by, u.name AS decided_by_name
       FROM approvals a JOIN users u ON u.id = a.decided_by
      WHERE ${col} = ? ORDER BY a.decided_at DESC, a.id DESC`,
    [exceptionId || paymentId],
  );
}

export async function getException(id) {
  const rows = await query(`${LIST_SELECT} WHERE e.id = ?`, [Number(id) || 0]);
  if (!rows[0]) throw new ApiError(404, 'Exception not found');
  return { ...rows[0], history: await decisionHistory({ exceptionId: rows[0].id }) };
}

/* ------------------------------------------------------------------ decide */

/** Validates a decision body shared by payments and exceptions; returns { decision, reason, amount } */
export function parseDecision(body = {}) {
  const decision = String(body.decision || '').toUpperCase();
  if (!Object.values(DECISION).includes(decision)) {
    throw new ApiError(400, `Decision must be one of ${Object.values(DECISION).join(', ')}`);
  }
  const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
  if (REASON_REQUIRED.includes(decision) && !reason) throw new ApiError(400, 'A reason is required for this decision');
  if (reason.length > 1000) throw new ApiError(400, 'Reason must be 1000 characters or fewer');
  let amount = null;
  if (decision === DECISION.APPROVE_PARTIAL) {
    amount = Number(body.amount);
    if (!Number.isFinite(amount) || amount <= 0) throw new ApiError(400, 'Enter a partial amount greater than 0');
    if (Math.abs(amount * 100 - Math.round(amount * 100)) > 1e-6) throw new ApiError(400, 'Partial amount can have at most 2 decimal places');
    amount = round2(amount);
  }
  return { decision, reason, amount };
}

export async function decideException(id, body, user) {
  const { decision, reason, amount } = parseDecision(body);

  const result = await withTransaction(async (conn) => {
    const [[exc]] = await conn.query('SELECT * FROM payment_exceptions WHERE id = ? FOR UPDATE', [Number(id) || 0]);
    if (!exc) throw new ApiError(404, 'Exception not found');
    if (!BLOCKING_EXCEPTION_STATUSES.includes(exc.status)) {
      throw new ApiError(409, `Exception ${exc.exception_no} is already ${exc.status.replace(/_/g, ' ').toLowerCase()} and cannot be decided again`);
    }
    const excAmount = Number(exc.amount);
    if (decision === DECISION.APPROVE_PARTIAL && excAmount > 0 && amount >= excAmount) {
      throw new ApiError(400, `Partial amount must be less than the exception amount (₹${excAmount})`);
    }
    if (exc.conversion_id) {
      const [[conv]] = await conn.query('SELECT conversion_no, recorded_by FROM conversions WHERE id = ?', [exc.conversion_id]);
      if (conv?.recorded_by && conv.recorded_by === user.id) {
        throw new ApiError(403, `You recorded conversion ${conv.conversion_no}, so another person must decide this exception (independent control).`);
      }
    }
    const decidedAmount = decision === DECISION.APPROVE_FULL ? excAmount : decision === DECISION.APPROVE_PARTIAL ? amount : 0;
    const newStatus = DECISION_TO_STATUS[decision];

    const [ins] = await conn.query(
      `INSERT INTO approvals (approval_ref, exception_id, decision, amount, reason, decided_by) VALUES (?, ?, ?, ?, ?, ?)`,
      [tempRef(), exc.id, decision, decidedAmount, reason, user.id],
    );
    const ref = await finalizeRef(conn, { table: 'approvals', column: 'approval_ref', prefix: 'APR', id: ins.insertId });
    await conn.query('UPDATE payment_exceptions SET status = ? WHERE id = ?', [newStatus, exc.id]);

    // BR-5: approving a bill-level exception releases the unbaled kg as an EXCEPTION payment.
    // It is APPROVED here and must be released by a different person (BR-11).
    let payment = null;
    const approving = decision === DECISION.APPROVE_FULL || decision === DECISION.APPROVE_PARTIAL;
    if (approving && exc.bill_id && PAYING_EXCEPTION_TYPES.includes(exc.type)) {
      const [f] = await billFacts(conn, { ids: [exc.bill_id] });
      if (f && f.waiting > 0) {
        const unit = Number(f.rate_per_kg) * (1 - Number(f.quality_deduction_pct || 0) / 100);
        const qty = decision === DECISION.APPROVE_PARTIAL && unit > 0 ? round2(Math.min(f.waiting, amount / unit)) : f.waiting;
        payment = await insertPayment(conn, {
          bill: f, basis: PAYMENT_BASIS.EXCEPTION, qty, status: PAYMENT_STATUS.APPROVED, approvalId: ins.insertId, exceptionId: exc.id,
          fixedAmount: decision === DECISION.APPROVE_PARTIAL ? amount : null,
          reason: `Exception ${exc.exception_no} (${exc.type}) approved ${decision === DECISION.APPROVE_PARTIAL ? 'in part' : 'in full'}: ${qty} kg paid before baling${reason ? ` – ${reason}` : ''}. Later bales cover these kg instead of being paid again.`,
        });
      }
    }
    const statusChanges = exc.bill_id ? await refreshBillStatuses(conn, [exc.bill_id]) : [];
    return { exc, ref, approvalId: ins.insertId, newStatus, decidedAmount, payment, statusChanges };
  });
  await auditBillChanges(result.statusChanges, user);

  await writeAudit({
    ...auditActor(user), action: `EXCEPTION_${decision}`, entityType: 'payment_exception', entityId: result.exc.id,
    previousValue: JSON.stringify({ status: result.exc.status }),
    newValue: JSON.stringify({ status: result.newStatus, approval: result.ref, amount: result.decidedAmount, reason, payment: result.payment?.paymentRef ?? null }),
  });
  return { ...(await getException(result.exc.id)), payment: result.payment };
}
