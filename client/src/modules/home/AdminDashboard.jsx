import { Users, Receipt, ShieldCheck, Wrench, Bot, Bell, RefreshCw } from 'lucide-react';
import { Alert, Button, Card, KpiCard, PageHeader } from '../../ui-kit';
import { useAuth } from '../../context/AuthContext';
import useDashboardSummary from './useDashboardSummary';
import ModuleTiles from './ModuleTiles';
import MoneyOutKpis from './money-out/MoneyOutKpis';
import EligibilityByWarehouse from './money-out/EligibilityByWarehouse';
import RecentAlerts from './money-out/RecentAlerts';
import BillStatusBoard from './money-out/BillStatusBoard';

const FLOW = [
  { step: '1', title: 'Reports in', text: 'Zoho purchase + conversion reports loaded' },
  { step: '2', title: 'Validate', text: 'Duplicates, missing links, unusual yield flagged' },
  { step: '3', title: 'FIFO', text: 'Baled kg matched to oldest bills per warehouse + grade' },
  { step: '4', title: 'Approve', text: 'Exceptions decided with a mandatory reason' },
  { step: '5', title: 'Release', text: 'Payment list handed to Finance (Zoho Books)' },
];

export default function AdminDashboard() {
  const { user } = useAuth();
  const { loading, error, reload, fmt } = useDashboardSummary();

  return (
    <div className="page">
      <PageHeader
        module="Home"
        title={`Welcome back, ${user?.name || 'Admin'}`}
        description="Today's purchases, baling progress, payment exceptions and agent activity."
        actions={<Button variant="outline" icon={RefreshCw} onClick={reload} loading={loading}>Refresh</Button>}
      />

      {error && (
        <Alert tone="warning" title="Live numbers unavailable">
          {error} Counts show “—” until the shared MySQL database is connected (see README › Database setup).
        </Alert>
      )}

      <div className="grid grid--kpi">
        <KpiCard label="Active vendors" value={fmt('vendors')} icon={Users} tone="primary" loading={loading} />
        <KpiCard label="Purchase bills" value={fmt('purchaseBills')} icon={Receipt} tone="info" loading={loading} />
        <KpiCard label="Pending exceptions" value={fmt('pendingExceptions')} icon={ShieldCheck} tone="warning" loading={loading} hint="Open or on hold" />
        <KpiCard label="Machines down" value={fmt('activeDowntime')} icon={Wrench} tone="danger" loading={loading} />
        <KpiCard label="Agent runs" value={fmt('agentRuns')} icon={Bot} tone="secondary" loading={loading} />
        <KpiCard label="Open alerts" value={fmt('openAlerts')} icon={Bell} tone="warning" loading={loading} />
      </div>
      <MoneyOutKpis />

      <Card title="How a payment moves" subtitle="Each step is one module – built and owned separately">
        <ol className="flow">
          {FLOW.map((f) => (
            <li key={f.step} className="flow__step">
              <span className="flow__num">{f.step}</span>
              <div>
                <strong>{f.title}</strong>
                <p>{f.text}</p>
              </div>
            </li>
          ))}
        </ol>
      </Card>

      <BillStatusBoard />

      <div className="grid grid--2">
        <EligibilityByWarehouse />
        <RecentAlerts />
      </div>

      <section className="stack">
        <h2 className="section-title">Modules</h2>
        <ModuleTiles />
      </section>
    </div>
  );
}
