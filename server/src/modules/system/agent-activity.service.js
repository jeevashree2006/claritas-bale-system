import { query } from '../../config/db.js';
import { ApiError } from '../../utils/http.js';

/**
 * Agent activity helpers (owner: Jeeva – System › Agents).
 * Money Out services record their automated work as agent runs so the MD can review it:
 *   const runId = await startAgentRun('FIFO_ALLOCATION');
 *   ... do work ...
 *   await createAlert({ agentRunId: runId, level: 'WARNING', message: '...' });
 *   await finishAgentRun(runId, { status: 'SUCCESS', tasksCompleted: 12, summary: '...' });
 * These never throw into the caller's business flow: failures are logged only.
 */

/**
 * Throws 409 when the agent is switched off in System › Agents, so its work is not done
 * (and not left unrecorded). Call before starting the business work.
 */
export async function assertAgentEnabled(agentCode, label) {
  const rows = await query('SELECT name, is_enabled FROM agents WHERE code = ? LIMIT 1', [agentCode]);
  if (rows[0] && !rows[0].is_enabled) {
    throw new ApiError(409, `${rows[0].name || label} is switched off in System › Agents. Enable it to run ${label}.`);
  }
}

export async function startAgentRun(agentCode) {
  try {
    const rows = await query('SELECT id FROM agents WHERE code = ? AND is_enabled = 1 LIMIT 1', [agentCode]);
    if (!rows[0]) return null;
    const res = await query(`INSERT INTO agent_runs (agent_id, status) VALUES (?, 'RUNNING')`, [rows[0].id]);
    return res.insertId;
  } catch (err) {
    console.error('[agents] startAgentRun failed:', err.message);
    return null;
  }
}

/** status: SUCCESS | WARNING | FAILED */
export async function finishAgentRun(runId, { status = 'SUCCESS', tasksCompleted = 0, summary = null, errorMessage = null } = {}) {
  if (!runId) return;
  try {
    await query(
      `UPDATE agent_runs
          SET finished_at = NOW(), status = ?, tasks_completed = ?, summary = ?, error_message = ?,
              alerts_generated = (SELECT COUNT(*) FROM alerts WHERE agent_run_id = ?)
        WHERE id = ?`,
      [status, tasksCompleted, summary, errorMessage, runId, runId],
    );
  } catch (err) {
    console.error('[agents] finishAgentRun failed:', err.message);
  }
}

/**
 * level: INFO | WARNING | CRITICAL
 * targetRole: who must act – SUPERVISOR | PLANT_MANAGER | APPROVER | FINANCE | MANAGEMENT (FRD "Agent alert: sent to")
 * sentTo: the person's name when known (warehouse supervisor / plant manager)
 */
export async function createAlert({ agentRunId = null, level = 'WARNING', warehouseId = null, message, alertType = null, targetRole = null, sentTo = null }) {
  try {
    const res = await query(
      'INSERT INTO alerts (agent_run_id, level, alert_type, target_role, sent_to, warehouse_id, message) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [agentRunId, level, alertType, targetRole, sentTo ? String(sentTo).slice(0, 160) : null, warehouseId, String(message).slice(0, 500)],
    );
    return res.insertId;
  } catch (err) {
    console.error('[agents] createAlert failed:', err.message);
    return null;
  }
}
