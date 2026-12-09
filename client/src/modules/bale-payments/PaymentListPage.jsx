import { useCallback, useEffect, useMemo, useState } from 'react';
import { CalendarCheck, CheckCircle2, Download, RefreshCw, Send, Wallet } from 'lucide-react';
import { Alert, Button, Card, EmptyState, Input, PageHeader, SearchBar, Select, Table, Tabs } from '../../ui-kit';
import { useAuth } from '../../context/AuthContext';
import { getErrorMessage } from '../../services/api';
import usePagedList from './shared/usePagedList';
import Pagination from './shared/Pagination';
import ConfirmDialog from './shared/ConfirmDialog';
import StatusBadge from './shared/StatusBadge';
import exportCsv from './shared/exportCsv';
import { formatDate, formatDateTime, formatINR, formatKg } from './shared/format';
import { BasisCell } from './shared/BasisBadge';
import { PAYMENT_BASES } from './shared/labels';
import PaymentDetailModal from './payments/PaymentDetailModal';
import { exportPayments, getPaymentFilters, getPaymentSummary, markPaid, releaseBatch, releasePayment } from './payments/paymentsApi';
import './shared/shared.css';
import './payments/payments.css';

const TABS = [
  { value: 'APPROVED', label: 'Approved' },
  { value: 'RELEASED', label: 'Released' },
  { value: 'PAID', label: 'Paid' },
  { value: 'ALL', label: 'All' },
];

const EMPTY_TEXT = {
  APPROVED: { title: 'Nothing waiting for release', description: 'Payments appear here once they are approved in Approvals.' },
  RELEASED: { title: 'No released payments', description: 'Released payments wait here until Finance records the Zoho payment reference.' },
  PAID: { title: 'No paid payments yet', description: 'Mark a released payment as paid with its Zoho Books payment reference.' },
  ALL: { title: 'No payments found', description: 'Payments are created by FIFO runs, approved exceptions and Payment Prep, and decided in Approvals.' },
};

const CSV_COLUMNS = [
  { key: 'payment_ref', label: 'Payment ref' },
  { label: 'Basis', value: (r) => PAYMENT_BASES[r.basis]?.label || r.basis },
  { key: 'bill_no', label: 'Bill no' },
  { key: 'vendor_name', label: 'Vendor' },
  { key: 'vendor_code', label: 'Vendor code' },
  { key: 'warehouse_code', label: 'Warehouse' },
  { key: 'grade_code', label: 'Grade' },
  { key: 'qty', label: 'Qty (kg)' },
  { key: 'payable_amount', label: 'Approved amount (INR)' },
  { key: 'status', label: 'Status' },
  { key: 'released_at', label: 'Released at' },
  { key: 'zoho_payment_ref', label: 'Zoho payment ref' },
  { key: 'paid_at', label: 'Paid at' },
  { key: 'reason', label: 'Why this amount' },
];

const today = () => new Date().toISOString().slice(0, 10);

