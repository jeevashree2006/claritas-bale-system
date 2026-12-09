import { query } from '../../config/db.js';
import { ApiError } from '../../utils/http.js';
import { addSearch, pagedQuery, parsePaging, parseSort } from '../../utils/paging.js';
import { withTransaction } from '../../utils/tx.js';
import { validate } from '../../utils/validate.js';
import { writeAudit } from '../audit/audit.service.js';
import { getConfirmedRules } from '../settings/business-rules.service.js';
import { requireGrade, requireMachine, requireWarehouse } from './references.service.js';
import { onConversionPosted } from './conversion-monitor.service.js';

export const CONVERSION_STATUS = { PENDING: 'PENDING_VERIFICATION', VERIFIED: 'VERIFIED', FLAGGED: 'FLAGGED' };

const FROM = `FROM conversions c
              JOIN warehouses w ON w.id = c.warehouse_id
              JOIN material_grades g ON g.id = c.grade_id
              LEFT JOIN machines m ON m.id = c.machine_id
              LEFT JOIN users ru ON ru.id = c.recorded_by
              LEFT JOIN users vu ON vu.id = c.verified_by`;

const SELECT = `SELECT c.id, c.conversion_no, c.conversion_date, c.warehouse_id, w.code AS warehouse_code, w.name AS warehouse_name,
                       c.machine_id, m.code AS machine_code, m.name AS machine_name,
                       c.grade_id, g.code AS grade_code, g.name AS grade_name,
                       c.loose_qty, c.baled_qty, c.yield_pct, c.operator_name, c.status, c.note, c.report_id,
                       c.recorded_by, ru.name AS recorded_by_name, c.verified_by, vu.name AS verified_by_name, c.verified_at,
                       c.created_at, c.updated_at,
                       (SELECT COALESCE(SUM(a.qty), 0) FROM allocations a WHERE a.conversion_id = c.id) AS allocated_qty
                  ${FROM}`;

export const CONVERSION_SCHEMA = {
  conversion_no: { type: 'string', max: 30, uppercase: true, label: 'Conversion number' },
  conversion_date: { type: 'date', required: true, label: 'Conversion date' },
  warehouse_id: { type: 'id', required: true, label: 'Warehouse' },
  machine_id: { type: 'id', required: true, label: 'Machine' },
  grade_id: { type: 'id', required: true, label: 'Material grade' },
  loose_qty: { type: 'number', required: true, gt: 0, max: 10_000_000, decimals: 2, label: 'Input loose quantity' },
  baled_qty: { type: 'number', required: true, gt: 0, max: 10_000_000, decimals: 2, label: 'Output baled quantity' },
  operator_name: { type: 'string', required: true, max: 120, label: 'Operator / responsible person' },
  note: { type: 'string', max: 255, label: 'Remarks' },
};

/** yield % = baled ÷ loose × 100, rounded to 2 decimals (also a generated column). */
export const yieldPct = (loose, baled) => Math.round((baled / loose) * 10000) / 100;

export function checkConversionQuantities(d) {
  if (d.baled_qty > d.loose_qty) {
    throw new ApiError(400, 'Output baled quantity cannot be more than the input loose quantity', { baled_qty: 'Cannot exceed input quantity' });
  }
  const today = new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);
  if (d.conversion_date > today) throw new ApiError(400, 'Conversion date cannot be in the future', { conversion_date: 'Cannot be in the future' });
}

/**
 * Compares yield with the CONFIRMED YIELD_MIN_PCT / YIELD_MAX_PCT rules.
 * When the rules are not confirmed it says so – it never guesses a range.
 */
