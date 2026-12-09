import { db, query } from '../../../config/db.js';

/**
 * Runs `fn(conn)` inside one transaction. Commits on success, rolls back on any error.
 * Use for every financial write (allocation, approval, release, paid).
 */
export async function withTransaction(fn) {
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const result = await fn(conn);
    await conn.commit();
    return result;
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

/**
 * Reads ?page=&pageSize= safely. Returns numbers to inline in SQL
 * (mysql2 `execute` does not accept LIMIT/OFFSET placeholders reliably).
 */
export function parsePaging(q = {}, { defaultSize = 20, maxSize = 200 } = {}) {
  const page = Math.max(1, parseInt(q.page, 10) || 1);
  const pageSize = Math.min(maxSize, Math.max(1, parseInt(q.pageSize, 10) || defaultSize));
  return { page, pageSize, offset: (page - 1) * pageSize };
}

/** Standard paged payload for list endpoints: { rows, total, page, pageSize } */
export const paged = (rows, total, { page, pageSize }) => ({ rows, total: Number(total) || 0, page, pageSize });

/**
 * Reference numbers (FR-000123, PAY-000045, APR-000007, EXC-000010) are derived from the
 * AUTO_INCREMENT id, so two concurrent inserts can never get the same number:
 *   const [r] = await conn.query('INSERT INTO payments (payment_ref, ...) VALUES (?, ...)', [tempRef(), ...]);
 *   const ref = await finalizeRef(conn, { table: 'payments', column: 'payment_ref', prefix: 'PAY', id: r.insertId });
 */
export const tempRef = () => `TMP-${Math.random().toString(16).slice(2, 14)}`;

export async function finalizeRef(conn, { table, column, prefix, id }) {
  const ref = `${prefix}-${String(id).padStart(6, '0')}`;
  await conn.query(`UPDATE \`${table}\` SET \`${column}\` = ? WHERE id = ?`, [ref, id]);
  return ref;
}

/**
 * business_rules as a map: { MAX_WAIT_DAYS: { value: 15, status: 'CONFIRMED', configured: true }, ... }
 * Only a CONFIRMED value is used (an Admin must confirm the client-approved number); an entered but
 * unconfirmed value is reported as `enteredValue` and the rule counts as not configured.
 * Never hardcode thresholds.
 */
export async function getBusinessRules() {
  const rows = await query('SELECT rule_key, value, unit, status, label FROM business_rules');
  return Object.fromEntries(
    rows.map((r) => {
      const num = r.value === null || r.value === '' ? null : Number(r.value);
      const has = Number.isFinite(num);
      const confirmed = r.status === 'CONFIRMED';
      return [r.rule_key, {
        value: has && confirmed ? num : null, enteredValue: has ? num : null,
        unit: r.unit, status: r.status, label: r.label, configured: has && confirmed,
      }];
    }),
  );
}

/** Actor used when the scheduler / an agent acts without a signed-in person */
export const SYSTEM_ACTOR = Object.freeze({ id: null, name: 'Daily cycle (system)', system: true });

/** Builds an actor object for writeAudit from req.user (or SYSTEM_ACTOR / an agent actor) */
export const auditActor = (user) => ({
  actorType: user?.system ? 'SYSTEM' : user?.agent ? 'AGENT' : 'USER',
  actorId: user?.id ?? null,
  actorName: user?.name || 'Unknown user',
});

/** Actor for an agent's own actions, e.g. agentActor('Anomaly Agent') */
export const agentActor = (name) => ({ id: null, name, agent: true });
