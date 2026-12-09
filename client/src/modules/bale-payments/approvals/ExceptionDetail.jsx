import { useCallback, useEffect, useState } from 'react';
import { Alert, Modal, PageLoader } from '../../../ui-kit';
import { getErrorMessage } from '../../../services/api';
import StatusBadge from '../shared/StatusBadge';
import { formatDate, formatDateTime, formatINR, formatKg, formatNumber } from '../shared/format';
import { exceptionTypeLabel } from '../shared/labels';
import DecisionButtons from './DecisionButtons';
import DecisionTimeline from './DecisionTimeline';
import { getException, isDecidable } from './approvalsApi';

export default function ExceptionDetail({ exceptionId, readOnly, onClose, onDecide, refreshKey }) {
  const [state, setState] = useState({ data: null, loading: true, error: null });

  const load = useCallback(async () => {
    if (!exceptionId) return;
    setState((s) => ({ ...s, loading: true, error: null }));
    try {
      setState({ data: await getException(exceptionId), loading: false, error: null });
    } catch (err) {
      setState({ data: null, loading: false, error: getErrorMessage(err) });
    }
  }, [exceptionId]);

  useEffect(() => { load(); }, [load, refreshKey]);
  const e = state.data;

  return (
    <Modal open={!!exceptionId} title={e ? `Exception ${e.exception_no}` : 'Exception'} onClose={onClose} size="lg"
      footer={e && !readOnly && isDecidable(e.status) ? <DecisionButtons onDecide={(d) => onDecide(d, e)} size="md" /> : null}>
      {state.loading && !e ? <PageLoader /> : state.error ? <Alert tone="danger">{state.error}</Alert> : e && (
        <div className="apr-detail">
          <Alert tone={e.severity === 'HIGH' ? 'danger' : e.severity === 'MEDIUM' ? 'warning' : 'info'} title={exceptionTypeLabel(e.type)}>
            {e.reason}
            {e.suggested_action && <><br /><strong>Suggested:</strong> {e.suggested_action}</>}
          </Alert>
          <dl className="apr-facts">
            <div><dt>Status</dt><dd><StatusBadge status={e.status} /></dd></div>
            <div><dt>Severity</dt><dd><StatusBadge status={e.severity} /></dd></div>
            <div><dt>Amount</dt><dd>{formatINR(e.amount)}</dd></div>
            <div><dt>Quantity</dt><dd>{formatKg(e.qty)}</dd></div>
            {e.bill_no && <div><dt>Bill</dt><dd>{e.bill_no} · {formatDate(e.bill_date)}</dd></div>}
            {e.vendor_name && <div><dt>Vendor</dt><dd>{e.vendor_name} <span className="mo-sub">{e.vendor_code}</span></dd></div>}
            {e.conversion_no && <div><dt>Conversion</dt><dd>{e.conversion_no} · {formatNumber(e.yield_pct)} %</dd></div>}
            <div><dt>Warehouse / grade</dt><dd>{e.warehouse_code || '—'} · {e.grade_code || '—'}</dd></div>
            <div><dt>Rule</dt><dd>{e.rule_key || '—'}</dd></div>
            <div><dt>Raised</dt><dd>{formatDateTime(e.created_at)} <span className="mo-sub">by {e.raised_by_agent || 'user'} agent</span></dd></div>
          </dl>
          <section>
            <h3 className="apr-section-title">Decision history</h3>
            <DecisionTimeline history={e.history} />
          </section>
        </div>
      )}
    </Modal>
  );
}
