import { useState } from 'react';
import { Link } from 'react-router-dom';
import { LayoutGrid } from 'lucide-react';
import { Alert, Button, Card, EmptyState, Table } from '../../../ui-kit';
import useApi from '../../../hooks/useApi';
import StatusBadge from '../../bale-payments/shared/StatusBadge';
import { formatNumber } from '../../bale-payments/shared/format';
import './money-out-dashboard.css';

const VIEWS = [
  { value: 'byWarehouse', label: 'Warehouse' },
  { value: 'byVendor', label: 'Vendor' },
];

/** FR-21: open bills counted per status, grouped by warehouse or by vendor, with waiting kg and the oldest wait. */
export default function BillStatusBoard() {
  const { data, loading, error, reload } = useApi('/analytics/status-board');
  const [view, setView] = useState('byWarehouse');
  const statuses = data?.statuses || [];
  const rows = (data?.[view] || []).map((r) => ({ ...r, id: r.key }));

  const columns = [
    { key: 'label', label: view === 'byVendor' ? 'Vendor' : 'Warehouse', render: (r) => <strong className="mo-dash__agent">{r.label}</strong> },
    ...statuses.map((s) => ({
      key: s,
      label: <StatusBadge status={s} />,
      align: 'right',
      render: (r) => (r.statuses?.[s]
        ? <span className="mo-num">{formatNumber(r.statuses[s])}</span>
        : <span className="text-muted">0</span>),
    })),
    { key: 'bills', label: 'Bills', align: 'right', render: (r) => <span className="mo-num"><strong>{formatNumber(r.bills)}</strong></span> },
    { key: 'waitingKg', label: 'Waiting kg', align: 'right', render: (r) => <span className="mo-num">{formatNumber(r.waitingKg)}</span> },
    { key: 'oldestWaitDays', label: 'Oldest wait', align: 'right', render: (r) => (
      r.oldestWaitDays == null ? <span className="text-muted">—</span> : <span className="mo-num">{formatNumber(r.oldestWaitDays)} d</span>
    ) },
  ];

  return (
    <Card
      title="Bill status board"
      subtitle={`Open bills by status, per ${view === 'byVendor' ? 'vendor' : 'warehouse'}`}
      actions={(
        <div className="mo-dash__toggle" role="group" aria-label="Group bills by">
          {VIEWS.map((v) => (
            <Button key={v.value} size="sm" variant={view === v.value ? 'primary' : 'outline'} aria-pressed={view === v.value} onClick={() => setView(v.value)}>
              {v.label}
            </Button>
          ))}
          <Link to="/documents/reports" className="mo-dash__link">Reports</Link>
        </div>
      )}
      className="mo-dash__card"
      flush
    >
      {error ? (
        <div className="mo-dash__state">
          <Alert tone="danger" title="Could not load the status board" action={<Button variant="outline" size="sm" onClick={reload}>Retry</Button>}>
            {error}
          </Alert>
        </div>
      ) : (
        <Table
          loading={loading}
          rows={rows}
          columns={columns}
          empty={<EmptyState icon={LayoutGrid} title="No open bills" description="Bills still waiting for baling or payment show here." compact />}
        />
      )}
    </Card>
  );
}
