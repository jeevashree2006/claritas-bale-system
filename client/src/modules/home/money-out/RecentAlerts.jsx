import { Link } from 'react-router-dom';
import { BellOff } from 'lucide-react';
import { Alert, Button, Card, EmptyState, Table } from '../../../ui-kit';
import useApi from '../../../hooks/useApi';
import StatusBadge from '../../bale-payments/shared/StatusBadge';
import { formatDateTime } from '../../bale-payments/shared/format';
import './money-out-dashboard.css';

/** Latest five unacknowledged agent alerts. */
export default function RecentAlerts() {
  const { data, loading, error, reload } = useApi('/dashboard/money-out/alerts');

  return (
    <Card
      title="Recent agent alerts"
      subtitle="Latest unacknowledged alerts raised by the AI agents"
      actions={<Link to="/system/agents" className="mo-dash__link">All alerts</Link>}
      className="mo-dash__card"
      flush
    >
      {error ? (
        <div className="mo-dash__state">
          <Alert tone="danger" title="Could not load alerts" action={<Button variant="outline" size="sm" onClick={reload}>Retry</Button>}>
            {error}
          </Alert>
        </div>
      ) : (
        <Table
          loading={loading}
          rows={data || []}
          empty={<EmptyState icon={BellOff} title="No open alerts" description="Agent alerts that need attention will show here." compact />}
          columns={[
            { key: 'createdAt', label: 'Time', render: (r) => (
              <span className="mo-dash__nowrap">{formatDateTime(r.createdAt)}<span className="mo-sub"><StatusBadge status={r.level} /></span></span>
            ) },
            { key: 'agent', label: 'Agent', render: (r) => (
              <span className="mo-dash__agent">{r.agentName || 'System'}{r.warehouseCode && <span className="mo-sub">{r.warehouseCode}</span>}</span>
            ) },
            { key: 'message', label: 'Message', render: (r) => <span className="mo-dash__msg">{r.message}</span> },
          ]}
        />
      )}
    </Card>
  );
}
