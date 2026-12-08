import { Link } from 'react-router-dom';
import { Receipt, GitMerge, Hourglass, BadgeCheck, Send, CircleCheckBig, ShieldAlert, Bell, RefreshCw } from 'lucide-react';
import { Alert, Button, KpiCard } from '../../../ui-kit';
import StatusBadge from '../../bale-payments/shared/StatusBadge';
import { formatINR, formatKg, formatNumber, formatDateTime } from '../../bale-payments/shared/format';
import useMoneyOutSummary from './useMoneyOutSummary';
import './money-out-dashboard.css';

const plural = (n, word) => `${formatNumber(n)} ${word}${Number(n) === 1 ? '' : 's'}`;

/** The eight Money Out KPIs, each built from the summary payload and linked to its screen. */
const KPIS = [
  { key: 'purchase', label: 'Total purchase', icon: Receipt, tone: 'primary', to: '/purchases/bills',
    value: (s) => formatINR(s.totalPurchase.amount), hint: (s) => plural(s.totalPurchase.count, 'bill') },
  { key: 'allocated', label: 'Total allocated', icon: GitMerge, tone: 'secondary', to: '/bale-payments/fifo',
    value: (s) => formatINR(s.totalAllocated.amount), hint: (s) => `${formatKg(s.totalAllocated.kg)} via FIFO` },
  { key: 'pending', label: 'Pending approvals', icon: Hourglass, tone: 'warning', to: '/bale-payments/approvals',
    value: (s) => formatINR(s.pendingApprovals.amount), hint: (s) => `${plural(s.pendingApprovals.count, 'payment')} pending / on hold` },
  { key: 'approved', label: 'Approved payments', icon: BadgeCheck, tone: 'info', to: '/bale-payments/payments',
    value: (s) => formatINR(s.approved.amount), hint: (s) => `${plural(s.approved.count, 'payment')} ready to release` },
  { key: 'released', label: 'Released', icon: Send, tone: 'primary', to: '/bale-payments/payments',
    value: (s) => formatINR(s.released.amount), hint: (s) => `${plural(s.released.count, 'payment')} with Finance` },
  { key: 'completed', label: 'Completed (paid)', icon: CircleCheckBig, tone: 'success', to: '/bale-payments/payments',
    value: (s) => formatINR(s.completed.amount), hint: (s) => `${plural(s.completed.count, 'payment')} paid` },
  { key: 'exceptions', label: 'Pending exceptions', icon: ShieldAlert, tone: 'danger', to: '/bale-payments/approvals',
    value: (s) => formatNumber(s.pendingExceptions.count), hint: (s) => `${formatINR(s.pendingExceptions.amount)} open or on hold` },
  { key: 'alerts', label: 'Agent alerts', icon: Bell, tone: 'warning', to: '/system/agents',
    value: (s) => formatNumber(s.agentAlerts.count),
    hint: (s) => `${formatNumber(s.agentAlerts.byLevel.CRITICAL)} critical · ${formatNumber(s.agentAlerts.byLevel.WARNING)} warning` },
];

export default function MoneyOutKpis() {
  const { data, loading, error, reload } = useMoneyOutSummary();
  const run = error ? null : data?.lastFifoRun;
  const nothingYet = data && !run && data.totalAllocated.amount === 0 && data.pendingApprovals.count === 0;

  return (
    <section className="mo-dash" aria-label="Money Out summary">
      <div className="mo-dash__head">
        <h2 className="section-title">Money Out</h2>
        <div className="mo-dash__meta">
          {run ? (
            <>
              <span>Last FIFO run <strong>{run.ref}</strong> · {formatDateTime(run.runAt)}</span>
              <StatusBadge status={run.status} />
            </>
          ) : (
            !loading && !error && <span>No FIFO run yet</span>
          )}
          <Button variant="ghost" size="sm" icon={RefreshCw} onClick={reload} loading={loading} aria-label="Refresh Money Out numbers">
            Refresh
          </Button>
        </div>
      </div>

      {error ? (
        <Alert tone="danger" title="Money Out numbers unavailable" action={<Button variant="outline" size="sm" onClick={reload}>Retry</Button>}>
          {error}
        </Alert>
      ) : (
        <>
          <div className="grid mo-dash__kpis">
            {KPIS.map((k) => (
              <Link key={k.key} to={k.to} className="mo-dash__kpi" aria-label={`${k.label} – open screen`}>
                <KpiCard
                  label={k.label}
                  icon={k.icon}
                  tone={k.tone}
                  loading={loading || !data}
                  value={data ? k.value(data) : null}
                  hint={data ? k.hint(data) : ' '}
                />
              </Link>
            ))}
          </div>
          {nothingYet && !loading && (
            <Alert tone="info" title="No payments prepared yet">
              Run FIFO Allocation to match baled kg to the oldest bills – payments then appear here for approval.
            </Alert>
          )}
        </>
      )}
    </section>
  );
}
