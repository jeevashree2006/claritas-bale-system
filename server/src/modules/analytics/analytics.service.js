import { query } from '../../config/db.js';
import { ApiError } from '../../utils/http.js';
import { assertAgentEnabled, finishAgentRun, startAgentRun } from '../system/agent-activity.service.js';
import { AGENT, round2 } from '../bale-payments/shared/constants.js';
import { getBusinessRules } from '../bale-payments/shared/db-helpers.js';
import { billFacts } from '../bale-payments/shared/bill-state.js';

/**
 * Reports (FR-21, FR-23) and the Reporting agent:
 *  - Dashboard board: bill status by warehouse and by vendor
 *  - Daily pending-bales report with ageing
 *  - Weekly summary: bought, baled, paid, held, exceptions, missed conversions
 *  - Monthly vendor yield
 * The Reporting agent saves a snapshot of each into generated_reports.
 */

const isDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
const AGE_BUCKETS = [[0, 2, '0–2 days'], [3, 5, '3–5 days'], [6, 10, '6–10 days'], [11, 99999, 'Over 10 days']];

async function openFacts() {
  return billFacts(null, { where: "b.status <> 'PAID'" });
}

/** FR-21: counts and kg per status, by warehouse and by vendor */
export async function statusBoard() {
  const facts = await openFacts();
  const names = await query(`SELECT b.id, w.code AS warehouse_code, v.vendor_code, v.name AS vendor_name FROM purchase_bills b
                               JOIN warehouses w ON w.id = b.warehouse_id JOIN vendors v ON v.id = b.vendor_id WHERE b.status <> 'PAID'`);
  const meta = new Map(names.map((n) => [n.id, n]));
  const group = (keyFn, labelFn) => {
    const m = new Map();
    for (const f of facts) {
      const k = keyFn(f);
      if (!m.has(k)) m.set(k, { key: k, label: labelFn(f), statuses: {}, bills: 0, waitingKg: 0, oldestWaitDays: 0 });
      const g = m.get(k);
      g.bills += 1;
      g.statuses[f.status] = (g.statuses[f.status] || 0) + 1;
      g.waitingKg = round2(g.waitingKg + f.waiting);
      if (f.waiting > 0) g.oldestWaitDays = Math.max(g.oldestWaitDays, f.waitDays);
    }
    return [...m.values()].sort((a, b) => b.waitingKg - a.waitingKg);
  };
  const statuses = [...new Set(facts.map((f) => f.status))];
  return {
    statuses,
    byWarehouse: group((f) => f.warehouse_id, (f) => `${meta.get(f.id)?.warehouse_code}${f.payment_mode === 'MANUAL' ? ' (manual mode)' : ''}`),
    byVendor: group((f) => f.vendor_id, (f) => `${meta.get(f.id)?.vendor_name} (${meta.get(f.id)?.vendor_code})`),
  };
}

/** Daily pending-bales report: every bill with kg still waiting, oldest first, with ageing buckets */
export async function pendingBales() {
  const rules = await getBusinessRules();
  const maxWait = rules.MAX_WAIT_DAYS?.value ?? null;
  const facts = (await openFacts()).filter((f) => f.waiting > 0);
  const meta = new Map((facts.length ? await query(
    `SELECT b.id, w.code AS warehouse_code, v.name AS vendor_name, g.code AS grade_code FROM purchase_bills b
       JOIN warehouses w ON w.id = b.warehouse_id JOIN vendors v ON v.id = b.vendor_id JOIN material_grades g ON g.id = b.grade_id
      WHERE b.id IN (${facts.map(() => '?').join(',')})`, facts.map((f) => f.id)) : []).map((m) => [m.id, m]));
  const rows = facts
    .map((f) => ({
      billId: f.id, billNo: f.bill_no, billDate: f.bill_date, ...meta.get(f.id), status: f.status,
      acceptedKg: f.accepted, baledKg: f.baled, waitingKg: f.waiting, waitDays: f.waitDays, pausedDays: f.pausedDays,
      waitingValue: round2(f.waiting * Number(f.rate_per_kg)), overLimit: maxWait != null && f.waitDays > maxWait,
    }))
    .sort((a, b) => b.waitDays - a.waitDays);
  const ageing = AGE_BUCKETS.map(([lo, hi, label]) => {
    const inB = rows.filter((r) => r.waitDays >= lo && r.waitDays <= hi);
    return { label, bills: inB.length, waitingKg: round2(inB.reduce((s, r) => s + r.waitingKg, 0)), value: round2(inB.reduce((s, r) => s + r.waitingValue, 0)) };
  });
  return { date: new Date().toISOString().slice(0, 10), maxWaitDays: maxWait, rows, ageing,
    totals: { bills: rows.length, waitingKg: round2(rows.reduce((s, r) => s + r.waitingKg, 0)), value: round2(rows.reduce((s, r) => s + r.waitingValue, 0)) } };
}

