import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { query } from '../../config/db.js';
import { ApiError } from '../../utils/http.js';
import { addSearch, pagedQuery, parsePaging } from '../../utils/paging.js';
import { withTransaction } from '../../utils/tx.js';
import { writeAudit } from '../audit/audit.service.js';
import { createAlert } from '../system/agent-activity.service.js';
import { onConversionPosted } from '../inventory/conversion-monitor.service.js';

/** Audit actor for a person or for the Report Intake agent (req.user.agent) */
const actorOf = (req) => ({ actorType: req.user?.agent ? 'AGENT' : 'USER', actorId: req.user?.id ?? null, actorName: req.user?.name || 'Report Intake Agent' });
const SOURCE_BY_TYPE = { PURCHASE: 'ZOHO_BOOKS', CONVERSION: 'ZOHO_INVENTORY', QUALITY: 'ZOHO_INVENTORY' };
import { parseReportFile } from './report-parsers.js';
import { REPORT_TYPES, checkHeaders, typeFromDb, validateRows } from './report-validators.js';
import { createZohoMasters } from './zoho-bill-export.js';
import { syncZohoPaidBill } from '../bale-payments/shared/zoho-paid.js';
import { auditBillChanges, refreshBillStatuses } from '../bale-payments/shared/bill-state.js';

/** Uploaded files are kept on disk (server/uploads/reports, git-ignored) so the original can be downloaded later. */
export const UPLOAD_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../uploads/reports');
// No file-size or row-count limit on report uploads (large Zoho exports are allowed).

const FROM = 'FROM uploaded_reports r LEFT JOIN users u ON u.id = r.uploaded_by';
const SELECT = `SELECT r.id, r.file_name, r.report_type, r.source, r.file_size, r.report_date,
                       r.total_rows, r.valid_rows, r.rejected_rows AS invalid_rows, r.duplicate_rows, r.skipped_rows, r.source_format, r.loaded_rows AS imported_rows,
                       r.status, r.validation_note, r.uploaded_by, u.name AS uploaded_by_name, r.uploaded_at, r.processed_at
                  ${FROM}`;

const withType = (r) => r && { ...r, type: typeFromDb(r.report_type) };

export async function listReports(q) {
  const where = [];
  const params = [];
  addSearch(where, params, q.search, ['r.file_name']);
  if (q.type && REPORT_TYPES[String(q.type).toUpperCase()]) { where.push('r.report_type = ?'); params.push(REPORT_TYPES[String(q.type).toUpperCase()].dbType); }
  if (q.status) { where.push('r.status = ?'); params.push(String(q.status).toUpperCase()); }
  const result = await pagedQuery({ select: SELECT, countFrom: FROM, where, params, orderBy: 'r.uploaded_at DESC, r.id DESC', paging: parsePaging(q) });
  return { ...result, items: result.items.map(withType) };
}

export async function getReport(id) {
  const [row] = await query(`${SELECT} WHERE r.id = ?`, [id]);
  if (!row) throw new ApiError(404, 'Report not found');
  return withType(row);
}

export async function getReportRows(id, q = {}) {
  await getReport(id);
  const where = ['report_id = ?'];
  const params = [id];
  if (q.status) { where.push('status = ?'); params.push(String(q.status).toUpperCase()); }
  const result = await pagedQuery({
    select: 'SELECT id, row_no, status, errors, raw_data, entity_id FROM uploaded_report_rows',
    countFrom: 'FROM uploaded_report_rows', where, params, orderBy: 'row_no ASC', paging: parsePaging({ ...q, pageSize: q.pageSize || 50 }),
  });
  return {
    ...result,
    items: result.items.map((r) => ({ ...r, errors: r.errors ? JSON.parse(r.errors) : [], raw_data: JSON.parse(r.raw_data) })),
  };
}

export async function getReportFile(id) {
  const [row] = await query('SELECT file_name, stored_path FROM uploaded_reports WHERE id = ?', [id]);
  if (!row) throw new ApiError(404, 'Report not found');
  if (!row.stored_path) throw new ApiError(404, 'The original file is not stored for this report');
  const full = path.join(UPLOAD_DIR, path.basename(row.stored_path));
  try {
    await fs.access(full);
  } catch {
    throw new ApiError(404, 'The original file is no longer on the server');
  }
  return { path: full, name: row.file_name };
}

