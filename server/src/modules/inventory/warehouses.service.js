import { query } from '../../config/db.js';
import { ApiError } from '../../utils/http.js';
import { addSearch, pagedQuery, parsePaging } from '../../utils/paging.js';
import { validate } from '../../utils/validate.js';
import { writeAudit } from '../audit/audit.service.js';

/* ------------------------------ Warehouses ------------------------------ */

const WH_SELECT = `SELECT w.id, w.code, w.name, w.city, w.address, w.is_active, w.created_at, w.updated_at,
                          w.supervisor_name, w.plant_manager_name, w.payment_mode, w.manual_since, w.manual_reason,
                          (SELECT COUNT(*) FROM machines m WHERE m.warehouse_id = w.id) AS machine_count,
                          (SELECT COUNT(*) FROM machine_downtimes d WHERE d.warehouse_id = w.id AND d.status = 'ACTIVE') AS active_downtime
                     FROM warehouses w`;

const WH_SCHEMA = {
  code: { type: 'string', required: true, max: 10, uppercase: true, pattern: /^[A-Z0-9-]+$/, patternMessage: 'Code can only use letters, numbers and -', label: 'Warehouse code' },
  name: { type: 'string', required: true, max: 100, label: 'Warehouse name' },
  city: { type: 'string', required: true, max: 100, label: 'Location' },
  address: { type: 'string', max: 255, label: 'Address' },
  supervisor_name: { type: 'string', max: 120, label: 'Warehouse supervisor' },       // receives missed-conversion alerts
  plant_manager_name: { type: 'string', max: 120, label: 'Plant manager' },           // escalation point, declares downtime
};

const wh = (r) => r && { ...r, is_active: !!r.is_active };

export async function listWarehouses(q) {
  const where = [];
  const params = [];
  addSearch(where, params, q.search, ['w.code', 'w.name', 'w.city']);
  if (q.status === 'active') where.push('w.is_active = 1');
  if (q.status === 'inactive') where.push('w.is_active = 0');
  const result = await pagedQuery({ select: WH_SELECT, countFrom: 'FROM warehouses w', where, params, orderBy: 'w.code ASC', paging: parsePaging(q) });
  return { ...result, items: result.items.map(wh) };
}

export async function getWarehouse(id) {
  const [row] = await query(`${WH_SELECT} WHERE w.id = ?`, [id]);
  if (!row) throw new ApiError(404, 'Warehouse not found');
  const machines = await listMachines({ warehouse_id: id, pageSize: 100 });
  return { ...wh(row), machines: machines.items };
}

async function assertWhCodeFree(code, exceptId = 0) {
  const [dup] = await query('SELECT id FROM warehouses WHERE code = ? AND id <> ?', [code, exceptId]);
  if (dup) throw new ApiError(409, `Warehouse code ${code} is already used`, { code: 'Already used' });
}

export async function createWarehouse(body, req) {
  const d = validate(body, WH_SCHEMA);
  await assertWhCodeFree(d.code);
  const result = await query('INSERT INTO warehouses (code, name, city, address, supervisor_name, plant_manager_name) VALUES (?, ?, ?, ?, ?, ?)',
    [d.code, d.name, d.city, d.address, d.supervisor_name ?? null, d.plant_manager_name ?? null]);
  await writeAudit({ actorId: req.user.id, actorName: req.user.name, action: 'WAREHOUSE_CREATED', entityType: 'warehouse', entityId: result.insertId, newValue: JSON.stringify(d) });
  return getWarehouse(result.insertId);
}

export async function updateWarehouse(id, body, req) {
  const before = await getWarehouse(id);
  const d = validate(body, WH_SCHEMA);
  await assertWhCodeFree(d.code, id);
  await query('UPDATE warehouses SET code = ?, name = ?, city = ?, address = ?, supervisor_name = ?, plant_manager_name = ? WHERE id = ?',
    [d.code, d.name, d.city, d.address, d.supervisor_name ?? null, d.plant_manager_name ?? null, id]);
  await writeAudit({
    actorId: req.user.id, actorName: req.user.name, action: 'WAREHOUSE_UPDATED', entityType: 'warehouse', entityId: id,
    previousValue: JSON.stringify({ code: before.code, name: before.name, city: before.city, address: before.address, supervisor_name: before.supervisor_name, plant_manager_name: before.plant_manager_name }), newValue: JSON.stringify(d),
  });
  return getWarehouse(id);
}

export async function setWarehouseStatus(id, body, req) {
  const { is_active: isActive } = validate(body, { is_active: { type: 'bool', required: true, label: 'Status' } });
  const before = await getWarehouse(id);
  await query('UPDATE warehouses SET is_active = ? WHERE id = ?', [isActive ? 1 : 0, id]);
  await writeAudit({ actorId: req.user.id, actorName: req.user.name, action: isActive ? 'WAREHOUSE_ACTIVATED' : 'WAREHOUSE_DEACTIVATED', entityType: 'warehouse', entityId: id, previousValue: String(before.is_active), newValue: String(isActive) });
  return getWarehouse(id);
}

