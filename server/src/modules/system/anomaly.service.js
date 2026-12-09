import { query } from '../../config/db.js';
import { writeAudit } from '../audit/audit.service.js';
import { assertAgentEnabled, createAlert, finishAgentRun, startAgentRun } from './agent-activity.service.js';
import { AGENT, ANOMALY_RULES, round2 } from '../bale-payments/shared/constants.js';
import { auditActor, finalizeRef, getBusinessRules, tempRef, withTransaction } from '../bale-payments/shared/db-helpers.js';
import { auditBillChanges, refreshBillStatuses } from '../bale-payments/shared/bill-state.js';

/**
 * Anomaly agent (FRD §10, PRD §8): flags, with a plain-language explanation, for an approver to review.
 *  - FALLING_YIELD        vendor's monthly yield (allocated ÷ accepted kg) fell by ≥ ANOMALY_YIELD_DROP_PCT points
 *  - LATE_CONVERSION      a large conversion (≥ 1.5 × the warehouse's daily average) posted ≥ LATE_CONVERSION_DAYS late
 *  - DUPLICATE_CONVERSION same warehouse, grade, date and quantities as an earlier conversion (blocks FIFO use)
 *  - DUPLICATE_BILL       same vendor, date, quantity and rate as an earlier bill under another number (blocks payment)
 * Each flag is a payment_exception (unique per dedupe key) so the approver decides it in Approvals.
 */

const kgs = (v) => `${Number(round2(v)).toLocaleString('en-IN')} kg`;