/** Weekly summary for the 7 days ending on `to` (default today) */
export async function weeklySummary({ to } = {}) {
  if (to && !isDate(to)) throw new ApiError(400, 'to must be YYYY-MM-DD');
  const [{ end, start }] = await query(`SELECT DATE_FORMAT(COALESCE(?, CURDATE()), '%Y-%m-%d') AS end, DATE_FORMAT(DATE_SUB(COALESCE(?, CURDATE()), INTERVAL 6 DAY), '%Y-%m-%d') AS start`, [to || null, to || null]);
  const p = [start, end];
  const [[bought], [baled], [paid], [held], exByType, [missed], byWh] = await Promise.all([
    query('SELECT COUNT(*) AS bills, COALESCE(SUM(accepted_qty),0) AS kg, COALESCE(SUM(total_amount),0) AS value FROM purchase_bills WHERE bill_date BETWEEN ? AND ?', p),
    query('SELECT COUNT(*) AS entries, COALESCE(SUM(baled_qty),0) AS kg FROM conversions WHERE conversion_date BETWEEN ? AND ?', p),
    query(`SELECT COUNT(*) AS payments, COALESCE(SUM(COALESCE(approved_amount, amount)),0) AS amount FROM payments WHERE status IN ('RELEASED','PAID') AND DATE(released_at) BETWEEN ? AND ?`, p),
    query(`SELECT COUNT(*) AS payments, COALESCE(SUM(amount),0) AS amount FROM payments WHERE status = 'ON_HOLD'`),
    query('SELECT type, COUNT(*) AS n, SUM(status IN (\'OPEN\',\'ON_HOLD\')) AS open_n FROM payment_exceptions WHERE DATE(created_at) BETWEEN ? AND ? GROUP BY type', p),
    query(`SELECT COUNT(*) AS n, SUM(status = 'RESOLVED') AS resolved FROM conversion_checks WHERE status IN ('MISSING','RESOLVED') AND check_date BETWEEN ? AND ?`, p),
    query(`SELECT w.code, COALESCE(SUM(c.baled_qty),0) AS baled_kg,
                  (SELECT COALESCE(SUM(accepted_qty),0) FROM purchase_bills b WHERE b.warehouse_id = w.id AND b.bill_date BETWEEN ? AND ?) AS bought_kg
             FROM warehouses w LEFT JOIN conversions c ON c.warehouse_id = w.id AND c.conversion_date BETWEEN ? AND ?
            WHERE w.is_active = 1 GROUP BY w.id, w.code ORDER BY w.code`, [...p, ...p]),
  ]);
  const num = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, typeof v === 'string' && !Number.isNaN(Number(v)) ? round2(v) : v]));
  return {
    from: start, to: end,
    bought: num(bought), baled: num(baled), released: num(paid), onHoldNow: num(held),
    exceptions: exByType.map((e) => ({ type: e.type, raised: Number(e.n), stillOpen: Number(e.open_n) })),
    missedConversions: { days: Number(missed.n), resolved: Number(missed.resolved || 0) },
    byWarehouse: byWh.map(num),
  };
}