/* ------------------------------- Machines ------------------------------- */

const M_FROM = 'FROM machines m JOIN warehouses w ON w.id = m.warehouse_id';
const M_SELECT = `SELECT m.id, m.code, m.name, m.machine_type, m.capacity_kg_per_hr, m.warehouse_id,
                         w.code AS warehouse_code, w.name AS warehouse_name, m.is_active, m.created_at, m.updated_at,
                         (SELECT d.id FROM machine_downtimes d WHERE d.machine_id = m.id AND d.status = 'ACTIVE' LIMIT 1) AS active_downtime_id
                    ${M_FROM}`;

const M_SCHEMA = {
  code: { type: 'string', required: true, max: 20, uppercase: true, pattern: /^[A-Z0-9-]+$/, patternMessage: 'Code can only use letters, numbers and -', label: 'Machine code' },
  name: { type: 'string', required: true, max: 100, label: 'Machine name' },
  warehouse_id: { type: 'id', required: true, label: 'Warehouse' },
  machine_type: { type: 'string', max: 60, label: 'Machine type' },
  capacity_kg_per_hr: { type: 'number', gt: 0, max: 1_000_000, decimals: 2, label: 'Capacity (kg/hr)' },
};

const machine = (r) => r && { ...r, is_active: !!r.is_active };

export async function listMachines(q) {
  const where = [];
  const params = [];
  addSearch(where, params, q.search, ['m.code', 'm.name', 'm.machine_type']);
  if (q.warehouse_id) { where.push('m.warehouse_id = ?'); params.push(Number(q.warehouse_id)); }
  if (q.status === 'active') where.push('m.is_active = 1');
  if (q.status === 'inactive') where.push('m.is_active = 0');
  const result = await pagedQuery({ select: M_SELECT, countFrom: M_FROM, where, params, orderBy: 'w.code ASC, m.code ASC', paging: parsePaging(q) });
  return { ...result, items: result.items.map(machine) };
}

export async function getMachine(id) {
  const [row] = await query(`${M_SELECT} WHERE m.id = ?`, [id]);
  if (!row) throw new ApiError(404, 'Machine not found');
  return machine(row);
}

async function assertMachineFree(d, exceptId = 0) {
  const [dupCode] = await query('SELECT id FROM machines WHERE code = ? AND id <> ?', [d.code, exceptId]);
  if (dupCode) throw new ApiError(409, `Machine code ${d.code} is already used`, { code: 'Already used' });
  const [dupName] = await query('SELECT id FROM machines WHERE warehouse_id = ? AND name = ? AND id <> ?', [d.warehouse_id, d.name, exceptId]);
  if (dupName) throw new ApiError(409, `This warehouse already has a machine named ${d.name}`, { name: 'Name already used in this warehouse' });
}

export async function createMachine(body, req) {
  const d = validate(body, M_SCHEMA);
  const [w] = await query('SELECT id, is_active FROM warehouses WHERE id = ?', [d.warehouse_id]);
  if (!w) throw new ApiError(400, 'Warehouse not found', { warehouse_id: 'Warehouse not found' });
  if (!w.is_active) throw new ApiError(400, 'Cannot add a machine to an inactive warehouse', { warehouse_id: 'Warehouse is inactive' });
  await assertMachineFree(d);
  const result = await query(
    'INSERT INTO machines (warehouse_id, code, name, machine_type, capacity_kg_per_hr) VALUES (?, ?, ?, ?, ?)',
    [d.warehouse_id, d.code, d.name, d.machine_type, d.capacity_kg_per_hr],
  );
  await writeAudit({ actorId: req.user.id, actorName: req.user.name, action: 'MACHINE_CREATED', entityType: 'machine', entityId: result.insertId, newValue: JSON.stringify(d) });
  return getMachine(result.insertId);
}

export async function updateMachine(id, body, req) {
  const before = await getMachine(id);
  const d = validate(body, M_SCHEMA);
  if (d.warehouse_id !== before.warehouse_id) {
    const [[{ n }]] = await Promise.all([query('SELECT COUNT(*) AS n FROM conversions WHERE machine_id = ?', [id])]);
    if (n > 0) throw new ApiError(409, 'This machine already has conversions – it cannot be moved to another warehouse', { warehouse_id: 'Machine has conversions' });
  }
  await assertMachineFree(d, id);
  await query(
    'UPDATE machines SET warehouse_id = ?, code = ?, name = ?, machine_type = ?, capacity_kg_per_hr = ? WHERE id = ?',
    [d.warehouse_id, d.code, d.name, d.machine_type, d.capacity_kg_per_hr, id],
  );
  await writeAudit({
    actorId: req.user.id, actorName: req.user.name, action: 'MACHINE_UPDATED', entityType: 'machine', entityId: id,
    previousValue: JSON.stringify({ code: before.code, name: before.name, warehouse_id: before.warehouse_id, machine_type: before.machine_type, capacity_kg_per_hr: before.capacity_kg_per_hr }),
    newValue: JSON.stringify(d),
  });
  return getMachine(id);
}

