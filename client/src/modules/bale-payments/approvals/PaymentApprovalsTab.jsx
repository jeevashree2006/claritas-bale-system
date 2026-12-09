import { useEffect, useState } from 'react';
import { Download, ShieldAlert, Wallet } from 'lucide-react';
import { Alert, Button, EmptyState, SearchBar, Select, Table } from '../../../ui-kit';
import { getErrorMessage } from '../../../services/api';
import usePagedList from '../shared/usePagedList';
import Pagination from '../shared/Pagination';
import StatusBadge from '../shared/StatusBadge';
import exportCsv from '../shared/exportCsv';
import { formatDate, formatINR, formatKg, humanize } from '../shared/format';
import { BasisCell } from '../shared/BasisBadge';
import DecisionButtons from './DecisionButtons';
import DecisionDialog from './DecisionDialog';
import PaymentApprovalDetail from './PaymentApprovalDetail';
import { decidePayment, PAYMENT_STATUSES, isDecidable } from './approvalsApi';

const AWAITING = 'PENDING_APPROVAL,ON_HOLD';
const blockText = (r) => (Number(r.open_exceptions) > 0 ? `Bill has ${r.open_exceptions} unresolved exception(s)` : null);

export default function PaymentApprovalsTab({ readOnly, warehouses, onChanged, onToast, reloadKey }) {
  const list = usePagedList('/approvals', { status: AWAITING, warehouse: '', search: '' });
  const { reload } = list;
  useEffect(() => { if (reloadKey) reload(); }, [reloadKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const [search, setSearch] = useState('');
  const [detailId, setDetailId] = useState(null);
  const [dialog, setDialog] = useState(null); // { decision, payment }
  const [refreshKey, setRefreshKey] = useState(0);

  // debounce search
  useEffect(() => {
    const t = setTimeout(() => { if (search !== list.filters.search) list.setFilter('search', search); }, 350);
    return () => clearTimeout(t);
  }, [search]); // eslint-disable-line react-hooks/exhaustive-deps

  const submit = async ({ decision, reason, amount }) => {
    const p = dialog.payment;
    try {
      const res = await decidePayment(p.id, { decision, reason, amount });
      onToast?.({ tone: 'success', text: `${p.payment_ref}: ${humanize(decision)} recorded (${humanize(res.data.status)}).` });
    } catch (err) {
      throw new Error(getErrorMessage(err));
    }
    list.reload();
    setRefreshKey((k) => k + 1);
    onChanged?.();
  };

  const columns = [
    { key: 'payment_ref', label: 'Payment', render: (r) => <><span className="apr-ref">{r.payment_ref}</span><span className="mo-sub">{r.run_no || (r.basis === 'FIFO' ? 'No FIFO run' : '')}</span></> },
    { key: 'basis', label: 'Basis / why', render: (r) => <BasisCell row={r} /> },
    { key: 'bill_no', label: 'Bill', render: (r) => <>{r.bill_no}<span className="mo-sub">{formatDate(r.bill_date)}</span></> },
    { key: 'vendor_name', label: 'Vendor', render: (r) => <>{r.vendor_name}<span className="mo-sub">{r.vendor_code}</span></> },
    { key: 'wh', label: 'WH / grade', render: (r) => `${r.warehouse_code} · ${r.grade_code}` },
    { key: 'qty', label: 'Qty', align: 'right', render: (r) => <span className="mo-num">{formatKg(r.qty)}</span> },
    { key: 'amount', label: 'Amount', align: 'right', render: (r) => (
      <span className="mo-num">{formatINR(r.amount)}{r.approved_amount != null && <span className="mo-sub">approved {formatINR(r.approved_amount)}</span>}</span>
    ) },
    { key: 'status', label: 'Status', render: (r) => (
      <>
        <StatusBadge status={r.status} />
        {blockText(r) && <span className="apr-block"><ShieldAlert size={12} /> {r.open_exceptions} exception(s)</span>}
      </>
    ) },
  ];
  if (!readOnly) {
    columns.push({ key: 'actions', label: 'Decision', render: (r) => (isDecidable(r.status)
      ? <DecisionButtons compact blockedReason={blockText(r) && `${blockText(r)} – decide it in the Exceptions tab first`} onDecide={(d) => setDialog({ decision: d, payment: r })} />
      : <span className="text-muted">—</span>) });
  }

  return (
    <>
      <div className="mo-toolbar">
        <SearchBar placeholder="Search payment, bill or vendor…" value={search} onChange={(e) => setSearch(e.target.value)} />
        <Select label="Status" value={list.filters.status} onChange={(e) => list.setFilter('status', e.target.value)}
          options={[{ value: AWAITING, label: 'Awaiting decision' }, ...PAYMENT_STATUSES.map((s) => ({ value: s, label: humanize(s) }))]} />
        <Select label="Warehouse" placeholder="All warehouses" value={list.filters.warehouse} onChange={(e) => list.setFilter('warehouse', e.target.value)}
          options={warehouses.map((w) => ({ value: String(w.id), label: `${w.code} · ${w.name}` }))} />
        <Button variant="outline" icon={Download} disabled={!list.rows.length} style={{ flex: '0 0 auto' }}
          onClick={() => exportCsv('payment-approvals.csv', list.rows, [
            { key: 'payment_ref', label: 'Payment' }, { key: 'basis', label: 'Basis' }, { key: 'bill_no', label: 'Bill' }, { key: 'vendor_name', label: 'Vendor' },
            { key: 'warehouse_code', label: 'Warehouse' }, { key: 'grade_code', label: 'Grade' }, { key: 'qty', label: 'Qty (kg)' },
            { key: 'amount', label: 'Amount' }, { key: 'approved_amount', label: 'Approved amount' }, { key: 'status', label: 'Status' },
            { key: 'open_exceptions', label: 'Open exceptions' }, { key: 'reason', label: 'Why this amount' },
          ])}>Export</Button>
      </div>
      {list.error && <div style={{ padding: 16 }}><Alert tone="danger" title="Could not load payments" action={<Button size="sm" variant="outline" onClick={list.reload}>Retry</Button>}>{list.error}</Alert></div>}
      <Table
        columns={columns}
        rows={list.rows}
        loading={list.loading}
        onRowClick={(r) => setDetailId(r.id)}
        empty={<EmptyState icon={Wallet} title="No payments waiting for a decision"
          description={list.filters.status === AWAITING ? 'Payments from FIFO runs, approved exceptions and Payment Prep (small lots, purchase-based) appear here for approval.' : 'No payments match these filters.'} />}
      />
      <Pagination page={list.page} pageSize={list.pageSize} total={list.total} onChange={list.setPage} />

      <PaymentApprovalDetail paymentId={detailId} readOnly={readOnly} refreshKey={refreshKey} onClose={() => setDetailId(null)}
        onDecide={(decision, payment) => setDialog({ decision, payment })} />
      <DecisionDialog
        decision={dialog?.decision}
        target={dialog && { ref: dialog.payment.payment_ref, label: 'payment', amount: dialog.payment.amount }}
        onSubmit={submit}
        onClose={() => setDialog(null)}
      />
    </>
  );
}