async function candidates(rules) {
  const out = [];
  const skipped = [];
  const val = (k) => rules[k]?.value ?? null;

  // Falling vendor yield: last full month vs the month before
  if (val('ANOMALY_YIELD_DROP_PCT') == null) skipped.push('ANOMALY_YIELD_DROP_PCT not confirmed – falling-yield check skipped');
  else {
    const drop = val('ANOMALY_YIELD_DROP_PCT');
    const rows = await query(
      `SELECT v.id AS vendor_id, v.vendor_code, v.name,
              SUM(CASE WHEN b.bill_date >= DATE_FORMAT(DATE_SUB(CURDATE(), INTERVAL 1 MONTH), '%Y-%m-01') AND b.bill_date < DATE_FORMAT(CURDATE(), '%Y-%m-01') THEN b.accepted_qty END) AS acc_last,
              SUM(CASE WHEN b.bill_date >= DATE_FORMAT(DATE_SUB(CURDATE(), INTERVAL 1 MONTH), '%Y-%m-01') AND b.bill_date < DATE_FORMAT(CURDATE(), '%Y-%m-01') THEN a.q END) AS alloc_last,
              SUM(CASE WHEN b.bill_date >= DATE_FORMAT(DATE_SUB(CURDATE(), INTERVAL 2 MONTH), '%Y-%m-01') AND b.bill_date < DATE_FORMAT(DATE_SUB(CURDATE(), INTERVAL 1 MONTH), '%Y-%m-01') THEN b.accepted_qty END) AS acc_prev,
              SUM(CASE WHEN b.bill_date >= DATE_FORMAT(DATE_SUB(CURDATE(), INTERVAL 2 MONTH), '%Y-%m-01') AND b.bill_date < DATE_FORMAT(DATE_SUB(CURDATE(), INTERVAL 1 MONTH), '%Y-%m-01') THEN a.q END) AS alloc_prev,
              DATE_FORMAT(DATE_SUB(CURDATE(), INTERVAL 1 MONTH), '%Y-%m') AS month_key
         FROM purchase_bills b JOIN vendors v ON v.id = b.vendor_id
         LEFT JOIN (SELECT bill_id, SUM(qty) AS q FROM allocations GROUP BY bill_id) a ON a.bill_id = b.id
        WHERE b.bill_date >= DATE_FORMAT(DATE_SUB(CURDATE(), INTERVAL 2 MONTH), '%Y-%m-01')
        GROUP BY v.id, v.vendor_code, v.name`,
    );
    for (const r of rows) {
      if (!Number(r.acc_last) || !Number(r.acc_prev)) continue;
      const last = round2((Number(r.alloc_last) || 0) / Number(r.acc_last) * 100);
      const prev = round2((Number(r.alloc_prev) || 0) / Number(r.acc_prev) * 100);
      if (prev - last >= drop) {
        out.push({
          type: 'FALLING_YIELD', ruleKey: 'ANOMALY_YIELD_DROP_PCT', dedupeKey: `FALLING_YIELD:vendor:${r.vendor_id}:${r.month_key}`,
          vendorId: r.vendor_id, billId: null, conversionId: null, warehouseId: null, qty: 0, amount: 0,
          reason: `Vendor ${r.name} (${r.vendor_code}): baled yield fell from ${prev}% to ${last}% in ${r.month_key} (drop of ${round2(prev - last)} points, limit ${drop}). Fewer of this vendor's kg are being matched to bales – check quality, moisture or weighing.`,
          suggestedAction: 'Review the vendor\'s recent bills and quality reports; approve to acknowledge, or hold to investigate.',
        });
      }
    }
  }

  // Large conversions posted late
  if (val('LATE_CONVERSION_DAYS') == null) skipped.push('LATE_CONVERSION_DAYS not confirmed – late-conversion check skipped');
  else {
    const late = val('LATE_CONVERSION_DAYS');
    const rows = await query(
      `SELECT c.id, c.conversion_no, c.warehouse_id, w.code, c.baled_qty, DATE_FORMAT(c.conversion_date, '%Y-%m-%d') AS d,
              DATEDIFF(DATE(c.created_at), c.conversion_date) AS days_late,
              (SELECT AVG(x.q) FROM (SELECT conversion_date, SUM(baled_qty) AS q FROM conversions c2 WHERE c2.warehouse_id = c.warehouse_id
                  AND c2.conversion_date BETWEEN DATE_SUB(c.conversion_date, INTERVAL 30 DAY) AND c.conversion_date GROUP BY conversion_date) x) AS avg_day
         FROM conversions c JOIN warehouses w ON w.id = c.warehouse_id
        WHERE c.created_at >= DATE_SUB(NOW(), INTERVAL 60 DAY) AND DATEDIFF(DATE(c.created_at), c.conversion_date) >= ?`,
      [late],
    );
    for (const r of rows) {
      if (r.avg_day && Number(r.baled_qty) < 1.5 * Number(r.avg_day)) continue;
      out.push({
        type: 'LATE_CONVERSION', ruleKey: 'LATE_CONVERSION_DAYS', dedupeKey: `LATE_CONVERSION:conv:${r.id}`,
        vendorId: null, billId: null, conversionId: r.id, warehouseId: r.warehouse_id, qty: Number(r.baled_qty), amount: 0,
        reason: `Conversion ${r.conversion_no} (${r.code}) of ${kgs(r.baled_qty)} for ${r.d} was posted ${r.days_late} days late${r.avg_day ? `, and is ${round2(Number(r.baled_qty) / Number(r.avg_day))}× the daily average` : ''}. Large late entries can move bales to the wrong bills.`,
        suggestedAction: 'Confirm the conversion with the supervisor before FIFO uses it; approve to release it to FIFO.',
      });
    }
  }

  // Double entries – conversions
  const dupConvs = await query(
    `SELECT c2.id, c2.conversion_no, c1.conversion_no AS first_no, c2.warehouse_id, w.code, c2.baled_qty, DATE_FORMAT(c2.conversion_date, '%Y-%m-%d') AS d
       FROM conversions c1 JOIN conversions c2 ON c2.id > c1.id AND c2.warehouse_id = c1.warehouse_id AND c2.grade_id = c1.grade_id
        AND c2.conversion_date = c1.conversion_date AND c2.baled_qty = c1.baled_qty AND c2.loose_qty = c1.loose_qty
       JOIN warehouses w ON w.id = c2.warehouse_id`,
  );
  for (const r of dupConvs) {
    out.push({
      type: 'DUPLICATE_CONVERSION', ruleKey: null, dedupeKey: `DUPLICATE_CONVERSION:conv:${r.id}`,
      vendorId: null, billId: null, conversionId: r.id, warehouseId: r.warehouse_id, qty: Number(r.baled_qty), amount: 0,
      reason: `Conversion ${r.conversion_no} looks like a double entry of ${r.first_no}: same warehouse ${r.code}, grade, date ${r.d} and ${kgs(r.baled_qty)}. FIFO will not use it until reviewed.`,
      suggestedAction: 'If it is a real second batch, approve; if it is a duplicate, reject and correct it in Assemblies.',
    });
  }

  // Double entries – bills
  const dupBills = await query(
    `SELECT b2.id, b2.bill_no, b1.bill_no AS first_no, b2.warehouse_id, v.name, b2.received_qty, b2.rate_per_kg, DATE_FORMAT(b2.bill_date, '%Y-%m-%d') AS d
       FROM purchase_bills b1 JOIN purchase_bills b2 ON b2.id > b1.id AND b2.vendor_id = b1.vendor_id AND b2.bill_date = b1.bill_date
        AND b2.received_qty = b1.received_qty AND b2.rate_per_kg = b1.rate_per_kg
       JOIN vendors v ON v.id = b2.vendor_id
      WHERE b2.status NOT IN ('PAID','RELEASED')`,
  );
  for (const r of dupBills) {
    out.push({
      type: 'DUPLICATE_BILL', ruleKey: null, dedupeKey: `DUPLICATE_BILL:bill:${r.id}`,
      vendorId: null, billId: r.id, conversionId: null, warehouseId: r.warehouse_id, qty: Number(r.received_qty), amount: 0,
      reason: `Bill ${r.bill_no} (${r.name}, ${r.d}, ${kgs(r.received_qty)} at ₹${Number(r.rate_per_kg)}/kg) matches bill ${r.first_no} exactly. It may be entered twice; it will not be paid until reviewed.`,
      suggestedAction: 'Compare both bills in Zoho Books; approve if genuine, reject if duplicate.',
    });
  }
  return { out, skipped };
}