export async function setMachineStatus(id, body, req) {
  const { is_active: isActive } = validate(body, { is_active: { type: 'bool', required: true, label: 'Status' } });
  const before = await getMachine(id);
  await query('UPDATE machines SET is_active = ? WHERE id = ?', [isActive ? 1 : 0, id]);
  await writeAudit({ actorId: req.user.id, actorName: req.user.name, action: isActive ? 'MACHINE_ACTIVATED' : 'MACHINE_DEACTIVATED', entityType: 'machine', entityId: id, previousValue: String(before.is_active), newValue: String(isActive) });
  return getMachine(id);
}

/* ---------------------------- Stock by grade ---------------------------- */

/**
 * Stock is CALCULATED, never typed in:
 *   received_qty     = Σ accepted kg on purchase bills
 *   converted_input  = Σ loose kg on conversions that are pending or verified (flagged ones are excluded)
 *   baled_qty        = Σ baled kg on those conversions;  verified_baled_qty = only VERIFIED
 *   available_loose  = received_qty − converted_input
 *   flagged_input    = loose kg on FLAGGED conversions, shown separately until reviewed
 */
export async function stockByGrade(q = {}) {
  const params = [];
  let filter = '';
  if (q.warehouse_id) { filter = ' AND w.id = ?'; params.push(Number(q.warehouse_id)); }
  const rows = await query(
    `SELECT w.id AS warehouse_id, w.code AS warehouse_code, w.name AS warehouse_name,
            g.id AS grade_id, g.code AS grade_code, g.name AS grade_name,
            COALESCE(b.received_qty, 0) AS received_qty,
            COALESCE(c.converted_input, 0) AS converted_input,
            COALESCE(c.baled_qty, 0) AS baled_qty,
            COALESCE(c.verified_baled_qty, 0) AS verified_baled_qty,
            COALESCE(c.flagged_input, 0) AS flagged_input,
            COALESCE(b.received_qty, 0) - COALESCE(c.converted_input, 0) AS available_loose,
            GREATEST(COALESCE(b.last_update, '1970-01-01'), COALESCE(c.last_update, '1970-01-01')) AS last_updated
       FROM warehouses w
       CROSS JOIN material_grades g
       LEFT JOIN (SELECT warehouse_id, grade_id, SUM(accepted_qty) AS received_qty, MAX(updated_at) AS last_update
                    FROM purchase_bills GROUP BY warehouse_id, grade_id) b
              ON b.warehouse_id = w.id AND b.grade_id = g.id
       LEFT JOIN (SELECT warehouse_id, grade_id,
                         SUM(CASE WHEN status <> 'FLAGGED' THEN loose_qty ELSE 0 END) AS converted_input,
                         SUM(CASE WHEN status <> 'FLAGGED' THEN baled_qty ELSE 0 END) AS baled_qty,
                         SUM(CASE WHEN status = 'VERIFIED' THEN baled_qty ELSE 0 END) AS verified_baled_qty,
                         SUM(CASE WHEN status = 'FLAGGED' THEN loose_qty ELSE 0 END) AS flagged_input,
                         MAX(updated_at) AS last_update
                    FROM conversions GROUP BY warehouse_id, grade_id) c
              ON c.warehouse_id = w.id AND c.grade_id = g.id
      WHERE (b.warehouse_id IS NOT NULL OR c.warehouse_id IS NOT NULL)${filter}
      ORDER BY w.code, g.code`,
    params,
  );
  return rows.map((r) => ({ ...r, last_updated: r.last_updated?.startsWith('1970') ? null : r.last_updated }));
}

/* ------------------------------- Lookups -------------------------------- */

/** Active records for form dropdowns (one call for every select on a screen). */
export async function lookups() {
  const [warehouses, grades, machines, vendors] = await Promise.all([
    query('SELECT id, code, name FROM warehouses WHERE is_active = 1 ORDER BY code'),
    query('SELECT id, code, name FROM material_grades WHERE is_active = 1 ORDER BY code'),
    query('SELECT id, code, name, warehouse_id FROM machines WHERE is_active = 1 ORDER BY code'),
    query(`SELECT id, vendor_code AS code, name FROM vendors WHERE status = 'ACTIVE' ORDER BY name`),
  ]);
  return { warehouses, grades, machines, vendors };
}

export const listGrades = () => query('SELECT id, code, name, is_active FROM material_grades ORDER BY code');
