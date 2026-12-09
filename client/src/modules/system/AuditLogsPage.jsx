import { useCallback, useEffect, useState } from 'react';
import { Download, RefreshCw, ScrollText, Lock, ShieldCheck } from 'lucide-react';
import { Alert, Badge, Button, Card, EmptyState, PageHeader, Table } from '../../ui-kit';
import api, { getErrorMessage } from '../../services/api';
import usePagedList from '../bale-payments/shared/usePagedList';
import Pagination from '../bale-payments/shared/Pagination';
import exportCsv from '../bale-payments/shared/exportCsv';
import { formatDateTime, humanize } from '../bale-payments/shared/format';
import AuditFilters, { EMPTY_FILTERS } from './audit/AuditFilters';
import AuditDetailModal from './audit/AuditDetailModal';
import ActorBadge from './audit/ActorBadge';
import IntegrityResult from './audit/IntegrityResult';
import './audit/auditLogs.css';

const PAGE_SIZE = 25;

const COLUMNS = [
  { key: 'created_at', label: 'Time', render: (r) => <span className="al-time">{formatDateTime(r.created_at)}</span> },
  {
    key: 'actor', label: 'User / actor',
    render: (r) => (
      <span className="al-actor">
        <span className="al-actor__name">{r.actor_name}</span>
        <span><ActorBadge type={r.actor_type} /></span>
      </span>
    ),
  },
  { key: 'action', label: 'Action', render: (r) => <span className="al-action" title={humanize(r.action)}>{r.action}</span> },
  { key: 'module', label: 'Module', render: (r) => r.module_label },
  {
    key: 'record', label: 'Record',
    render: (r) => (r.entity_id || r.entity_type ? (
      <span className="al-record">{r.entity_type || '—'}{r.entity_id ? ` #${r.entity_id}` : ''}</span>
    ) : <span className="text-muted">—</span>),
  },
  {
    key: 'summary', label: 'Change',
    render: (r) => (r.summary
      ? <span className="al-summary" title={r.summary}>{r.summary}</span>
      : <span className="text-muted">—</span>),
  },
];

const CSV_COLUMNS = [
  { key: 'id', label: 'Entry id' },
  { key: 'created_at', label: 'Time' },
  { key: 'actor_type', label: 'Actor type' },
  { key: 'actor_id', label: 'Actor id' },
  { key: 'actor_name', label: 'Actor' },
  { key: 'action', label: 'Action' },
  { key: 'module_label', label: 'Module' },
  { key: 'entity_type', label: 'Record type' },
  { key: 'entity_id', label: 'Record id' },
  { key: 'summary', label: 'Change summary' },
  { key: 'previous_value', label: 'Before' },
  { key: 'new_value', label: 'After' },
];

const cleanParams = (filters) => Object.fromEntries(Object.entries(filters).filter(([, v]) => v !== '' && v != null));

