import { query } from '../../config/db.js';
import { ApiError } from '../../utils/http.js';
import { validate } from '../../utils/validate.js';
import { BILL_SCHEMA, checkBillQuantities } from '../purchases/bills.service.js';

/**
 * Zoho Books › Purchases › Bills › Export (CSV). One row per bill LINE ITEM, ~150 columns.
 * Only these columns are used (headers are already snake_cased by the parser):
 *   bill_id, bill_number, bill_date, bill_status, vendor_name ("6S109 KARURAMMAKKANNAN M"),
 *   warehouse_name / branch_name, item_name ("2001-WHITE RECORD"), sku, quantity, usage_unit, rate,
 *   item_type, account
 *
 * Each material line becomes one Claritas bill "<Zoho bill number>/<line>", because FIFO and bale
 * payments work per grade, and one Zoho bill can carry several grades.
 */
export const ZOHO_BILL_REQUIRED = ['bill_id', 'bill_number', 'bill_date', 'bill_status', 'vendor_name', 'item_name', 'quantity', 'rate'];

export const isZohoBillExport = (headers) => ['bill_id', 'bill_number', 'vendor_name', 'item_name', 'quantity', 'rate'].every((h) => headers.includes(h));

/** Zoho bill statuses that still need paying – only these are loaded into the bale-payment flow. */
const PAYABLE = new Set(['OPEN', 'OVERDUE', 'PARTIALLYPAID', 'PARTIALLY_PAID', 'DUE']);
/** Zoho bill statuses that mean Finance has paid (some or all of) the bill in Zoho itself. */
const ZOHO_PAID = new Set(['PAID', 'PARTIALLYPAID', 'PARTIALLY_PAID']);

const clean = (v) => String(v ?? '').trim();
const upper = (v) => clean(v).toUpperCase();

/** "6S109 KARURAMMAKKANNAN M" → { code: "6S109", name: "KARURAMMAKKANNAN M" }; null if there is no code prefix. */
export function splitVendor(vendorName) {
  const m = clean(vendorName).match(/^([A-Z0-9]*\d[A-Z0-9]*)\s+(.+)$/i);
  return m ? { code: m[1].toUpperCase(), name: m[2].trim() } : null;
}

/** "2001-WHITE RECORD" (+ sku "2001") → { code: "2001", name: "WHITE RECORD" } */
export function splitItem(itemName, sku) {
  const s = clean(itemName);
  const code = upper(sku) || upper(s.split('-')[0]);
  const name = s.startsWith(`${clean(sku)}-`) ? s.slice(clean(sku).length + 1).trim() : s.replace(/^[^-]+-/, '').trim();
  return { code, name: name || s };
}

/** "CHEEMASANDRA-BANGALORE" → "CHEEMASAND" (unique, ≤ 10 chars) */
function warehouseCode(name, taken) {
  const base = upper(name).replace(/[^A-Z0-9]/g, '').slice(0, 10) || 'ZOHO';
  let code = base;
  for (let i = 2; taken.has(code); i += 1) code = `${base.slice(0, 10 - String(i).length)}${i}`;
  taken.add(code);
  return code;
}

async function loadMasters() {
  const [vendors, warehouses, grades] = await Promise.all([
    query('SELECT id, vendor_code, name, status FROM vendors'),
    query('SELECT id, code, name, zoho_name, is_active FROM warehouses'),
    query('SELECT id, code, name, is_active FROM material_grades'),
  ]);
  const whByName = new Map();
  for (const w of warehouses) {
    whByName.set(upper(w.name), w);
    if (w.zoho_name) whByName.set(upper(w.zoho_name), w);
  }
  return {
    vendors: new Map(vendors.map((v) => [upper(v.vendor_code), v])),
    whByName,
    whCodes: new Set(warehouses.map((w) => upper(w.code))),
    grades: new Map(grades.map((g) => [upper(g.code), g])),
  };
}