export async function yieldCheck(pct) {
  const { values, missing } = await getConfirmedRules(['YIELD_MIN_PCT', 'YIELD_MAX_PCT']);
  if (missing.length) return { status: 'RULE_NOT_CONFIRMED', message: 'Yield range rules are not confirmed yet – review yield manually', min: null, max: null };
  const min = values.YIELD_MIN_PCT;
  const max = values.YIELD_MAX_PCT;
  if (pct < min) return { status: 'LOW', message: `Yield ${pct}% is below the confirmed minimum of ${min}%`, min, max };
  if (pct > max) return { status: 'HIGH', message: `Yield ${pct}% is above the confirmed maximum of ${max}%`, min, max };
  return { status: 'OK', message: 'Yield is within the confirmed range', min, max };
}

export async function listConversions(q) {
  const where = [];
  const params = [];
  addSearch(where, params, q.search, ['c.conversion_no', 'c.operator_name', 'm.code']);
  const eq = (col, val, fn = Number) => { if (val) { where.push(`${col} = ?`); params.push(fn(val)); } };
  eq('c.warehouse_id', q.warehouse_id);
  eq('c.machine_id', q.machine_id);
  eq('c.grade_id', q.grade_id);
  eq('c.status', q.status, (s) => String(s).toUpperCase());
  if (q.date_from) { where.push('c.conversion_date >= ?'); params.push(String(q.date_from).slice(0, 10)); }
  if (q.date_to) { where.push('c.conversion_date <= ?'); params.push(String(q.date_to).slice(0, 10)); }
  const result = await pagedQuery({
    select: SELECT, countFrom: FROM, where, params,
    orderBy: parseSort(q, { conversion_date: 'c.conversion_date', yield_pct: 'c.yield_pct', loose_qty: 'c.loose_qty' }, 'c.conversion_date DESC, c.id DESC'),
    paging: parsePaging(q),
  });
  // Yield range is shared by every row – fetch the rules once
  const { values, missing } = await getConfirmedRules(['YIELD_MIN_PCT', 'YIELD_MAX_PCT']);
  const items = result.items.map((row) => {
    let yieldFlag = 'RULE_NOT_CONFIRMED';
    if (!missing.length) yieldFlag = row.yield_pct < values.YIELD_MIN_PCT ? 'LOW' : row.yield_pct > values.YIELD_MAX_PCT ? 'HIGH' : 'OK';
    return { ...row, yield_flag: yieldFlag };
  });
  return { ...result, items, yield_rules: missing.length ? null : { min: values.YIELD_MIN_PCT, max: values.YIELD_MAX_PCT } };
}

export async function getConversion(id) {
  const [row] = await query(`${SELECT} WHERE c.id = ?`, [id]);
  if (!row) throw new ApiError(404, 'Conversion not found');
  return row;
}

export async function getConversionDetail(id) {
  const conversion = await getConversion(id);
  const [verifications, allocations, yieldResult] = await Promise.all([
    query(`SELECT v.id, v.action, v.note, v.acted_at, u.name AS acted_by_name
             FROM conversion_verifications v JOIN users u ON u.id = v.acted_by
            WHERE v.conversion_id = ? ORDER BY v.acted_at DESC, v.id DESC`, [id]),
    query(`SELECT a.id, a.qty, a.amount, a.created_at, b.bill_no, r.run_no
             FROM allocations a JOIN purchase_bills b ON b.id = a.bill_id JOIN fifo_runs r ON r.id = a.run_id
            WHERE a.conversion_id = ? ORDER BY a.created_at`, [id]),
    yieldCheck(conversion.yield_pct),
  ]);
  return { ...conversion, yield_check: yieldResult, verifications, allocations };
}

async function nextConversionNo(run, date) {
  const prefix = `CNV-${date.replace(/-/g, '')}-`;
  const [rows] = await run('SELECT conversion_no FROM conversions WHERE conversion_no LIKE ? ORDER BY conversion_no DESC LIMIT 1', [`${prefix}%`]);
  const last = rows[0] ? Number(rows[0].conversion_no.slice(prefix.length)) || 0 : 0;
  return `${prefix}${String(last + 1).padStart(3, '0')}`;
}

