import { useEffect, useState } from 'react';
import { Download, History } from 'lucide-react';
import { Alert, Button, EmptyState, SearchBar, Select, Table } from '../../../ui-kit';
import usePagedList from '../shared/usePagedList';
import Pagination from '../shared/Pagination';
import StatusBadge from '../shared/StatusBadge';
import exportCsv from '../shared/exportCsv';
import { formatDateTime, formatINR, humanize } from '../shared/format';
import { exceptionTypeLabel } from '../shared/labels';
import { DECISIONS } from './approvalsApi';

export default function HistoryTab({ reloadKey }) {
  const list = usePagedList('/approvals/history', { target: '', decision: '', search: '' });
  const [search, setSearch] = useState('');
  const { reload } = list;

  useEffect(() => {
    const t = setTimeout(() => { if (search !== list.filters.search) list.setFilter('search', search); }, 350);
    return () => clearTimeout(t);
  }, [search]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (reloadKey) reload(); }, [reloadKey]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <>
      <div className="mo-toolbar">
        <SearchBar placeholder="Search reference, bill, vendor or approver…" value={search} onChange={(e) => setSearch(e.target.value)} />
        <Select label="Decided on" placeholder="Payments and exceptions" value={list.filters.target} onChange={(e) => list.setFilter('target', e.target.value)}
          options={[{ value: 'payment', label: 'Payments' }, { value: 'exception', label: 'Exceptions' }]} />
        <Select label="Decision" placeholder="All decisions" value={list.filters.decision} onChange={(e) => list.setFilter('decision', e.target.value)}
          options={DECISIONS.map((d) => ({ value: d, label: humanize(d) }))} />
        <Button variant="outline" icon={Download} disabled={!list.rows.length} style={{ flex: '0 0 auto' }}
          onClick={() => exportCsv('approval-history.csv', list.rows, [
            { key: 'approval_ref', label: 'Approval' }, { key: 'decided_at', label: 'Decided at' }, { key: 'decided_by_name', label: 'Approver' },
            { key: 'decision', label: 'Decision' }, { key: 'amount', label: 'Amount' },
            { label: 'On', value: (r) => r.payment_ref || r.exception_no }, { key: 'bill_no', label: 'Bill' }, { key: 'vendor_name', label: 'Vendor' },
            { key: 'reason', label: 'Reason' },
          ])}>Export</Button>
      </div>
      {list.error && <div style={{ padding: 16 }}><Alert tone="danger" title="Could not load history">{list.error}</Alert></div>}
      <Table
        columns={[
          { key: 'decided_at', label: 'When', render: (r) => <>{formatDateTime(r.decided_at)}<span className="mo-sub">{r.approval_ref}</span></> },
          { key: 'decision', label: 'Decision', render: (r) => <StatusBadge status={r.decision} /> },
          { key: 'on', label: 'On', render: (r) => (r.payment_ref
            ? <><span className="apr-ref">{r.payment_ref}</span><span className="mo-sub">Payment · {humanize(r.payment_status)}</span></>
            : <><span className="apr-ref">{r.exception_no}</span><span className="mo-sub">{exceptionTypeLabel(r.exception_type)}</span></>) },
          { key: 'bill_no', label: 'Bill / vendor', render: (r) => <>{r.bill_no || '—'}<span className="mo-sub">{r.vendor_name || ''}</span></> },
          { key: 'amount', label: 'Amount', align: 'right', render: (r) => <span className="mo-num">{Number(r.amount) > 0 ? formatINR(r.amount) : '—'}</span> },
          { key: 'decided_by_name', label: 'Approver' },
          { key: 'reason', label: 'Reason', render: (r) => <span className="apr-reason apr-clamp" title={r.reason}>{r.reason || '—'}</span> },
        ]}
        rows={list.rows}
        loading={list.loading}
        empty={<EmptyState icon={History} title="No decisions yet" description="Every approve, hold and reject decision is recorded here with the approver and reason." />}
      />
      <Pagination page={list.page} pageSize={list.pageSize} total={list.total} onChange={list.setPage} />
    </>
  );
}