/**
 * Validates a Zoho bill export. Returns { results, summary } where each result is
 * { row_no, status: VALID|INVALID|DUPLICATE|SKIPPED, errors[], raw, data }.
 * Unknown vendors / warehouses / items are not errors: Zoho is the master, they are created on import.
 * `existingBillNos` is a Map of Claritas bill_no → zoho_status for bills already loaded.
 */
export async function validateZohoBillRows(rows, existingBillNos) {
  const m = await loadMasters();
  const newVendors = new Map();
  const newWarehouses = new Map();
  const newGrades = new Map();
  const skippedBy = new Map();
  const lineNo = new Map();
  const seen = new Set();

  const results = rows.map((raw, i) => {
    const rowNo = i + 1;
    const billNumber = clean(raw.bill_number);
    // Line numbers follow the order in the export, counted per Zoho bill number (all lines, so they stay stable)
    const n = (lineNo.get(billNumber) || 0) + 1;
    lineNo.set(billNumber, n);
    const billNo = `${billNumber}/${n}`;

    const skip = (reason) => {
      skippedBy.set(reason, (skippedBy.get(reason) || 0) + 1);
      return { row_no: rowNo, status: 'SKIPPED', errors: [reason], raw, data: null };
    };
    const account = clean(raw.account);
    if (clean(raw.item_type) && clean(raw.item_type).toLowerCase() !== 'goods') return skip(`Not a material line (${account || raw.item_type})`);
    if (account && account.toLowerCase() !== 'inventory asset') return skip(`Not a material line (${account})`);
    if (!clean(raw.item_name)) return skip('Not a material line (no item)');
    const vendorParts = splitVendor(raw.vendor_name);
    if (!vendorParts || /GODOWN/i.test(raw.vendor_name)) return skip('Internal godown transfer');
    const zStatus = upper(raw.bill_status).replace(/\s+/g, '');
    // Loophole: a bill already in Claritas that Finance has since paid directly in Zoho Books.
    // It must be recorded, or a later FIFO run would pay the vendor a second time.
    if (existingBillNos.has(billNo) && ZOHO_PAID.has(zStatus)) {
      const known = upper(existingBillNos.get(billNo)).replace(/[\s_]+/g, '');
      if (known === zStatus.replace(/_/g, '') || known === 'PAID') {
        return { row_no: rowNo, status: 'DUPLICATE', errors: [`Bill ${billNo} is already in Claritas (Zoho payment already recorded)`], raw, data: null };
      }
      if (seen.has(billNo)) return { row_no: rowNo, status: 'DUPLICATE', errors: [`Bill ${billNo} appears twice in this file`], raw, data: null };
      seen.add(billNo);
      return {
        row_no: rowNo, status: 'VALID', raw,
        errors: [`Paid directly in Zoho Books (${clean(raw.bill_status)}) – will be recorded so it is not paid again`],
        data: { action: 'ZOHO_PAID', bill_no: billNo, zoho_status: clean(raw.bill_status).slice(0, 20) },
      };
    }
    if (zStatus === 'PAID') return skip('Already paid in Zoho Books');
    if (!PAYABLE.has(zStatus)) return skip(`Bill is ${clean(raw.bill_status) || 'without status'} in Zoho Books`);

    const errors = [];
    const unit = clean(raw.usage_unit).toLowerCase();
    if (unit && unit !== 'kg' && unit !== 'kgs') errors.push(`Quantity unit is "${raw.usage_unit}" – only kg can be loaded`);

    // Vendor
    let vendorId = 0;
    const v = m.vendors.get(vendorParts.code);
    if (v) {
      if (v.status !== 'ACTIVE') errors.push(`Vendor ${vendorParts.code} is ${String(v.status).toLowerCase()} in Claritas`);
      else vendorId = v.id;
    } else {
      newVendors.set(vendorParts.code, vendorParts.name.slice(0, 160));
    }

    // Warehouse (Zoho warehouse, else branch)
    const whName = clean(raw.warehouse_name) || clean(raw.branch_name);
    let warehouseId = 0;
    if (!whName) errors.push('Warehouse is empty in Zoho');
    else {
      const w = m.whByName.get(upper(whName));
      if (w) {
        if (!w.is_active) errors.push(`Warehouse ${w.code} (${whName}) is inactive`);
        else warehouseId = w.id;
      } else if (!newWarehouses.has(upper(whName))) {
        newWarehouses.set(upper(whName), { code: warehouseCode(whName, m.whCodes), name: whName.slice(0, 100) });
      }
    }

    // Material grade = Zoho item (SKU)
    const item = splitItem(raw.item_name, raw.sku);
    let gradeId = 0;
    if (!item.code || item.code.length > 10) errors.push(`Item "${raw.item_name}" has no usable item code (SKU)`);
    else {
      const g = m.grades.get(item.code);
      if (g) {
        if (!g.is_active) errors.push(`Item ${item.code} is inactive in Claritas`);
        else gradeId = g.id;
      } else {
        newGrades.set(item.code, item.name.slice(0, 100));
      }
    }

    let data = null;
    try {
      const d = validate({
        bill_no: billNo, bill_date: clean(raw.bill_date),
        vendor_id: vendorId || 1, warehouse_id: warehouseId || 1, grade_id: gradeId || 1, // placeholders: real ids are set on import
        received_qty: clean(raw.quantity), rejected_qty: 0, rate_per_kg: clean(raw.rate),
        remarks: `Zoho bill ${billNumber} · ${clean(raw.item_name)}`.slice(0, 255),
      }, BILL_SCHEMA);
      checkBillQuantities(d);
      data = {
        ...d,
        vendor_id: vendorId || null, vendor_code: vendorParts.code,
        warehouse_id: warehouseId || null, warehouse_name: whName,
        grade_id: gradeId || null, grade_code: item.code,
        zoho_bill_id: clean(raw.bill_id).slice(0, 40), zoho_bill_number: billNumber.slice(0, 64), zoho_status: clean(raw.bill_status).slice(0, 20),
      };
    } catch (err) {
      if (!(err instanceof ApiError)) throw err;
      const details = err.details ? Object.values(err.details) : [];
      errors.push(...(details.length > 1 ? details : [err.message]));
    }
    if (errors.length) return { row_no: rowNo, status: 'INVALID', errors, raw, data: null };

    if (existingBillNos.has(billNo)) return { row_no: rowNo, status: 'DUPLICATE', errors: [`Bill ${billNo} is already in Claritas`], raw, data: null };
    if (seen.has(billNo)) return { row_no: rowNo, status: 'DUPLICATE', errors: [`Bill ${billNo} appears twice in this file`], raw, data: null };
    seen.add(billNo);
    return { row_no: rowNo, status: 'VALID', errors: [], raw, data };
  });

  return {
    results,
    summary: {
      skippedBy: Object.fromEntries(skippedBy),
      newVendors: Object.fromEntries(newVendors),
      newWarehouses: [...newWarehouses.values()],
      newGrades: Object.fromEntries(newGrades),
    },
  };
}

