import { query } from '../../config/db.js';
import { ok, ApiError } from '../../utils/http.js';
import { parsePaging, paged } from '../bale-payments/shared/db-helpers.js';

/**
 * System › Audit Logs – read-only viewer over the append-only `audit_logs` table.
 * Nothing in this file ever writes to audit_logs (writeAudit lives in audit.service.js).
 */

const ACTOR_TYPES = ['USER', 'AGENT', 'SYSTEM'];
const EXPORT_LIMIT = 5000;
const MAX_RANGE_DAYS = 366;
const MAX_TEXT = 100;

/**
 * "Module" is not stored on the row; it is derived from entity_type (and, as a fallback,
 * the action prefix). Keep this list in step with the entity types modules pass to writeAudit.
 * Order matters: the first match wins.
 */
const MODULES = [
  { key: 'FIFO', label: 'FIFO Allocation', entityTypes: ['fifo_run', 'allocation', 'allocations', 'fifo'], actionPrefixes: ['FIFO_', 'ALLOCATION_'] },
  { key: 'APPROVALS', label: 'Approvals', entityTypes: ['approval', 'approvals', 'exception', 'payment_exception', 'payment_exceptions'], actionPrefixes: ['APPROVAL_', 'EXCEPTION_', 'APPROVE_'] },
  { key: 'PAYMENTS', label: 'Payment List', entityTypes: ['payment', 'payments', 'payment_list'], actionPrefixes: ['PAYMENT_'] },
  { key: 'AGENTS', label: 'Agents', entityTypes: ['agent', 'agents', 'agent_run', 'agent_runs', 'alert', 'agent_alert', 'agent_alerts'], actionPrefixes: ['AGENT_', 'ALERT_'] },
  { key: 'USERS', label: 'Users', entityTypes: ['user', 'users', 'role', 'roles'], actionPrefixes: ['USER_'] },
  { key: 'PURCHASES', label: 'Purchases', entityTypes: ['vendor', 'vendors', 'bill', 'purchase_bill', 'purchase_bills'], actionPrefixes: ['VENDOR_', 'BILL_'] },
  { key: 'CONVERSIONS', label: 'Conversions & Inventory', entityTypes: ['conversion', 'conversions', 'inventory', 'stock', 'downtime', 'machine_downtime'], actionPrefixes: ['CONVERSION_', 'INVENTORY_', 'DOWNTIME_'] },
  { key: 'DOCUMENTS', label: 'Documents', entityTypes: ['document', 'documents', 'report', 'report_upload'], actionPrefixes: ['DOCUMENT_', 'REPORT_'] },
  { key: 'SETTINGS', label: 'Business Rules', entityTypes: ['business_rule', 'business_rules', 'setting', 'settings'], actionPrefixes: ['RULE_', 'SETTING_'] },
];
const OTHER = { key: 'OTHER', label: 'Other' };
const MODULE_BY_KEY = Object.fromEntries(MODULES.map((m) => [m.key, m]));

/**
 * Actions that belong to another module than their entity type says – checked before everything else.
 * Payment decisions (approve / hold / reject) are written on the payment row but are made in Approvals.
 */
const ACTION_OVERRIDES = [
  { prefix: 'PAYMENT_APPROVE', key: 'APPROVALS' },
  { prefix: 'PAYMENT_HOLD', key: 'APPROVALS' },
  { prefix: 'PAYMENT_REJECT', key: 'APPROVALS' },
];

export function moduleOf(row) {
  const type = String(row.entity_type || '').toLowerCase();
  const action = String(row.action || '').toUpperCase();
  const override = ACTION_OVERRIDES.find((o) => action.startsWith(o.prefix));
  if (override) return MODULE_BY_KEY[override.key];
  const m = MODULES.find((mod) => mod.entityTypes.includes(type))
    || MODULES.find((mod) => mod.actionPrefixes.some((p) => action.startsWith(p)));
  return m || OTHER;
}

const ALL_TYPES = MODULES.flatMap((m) => m.entityTypes);
const typeIn = (types) => `LOWER(COALESCE(entity_type, '')) IN (${types.map(() => '?').join(', ')})`;
const prefixAny = (prefixes) => ({
  sql: `(${prefixes.map(() => 'action LIKE ?').join(' OR ')})`,
  params: prefixes.map((p) => `${escapeLike(p)}%`),
});

/**
 * SQL fragment (+ params) matching exactly the rows moduleOf() puts in `key`:
 * the entity type decides first; the action prefix only counts for unknown entity types.
 */