export function templateCsv(type) {
  const t = REPORT_TYPES[String(type).toUpperCase()];
  if (!t) throw new ApiError(404, 'Unknown report type');
  return { name: `${String(type).toLowerCase()}-template.csv`, body: `${t.columns.join(',')}\n${t.example.join(',')}\n` };
}

/**
 * Step 1 – store the file and register it. Rejects a byte-identical file that was uploaded before.
 * Validation runs straight away so the user sees results immediately.
 */
export async function uploadReport(file, body, req) {
  if (!file) throw new ApiError(400, 'Choose a CSV file to upload', { file: 'File is required' });
  const type = String(body?.report_type || '').toUpperCase();
  if (!REPORT_TYPES[type]) throw new ApiError(400, 'Choose a report type: PURCHASE, CONVERSION or QUALITY', { report_type: 'Report type is required' });

  const hash = crypto.createHash('sha256').update(file.buffer).digest('hex');
  const [dup] = await query('SELECT id, file_name, uploaded_at FROM uploaded_reports WHERE file_hash = ?', [hash]);
  if (dup) {
    throw new ApiError(409, `This exact file was already uploaded as "${dup.file_name}" on ${String(dup.uploaded_at).slice(0, 16)} (report #${dup.id}). It will not be imported twice.`, { report_id: dup.id });
  }

  await fs.mkdir(UPLOAD_DIR, { recursive: true });
  const storedName = `${hash}.csv`;
  await fs.writeFile(path.join(UPLOAD_DIR, storedName), file.buffer);

  const safeName = path.basename(file.originalname).slice(0, 200);
  const result = await query(
    `INSERT INTO uploaded_reports (file_name, report_type, source, file_hash, stored_path, file_size, status, uploaded_by)
     VALUES (?, ?, ?, ?, ?, ?, 'UPLOADED', ?)`,
    [safeName, REPORT_TYPES[type].dbType, req.user?.agent ? SOURCE_BY_TYPE[type] : 'MANUAL_UPLOAD', hash, storedName, file.size, req.user?.id ?? null],
  );
  await writeAudit({ ...actorOf(req), action: 'REPORT_UPLOADED', entityType: 'uploaded_report', entityId: result.insertId, newValue: JSON.stringify({ file: safeName, type }) });
  return validateReport(result.insertId, req, { audit: false });
}

/**
 * Step 2 – (re)validate every row and store row-level results.
 * Can be re-run, e.g. after adding a missing vendor, until the report has been imported.
 */
export async function validateReport(id, req, { audit = true } = {}) {
  const report = await getReport(id);
  if (['PROCESSED', 'PARTIALLY_PROCESSED'].includes(report.status)) throw new ApiError(409, 'This report has already been imported');
  if (!report.type) throw new ApiError(400, 'This report type cannot be validated');

  const { path: filePath } = await getReportFile(id);
  await query(`UPDATE uploaded_reports SET status = 'VALIDATING' WHERE id = ?`, [id]);

  let note = null;
  let results = [];
  try {
    const { headers, rows } = await parseReportFile(filePath);
    note = !rows.length ? 'The file has no data rows' : checkHeaders(report.type, headers);
    if (!note) results = await validateRows(report.type, rows);
  } catch (err) {
    if (!(err instanceof ApiError)) {
      // Never leave a report stuck in VALIDATING (it would also block re-uploading the same file)
      await query(`UPDATE uploaded_reports SET status = 'VALIDATION_FAILED', validation_note = ? WHERE id = ?`, [`Validation stopped: ${err.message}`.slice(0, 500), id]);
      throw err;
    }
    note = err.message;
  }

  const count = (s) => results.filter((r) => r.status === s).length;
  const valid = count('VALID');
  const status = note || valid === 0 ? 'VALIDATION_FAILED' : 'VALIDATED';
  if (!note && valid === 0) note = results.note ? `${results.note} Nothing can be imported.` : 'No row passed validation – nothing can be imported';
  if (!note && results.note) note = results.note;

  await withTransaction(async (conn) => {
    await conn.execute('DELETE FROM uploaded_report_rows WHERE report_id = ?', [id]);
    for (let i = 0; i < results.length; i += 500) {
      const chunk = results.slice(i, i + 500);
      await conn.query(
        'INSERT INTO uploaded_report_rows (report_id, row_no, status, errors, raw_data) VALUES ?',
        [chunk.map((r) => [id, r.row_no, r.status, r.errors.length ? JSON.stringify(r.errors) : null, JSON.stringify(r.raw)])],
      );
    }
    await conn.execute(
      `UPDATE uploaded_reports SET status = ?, total_rows = ?, valid_rows = ?, rejected_rows = ?, duplicate_rows = ?, skipped_rows = ?, source_format = ?, validation_note = ? WHERE id = ?`,
      [status, results.length, valid, count('INVALID'), count('DUPLICATE'), count('SKIPPED'), results.format || null, note, id],
    );
  });

  // FR-2 / AC-9: a malformed report alerts a person and loads nothing wrong
  if (status === 'VALIDATION_FAILED' || count('INVALID') > 0) {
    await createAlert({
      level: status === 'VALIDATION_FAILED' ? 'CRITICAL' : 'WARNING', alertType: 'REPORT_VALIDATION', targetRole: 'MANAGEMENT',
      message: `Report #${id} "${report.file_name}" ${status === 'VALIDATION_FAILED' ? 'failed validation' : `has ${count('INVALID')} invalid row(s)`}: ${note || 'see Documents › Uploaded Reports'}. Nothing invalid was loaded – please fix and re-upload.`,
    });
  }

  if (audit) {
    await writeAudit({ ...actorOf(req), action: 'REPORT_VALIDATED', entityType: 'uploaded_report', entityId: id, newValue: JSON.stringify({ status, total: results.length, valid, invalid: count('INVALID'), duplicate: count('DUPLICATE') }) });
  }
  return getReport(id);
}

