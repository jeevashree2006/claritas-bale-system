import { useEffect, useState } from 'react';
import { CircleCheck, CircleX, Download, Scale } from 'lucide-react';
import { Alert, Button, EmptyState, Select, Table } from '../../../ui-kit';
import { getErrorMessage } from '../../../services/api';
import usePagedList from '../shared/usePagedList';
import Pagination from '../shared/Pagination';
import ConfirmDialog from '../shared/ConfirmDialog';
import StatusBadge from '../shared/StatusBadge';
import exportCsv from '../shared/exportCsv';
import { formatDateTime, formatINR, formatKg, humanize } from '../shared/format';
import { decideNetting, NETTING_STATUSES } from './approvalsApi';

/**
 * BR-9 netting proposals. After a warehouse restarts from manual mode, purchase-based advances that
 * bales did not cover are proposed as a deduction from the vendor's next bills – never reversed.
 *  Accept  → ACTIVE (deducted from the vendor's next payments until the balance is used up → APPLIED)
 *  Dismiss → keep waiting for bales (reason required)
 */
export default function NettingTab({ readOnly, onChanged, onToast, reloadKey }) {
  const list = usePagedList('/netting', { status: 'PROPOSED' });
  const [dialog, setDialog] = useState(null); // { decision: 'ACCEPT' | 'DISMISS', netting }
  const { reload } = list;
  useEffect(() => { if (reloadKey) reload(); }, [reloadKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const submit = async ({ reason }) => {
    const n = dialog.netting;
    try {
      const res = await decideNetting(n.id, { decision: dialog.decision, note: reason });
      onToast?.({ tone: 'success', text: `${res.message}.` });
    } catch (err) {
      throw new Error(getErrorMessage(err));
    }
    list.reload();
    onChanged?.();
  };

  const columns = [
    { key: 'netting_no', label: 'Netting', render: (r) => <><span className="apr-ref">{r.netting_no}</span><span className="mo-sub">{formatDateTime(r.proposed_at)}</span></> },
    { key: 'vendor', label: 'Vendor', render: (r) => <>{r.vendor_name}<span className="mo-sub">{r.vendor_code}</span></> },
    { key: 'bill_no', label: 'Bill / WH', render: (r) => <>{r.bill_no}<span className="mo-sub">{r.warehouse_code}</span></> },
    { key: 'reason', label: 'Reason', render: (r) => <span className="apr-reason apr-clamp" title={r.reason}>{r.reason || '—'}</span> },
    { key: 'qty', label: 'Qty', align: 'right', render: (r) => <span className="mo-num">{formatKg(r.qty)}</span> },
    { key: 'amount', label: 'Amount', align: 'right', render: (r) => <span className="mo-num">{formatINR(r.amount)}</span> },
    { key: 'balance', label: 'Netted / balance', align: 'right', render: (r) => (
      <span className="mo-num">{formatINR(r.applied_amount)}<span className="mo-sub">{formatINR(r.balance)} left</span></span>
    ) },
    { key: 'applied', label: 'Applied on', render: (r) => (r.applications?.length
      ? <span className="apr-netting-apps">{r.applications.map((a) => (
        <span key={`${a.payment_ref}-${a.created_at}`} className={a.reversed ? 'apr-netting-apps__reversed' : ''}
          title={a.reversed ? 'Reversed – the payment was rejected or reduced' : formatDateTime(a.created_at)}>
          {a.payment_ref} · {formatINR(a.amount)}
        </span>
      ))}</span>
      : <span className="text-muted">—</span>) },
    { key: 'status', label: 'Status', render: (r) => (
      <>
        <StatusBadge status={r.status} />
        {r.decided_by_name && <span className="mo-sub">{r.decided_by_name} · {formatDateTime(r.decided_at)}</span>}
        {r.decision_note && <span className="mo-sub apr-clamp" title={r.decision_note}>{r.decision_note}</span>}
      </>
    ) },
  ];
  if (!readOnly) {
    columns.push({ key: 'actions', label: 'Decision', render: (r) => (r.status === 'PROPOSED'
      ? (
        <div className="mo-actions apr-actions">
          <Button size="sm" icon={CircleCheck} title="Deduct this amount from the vendor's next payments"
            onClick={() => setDialog({ decision: 'ACCEPT', netting: r })}>Accept</Button>
          <Button size="sm" variant="ghost" icon={CircleX} className="apr-reject" title="Keep waiting for bales instead"
            onClick={() => setDialog({ decision: 'DISMISS', netting: r })}>Dismiss</Button>
        </div>
      )
      : <span className="text-muted">—</span>) });
  }

  const n = dialog?.netting;
  const accept = dialog?.decision === 'ACCEPT';

  return (
    <>
      <div className="apr-note">
        After a warehouse restarts from manual mode, purchase-based advances that bales did not cover are proposed here
        as a deduction from the vendor&apos;s next bills (BR-9). Advances are never reversed.
      </div>
      <div className="mo-toolbar">
        <Select label="Status" placeholder="All statuses" value={list.filters.status} onChange={(e) => list.setFilter('status', e.target.value)}
          options={NETTING_STATUSES.map((s) => ({ value: s, label: humanize(s) }))} />
        <Button variant="outline" icon={Download} disabled={!list.rows.length} style={{ flex: '0 0 auto' }}
          onClick={() => exportCsv('netting.csv', list.rows, [
            { key: 'netting_no', label: 'Netting' }, { key: 'status', label: 'Status' }, { key: 'vendor_name', label: 'Vendor' },
            { key: 'vendor_code', label: 'Vendor code' }, { key: 'bill_no', label: 'Bill' }, { key: 'warehouse_code', label: 'Warehouse' },
            { key: 'qty', label: 'Qty (kg)' }, { key: 'amount', label: 'Amount' }, { key: 'applied_amount', label: 'Netted' },
            { key: 'balance', label: 'Balance' }, { key: 'reason', label: 'Reason' }, { key: 'decided_by_name', label: 'Decided by' },
            { key: 'decision_note', label: 'Decision note' },
          ])}>Export</Button>
      </div>
      {list.error && <div style={{ padding: 16 }}><Alert tone="danger" title="Could not load netting proposals" action={<Button size="sm" variant="outline" onClick={list.reload}>Retry</Button>}>{list.error}</Alert></div>}
      <Table
        columns={columns}
        rows={list.rows}
        loading={list.loading}
        empty={<EmptyState icon={Scale} title={list.filters.status === 'PROPOSED' ? 'No netting proposals waiting' : 'No netting proposals'}
          description="Run “Prepare payments” after a warehouse restarts from manual mode to propose netting for advances that bales did not cover." />}
      />
      <Pagination page={list.page} pageSize={list.pageSize} total={list.total} onChange={list.setPage} />

      <ConfirmDialog
        open={!!dialog}
        title={accept ? 'Accept netting' : 'Dismiss netting'}
        confirmLabel={accept ? 'Accept' : 'Dismiss'}
        tone={accept ? 'primary' : 'danger'}
        message={n && (accept
          ? `${formatINR(n.amount)} (${formatKg(n.qty)}, bill ${n.bill_no}) will be deducted from ${n.vendor_name}'s next payments until it is used up.`
          : `${n.netting_no} is dismissed and the advance on bill ${n.bill_no} keeps waiting for bales. A reason is required.`)}
        showReason
        requireReason={!accept}
        reasonLabel={accept ? 'Note (optional)' : 'Reason'}
        onConfirm={submit}
        onClose={() => setDialog(null)}
      />
    </>
  );
}
