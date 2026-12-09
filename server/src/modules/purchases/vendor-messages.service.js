import { query } from '../../config/db.js';
import { ApiError } from '../../utils/http.js';
import { writeAudit } from '../audit/audit.service.js';
import { assertAgentEnabled, finishAgentRun, startAgentRun } from '../system/agent-activity.service.js';
import { AGENT, round2 } from '../bale-payments/shared/constants.js';
import { auditActor, paged, parsePaging } from '../bale-payments/shared/db-helpers.js';
import { getStatement, statusAnswer } from './vendor-statement.service.js';

/**
 * Vendor Communication agent (FRD §10): drafts payment and pending-bale messages and status answers.
 * It never sends anything – a person edits, approves and marks a draft as sent (open question 9:
 * drafts only until the client decides otherwise).
 */

const inr = (v) => `₹${Number(round2(v)).toLocaleString('en-IN', { minimumFractionDigits: 2 })}`;
const kgs = (v) => `${Number(round2(v)).toLocaleString('en-IN')} kg`;

/** Creates or refreshes one open draft per vendor and kind (no duplicates while a draft is undecided). */
async function upsertDraft(vendorId, kind, subject, body) {
  const [open] = await query(`SELECT id FROM vendor_messages WHERE vendor_id = ? AND kind = ? AND status = 'DRAFT' LIMIT 1`, [vendorId, kind]);
  if (open) {
    await query('UPDATE vendor_messages SET subject = ?, body = ? WHERE id = ?', [subject, body, open.id]);
    return { id: open.id, refreshed: true };
  }
  const r = await query('INSERT INTO vendor_messages (vendor_id, kind, subject, body) VALUES (?, ?, ?, ?)', [vendorId, kind, subject, body]);
  return { id: r.insertId, refreshed: false };
}

export async function runVendorCommAgent(actor) {
  await assertAgentEnabled(AGENT.VENDOR_COMM, 'vendor message drafting');
  const runId = await startAgentRun(AGENT.VENDOR_COMM);
  try {
    // Payment messages: payments released since the vendor's last PAYMENT message
    const released = await query(
      `SELECT v.id AS vendor_id, v.name, v.contact_person, p.payment_ref, b.bill_no, COALESCE(p.approved_amount, p.amount) AS amount, p.status, p.released_at
         FROM payments p JOIN purchase_bills b ON b.id = p.bill_id JOIN vendors v ON v.id = b.vendor_id
        WHERE p.status IN ('RELEASED','PAID')
          AND p.released_at > COALESCE((SELECT MAX(m.drafted_at) FROM vendor_messages m WHERE m.vendor_id = v.id AND m.kind = 'PAYMENT' AND m.status <> 'DISCARDED'), '1970-01-01')
        ORDER BY v.id, p.released_at`,
    );
    const byVendor = new Map();
    released.forEach((r) => { if (!byVendor.has(r.vendor_id)) byVendor.set(r.vendor_id, []); byVendor.get(r.vendor_id).push(r); });
    let drafted = 0;
    for (const [vendorId, rows] of byVendor) {
      const total = rows.reduce((s, r) => s + Number(r.amount), 0);
      const body = [
        `Dear ${rows[0].contact_person || rows[0].name},`, '',
        `We have released ${inr(total)} against the following bill(s):`,
        ...rows.map((r) => `• ${r.bill_no}: ${inr(r.amount)} (${r.payment_ref})`), '',
        'The amount reflects the material baled from your deliveries. Any balance will follow as soon as the rest is baled.', '',
        'Regards,\nClaritas Accounts',
      ].join('\n');
      await upsertDraft(vendorId, 'PAYMENT', `Payment released – ${inr(total)}`, body);
      drafted += 1;
    }

    // Pending-bale messages: vendors with kg waiting longer than 2 days
    const vendors = await query(`SELECT DISTINCT vendor_id FROM purchase_bills WHERE status NOT IN ('PAID','RELEASED','ELIGIBLE')`);
    for (const { vendor_id: vendorId } of vendors) {
      const st = await getStatement(vendorId);
      const waiting = st.bills.filter((b) => b.waitingKg > 0 && b.waitDays >= 2);
      if (!waiting.length) continue;
      const body = [
        `Dear ${st.vendor.contact_person || st.vendor.name},`, '',
        `${kgs(waiting.reduce((s, b) => s + b.waitingKg, 0))} from your deliveries is waiting to be baled:`,
        ...waiting.map((b) => `• ${b.billNo}: ${kgs(b.waitingKg)} waiting (day ${b.waitDays}) – ${b.why}`), '',
        'You are paid for each part as soon as it is baled. If it waits longer than our limit, it is reviewed for release.', '',
        'Regards,\nClaritas Accounts',
      ].join('\n');
      await upsertDraft(vendorId, 'PENDING', 'Material waiting for baling', body);
      drafted += 1;
    }
    const summary = `${drafted} vendor message draft(s) ready for review – nothing was sent`;
    await finishAgentRun(runId, { status: 'SUCCESS', tasksCompleted: drafted, summary });
    return { runId, drafted, summary };
  } catch (err) {
    await finishAgentRun(runId, { status: 'FAILED', errorMessage: err.message });
    throw err;
  }
}

