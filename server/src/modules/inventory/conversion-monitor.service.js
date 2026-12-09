import { query } from '../../config/db.js';
import { ApiError } from '../../utils/http.js';
import { writeAudit } from '../audit/audit.service.js';
import { assertAgentEnabled, createAlert, finishAgentRun, startAgentRun } from '../system/agent-activity.service.js';
import { AGENT, round2 } from '../bale-payments/shared/constants.js';
import { auditActor, getBusinessRules } from '../bale-payments/shared/db-helpers.js';
import { auditBillChanges, refreshBillStatuses } from '../bale-payments/shared/bill-state.js';

/**
 * Conversion Monitor agent (BR-10, FR-4/5/6, FRD "If the worker forgets to mark convert").
 *  1. Notice  – at the daily cutoff, check each warehouse for conversion entries for the day.
 *               None on a working day → MISSING; far less than the 7-day average → LOW.
 *  2. Alert   – the warehouse supervisor first; after the escalation time, the plant manager.
 *  3. Protect – affected bills show "Conversion pending" and the waiting clock pauses that day.
 *  4. Resolve – once the conversion is posted, bills go back to Pending / Partly baled.
 *  5. Record  – every check stays in conversion_checks for the weekly report.
 * The agent never posts a conversion itself.
 */

const isDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
const OPEN_BILL_STATUSES = ['RECEIVED', 'PENDING', 'PARTLY_BALED', 'CONVERSION_PENDING', 'EXCEPTION'];
const inList = (a) => a.map((v) => `'${v}'`).join(',');

async function today() {
  const [{ d }] = await query('SELECT DATE_FORMAT(CURDATE(), \'%Y-%m-%d\') AS d');
  return d;
}

async function warehouseBillIds(warehouseId) {
  const rows = await query(`SELECT id FROM purchase_bills WHERE warehouse_id = ? AND status NOT IN ('PAID')`, [warehouseId]);
  return rows.map((r) => r.id);
}

async function refreshWarehouse(warehouseId, rules, actor) {
  const ids = await warehouseBillIds(warehouseId);
  if (!ids.length) return [];
  const changes = await refreshBillStatuses(null, ids, { maxWait: rules.MAX_WAIT_DAYS?.value ?? null });
  await auditBillChanges(changes, actor);
  return changes;
}

/** Marks MISSING checks as RESOLVED when the conversion has since been posted. Returns resolved rows. */
async function resolvePosted(actor, rules, { warehouseId = null, date = null } = {}) {
  const where = ["cc.status = 'MISSING'"];
  const params = [];
  if (warehouseId) { where.push('cc.warehouse_id = ?'); params.push(warehouseId); }
  if (date) { where.push('cc.check_date = ?'); params.push(date); }
  const rows = await query(
    `SELECT cc.id, cc.warehouse_id, DATE_FORMAT(cc.check_date, '%Y-%m-%d') AS check_date, w.code,
            (SELECT COALESCE(SUM(c.baled_qty), 0) FROM conversions c WHERE c.warehouse_id = cc.warehouse_id AND c.conversion_date = cc.check_date) AS baled
       FROM conversion_checks cc JOIN warehouses w ON w.id = cc.warehouse_id
      WHERE ${where.join(' AND ')}`,
    params,
  );
  const resolved = rows.filter((r) => Number(r.baled) > 0);
  for (const r of resolved) {
    await query(`UPDATE conversion_checks SET status = 'RESOLVED', resolved_at = NOW(), baled_qty = ?, note = CONCAT(COALESCE(note, ''), ' | conversion posted later') WHERE id = ?`, [r.baled, r.id]);
    await writeAudit({ ...auditActor(actor), action: 'CONVERSION_CHECK_RESOLVED', entityType: 'conversion_check', entityId: r.id, newValue: JSON.stringify({ warehouse: r.code, date: r.check_date, baled: Number(r.baled) }) });
  }
  for (const wid of new Set(resolved.map((r) => r.warehouse_id))) await refreshWarehouse(wid, rules, actor);
  return resolved;
}

/** Called after a conversion is recorded or imported, so bills leave "Conversion pending" straight away. */
export async function onConversionPosted(warehouseId, date, actor) {
  try {
    const rules = await getBusinessRules();
    await resolvePosted(actor, rules, { warehouseId, date: String(date).slice(0, 10) });
  } catch (err) {
    console.error('[conversion-monitor] resolve after posting failed:', err.message);
  }
}

/**
 * Runs the cutoff check for one day (default: today). Safe to re-run: one row per warehouse per day.
 */