/** System › Audit Logs – read-only for ADMIN and MD. The log is append-only: no edit or delete anywhere. */
export default function AuditLogsPage() {
  const list = usePagedList('/audit-logs', EMPTY_FILTERS, { pageSize: PAGE_SIZE });
  const { setFilters, setPage } = list;
  const [options, setOptions] = useState(null);
  const [optionsError, setOptionsError] = useState(null);
  const [selectedId, setSelectedId] = useState(null);
  const [exporting, setExporting] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [integrity, setIntegrity] = useState(null); // { result, message } | { error }
  const [notice, setNotice] = useState(null); // { tone, title, text }

  const loadOptions = useCallback(async () => {
    try {
      const res = await api.get('/audit-logs/filters');
      setOptions(res.data.data);
      setOptionsError(null);
    } catch (err) {
      setOptionsError(getErrorMessage(err));
    }
  }, []);
  useEffect(() => { loadOptions(); }, [loadOptions]);

  const changeFilter = useCallback((key, value) => {
    const patch = typeof key === 'object' ? key : { [key]: value };
    setFilters((f) => ({ ...f, ...patch }));
    setPage(1);
  }, [setFilters, setPage]);

  const clearFilters = useCallback(() => {
    setFilters(EMPTY_FILTERS);
    setPage(1);
  }, [setFilters, setPage]);

  const refresh = () => { list.reload(); loadOptions(); };

  const onExport = async () => {
    setExporting(true);
    setNotice(null);
    try {
      const res = await api.get('/audit-logs/export', { params: cleanParams(list.filters) });
      const { rows, total, limit, truncated } = res.data.data;
      if (!rows.length) {
        setNotice({ tone: 'info', title: 'Nothing to export', text: 'No audit entries match the current filters.' });
        return;
      }
      const stamp = new Date().toISOString().slice(0, 10);
      exportCsv(`audit-logs-${stamp}.csv`, rows, CSV_COLUMNS);
      setNotice(truncated
        ? { tone: 'warning', title: 'Export limited', text: `Exported the newest ${limit} of ${total} entries. Narrow the date range to export the rest.` }
        : { tone: 'success', title: 'Export ready', text: `Downloaded ${rows.length} ${rows.length === 1 ? 'entry' : 'entries'}.` });
    } catch (err) {
      setNotice({ tone: 'danger', title: 'Export failed', text: getErrorMessage(err) });
    } finally {
      setExporting(false);
    }
  };

  const onVerify = async () => {
    setVerifying(true);
    setIntegrity(null);
    try {
      const res = await api.get('/audit-logs/verify', { timeout: 60000 });
      setIntegrity({ result: res.data.data, message: res.data.message });
    } catch (err) {
      setIntegrity({ error: getErrorMessage(err) });
    } finally {
      setVerifying(false);
    }
  };

  const hasFilters = Object.values(list.filters).some(Boolean);

  return (
    <div className="page">
      <PageHeader
        module="System"
        title="Audit Logs"
        description="Every change, by user, agent or system. Click an entry to see the values before and after."
        badge={<Badge tone="neutral" dot><Lock size={12} style={{ verticalAlign: '-1px' }} /> Append-only</Badge>}
        actions={(
          <>
            <Button variant="outline" icon={RefreshCw} onClick={refresh} loading={list.loading}>Refresh</Button>
            <Button variant="outline" icon={ShieldCheck} onClick={onVerify} loading={verifying}>Verify integrity</Button>
            <Button icon={Download} onClick={onExport} loading={exporting} disabled={list.loading || !list.total}>Export CSV</Button>
          </>
        )}
      />

      {integrity && <IntegrityResult {...integrity} onClose={() => setIntegrity(null)} onOpen={setSelectedId} />}
      {notice && (
        <Alert tone={notice.tone} title={notice.title} onClose={() => setNotice(null)}>{notice.text}</Alert>
      )}
      {optionsError && (
        <Alert tone="warning" title="Filter lists unavailable">{optionsError} You can still search and filter by date.</Alert>
      )}

      <Card flush>
        <AuditFilters filters={list.filters} options={options} onChange={changeFilter} onClear={clearFilters} />

        {list.error ? (
          <div style={{ padding: 'var(--space-4)' }}>
            <Alert tone="danger" title="Could not load audit entries" action={<Button size="sm" variant="outline" onClick={list.reload}>Retry</Button>}>
              {list.error}
            </Alert>
          </div>
        ) : (
          <>
            {!list.loading && list.total > 0 && (
              <div className="al-meta">
                <span>{list.total} {list.total === 1 ? 'entry' : 'entries'}{hasFilters ? ' match the filters' : ''} · newest first</span>
              </div>
            )}
            <Table
              columns={COLUMNS}
              rows={list.rows}
              loading={list.loading}
              onRowClick={(row) => setSelectedId(row.id)}
              empty={hasFilters ? (
                <EmptyState
                  icon={ScrollText}
                  title="No entries match these filters"
                  description="Try a wider date range or clear the filters."
                  action={<Button variant="outline" onClick={clearFilters}>Clear filters</Button>}
                />
              ) : (
                <EmptyState
                  icon={ScrollText}
                  title="No audit entries yet"
                  description="Sign-ins, approvals, payment releases and agent actions are recorded here."
                />
              )}
            />
            <Pagination page={list.page} pageSize={list.pageSize} total={list.total} onChange={list.setPage} />
          </>
        )}
      </Card>

      <AuditDetailModal id={selectedId} onClose={() => setSelectedId(null)} />
    </div>
  );
}