/** The Claritas bill numbers a Zoho export would produce, for the duplicate lookup. */
export function zohoBillNumbers(rows) {
  const lineNo = new Map();
  return rows.map((raw) => {
    const b = clean(raw.bill_number);
    const n = (lineNo.get(b) || 0) + 1;
    lineNo.set(b, n);
    return `${b}/${n}`;
  });
}

export function describeZohoSummary(results, summary) {
  const count = (s) => results.filter((r) => r.status === s).length;
  const paidInZoho = results.filter((r) => r.status === 'VALID' && r.data?.action === 'ZOHO_PAID').length;
  const parts = [`Zoho Books bill export: ${count('VALID') - paidInZoho} material line(s) ready to load as bills`];
  if (paidInZoho) parts.push(`${paidInZoho} bill line(s) already in Claritas were paid directly in Zoho Books (outside bale-based FIFO) – they will be recorded so they are not paid twice`);
  // Group "Not a material line (Freight Charges)" etc. into one figure; row-level reasons keep the detail
  const groups = new Map();
  for (const [k, v] of Object.entries(summary.skippedBy)) {
    const g = k.startsWith('Not a material line') ? 'service / expense lines' : k.toLowerCase();
    groups.set(g, (groups.get(g) || 0) + v);
  }
  const skipped = [...groups].map(([k, v]) => `${v} ${k}`);
  if (skipped.length) parts.push(`skipped ${skipped.join(', ')}`);
  const created = [];
  const nv = Object.keys(summary.newVendors).length;
  if (nv) created.push(`${nv} vendor(s)`);
  if (summary.newWarehouses.length) created.push(`${summary.newWarehouses.length} warehouse(s): ${summary.newWarehouses.map((w) => `${w.name} → ${w.code}`).join(', ')}`);
  const ng = Object.keys(summary.newGrades).length;
  if (ng) created.push(`${ng} item(s)/grade(s): ${Object.keys(summary.newGrades).join(', ')}`);
  if (created.length) parts.push(`new from Zoho, created on import: ${created.join('; ')}`);
  return `${parts.join('. ')}.`.slice(0, 1000);
}