/**
 * Step 3 – load VALID rows into purchase_bills / conversions in ONE transaction.
 * Rows are re-validated first (the database may have changed since validation), so a row that
 * became a duplicate in the meantime is skipped, never inserted twice. Invalid rows are never inserted.
 */
export async function importReport(id, req) {
  const report = await getReport(id);
  if (['PROCESSED', 'PARTIALLY_PROCESSED'].includes(report.status)) throw new ApiError(409, 'This report has already been imported');
  if (report.status !== 'VALIDATED') throw new ApiError(409, 'Validate the report first – only validated reports can be imported');

  const { path: filePath } = await getReportFile(id);
  const { rows } = await parseReportFile(filePath);
  const results = await validateRows(report.type, rows);
  const valid = results.filter((r) => r.status === 'VALID');
  if (!valid.length) throw new ApiError(409, 'No valid rows left to import – re-run validation to see why');

  const zohoPaid = [];
  let statusChanges = [];
  const imported = await withTransaction(async (conn) => {
    await conn.execute('DELETE FROM uploaded_report_rows WHERE report_id = ?', [id]);
    // Zoho Books export: vendors / warehouses / items new in Zoho are created first
    if (report.type === 'PURCHASE' && results.format === 'ZOHO_BOOKS_BILLS') await createZohoMasters(conn, valid.filter((r) => r.data.action !== 'ZOHO_PAID'));
    let n = 0;
    for (const r of results) {
      let entityId = null;
      if (r.status === 'VALID') {
        const d = r.data;
        if (report.type === 'QUALITY') {
          await conn.execute('UPDATE purchase_bills SET quality_deduction_pct = ?, inferior_flag = ?, quality_report_id = ? WHERE id = ?',
            [d.deduction_pct, d.inferior_flag, id, d.bill_id]);
          // BR-4: lines not yet approved are recalculated so the deduction applies before the amount is set
          await conn.execute(
            `UPDATE payments SET quality_deduction = ROUND(gross_amount * ? / 100, 2),
                    amount = GREATEST(0, ROUND(gross_amount - ROUND(gross_amount * ? / 100, 2) - netted_amount, 2))
              WHERE bill_id = ? AND status = 'PENDING_APPROVAL' AND gross_amount IS NOT NULL`,
            [d.deduction_pct, d.deduction_pct, d.bill_id]);
          entityId = d.bill_id;
        } else if (report.type === 'PURCHASE' && d.action === 'ZOHO_PAID') {
          const s = await syncZohoPaidBill(conn, { billNo: d.bill_no, zohoStatus: d.zoho_status, reportId: id });
          if (s) { zohoPaid.push(s); entityId = s.billId; }
        } else if (report.type === 'PURCHASE') {
          const [res] = await conn.execute(
            `INSERT INTO purchase_bills (bill_no, bill_date, vendor_id, warehouse_id, grade_id, received_qty, rejected_qty, rate_per_kg, remarks, report_id, zoho_bill_id, zoho_bill_number, zoho_status)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [d.bill_no, d.bill_date, d.vendor_id, d.warehouse_id, d.grade_id, d.received_qty, d.rejected_qty, d.rate_per_kg, d.remarks, id, d.zoho_bill_id ?? null, d.zoho_bill_number ?? null, d.zoho_status ?? null],
          );
          entityId = res.insertId;
        } else {
          const [res] = await conn.execute(
            `INSERT INTO conversions (conversion_no, conversion_date, warehouse_id, machine_id, grade_id, loose_qty, baled_qty, operator_name, note, recorded_by, report_id, status)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'PENDING_VERIFICATION')`,
            [d.conversion_no, d.conversion_date, d.warehouse_id, d.machine_id, d.grade_id, d.loose_qty, d.baled_qty, d.operator_name, d.note, req.user?.id ?? null, id],
          );
          entityId = res.insertId;
          await conn.execute(`INSERT INTO conversion_verifications (conversion_id, action, note, acted_by) VALUES (?, 'SUBMITTED', ?, ?)`,
            [entityId, `Imported from report #${id}`, req.user?.id ?? null]);
        }
        n += 1;
      }
      await conn.execute(
        'INSERT INTO uploaded_report_rows (report_id, row_no, status, errors, raw_data, entity_id) VALUES (?, ?, ?, ?, ?, ?)',
        [id, r.row_no, r.status === 'VALID' ? 'IMPORTED' : r.status, r.errors.length ? JSON.stringify(r.errors) : null, JSON.stringify(r.raw), entityId],
      );
    }
    if (zohoPaid.length) statusChanges = await refreshBillStatuses(conn, zohoPaid.map((s) => s.billId));
    const count = (s) => results.filter((x) => x.status === s).length;
    await conn.execute(
      `UPDATE uploaded_reports SET status = ?, total_rows = ?, valid_rows = ?, rejected_rows = ?, duplicate_rows = ?, loaded_rows = ?, processed_at = NOW() WHERE id = ?`,
      [n === results.length - count('SKIPPED') ? 'PROCESSED' : 'PARTIALLY_PROCESSED', results.length, n, count('INVALID'), count('DUPLICATE'), n, id],
    );
    return n;
  });

  await writeAudit({ ...actorOf(req), action: 'REPORT_IMPORTED', entityType: 'uploaded_report', entityId: id, newValue: JSON.stringify({ imported, skipped: results.length - imported }) });
  // Bills paid directly in Zoho Books, outside bale-based FIFO: every one is logged and raised to a person
  await auditBillChanges(statusChanges, req.user);
  for (const s of zohoPaid) {
    await writeAudit({ ...actorOf(req), action: 'ZOHO_DIRECT_PAYMENT', entityType: 'purchase_bill', entityId: s.billId, newValue: JSON.stringify({ ...s, reportId: id }) });
    await createAlert({
      level: 'CRITICAL', alertType: 'PAID_OUTSIDE_FIFO', targetRole: 'MANAGEMENT', warehouseId: s.warehouseId,
      message: s.kind === 'PAID'
        ? `Bill ${s.billNo} was paid directly in Zoho Books, outside bale-based FIFO (report #${id}). Recorded ${s.directKg} kg as paid${s.paymentRef ? ` (${s.paymentRef})` : ''}${s.rejected.length ? `; rejected Claritas payment(s) ${s.rejected.join(', ')} so it is not paid twice` : ''}.`
        : `Bill ${s.billNo} is partly paid directly in Zoho Books, outside bale-based FIFO (report #${id}). It is blocked${s.exceptionNo ? ` by exception ${s.exceptionNo}` : ''} until an approver checks it.`,
    });
  }
  if (report.type === 'CONVERSION') {
    const days = new Set(valid.map((r) => `${r.data.warehouse_id}|${r.data.conversion_date}`));
    for (const k of days) { const [w, d] = k.split('|'); await onConversionPosted(Number(w), d, req.user); }
  }
  return getReport(id);
}
