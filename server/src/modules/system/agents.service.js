import { db, query } from '../../config/db.js';
import { ApiError } from '../../utils/http.js';
import { writeAudit } from '../audit/audit.service.js';
import { AGENT, PAYMENT_STATUS } from '../bale-payments/shared/constants.js';
import { getBusinessRules, paged, parsePaging, auditActor } from '../bale-payments/shared/db-helpers.js';
import { startAgentRun, finishAgentRun, createAlert } from './agent-activity.service.js';

/**
 * System › Agents (owner: Jeeva).
 * Monitors the six automation agents, their run history and the alerts they raise.
 * Decisions:
 *  - The MD may record a review on a finished run (the one write MD is allowed).
 *  - A run can be re-reviewed: the newest note replaces the old one and the audit log keeps the
 *    previous reviewer/note, so nothing is lost. RUNNING runs cannot be reviewed.
 *  - Alert generation never duplicates an UNACKNOWLEDGED alert with the same message; messages are
 *    built from stable facts (refs, dates) so a repeat pass recognises them.
 */

export const RUN_STATUSES = ['RUNNING', 'SUCCESS', 'WARNING', 'FAILED'];
export const ALERT_LEVELS = ['INFO', 'WARNING', 'CRITICAL'];
const ALERT_LOCK_NAME = 'claritas_alert_generate';

const toId = (v, label = 'id') => {
  const n = Number(v);
  if (!Number.isInteger(n) || n <= 0) throw new ApiError(400, `Invalid ${label}`);
  return n;
};
const isDate = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
const yesNo = (v) => (v === 'yes' || v === 'true' || v === '1' ? true : v === 'no' || v === 'false' || v === '0' ? false : null);

// ---------------------------------------------------------------- agents

export async function listAgents() {
  return query(
    `SELECT a.id, a.code, a.name, a.description, a.is_enabled,
            s.runs_count, s.success_count, s.warning_count, s.failed_count, s.running_count, s.unreviewed_count,
            lr.id AS last_run_id, lr.started_at AS last_run_at, lr.finished_at AS last_finished_at, lr.status AS last_run_status,
            (SELECT COUNT(*) FROM alerts al JOIN agent_runs ar ON ar.id = al.agent_run_id
              WHERE ar.agent_id = a.id AND al.acknowledged_at IS NULL) AS open_alerts
       FROM agents a
       LEFT JOIN (
         SELECT agent_id,
                COUNT(*) AS runs_count,
                SUM(status = 'SUCCESS') AS success_count,
                SUM(status = 'WARNING') AS warning_count,
                SUM(status = 'FAILED') AS failed_count,
                SUM(status = 'RUNNING') AS running_count,
                SUM(status <> 'RUNNING' AND reviewed_at IS NULL) AS unreviewed_count
           FROM agent_runs GROUP BY agent_id
       ) s ON s.agent_id = a.id
       LEFT JOIN agent_runs lr ON lr.id = (SELECT MAX(r.id) FROM agent_runs r WHERE r.agent_id = a.id)
      ORDER BY a.id`,
  ).then((rows) => rows.map((r) => ({
    ...r,
    is_enabled: !!r.is_enabled,
    runs_count: Number(r.runs_count) || 0,
    success_count: Number(r.success_count) || 0,
    warning_count: Number(r.warning_count) || 0,
    failed_count: Number(r.failed_count) || 0,
    running_count: Number(r.running_count) || 0,
    unreviewed_count: Number(r.unreviewed_count) || 0,
    open_alerts: Number(r.open_alerts) || 0,
  })));
}

export async function setAgentEnabled(idParam, isEnabled, user) {
  const id = toId(idParam, 'agent id');
  if (typeof isEnabled !== 'boolean') throw new ApiError(400, 'is_enabled must be true or false');
  const [agent] = await query('SELECT id, code, name, is_enabled FROM agents WHERE id = ?', [id]);
  if (!agent) throw new ApiError(404, 'Agent not found');
  if (!!agent.is_enabled !== isEnabled) {
    await query('UPDATE agents SET is_enabled = ? WHERE id = ?', [isEnabled ? 1 : 0, id]);
    await writeAudit({
      ...auditActor(user),
      action: isEnabled ? 'AGENT_ENABLED' : 'AGENT_DISABLED',
      entityType: 'agent',
      entityId: id,
      previousValue: JSON.stringify({ code: agent.code, is_enabled: !!agent.is_enabled }),
      newValue: JSON.stringify({ code: agent.code, is_enabled: isEnabled }),
    });
  }
  return { ...agent, is_enabled: isEnabled };
}

// ---------------------------------------------------------------- runs

