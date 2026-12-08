import { query } from '../../config/db.js';
import { ApiError } from '../../utils/http.js';
import { validate } from '../../utils/validate.js';
import { BILL_SCHEMA, checkBillQuantities } from '../purchases/bills.service.js';
import { CONVERSION_SCHEMA, checkConversionQuantities } from '../inventory/assemblies.service.js';
import { referenceMaps } from '../inventory/references.service.js';

/**
 * Column layouts per report type. `required` columns must exist in the header row.
 * Download a ready-made template from GET /api/uploaded-reports/templates/:type
 */
export const REPORT_TYPES = {
  PURCHASE: {
    dbType: 'ZOHO_PURCHASE',
    label: 'Purchase bills',
    columns: ['bill_no', 'bill_date', 'vendor_code', 'warehouse_code', 'grade_code', 'received_qty', 'rejected_qty', 'rate_per_kg', 'remarks'],
    required: ['bill_no', 'bill_date', 'vendor_code', 'warehouse_code', 'grade_code', 'received_qty', 'rate_per_kg'],
    example: ['PB-2026-0101', '2026-12-01', 'V-P', 'WH-01', 'OCC', '1000', '50', '20', ''],
  },
  CONVERSION: {
    dbType: 'CONVERSION',
    label: 'Conversions (assemblies)',
    columns: ['conversion_no', 'conversion_date', 'warehouse_code', 'machine_code', 'grade_code', 'loose_qty', 'baled_qty', 'operator_name', 'remarks'],
    required: ['conversion_no', 'conversion_date', 'warehouse_code', 'machine_code', 'grade_code', 'loose_qty', 'baled_qty', 'operator_name'],
    example: ['CNV-20261202-001', '2026-12-02', 'WH-01', 'WH-01-B1', 'OCC', '10000', '9700', 'Ravi', ''],
  },
};

export const typeFromDb = (dbType) => Object.keys(REPORT_TYPES).find((k) => REPORT_TYPES[k].dbType === dbType) || null;

/** Accepts YYYY-MM-DD, DD-MM-YYYY and DD/MM/YYYY; returns YYYY-MM-DD (or the input unchanged). */
export function normaliseDate(value) {
  const s = String(value || '').trim();
  const dmy = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
  if (dmy) return `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`;
  const ymd = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);
  if (ymd) return `${ymd[1]}-${ymd[2].padStart(2, '0')}-${ymd[3].padStart(2, '0')}`;
  return s;
}

export function checkHeaders(type, headers) {
  const missing = REPORT_TYPES[type].required.filter((c) => !headers.includes(c));
  return missing.length ? `Missing required column(s): ${missing.join(', ')}. Expected: ${REPORT_TYPES[type].columns.join(', ')}` : null;
}

/** Runs the same field rules as the screens, collecting every message instead of stopping at the first. */
function collectErrors(fn) {
  try {
    return { value: fn(), errors: [] };
  } catch (err) {
    if (err instanceof ApiError && err.status === 400) {
      // One problem → the full message ("Rejected quantity cannot exceed…"); several → one per field.
      const details = err.details ? Object.values(err.details) : [];
      return { value: null, errors: details.length > 1 ? details : [err.message] };
    }
    throw err;
  }
}

/**
 * An unknown/inactive code is passed to validate() as id 0, which yields a generic "X is invalid".
 * resolveRef already reported it by name, so drop the generic duplicate.
 */
const withoutRefNoise = (errs) => errs.filter((e) => !/^(Vendor|Warehouse|Material grade|Machine) is invalid$/.test(e));

function resolveRef(map, code, label, errors, { activeKey, activeValue }) {
  const key = String(code || '').trim().toUpperCase();
  if (!key) return null;
  const ref = map.get(key);
  if (!ref) { errors.push(`${label} "${code}" does not exist`); return null; }
  if (ref[activeKey] !== activeValue) { errors.push(`${label} "${code}" is inactive`); return null; }
  return ref;
}

/**
 * Validates every row. Returns rows as { row_no, status: VALID|INVALID|DUPLICATE, errors[], raw, data }
 * where `data` is ready to insert. Duplicates are checked against the database and earlier rows of the same file.
 */
