import { query } from '../../config/db.js';

/**
 * Append-only audit trail. Every module calls this for important actions
 * (allocation runs, decisions, payment status changes, logins…).
 * Audit rows are never updated or deleted.
 */
export async function writeAudit({ actorType = 'USER', actorId = null, actorName, action, entityType = null, entityId = null, previousValue = null, newValue = null }) {
  try {
    await query(
      `INSERT INTO audit_logs (actor_type, actor_id, actor_name, action, entity_type, entity_id, previous_value, new_value)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [actorType, actorId, actorName, action, entityType, entityId == null ? null : String(entityId), previousValue, newValue],
    );
  } catch (err) {
    // Auditing must never break the main action; log loudly instead
    console.error('[audit] failed to write audit log:', err.message);
  }
}
