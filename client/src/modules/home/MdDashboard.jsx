import { Bot, Bell, ShieldCheck, RefreshCw } from 'lucide-react';
import { Alert, Badge, Button, KpiCard, PageHeader } from '../../ui-kit';
import { useAuth } from '../../context/AuthContext';
import useDashboardSummary from './useDashboardSummary';
import ModuleTiles from './ModuleTiles';
import AgentStatusTable from './money-out/AgentStatusTable';
import AuditEntriesKpi from './money-out/AuditEntriesKpi';
import BillStatusBoard from './money-out/BillStatusBoard';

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
        <AuditEntriesKpi />
      </div>

      <AgentStatusTable />
      <BillStatusBoard />

      <section className="stack">
        <h2 className="section-title">Your screens</h2>
        <ModuleTiles />
      </section>
    </div>
  );
}