export async function validateRows(type, rows) {
  const refs = await referenceMaps();
  const seen = new Map();
  const results = [];

  let existing;
  if (type === 'PURCHASE') {
    const nos = rows.map((r) => String(r.bill_no || '').trim()).filter(Boolean);
    existing = new Set(nos.length ? (await query(`SELECT bill_no FROM purchase_bills WHERE bill_no IN (${nos.map(() => '?').join(',')})`, nos)).map((r) => r.bill_no) : []);
  } else {
    const nos = rows.map((r) => String(r.conversion_no || '').trim().toUpperCase()).filter(Boolean);
    existing = new Set(nos.length ? (await query(`SELECT conversion_no FROM conversions WHERE conversion_no IN (${nos.map(() => '?').join(',')})`, nos)).map((r) => r.conversion_no) : []);
  }

  rows.forEach((raw, i) => {
    const rowNo = i + 1;
    const errors = [];
    let data = null;
    let key;

    if (type === 'PURCHASE') {
      const vendor = resolveRef(refs.vendors, raw.vendor_code, 'Vendor', errors, { activeKey: 'status', activeValue: 'ACTIVE' });
      const wh = resolveRef(refs.warehouses, raw.warehouse_code, 'Warehouse', errors, { activeKey: 'is_active', activeValue: 1 });
      const grade = resolveRef(refs.grades, raw.grade_code, 'Grade', errors, { activeKey: 'is_active', activeValue: 1 });
      const res = collectErrors(() => {
        const d = validate({
          bill_no: raw.bill_no, bill_date: normaliseDate(raw.bill_date),
          vendor_id: vendor?.id ?? (raw.vendor_code ? 0 : ''), warehouse_id: wh?.id ?? (raw.warehouse_code ? 0 : ''), grade_id: grade?.id ?? (raw.grade_code ? 0 : ''),
          received_qty: raw.received_qty, rejected_qty: raw.rejected_qty, rate_per_kg: raw.rate_per_kg, remarks: raw.remarks,
        }, BILL_SCHEMA);
        checkBillQuantities(d);
        return d;
      });
      errors.push(...withoutRefNoise(res.errors));
      data = res.value;
      key = String(raw.bill_no || '').trim();
    } else {
      const wh = resolveRef(refs.warehouses, raw.warehouse_code, 'Warehouse', errors, { activeKey: 'is_active', activeValue: 1 });
      const machine = resolveRef(refs.machines, raw.machine_code, 'Machine', errors, { activeKey: 'is_active', activeValue: 1 });
      const grade = resolveRef(refs.grades, raw.grade_code, 'Grade', errors, { activeKey: 'is_active', activeValue: 1 });
      if (wh && machine && machine.warehouse_id !== wh.id) errors.push(`Machine "${raw.machine_code}" is not in warehouse "${raw.warehouse_code}"`);
      const res = collectErrors(() => {
        const d = validate({
          conversion_no: raw.conversion_no, conversion_date: normaliseDate(raw.conversion_date),
          warehouse_id: wh?.id ?? (raw.warehouse_code ? 0 : ''), machine_id: machine?.id ?? (raw.machine_code ? 0 : ''), grade_id: grade?.id ?? (raw.grade_code ? 0 : ''),
          loose_qty: raw.loose_qty, baled_qty: raw.baled_qty, operator_name: raw.operator_name, note: raw.remarks,
        }, { ...CONVERSION_SCHEMA, conversion_no: { ...CONVERSION_SCHEMA.conversion_no, required: true } });
        checkConversionQuantities(d);
        return d;
      });
      errors.push(...withoutRefNoise(res.errors));
      data = res.value;
      key = String(raw.conversion_no || '').trim().toUpperCase();
    }

    let status = errors.length ? 'INVALID' : 'VALID';
    if (status === 'VALID' && existing.has(key)) {
      status = 'DUPLICATE';
      errors.push(`${type === 'PURCHASE' ? 'Bill' : 'Conversion'} number ${key} already exists in the system`);
    } else if (status === 'VALID' && seen.has(key)) {
      status = 'DUPLICATE';
      errors.push(`Same number as row ${seen.get(key)} in this file`);
    }
    if (key && !seen.has(key)) seen.set(key, rowNo);
    results.push({ row_no: rowNo, status, errors, raw, data: status === 'VALID' ? data : null });
  });

  return results;
}
