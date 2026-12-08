import { query } from '../../config/db.js';
import { ApiError } from '../../utils/http.js';
import { addSearch, pagedQuery, parsePaging, parseSort } from '../../utils/paging.js';
import { validate } from '../../utils/validate.js';
import { writeAudit } from '../audit/audit.service.js';

const FROM = `FROM vendors v
              LEFT JOIN material_grades g ON g.id = v.grade_id
              LEFT JOIN warehouses w ON w.id = v.warehouse_id`;

const SELECT = `SELECT v.id, v.vendor_code, v.name, v.contact_person, v.phone, v.email, v.address, v.gst_number,
                       v.grade_id, g.code AS grade_code, g.name AS grade_name,
                       v.warehouse_id, w.code AS warehouse_code, w.name AS warehouse_name,
                       v.status, v.zoho_contact_id, v.created_at, v.updated_at,
                       (SELECT COUNT(*) FROM purchase_bills b WHERE b.vendor_id = v.id) AS bill_count,
                       (SELECT COALESCE(SUM(b.total_amount), 0) FROM purchase_bills b WHERE b.vendor_id = v.id) AS billed_amount
                  ${FROM}`;

const SCHEMA = {
  vendor_code: { type: 'string', required: true, max: 20, uppercase: true, pattern: /^[A-Z0-9-]+$/, patternMessage: 'Vendor code can only use letters, numbers and -', label: 'Vendor code' },
  name: { type: 'string', required: true, max: 160, label: 'Vendor name' },
  contact_person: { type: 'string', max: 120, label: 'Contact person' },
  phone: { type: 'phone', label: 'Phone number' },
  email: { type: 'email', label: 'Email' },
  address: { type: 'string', max: 255, label: 'Address' },
  gst_number: { type: 'gstin', label: 'GST number' },
  grade_id: { type: 'id', label: 'Default grade' },
  warehouse_id: { type: 'id', label: 'Default warehouse' },
};

export async function listVendors(q) {
  const where = [];
  const params = [];
  addSearch(where, params, q.search, ['v.name', 'v.vendor_code', 'v.phone', 'v.contact_person']);
  if (q.status) { where.push('v.status = ?'); params.push(String(q.status).toUpperCase()); }
  if (q.warehouse_id) { where.push('v.warehouse_id = ?'); params.push(Number(q.warehouse_id)); }
  if (q.grade_id) { where.push('v.grade_id = ?'); params.push(Number(q.grade_id)); }
  return pagedQuery({
    select: SELECT, countFrom: FROM, where, params,
    orderBy: parseSort(q, { name: 'v.name', vendor_code: 'v.vendor_code', created_at: 'v.created_at' }, 'v.name ASC'),
    paging: parsePaging(q),
  });
}

export async function getVendor(id) {
  const [row] = await query(`${SELECT} WHERE v.id = ?`, [id]);
  if (!row) throw new ApiError(404, 'Vendor not found');
  return row;
}

async function assertCodeFree(code, exceptId = 0) {
  const [dup] = await query('SELECT id FROM vendors WHERE vendor_code = ? AND id <> ?', [code, exceptId]);
  if (dup) throw new ApiError(409, `Vendor code ${code} is already used`, { vendor_code: 'Already used by another vendor' });
}

const auditFields = (v) => JSON.stringify({
  vendor_code: v.vendor_code, name: v.name, contact_person: v.contact_person, phone: v.phone, email: v.email,
  address: v.address, gst_number: v.gst_number, grade_id: v.grade_id, warehouse_id: v.warehouse_id, status: v.status,
});

export async function createVendor(body, req) {
  const d = validate(body, SCHEMA);
  await assertCodeFree(d.vendor_code);
  const result = await query(
    `INSERT INTO vendors (vendor_code, name, contact_person, phone, email, address, gst_number, grade_id, warehouse_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [d.vendor_code, d.name, d.contact_person, d.phone, d.email, d.address, d.gst_number, d.grade_id, d.warehouse_id],
  );
  const vendor = await getVendor(result.insertId);
  await writeAudit({ actorId: req.user.id, actorName: req.user.name, action: 'VENDOR_CREATED', entityType: 'vendor', entityId: vendor.id, newValue: auditFields(vendor) });
  return vendor;
}

export async function updateVendor(id, body, req) {
  const before = await getVendor(id);
  const d = validate(body, SCHEMA);
  await assertCodeFree(d.vendor_code, id);
  await query(
    `UPDATE vendors SET vendor_code = ?, name = ?, contact_person = ?, phone = ?, email = ?, address = ?, gst_number = ?,
            grade_id = ?, warehouse_id = ? WHERE id = ?`,
    [d.vendor_code, d.name, d.contact_person, d.phone, d.email, d.address, d.gst_number, d.grade_id, d.warehouse_id, id],
  );
  const after = await getVendor(id);
  await writeAudit({ actorId: req.user.id, actorName: req.user.name, action: 'VENDOR_UPDATED', entityType: 'vendor', entityId: id, previousValue: auditFields(before), newValue: auditFields(after) });
  return after;
}

/** Vendors are never deleted – deactivate instead (keeps bill history intact). */
export async function setVendorStatus(id, body, req) {
  const { status } = validate(body, { status: { type: 'enum', required: true, values: ['ACTIVE', 'INACTIVE'], label: 'Status' } });
  const before = await getVendor(id);
  if (before.status === status) return before;
  await query('UPDATE vendors SET status = ? WHERE id = ?', [status, id]);
  await writeAudit({ actorId: req.user.id, actorName: req.user.name, action: status === 'ACTIVE' ? 'VENDOR_ACTIVATED' : 'VENDOR_DEACTIVATED', entityType: 'vendor', entityId: id, previousValue: before.status, newValue: status });
  return getVendor(id);
}