export async function runConversionCheck({ date = null, actor }) {
  await assertAgentEnabled(AGENT.CONVERSION_MONITOR, 'the conversion check');
  const day = date || await today();
  if (!isDate(day)) throw new ApiError(400, 'date must be YYYY-MM-DD');
  if (day > await today()) throw new ApiError(400, 'Cannot check a future date');

  const rules = await getBusinessRules();
  const offDay = rules.WEEKLY_OFF_DAY?.value ?? null;
  const lowPct = rules.LOW_CONVERSION_PCT?.value ?? null;
  const agentRunId = await startAgentRun(AGENT.CONVERSION_MONITOR);
  const result = { date: day, checked: 0, missing: [], low: [], ok: [], skipped: [], resolved: [], notes: [] };
  if (lowPct == null) result.notes.push('LOW_CONVERSION_PCT not confirmed – low-conversion check skipped');

  try {
    result.resolved = (await resolvePosted(actor, rules)).map((r) => ({ warehouse: r.code, date: r.check_date }));
    const [{ dow }] = await query('SELECT DAYOFWEEK(?) - 1 AS dow', [day]);
    const warehouses = await query('SELECT id, code, name, supervisor_name, plant_manager_name FROM warehouses WHERE is_active = 1 ORDER BY code');

    for (const w of warehouses) {
      result.checked += 1;
      const [existing] = await query('SELECT id, status FROM conversion_checks WHERE warehouse_id = ? AND check_date = ?', [w.id, day]);
      if (existing && ['MISSING', 'RESOLVED'].includes(existing.status)) { result.skipped.push({ warehouse: w.code, reason: `already ${existing.status.toLowerCase()}` }); continue; }

      if (offDay != null && Number(dow) === Number(offDay)) {
        await query(
          `INSERT INTO conversion_checks (warehouse_id, check_date, status, note) VALUES (?, ?, 'NOT_WORKING_DAY', 'Weekly off day')
           ON DUPLICATE KEY UPDATE status = 'NOT_WORKING_DAY', checked_at = NOW()`, [w.id, day]);
        result.skipped.push({ warehouse: w.code, reason: 'weekly off day' });
        continue;
      }

      const [[{ baled }], [{ avg }], [{ openBills }]] = await Promise.all([
        query('SELECT COALESCE(SUM(baled_qty), 0) AS baled FROM conversions WHERE warehouse_id = ? AND conversion_date = ?', [w.id, day]),
        query(`SELECT AVG(d.q) AS avg FROM (SELECT conversion_date, SUM(baled_qty) AS q FROM conversions
                WHERE warehouse_id = ? AND conversion_date BETWEEN DATE_SUB(?, INTERVAL 7 DAY) AND DATE_SUB(?, INTERVAL 1 DAY)
                GROUP BY conversion_date) d`, [w.id, day, day]),
        query(`SELECT COUNT(*) AS openBills FROM purchase_bills WHERE warehouse_id = ? AND bill_date <= ? AND status IN (${inList(OPEN_BILL_STATUSES)})`, [w.id, day]),
      ]);
      const baledKg = round2(baled);
      const avgKg = avg == null ? null : round2(avg);
      let status = 'OK';
      let note = null;
      if (baledKg <= 0) {
        status = Number(openBills) > 0 ? 'MISSING' : 'OK';
        note = Number(openBills) > 0 ? `No conversion posted by the cutoff; ${openBills} open bill(s) affected` : 'No conversion, but no open bills are waiting';
      } else if (lowPct != null && avgKg && baledKg < avgKg * lowPct / 100) {
        status = 'LOW';
        note = `${baledKg} kg baled, below ${lowPct}% of the 7-day average (${avgKg} kg)`;
      }

      await query(
        `INSERT INTO conversion_checks (warehouse_id, check_date, status, baled_qty, expected_qty, open_bills, note, alerted_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, IF(? IN ('MISSING','LOW'), NOW(), NULL))
         ON DUPLICATE KEY UPDATE status = VALUES(status), baled_qty = VALUES(baled_qty), expected_qty = VALUES(expected_qty),
           open_bills = VALUES(open_bills), note = VALUES(note), checked_at = NOW(),
           alerted_at = COALESCE(alerted_at, VALUES(alerted_at))`,
        [w.id, day, status, baledKg, avgKg, openBills, note, status],
      );
      const [check] = await query('SELECT id FROM conversion_checks WHERE warehouse_id = ? AND check_date = ?', [w.id, day]);

      if (status === 'MISSING') {
        await query(`INSERT IGNORE INTO wait_pause_days (warehouse_id, pause_date, reason, source_id) VALUES (?, ?, 'CONVERSION_MISSING', ?)`, [w.id, day, check.id]);
        await createAlert({
          agentRunId, level: 'WARNING', alertType: 'CONVERSION_MISSING', targetRole: 'SUPERVISOR', sentTo: w.supervisor_name, warehouseId: w.id,
          message: `${w.code}: no conversion posted for ${day}. ${openBills} bill(s) now show "Conversion pending" and their waiting clock is paused. Please post the conversion in Zoho.`,
        });
        await writeAudit({ ...auditActor(actor), action: 'CONVERSION_MISSING', entityType: 'conversion_check', entityId: check.id, newValue: JSON.stringify({ warehouse: w.code, date: day, openBills: Number(openBills) }) });
        await refreshWarehouse(w.id, rules, actor);
        result.missing.push({ warehouse: w.code, openBills: Number(openBills) });
      } else if (status === 'LOW') {
        await createAlert({ agentRunId, level: 'WARNING', alertType: 'CONVERSION_LOW', targetRole: 'SUPERVISOR', sentTo: w.supervisor_name, warehouseId: w.id, message: `${w.code} ${day}: ${note}. Check that the full conversion was posted.` });
        result.low.push({ warehouse: w.code, baledKg, avgKg });
      } else {
        result.ok.push({ warehouse: w.code, baledKg });
      }
    }

    const summary = `Conversion check ${day}: ${result.missing.length} missing, ${result.low.length} low, ${result.ok.length} OK, ${result.resolved.length} resolved`;
    await finishAgentRun(agentRunId, { status: result.missing.length || result.low.length ? 'WARNING' : 'SUCCESS', tasksCompleted: result.checked, summary });
    return { ...result, summary };
  } catch (err) {
    await finishAgentRun(agentRunId, { status: 'FAILED', errorMessage: err.message });
    throw err;
  }
}

