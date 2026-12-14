import { PAYMENT_BASIS, PAYMENT_STATUS, round2 } from './constants.js';
import { finalizeRef, tempRef } from './db-helpers.js';
import { insertPayment, reverseNetting } from './bill-state.js';

/**
 * Loophole fix: a bill paid DIRECTLY in Zoho Books (outside the bale-based FIFO flow).
 *
 * The Zoho bill is created at the weighbridge, so Finance can still pay it in Zoho before the
 * material is baled. Without this, Claritas keeps the bill open and a later FIFO run would pay it
 * a second time. Called inside the import transaction when a re-uploaded Zoho export shows a bill
 * that is already in Claritas as PAID or PARTIALLY PAID.
 *
 *  - PAID: every Claritas payment not yet released (pending / approved / on hold) is rejected, and the
 *    kg Claritas has not paid are recorded as a ZOHO_DIRECT payment (an advance paid before baling).
 *    Later bales only cover it, so the vendor is never paid twice and the bales still go FIFO.
 *  - PARTIALLY PAID: Zoho does not say which kg were paid, so a SUSPICIOUS_TRANSACTION exception is
 *    raised on the bill. It blocks FIFO and release until an approver checks Zoho and decides.
 *
 * Returns a summary for the alert / audit written after the transaction commits.
 */
export async function syncZohoPaidBill(conn, { billNo, zohoStatus, reportId }) {
  const [[bill]] = await conn.query(
    `SELECT id, bill_no, vendor_id, warehouse_id, accepted_qty, rate_per_kg, quality_deduction_pct, zoho_bill_number
       FROM purchase_bills WHERE bill_no = ? FOR UPDATE`,
    [billNo],
  );
  if (!bill) return null;
  await conn.query('UPDATE purchase_bills SET zoho_status = ? WHERE id = ?', [zohoStatus, bill.id]);
  const fullyPaid = zohoStatus.toUpperCase().replace(/[\s_]+/g, '') === 'PAID';

  if (!fullyPaid) {
    const [r] = await conn.query(
      `INSERT IGNORE INTO payment_exceptions
         (exception_no, type, severity, dedupe_key, bill_id, warehouse_id, vendor_id, qty, amount, reason, suggested_action, status, raised_by_agent)
       VALUES (?, 'SUSPICIOUS_TRANSACTION', 'HIGH', ?, ?, ?, ?, 0, 0, ?, ?, 'OPEN', 'REPORT_INTAKE')`,
      [tempRef(), `ZOHO_PARTLY_PAID:bill:${bill.id}`, bill.id, bill.warehouse_id, bill.vendor_id,
        `Bill ${bill.bill_no} is partly paid directly in Zoho Books (outside bale-based FIFO, report #${reportId}). Paying it again from Claritas could pay the vendor twice.`,
        'Check the payment in Zoho Books. Reject this exception to keep the bill blocked, or record the Zoho payment before releasing anything.'],
    );
    const exceptionNo = r.affectedRows === 1
      ? await finalizeRef(conn, { table: 'payment_exceptions', column: 'exception_no', prefix: 'EXC', id: r.insertId })
      : null;
    return { kind: 'PARTLY_PAID', billId: bill.id, billNo: bill.bill_no, warehouseId: bill.warehouse_id, exceptionNo };
  }

  // Unreleased Claritas payments would pay the bill a second time – reject them
  const [open] = await conn.query(
    `SELECT id, payment_ref FROM payments WHERE bill_id = ? AND status IN ('PENDING_APPROVAL','APPROVED','ON_HOLD') FOR UPDATE`,
    [bill.id],
  );
  for (const p of open) {
    await conn.query(
      `UPDATE payments SET status = 'REJECTED', approved_amount = NULL,
              reason = LEFT(CONCAT(COALESCE(reason, ''), '; rejected automatically: bill already paid directly in Zoho Books'), 600)
        WHERE id = ?`,
      [p.id],
    );
    await reverseNetting(conn, p.id);
  }

  // kg Claritas already sent to Finance stay as they are; the rest was paid in Zoho
  const [[paid]] = await conn.query(
    `SELECT COALESCE(SUM(qty), 0) AS kg FROM payments WHERE bill_id = ? AND status IN ('RELEASED','PAID')`,
    [bill.id],
  );
  const directKg = round2(Number(bill.accepted_qty) - Number(paid.kg));
  let payment = null;
  if (directKg > 0) {
    payment = await insertPayment(conn, {
      bill, basis: PAYMENT_BASIS.ZOHO_DIRECT, qty: directKg, status: PAYMENT_STATUS.PAID, netting: false,
      reason: `Paid directly in Zoho Books before baling (outside bale-based FIFO), found in report #${reportId}: ${directKg} kg. Later bales only cover these kg – they are not paid again`,
    });
    await conn.query('UPDATE payments SET zoho_payment_ref = ?, paid_at = NOW() WHERE id = ?',
      [`ZOHO-${bill.zoho_bill_number || bill.bill_no}`.slice(0, 40), payment.id]);
  }
  return {
    kind: 'PAID', billId: bill.id, billNo: bill.bill_no, warehouseId: bill.warehouse_id,
    directKg: directKg > 0 ? directKg : 0, paymentRef: payment?.paymentRef ?? null, amount: payment?.amount ?? 0,
    rejected: open.map((p) => p.payment_ref),
  };
}
