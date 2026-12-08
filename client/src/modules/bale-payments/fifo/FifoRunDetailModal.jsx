import { useEffect, useMemo, useState } from 'react';
import { Lock } from 'lucide-react';
import { Alert, Button, EmptyState, Modal, Spinner, Table } from '../../../ui-kit';
import { getErrorMessage } from '../../../services/api';
import StatusBadge from '../shared/StatusBadge';
import { formatDate, formatDateTime, formatINR, formatKg, formatNumber } from '../shared/format';
import { getFifoRun } from './fifoApi';
import './fifo.css';

/** Run header + every allocation slice of one FIFO run. */
export default function FifoRunDetailModal({ runId, onClose }) {
  const [state, setState] = useState({ loading: false, error: null, run: null });
  const [reload, setReload] = useState(0);

  useEffect(() => {
    if (!runId) return undefined;
    let alive = true;
    setState({ loading: true, error: null, run: null });
    getFifoRun(runId)
      .then((run) => { if (alive) setState({ loading: false, error: null, run }); })
      .catch((err) => { if (alive) setState({ loading: false, error: getErrorMessage(err), run: null }); });
    return () => { alive = false; };
  }, [runId, reload]);

  const { run } = state;
  const columns = useMemo(() => [
    { key: 'bill', label: 'Bill', render: (r) => <span className="fifo-nowrap">{r.bill_no}<span className="mo-sub">{formatDate(r.bill_date)}</span></span> },
    { key: 'vendor', label: 'Vendor', render: (r) => <span>{r.vendor_name}<span className="mo-sub">{r.vendor_code}</span></span> },
    { key: 'wh', label: 'WH / grade', render: (r) => <span className="fifo-nowrap">{r.warehouse_code} · {r.grade_code}</span> },
    { key: 'conv', label: 'Conversion', render: (r) => <span className="fifo-nowrap">{r.conversion_no}<span className="mo-sub">{formatDate(r.conversion_date)}</span></span> },
    { key: 'qty', label: 'Qty', align: 'right', render: (r) => <span className="mo-num">{formatKg(r.qty)}</span> },
    { key: 'rate', label: 'Rate', align: 'right', render: (r) => <span className="mo-num">{formatINR(r.rate_per_kg)}</span> },
    { key: 'amount', label: 'Amount', align: 'right', render: (r) => <span className="mo-num">{formatINR(r.amount)}</span> },
    { key: 'payment', label: 'Payment', render: (r) => (
      <span className="fifo-nowrap">
        {r.payment_ref || '—'}{r.is_locked ? <Lock size={12} className="fifo-lock" aria-label="Locked (released)" /> : null}
        <span className="mo-sub">{r.payment_status ? <StatusBadge status={r.payment_status} /> : null}</span>
      </span>
    ) },
  ], []);

  return (
    <Modal open={!!runId} size="lg" title={run ? `FIFO run ${run.run_no}` : 'FIFO run'} onClose={onClose}
      footer={<Button variant="outline" onClick={onClose}>Close</Button>}>
      {state.loading && <div className="fifo-center"><Spinner /></div>}
      {state.error && (
        <Alert tone="danger" title="Could not load the run" action={<Button size="sm" variant="outline" onClick={() => setReload((n) => n + 1)}>Retry</Button>}>
          {state.error}
        </Alert>
      )}
      {run && (
        <div className="fifo-detail">
          <dl className="fifo-detail__grid">
            <div><dt>Status</dt><dd><StatusBadge status={run.status} /></dd></div>
            <div><dt>Scope</dt><dd>{run.scope}</dd></div>
            <div><dt>Run by</dt><dd>{run.run_by_name || 'Scheduled'}</dd></div>
            <div><dt>Started</dt><dd>{formatDateTime(run.run_at)}</dd></div>
            <div><dt>Finished</dt><dd>{formatDateTime(run.finished_at)}</dd></div>
            <div><dt>Allocated</dt><dd>{formatKg(run.total_qty)}</dd></div>
            <div><dt>Amount (pending approval)</dt><dd>{formatINR(run.total_amount)}</dd></div>
            <div><dt>Bills · conversions · groups</dt><dd>{formatNumber(run.bills_touched)} · {formatNumber(run.conversions_used)} · {formatNumber(run.groups_processed)}</dd></div>
          </dl>
          {run.error_message && <Alert tone="danger" title="Run failed and was rolled back">{run.error_message}</Alert>}
          <div>
            <h3 className="fifo-detail__title">Allocation lines ({run.allocations.length})</h3>
            <Table columns={columns} rows={run.allocations}
              empty={<EmptyState title="Nothing allocated in this run" description="There was no new baled stock for the open bills in scope." compact />} />
          </div>
        </div>
      )}
    </Modal>
  );
}