/** "Answer a status question": drafts a STATUS reply for one vendor from the statement. */
export async function draftStatusAnswer(vendorId, user) {
  const st = await getStatement(vendorId);
  const res = await upsertDraft(st.vendor.id, 'STATUS', `Your bill status – ${st.vendor.name}`, statusAnswer(st));
  await writeAudit({ ...auditActor(user), action: 'VENDOR_STATUS_DRAFTED', entityType: 'vendor_message', entityId: res.id, newValue: JSON.stringify({ vendor: st.vendor.vendor_code }) });
  return getMessage(res.id);
}

const SELECT = `SELECT m.id, m.vendor_id, v.vendor_code, v.name AS vendor_name, v.phone, v.email, m.kind, m.subject, m.body, m.status,
                       m.drafted_by, m.drafted_at, m.updated_at, m.decided_at, m.sent_at, u.name AS decided_by_name
                  FROM vendor_messages m JOIN vendors v ON v.id = m.vendor_id LEFT JOIN users u ON u.id = m.decided_by`;

export async function getMessage(id) {
  const [row] = await query(`${SELECT} WHERE m.id = ?`, [Number(id) || 0]);
  if (!row) throw new ApiError(404, 'Message not found');
  return row;
}

export async function listMessages(q = {}) {
  const paging = parsePaging(q);
  const where = [];
  const params = [];
  if (q.status) { where.push('m.status = ?'); params.push(String(q.status).toUpperCase()); }
  if (q.kind) { where.push('m.kind = ?'); params.push(String(q.kind).toUpperCase()); }
  if (q.vendorId) { where.push('m.vendor_id = ?'); params.push(Number(q.vendorId) || 0); }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const rows = await query(`${SELECT} ${whereSql} ORDER BY FIELD(m.status, 'DRAFT', 'APPROVED', 'SENT', 'DISCARDED'), m.updated_at DESC LIMIT ${paging.pageSize} OFFSET ${paging.offset}`, params);
  const [{ total }] = await query(`SELECT COUNT(*) AS total FROM vendor_messages m ${whereSql}`, params);
  return paged(rows, total, paging);
}

/** Edit (DRAFT only) or move DRAFT → APPROVED → SENT, or DRAFT/APPROVED → DISCARDED. */
export async function updateMessage(id, body = {}, user) {
  const m = await getMessage(id);
  const action = String(body.action || 'EDIT').toUpperCase();
  const allowed = { EDIT: ['DRAFT'], APPROVE: ['DRAFT'], SENT: ['APPROVED'], DISCARD: ['DRAFT', 'APPROVED'] };
  if (!allowed[action]) throw new ApiError(400, 'action must be EDIT, APPROVE, SENT or DISCARD');
  if (!allowed[action].includes(m.status)) throw new ApiError(409, `A ${m.status.toLowerCase()} message cannot be ${action === 'SENT' ? 'marked sent' : action.toLowerCase() + 'd'}`);
  if (action === 'EDIT') {
    const subject = String(body.subject ?? m.subject).trim().slice(0, 200);
    const text = String(body.body ?? m.body).trim();
    if (!subject || !text) throw new ApiError(400, 'Subject and message are required');
    await query('UPDATE vendor_messages SET subject = ?, body = ? WHERE id = ?', [subject, text, m.id]);
  } else {
    const status = { APPROVE: 'APPROVED', SENT: 'SENT', DISCARD: 'DISCARDED' }[action];
    await query(`UPDATE vendor_messages SET status = ?, decided_by = ?, decided_at = NOW(), sent_at = IF(? = 'SENT', NOW(), sent_at) WHERE id = ?`, [status, user.id, status, m.id]);
  }
  await writeAudit({ ...auditActor(user), action: `VENDOR_MESSAGE_${action}`, entityType: 'vendor_message', entityId: m.id, previousValue: m.status, newValue: action });
  return getMessage(m.id);
}