async function assertNotDuplicate(d, exceptId = 0) {
  const [dupNo] = d.conversion_no ? await query('SELECT id FROM conversions WHERE conversion_no = ? AND id <> ?', [d.conversion_no, exceptId]) : [];
  if (dupNo) throw new ApiError(409, `Conversion number ${d.conversion_no} already exists`, { conversion_no: 'Already exists' });
  const [same] = await query(
    `SELECT conversion_no FROM conversions
      WHERE conversion_date = ? AND warehouse_id = ? AND machine_id = ? AND grade_id = ? AND loose_qty = ? AND baled_qty = ? AND id <> ?`,
    [d.conversion_date, d.warehouse_id, d.machine_id, d.grade_id, d.loose_qty, d.baled_qty, exceptId],
  );
  if (same) throw new ApiError(409, `This looks like a duplicate of ${same.conversion_no} (same date, machine, grade and quantities)`);
}

async function validateConversion(body, { existing } = {}) {
  const d = validate(body, CONVERSION_SCHEMA);
  checkConversionQuantities(d);
  const changed = (f) => !existing || existing[f] !== d[f];
  await Promise.all([
    requireWarehouse(d.warehouse_id, { activeOnly: changed('warehouse_id') }),
    requireGrade(d.grade_id, { activeOnly: changed('grade_id') }),
    requireMachine(d.machine_id, { warehouseId: d.warehouse_id, activeOnly: changed('machine_id') }),
  ]);
  return d;
}

const auditFields = (c) => JSON.stringify({
  conversion_no: c.conversion_no, conversion_date: c.conversion_date, warehouse_id: c.warehouse_id, machine_id: c.machine_id,
  grade_id: c.grade_id, loose_qty: c.loose_qty, baled_qty: c.baled_qty, yield_pct: c.yield_pct, operator_name: c.operator_name, status: c.status,
});