function moduleFilter(key) {
  const anyOverride = prefixAny(ACTION_OVERRIDES.map((o) => o.prefix));
  const notOverridden = (base) => ({ sql: `(NOT ${anyOverride.sql} AND ${base.sql})`, params: [...anyOverride.params, ...base.params] });
  if (key === OTHER.key) {
    const anyPrefix = prefixAny(MODULES.flatMap((m) => m.actionPrefixes));
    return notOverridden({ sql: `(NOT ${typeIn(ALL_TYPES)} AND NOT ${anyPrefix.sql})`, params: [...ALL_TYPES, ...anyPrefix.params] });
  }
  const mod = MODULE_BY_KEY[key];
  if (!mod) throw new ApiError(400, 'Unknown module filter');
  const prefix = prefixAny(mod.actionPrefixes);
  const base = notOverridden({
    sql: `(${typeIn(mod.entityTypes)} OR (NOT ${typeIn(ALL_TYPES)} AND ${prefix.sql}))`,
    params: [...mod.entityTypes, ...ALL_TYPES, ...prefix.params],
  });
  const own = ACTION_OVERRIDES.filter((o) => o.key === key).map((o) => o.prefix);
  if (!own.length) return base;
  const ownPrefix = prefixAny(own);
  return { sql: `(${ownPrefix.sql} OR ${base.sql})`, params: [...ownPrefix.params, ...base.params] };
}

const escapeLike = (s) => String(s).replace(/[\\%_]/g, (c) => `\\${c}`);
const str = (v, max = 120) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const isDate = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`));

function addDays(ymd, days) {
  const d = new Date(`${ymd}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Builds the WHERE clause from query-string filters. Parameterised only. */
export function buildWhere(q = {}) {
  const where = [];
  const params = [];

  const actorType = str(q.actorType).toUpperCase();
  if (actorType) {
    if (!ACTOR_TYPES.includes(actorType)) throw new ApiError(400, 'actorType must be USER, AGENT or SYSTEM');
    where.push('actor_type = ?');
    params.push(actorType);
  }

  const actor = str(q.actor);
  if (actor) {
    if (/^\d+$/.test(actor)) {
      where.push('actor_id = ?');
      params.push(Number(actor));
    } else {
      where.push('actor_name LIKE ?');
      params.push(`%${escapeLike(actor)}%`);
    }
  }

  const action = str(q.action, 60);
  if (action) {
    where.push('action = ?');
    params.push(action);
  }

  const mod = str(q.module, 30).toUpperCase();
  if (mod) {
    const f = moduleFilter(mod);
    where.push(f.sql);
    params.push(...f.params);
  }

  const entityId = str(q.entityId, 40);
  if (entityId) {
    where.push('entity_id = ?');
    params.push(entityId);
  }

  const from = str(q.from, 10);
  const to = str(q.to, 10);
  if (from && !isDate(from)) throw new ApiError(400, 'from must be a date (YYYY-MM-DD)');
  if (to && !isDate(to)) throw new ApiError(400, 'to must be a date (YYYY-MM-DD)');
  if (from && to) {
    if (from > to) throw new ApiError(400, '"From" date must be on or before the "To" date');
    const days = (Date.parse(to) - Date.parse(from)) / 86400000;
    if (days > MAX_RANGE_DAYS) throw new ApiError(400, `Date range cannot exceed ${MAX_RANGE_DAYS} days`);
  }
  if (from) {
    where.push('created_at >= ?');
    params.push(`${from} 00:00:00`);
  }
  if (to) {
    where.push('created_at < ?');
    params.push(`${addDays(to, 1)} 00:00:00`);
  }

  const search = str(q.search, 100);
  if (search) {
    const like = `%${escapeLike(search)}%`;
    where.push('(action LIKE ? OR entity_type LIKE ? OR entity_id LIKE ? OR actor_name LIKE ? OR new_value LIKE ?)');
    params.push(like, like, like, like, like);
  }

  return { sql: where.length ? `WHERE ${where.join(' AND ')}` : '', params };
}

/** JSON when possible, otherwise the raw text (or null). */
function parseValue(v) {
  if (v === null || v === undefined || v === '') return null;
  try {
    return JSON.parse(v);
  } catch {
    return v;
  }
}

const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const short = (v) => {
  const s = v === null || v === undefined ? '—' : typeof v === 'object' ? JSON.stringify(v) : String(v);
  return s.length > 40 ? `${s.slice(0, 39)}…` : s;
};