/** Monthly vendor yield: baled (allocated) kg ÷ accepted kg of the month's bills */
export async function vendorYield({ month } = {}) {
  if (month && !/^\d{4}-\d{2}$/.test(month)) throw new ApiError(400, 'month must be YYYY-MM');
  const [{ m }] = await query(`SELECT COALESCE(?, DATE_FORMAT(CURDATE(), '%Y-%m')) AS m`, [month || null]);
  const rows = await query(
    `SELECT v.id, v.vendor_code, v.name, COUNT(b.id) AS bills, COALESCE(SUM(b.accepted_qty),0) AS accepted_kg,
            COALESCE(SUM(a.q),0) AS baled_kg, COALESCE(SUM(b.total_amount),0) AS bill_value,
            AVG(NULLIF(b.quality_deduction_pct,0)) AS avg_deduction_pct, SUM(b.inferior_flag) AS inferior_bills
       FROM purchase_bills b JOIN vendors v ON v.id = b.vendor_id
       LEFT JOIN (SELECT bill_id, SUM(qty) AS q FROM allocations GROUP BY bill_id) a ON a.bill_id = b.id
      WHERE DATE_FORMAT(b.bill_date, '%Y-%m') = ?
      GROUP BY v.id, v.vendor_code, v.name ORDER BY v.name`,
    [m],
  );
  return {
    month: m,
    rows: rows.map((r) => ({
      vendorId: r.id, vendorCode: r.vendor_code, vendorName: r.name, bills: Number(r.bills),
      acceptedKg: round2(r.accepted_kg), baledKg: round2(r.baled_kg), billValue: round2(r.bill_value),
      yieldPct: Number(r.accepted_kg) ? round2(Number(r.baled_kg) / Number(r.accepted_kg) * 100) : null,
      avgDeductionPct: r.avg_deduction_pct == null ? null : round2(r.avg_deduction_pct), inferiorBills: Number(r.inferior_bills || 0),
    })),
  };
}

async function save(kind, periodKey, payload) {
  await query(
    `INSERT INTO generated_reports (report_kind, period_key, payload) VALUES (?, ?, ?)
     ON DUPLICATE KEY UPDATE payload = VALUES(payload), generated_at = NOW()`,
    [kind, periodKey, JSON.stringify(payload)],
  );
}

/** Reporting agent: daily pending bales every day; weekly summary and monthly yield too */
export async function runReportingAgent() {
  await assertAgentEnabled(AGENT.REPORTING, 'report generation');
  const runId = await startAgentRun(AGENT.REPORTING);
  try {
    const daily = await pendingBales();
    await save('DAILY_PENDING_BALES', daily.date, daily);
    const weekly = await weeklySummary();
    await save('WEEKLY_SUMMARY', weekly.to, weekly);
    const monthly = await vendorYield();
    await save('MONTHLY_VENDOR_YIELD', monthly.month, monthly);
    const summary = `Saved pending-bales (${daily.totals.bills} bills, ${daily.totals.waitingKg} kg), weekly summary and ${monthly.month} vendor yield`;
    await finishAgentRun(runId, { status: 'SUCCESS', tasksCompleted: 3, summary });
    return { runId, summary };
  } catch (err) {
    await finishAgentRun(runId, { status: 'FAILED', errorMessage: err.message });
    throw err;
  }
}

export async function listGenerated(q = {}) {
  const where = q.kind ? 'WHERE report_kind = ?' : '';
  return query(`SELECT id, report_kind, period_key, generated_at FROM generated_reports ${where} ORDER BY generated_at DESC LIMIT 100`, q.kind ? [String(q.kind)] : []);
}

export async function getGenerated(id) {
  const [row] = await query('SELECT * FROM generated_reports WHERE id = ?', [Number(id) || 0]);
  if (!row) throw new ApiError(404, 'Report not found');
  return { ...row, payload: typeof row.payload === 'string' ? JSON.parse(row.payload) : row.payload };
}