const RUN_SELECT = `
  SELECT r.id, r.agent_id, a.code AS agent_code, a.name AS agent_name,
         r.started_at, r.finished_at, r.status, r.tasks_completed, r.alerts_generated,
         r.summary, r.error_message, r.reviewed_by, u.name AS reviewer_name, r.reviewed_at, r.review_note,
         TIMESTAMPDIFF(SECOND, r.started_at, COALESCE(r.finished_at, NOW())) AS duration_sec
    FROM agent_runs r
    JOIN agents a ON a.id = r.agent_id
    LEFT JOIN users u ON u.id = r.reviewed_by`;

export async function listRuns(q = {}) {
  const paging = parsePaging(q);
  const where = [];
  const params = [];
  if (q.agent) {
    if (/^\d+$/.test(String(q.agent))) { where.push('r.agent_id = ?'); params.push(Number(q.agent)); }
    else { where.push('a.code = ?'); params.push(String(q.agent)); }
  }
  if (q.status) {
    if (!RUN_STATUSES.includes(q.status)) throw new ApiError(400, 'Invalid status filter');
    where.push('r.status = ?'); params.push(q.status);
  }
  if (q.from) {
    if (!isDate(q.from)) throw new ApiError(400, 'from must be YYYY-MM-DD');
    where.push('r.started_at >= ?'); params.push(`${q.from} 00:00:00`);
  }
  if (q.to) {
    if (!isDate(q.to)) throw new ApiError(400, 'to must be YYYY-MM-DD');
    where.push('r.started_at < DATE_ADD(?, INTERVAL 1 DAY)'); params.push(q.to);
  }
  const reviewed = yesNo(q.reviewed);
  if (reviewed === true) where.push('r.reviewed_at IS NOT NULL');
  if (reviewed === false) where.push("r.reviewed_at IS NULL AND r.status <> 'RUNNING'");
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';

  const [{ total }] = await query(
    `SELECT COUNT(*) AS total FROM agent_runs r JOIN agents a ON a.id = r.agent_id ${whereSql}`, params,
  );
  const rows = await query(
    `${RUN_SELECT} ${whereSql} ORDER BY r.started_at DESC, r.id DESC LIMIT ${paging.pageSize} OFFSET ${paging.offset}`, params,
  );
  return paged(rows, total, paging);
}

export async function getRun(idParam) {
  const id = toId(idParam, 'run id');
  const [run] = await query(`${RUN_SELECT} WHERE r.id = ?`, [id]);
  if (!run) throw new ApiError(404, 'Agent run not found');
  const alerts = await query(
    `SELECT al.id, al.level, al.message, al.created_at, al.acknowledged_at, w.code AS warehouse_code, u.name AS acknowledged_by_name
       FROM alerts al
       LEFT JOIN warehouses w ON w.id = al.warehouse_id
       LEFT JOIN users u ON u.id = al.acknowledged_by
      WHERE al.agent_run_id = ? ORDER BY al.id`,
    [id],
  );
  return { ...run, alerts };
}

export async function reviewRun(idParam, note, user) {
  const id = toId(idParam, 'run id');
  const text = typeof note === 'string' ? note.trim() : '';
  if (!text) throw new ApiError(400, 'A review note is required');
  if (text.length > 255) throw new ApiError(400, 'Review note must be 255 characters or fewer');

  const [run] = await query(
    `SELECT r.id, r.status, r.reviewed_by, r.reviewed_at, r.review_note, a.code AS agent_code, u.name AS reviewer_name
       FROM agent_runs r JOIN agents a ON a.id = r.agent_id LEFT JOIN users u ON u.id = r.reviewed_by
      WHERE r.id = ?`,
    [id],
  );
  if (!run) throw new ApiError(404, 'Agent run not found');
  if (run.status === 'RUNNING') throw new ApiError(409, 'This run is still in progress – review it once it has finished');

  const res = await query(
    `UPDATE agent_runs SET reviewed_by = ?, reviewed_at = NOW(), review_note = ? WHERE id = ? AND status <> 'RUNNING'`,
    [user.id, text, id],
  );
  if (!res.affectedRows) throw new ApiError(409, 'This run can no longer be reviewed');

  await writeAudit({
    ...auditActor(user),
    action: 'AGENT_RUN_REVIEWED',
    entityType: 'agent_run',
    entityId: id,
    previousValue: run.reviewed_at
      ? JSON.stringify({ reviewed_by: run.reviewer_name, reviewed_at: run.reviewed_at, review_note: run.review_note })
      : null,
    newValue: JSON.stringify({ agent: run.agent_code, status: run.status, review_note: text }),
  });
  return getRun(id);
}

// ---------------------------------------------------------------- alerts

