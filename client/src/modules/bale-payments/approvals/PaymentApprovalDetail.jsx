import { useCallback, useEffect, useState } from 'react';
import { Alert, Modal, PageLoader, Table } from '../../../ui-kit';
import { getErrorMessage } from '../../../services/api';
import StatusBadge from '../shared/StatusBadge';
import { formatDate, formatINR, formatKg, formatNumber } from '../shared/format';
import { exceptionTypeLabel } from '../shared/labels';
import AmountBreakdown from '../shared/AmountBreakdown';
import BasisBadge from '../shared/BasisBadge';
import DecisionButtons from './DecisionButtons';
import DecisionTimeline from './DecisionTimeline';
import { getPayment, isDecidable } from './approvalsApi';

/** Payment detail: bill, allocation lines, exceptions on the bill, decision history. */
export default function PaymentApprovalDetail({ paymentId, readOnly, onClose, onDecide, refreshKey }) {
  const [state, setState] = useState({ data: null, loading: true, error: null });

  const load = useCallback(async () => {
    if (!paymentId) return;
    setState((s) => ({ ...s, loading: true, error: null }));
    try {
      setState({ data: await getPayment(paymentId), loading: false, error: null });
    } catch (err) {
      setState({ data: null, loading: false, error: getErrorMessage(err) });
    }
  }, [paymentId]);

  useEffect(() => { load(); }, [load, refreshKey]);

  const p = state.data;
  const blocked = p && Number(p.open_exceptions) > 0
    ? `Bill has ${p.open_exceptions} unresolved exception(s) – decide them in the Exceptions tab first` : null;

  return (
    <Modal open={!!paymentId} title={p ? `Payment ${p.payment_ref}` : 'Payment'} onClose={onClose} size="lg"
      footer={p && !readOnly && isDecidable(p.status) ? <DecisionButtons onDecide={(d) => onDecide(d, p)} blockedReason={blocked} size="md" /> : null}>
      {state.loading && !p ? <PageLoader /> : state.error ? <Alert tone="danger">{state.error}</Alert> : p && (
        <div className="apr-detail">
          {blocked && <Alert tone="warning" title="Approval blocked">{blocked}.</Alert>}
          {p.status === 'ON_HOLD' && p.hold_reason && <Alert tone="info" title="On hold">{p.hold_reason}</Alert>}
          <dl className="apr-facts">
            <div><dt>Status</dt><dd><StatusBadge status={p.status} /></dd></div>
            <div><dt>Amount</dt><dd>{formatINR(p.amount)}</dd></div>
            <div><dt>Approved</dt><dd>{formatINR(p.approved_amount)}</dd></div>
            <div><dt>Quantity</dt><dd>{formatKg(p.qty)}</dd></div>
            <div><dt>Bill</dt><dd>{p.bill_no} · {formatDate(p.bill_date)}</dd></div>
            <div><dt>Bill status</dt><dd><StatusBadge status={p.bill_status} /></dd></div>
            <div><dt>Vendor</dt><dd>{p.vendor_name} <span className="mo-sub">{p.vendor_code}</span></dd></div>
            <div><dt>Warehouse / grade</dt><dd>{p.warehouse_code} · {p.grade_code}</dd></div>
            <div><dt>Accepted / rate</dt><dd>{formatKg(p.accepted_qty)} @ {formatINR(p.rate_per_kg)}</dd></div>
            <div><dt>Basis</dt><dd><BasisBadge basis={p.basis} /></dd></div>
            <div><dt>FIFO run</dt><dd>{p.run_no || '—'}</dd></div>
          </dl>

          <AmountBreakdown payment={p} />

          <section>
            <h3 className="apr-section-title">Allocation lines</h3>
            <Table
              columns={[
                { key: 'conversion_no', label: 'Conversion', render: (r) => <>{r.conversion_no}<span className="mo-sub">{formatDate(r.conversion_date)}</span></> },
                { key: 'run_no', label: 'Run', render: (r) => r.run_no || '—' },
                { key: 'yield_pct', label: 'Yield', align: 'right', render: (r) => `${formatNumber(r.yield_pct)} %` },
                { key: 'qty', label: 'Qty', align: 'right', render: (r) => formatKg(r.qty) },
                { key: 'rate_per_kg', label: 'Rate', align: 'right', render: (r) => formatINR(r.rate_per_kg) },
                { key: 'amount', label: 'Amount', align: 'right', render: (r) => formatINR(r.amount) },
              ]}
              rows={p.allocations}
              empty={<p className="text-muted" style={{ padding: 12 }}>No allocation lines for this payment.</p>}
            />
          </section>

          {p.exceptions.length > 0 && (
            <section>
              <h3 className="apr-section-title">Exceptions on this bill</h3>
              <Table
                columns={[
                  { key: 'exception_no', label: 'Exception' },
                  { key: 'type', label: 'Type', render: (r) => exceptionTypeLabel(r.type) },
                  { key: 'severity', label: 'Severity', render: (r) => <StatusBadge status={r.severity} /> },
                  { key: 'status', label: 'Status', render: (r) => <StatusBadge status={r.status} /> },
                ]}
                rows={p.exceptions}
              />
            </section>
          )}

          <section>
            <h3 className="apr-section-title">Decision history</h3>
            <DecisionTimeline history={p.history} />
          </section>
        </div>
      )}
    </Modal>
  );
}
