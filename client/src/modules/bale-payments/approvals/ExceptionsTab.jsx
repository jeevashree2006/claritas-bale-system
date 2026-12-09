import { useEffect, useState } from 'react';
import { Download, ShieldCheck } from 'lucide-react';
import { Alert, Button, EmptyState, SearchBar, Select, Table } from '../../../ui-kit';
import { getErrorMessage } from '../../../services/api';
import usePagedList from '../shared/usePagedList';
import Pagination from '../shared/Pagination';
import StatusBadge from '../shared/StatusBadge';
import exportCsv from '../shared/exportCsv';
import { formatINR, formatKg, humanize } from '../shared/format';
import { exceptionTypeLabel } from '../shared/labels';
import DecisionButtons from './DecisionButtons';
import DecisionDialog from './DecisionDialog';
import ExceptionDetail from './ExceptionDetail';
import { decideException, EXCEPTION_STATUSES, EXCEPTION_TYPES, SEVERITIES, isDecidable } from './approvalsApi';

const UNRESOLVED = 'OPEN,ON_HOLD';

export default function ExceptionsTab({ readOnly, warehouses, onChanged, onToast, reloadKey }) {
  const list = usePagedList('/approvals/exceptions', { status: UNRESOLVED, type: '', severity: '', warehouse: '', search: '' });
  const [search, setSearch] = useState('');
  const [detailId, setDetailId] = useState(null);
  const [dialog, setDialog] = useState(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const { reload } = list;

  useEffect(() => {
    const t = setTimeout(() => { if (search !== list.filters.search) list.setFilter('search', search); }, 350);
    return () => clearTimeout(t);
  }, [search]); // eslint-disable-line react-hooks/exhaustive-deps

  // reload after "Detect exceptions"
  useEffect(() => { if (reloadKey) reload(); }, [reloadKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const submit = async ({ decision, reason, amount }) => {
    const e = dialog.exception;
    try {
      const res = await decideException(e.id, { decision, reason, amount });
      const pay = res.data.payment; // paying exceptions (max wait, downtime, small lot) create a payment when approved
      const payText = pay ? ` Payment ${pay.paymentRef || pay.payment_ref} created for ${formatINR(pay.amount)} (${formatKg(pay.qty)}) – ready to release in Payment List.` : '';
      onToast?.({ tone: 'success', text: `${e.exception_no}: ${humanize(decision)} recorded (${humanize(res.data.status)}).${payText}` });
    } catch (err) {
      throw new Error(getErrorMessage(err));
    }
    list.reload();
    setRefreshKey((k) => k + 1);
    onChanged?.();
  };

  const columns = [
    { key: 'exception_no', label: 'Exception', render: (r) => <span className="apr-ref">{r.exception_no}</span> },
    { key: 'type', label: 'Type', render: (r) => <>{exceptionTypeLabel(r.type)}<span className="mo-sub">{r.rule_key || ''}</span></> },
    { key: 'severity', label: 'Severity', render: (r) => <StatusBadge status={r.severity} /> },
    { key: 'ref', label: 'Bill / conversion', render: (r) => {
      if (r.bill_no) return <>{r.bill_no}<span className="mo-sub">{r.vendor_name}</span></>;
      if (r.conversion_no) return <>{r.conversion_no}<span className="mo-sub">{r.yield_pct != null ? `yield ${r.yield_pct} %` : ''}</span></>;
      return r.vendor_name ? <>{r.vendor_name}<span className="mo-sub">Vendor {r.vendor_code}</span></> : '—';
    } },
    { key: 'wh', label: 'WH', render: (r) => r.warehouse_code || '—' },
    { key: 'reason', label: 'Reason', render: (r) => <span className="apr-reason apr-clamp" title={r.reason}>{r.reason}</span> },
    { key: 'qty', label: 'Qty', align: 'right', render: (r) => <span className="mo-num">{formatKg(r.qty)}</span> },
    { key: 'amount', label: 'Amount', align: 'right', render: (r) => <span className="mo-num">{formatINR(r.amount)}</span> },
    { key: 'age', label: 'Age', align: 'right', render: (r) => `${r.age_days} d` },
    { key: 'status', label: 'Status', render: (r) => <StatusBadge status={r.status} /> },
  ];
  if (!readOnly) {
    columns.push({ key: 'actions', label: 'Decision', render: (r) => (isDecidable(r.status)
      ? <DecisionButtons compact onDecide={(d) => setDialog({ decision: d, exception: r })} />
      : <span className="text-muted">—</span>) });
  }

  return (
    <>
      <div className="mo-toolbar">
        <SearchBar placeholder="Search exception, bill or vendor…" value={search} onChange={(e) => setSearch(e.target.value)} />
        <Select label="Status" value={list.filters.status} onChange={(e) => list.setFilter('status', e.target.value)}
          options={[{ value: UNRESOLVED, label: 'Unresolved' }, { value: '', label: 'All statuses' }, ...EXCEPTION_STATUSES.map((s) => ({ value: s, label: humanize(s) }))]} />
        <Select label="Type" placeholder="All types" value={list.filters.type} onChange={(e) => list.setFilter('type', e.target.value)}
          options={EXCEPTION_TYPES.map((t) => ({ value: t, label: exceptionTypeLabel(t) }))} />
        <Select label="Severity" placeholder="All severities" value={list.filters.severity} onChange={(e) => list.setFilter('severity', e.target.value)}
          options={SEVERITIES.map((s) => ({ value: s, label: humanize(s) }))} />
        <Select label="Warehouse" placeholder="All warehouses" value={list.filters.warehouse} onChange={(e) => list.setFilter('warehouse', e.target.value)}
          options={warehouses.map((w) => ({ value: String(w.id), label: `${w.code} · ${w.name}` }))} />
        <Button variant="outline" icon={Download} disabled={!list.rows.length} style={{ flex: '0 0 auto' }}
          onClick={() => exportCsv('exceptions.csv', list.rows, [
            { key: 'exception_no', label: 'Exception' }, { label: 'Type', value: (r) => exceptionTypeLabel(r.type) }, { key: 'severity', label: 'Severity' },
            { key: 'bill_no', label: 'Bill' }, { key: 'conversion_no', label: 'Conversion' }, { key: 'vendor_name', label: 'Vendor' },
            { key: 'warehouse_code', label: 'Warehouse' }, { key: 'qty', label: 'Qty (kg)' }, { key: 'amount', label: 'Amount' },
            { key: 'status', label: 'Status' }, { key: 'reason', label: 'Reason' },
          ])}>Export</Button>
      </div>
      {list.error && <div style={{ padding: 16 }}><Alert tone="danger" title="Could not load exceptions" action={<Button size="sm" variant="outline" onClick={list.reload}>Retry</Button>}>{list.error}</Alert></div>}
      <Table
        columns={columns}
        rows={list.rows}
        loading={list.loading}
        onRowClick={(r) => setDetailId(r.id)}
        empty={<EmptyState icon={ShieldCheck} title="No exceptions"
          description={list.filters.status === UNRESOLVED ? 'Nothing is waiting. Run “Detect exceptions” to check bills and conversions against the business rules.' : 'No exceptions match these filters.'} />}
      />
      <Pagination page={list.page} pageSize={list.pageSize} total={list.total} onChange={list.setPage} />

      <ExceptionDetail exceptionId={detailId} readOnly={readOnly} refreshKey={refreshKey} onClose={() => setDetailId(null)}
        onDecide={(decision, exception) => setDialog({ decision, exception })} />
      <DecisionDialog
        decision={dialog?.decision}
        target={dialog && { ref: dialog.exception.exception_no, label: 'exception', amount: dialog.exception.amount }}
        onSubmit={submit}
        onClose={() => setDialog(null)}
      />
    </>
  );
}