export default function PaymentListPage() {
  const { readOnly } = useAuth();
  const list = usePagedList('/payments', { status: 'APPROVED', search: '', warehouseId: '', from: '', to: '', today: '' });
  const { setFilter, filters } = list;

  const [counts, setCounts] = useState(null);
  const [amounts, setAmounts] = useState(null);
  const [warehouses, setWarehouses] = useState([]);
  const [searchText, setSearchText] = useState('');
  const [selected, setSelected] = useState(() => new Set());
  const [dialog, setDialog] = useState(null); // { type: 'release' | 'paid' | 'batch', payment? }
  const [detailId, setDetailId] = useState(null);
  const [detailKey, setDetailKey] = useState(0);
  const [notice, setNotice] = useState(null); // { tone, title, text, skipped? }
  const [exporting, setExporting] = useState(false);

  // Tab counts + totals: the list endpoint returns them (ignoring the status tab, respecting the other
  // filters). usePagedList keeps only rows/total, so ask for them with a 1-row request whenever the list reloads.
  const { search, warehouseId, from, to, today: todayOnly } = filters;
  useEffect(() => {
    let alive = true;
    getPaymentSummary({ status: 'ALL', search, warehouseId, from, to, today: todayOnly })
      .then((d) => { if (alive) { setCounts(d.counts); setAmounts(d.amounts); } })
      .catch(() => { if (alive) { setCounts(null); setAmounts(null); } });
    return () => { alive = false; };
  }, [search, warehouseId, from, to, todayOnly, list.rows]);

  useEffect(() => {
    getPaymentFilters().then((d) => setWarehouses(d.warehouses || [])).catch(() => setWarehouses([]));
  }, []);

  // Debounced vendor / bill search
  useEffect(() => {
    const t = setTimeout(() => { if (searchText.trim() !== (filters.search || '')) setFilter('search', searchText.trim()); }, 350);
    return () => clearTimeout(t);
  }, [searchText, filters.search, setFilter]);

  // Selection only makes sense for rows on screen
  useEffect(() => { setSelected(new Set()); }, [list.rows]);

  const releasable = useMemo(() => list.rows.filter((r) => r.status === 'APPROVED'), [list.rows]);
  const canSelect = !readOnly && releasable.length > 0;
  const allSelected = canSelect && releasable.every((r) => selected.has(r.id));
  const selectedRows = list.rows.filter((r) => selected.has(r.id));
  const selectedAmount = selectedRows.reduce((s, r) => s + Number(r.payable_amount || 0), 0);

  const toggle = (id) => setSelected((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const toggleAll = () => setSelected(allSelected ? new Set() : new Set(releasable.map((r) => r.id)));

  const refresh = useCallback(() => { list.reload(); setDetailKey((k) => k + 1); }, [list]);

  const doRelease = async () => {
    const res = await releasePayment(dialog.payment.id);
    setNotice({ tone: 'success', title: 'Released to Finance', text: `${res.message}. Allocations are now locked.` });
    refresh();
  };
  const doMarkPaid = async ({ reference }) => {
    const res = await markPaid(dialog.payment.id, { zohoPaymentRef: reference });
    setNotice({ tone: 'success', title: 'Marked paid', text: `${res.message} (Zoho ref ${reference}).` });
    refresh();
  };
  const doBatch = async () => {
    const res = await releaseBatch(selectedRows.map((r) => r.id));
    const { released, skipped } = res.data;
    setNotice({
      tone: skipped.length ? (released.length ? 'warning' : 'danger') : 'success',
      title: `${released.length} payment${released.length === 1 ? '' : 's'} released${skipped.length ? `, ${skipped.length} skipped` : ''}`,
      text: released.length ? `Released: ${released.map((r) => r.payment_ref).join(', ')}` : null,
      skipped,
    });
    setSelected(new Set());
    refresh();
  };

  const onExport = async () => {
    setExporting(true);
    try {
      const res = await exportPayments(filters);
      const rows = res.data.rows.map((r) => ({ ...r, released_at: r.released_at || '', paid_at: r.paid_at || '' }));
      if (!rows.length) {
        setNotice({ tone: 'info', title: 'Nothing to export', text: 'No payments match the current tab and filters.' });
      } else {
        exportCsv(`payments-${filters.status.toLowerCase()}-${today()}.csv`, rows, CSV_COLUMNS);
        setNotice(res.data.truncated
          ? { tone: 'warning', title: 'Export truncated', text: res.message }
          : { tone: 'success', title: 'Export ready', text: `${rows.length} payment${rows.length === 1 ? '' : 's'} exported for Finance.` });
      }
    } catch (err) {
      setNotice({ tone: 'danger', title: 'Export failed', text: getErrorMessage(err) });
    } finally {
      setExporting(false);
    }
  };

  const columns = [
    ...(!canSelect ? [] : [{
      key: 'select', label: <input type="checkbox" className="pl-check" aria-label="Select all approved" checked={allSelected} onChange={toggleAll} />, width: 36,
      render: (r) => (
        <input type="checkbox" className="pl-check" aria-label={`Select ${r.payment_ref}`} disabled={r.status !== 'APPROVED'}
          checked={selected.has(r.id)} onChange={() => toggle(r.id)} onClick={(e) => e.stopPropagation()} />
      ),
    }]),
    { key: 'payment_ref', label: 'Payment', render: (r) => (
      <span><button type="button" className="pl-link" onClick={() => setDetailId(r.id)}>{r.payment_ref}</button>
        {r.run_no && <span className="mo-sub">{r.run_no}</span>}</span>) },
    { key: 'basis', label: 'Basis / why', render: (r) => <BasisCell row={r} /> },
    { key: 'vendor', label: 'Vendor', render: (r) => <span>{r.vendor_name}<span className="mo-sub">{r.vendor_code}</span></span> },
    { key: 'bill', label: 'Bill', render: (r) => <span className="pl-nowrap">{r.bill_no}<span className="mo-sub">{formatDate(r.bill_date)}</span></span> },
    { key: 'wh', label: 'WH / grade', render: (r) => <span className="pl-nowrap">{r.warehouse_code} · {r.grade_code}</span> },
    { key: 'qty', label: 'Qty', align: 'right', render: (r) => <span className="mo-num">{formatKg(r.qty)}</span> },
    { key: 'amount', label: 'Amount', align: 'right', render: (r) => (
      <span className="mo-num">{formatINR(r.payable_amount)}
        {r.approved_amount != null && Number(r.approved_amount) !== Number(r.amount) && <span className="mo-sub">of {formatINR(r.amount)}</span>}</span>) },
    { key: 'approver', label: 'Approved by', render: (r) => <span>{r.approver_name || '—'}<span className="mo-sub">{formatDateTime(r.approved_at)}</span></span> },
    { key: 'released', label: 'Released', render: (r) => <span>{r.released_by_name || '—'}<span className="mo-sub">{formatDateTime(r.released_at)}</span></span> },
    { key: 'paid', label: 'Zoho ref / paid', render: (r) => (r.zoho_payment_ref
      ? <span><span className="mono">{r.zoho_payment_ref}</span><span className="mo-sub">{formatDateTime(r.paid_at)}{r.paid_by_name ? ` · ${r.paid_by_name}` : ''}</span></span>
      : <span className="text-muted">—</span>) },
    { key: 'status', label: 'Status', render: (r) => <StatusBadge status={r.status} /> },
    ...(readOnly ? [] : [{
      key: 'actions', label: '', align: 'right', render: (r) => (
        <div className="pl-actions">
          {r.status === 'APPROVED' && <Button size="sm" icon={Send} onClick={() => setDialog({ type: 'release', payment: r })}>Release</Button>}
          {r.status === 'RELEASED' && <Button size="sm" variant="outline" icon={CheckCircle2} onClick={() => setDialog({ type: 'paid', payment: r })}>Mark paid</Button>}
        </div>
      ),
    }]),
  ];

  const tabs = TABS.map((t) => ({ ...t, count: counts ? counts[t.value] ?? 0 : undefined }));
  const hasFilters = filters.search || filters.warehouseId || filters.from || filters.to || filters.today;
  const emptyText = hasFilters
    ? { title: 'No payments match these filters', description: 'Clear the search, warehouse, dates or the Today filter to see more.' }
    : EMPTY_TEXT[filters.status];

  return (
    <div className="page">
      <PageHeader
        module="Bale Payments"
        title="Payment List"
        description={readOnly
          ? 'Approved, released and paid vendor payments (read-only).'
          : 'Release approved payments to Finance and record the Zoho Books payment reference once paid. Nothing is changed in Zoho from this app.'}
        actions={(
          <>
            <Button variant="outline" icon={RefreshCw} onClick={refresh} loading={list.loading}>Refresh</Button>
            <Button variant="secondary" icon={Download} onClick={onExport} loading={exporting}>Export for Finance</Button>
          </>
        )}
      />

      {notice && (
        <Alert tone={notice.tone} title={notice.title} onClose={() => setNotice(null)}>
          {notice.text && <span>{notice.text}</span>}
          {notice.skipped?.length > 0 && (
            <div className="pl-batch-result">
              <ul>{notice.skipped.map((s) => <li key={s.id}>{s.reason}</li>)}</ul>
            </div>
          )}
        </Alert>
      )}

      {amounts && (
        <div className="pl-summary">
          <div className="pl-summary__item"><div className="pl-summary__label">Approved · to release</div><div className="pl-summary__value">{formatINR(amounts.APPROVED)}</div></div>
          <div className="pl-summary__item"><div className="pl-summary__label">Released · awaiting payment</div><div className="pl-summary__value">{formatINR(amounts.RELEASED)}</div></div>
          <div className="pl-summary__item"><div className="pl-summary__label">Paid</div><div className="pl-summary__value">{formatINR(amounts.PAID)}</div></div>
        </div>
      )}

      <Card flush>
        <div className="pl-tabs"><Tabs tabs={tabs} value={filters.status} onChange={(v) => setFilter('status', v)} /></div>
        <div className="mo-toolbar">
          <SearchBar placeholder="Search vendor, bill, payment or Zoho ref" value={searchText} onChange={(e) => setSearchText(e.target.value)} />
          <Select label="Warehouse" placeholder="All warehouses" value={filters.warehouseId}
            options={warehouses.map((w) => ({ value: String(w.id), label: `${w.code} · ${w.name}` }))}
            onChange={(e) => setFilter('warehouseId', e.target.value)} />
          <div className="pl-dates">
            <Input label="From" type="date" value={filters.from} max={filters.to || undefined} onChange={(e) => setFilter('from', e.target.value)} />
            <Input label="To" type="date" value={filters.to} min={filters.from || undefined} onChange={(e) => setFilter('to', e.target.value)} />
          </div>
          <Button variant={filters.today ? 'primary' : 'outline'} icon={CalendarCheck} aria-pressed={!!filters.today} style={{ flex: '0 0 auto' }}
            title="Today's list for Finance: approved and waiting release, or prepared / released today"
            onClick={() => setFilter('today', filters.today ? '' : '1')}>Today</Button>
          {hasFilters && (
            <Button variant="ghost" onClick={() => { setSearchText(''); ['search', 'warehouseId', 'from', 'to', 'today'].forEach((k) => setFilter(k, '')); }}>Clear</Button>
          )}
        </div>

        {!readOnly && selected.size > 0 && (
          <div className="pl-bulkbar">
            <span><strong>{selected.size}</strong> selected · {formatINR(selectedAmount)}</span>
            <div className="mo-actions">
              <Button variant="ghost" size="sm" onClick={() => setSelected(new Set())}>Clear selection</Button>
              <Button size="sm" icon={Send} onClick={() => setDialog({ type: 'batch' })}>Release selected</Button>
            </div>
          </div>
        )}

        {list.error ? (
          <div style={{ padding: 16 }}>
            <Alert tone="danger" title="Could not load payments" action={<Button size="sm" variant="outline" onClick={list.reload}>Retry</Button>}>{list.error}</Alert>
          </div>
        ) : (
          <Table columns={columns} rows={list.rows} loading={list.loading}
            empty={<EmptyState icon={Wallet} title={emptyText.title} description={emptyText.description} compact />} />
        )}
        <Pagination page={list.page} pageSize={list.pageSize} total={list.total} onChange={list.setPage} />
      </Card>

      <PaymentDetailModal
        paymentId={detailId}
        refreshKey={detailKey}
        readOnly={readOnly}
        onClose={() => setDetailId(null)}
        onRelease={(p) => setDialog({ type: 'release', payment: p })}
        onMarkPaid={(p) => setDialog({ type: 'paid', payment: p })}
      />

      <ConfirmDialog
        open={dialog?.type === 'release'}
        title="Release payment"
        confirmLabel="Release to Finance"
        message={dialog?.payment && `Release ${dialog.payment.payment_ref} – ${formatINR(dialog.payment.payable_amount)} to ${dialog.payment.vendor_name} (bill ${dialog.payment.bill_no})? Its allocations are locked and it cannot be released again.`}
        onConfirm={doRelease}
        onClose={() => setDialog(null)}
      />
      <ConfirmDialog
        open={dialog?.type === 'paid'}
        title="Mark payment paid"
        confirmLabel="Mark paid"
        message={dialog?.payment && `Confirm ${dialog.payment.payment_ref} – ${formatINR(dialog.payment.payable_amount)} to ${dialog.payment.vendor_name} was paid in Zoho Books.`}
        showReference
        requireReference
        referenceLabel="Zoho payment reference"
        onConfirm={doMarkPaid}
        onClose={() => setDialog(null)}
      />
      <ConfirmDialog
        open={dialog?.type === 'batch'}
        title="Release selected payments"
        confirmLabel={`Release ${selectedRows.length}`}
        message={`Release ${selectedRows.length} approved payment${selectedRows.length === 1 ? '' : 's'} totalling ${formatINR(selectedAmount)} to Finance? Each one is released separately; any that cannot be released are skipped and listed.`}
        onConfirm={doBatch}
        onClose={() => setDialog(null)}
      />
    </div>
  );
}
