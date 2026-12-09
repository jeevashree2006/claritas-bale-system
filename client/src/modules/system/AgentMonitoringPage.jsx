import { useCallback, useEffect, useMemo, useState } from 'react';
import { Bell, Bot, ClipboardCheck, RefreshCw, Sparkles, TriangleAlert } from 'lucide-react';
import { Alert, Button, Card, KpiCard, PageHeader, Tabs } from '../../ui-kit';
import { useAuth } from '../../context/AuthContext';
import api, { getErrorMessage } from '../../services/api';
import usePagedList from '../bale-payments/shared/usePagedList';
import AgentCards from './agents/AgentCards';
import RunHistoryTab from './agents/RunHistoryTab';
import AlertsTab from './agents/AlertsTab';
import RunDetailModal from './agents/RunDetailModal';
import DailyCyclePanel from './agents/DailyCyclePanel';
import '../bale-payments/shared/shared.css';
import './agents/agents.css';

/**
 * System › Agent Monitoring (owner: Jeeva).
 * Admin: enable/disable agents, acknowledge alerts, run the Alert & Summary pass.
 * MD: read-only, except recording a review on a finished run; can export run history.
 */
export default function AgentMonitoringPage() {
  const { readOnly } = useAuth();
  const canEdit = !readOnly;
  const [tab, setTab] = useState('runs');
  const [agents, setAgents] = useState({ rows: [], loading: true, error: null });
  const [openRunId, setOpenRunId] = useState(null);
  const [flash, setFlash] = useState(null); // { tone, text }
  const [generating, setGenerating] = useState(false);

  const runs = usePagedList('/agents/runs', { agent: '', status: '', reviewed: '', from: '', to: '' });
  const alerts = usePagedList('/agents/alerts', { level: '', acknowledged: 'no', warehouse: '' });

  const loadAgents = useCallback(async () => {
    setAgents((s) => ({ ...s, loading: true, error: null }));
    try {
      const res = await api.get('/agents');
      setAgents({ rows: res.data.data || [], loading: false, error: null });
    } catch (err) {
      setAgents((s) => ({ ...s, loading: false, error: getErrorMessage(err) }));
    }
  }, []);

  useEffect(() => { loadAgents(); }, [loadAgents]);

  const { reload: reloadRuns } = runs;
  const { reload: reloadAlerts } = alerts;
  const refreshAll = useCallback(async (message) => {
    if (typeof message === 'string') setFlash({ tone: 'success', text: message });
    await Promise.all([loadAgents(), reloadRuns(), reloadAlerts()]);
  }, [loadAgents, reloadRuns, reloadAlerts]);

  const totals = useMemo(() => agents.rows.reduce((t, a) => ({
    enabled: t.enabled + (a.is_enabled ? 1 : 0),
    runs: t.runs + a.runs_count,
    failed: t.failed + a.failed_count,
    unreviewed: t.unreviewed + a.unreviewed_count,
    openAlerts: t.openAlerts + a.open_alerts,
  }), { enabled: 0, runs: 0, failed: 0, unreviewed: 0, openAlerts: 0 }), [agents.rows]);

  const generate = async () => {
    setGenerating(true);
    setFlash(null);
    try {
      const res = await api.post('/agents/alerts/generate');
      const d = res.data.data;
      const extra = d.skipped?.length ? ` Skipped: ${d.skipped.join('; ')}.` : '';
      setFlash({ tone: d.skipped?.length ? 'warning' : 'success', text: `${res.data.message}. ${d.duplicates} already-open alert${d.duplicates === 1 ? ' was' : 's were'} not duplicated.${extra}` });
      setTab('alerts');
      await refreshAll();
    } catch (err) {
      setFlash({ tone: 'danger', text: getErrorMessage(err) });
      refreshAll();
    } finally {
      setGenerating(false);
    }
  };

  const loadingAny = agents.loading || runs.loading || alerts.loading;

  return (
    <div className="page">
      <PageHeader
        module="System"
        title="Agent Monitoring"
        description={readOnly
          ? 'Review what each automation agent did and flagged. Open a run to record your review.'
          : 'Monitor the automation agents, the daily cycle, their run history and the alerts they raise.'}
        actions={(
          <>
            <Button variant="outline" icon={RefreshCw} onClick={() => refreshAll()} loading={loadingAny && !generating}>Refresh</Button>
            {canEdit && <Button icon={Sparkles} onClick={generate} loading={generating}>Generate alerts</Button>}
          </>
        )}
      />

      {flash && <Alert tone={flash.tone} onClose={() => setFlash(null)}>{flash.text}</Alert>}

      <div className="grid grid--kpi">
        <KpiCard label="Agents enabled" value={`${totals.enabled} / ${agents.rows.length}`} icon={Bot} tone="primary" loading={agents.loading && !agents.rows.length} />
        <KpiCard label="Total runs" value={totals.runs} icon={RefreshCw} tone="info" loading={agents.loading && !agents.rows.length} />
        <KpiCard label="Failed runs" value={totals.failed} icon={TriangleAlert} tone="danger" loading={agents.loading && !agents.rows.length} />
        <KpiCard label="Awaiting MD review" value={totals.unreviewed} icon={ClipboardCheck} tone="secondary" loading={agents.loading && !agents.rows.length} hint="Finished runs not yet reviewed" />
        <KpiCard label="Open alerts" value={totals.openAlerts} icon={Bell} tone="warning" loading={agents.loading && !agents.rows.length} hint="Not yet acknowledged" />
      </div>

      <section className="stack">
        <h2 className="section-title">Agents</h2>
        <AgentCards agents={agents.rows} loading={agents.loading} error={agents.error} canEdit={canEdit} onChanged={refreshAll} />
      </section>

      <DailyCyclePanel canEdit={canEdit} onChanged={refreshAll} />

      <Card flush>
        <div style={{ padding: 'var(--space-2) var(--space-4) 0' }}>
          <Tabs
            value={tab}
            onChange={setTab}
            tabs={[
              { value: 'runs', label: 'Run history', count: runs.total },
              { value: 'alerts', label: 'Alerts', count: alerts.total },
            ]}
          />
        </div>
        {tab === 'runs'
          ? <RunHistoryTab list={runs} agents={agents.rows} readOnly={readOnly} onOpen={setOpenRunId} />
          : <AlertsTab list={alerts} canEdit={canEdit} onOpenRun={setOpenRunId} onChanged={refreshAll} />}
      </Card>

      <RunDetailModal
        runId={openRunId}
        canReview={readOnly}
        onClose={() => setOpenRunId(null)}
        onReviewed={() => { loadAgents(); reloadRuns(); }}
      />
    </div>
  );
}
