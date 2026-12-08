import { db, query } from '../../config/db.js';
import { ApiError } from '../../utils/http.js';
import { validate } from '../../utils/validate.js';
import { writeAudit } from '../audit/audit.service.js';

export const RULE_STATUS = { PENDING: 'PENDING_CONFIRMATION', CONFIRMED: 'CONFIRMED' };

const SELECT = `SELECT br.id, br.rule_key, br.label, br.description, br.value, br.unit, br.status, br.note,
                       br.updated_at, ub.name AS updated_by_name,
                       br.confirmed_at, cb.name AS confirmed_by_name
                  FROM business_rules br
                  LEFT JOIN users ub ON ub.id = br.updated_by
                  LEFT JOIN users cb ON cb.id = br.confirmed_by`;

export const listRules = () => query(`${SELECT} ORDER BY br.id`);

export async function getRule(id) {
  const [row] = await query(`${SELECT} WHERE br.id = ?`, [id]);
  if (!row) throw new ApiError(404, 'Business rule not found');
  return row;
}

export const getRuleHistory = (id) => query(
  `SELECT h.id, h.action, h.old_value, h.new_value, h.old_status, h.new_status, h.note, h.changed_at, u.name AS changed_by_name
     FROM business_rule_history h JOIN users u ON u.id = h.changed_by
    WHERE h.rule_id = ? ORDER BY h.changed_at DESC, h.id DESC`,
  [id],
);

/**
 * Changing a value always sends the rule back to PENDING_CONFIRMATION,
 * so an unconfirmed number is never used by calculations.
 */
export async function updateRule(id, body, req) {
  const before = await getRule(id);
  const max = before.unit === '%' ? 100 : 1_000_000;
  const data = validate(body, {
    value: { type: 'number', required: true, min: 0, max, label: 'Value' },
    note: { type: 'string', max: 255, label: 'Note' },
  });
  const newValue = String(data.value);
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    await conn.execute(
      `UPDATE business_rules SET value = ?, note = ?, status = ?, updated_by = ?, confirmed_by = NULL, confirmed_at = NULL WHERE id = ?`,
      [newValue, data.note, RULE_STATUS.PENDING, req.user.id, id],
    );
    await conn.execute(
      `INSERT INTO business_rule_history (rule_id, action, old_value, new_value, old_status, new_status, note, changed_by)
       VALUES (?, 'UPDATED', ?, ?, ?, ?, ?, ?)`,
      [id, before.value, newValue, before.status, RULE_STATUS.PENDING, data.note, req.user.id],
    );
    await conn.commit();
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
  await writeAudit({
    actorId: req.user.id, actorName: req.user.name, action: 'BUSINESS_RULE_UPDATED', entityType: 'business_rule', entityId: before.rule_key,
    previousValue: JSON.stringify({ value: before.value, status: before.status }), newValue: JSON.stringify({ value: newValue, status: RULE_STATUS.PENDING }),
  });
  return getRule(id);
}

export async function confirmRule(id, body, req) {
  const before = await getRule(id);
  if (before.status === RULE_STATUS.CONFIRMED) throw new ApiError(409, 'This rule is already confirmed');
  if (before.value === null || before.value === '') throw new ApiError(409, 'Enter a value before confirming this rule');
  const { note } = validate(body || {}, { note: { type: 'string', max: 255, label: 'Note' } });
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    await conn.execute(
      'UPDATE business_rules SET status = ?, confirmed_by = ?, confirmed_at = NOW() WHERE id = ?',
      [RULE_STATUS.CONFIRMED, req.user.id, id],
    );
    await conn.execute(
      `INSERT INTO business_rule_history (rule_id, action, old_value, new_value, old_status, new_status, note, changed_by)
       VALUES (?, 'CONFIRMED', ?, ?, ?, ?, ?, ?)`,
      [id, before.value, before.value, before.status, RULE_STATUS.CONFIRMED, note, req.user.id],
    );
    await conn.commit();
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
  await writeAudit({
    actorId: req.user.id, actorName: req.user.name, action: 'BUSINESS_RULE_CONFIRMED', entityType: 'business_rule', entityId: before.rule_key,
    previousValue: before.status, newValue: JSON.stringify({ value: before.value, status: RULE_STATUS.CONFIRMED }),
  });
  return getRule(id);
}

/**
 * FOR CALCULATION SERVICES (FIFO, exceptions, yield checks).
 * Returns { RULE_KEY: number } for CONFIRMED rules only, plus `missing` – the requested
 * keys that are not confirmed. Callers must show a warning for missing rules instead of
 * falling back to an assumed number.
 *
 *   const { values, missing } = await getConfirmedRules(['MAX_WAIT_DAYS', 'SMALL_LOT_KG']);
 */
export async function getConfirmedRules(keys) {
  const rows = await query(`SELECT rule_key, value FROM business_rules WHERE status = 'CONFIRMED' AND value IS NOT NULL`);
  const values = Object.fromEntries(rows.map((r) => [r.rule_key, Number(r.value)]));
  const missing = (keys || []).filter((k) => values[k] === undefined);
  return { values, missing };
}
