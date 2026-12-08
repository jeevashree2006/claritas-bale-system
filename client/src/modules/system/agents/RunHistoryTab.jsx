import { useState } from 'react';
import { CircleCheck, Download, Eye } from 'lucide-react';
import { Alert, Button, EmptyState, Input, Select, Table } from '../../../ui-kit';
import api, { getErrorMessage } from '../../../services/api';
import StatusBadge from '../../bale-payments/shared/StatusBadge';
import Pagination from '../../bale-payments/shared/Pagination';
import exportCsv from '../../bale-payments/shared/exportCsv';
import { formatDateTime } from '../../bale-payments/shared/format';
import { formatDuration, RUN_STATUS_OPTIONS, YES_NO_OPTIONS } from './agentFormat';
import './agents.css';

const EXPORT_PAGE = 200;
const EXPORT_MAX = 5000;

/** Paged run history with filters and CSV export. `list` is a usePagedList('/agents/runs') instance. */
export default function RunHistoryTab({ list, agents, readOnly, onOpen }) {
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState(null);
  const { filters, setFilter } = list;
  const hasFilters = Object.values(filters).some(Boolean);

  const exportAll = async () => {
    setExporting(true);
    setExportError(null);
    try {
      const params = {};
      Object.entries(filters).forEach(([k, v]) => { if (v) params[k] = v; });
      const rows = [];
      for (let page = 1; rows.length < EXPORT_MAX; page += 1) {
        const res = await api.get('/agents/runs', { params: { ...params, page, pageSize: EXPORT_PAGE } });
        const data = res.data.data;
        rows.push(...data.rows);
        if (rows.length >= data.total || !data.rows.length) break;
      }
      exportCsv(`agent-runs-${new Date().toISOString().slice(0, 10)}.csv`, rows, [
        { key: 'id', label: 'Run #' },
        { key: 'agent_name', label: 'Agent' },
        { key: 'status', label: 'Status' },
        { key: 'started_at', label: 'Started' },
        { key: 'finished_at', label: 'Finished' },
        { label: 'Duration (s)', value: (r) => r.duration_sec },
        { key: 'tasks_completed', label: 'Tasks' },
        { key: 'alerts_generated', label: 'Alerts' },
        { key: 'summary', label: 'Summary' },
        { key: 'error_message', label: 'Error' },
        { key: 'reviewer_name', label: 'Reviewed by' },
        { key: 'reviewed_at', label: 'Reviewed at' },
        { key: 'review_note', label: 'Review note' },
      ]);
    } catch (err) {
      setExportError(getErrorMessage(err));
    } finally {
      setExporting(false);
    }
  };

  const columns = [
    { key: 'agent', label: 'Agent', render: (r) => (<><strong>{r.agent_name}</strong><span className="mo-sub">Run #{r.id}</span></>) },
    { key: 'started', label: 'Started', render: (r) => <span style={{ whiteSpace: 'nowrap' }}>{formatDateTime(r.started_at)}</span> },
    { key: 'duration', label: 'Duration', align: 'right', render: (r) => <span className="mo-num">{formatDuration(r.duration_sec, r.status === 'RUNNING')}</span> },
    { key: 'tasks', label: 'Tasks', align: 'right', render: (r) => <span className="mo-num">{r.tasks_completed}</span> },
    { key: 'alerts', label: 'Alerts', align: 'right', render: (r) => <span className="mo-num">{r.alerts_generated}</span> },
    { key: 'summary', label: 'Summary', render: (r) => <span className="ag-summary" title={r.error_message || r.summary || ''}>{r.error_message ? `Error: ${r.error_message}` : r.summary || '—'}</span> },
    { key: 'status', label: 'Status', render: (r) => <StatusBadge status={r.status} /> },
    {
      key: 'review',
      label: 'MD review',
      render: (r) => {
        if (r.reviewed_at) return <span className="ag-reviewed" title={r.review_note}><CircleCheck size={14} /> {r.reviewer_name || 'Reviewed'}</span>;
        if (r.status === 'RUNNING') return <span className="text-muted">—</span>;
        return readOnly
          ? <Button size="sm" variant="outline" onClick={(e) => { e.stopPropagation(); onOpen(r.id); }}>Review</Button>
          : <span className="text-muted">Pending</span>;
      },
    },
    {
      key: 'open',
      label: '',
      align: 'right',
      render: (r) => <Button size="sm" variant="ghost" icon={Eye} aria-label={`View run ${r.id}`} onClick={(e) => { e.stopPropagation(); onOpen(r.id); }} />,
    },
  ];

  return (
    <>
      <div className="mo-toolbar">
        <Select label="Agent" placeholder="All agents" value={filters.agent} onChange={(e) => setFilter('agent', e.target.value)}
          options={agents.map((a) => ({ value: String(a.id), label: a.name }))} />
        <Select label="Status" placeholder="Any status" value={filters.status} onChange={(e) => setFilter('status', e.target.value)} options={RUN_STATUS_OPTIONS} />
        <Select label="Reviewed" placeholder="Any" value={filters.reviewed} onChange={(e) => setFilter('reviewed', e.target.value)} options={YES_NO_OPTIONS} />
        <Input label="From" type="date" value={filters.from} max={filters.to || undefined} onChange={(e) => setFilter('from', e.target.value)} />
        <Input label="To" type="date" value={filters.to} min={filters.from || undefined} onChange={(e) => setFilter('to', e.target.value)} />
        <div className="ag-toolbar-actions">
          {hasFilters && (
            <Button variant="ghost" size="sm" onClick={() => list.setFilters({ agent: '', status: '', reviewed: '', from: '', to: '' })}>Clear</Button>
          )}
          <Button variant="outline" icon={Download} onClick={exportAll} loading={exporting} disabled={!list.total}>Export CSV</Button>
        </div>
      </div>
      {exportError && <div style={{ padding: 'var(--space-3) var(--space-4) 0' }}><Alert tone="danger" onClose={() => setExportError(null)}>{exportError}</Alert></div>}
      {list.error ? (
        <div style={{ padding: 'var(--space-4)' }}>
          <Alert tone="danger" title="Could not load run history" action={<Button size="sm" variant="outline" onClick={list.reload}>Retry</Button>}>{list.error}</Alert>
        </div>
      ) : (
        <Table
          columns={columns}
          rows={list.rows}
          loading={list.loading}
          onRowClick={(r) => onOpen(r.id)}
          empty={hasFilters
            ? <EmptyState compact title="No runs match these filters" description="Try a different agent, status or date range." />
            : <EmptyState compact title="No agent runs yet" description="Every run of the six agents – what it did, what it flagged – appears here for review." />}
        />
      )}
      <Pagination page={list.page} pageSize={list.pageSize} total={list.total} onChange={list.setPage} />
    </>
  );
}
