import { useCallback, useEffect, useMemo, useState } from 'react';
import { Boxes, Clock, Download, GitMerge, Lock, Play, RefreshCw, Wallet } from 'lucide-react';
import { Alert, Button, Card, EmptyState, Input, KpiCard, Modal, PageHeader, SearchBar, Select, Table, Tabs } from '../../ui-kit';
import { useAuth } from '../../context/AuthContext';
import { getErrorMessage } from '../../services/api';
import usePagedList from './shared/usePagedList';
import Pagination from './shared/Pagination';
import StatusBadge from './shared/StatusBadge';
import exportCsv from './shared/exportCsv';
import { formatDate, formatDateTime, formatINR, formatKg, formatNumber } from './shared/format';
import FifoRunDetailModal from './fifo/FifoRunDetailModal';
import { getAllAllocations, getFifoPreview, runFifo } from './fifo/fifoApi';
import './shared/shared.css';
import './fifo/fifo.css';

const TABS = [
  { value: 'runs', label: 'Runs' },
  { value: 'allocations', label: 'Allocation lines' },
  { value: 'position', label: 'Stock position' },
];

const RUN_STATUS_OPTIONS = ['COMPLETED', 'RUNNING', 'FAILED', 'REVERSED'].map((s) => ({ value: s, label: s.charAt(0) + s.slice(1).toLowerCase() }));

const CSV_COLUMNS = [
  { key: 'run_no', label: 'Run' },
  { key: 'bill_no', label: 'Bill no' },
  { label: 'Bill date', value: (r) => formatDate(r.bill_date) },
  { key: 'vendor_name', label: 'Vendor' },
  { key: 'vendor_code', label: 'Vendor code' },
  { key: 'warehouse_code', label: 'Warehouse' },
  { key: 'grade_code', label: 'Grade' },
  { key: 'conversion_no', label: 'Conversion' },
  { label: 'Conversion date', value: (r) => formatDate(r.conversion_date) },
  { key: 'qty', label: 'Qty (kg)' },
  { key: 'rate_per_kg', label: 'Rate (INR/kg)' },
  { key: 'amount', label: 'Amount (INR)' },
  { label: 'Locked', value: (r) => (r.is_locked ? 'Yes' : 'No') },
  { key: 'payment_ref', label: 'Payment ref' },
  { key: 'payment_status', label: 'Payment status' },
];

const today = () => new Date().toISOString().slice(0, 10);