/** Escalates MISSING checks still unresolved after ESCALATION_HRS to the plant manager. */
export async function runEscalations({ actor }) {
  const rules = await getBusinessRules();
  const hrs = rules.ESCALATION_HRS?.value ?? null;
  if (hrs == null) return { escalated: [], note: 'ESCALATION_HRS not confirmed – escalation skipped' };
  await resolvePosted(actor, rules);
  const due = await query(
    `SELECT cc.id, DATE_FORMAT(cc.check_date, '%Y-%m-%d') AS check_date, cc.open_bills, w.id AS warehouse_id, w.code, w.plant_manager_name, w.supervisor_name
       FROM conversion_checks cc JOIN warehouses w ON w.id = cc.warehouse_id
      WHERE cc.status = 'MISSING' AND cc.escalated_at IS NULL AND cc.alerted_at <= DATE_SUB(NOW(), INTERVAL ? HOUR)`,
    [hrs],
  );
  for (const r of due) {
    await query('UPDATE conversion_checks SET escalated_at = NOW() WHERE id = ?', [r.id]);
    await createAlert({
      level: 'CRITICAL', alertType: 'CONVERSION_ESCALATED', targetRole: 'PLANT_MANAGER', sentTo: r.plant_manager_name, warehouseId: r.warehouse_id,
      message: `ESCALATION ${r.code}: conversion for ${r.check_date} is still missing ${hrs} h after the supervisor${r.supervisor_name ? ` (${r.supervisor_name})` : ''} was alerted. ${r.open_bills} bill(s) are on "Conversion pending".`,
    });
    await writeAudit({ ...auditActor(actor), action: 'CONVERSION_ESCALATED', entityType: 'conversion_check', entityId: r.id, newValue: JSON.stringify({ warehouse: r.code, date: r.check_date, afterHours: hrs }) });
  }
  return { escalated: due.map((r) => ({ warehouse: r.code, date: r.check_date })) };
}

/** Grid for the Conversion Monitor screen: one row per warehouse, one cell per day. */
export async function listChecks({ from, to, warehouseId }) {
  const end = isDate(to) ? to : await today();
  const [{ start }] = isDate(from) ? [{ start: from }] : await query("SELECT DATE_FORMAT(DATE_SUB(?, INTERVAL 13 DAY), '%Y-%m-%d') AS start", [end]);
  if (start > end) throw new ApiError(400, 'From date must be on or before To date');
  const params = [start, end];
  let whereWh = '';
  if (warehouseId) { whereWh = 'AND cc.warehouse_id = ?'; params.push(Number(warehouseId)); }
  const [checks, posted, warehouses, rules] = await Promise.all([
    query(
      `SELECT cc.id, cc.warehouse_id, DATE_FORMAT(cc.check_date, '%Y-%m-%d') AS check_date, cc.status, cc.baled_qty, cc.expected_qty, cc.open_bills,
              cc.alerted_at, cc.escalated_at, cc.resolved_at, cc.note, cc.checked_at
         FROM conversion_checks cc WHERE cc.check_date BETWEEN ? AND ? ${whereWh} ORDER BY cc.check_date`,
      params,
    ),
    query(
      `SELECT warehouse_id, DATE_FORMAT(conversion_date, '%Y-%m-%d') AS d, COUNT(*) AS entries, SUM(baled_qty) AS baled
         FROM conversions WHERE conversion_date BETWEEN ? AND ? GROUP BY warehouse_id, conversion_date`,
      [start, end],
    ),
    query('SELECT id, code, name, supervisor_name, plant_manager_name, payment_mode FROM warehouses WHERE is_active = 1 ORDER BY code'),
    getBusinessRules(),
  ]);
  return {
    from: start, to: end, checks, posted,
    warehouses: warehouseId ? warehouses.filter((w) => w.id === Number(warehouseId)) : warehouses,
    rules: ['CONVERSION_CUTOFF_HOUR', 'ESCALATION_HRS', 'LOW_CONVERSION_PCT', 'WEEKLY_OFF_DAY'].map((k) => ({ key: k, label: rules[k]?.label || k, value: rules[k]?.value ?? null, unit: rules[k]?.unit })),
  };
}