/** New conversions go straight to PENDING_VERIFICATION (recording = submitting for verification). */
export async function createConversion(body, req) {
  const d = await validateConversion(body);
  await assertNotDuplicate(d);
  const id = await withTransaction(async (conn) => {
    const run = conn.execute.bind(conn);
    const no = d.conversion_no || await nextConversionNo(run, d.conversion_date);
    const [res] = await conn.execute(
      `INSERT INTO conversions (conversion_no, conversion_date, warehouse_id, machine_id, grade_id, loose_qty, baled_qty, operator_name, note, recorded_by, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [no, d.conversion_date, d.warehouse_id, d.machine_id, d.grade_id, d.loose_qty, d.baled_qty, d.operator_name, d.note, req.user.id, CONVERSION_STATUS.PENDING],
    );
    await conn.execute(`INSERT INTO conversion_verifications (conversion_id, action, acted_by) VALUES (?, 'SUBMITTED', ?)`, [res.insertId, req.user.id]);
    return res.insertId;
  });
  const created = await getConversionDetail(id);
  await writeAudit({ actorId: req.user.id, actorName: req.user.name, action: 'CONVERSION_RECORDED', entityType: 'conversion', entityId: id, newValue: auditFields(created) });
  await onConversionPosted(d.warehouse_id, d.conversion_date, req.user); // BR-10: bills leave "Conversion pending"
  return created;
}

async function assertNotAllocated(c, what) {
  const [{ n }] = await query('SELECT COUNT(*) AS n FROM allocations WHERE conversion_id = ?', [c.id]);
  if (n > 0) throw new ApiError(409, `This conversion has already been allocated to bills by FIFO and cannot be ${what}. Raise a correction through Bale Payments.`);
}

/** Only pending or flagged conversions can be edited. Editing a flagged one resubmits it for verification. */
export async function updateConversion(id, body, req) {
  const before = await getConversion(id);
  if (before.status === CONVERSION_STATUS.VERIFIED) throw new ApiError(409, 'Verified conversions cannot be edited. Flag it first if the figures are wrong.');
  await assertNotAllocated(before, 'edited');
  const d = await validateConversion({ ...body, conversion_no: body.conversion_no || before.conversion_no }, { existing: before });
  await assertNotDuplicate(d, id);
  const resubmit = before.status === CONVERSION_STATUS.FLAGGED;
  await withTransaction(async (conn) => {
    await conn.execute(
      `UPDATE conversions SET conversion_no = ?, conversion_date = ?, warehouse_id = ?, machine_id = ?, grade_id = ?, loose_qty = ?, baled_qty = ?,
              operator_name = ?, note = ?, status = ? WHERE id = ?`,
      [d.conversion_no, d.conversion_date, d.warehouse_id, d.machine_id, d.grade_id, d.loose_qty, d.baled_qty, d.operator_name, d.note, CONVERSION_STATUS.PENDING, id],
    );
    await conn.execute('INSERT INTO conversion_verifications (conversion_id, action, note, acted_by) VALUES (?, ?, ?, ?)',
      [id, resubmit ? 'RESUBMITTED' : 'UPDATED', body.change_note ? String(body.change_note).slice(0, 255) : null, req.user.id]);
  });
  const after = await getConversionDetail(id);
  await writeAudit({ actorId: req.user.id, actorName: req.user.name, action: resubmit ? 'CONVERSION_RESUBMITTED' : 'CONVERSION_UPDATED', entityType: 'conversion', entityId: id, previousValue: auditFields(before), newValue: auditFields(after) });
  return after;
}

/** Marks a pending or flagged conversion as VERIFIED. Quantities are never changed here. */
export async function verifyConversion(id, body, req) {
  const before = await getConversion(id);
  if (before.status === CONVERSION_STATUS.VERIFIED) throw new ApiError(409, 'This conversion is already verified');
  const { note } = validate(body || {}, { note: { type: 'string', max: 255, label: 'Note' } });
  await withTransaction(async (conn) => {
    await conn.execute('UPDATE conversions SET status = ?, verified_by = ?, verified_at = NOW() WHERE id = ?', [CONVERSION_STATUS.VERIFIED, req.user.id, id]);
    await conn.execute(`INSERT INTO conversion_verifications (conversion_id, action, note, acted_by) VALUES (?, 'VERIFIED', ?, ?)`, [id, note, req.user.id]);
  });
  await writeAudit({ actorId: req.user.id, actorName: req.user.name, action: 'CONVERSION_VERIFIED', entityType: 'conversion', entityId: id, previousValue: before.status, newValue: CONVERSION_STATUS.VERIFIED });
  return getConversionDetail(id);
}

/** Flags a conversion for review. A reason is required and quantities are left untouched. */
export async function flagConversion(id, body, req) {
  const before = await getConversion(id);
  if (before.status === CONVERSION_STATUS.FLAGGED) throw new ApiError(409, 'This conversion is already flagged');
  await assertNotAllocated(before, 'flagged');
  const { note } = validate(body || {}, { note: { type: 'string', required: true, min: 3, max: 255, label: 'Reason for flagging' } });
  await withTransaction(async (conn) => {
    await conn.execute('UPDATE conversions SET status = ?, verified_by = NULL, verified_at = NULL WHERE id = ?', [CONVERSION_STATUS.FLAGGED, id]);
    await conn.execute(`INSERT INTO conversion_verifications (conversion_id, action, note, acted_by) VALUES (?, 'FLAGGED', ?, ?)`, [id, note, req.user.id]);
  });
  await writeAudit({ actorId: req.user.id, actorName: req.user.name, action: 'CONVERSION_FLAGGED', entityType: 'conversion', entityId: id, previousValue: before.status, newValue: JSON.stringify({ status: CONVERSION_STATUS.FLAGGED, reason: note }) });
  return getConversionDetail(id);
}