/**
 * Inside the import transaction: create the vendors / warehouses / grades the valid rows need,
 * then return the rows' data with real ids filled in.
 */
export async function createZohoMasters(conn, validRows) {
  const [[vendors], [warehouses], [grades]] = await Promise.all([
    conn.query('SELECT id, vendor_code FROM vendors'),
    conn.query('SELECT id, code, name, zoho_name FROM warehouses'),
    conn.query('SELECT id, code FROM material_grades'),
  ]);
  const vId = new Map(vendors.map((v) => [upper(v.vendor_code), v.id]));
  const gId = new Map(grades.map((g) => [upper(g.code), g.id]));
  const wId = new Map();
  for (const w of warehouses) { wId.set(upper(w.name), w.id); if (w.zoho_name) wId.set(upper(w.zoho_name), w.id); }
  const whCodes = new Set(warehouses.map((w) => upper(w.code)));
  const created = { vendors: 0, warehouses: 0, grades: 0 };

  for (const r of validRows) {
    const d = r.data;
    if (!d.vendor_id) {
      if (!vId.has(d.vendor_code)) {
        const parts = splitVendor(r.raw.vendor_name);
        const [res] = await conn.execute(`INSERT INTO vendors (vendor_code, name, status) VALUES (?, ?, 'ACTIVE')`, [d.vendor_code, parts.name.slice(0, 160)]);
        vId.set(d.vendor_code, res.insertId);
        created.vendors += 1;
      }
      d.vendor_id = vId.get(d.vendor_code);
    }
    if (!d.warehouse_id) {
      const key = upper(d.warehouse_name);
      if (!wId.has(key)) {
        const [res] = await conn.execute('INSERT INTO warehouses (code, name, zoho_name, is_active) VALUES (?, ?, ?, 1)',
          [warehouseCode(d.warehouse_name, whCodes), d.warehouse_name.slice(0, 100), d.warehouse_name.slice(0, 100)]);
        wId.set(key, res.insertId);
        created.warehouses += 1;
      }
      d.warehouse_id = wId.get(key);
    }
    if (!d.grade_id) {
      if (!gId.has(d.grade_code)) {
        const item = splitItem(r.raw.item_name, r.raw.sku);
        const [res] = await conn.execute('INSERT INTO material_grades (code, name, is_active) VALUES (?, ?, 1)', [d.grade_code, item.name.slice(0, 100)]);
        gId.set(d.grade_code, res.insertId);
        created.grades += 1;
      }
      d.grade_id = gId.get(d.grade_code);
    }
  }
  return created;
}
