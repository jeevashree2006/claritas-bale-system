import { query } from '../../config/db.js';
import { ApiError } from '../../utils/http.js';
import { writeAudit } from '../audit/audit.service.js';
import { assertAgentEnabled, createAlert, finishAgentRun, startAgentRun } from '../system/agent-activity.service.js';
import { AGENT, PAYMENT_BASIS, round2 } from './shared/constants.js';
import {
  auditActor, getBusinessRules, paged, parsePaging, tempRef, withTransaction,
} from './shared/db-helpers.js';
import { auditBillChanges, billFacts, insertPayment, refreshBillStatuses } from './shared/bill-state.js';

/**
 * Payment Preparation agent (owner: Shipani – FRD gaps).
 *  - Small lots (BR-6, FR-13): a vendor whose TOTAL pending kg is below SMALL_LOT_KG is paid without
 *    waiting for bales. A payment line is prepared (PENDING_APPROVAL) – a person still approves it.
 *  - Manual mode (BR-8): bills in a warehouse in MANUAL mode get purchase-based payment lines.
 *  - Netting (BR-9, FR-18): after a restart, purchase-based advances that bales did not cover are
 *    proposed as netting against the vendor's next bills – never reversed.
 * Agents prepare; they never approve or release (FRD §10).
 */

const kgs = (v) => `${Number(round2(v)).toLocaleString('en-IN')} kg`;
const NOT_PAYABLE_NOW = ['ON_HOLD', 'PAID'];

/** Bills that may get an advance line: kg still waiting, no open exception, nothing pending already */
async function candidateBills(where = '1=1', params = []) {
  const facts = await billFacts(null, {
    where: `b.status NOT IN (${NOT_PAYABLE_NOW.map(() => '?').join(',')}) AND ${where}`,
    params: [...NOT_PAYABLE_NOW, ...params],
  });
  return facts.filter((f) => f.waiting > 0 && f.open_exceptions === 0 && f.held_payments === 0);
}

export async function prepareSmallLots(rules, actor) {
  const limit = rules.SMALL_LOT_KG?.value ?? null;
  if (limit == null) return { created: [], skipped: 'SMALL_LOT_KG not confirmed – small-lot payments (BR-6) not prepared' };
  const bills = await candidateBills("w.payment_mode = 'BALE'");
  // vendor total pending = every open bill's waiting kg (including ones with exceptions)
  const allOpen = await billFacts(null, { where: "b.status NOT IN ('PAID','ON_HOLD')" });
  const pendingByVendor = new Map();
  allOpen.forEach((f) => pendingByVendor.set(f.vendor_id, round2((pendingByVendor.get(f.vendor_id) || 0) + f.waiting + Number(f.advance_pending || 0))));
  const created = [];
  const changed = [];
  await withTransaction(async (conn) => {
    for (const f of bills) {
      const total = pendingByVendor.get(f.vendor_id) || 0;
      if (!(total > 0 && total < limit)) continue;
      const pay = await insertPayment(conn, {
        bill: f, basis: PAYMENT_BASIS.SMALL_LOT, qty: f.waiting,
        reason: `Small lot: vendor's total pending is ${kgs(total)}, below the ${kgs(limit)} limit – paid without waiting for bales (BR-6). Later bales cover these kg.`,
      });
      created.push({ billNo: f.bill_no, paymentRef: pay.paymentRef, qty: f.waiting, amount: pay.amount });
      changed.push(f.id);
    }
    if (changed.length) await refreshBillStatuses(conn, changed);
  });
  return { created, limit };
}

export async function preparePurchaseBased(actor) {
  const bills = await candidateBills("w.payment_mode = 'MANUAL'");
  const created = [];
  await withTransaction(async (conn) => {
    for (const f of bills) {
      const [[w]] = await conn.query('SELECT code, manual_since, manual_reason FROM warehouses WHERE id = ?', [f.warehouse_id]);
      const pay = await insertPayment(conn, {
        bill: f, basis: PAYMENT_BASIS.PURCHASE_BASED, qty: f.waiting,
        reason: `Purchase-based (manual mode, BR-8): ${w.code} – ${w.manual_reason || 'long downtime'}. ${kgs(f.waiting)} paid on purchase, to be approved by hand; compared with baled after restart.`,
      });
      created.push({ billNo: f.bill_no, paymentRef: pay.paymentRef, qty: f.waiting, amount: pay.amount });
    }
    if (bills.length) await refreshBillStatuses(conn, bills.map((b) => b.id));
  });
  return { created };
}