export async function listAlerts(q = {}) {
  const paging = parsePaging(q);
  const where = [];
  const params = [];
  if (q.level) {
    if (!ALERT_LEVELS.includes(q.level)) throw new ApiError(400, 'Invalid level filter');
    where.push('al.level = ?'); params.push(q.level);
  }
  const ack = yesNo(q.acknowledged);
  if (ack === true) where.push('al.acknowledged_at IS NOT NULL');
  if (ack === false) where.push('al.acknowledged_at IS NULL');
  if (q.warehouse) { where.push('al.warehouse_id = ?'); params.push(toId(q.warehouse, 'warehouse')); }
  if (q.agent) {
    if (/^\d+$/.test(String(q.agent))) { where.push('ar.agent_id = ?'); params.push(Number(q.agent)); }
    else { where.push('a.code = ?'); params.push(String(q.agent)); }
  }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const from = `FROM alerts al
    LEFT JOIN agent_runs ar ON ar.id = al.agent_run_id
    LEFT JOIN agents a ON a.id = ar.agent_id
    LEFT JOIN warehouses w ON w.id = al.warehouse_id
    LEFT JOIN users u ON u.id = al.acknowledged_by`;

  const [{ total }] = await query(`SELECT COUNT(*) AS total ${from} ${whereSql}`, params);
  const rows = await query(
    `SELECT al.id, al.agent_run_id, a.code AS agent_code, a.name AS agent_name, al.level, al.message,
            al.warehouse_id, w.code AS warehouse_code, w.name AS warehouse_name,
            al.acknowledged_by, u.name AS acknowledged_by_name, al.acknowledged_at, al.created_at
       ${from} ${whereSql}
      ORDER BY (al.acknowledged_at IS NULL) DESC, FIELD(al.level, 'CRITICAL', 'WARNING', 'INFO'), al.created_at DESC, al.id DESC
      LIMIT ${paging.pageSize} OFFSET ${paging.offset}`,
    params,
  );
  return paged(rows, total, paging);
}

export async function alertFilters() {
  const warehouses = await query('SELECT id, code, name FROM warehouses ORDER BY code');
  return { levels: ALERT_LEVELS, warehouses };
}

export async function acknowledgeAlert(idParam, user) {
  const id = toId(idParam, 'alert id');
  const [alert] = await query('SELECT id, level, message, acknowledged_at FROM alerts WHERE id = ?', [id]);
  if (!alert) throw new ApiError(404, 'Alert not found');
  if (alert.acknowledged_at) throw new ApiError(409, 'This alert has already been acknowledged');
  const res = await query(
    'UPDATE alerts SET acknowledged_by = ?, acknowledged_at = NOW() WHERE id = ? AND acknowledged_at IS NULL',
    [user.id, id],
  );
  if (!res.affectedRows) throw new ApiError(409, 'This alert has already been acknowledged');
  await writeAudit({
    ...auditActor(user),
    action: 'ALERT_ACKNOWLEDGED',
    entityType: 'alert',
    entityId: id,
    previousValue: JSON.stringify({ acknowledged: false }),
    newValue: JSON.stringify({ acknowledged: true, level: alert.level, message: alert.message }),
  });
  const [row] = await query(
    'SELECT al.id, al.acknowledged_at, u.name AS acknowledged_by_name FROM alerts al LEFT JOIN users u ON u.id = al.acknowledged_by WHERE al.id = ?',
    [id],
  );
  return row;
}

/**
 * "Alert & Summary" pass. Reads real data and raises one alert per finding, skipping findings that
 * already have an unacknowledged alert with the same message. Runs are mutually exclusive (named lock).
 */
