import { query } from '../../config/db.js';
import { ApiError } from '../../utils/http.js';
import { addSearch, pagedQuery, parsePaging } from '../../utils/paging.js';
import { validate } from '../../utils/validate.js';
import { writeAudit } from '../audit/audit.service.js';
import { requireMachine } from './references.service.js';
import { onDowntimeChanged } from './downtime-modes.service.js';

/** Current time as 'YYYY-MM-DD HH:MM:SS' in IST – the app's business timezone. */
export const nowIST = () => new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 19).replace('T', ' ');

const FROM = `FROM machine_downtimes d
              JOIN warehouses w ON w.id = d.warehouse_id
              JOIN machines m ON m.id = d.machine_id
              LEFT JOIN users du ON du.id = d.declared_by
              LEFT JOIN users ru ON ru.id = d.resolved_by`;

// duration_minutes runs to "now" while the downtime is still active
const SELECT = `SELECT d.id, d.downtime_no, d.warehouse_id, w.code AS warehouse_code, w.name AS warehouse_name,
                       d.machine_id, m.code AS machine_code, m.name AS machine_name,
                       d.start_at, d.end_at, d.reason, d.description, d.status,
                       d.declared_by, du.name AS declared_by_name, d.resolved_by, ru.name AS resolved_by_name,
                       d.resolved_at, d.resolution_note, d.created_at, d.updated_at,
                       TIMESTAMPDIFF(MINUTE, d.start_at, COALESCE(d.end_at, ?)) AS duration_minutes
                  ${FROM}`;

export async function listDowntimes(q) {
  const where = [];
  const params = [];
  addSearch(where, params, q.search, ['d.downtime_no', 'd.reason', 'm.code', 'm.name']);
  const eq = (col, val, fn = Number) => { if (val) { where.push(`${col} = ?`); params.push(fn(val)); } };
  eq('d.warehouse_id', q.warehouse_id);
  eq('d.machine_id', q.machine_id);
  eq('d.status', q.status, (s) => String(s).toUpperCase());
  if (q.date_from) { where.push('d.start_at >= ?'); params.push(`${String(q.date_from).slice(0, 10)} 00:00:00`); }
  if (q.date_to) { where.push('d.start_at <= ?'); params.push(`${String(q.date_to).slice(0, 10)} 23:59:59`); }
  const result = await pagedQuery({
    // the first ? (in SELECT) is "now"; count query has no SELECT placeholder
    select: SELECT.replace('COALESCE(d.end_at, ?)', `COALESCE(d.end_at, '${nowIST()}')`),
    countFrom: FROM, where, params,
    orderBy: "FIELD(d.status, 'ACTIVE', 'RESOLVED'), d.start_at DESC",
    paging: parsePaging(q),
  });
  return result;
}

export async function getDowntime(id) {
  const [row] = await query(`${SELECT} WHERE d.id = ?`, [nowIST(), id]);
  if (!row) throw new ApiError(404, 'Downtime record not found');
  return row;
}

const DECLARE_SCHEMA = {
  machine_id: { type: 'id', required: true, label: 'Machine' },
  start_at: { type: 'datetime', required: true, label: 'Start date and time' },
  end_at: { type: 'datetime', label: 'End date and time' },
  reason: { type: 'string', required: true, max: 255, label: 'Reason' },
  description: { type: 'string', max: 2000, label: 'Description' },
};

function checkTimes(startAt, endAt) {
  const now = nowIST();
  if (startAt > now) throw new ApiError(400, 'Start time cannot be in the future', { start_at: 'Cannot be in the future' });
  if (endAt) {
    if (endAt <= startAt) throw new ApiError(400, 'End time must be later than start time', { end_at: 'Must be after the start time' });
    if (endAt > now) throw new ApiError(400, 'End time cannot be in the future', { end_at: 'Cannot be in the future' });
  }
}

/** A machine cannot have two downtime periods that overlap. */
async function assertNoOverlap(machineId, startAt, endAt, exceptId = 0) {
  const [clash] = await query(
    `SELECT downtime_no FROM machine_downtimes
      WHERE machine_id = ? AND id <> ?
        AND start_at < COALESCE(?, '9999-12-31') AND COALESCE(end_at, '9999-12-31') > ?`,
    [machineId, exceptId, endAt, startAt],
  );
  if (clash) throw new ApiError(409, `This period overlaps downtime ${clash.downtime_no} on the same machine`);
}

