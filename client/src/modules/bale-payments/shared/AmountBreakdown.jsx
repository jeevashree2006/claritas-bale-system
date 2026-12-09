import { Alert } from '../../../ui-kit';
import BasisBadge from './BasisBadge';
import { formatINR, formatKg } from './format';
import { PAYMENT_BASES } from './labels';
import './shared.css';

/**
 * "Why this amount": basis, plain-language reason and the deductions from gross to the amount.
 * Used by the payment detail modals in Approvals and Payment List.
 */
export default function AmountBreakdown({ payment: p }) {
  if (!p) return null;
  const n = (v) => Number(v) || 0;
  const lines = [
    p.gross_amount != null && { label: 'Gross amount', value: formatINR(p.gross_amount) },
    n(p.quality_deduction) > 0 && { label: 'Quality deduction', value: `− ${formatINR(p.quality_deduction)}` },
    n(p.netted_amount) > 0 && { label: 'Netted against earlier advance (BR-9)', value: `− ${formatINR(p.netted_amount)}` },
    { label: 'Payment amount', value: formatINR(p.amount), total: true },
    p.approved_amount != null && n(p.approved_amount) !== n(p.amount) && { label: 'Approved (partial)', value: formatINR(p.approved_amount), total: true },
  ].filter(Boolean);
  const qtyNotes = [
    n(p.tolerance_qty) > 0 && `${formatKg(p.tolerance_qty)} within the conversion tolerance`,
    n(p.advance_covered_qty) > 0 && `${formatKg(p.advance_covered_qty)} already paid in advance (not paid again)`,
  ].filter(Boolean);

  return (
    <section className="mo-why">
      <h3 className="mo-why__title">Why this amount <BasisBadge basis={p.basis} /></h3>
      <p className="mo-why__reason">{p.reason || PAYMENT_BASES[p.basis]?.hint || 'No explanation recorded for this payment.'}</p>
      <dl className="mo-why__lines">
        {lines.map((l) => (
          <div key={l.label} className={l.total ? 'mo-why__total' : ''}><dt>{l.label}</dt><dd className="mo-num">{l.value}</dd></div>
        ))}
      </dl>
      {qtyNotes.length > 0 && <p className="mo-sub">Quantity: {qtyNotes.join(' · ')}.</p>}
      {p.bill_status_reason && <Alert tone="info" title="Bill status">{p.bill_status_reason}</Alert>}
    </section>
  );
}