export async function generateAlerts(user) {
  const conn = await db.getConnection();
  let locked = false;
  try {
    const [[lock]] = await conn.query('SELECT GET_LOCK(?, 0) AS got', [ALERT_LOCK_NAME]);
    locked = lock?.got === 1;
    if (!locked) throw new ApiError(409, 'An alert pass is already running – try again in a moment');

    const runId = await startAgentRun(AGENT.ALERT);
    if (!runId) throw new ApiError(409, 'The Alert & Summary agent is disabled – enable it to generate alerts');

    const stats = { created: 0, duplicates: 0, checks: 0, skipped: [] };
    const raise = async (level, message, warehouseId = null) => {
      const msg = String(message).slice(0, 500);
      const [dup] = await query('SELECT id FROM alerts WHERE acknowledged_at IS NULL AND message = ? LIMIT 1', [msg]);
      if (dup) { stats.duplicates += 1; return; }
      const id = await createAlert({ agentRunId: runId, level, warehouseId, message: msg });
      if (id) stats.created += 1;
    };

    try {
      // 1. FAILED agent runs in the last 24 hours
      const failed = await query(
        `SELECT r.id, r.started_at, r.error_message, a.name
           FROM agent_runs r JOIN agents a ON a.id = r.agent_id
          WHERE r.status = 'FAILED' AND r.id <> ? AND r.started_at >= NOW() - INTERVAL 24 HOUR
          ORDER BY r.id`,
        [runId],
      );
      for (const r of failed) {
        const err = r.error_message ? `: ${String(r.error_message).slice(0, 200)}` : '';
        await raise('CRITICAL', `${r.name} run #${r.id} failed (started ${r.started_at})${err}`);
      }
      stats.checks += 1;

      // 2. OPEN HIGH-severity payment exceptions
      const exceptions = await query(
        `SELECT e.id, e.exception_no, e.type, e.warehouse_id, e.amount, b.bill_no
           FROM payment_exceptions e LEFT JOIN purchase_bills b ON b.id = e.bill_id
          WHERE e.status = 'OPEN' AND e.severity = 'HIGH'
          ORDER BY e.id`,
      );
      for (const e of exceptions) {
        const on = e.bill_no ? ` on bill ${e.bill_no}` : '';
        await raise('CRITICAL', `High-severity exception ${e.exception_no} (${e.type.replace(/_/g, ' ').toLowerCase()})${on} is still open and blocks payment`, e.warehouse_id);
      }
      stats.checks += 1;

      // 3. Payments ON_HOLD longer than MAX_WAIT_DAYS (business rule; skipped when not configured)
      const rules = await getBusinessRules();
      const maxWait = rules.MAX_WAIT_DAYS;
      if (!maxWait?.configured) {
        stats.skipped.push('payments on hold (MAX_WAIT_DAYS not configured)');
      } else {
        const held = await query(
          `SELECT p.id, p.payment_ref, b.bill_no, b.warehouse_id,
                  COALESCE((SELECT MAX(ap.decided_at) FROM approvals ap WHERE ap.payment_id = p.id AND ap.decision = 'HOLD'), p.updated_at) AS held_since
             FROM payments p JOIN purchase_bills b ON b.id = p.bill_id
            WHERE p.status = ?
           HAVING held_since < NOW() - INTERVAL ? DAY
            ORDER BY p.id`,
          [PAYMENT_STATUS.ON_HOLD, maxWait.value],
        );
        for (const p of held) {
          await raise('WARNING', `Payment ${p.payment_ref} for bill ${p.bill_no} has been on hold since ${String(p.held_since).slice(0, 10)} – longer than MAX_WAIT_DAYS (${maxWait.value} days)`, p.warehouse_id);
        }
        stats.checks += 1;
      }

      // 4. ACTIVE machine downtimes
      const downtimes = await query(
        `SELECT d.id, d.downtime_no, d.warehouse_id, d.start_at, d.reason, m.name AS machine_name, w.code AS warehouse_code
           FROM machine_downtimes d
           JOIN machines m ON m.id = d.machine_id
           JOIN warehouses w ON w.id = d.warehouse_id
          WHERE d.status = 'ACTIVE' ORDER BY d.id`,
      );
      for (const d of downtimes) {
        await raise('WARNING', `Machine ${d.machine_name} at ${d.warehouse_code} is down since ${d.start_at} (${d.downtime_no}): ${d.reason}`, d.warehouse_id);
      }
      stats.checks += 1;

      const parts = [
        `${stats.created} new alert${stats.created === 1 ? '' : 's'}`,
        `${stats.duplicates} already open (not duplicated)`,
        `failed runs 24h: ${failed.length}`,
        `open high exceptions: ${exceptions.length}`,
        `active downtimes: ${downtimes.length}`,
      ];
      if (stats.skipped.length) parts.push(`skipped: ${stats.skipped.join('; ')}`);
      const summary = parts.join(' · ');
      await finishAgentRun(runId, { status: stats.skipped.length ? 'WARNING' : 'SUCCESS', tasksCompleted: stats.checks, summary });
      await writeAudit({
        ...auditActor(user),
        action: 'ALERTS_GENERATED',
        entityType: 'agent_run',
        entityId: runId,
        newValue: JSON.stringify({ created: stats.created, duplicates: stats.duplicates, skipped: stats.skipped }),
      });
      return { runId, created: stats.created, duplicates: stats.duplicates, skipped: stats.skipped, summary };
    } catch (err) {
      await finishAgentRun(runId, { status: 'FAILED', tasksCompleted: stats.checks, summary: 'Alert pass failed', errorMessage: err.message });
      throw err;
    }
  } finally {
    if (locked) await conn.query('SELECT RELEASE_LOCK(?)', [ALERT_LOCK_NAME]).catch(() => {});
    conn.release();
  }
}