async function nextDowntimeNo() {
  const year = nowIST().slice(0, 4);
  const [row] = await query('SELECT downtime_no FROM machine_downtimes WHERE downtime_no LIKE ? ORDER BY downtime_no DESC LIMIT 1', [`DT-${year}-%`]);
  const last = row ? Number(row.downtime_no.split('-')[2]) || 0 : 0;
  return `DT-${year}-${String(last + 1).padStart(4, '0')}`;
}

/** Declares downtime. If an end time is given the record is saved already RESOLVED. */
export async function declareDowntime(body, req) {
  const d = validate(body, DECLARE_SCHEMA);
  checkTimes(d.start_at, d.end_at);
  const machine = await requireMachine(d.machine_id, { activeOnly: false });
  await assertNoOverlap(d.machine_id, d.start_at, d.end_at);
  const resolved = !!d.end_at;
  const result = await query(
    `INSERT INTO machine_downtimes (downtime_no, warehouse_id, machine_id, start_at, end_at, reason, description, status, declared_by, resolved_by, resolved_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [await nextDowntimeNo(), machine.warehouse_id, d.machine_id, d.start_at, d.end_at, d.reason, d.description,
      resolved ? 'RESOLVED' : 'ACTIVE', req.user.id, resolved ? req.user.id : null, resolved ? nowIST() : null],
  );
  const row = await getDowntime(result.insertId);
  await writeAudit({ actorId: req.user.id, actorName: req.user.name, action: 'DOWNTIME_DECLARED', entityType: 'machine_downtime', entityId: row.id, newValue: JSON.stringify({ machine: machine.code, start_at: d.start_at, end_at: d.end_at, reason: d.reason }) });
  await onDowntimeChanged(req.user); // BR-7/8: waiting clock + warehouse mode
  return row;
}

/** Edits reason/description/times. Machine cannot change (declare a new record instead). */
export async function updateDowntime(id, body, req) {
  const before = await getDowntime(id);
  const d = validate(body, {
    start_at: { type: 'datetime', required: true, label: 'Start date and time' },
    end_at: { type: 'datetime', label: 'End date and time' },
    reason: { type: 'string', required: true, max: 255, label: 'Reason' },
    description: { type: 'string', max: 2000, label: 'Description' },
  });
  if (before.status === 'ACTIVE' && d.end_at) throw new ApiError(400, 'Use "Resolve" to end an active downtime', { end_at: 'Resolve the downtime instead' });
  if (before.status === 'RESOLVED' && !d.end_at) throw new ApiError(400, 'A resolved downtime needs an end time', { end_at: 'End time is required' });
  checkTimes(d.start_at, d.end_at);
  await assertNoOverlap(before.machine_id, d.start_at, d.end_at, id);
  await query('UPDATE machine_downtimes SET start_at = ?, end_at = ?, reason = ?, description = ? WHERE id = ?', [d.start_at, d.end_at, d.reason, d.description, id]);
  await writeAudit({
    actorId: req.user.id, actorName: req.user.name, action: 'DOWNTIME_UPDATED', entityType: 'machine_downtime', entityId: id,
    previousValue: JSON.stringify({ start_at: before.start_at, end_at: before.end_at, reason: before.reason, description: before.description }), newValue: JSON.stringify(d),
  });
  await onDowntimeChanged(req.user); // BR-7/8: waiting clock + warehouse mode
  return getDowntime(id);
}

export async function resolveDowntime(id, body, req) {
  const before = await getDowntime(id);
  if (before.status === 'RESOLVED') throw new ApiError(409, 'This downtime is already resolved');
  const d = validate(body || {}, {
    end_at: { type: 'datetime', label: 'End date and time' },
    resolution_note: { type: 'string', max: 255, label: 'Resolution note' },
  });
  const endAt = d.end_at || nowIST();
  checkTimes(before.start_at, endAt);
  await assertNoOverlap(before.machine_id, before.start_at, endAt, id);
  await query(
    `UPDATE machine_downtimes SET end_at = ?, status = 'RESOLVED', resolved_by = ?, resolved_at = ?, resolution_note = ? WHERE id = ?`,
    [endAt, req.user.id, nowIST(), d.resolution_note, id],
  );
  await writeAudit({ actorId: req.user.id, actorName: req.user.name, action: 'DOWNTIME_RESOLVED', entityType: 'machine_downtime', entityId: id, previousValue: 'ACTIVE', newValue: JSON.stringify({ status: 'RESOLVED', end_at: endAt, note: d.resolution_note }) });
  await onDowntimeChanged(req.user); // BR-7/8: waiting clock + warehouse mode
  return getDowntime(id);
}