/**
 * BR-9: for warehouses back in BALE mode, a purchase-based advance that bales have not covered while
 * no unallocated baled stock is left in its warehouse + grade is an overpayment → propose netting.
 */
export async function proposeNettings(actor) {
  const facts = await billFacts(null, {
    where: `w.payment_mode = 'BALE' AND EXISTS (SELECT 1 FROM payments p WHERE p.bill_id = b.id AND p.basis = 'PURCHASE_BASED' AND p.status IN ('APPROVED','RELEASED','PAID'))`,
  });
  const proposed = [];
  for (const f of facts.filter((x) => x.outstanding > 0)) {
    const [stock] = await query(
      `SELECT COALESCE(SUM(c.baled_qty - COALESCE((SELECT SUM(a.qty) FROM allocations a WHERE a.conversion_id = c.id), 0)), 0) AS left_kg
         FROM conversions c WHERE c.warehouse_id = ? AND c.grade_id = ? AND c.status = 'VERIFIED'`, [f.warehouse_id, f.grade_id]);
    if (Number(stock.left_kg) > 0.005) continue; // bales still waiting to be allocated – compare after the next FIFO run
    const [open] = await query(`SELECT id FROM vendor_nettings WHERE bill_id = ? AND status IN ('PROPOSED','ACTIVE')`, [f.id]);
    if (open) continue;
    const [dismissed] = await query(`SELECT id FROM vendor_nettings WHERE bill_id = ? AND status = 'DISMISSED' AND qty = ? AND decided_at > DATE_SUB(NOW(), INTERVAL 7 DAY)`, [f.id, f.outstanding]);
    if (dismissed) continue;
    const unit = Number(f.rate_per_kg) * (1 - Number(f.quality_deduction_pct || 0) / 100);
    const amount = round2(f.outstanding * unit);
    const reason = `After restart, bill ${f.bill_no} was paid for ${kgs(f.advance)} on purchase but only ${kgs(f.covered)} of baled stock covered it; no unallocated bales remain in its warehouse/grade. Overpayment ${kgs(f.outstanding)} (₹${amount}) to be netted against the vendor's next bills – no reversal (BR-9).`;
    const res = await query(
      `INSERT INTO vendor_nettings (netting_no, vendor_id, bill_id, warehouse_id, qty, amount, status, reason) VALUES (?, ?, ?, ?, ?, ?, 'PROPOSED', ?)`,
      [tempRef(), f.vendor_id, f.id, f.warehouse_id, f.outstanding, amount, reason],
    );
    const no = `NET-${String(res.insertId).padStart(6, '0')}`;
    await query('UPDATE vendor_nettings SET netting_no = ? WHERE id = ?', [no, res.insertId]);
    await writeAudit({ ...auditActor(actor), action: 'NETTING_PROPOSED', entityType: 'vendor_netting', entityId: res.insertId, newValue: JSON.stringify({ no, billNo: f.bill_no, qty: f.outstanding, amount }) });
    proposed.push({ nettingNo: no, billNo: f.bill_no, qty: f.outstanding, amount });
  }
  return { proposed };
}

/** Runs all three preparations as one agent run. */
export async function runPaymentPrep(actor) {
  await assertAgentEnabled(AGENT.PAYMENT_PREP, 'payment preparation');
  const rules = await getBusinessRules();
  const runId = await startAgentRun(AGENT.PAYMENT_PREP);
  try {
    const small = await prepareSmallLots(rules, actor);
    const manual = await preparePurchaseBased(actor);
    const netting = await proposeNettings(actor);
    const lines = small.created.length + manual.created.length;
    if (lines) {
      await createAlert({ agentRunId: runId, level: 'INFO', alertType: 'PAYMENTS_PREPARED', targetRole: 'APPROVER', message: `Payment Prep: ${small.created.length} small-lot and ${manual.created.length} purchase-based payment line(s) wait for approval.` });
    }
    if (netting.proposed.length) {
      await createAlert({ agentRunId: runId, level: 'WARNING', alertType: 'NETTING_PROPOSED', targetRole: 'APPROVER', message: `Payment Prep: ${netting.proposed.length} netting proposal(s) after restart wait for a decision (Approvals › Netting).` });
    }
    const notes = [small.skipped].filter(Boolean);
    const summary = `${small.created.length} small-lot, ${manual.created.length} purchase-based line(s); ${netting.proposed.length} netting proposal(s)${notes.length ? `; ${notes.join('; ')}` : ''}`;
    await finishAgentRun(runId, { status: notes.length ? 'WARNING' : 'SUCCESS', tasksCompleted: lines + netting.proposed.length, summary });
    await writeAudit({ ...auditActor(actor), action: 'PAYMENT_PREP_RUN', entityType: 'agent_run', entityId: runId, newValue: JSON.stringify({ small: small.created, manual: manual.created, netting: netting.proposed }) });
    return { runId, smallLots: small, purchaseBased: manual, netting, summary };
  } catch (err) {
    await finishAgentRun(runId, { status: 'FAILED', errorMessage: err.message });
    throw err;
  }
}