export async function runAnomalyAgent(actor) {
  await assertAgentEnabled(AGENT.ANOMALY, 'the anomaly check');
  const rules = await getBusinessRules();
  const runId = await startAgentRun(AGENT.ANOMALY);
  try {
    const { out, skipped } = await candidates(rules);
    const created = [];
    let changes = [];
    await withTransaction(async (conn) => {
      for (const c of out) {
        const severity = ANOMALY_RULES[c.type].severity;
        const [r] = await conn.query(
          `INSERT IGNORE INTO payment_exceptions
             (exception_no, type, severity, rule_key, dedupe_key, bill_id, conversion_id, vendor_id, warehouse_id, qty, amount, reason, suggested_action, status, raised_by_agent)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'OPEN', ?)`,
          [tempRef(), c.type, severity, c.ruleKey, c.dedupeKey, c.billId, c.conversionId, c.vendorId, c.warehouseId, c.qty, c.amount, c.reason, c.suggestedAction, AGENT.ANOMALY],
        );
        if (r.affectedRows === 1) {
          const no = await finalizeRef(conn, { table: 'payment_exceptions', column: 'exception_no', prefix: 'EXC', id: r.insertId });
          created.push({ id: r.insertId, exceptionNo: no, type: c.type, severity, reason: c.reason, warehouseId: c.warehouseId, billId: c.billId });
        }
      }
      changes = await refreshBillStatuses(conn, created.filter((c) => c.billId).map((c) => c.billId));
    });
    await auditBillChanges(changes, actor);
    for (const c of created) {
      await createAlert({ agentRunId: runId, level: c.severity === 'HIGH' ? 'CRITICAL' : 'WARNING', alertType: c.type, targetRole: 'APPROVER', warehouseId: c.warehouseId, message: `${c.exceptionNo} ${c.type}: ${c.reason}` });
    }
    const summary = `${created.length} new anomaly flag(s), ${out.length - created.length} already raised${skipped.length ? `; ${skipped.join('; ')}` : ''}`;
    await finishAgentRun(runId, { status: skipped.length ? 'WARNING' : 'SUCCESS', tasksCompleted: created.length, summary });
    await writeAudit({ ...auditActor(actor), action: 'ANOMALY_CHECK', entityType: 'agent_run', entityId: runId, newValue: JSON.stringify({ created: created.map((c) => c.exceptionNo), skipped }) });
    return { runId, created, alreadyRaised: out.length - created.length, skipped, summary };
  } catch (err) {
    await finishAgentRun(runId, { status: 'FAILED', errorMessage: err.message });
    throw err;
  }
}