export default function FifoAllocationPage() {
  const { readOnly } = useAuth();
  const [tab, setTab] = useState('runs');

  const runs = usePagedList('/fifo-runs', { status: '', from: '', to: '' });
  const lines = usePagedList('/fifo-runs/allocations', { warehouseId: '', gradeId: '', vendor: '' });

  const [preview, setPreview] = useState({ loading: true, error: null, data: null });
  const [vendorText, setVendorText] = useState('');
  const [runDialog, setRunDialog] = useState(false);
  const [scope, setScope] = useState({ warehouseId: '', gradeId: '' });
  const [running, setRunning] = useState(false);
  const [runError, setRunError] = useState(null);
  const [notice, setNotice] = useState(null); // { tone, title, text }
  const [detailId, setDetailId] = useState(null);
  const [exporting, setExporting] = useState(false);

  const loadPreview = useCallback(async () => {
    setPreview((p) => ({ ...p, loading: true, error: null }));
    try {
      setPreview({ loading: false, error: null, data: await getFifoPreview() });
    } catch (err) {
      setPreview((p) => ({ loading: false, error: getErrorMessage(err), data: p.data }));
    }
  }, []);
  useEffect(() => { loadPreview(); }, [loadPreview]);

  // Debounced vendor / bill search
  const { setFilter: setLineFilter } = lines;
  useEffect(() => {
    const t = setTimeout(() => setLineFilter('vendor', vendorText.trim()), 350);
    return () => clearTimeout(t);
  }, [vendorText, setLineFilter]);

  const warehouses = preview.data?.warehouses || [];
  const grades = preview.data?.grades || [];
  const totals = preview.data?.totals;
  const whOptions = warehouses.map((w) => ({ value: String(w.id), label: `${w.code} · ${w.name}` }));
  const grOptions = grades.map((g) => ({ value: String(g.id), label: `${g.code} · ${g.name}` }));

  const refresh = () => { loadPreview(); runs.reload(); lines.reload(); };

  /* ---------------- run FIFO ---------------- */
  const scopeGroups = useMemo(() => (preview.data?.groups || []).filter((g) =>
    (!scope.warehouseId || String(g.warehouseId) === scope.warehouseId) && (!scope.gradeId || String(g.gradeId) === scope.gradeId)), [preview.data, scope]);
  const scopeAllocatable = scopeGroups.reduce((s, g) => s + g.allocatableKg, 0);
  const scopeLabel = [
    scope.warehouseId ? warehouses.find((w) => String(w.id) === scope.warehouseId)?.code : null,
    scope.gradeId ? grades.find((g) => String(g.id) === scope.gradeId)?.code : null,
  ].filter(Boolean).join(' / ') || 'All warehouses and grades';

  const openRun = () => { setRunError(null); setRunDialog(true); };
  const doRun = async () => {
    setRunning(true);
    setRunError(null);
    try {
      const res = await runFifo({ warehouseId: scope.warehouseId, gradeId: scope.gradeId });
      const d = res.data;
      setRunDialog(false);
      setNotice(d.billsTouched > 0
        ? { tone: 'success', title: `FIFO run ${d.runNo} completed`, text: `${formatKg(d.totalQty)} allocated to ${d.billsTouched} bill(s) from ${d.conversionsUsed} conversion(s). ${formatINR(d.totalAmount)} is now waiting for approval.`, runId: d.id }
        : { tone: 'info', title: `FIFO run ${d.runNo} completed`, text: 'No new baled stock to allocate for the open bills in this scope.', runId: d.id });
      setTab('runs');
      refresh();
    } catch (err) {
      // 409 = run in progress OR FIFO agent switched off – the server message says which
      const msg = err?.response?.status === 409
        ? (err?.response?.data?.message || 'A FIFO run is already in progress. Wait for it to finish and try again.')
        : getErrorMessage(err);
      setRunError(msg);
      if (err?.response?.status !== 409) refresh();
    } finally {
      setRunning(false);
    }
  };

  /* ---------------- export ---------------- */
  const onExport = async () => {
    setExporting(true);
    try {
      const data = await getAllAllocations(lines.filters);
      if (!data.rows.length) {
        setNotice({ tone: 'info', title: 'Nothing to export', text: 'No allocation lines match the current filters.' });
      } else {
        exportCsv(`fifo-allocations-${today()}.csv`, data.rows, CSV_COLUMNS);
        if (data.total > data.rows.length) setNotice({ tone: 'warning', title: 'Export limited', text: `Exported the first ${data.rows.length} of ${data.total} lines. Narrow the filters to export the rest.` });
      }
    } catch (err) {
      setNotice({ tone: 'danger', title: 'Export failed', text: getErrorMessage(err) });
    } finally {
      setExporting(false);
    }
  };

  /* ---------------- columns ---------------- */
  const runColumns = [
    { key: 'run_no', label: 'Run #', render: (r) => <button type="button" className="fifo-link" onClick={() => setDetailId(r.id)}>{r.run_no}</button> },
    { key: 'run_at', label: 'Run at', render: (r) => <span className="fifo-nowrap">{formatDateTime(r.run_at)}<span className="mo-sub">{r.run_by_name || 'Scheduled'}</span></span> },
    { key: 'scope', label: 'Scope' },
    { key: 'conversions', label: 'Conversions', align: 'right', render: (r) => <span className="mo-num">{formatNumber(r.conversions_used)}</span> },
    { key: 'bills', label: 'Bills touched', align: 'right', render: (r) => <span className="mo-num">{formatNumber(r.bills_touched)}</span> },
    { key: 'qty', label: 'Allocated', align: 'right', render: (r) => <span className="mo-num">{formatKg(r.total_qty)}</span> },
    { key: 'amount', label: 'Amount', align: 'right', render: (r) => <span className="mo-num">{formatINR(r.total_amount)}</span> },
    { key: 'status', label: 'Status', render: (r) => <span title={r.error_message || undefined}><StatusBadge status={r.status} /></span> },
  ];

  const lineColumns = [
    { key: 'run', label: 'Run', render: (r) => <button type="button" className="fifo-link" onClick={() => setDetailId(r.run_id)}>{r.run_no}</button> },
    { key: 'bill', label: 'Bill', render: (r) => <span className="fifo-nowrap">{r.bill_no}<span className="mo-sub">{formatDate(r.bill_date)}</span></span> },
    { key: 'vendor', label: 'Vendor', render: (r) => <span>{r.vendor_name}<span className="mo-sub">{r.vendor_code}</span></span> },
    { key: 'wh', label: 'WH / grade', render: (r) => <span className="fifo-nowrap">{r.warehouse_code} · {r.grade_code}</span> },
    { key: 'conv', label: 'Conversion', render: (r) => <span className="fifo-nowrap">{r.conversion_no}<span className="mo-sub">{formatDate(r.conversion_date)}</span></span> },
    { key: 'qty', label: 'Qty', align: 'right', render: (r) => <span className="mo-num">{formatKg(r.qty)}</span> },
    { key: 'rate', label: 'Rate', align: 'right', render: (r) => <span className="mo-num">{formatINR(r.rate_per_kg)}</span> },
    { key: 'amount', label: 'Amount', align: 'right', render: (r) => <span className="mo-num">{formatINR(r.amount)}</span> },
    { key: 'payment', label: 'Payment', render: (r) => (r.payment_ref
      ? <span className="fifo-nowrap">{r.payment_ref}{r.is_locked ? <Lock size={12} className="fifo-lock" aria-label="Locked (released)" /> : null}<span className="mo-sub"><StatusBadge status={r.payment_status} /></span></span>
      : <span className="text-muted">—</span>) },
  ];

  const positionColumns = [
    { key: 'group', label: 'Warehouse / grade', render: (g) => <strong className="fifo-nowrap">{g.warehouseCode} · {g.gradeCode}</strong> },
    { key: 'baled', label: 'Baled, not allocated', align: 'right', render: (g) => <span className="mo-num">{formatKg(g.baledAvailableKg)}<span className="mo-sub">{g.conversions} conversion(s)</span></span> },
    { key: 'open', label: 'Open bills', align: 'right', render: (g) => <span className="mo-num">{formatKg(g.openBillKg)}<span className="mo-sub">{g.openBills} bill(s)</span></span> },
    { key: 'next', label: 'Next run can allocate', align: 'right', render: (g) => <span className="mo-num">{formatKg(g.allocatableKg)}</span> },
    { key: 'waiting', label: 'Waiting for baling', align: 'right', render: (g) => <span className={`mo-num ${g.waitingForBalingKg > 0 ? 'fifo-warn' : ''}`}>{formatKg(g.waitingForBalingKg)}</span> },
    { key: 'blocked', label: 'Blocked by exception', align: 'right', render: (g) => (g.blockedBills
      ? <span className="mo-num">{formatKg(g.blockedKg)}<span className="mo-sub">{g.blockedBills} bill(s)</span></span>
      : <span className="text-muted">—</span>) },
    { key: 'pending', label: 'Waiting approval', align: 'right', render: (g) => <span className="mo-num">{formatINR(g.pendingAmount)}<span className="mo-sub">{g.pendingPayments} payment(s)</span></span> },
  ];

  const runFiltersOn = runs.filters.status || runs.filters.from || runs.filters.to;
  const lineFiltersOn = lines.filters.warehouseId || lines.filters.gradeId || lines.filters.vendor;
  const lastRun = preview.data?.lastRun;

  return (
    <div className="page">
      <PageHeader
        module="Bale Payments"
        title="FIFO Allocation"
        description={readOnly
          ? 'Baled quantity matched to the oldest open bills per warehouse + grade (read-only).'
          : 'Match baled quantity to the oldest open bills per warehouse + grade. A run never allocates more than a bill accepted or a conversion produced, and prepares payments for approval.'}
        actions={(
          <>
            <Button variant="outline" icon={RefreshCw} onClick={refresh} loading={preview.loading && !!preview.data}>Refresh</Button>
            <Button variant="secondary" icon={Download} onClick={onExport} loading={exporting}>Export lines</Button>
            {!readOnly && <Button icon={Play} onClick={openRun} loading={running} disabled={running || preview.loading}>Run FIFO</Button>}
          </>
        )}
      />

      {notice && (
        <Alert tone={notice.tone} title={notice.title} onClose={() => setNotice(null)}
          action={notice.runId ? <Button size="sm" variant="outline" onClick={() => setDetailId(notice.runId)}>View run</Button> : undefined}>
          {notice.text}
        </Alert>
      )}
      {preview.error && (
        <Alert tone="danger" title="Could not load the FIFO position" action={<Button size="sm" variant="outline" onClick={loadPreview}>Retry</Button>}>{preview.error}</Alert>
      )}

      <div className="grid grid--kpi">
        <KpiCard label="Baled, not allocated" value={formatKg(totals?.baledNotAllocatedKg)} icon={GitMerge} tone="primary" loading={preview.loading && !preview.data}
          hint={totals ? `${formatKg(totals.allocatableKg)} can be allocated now` : 'Conversions without a blocking exception'} />
        <KpiCard label="Open bill quantity" value={formatKg(totals?.openBillKg)} icon={Boxes} tone="info" loading={preview.loading && !preview.data}
          hint={totals?.blockedBills ? `${formatKg(totals.blockedKg)} more blocked by exceptions` : 'Accepted kg not yet allocated'} />
        <KpiCard label="Eligible, waiting approval" value={formatINR(totals?.eligibleAmountPending)} icon={Wallet} tone="success" loading={preview.loading && !preview.data}
          hint={totals ? `${totals.pendingPayments} payment(s) pending approval` : undefined} />
        <KpiCard label="Waiting for baling" value={formatKg(totals?.waitingForBalingKg)} icon={Clock} tone="warning" loading={preview.loading && !preview.data}
          hint={lastRun ? `Last run ${lastRun.run_no} · ${formatDateTime(lastRun.run_at)}` : 'No FIFO run yet'} />
      </div>

      <Card flush>
        <div className="fifo-tabs"><Tabs tabs={TABS} value={tab} onChange={setTab} /></div>

        {tab === 'runs' && (
          <>
            <div className="mo-toolbar">
              <Select label="Status" placeholder="All statuses" value={runs.filters.status} options={RUN_STATUS_OPTIONS}
                onChange={(e) => runs.setFilter('status', e.target.value)} />
              <div className="fifo-dates">
                <Input label="From" type="date" value={runs.filters.from} max={runs.filters.to || undefined} onChange={(e) => runs.setFilter('from', e.target.value)} />
                <Input label="To" type="date" value={runs.filters.to} min={runs.filters.from || undefined} onChange={(e) => runs.setFilter('to', e.target.value)} />
              </div>
              {runFiltersOn && <Button variant="ghost" onClick={() => runs.setFilters({ status: '', from: '', to: '' })}>Clear</Button>}
            </div>
            {runs.error ? (
              <div className="fifo-pad">
                <Alert tone="danger" title="Could not load FIFO runs" action={<Button size="sm" variant="outline" onClick={runs.reload}>Retry</Button>}>{runs.error}</Alert>
              </div>
            ) : (
              <Table columns={runColumns} rows={runs.rows} loading={runs.loading}
                empty={<EmptyState icon={GitMerge} compact
                  title={runFiltersOn ? 'No runs match these filters' : 'No FIFO runs yet'}
                  description="Each run matches baled quantity to the oldest open bills per warehouse + grade, and never over-allocates." />} />
            )}
            <Pagination page={runs.page} pageSize={runs.pageSize} total={runs.total} onChange={runs.setPage} />
          </>
        )}

        {tab === 'allocations' && (
          <>
            <div className="mo-toolbar">
              <SearchBar placeholder="Search vendor or bill no" value={vendorText} onChange={(e) => setVendorText(e.target.value)} />
              <Select label="Warehouse" placeholder="All warehouses" value={lines.filters.warehouseId} options={whOptions}
                onChange={(e) => lines.setFilter('warehouseId', e.target.value)} />
              <Select label="Grade" placeholder="All grades" value={lines.filters.gradeId} options={grOptions}
                onChange={(e) => lines.setFilter('gradeId', e.target.value)} />
              {lineFiltersOn && <Button variant="ghost" onClick={() => { setVendorText(''); lines.setFilters({ warehouseId: '', gradeId: '', vendor: '' }); }}>Clear</Button>}
            </div>
            {lines.error ? (
              <div className="fifo-pad">
                <Alert tone="danger" title="Could not load allocation lines" action={<Button size="sm" variant="outline" onClick={lines.reload}>Retry</Button>}>{lines.error}</Alert>
              </div>
            ) : (
              <Table columns={lineColumns} rows={lines.rows} loading={lines.loading}
                empty={<EmptyState icon={GitMerge} compact
                  title={lineFiltersOn ? 'No allocation lines match these filters' : 'No allocations yet'}
                  description="Allocation lines appear after a FIFO run matches baled stock to open bills." />} />
            )}
            <Pagination page={lines.page} pageSize={lines.pageSize} total={lines.total} onChange={lines.setPage} />
          </>
        )}

        {tab === 'position' && (
          <div className="fifo-groups">
            <Table columns={positionColumns} rows={preview.data?.groups || []} rowKey="key" loading={preview.loading && !preview.data}
              empty={<EmptyState icon={Boxes} compact title="Nothing waiting" description="No open bills, unallocated baled stock or pending payments." />} />
          </div>
        )}
      </Card>

      <Modal
        open={runDialog}
        title="Run FIFO allocation"
        onClose={running ? undefined : () => setRunDialog(false)}
        footer={(
          <>
            <Button variant="outline" onClick={() => setRunDialog(false)} disabled={running}>Cancel</Button>
            <Button icon={Play} onClick={doRun} loading={running}>Run FIFO</Button>
          </>
        )}
      >
        <div className="mo-dialog">
          <p className="mo-dialog__message">
            Baled stock is matched to the oldest open bills first. Each touched bill gets a payment waiting for approval.
            Bills or conversions with an open exception are skipped; released allocations are never changed.
          </p>
          {runError && <Alert tone={runError.includes('in progress') ? 'warning' : 'danger'}>{runError}</Alert>}
          <div className="fifo-scope">
            <Select label="Warehouse" placeholder="All warehouses" value={scope.warehouseId} options={whOptions} disabled={running}
              onChange={(e) => setScope((s) => ({ ...s, warehouseId: e.target.value }))} />
            <Select label="Grade" placeholder="All grades" value={scope.gradeId} options={grOptions} disabled={running}
              onChange={(e) => setScope((s) => ({ ...s, gradeId: e.target.value }))} />
          </div>
          <p className="fifo-scope__summary">
            Scope: <strong>{scopeLabel}</strong>. Expected now: <strong>{formatKg(scopeAllocatable)}</strong> across {scopeGroups.filter((g) => g.allocatableKg > 0).length} warehouse/grade group(s).
          </p>
        </div>
      </Modal>

      <FifoRunDetailModal runId={detailId} onClose={() => setDetailId(null)} />
    </div>
  );
}
