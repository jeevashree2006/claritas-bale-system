import { useEffect, useState } from 'react';
import { CheckCircle2, Send } from 'lucide-react';
import { Alert, Button, Modal, Spinner, Table } from '../../../ui-kit';
import { getErrorMessage } from '../../../services/api';
import StatusBadge from '../shared/StatusBadge';
import { formatDate, formatDateTime, formatINR, formatKg } from '../shared/format';
import { exceptionTypeLabel } from '../shared/labels';
import AmountBreakdown from '../shared/AmountBreakdown';
import BasisBadge from '../shared/BasisBadge';
import { getPayment } from './paymentsApi';
import './payments.css';

const ALLOC_COLUMNS = [
  { key: 'conversion_no', label: 'Conversion', render: (a) => <span className="pl-nowrap">{a.conversion_no}<span className="mo-sub">{formatDate(a.conversion_date)}</span></span> },
  { key: 'run_no', label: 'FIFO run', render: (a) => a.run_no || '—' },
  { key: 'qty', label: 'Qty', align: 'right', render: (a) => <span className="mo-num">{formatKg(a.qty)}</span> },
  { key: 'rate', label: 'Rate / kg', align: 'right', render: (a) => <span className="mo-num">{formatINR(a.rate_per_kg)}</span> },
  { key: 'amount', label: 'Amount', align: 'right', render: (a) => <span className="mo-num">{formatINR(a.amount)}</span> },
  { key: 'locked', label: 'Locked', render: (a) => (a.is_locked ? <StatusBadge status="COMPLETED" label="Locked" /> : <span className="text-muted">Open</span>) },
];

const DECISION_COLUMNS = [
  { key: 'decided_at', label: 'When', render: (d) => <span className="pl-nowrap">{formatDateTime(d.decided_at)}</span> },
  { key: 'decision', label: 'Decision', render: (d) => <StatusBadge status={d.decision} /> },
  { key: 'amount', label: 'Amount', align: 'right', render: (d) => <span className="mo-num">{formatINR(d.amount)}</span> },
  { key: 'by', label: 'By', render: (d) => d.decided_by_name || '—' },
  { key: 'reason', label: 'Reason', render: (d) => <span className="pl-detail__reason">{d.reason || '—'}</span> },
];

/** Read-only view of one payment: amounts, bill, approvals trail and the allocation lines behind it. */
export default function PaymentDetailModal({ paymentId, onClose, readOnly, onRelease, onMarkPaid, refreshKey }) {
  const [state, setState] = useState({ loading: true, error: null, data: null });

  useEffect(() => {
    if (!paymentId) return undefined;
    let alive = true;
    setState({ loading: true, error: null, data: null });
    getPayment(paymentId)
      .then((data) => alive && setState({ loading: false, error: null, data }))
      .catch((err) => alive && setState({ loading: false, error: getErrorMessage(err), data: null }));
    return () => { alive = false; };
  }, [paymentId, refreshKey]);

  const p = state.data;
  const footer = p && !readOnly && (p.status === 'APPROVED' || p.status === 'RELEASED') ? (
    <>
      <Button variant="outline" onClick={onClose}>Close</Button>
      {p.status === 'APPROVED' && <Button icon={Send} onClick={() => onRelease(p)} disabled={p.blockingExceptions?.length > 0}>Release</Button>}
      {p.status === 'RELEASED' && <Button icon={CheckCircle2} onClick={() => onMarkPaid(p)}>Mark paid</Button>}
    </>
  ) : <Button variant="outline" onClick={onClose}>Close</Button>;

  return (
    <Modal open={!!paymentId} title={p ? `Payment ${p.payment_ref}` : 'Payment'} onClose={onClose} size="lg" footer={footer}>
      {state.loading && <div className="row" style={{ justifyContent: 'center', padding: 24 }}><Spinner /></div>}
      {state.error && <Alert tone="danger" title="Could not load the payment">{state.error}</Alert>}
      {p && (
        <div className="pl-detail">
          {p.blockingExceptions?.length > 0 && (
            <Alert tone="warning" title="Release blocked">
              Bill {p.bill_no} has an open exception ({p.blockingExceptions.map((e) => `${e.exception_no} · ${exceptionTypeLabel(e.type)}`).join(', ')}). Resolve it in Approvals first.
            </Alert>
          )}
          <dl className="pl-detail__grid">
            <div><dt>Status</dt><dd><StatusBadge status={p.status} /></dd></div>
            <div><dt>Amount to pay</dt><dd className="mo-num" style={{ textAlign: 'left' }}>{formatINR(p.payable_amount)}</dd></div>
            <div><dt>Payment amount</dt><dd>{formatINR(p.amount)}{p.approved_amount != null && Number(p.approved_amount) !== Number(p.amount) && <span className="mo-sub">Partially approved</span>}</dd></div>
            <div><dt>Quantity</dt><dd>{formatKg(p.qty)}</dd></div>
            <div><dt>Vendor</dt><dd>{p.vendor_name}<span className="mo-sub">{p.vendor_code}</span></dd></div>
            <div><dt>Bill</dt><dd>{p.bill_no}<span className="mo-sub">{formatDate(p.bill_date)} · <StatusBadge status={p.bill_status} /></span></dd></div>
            <div><dt>Warehouse / grade</dt><dd>{p.warehouse_code} · {p.grade_code}<span className="mo-sub">{p.warehouse_name}</span></dd></div>
            <div><dt>Basis</dt><dd><BasisBadge basis={p.basis} />{p.run_no && <span className="mo-sub">Run {p.run_no}</span>}</dd></div>
            <div><dt>Approved by</dt><dd>{p.approver_name || '—'}<span className="mo-sub">{formatDateTime(p.approved_at)}</span></dd></div>
            <div><dt>Released</dt><dd>{p.released_by_name || '—'}<span className="mo-sub">{formatDateTime(p.released_at)}</span></dd></div>
            <div><dt>Paid</dt><dd>{p.paid_by_name || '—'}<span className="mo-sub">{formatDateTime(p.paid_at)}</span></dd></div>
            <div><dt>Zoho payment ref</dt><dd className="mono">{p.zoho_payment_ref || '—'}</dd></div>
          </dl>

          <AmountBreakdown payment={p} />

          <section>
            <h3 className="pl-detail__section-title">Approval decisions</h3>
            <Table columns={DECISION_COLUMNS} rows={p.decisions || []}
              empty={<p className="text-muted text-sm" style={{ margin: 12 }}>No approval decisions recorded for this payment.</p>} />
          </section>

          <section>
            <h3 className="pl-detail__section-title">Allocation lines</h3>
            <Table columns={ALLOC_COLUMNS} rows={p.allocations || []}
              empty={<p className="text-muted text-sm" style={{ margin: 12 }}>No allocation lines linked to this payment.</p>} />
          </section>
        </div>
      )}
    </Modal>
  );
}
