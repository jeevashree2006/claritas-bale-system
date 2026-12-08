import { query } from '../../config/db.js';
import { ApiError } from '../../utils/http.js';

/**
 * Reference checks shared by Bills, Assemblies, Downtime and the CSV import.
 * Each throws a 400 with a field-level message when the reference is missing or inactive.
 * Pass `run` = conn.execute-like function to read inside a transaction.
 */
const one = async (run, sql, params) => {
  if (run) {
    const [rows] = await run(sql, params);
    return rows[0];
  }
  const rows = await query(sql, params);
  return rows[0];
};

export async function requireVendor(id, { activeOnly = true, run } = {}) {
  const v = await one(run, 'SELECT id, vendor_code, name, status FROM vendors WHERE id = ?', [id]);
  if (!v) throw new ApiError(400, 'Vendor not found', { vendor_id: 'Vendor not found' });
  if (activeOnly && v.status !== 'ACTIVE') throw new ApiError(400, `Vendor ${v.name} is inactive`, { vendor_id: 'Vendor is inactive' });
  return v;
}

export async function requireWarehouse(id, { activeOnly = true, run } = {}) {
  const w = await one(run, 'SELECT id, code, name, is_active FROM warehouses WHERE id = ?', [id]);
  if (!w) throw new ApiError(400, 'Warehouse not found', { warehouse_id: 'Warehouse not found' });
  if (activeOnly && !w.is_active) throw new ApiError(400, `Warehouse ${w.code} is inactive`, { warehouse_id: 'Warehouse is inactive' });
  return w;
}

export async function requireGrade(id, { activeOnly = true, run } = {}) {
  const g = await one(run, 'SELECT id, code, name, is_active FROM material_grades WHERE id = ?', [id]);
  if (!g) throw new ApiError(400, 'Material grade not found', { grade_id: 'Grade not found' });
  if (activeOnly && !g.is_active) throw new ApiError(400, `Grade ${g.code} is inactive`, { grade_id: 'Grade is inactive' });
  return g;
}

export async function requireMachine(id, { warehouseId, activeOnly = true, run } = {}) {
  const m = await one(run, 'SELECT id, code, name, warehouse_id, is_active FROM machines WHERE id = ?', [id]);
  if (!m) throw new ApiError(400, 'Machine not found', { machine_id: 'Machine not found' });
  if (activeOnly && !m.is_active) throw new ApiError(400, `Machine ${m.code || m.name} is inactive`, { machine_id: 'Machine is inactive' });
  if (warehouseId && m.warehouse_id !== warehouseId) {
    throw new ApiError(400, 'Machine does not belong to the selected warehouse', { machine_id: 'Machine is in a different warehouse' });
  }
  return m;
}

/** Code → row maps used by the CSV import (one query per table instead of per row). */
export async function referenceMaps() {
  const [vendors, warehouses, grades, machines] = await Promise.all([
    query('SELECT id, vendor_code AS code, name, status FROM vendors'),
    query('SELECT id, code, name, is_active FROM warehouses'),
    query('SELECT id, code, name, is_active FROM material_grades'),
    query('SELECT id, code, name, warehouse_id, is_active FROM machines WHERE code IS NOT NULL'),
  ]);
  const byCode = (rows) => new Map(rows.map((r) => [String(r.code).toUpperCase(), r]));
  return { vendors: byCode(vendors), warehouses: byCode(warehouses), grades: byCode(grades), machines: byCode(machines) };
}
