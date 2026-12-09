import { query } from '../../config/db.js';
import { writeAudit } from '../audit/audit.service.js';
import { createAlert } from '../system/agent-activity.service.js';
import { auditActor, getBusinessRules } from '../bale-payments/shared/db-helpers.js';
import { auditBillChanges, refreshBillStatuses } from '../bale-payments/shared/bill-state.js';

/**
 * Machine downtime rules (BR-7, BR-8, FR-16/17, AC-4, AC-7).
 *  - Any downtime pauses the waiting clock for every day it covers (wait_pause_days).
 *  - Downtime under DOWNTIME_GRACE_HRS changes nothing else.
 *  - Downtime at or above it moves THAT warehouse to MANUAL mode: Payment Prep then prepares
 *    purchase-based payments that a person approves by hand.
 *  - When no long downtime is active any more, the warehouse goes back to BALE mode ("restart")
 *    and Payment Prep compares paid with baled and proposes netting (BR-9).
 */

const fmt = (d) => d.toISOString().slice(0, 10);

/** Writes one pause row per calendar day covered by each downtime (last 120 days). Idempotent. */
export async function syncDowntimePauses() {
  const rows = await query(
    `SELECT id, warehouse_id, DATE_FORMAT(start_at, '%Y-%m-%d') AS s, DATE_FORMAT(COALESCE(end_at, NOW()), '%Y-%m-%d') AS e
       FROM machine_downtimes WHERE COALESCE(end_at, NOW()) >= DATE_SUB(CURDATE(), INTERVAL 120 DAY)`,
  );
  let inserted = 0;
  for (const r of rows) {
    const d = new Date(`${r.s}T00:00:00Z`);
    const end = new Date(`${r.e}T00:00:00Z`);
    for (let i = 0; d <= end && i < 400; i += 1) {
      const res = await query(`INSERT IGNORE INTO wait_pause_days (warehouse_id, pause_date, reason, source_id) VALUES (?, ?, 'DOWNTIME', ?)`, [r.warehouse_id, fmt(d), r.id]);
      inserted += res.affectedRows || 0;
      d.setUTCDate(d.getUTCDate() + 1);
    }
  }
  return { downtimes: rows.length, pauseDaysAdded: inserted };
}

/**
 * Moves warehouses between BALE and MANUAL mode from the active downtimes.
 * Returns { toManual: [...], restarted: [...], skipped }.
 */
export async function evaluateWarehouseModes(actor) {
  const rules = await getBusinessRules();
  const threshold = rules.DOWNTIME_GRACE_HRS?.value ?? null;
  if (threshold == null) return { toManual: [], restarted: [], skipped: 'DOWNTIME_GRACE_HRS not confirmed – manual mode (BR-8) not evaluated' };

  const warehouses = await query(
    `SELECT w.id, w.code, w.payment_mode, w.plant_manager_name,
            (SELECT d.id FROM machine_downtimes d WHERE d.warehouse_id = w.id AND d.status = 'ACTIVE'
               AND TIMESTAMPDIFF(MINUTE, d.start_at, NOW()) >= ? * 60 ORDER BY d.start_at LIMIT 1) AS long_dt_id
       FROM warehouses w WHERE w.is_active = 1`,
    [threshold],
  );
  const toManual = [];
  const restarted = [];
  for (const w of warehouses) {
    if (w.long_dt_id && w.payment_mode !== 'MANUAL') {
      const [dt] = await query(`SELECT downtime_no, reason, TIMESTAMPDIFF(HOUR, start_at, NOW()) AS hrs FROM machine_downtimes WHERE id = ?`, [w.long_dt_id]);
      const reason = `Downtime ${dt.downtime_no} (${dt.reason}) has lasted ${dt.hrs} h, at or above the ${threshold} h threshold`;
      await query(`UPDATE warehouses SET payment_mode = 'MANUAL', manual_since = NOW(), manual_reason = ? WHERE id = ?`, [reason.slice(0, 255), w.id]);
      await createAlert({
        level: 'CRITICAL', alertType: 'MANUAL_MODE', targetRole: 'PLANT_MANAGER', sentTo: w.plant_manager_name, warehouseId: w.id,
        message: `${w.code} moved to MANUAL mode: ${reason}. Bills here are now prepared purchase-based and must be approved by hand (BR-8).`,
      });
      await writeAudit({ ...auditActor(actor), action: 'WAREHOUSE_MANUAL_MODE', entityType: 'warehouse', entityId: w.id, previousValue: 'BALE', newValue: JSON.stringify({ mode: 'MANUAL', reason }) });
      toManual.push({ warehouseId: w.id, code: w.code, reason });
    } else if (!w.long_dt_id && w.payment_mode === 'MANUAL') {
      await query(`UPDATE warehouses SET payment_mode = 'BALE', manual_since = NULL, manual_reason = NULL WHERE id = ?`, [w.id]);
      await createAlert({
        level: 'INFO', alertType: 'RESTART', targetRole: 'APPROVER', warehouseId: w.id,
        message: `${w.code} is back to bale-based payment. Paid will be compared with baled; any overpayment is proposed as netting against the vendor's next bills (BR-9).`,
      });
      await writeAudit({ ...auditActor(actor), action: 'WAREHOUSE_BALE_MODE', entityType: 'warehouse', entityId: w.id, previousValue: 'MANUAL', newValue: JSON.stringify({ mode: 'BALE' }) });
      restarted.push({ warehouseId: w.id, code: w.code });
    }
  }
  const touched = [...toManual, ...restarted].map((w) => w.warehouseId);
  if (touched.length) {
    const ids = (await query(`SELECT id FROM purchase_bills WHERE warehouse_id IN (${touched.map(() => '?').join(',')}) AND status <> 'PAID'`, touched)).map((r) => r.id);
    const changes = await refreshBillStatuses(null, ids, { maxWait: rules.MAX_WAIT_DAYS?.value ?? null });
    await auditBillChanges(changes, actor);
  }
  return { toManual, restarted, threshold };
}

/** Called after a downtime is declared, edited or resolved (never breaks the caller). */
export async function onDowntimeChanged(actor) {
  try {
    await syncDowntimePauses();
    await evaluateWarehouseModes(actor);
  } catch (err) {
    console.error('[downtime-modes] update failed:', err.message);
  }
}
