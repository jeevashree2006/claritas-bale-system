import { Link } from 'react-router-dom';
import { Bot } from 'lucide-react';
import { Alert, Badge, Button, Card, EmptyState, Table } from '../../../ui-kit';
import useApi from '../../../hooks/useApi';
import StatusBadge from '../../bale-payments/shared/StatusBadge';
import { formatDateTime, formatNumber } from '../../bale-payments/shared/format';
import './money-out-dashboard.css';

function ReviewBadge({ agent }) {
  if (!agent.totalRuns) return <span className="text-muted">—</span>;
  if (agent.unreviewedRuns > 0) {
    return <Badge tone="warning" dot>{`${formatNumber(agent.unreviewedRuns)} to review`}</Badge>;
  }
  if (agent.lastStatus === 'RUNNING') return <Badge tone="info" dot>Running</Badge>;
  return <Badge tone="success" dot>Reviewed</Badge>;
}

/** MD view: the six agents with their latest run, status and review state (read-only). */
export default function AgentStatusTable() {
  const { data, loading, error, reload } = useApi('/dashboard/money-out/agents');

  return (
    <Card
      title="AI agents"
      subtitle="Latest run of each agent and whether its work has been reviewed"
      actions={<Link to="/system/agents" className="mo-dash__link">Agent monitoring</Link>}
      className="mo-dash__card"
      flush
    >
      {error ? (
        <div className="mo-dash__state">
          <Alert tone="danger" title="Could not load agent status" action={<Button variant="outline" size="sm" onClick={reload}>Retry</Button>}>
            {error}
          </Alert>
        </div>
      ) : (
        <Table
          rowKey="code"
          loading={loading}
          rows={data || []}
          empty={<EmptyState icon={Bot} title="No agents configured" compact />}
          columns={[
            { key: 'name', label: 'Agent', render: (r) => (
              <span>
                <strong>{r.name}</strong>
                {!r.isEnabled && <span className="mo-sub">Disabled</span>}
              </span>
            ) },
            { key: 'description', label: 'What it does', render: (r) => <span className="mo-dash__msg">{r.description || '—'}</span> },
            { key: 'last', label: 'Last run', render: (r) => (
              r.lastRunAt
                ? <span className="mo-num">{formatDateTime(r.lastRunAt)}<span className="mo-sub">{formatNumber(r.totalRuns)} run{r.totalRuns === 1 ? '' : 's'} in total</span></span>
                : <span className="text-muted">—</span>
            ) },
            { key: 'status', label: 'Status', render: (r) => (
              r.lastStatus ? <StatusBadge status={r.lastStatus} /> : <Badge tone="neutral">Not run yet</Badge>
            ) },
            { key: 'review', label: 'Review', render: (r) => <ReviewBadge agent={r} /> },
          ]}
        />
      )}
    </Card>
  );
}