/* ------------------------------------------------------------------ netting screen */

export async function listNettings(q = {}) {
  const paging = parsePaging(q);
  const where = [];
  const params = [];
  if (q.status) { where.push('n.status = ?'); params.push(String(q.status).toUpperCase()); }
  if (q.vendorId) { where.push('n.vendor_id = ?'); params.push(Number(q.vendorId) || 0); }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const rows = await query(
    `SELECT n.id, n.netting_no, n.status, n.qty, n.amount, n.applied_amount, ROUND(n.amount - n.applied_amount, 2) AS balance,
            n.reason, n.proposed_at, n.decided_at, n.decision_note, u.name AS decided_by_name,
            v.id AS vendor_id, v.vendor_code, v.name AS vendor_name, b.bill_no, w.code AS warehouse_code
       FROM vendor_nettings n JOIN vendors v ON v.id = n.vendor_id JOIN purchase_bills b ON b.id = n.bill_id
       JOIN warehouses w ON w.id = n.warehouse_id LEFT JOIN users u ON u.id = n.decided_by
       ${whereSql}
      ORDER BY FIELD(n.status, 'PROPOSED', 'ACTIVE', 'APPLIED', 'DISMISSED'), n.id DESC
      LIMIT ${paging.pageSize} OFFSET ${paging.offset}`,
    params,
  );
  const [{ total }] = await query(`SELECT COUNT(*) AS total FROM vendor_nettings n ${whereSql}`, params);
  const applications = rows.length ? await query(
    `SELECT na.netting_id, na.amount, na.reversed, na.created_at, p.payment_ref FROM netting_applications na JOIN payments p ON p.id = na.payment_id
      WHERE na.netting_id IN (${rows.map(() => '?').join(',')}) ORDER BY na.id`, rows.map((r) => r.id)) : [];
  return paged(rows.map((r) => ({ ...r, applications: applications.filter((a) => a.netting_id === r.id) })), total, paging);
}

/** ACCEPT → ACTIVE (deducted from the vendor's next payments); DISMISS → keep waiting for bales */
export async function decideNetting(id, body = {}, user) {
  const decision = String(body.decision || '').toUpperCase();
  if (!['ACCEPT', 'DISMISS'].includes(decision)) throw new ApiError(400, 'decision must be ACCEPT or DISMISS');
  const note = typeof body.note === 'string' ? body.note.trim().slice(0, 500) : '';
  if (decision === 'DISMISS' && !note) throw new ApiError(400, 'A reason is required to dismiss a netting proposal');
  const result = await withTransaction(async (conn) => {
    const [[net]] = await conn.query('SELECT * FROM vendor_nettings WHERE id = ? FOR UPDATE', [Number(id) || 0]);
    if (!net) throw new ApiError(404, 'Netting proposal not found');
    if (net.status !== 'PROPOSED') throw new ApiError(409, `${net.netting_no} is already ${net.status.toLowerCase()}`);
    const status = decision === 'ACCEPT' ? 'ACTIVE' : 'DISMISSED';
    await conn.query('UPDATE vendor_nettings SET status = ?, decided_by = ?, decided_at = NOW(), decision_note = ? WHERE id = ?', [status, user.id, note || null, net.id]);
    const changes = await refreshBillStatuses(conn, [net.bill_id]);
    return { net, status, changes };
  });
  await auditBillChanges(result.changes, user);
  await writeAudit({ ...auditActor(user), action: `NETTING_${decision}`, entityType: 'vendor_netting', entityId: result.net.id, previousValue: 'PROPOSED', newValue: JSON.stringify({ status: result.status, note }) });
  return { id: result.net.id, netting_no: result.net.netting_no, status: result.status };
}
