import crypto from 'node:crypto';
import { db, query } from '../../config/db.js';

/**
 * Append-only audit trail. Every module calls this for important actions
 * (allocation runs, decisions, payment status changes, logins…).
 * Audit rows are never updated or deleted by the app.
 *
 * Tamper evidence (FRD §12 "cannot be edited"): each row stores row_hash = SHA-256 of its own
 * content plus the previous row's hash. Changing or deleting any earlier row breaks the chain,
 * which verifyAuditChain() reports. Writes are serialised with a MySQL named lock.
 */

const LOCK = 'claritas_audit_chain';

export function hashRow(r, prevHash) {
  const payload = JSON.stringify([
    Number(r.id), r.actor_type, r.actor_id == null ? null : Number(r.actor_id), r.actor_name, r.action,
    r.entity_type ?? null, r.entity_id == null ? null : String(r.entity_id), r.previous_value ?? null, r.new_value ?? null, prevHash || '',
  ]);
  return crypto.createHash('sha256').update(payload).digest('hex');
}

export async function writeAudit({ actorType = 'USER', actorId = null, actorName, action, entityType = null, entityId = null, previousValue = null, newValue = null }) {
  let conn;
  try {
    conn = await db.getConnection();
    const [[{ got }]] = await conn.query('SELECT GET_LOCK(?, 10) AS got', [LOCK]);
    try {
      const [[last]] = await conn.query('SELECT row_hash FROM audit_logs WHERE row_hash IS NOT NULL ORDER BY id DESC LIMIT 1');
      const prevHash = last?.row_hash || '';
      const row = {
        actor_type: actorType, actor_id: actorId, actor_name: actorName || 'Unknown', action, entity_type: entityType,
        entity_id: entityId == null ? null : String(entityId), previous_value: previousValue, new_value: newValue,
      };
      const [res] = await conn.query(
        `INSERT INTO audit_logs (actor_type, actor_id, actor_name, action, entity_type, entity_id, previous_value, new_value, prev_hash)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [row.actor_type, row.actor_id, row.actor_name, row.action, row.entity_type, row.entity_id, row.previous_value, row.new_value, prevHash],
      );
      await conn.query('UPDATE audit_logs SET row_hash = ? WHERE id = ?', [hashRow({ id: res.insertId, ...row }, prevHash), res.insertId]);
    } finally {
      if (got) await conn.query('SELECT RELEASE_LOCK(?)', [LOCK]);
    }
  } catch (err) {
    // Auditing must never break the main action; log loudly instead
    console.error('[audit] failed to write audit log:', err.message);
  } finally {
    conn?.release();
  }
}

/** Walks the chain. Rows written before hashing existed (no row_hash) are counted, not checked. */
export async function verifyAuditChain() {
  const rows = await query('SELECT id, actor_type, actor_id, actor_name, action, entity_type, entity_id, previous_value, new_value, prev_hash, row_hash FROM audit_logs ORDER BY id');
  let prev = '';
  let checked = 0;
  let legacy = 0;
  const broken = [];
  for (const r of rows) {
    if (!r.row_hash) { legacy += 1; continue; }
    checked += 1;
    if ((r.prev_hash || '') !== prev) broken.push({ id: r.id, problem: 'Link to the previous entry does not match – an entry before it was changed or removed' });
    else if (hashRow(r, r.prev_hash) !== r.row_hash) broken.push({ id: r.id, problem: 'Entry content does not match its hash – it was edited' });
    prev = r.row_hash;
    if (broken.length >= 50) break;
  }
  return { ok: broken.length === 0, total: rows.length, checked, legacy, broken, verifiedAt: new Date().toISOString() };
}
