import { query } from '../../config/db.js';
import { ApiError } from '../../utils/http.js';
import { round2 } from '../bale-payments/shared/constants.js';
import { billFacts, deriveStatus } from '../bale-payments/shared/bill-state.js';
import { getBusinessRules } from '../bale-payments/shared/db-helpers.js';

/**
 * Vendor statement (FR-22): what was bought, what was baled, what is paid, what is pending and WHY,
 * for one vendor. Also the plain-language status answer used by the Vendor Communication agent.
 */

const isDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
const inr = (v) => `₹${Number(round2(v)).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const kgs = (v) => `${Number(round2(v)).toLocaleString('en-IN')} kg`;

export async function getStatement(vendorId, { from, to } = {}) {
  const [vendor] = await query('SELECT id, vendor_code, name, contact_person, phone, email, status FROM vendors WHERE id = ?', [Number(vendorId) || 0]);
  if (!vendor) throw new ApiError(404, 'Vendor not found');
  if (from && !isDate(from)) throw new ApiError(400, 'from must be YYYY-MM-DD');
  if (to && !isDate(to)) throw new ApiError(400, 'to must be YYYY-MM-DD');

  const where = ['b.vendor_id = ?'];
  const params = [vendor.id];
  if (from) { where.push('b.bill_date >= ?'); params.push(from); }
  if (to) { where.push('b.bill_date <= ?'); params.push(to); }
  const rules = await getBusinessRules();
  const maxWait = rules.MAX_WAIT_DAYS?.value ?? null;
  const facts = await billFacts(null, { where: where.join(' AND '), params });
  const ids = facts.map((f) => f.id);

  const [payments, nettings, billMeta] = ids.length ? await Promise.all([
    query(
      `SELECT p.id, p.payment_ref, p.bill_id, p.basis, p.qty, p.amount, p.approved_amount, COALESCE(p.approved_amount, p.amount) AS payable,
              p.quality_deduction, p.netted_amount, p.status, p.reason, p.created_at, p.released_at, p.paid_at, p.zoho_payment_ref
         FROM payments p WHERE p.bill_id IN (${ids.map(() => '?').join(',')}) ORDER BY p.created_at, p.id`, ids),
    query(
      `SELECT id, netting_no, bill_id, qty, amount, applied_amount, status, reason, proposed_at FROM vendor_nettings
        WHERE vendor_id = ? ORDER BY id`, [vendor.id]),
    query(
      `SELECT b.id, w.code AS warehouse_code, g.code AS grade_code, b.received_qty, b.rejected_qty, b.total_amount
         FROM purchase_bills b JOIN warehouses w ON w.id = b.warehouse_id JOIN material_grades g ON g.id = b.grade_id
        WHERE b.id IN (${ids.map(() => '?').join(',')})`, ids),
  ]) : [[], await query('SELECT id, netting_no, bill_id, qty, amount, applied_amount, status, reason, proposed_at FROM vendor_nettings WHERE vendor_id = ? ORDER BY id', [vendor.id]), []];

  const meta = new Map(billMeta.map((m) => [m.id, m]));
  const bills = facts
    .sort((a, b) => String(a.bill_date).localeCompare(String(b.bill_date)) || a.id - b.id)
    .map((f) => {
      const pays = payments.filter((p) => p.bill_id === f.id);
      const sum = (st) => round2(pays.filter((p) => st.includes(p.status)).reduce((s, p) => s + Number(p.payable), 0));
      const { status, reason } = deriveStatus(f, { maxWait });
      return {
        id: f.id, billNo: f.bill_no, billDate: f.bill_date, ...meta.get(f.id),
        acceptedKg: f.accepted, ratePerKg: Number(f.rate_per_kg), qualityDeductionPct: Number(f.quality_deduction_pct || 0),
        baledKg: f.allocated, toleranceKg: f.tolerance, advanceKg: f.outstanding, waitingKg: f.waiting, waitDays: f.waitDays, pausedDays: f.pausedDays,
        paid: sum(['PAID']), released: sum(['RELEASED']), approved: sum(['APPROVED']), pendingApproval: sum(['PENDING_APPROVAL']), onHold: sum(['ON_HOLD']),
        status, why: reason, payments: pays,
      };
    });

  const t = (k) => round2(bills.reduce((s, b) => s + Number(b[k] || 0), 0));
  const totals = {
    bills: bills.length, acceptedKg: t('acceptedKg'), baledKg: t('baledKg'), waitingKg: t('waitingKg'),
    billValue: t('total_amount'), paid: t('paid'), released: t('released'), approved: t('approved'), pendingApproval: t('pendingApproval'), onHold: t('onHold'),
    nettingBalance: round2(nettings.filter((n) => ['ACTIVE', 'PROPOSED'].includes(n.status)).reduce((s, n) => s + Number(n.amount) - Number(n.applied_amount), 0)),
  };
  totals.notYetPaid = round2(totals.billValue - totals.paid - totals.released);
  return { vendor, from: from || null, to: to || null, totals, bills, nettings, generatedAt: new Date().toISOString() };
}

/** Plain-language answer to "what is paid and what is pending?" – drafted for a person to approve. */
export function statusAnswer(st) {
  const lines = [];
  lines.push(`Dear ${st.vendor.contact_person || st.vendor.name},`);
  lines.push('');
  lines.push(`Here is the status of your ${st.totals.bills} bill(s) with Claritas:`);
  lines.push(`• Paid: ${inr(st.totals.paid)}${st.totals.released ? `; released for payment: ${inr(st.totals.released)}` : ''}`);
  if (st.totals.approved + st.totals.pendingApproval > 0) lines.push(`• Being processed: ${inr(st.totals.approved + st.totals.pendingApproval)}`);
  if (st.totals.waitingKg > 0) lines.push(`• Waiting for baling: ${kgs(st.totals.waitingKg)} – paid as soon as it is baled.`);
  const open = st.bills.filter((b) => !['PAID'].includes(b.status));
  if (open.length) {
    lines.push('');
    lines.push('Open bills:');
    open.slice(0, 15).forEach((b) => lines.push(`• ${b.billNo} (${String(b.billDate).slice(0, 10)}): ${b.why}`));
  }
  if (st.totals.nettingBalance > 0) lines.push(`\nAn earlier overpayment of ${inr(st.totals.nettingBalance)} is being adjusted against your next bills.`);
  lines.push('');
  lines.push('Regards,\nClaritas Accounts');
  return lines.join('\n');
}
