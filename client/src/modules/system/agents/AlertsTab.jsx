import { useEffect, useState } from 'react';
import { Check, CircleCheck } from 'lucide-react';
import { Alert, Button, EmptyState, Select, Table } from '../../../ui-kit';
import api, { getErrorMessage } from '../../../services/api';
import StatusBadge from '../../bale-payments/shared/StatusBadge';
import Pagination from '../../bale-payments/shared/Pagination';
import { formatDateTime } from '../../bale-payments/shared/format';
import { LEVEL_OPTIONS, YES_NO_OPTIONS } from './agentFormat';
import './agents.css';

/** Paged alerts with filters; Admin can acknowledge. `list` is a usePagedList('/agents/alerts') instance. */
export default function AlertsTab({ list, canEdit, onOpenRun, onChanged }) {
  const [warehouses, setWarehouses] = useState([]);
  const [busyId, setBusyId] = useState(null);
  const [actionError, setActionError] = useState(null);
  const { filters, setFilter } = list;
  const hasFilters = Object.values(filters).some(Boolean);

  useEffect(() => {
    api.get('/agents/alerts/filters').then((res) => setWarehouses(res.data.data.warehouses || [])).catch(() => setWarehouses([]));
  }, []);

  const acknowledge = async (row) => {
    setBusyId(row.id);
    setActionError(null);
    try {
      await api.post(`/agents/alerts/${row.id}/acknowledge`);
      await onChanged?.('Alert acknowledged.');
    } catch (err) {
      setActionError(getErrorMessage(err));
      list.reload();
    } finally {
      setBusyId(null);
    }
  };

  const columns = [
    { key: 'level', label: 'Level', render: (r) => <StatusBadge status={r.level} /> },
    { key: 'message', label: 'Message', render: (r) => <span className="ag-msg" style={{ display: 'block' }}>{r.message}</span> },
    { key: 'warehouse', label: 'Warehouse', render: (r) => r.warehouse_code || <span className="text-muted">—</span> },
    {
      key: 'agent',
      label: 'Raised by',
      render: (r) => (r.agent_run_id ? (
        <button type="button" className="ag-link" onClick={() => onOpenRun(r.agent_run_id)}>
          {r.agent_name}<span className="mo-sub">Run #{r.agent_run_id}</span>
        </button>
      ) : <span className="text-muted">System</span>),
    },
    { key: 'created', label: 'Raised', render: (r) => <span style={{ whiteSpace: 'nowrap' }}>{formatDateTime(r.created_at)}</span> },
    {
      key: 'ack',
      label: 'Acknowledged',
      render: (r) => {
        if (r.acknowledged_at) {
          return <span className="ag-reviewed" title={formatDateTime(r.acknowledged_at)}><CircleCheck size={14} /> {r.acknowledged_by_name || 'Yes'}</span>;
        }
        return canEdit
          ? <Button size="sm" variant="outline" icon={Check} loading={busyId === r.id} onClick={() => acknowledge(r)}>Acknowledge</Button>
          : <StatusBadge status="OPEN" label="Open" />;
      },
    },
  ];

  return (
    <>
      <div className="mo-toolbar">
        <Select label="Level" placeholder="Any level" value={filters.level} onChange={(e) => setFilter('level', e.target.value)} options={LEVEL_OPTIONS} />
        <Select label="Acknowledged" placeholder="Any" value={filters.acknowledged} onChange={(e) => setFilter('acknowledged', e.target.value)} options={YES_NO_OPTIONS} />
        <Select label="Warehouse" placeholder="All warehouses" value={filters.warehouse} onChange={(e) => setFilter('warehouse', e.target.value)}
          options={warehouses.map((w) => ({ value: String(w.id), label: `${w.code} · ${w.name}` }))} />
        {hasFilters && (
          <div className="ag-toolbar-actions">
            <Button variant="ghost" size="sm" onClick={() => list.setFilters({ level: '', acknowledged: '', warehouse: '' })}>Clear</Button>
          </div>
        )}
      </div>
      {actionError && <div style={{ padding: 'var(--space-3) var(--space-4) 0' }}><Alert tone="danger" onClose={() => setActionError(null)}>{actionError}</Alert></div>}
      {list.error ? (
        <div style={{ padding: 'var(--space-4)' }}>
          <Alert tone="danger" title="Could not load alerts" action={<Button size="sm" variant="outline" onClick={list.reload}>Retry</Button>}>{list.error}</Alert>
        </div>
      ) : (
        <Table
          columns={columns}
          rows={list.rows}
          loading={list.loading}
          empty={hasFilters
            ? <EmptyState compact title="No alerts match these filters" description="Try a different level, warehouse or acknowledgement state." />
            : <EmptyState compact title="No alerts" description={canEdit ? 'Use “Generate alerts” to check failed runs, high-severity exceptions, long holds and machine downtime.' : 'Alerts raised by the agents appear here.'} />}
        />
      )}
      <Pagination page={list.page} pageSize={list.pageSize} total={list.total} onChange={list.setPage} />
    </>
  );
}