/** One-line description of what changed, e.g. "status: PENDING_APPROVAL → APPROVED; amount: 100 → 80" */
export function changeSummary(prevRaw, nextRaw) {
  const prev = parseValue(prevRaw);
  const next = parseValue(nextRaw);
  if (prev === null && next === null) return '';
  let text;
  if (isPlainObject(prev) && isPlainObject(next)) {
    const keys = [...new Set([...Object.keys(prev), ...Object.keys(next)])]
      .filter((k) => JSON.stringify(prev[k]) !== JSON.stringify(next[k]));
    text = keys.length ? keys.map((k) => `${k}: ${short(prev[k])} → ${short(next[k])}`).join('; ') : 'No field changes';
  } else if (isPlainObject(next)) {
    text = Object.entries(next).map(([k, v]) => `${k}: ${short(v)}`).join('; ');
  } else if (prev !== null && next !== null) {
    text = `${short(prev)} → ${short(next)}`;
  } else if (next !== null) {
    text = short(next);
  } else {
    text = `Removed: ${short(prev)}`;
  }
  return text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT - 1)}…` : text;
}

const LIST_COLUMNS = 'id, actor_type, actor_id, actor_name, action, entity_type, entity_id, previous_value, new_value, created_at';

function toListRow(r) {
  const mod = moduleOf(r);
  return {
    id: r.id,
    actor_type: r.actor_type,
    actor_id: r.actor_id,
    actor_name: r.actor_name,
    action: r.action,
    entity_type: r.entity_type,
    entity_id: r.entity_id,
    module: mod.key,
    module_label: mod.label,
    summary: changeSummary(r.previous_value, r.new_value),
    has_changes: r.previous_value !== null || r.new_value !== null,
    created_at: r.created_at,
  };
}

/** GET /api/audit-logs – paged, newest first */
export async function list(req, res) {
  const paging = parsePaging(req.query, { defaultSize: 25, maxSize: 100 });
  const { sql, params } = buildWhere(req.query);
  const [countRows, rows] = await Promise.all([
    query(`SELECT COUNT(*) AS total FROM audit_logs ${sql}`, params),
    query(`SELECT ${LIST_COLUMNS} FROM audit_logs ${sql} ORDER BY created_at DESC, id DESC LIMIT ${paging.pageSize} OFFSET ${paging.offset}`, params),
  ]);
  ok(res, paged(rows.map(toListRow), countRows[0]?.total, paging));
}

/** GET /api/audit-logs/filters – values for the filter dropdowns */
export async function filters(req, res) {
  const [actions, actors] = await Promise.all([
    query('SELECT action, COUNT(*) AS count FROM audit_logs GROUP BY action ORDER BY action'),
    query(`SELECT actor_type, actor_id, actor_name, COUNT(*) AS count
             FROM audit_logs GROUP BY actor_type, actor_id, actor_name
             ORDER BY actor_type, actor_name LIMIT 500`),
  ]);
  ok(res, {
    actions: actions.map((a) => a.action),
    actors: actors.map((a) => ({ actorType: a.actor_type, actorId: a.actor_id, name: a.actor_name, count: a.count })),
    actorTypes: ACTOR_TYPES,
    modules: [...MODULES, OTHER].map((m) => ({ value: m.key, label: m.label })),
  });
}

/** GET /api/audit-logs/:id – one entry with parsed before/after values */
export async function getOne(req, res) {
  const { id } = req.params;
  if (!/^\d{1,19}$/.test(id)) throw new ApiError(400, 'Invalid audit log id');
  const rows = await query(`SELECT ${LIST_COLUMNS} FROM audit_logs WHERE id = ?`, [id]);
  if (!rows.length) throw new ApiError(404, 'Audit entry not found');
  const r = rows[0];
  const mod = moduleOf(r);
  ok(res, {
    ...r,
    module: mod.key,
    module_label: mod.label,
    summary: changeSummary(r.previous_value, r.new_value),
    previous_parsed: parseValue(r.previous_value),
    new_parsed: parseValue(r.new_value),
  });
}

/** GET /api/audit-logs/export – same filters as the list, capped for CSV */
export async function exportRows(req, res) {
  const { sql, params } = buildWhere(req.query);
  const [countRows, rows] = await Promise.all([
    query(`SELECT COUNT(*) AS total FROM audit_logs ${sql}`, params),
    query(`SELECT ${LIST_COLUMNS} FROM audit_logs ${sql} ORDER BY created_at DESC, id DESC LIMIT ${EXPORT_LIMIT}`, params),
  ]);
  const total = Number(countRows[0]?.total) || 0;
  ok(res, {
    rows: rows.map((r) => ({ ...toListRow(r), previous_value: r.previous_value, new_value: r.new_value })),
    total,
    limit: EXPORT_LIMIT,
    truncated: total > EXPORT_LIMIT,
  });
}
