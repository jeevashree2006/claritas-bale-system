import { Bot, Bell, ShieldCheck, ScrollText, RefreshCw } from 'lucide-react';
import { Alert, Badge, Button, Card, KpiCard, PageHeader, Table } from '../../ui-kit';
import { useAuth } from '../../context/AuthContext';
import useDashboardSummary from './useDashboardSummary';
import ModuleTiles from './ModuleTiles';

// Mirrors the six agents seeded in server/database/seed.js
const AGENTS = [
  { code: 'REPORT_INTAKE', name: 'Report Intake Agent', task: 'Loads Zoho reports, rejects duplicates' },
  { code: 'VALIDATION', name: 'Data Validation Agent', task: 'Checks quantities, rates, missing links' },
  { code: 'FIFO_ALLOCATION', name: 'FIFO Allocation Agent', task: 'Allocates baled kg to oldest bills' },
  { code: 'EXCEPTION', name: 'Exception Agent', task: 'Raises wait, yield and downtime exceptions' },
  { code: 'PAYMENT_PREP', name: 'Payment Preparation Agent', task: 'Prepares payment lists for Finance' },
  { code: 'ALERT', name: 'Alert & Summary Agent', task: 'Daily summary and critical alerts' },
];

export default function MdDashboard() {
  const { user } = useAuth();
  const { loading, error, reload, fmt } = useDashboardSummary();

  return (
    <div className="page">
      <PageHeader
        module="Home"
        title={`Good day, ${user?.name || 'MD'}`}
        description="Review what the AI agents did. This view is read-only – decisions are taken by the Admin."
        badge={<Badge tone="secondary" dot>Review only</Badge>}
        actions={<Button variant="outline" icon={RefreshCw} onClick={reload} loading={loading}>Refresh</Button>}
      />

      {error && (
        <Alert tone="warning" title="Live numbers unavailable">
          {error} Counts show “—” until the database is connected.
        </Alert>
      )}

      <div className="grid grid--kpi">
        <KpiCard label="Agent runs" value={fmt('agentRuns')} icon={Bot} tone="secondary" loading={loading} />
        <KpiCard label="Open alerts" value={fmt('openAlerts')} icon={Bell} tone="warning" loading={loading} />
        <KpiCard label="Exceptions pending" value={fmt('pendingExceptions')} icon={ShieldCheck} tone="danger" loading={loading} hint="Awaiting Admin decision" />
        <KpiCard label="Audit entries" value="—" icon={ScrollText} tone="info" loading={loading} hint="See Audit Logs" />
      </div>

      <Card title="AI agents" subtitle="Last run and status appear once the System module is developed" flush>
        <Table
          rowKey="code"
          rows={AGENTS}
          columns={[
            { key: 'name', label: 'Agent', render: (r) => <strong>{r.name}</strong> },
            { key: 'task', label: 'What it does' },
            { key: 'last', label: 'Last run', render: () => <span className="text-muted">—</span> },
            { key: 'status', label: 'Status', render: () => <Badge tone="neutral">Not run yet</Badge> },
            { key: 'review', label: 'Review', render: () => <Badge tone="warning">Pending</Badge> },
          ]}
        />
      </Card>

      <section className="stack">
        <h2 className="section-title">Your screens</h2>
        <ModuleTiles />
      </section>
    </div>
  );
}
